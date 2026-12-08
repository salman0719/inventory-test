import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Pool, type PoolClient } from "pg";
import { databaseUrl } from "../../db/env";

/**
 * Slice S1: a delivery becomes a document, against real Postgres as `authenticated`.
 *
 * The numbering race is the one defect that cannot be repaired once a supplier has
 * the paper, so it is exercised with two committed sessions rather than inferred
 * from the counter's shape. Evidence ownership is tested from the outside: another
 * order's photo and another business's photo must both be refused with the same
 * message and leave no receipt behind.
 *
 * Most blocks roll back; the concurrency and reset blocks commit, because a second
 * session can only see the first one's work after it commits.
 */
const pool = new Pool({ connectionString: databaseUrl(), max: 6 });

const ids = {
  business: randomUUID(),
  otherBusiness: randomUUID(),
  owner: randomUUID(),
  staff: randomUUID(),
  viewer: randomUUID(),
  otherOwner: randomUUID(),
  supplier: randomUUID(),
  secondSupplier: randomUUID(),
  otherSupplier: randomUUID(),
  product: randomUUID(),
  secondProduct: randomUUID(),
  otherProduct: randomUUID(),
  otherOrder: randomUUID(),
  otherAttachment: randomUUID(),
};

const businessIds = [ids.business, ids.otherBusiness];
const userIds = [ids.owner, ids.staff, ids.viewer, ids.otherOwner];

let sequence = 0;

/**
 * Run a block as one authenticated user. Most blocks roll back; `commit` is for the
 * concurrency, settings and reset cases, where another session has to see the rows.
 */
async function asUser<T>(
  userId: string,
  fn: (client: PoolClient) => Promise<T>,
  { commit = false } = {},
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query("set local role authenticated");
    await client.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: userId }),
    ]);
    const result = await fn(client);
    await client.query(commit ? "commit" : "rollback");
    return result;
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

type LineSpec = { productId: string; quantity: string; unitCost: string };

async function createOrder(
  client: PoolClient,
  options: {
    supplierId?: string;
    lines?: LineSpec[];
    businessId?: string;
  } = {},
): Promise<{ orderId: string; lineIds: string[] }> {
  sequence += 1;
  const businessId = options.businessId ?? ids.business;
  const lines = options.lines ?? [
    { productId: ids.product, quantity: "10", unitCost: "4.20" },
  ];

  const order = await client.query<{ id: string }>(
    `insert into purchase_orders (business_id, supplier_id, order_number)
     values ($1, $2, $3)
     returning id`,
    [
      businessId,
      options.supplierId ?? ids.supplier,
      `PO-R-${String(sequence).padStart(4, "0")}`,
    ],
  );
  const orderId = order.rows[0].id;

  const lineIds: string[] = [];
  for (const line of lines) {
    const inserted = await client.query<{ id: string }>(
      `insert into purchase_order_lines
         (business_id, purchase_order_id, product_id, quantity_ordered, unit_cost)
       values ($1, $2, $3, $4::numeric, $5::numeric)
       returning id`,
      [businessId, orderId, line.productId, line.quantity, line.unitCost],
    );
    lineIds.push(inserted.rows[0].id);
  }

  await client.query(
    "select private.set_purchase_order_status($1, 'ordered')",
    [orderId],
  );

  return { orderId, lineIds };
}

function attachmentPath(businessId: string, orderId: string): string {
  return `${businessId}/purchase-orders/${orderId}/${randomUUID()}.jpg`;
}

async function addAttachment(
  client: PoolClient,
  orderId: string,
  options: {
    businessId?: string;
    createdBy?: string;
    storagePath?: string;
    mimeType?: string;
    sizeBytes?: number;
    width?: number;
    height?: number;
    /** The line the photo was taken for; absent means the delivery as a whole. */
    lineId?: string;
  } = {},
): Promise<string> {
  const businessId = options.businessId ?? ids.business;
  const inserted = await client.query<{ id: string }>(
    `insert into purchase_order_attachments
       (business_id, purchase_order_id, purchase_order_line_id, storage_path,
        mime_type, size_bytes, width, height, created_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     returning id`,
    [
      businessId,
      orderId,
      options.lineId ?? null,
      options.storagePath ?? attachmentPath(businessId, orderId),
      options.mimeType ?? "image/jpeg",
      options.sizeBytes ?? 136_815,
      options.width ?? 1600,
      options.height ?? 1067,
      options.createdBy ?? ids.owner,
    ],
  );
  return inserted.rows[0].id;
}

type ReceiptSpec = {
  lineId: string;
  quantity: string;
  accepted?: string;
  damaged?: string;
  rejected?: string;
  reason?: string;
};

function receive(
  client: PoolClient,
  orderId: string,
  lines: ReceiptSpec[],
  options: {
    key?: string;
    deliveredBy?: string | null;
    evidence?: Record<string, string[]>;
    /** The delivery's own photos, with no line. */
    deliveryPhotos?: string[];
  } = {},
) {
  return client.query<{
    receipt_id: string;
    status: string;
    receipt_number: string;
  }>(
    `select receipt_id, status, receipt_number
       from private.receive_purchase_order(
         $1, $2::jsonb, $3::uuid, $4, $5::jsonb, $6::jsonb
       )`,
    [
      orderId,
      JSON.stringify(
        lines.map((line) => {
          const damaged = line.damaged ?? "0";
          const rejected = line.rejected ?? "0";
          const accepted =
            line.accepted ??
            String(Number(line.quantity) - Number(damaged) - Number(rejected));
          return {
            purchase_order_line_id: line.lineId,
            received: line.quantity,
            accepted,
            damaged,
            rejected,
            reason: line.reason,
          };
        }),
      ),
      options.key ?? randomUUID(),
      options.deliveredBy ?? null,
      JSON.stringify(options.evidence ?? {}),
      JSON.stringify(options.deliveryPhotos ?? []),
    ],
  );
}

/** Run a statement expected to fail, keeping the transaction usable. */
async function captureError(
  client: PoolClient,
  run: () => Promise<unknown>,
): Promise<{ code: string; message: string }> {
  await client.query("savepoint attempt");
  try {
    await run();
    await client.query("release savepoint attempt");
    return { code: "", message: "" };
  } catch (error) {
    await client.query("rollback to savepoint attempt");
    return {
      code: (error as { code?: string }).code ?? "",
      message: (error as { message?: string }).message ?? "",
    };
  }
}

/** The business's counter, or 0 before its first receipt has been written. */
async function counter(
  runner: Pick<PoolClient, "query">,
  businessId = ids.business,
): Promise<number> {
  const result = await runner.query<{ last_number: number }>(
    `select coalesce(
              (select last_number from business_receipt_counters where business_id = $1),
              0
            )::int as last_number`,
    [businessId],
  );
  return result.rows[0]?.last_number ?? 0;
}

/** `RCPT-0001` for 1. Numbers are asserted from the counter, never assumed. */
function receiptNumber(n: number): string {
  return `RCPT-${String(n).padStart(4, "0")}`;
}

async function receiptCount(client: PoolClient, orderId: string) {
  const result = await client.query<{ n: number }>(
    "select count(*)::int as n from purchase_receipts where purchase_order_id = $1",
    [orderId],
  );
  return result.rows[0]?.n ?? 0;
}

const RESET_PAYLOAD = {
  categories: ["Produce"],
  suppliers: [
    {
      name: "Reset Produce",
      contact_name: "Rae Reset",
      email: "reset@example.invalid",
      phone: "02 5550 0100",
      address: "1 Reset Street",
      notes: "",
    },
  ],
  products: [
    {
      name: "Reset apples",
      sku: "RST-001",
      category: "Produce",
      supplier: "Reset Produce",
      unit: "kg",
      cost: "2.00",
      selling: null,
      reorder: "5",
      opening: "10",
    },
  ],
  orders: [
    {
      orderNumber: "PO-RST-1",
      supplier: "Reset Produce",
      status: "ordered",
      orderedDaysAgo: 1,
      expectedInDays: 2,
      notes: "Reset fixture",
      lines: [{ sku: "RST-001", quantity: 6 }],
    },
  ],
};

beforeAll(async () => {
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query(
      `insert into businesses (id, name, business_type)
       values ($1, 'Receipt Cafe', 'cafe'), ($2, 'Receipt Shop', 'retail')`,
      [ids.business, ids.otherBusiness],
    );
    await client.query(
      `insert into auth.users (id, email)
       select id, 'receipts-' || id || '@test.invalid'
         from unnest($1::uuid[]) as t(id)`,
      [userIds],
    );
    await client.query(
      `insert into business_members (business_id, user_id, role) values
         ($1, $2, 'owner'), ($1, $3, 'staff'), ($1, $4, 'viewer'),
         ($5, $6, 'owner')`,
      [
        ids.business,
        ids.owner,
        ids.staff,
        ids.viewer,
        ids.otherBusiness,
        ids.otherOwner,
      ],
    );
    await client.query(
      `insert into suppliers (id, business_id, name) values
         ($1, $2, 'Receipt Produce'), ($3, $2, 'Receipt Dairy'),
         ($4, $5, 'Other Produce')`,
      [
        ids.supplier,
        ids.business,
        ids.secondSupplier,
        ids.otherSupplier,
        ids.otherBusiness,
      ],
    );
    await client.query(
      `insert into products (id, business_id, name, sku, unit_of_measure, cost_price)
       values ($1, $2, 'Tomatoes', 'RCP-1', 'kg', 4.20),
              ($3, $2, 'Milk', 'RCP-2', 'bottle', 3.10),
              ($4, $5, 'Other beans', 'RCP-3', 'kg', 20.00)`,
      [
        ids.product,
        ids.business,
        ids.secondProduct,
        ids.otherProduct,
        ids.otherBusiness,
      ],
    );

    // Another business's order and photo, committed, for the ownership tests.
    await client.query(
      `insert into purchase_orders (id, business_id, supplier_id, order_number, status)
       values ($1, $2, $3, 'PO-OTHER-R1', 'ordered')`,
      [ids.otherOrder, ids.otherBusiness, ids.otherSupplier],
    );
    await client.query(
      `insert into purchase_order_attachments
         (id, business_id, purchase_order_id, storage_path, mime_type, size_bytes,
          width, height, created_by)
       values ($1, $2, $3, $4, 'image/jpeg', 120000, 1600, 1200, $5)`,
      [
        ids.otherAttachment,
        ids.otherBusiness,
        ids.otherOrder,
        attachmentPath(ids.otherBusiness, ids.otherOrder),
        ids.otherOwner,
      ],
    );
    await client.query(
      `insert into business_document_settings (business_id, document_address)
       values ($1, '9 Other Road')`,
      [ids.otherBusiness],
    );
    await client.query("commit");
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
});

afterAll(async () => {
  // Evidence holds its photo with RESTRICT, so it goes first; receipts and photos
  // then go with the business cascade.
  await pool.query(
    "delete from purchase_receipt_line_evidence where business_id = any($1::uuid[])",
    [businessIds],
  );
  await pool.query("delete from businesses where id = any($1::uuid[])", [
    businessIds,
  ]);
  await pool.query("delete from auth.users where id = any($1::uuid[])", [
    userIds,
  ]);
  await pool.end();
});

describe("receipt numbering", () => {
  it("numbers receipts consecutively from the business counter", async () => {
    const result = await asUser(ids.owner, async (client) => {
      const { orderId, lineIds } = await createOrder(client);
      const before = await counter(client);

      const first = await receive(client, orderId, [
        { lineId: lineIds[0], quantity: "4" },
      ]);
      const second = await receive(client, orderId, [
        { lineId: lineIds[0], quantity: "6" },
      ]);

      return {
        before,
        first: first.rows[0]?.receipt_number,
        second: second.rows[0]?.receipt_number,
        after: await counter(client),
      };
    });

    expect(result.first).toBe(receiptNumber(result.before + 1));
    expect(result.second).toBe(receiptNumber(result.before + 2));
    expect(result.after).toBe(result.before + 2);
  });

  it("prints the number on the row, not only in the return value", async () => {
    const numbers = await asUser(ids.owner, async (client) => {
      const { orderId, lineIds } = await createOrder(client);
      const receipt = await receive(client, orderId, [
        { lineId: lineIds[0], quantity: "1" },
      ]);
      const stored = await client.query<{ receipt_number: string }>(
        "select receipt_number from purchase_receipts where id = $1",
        [receipt.rows[0]?.receipt_id],
      );
      return {
        returned: receipt.rows[0]?.receipt_number,
        stored: stored.rows[0]?.receipt_number,
      };
    });

    expect(numbers.stored).toBe(numbers.returned);
    expect(numbers.returned).toMatch(/^RCPT-\d{4,}$/);
  });

  it("replays a key with its first number and consumes no further one", async () => {
    const result = await asUser(ids.owner, async (client) => {
      const { orderId, lineIds } = await createOrder(client);
      const key = randomUUID();
      const lines = [{ lineId: lineIds[0], quantity: "10" }];

      const before = await counter(client);
      const first = await receive(client, orderId, lines, { key });
      const afterFirst = await counter(client);
      const replay = await receive(client, orderId, lines, { key });
      const afterReplay = await counter(client);

      return {
        before,
        firstId: first.rows[0]?.receipt_id,
        firstNumber: first.rows[0]?.receipt_number,
        replayId: replay.rows[0]?.receipt_id,
        replayNumber: replay.rows[0]?.receipt_number,
        replayStatus: replay.rows[0]?.status,
        afterFirst,
        afterReplay,
        receipts: await receiptCount(client, orderId),
      };
    });

    expect(result.replayId).toBe(result.firstId);
    expect(result.replayNumber).toBe(result.firstNumber);
    expect(result.firstNumber).toBe(receiptNumber(result.before + 1));
    expect(result.replayStatus).toBe("received");
    expect(result.afterFirst).toBe(result.before + 1);
    expect(result.afterReplay).toBe(result.before + 1);
    expect(result.receipts).toBe(1);
  });

  it("does not spend a number on a refused delivery", async () => {
    const result = await asUser(ids.owner, async (client) => {
      const { orderId, lineIds } = await createOrder(client);
      const before = await counter(client);

      const refused = await captureError(client, () =>
        receive(client, orderId, [{ lineId: lineIds[0], quantity: "11" }]),
      );
      const afterRefusal = await counter(client);
      // A refusal writes nothing, which is checked before the good delivery so the
      // counts cannot be mistaken for its result.
      const receiptsAfterRefusal = await receiptCount(client, orderId);

      const accepted = await receive(client, orderId, [
        { lineId: lineIds[0], quantity: "1" },
      ]);

      return {
        refused,
        before,
        afterRefusal,
        receiptsAfterRefusal,
        number: accepted.rows[0]?.receipt_number,
        afterAccepted: await counter(client),
      };
    });

    expect(result.refused.code).toBe("23514");
    expect(result.afterRefusal).toBe(result.before);
    expect(result.receiptsAfterRefusal).toBe(0);
    expect(result.number).toBe(receiptNumber(result.before + 1));
    expect(result.afterAccepted).toBe(result.before + 1);
  });

  it("numbers two concurrent deliveries distinctly, in sequence", async () => {
    const orders = await asUser(
      ids.owner,
      async (client) => {
        const first = await createOrder(client, {
          supplierId: ids.supplier,
          lines: [{ productId: ids.product, quantity: "5", unitCost: "4.20" }],
        });
        const second = await createOrder(client, {
          supplierId: ids.secondSupplier,
          lines: [
            { productId: ids.secondProduct, quantity: "5", unitCost: "3.10" },
          ],
        });
        return { first, second };
      },
      { commit: true },
    );

    // Read from the committed counter, so this test passes wherever the business
    // already is in its numbering rather than assuming it is at zero.
    const base = await counter(pool);

    const first = await pool.connect();
    const second = await pool.connect();
    try {
      for (const client of [first, second]) {
        await client.query("begin");
        await client.query("set local role authenticated");
        await client.query(
          "select set_config('request.jwt.claims', $1, true)",
          [JSON.stringify({ sub: ids.owner })],
        );
      }

      const taken = await receive(first, orders.first.orderId, [
        { lineId: orders.first.lineIds[0], quantity: "5" },
      ]);
      expect(taken.rows[0]?.receipt_number).toBe(receiptNumber(base + 1));

      // The second receiver waits on the counter row the first transaction holds.
      const blocked = receive(second, orders.second.orderId, [
        { lineId: orders.second.lineIds[0], quantity: "5" },
      ]);

      await new Promise((resolve) => setTimeout(resolve, 150));
      await first.query("commit");

      const queued = await blocked;
      await second.query("commit");

      expect(queued.rows[0]?.receipt_number).toBe(receiptNumber(base + 2));
    } finally {
      first.release();
      second.release();
    }

    // On the rows themselves, not only in what the function returned.
    const stored = await pool.query<{ receipt_number: string }>(
      `select receipt_number from purchase_receipts
        where purchase_order_id = any($1::uuid[])
        order by receipt_number`,
      [[orders.first.orderId, orders.second.orderId]],
    );
    expect(stored.rows.map((row) => row.receipt_number)).toEqual([
      receiptNumber(base + 1),
      receiptNumber(base + 2),
    ]);
    expect(await counter(pool)).toBe(base + 2);
  });
});

describe("evidence and delivered by", () => {
  it("records who handed the delivery over, trimmed", async () => {
    const result = await asUser(ids.owner, async (client) => {
      const { orderId, lineIds } = await createOrder(client);
      const receipt = await receive(
        client,
        orderId,
        [{ lineId: lineIds[0], quantity: "1" }],
        { deliveredBy: "  Sam from the depot  " },
      );
      const stored = await client.query<{ delivered_by: string | null }>(
        "select delivered_by from purchase_receipts where id = $1",
        [receipt.rows[0]?.receipt_id],
      );
      return stored.rows[0]?.delivered_by;
    });

    expect(result).toBe("Sam from the depot");
  });

  it("links an order photo to the line it proves, once", async () => {
    const result = await asUser(ids.owner, async (client) => {
      const { orderId, lineIds } = await createOrder(client);
      const attachmentId = await addAttachment(client, orderId, {
        lineId: lineIds[0],
      });

      const receipt = await receive(
        client,
        orderId,
        [
          {
            lineId: lineIds[0],
            quantity: "4",
            accepted: "2",
            damaged: "2",
            reason: "Two crates crushed",
          },
        ],
        // The same photo listed twice is still one link.
        { evidence: { [lineIds[0]]: [attachmentId, attachmentId] } },
      );

      const evidence = await client.query<{
        receipt_line_id: string;
        purchase_order_line_id: string;
        attachment_id: string;
        storage_path: string;
      }>(
        `select e.receipt_line_id, l.purchase_order_line_id, e.attachment_id,
                a.storage_path
           from purchase_receipt_line_evidence e
           join purchase_order_attachments a
             on a.business_id = e.business_id and a.id = e.attachment_id
           join purchase_receipt_lines l
             on l.business_id = e.business_id and l.id = e.receipt_line_id
          where l.receipt_id = $1`,
        [receipt.rows[0]?.receipt_id],
      );

      return {
        receiptLineId: evidence.rows[0]?.receipt_line_id,
        // The evidence rows hang off the receipt line, which points at the order
        // line the photo was chosen for.
        orderLineId: evidence.rows[0]?.purchase_order_line_id,
        attachmentId: evidence.rows[0]?.attachment_id,
        storedPath: evidence.rows[0]?.storage_path,
        expectedLineId: lineIds[0],
        expectedAttachmentId: attachmentId,
        count: evidence.rows.length,
        attachmentPath: (
          await client.query<{ storage_path: string }>(
            "select storage_path from purchase_order_attachments where id = $1",
            [attachmentId],
          )
        ).rows[0]?.storage_path,
      };
    });

    expect(result.count).toBe(1);
    expect(result.orderLineId).toBe(result.expectedLineId);
    expect(result.receiptLineId).toBeTruthy();
    expect(result.attachmentId).toBe(result.expectedAttachmentId);
    expect(result.storedPath).toBe(result.attachmentPath);
  });

  it("records the delivery's own photos once, on the receipt itself", async () => {
    const result = await asUser(ids.owner, async (client) => {
      const { orderId, lineIds } = await createOrder(client);
      const first = await addAttachment(client, orderId);
      const second = await addAttachment(client, orderId);

      const receipt = await receive(
        client,
        orderId,
        [{ lineId: lineIds[0], quantity: "1" }],
        { deliveryPhotos: [first, second] },
      );

      const photos = await client.query(
        `select attachment_id from purchase_receipt_photos
          where receipt_id = $1`,
        [receipt.rows[0]?.receipt_id],
      );
      const evidence = await client.query(
        `select 1 from purchase_receipt_line_evidence e
           join purchase_receipt_lines l
             on l.business_id = e.business_id and l.id = e.receipt_line_id
          where l.receipt_id = $1`,
        [receipt.rows[0]?.receipt_id],
      );

      return { photos: photos.rowCount, evidence: evidence.rowCount };
    });

    // The delivery's photos hang off the receipt, not off the line, so the sheet
    // prints them after the lines rather than once per line.
    expect(result).toEqual({ photos: 2, evidence: 0 });
  });

  it("refuses a fourth delivery photo and leaves no receipt", async () => {
    const result = await asUser(ids.owner, async (client) => {
      const { orderId, lineIds } = await createOrder(client);
      const photos: string[] = [];
      for (let index = 0; index < 4; index += 1) {
        photos.push(await addAttachment(client, orderId));
      }

      const error = await captureError(client, () =>
        receive(client, orderId, [{ lineId: lineIds[0], quantity: "1" }], {
          deliveryPhotos: photos,
        }),
      );
      return { error, receipts: await receiptCount(client, orderId) };
    });

    expect(result.error.code).toBe("22023");
    expect(result.error.message).toBe(
      "A delivery carries at most three photos.",
    );
    expect(result.receipts).toBe(0);
  });

  it("refuses a photo from another order and leaves no receipt", async () => {
    const result = await asUser(ids.owner, async (client) => {
      const first = await createOrder(client, { supplierId: ids.supplier });
      const second = await createOrder(client, {
        supplierId: ids.secondSupplier,
      });
      const foreignPhoto = await addAttachment(client, second.orderId, {
        lineId: second.lineIds[0],
      });
      const before = await counter(client);

      const error = await captureError(client, () =>
        receive(
          client,
          first.orderId,
          [{ lineId: first.lineIds[0], quantity: "1" }],
          { evidence: { [first.lineIds[0]]: [foreignPhoto] } },
        ),
      );

      return {
        error,
        before,
        receipts: await receiptCount(client, first.orderId),
        after: await counter(client),
      };
    });

    expect(result.error.code).toBe("22023");
    expect(result.error.message).toBe(
      "A photo can only prove the line it was taken for.",
    );
    expect(result.receipts).toBe(0);
    expect(result.after).toBe(result.before);
  });

  it("refuses a photo from another business with the same message", async () => {
    const result = await asUser(ids.owner, async (client) => {
      const { orderId, lineIds } = await createOrder(client);
      const error = await captureError(client, () =>
        receive(client, orderId, [{ lineId: lineIds[0], quantity: "1" }], {
          evidence: { [lineIds[0]]: [ids.otherAttachment] },
        }),
      );
      return { error, receipts: await receiptCount(client, orderId) };
    });

    expect(result.error.code).toBe("22023");
    expect(result.error.message).toBe(
      "A photo can only prove the line it was taken for.",
    );
    expect(result.receipts).toBe(0);
  });

  it("refuses evidence for a line that is not in the receipt", async () => {
    const result = await asUser(ids.owner, async (client) => {
      const { orderId, lineIds } = await createOrder(client, {
        lines: [
          { productId: ids.product, quantity: "5", unitCost: "4.20" },
          { productId: ids.secondProduct, quantity: "5", unitCost: "3.10" },
        ],
      });
      const attachmentId = await addAttachment(client, orderId);

      const error = await captureError(client, () =>
        receive(client, orderId, [{ lineId: lineIds[0], quantity: "1" }], {
          evidence: { [lineIds[1]]: [attachmentId] },
        }),
      );
      return { error, receipts: await receiptCount(client, orderId) };
    });

    expect(result.error.code).toBe("22023");
    expect(result.error.message).toContain("not on this receipt");
    expect(result.receipts).toBe(0);
  });

  it("keeps a cited photo, and still removes an unreferenced one", async () => {
    const result = await asUser(ids.owner, async (client) => {
      const { orderId, lineIds } = await createOrder(client);
      const cited = await addAttachment(client, orderId, {
        lineId: lineIds[0],
      });
      const spare = await addAttachment(client, orderId, {
        lineId: lineIds[0],
      });

      await receive(client, orderId, [{ lineId: lineIds[0], quantity: "1" }], {
        evidence: { [lineIds[0]]: [cited] },
      });

      const blocked = await captureError(client, () =>
        client.query("delete from purchase_order_attachments where id = $1", [
          cited,
        ]),
      );
      const kept = await client.query<{ n: number }>(
        "select count(*)::int as n from purchase_order_attachments where id = $1",
        [cited],
      );
      const removed = await client.query(
        "delete from purchase_order_attachments where id = $1",
        [spare],
      );

      return {
        blocked,
        kept: kept.rows[0]?.n,
        removed: removed.rowCount,
      };
    });

    expect(result.blocked.code).toBe("23503");
    expect(result.kept).toBe(1);
    expect(result.removed).toBe(1);
  });

  it("holds a stored photo to the downscaled shape and its own path", async () => {
    const result = await asUser(ids.owner, async (client) => {
      const { orderId } = await createOrder(client);

      const attempts = {
        svg: () =>
          addAttachment(client, orderId, { mimeType: "image/svg+xml" }),
        oversized: () => addAttachment(client, orderId, { sizeBytes: 400_000 }),
        large: () => addAttachment(client, orderId, { width: 2000 }),
        foreignPath: () =>
          addAttachment(client, orderId, {
            storagePath: attachmentPath(ids.otherBusiness, orderId),
          }),
      };

      const codes: Record<string, string> = {};
      for (const [name, run] of Object.entries(attempts)) {
        codes[name] = (await captureError(client, run)).code;
      }
      return codes;
    });

    expect(result).toEqual({
      svg: "23514",
      oversized: "23514",
      large: "23514",
      foreignPath: "23514",
    });
  });
});

describe("document settings", () => {
  it("lets an owner write branding and receipt options, with defaults", async () => {
    const result = await asUser(ids.owner, async (client) => {
      const created = await client.query<{
        logo_path: string;
        abn: string;
        document_email: string;
        receipt_footer: string;
        receipt_show_amounts: boolean;
        receipt_show_signatures: boolean;
      }>(
        `insert into business_document_settings
           (business_id, logo_path, document_address, abn, document_email,
            receipt_footer)
         values ($1, $2, '12 Test Street', '51824753556', 'hello@example.invalid',
                 'Thanks for your delivery.')
         returning logo_path, abn, document_email, receipt_footer,
                   receipt_show_amounts, receipt_show_signatures`,
        [ids.business, `${ids.business}/branding/logo.png`],
      );
      return created.rows[0];
    });

    expect(result).toEqual({
      logo_path: `${ids.business}/branding/logo.png`,
      abn: "51824753556",
      document_email: "hello@example.invalid",
      receipt_footer: "Thanks for your delivery.",
      receipt_show_amounts: true,
      receipt_show_signatures: true,
    });
  });

  it("refuses settings for another business and a logo outside the tenant", async () => {
    const result = await asUser(ids.owner, async (client) => {
      const foreignRow = await captureError(client, () =>
        client.query(
          "insert into business_document_settings (business_id) values ($1)",
          [ids.otherBusiness],
        ),
      );
      const foreignLogo = await captureError(client, () =>
        client.query(
          `insert into business_document_settings (business_id, logo_path)
           values ($1, $2)`,
          [ids.business, `${ids.otherBusiness}/branding/logo.png`],
        ),
      );
      const badAbn = await captureError(client, () =>
        client.query(
          `insert into business_document_settings (business_id, abn)
           values ($1, '123')`,
          [ids.business],
        ),
      );
      const seen = await client.query<{ n: number }>(
        "select count(*)::int as n from business_document_settings where business_id = $1",
        [ids.otherBusiness],
      );
      return {
        foreignRow: foreignRow.code,
        foreignLogo: foreignLogo.code,
        badAbn: badAbn.code,
        seen: seen.rows[0]?.n,
      };
    });

    expect(result.foreignRow).toBe("42501");
    expect(result.foreignLogo).toBe("23514");
    expect(result.badAbn).toBe("23514");
    expect(result.seen).toBe(0);
  });

  it("refuses staff writes and leaves an owner's settings readable", async () => {
    // A committed row, because the staff session is a different transaction.
    await asUser(
      ids.owner,
      async (client) => {
        await client.query(
          `insert into business_document_settings (business_id, receipt_footer)
           values ($1, 'Owner footer')`,
          [ids.business],
        );
      },
      { commit: true },
    );

    const result = await asUser(ids.staff, async (client) => {
      const inserted = await captureError(client, () =>
        client.query(
          `insert into business_document_settings (business_id, receipt_footer)
           values ($1, 'Staff footer')`,
          [ids.business],
        ),
      );
      const updated = await client.query(
        `update business_document_settings set receipt_show_amounts = false
          where business_id = $1`,
        [ids.business],
      );
      const read = await client.query<{ receipt_footer: string }>(
        "select receipt_footer from business_document_settings where business_id = $1",
        [ids.business],
      );
      return {
        inserted: inserted.code,
        updated: updated.rowCount,
        footer: read.rows[0]?.receipt_footer,
      };
    });

    expect(result.inserted).toBe("42501");
    expect(result.updated).toBe(0);
    expect(result.footer).toBe("Owner footer");

    await pool.query(
      "delete from business_document_settings where business_id = $1",
      [ids.business],
    );
  });
});

describe("demo reset", () => {
  it("clears receipts, evidence, photos, the counter and settings, and renumbers from one", async () => {
    await asUser(
      ids.owner,
      async (client) => {
        const { orderId, lineIds } = await createOrder(client);
        const attachmentId = await addAttachment(client, orderId, {
          lineId: lineIds[0],
        });
        const deliveryPhoto = await addAttachment(client, orderId);
        await receive(
          client,
          orderId,
          [{ lineId: lineIds[0], quantity: "2" }],
          {
            evidence: { [lineIds[0]]: [attachmentId] },
            deliveryPhotos: [deliveryPhoto],
          },
        );
        await client.query(
          `insert into business_document_settings (business_id, receipt_footer)
         values ($1, 'Before reset')`,
          [ids.business],
        );

        await client.query(
          "select private.reset_demo_business($1, $2::jsonb)",
          [ids.business, JSON.stringify(RESET_PAYLOAD)],
        );

        const cleared = await client.query<{
          receipts: number;
          evidence: number;
          receipt_photos: number;
          attachments: number;
          counters: number;
          settings: number;
        }>(
          `select
           (select count(*)::int from purchase_receipts where business_id = $1) as receipts,
           (select count(*)::int from purchase_receipt_line_evidence where business_id = $1) as evidence,
           (select count(*)::int from purchase_receipt_photos where business_id = $1) as receipt_photos,
           (select count(*)::int from purchase_order_attachments where business_id = $1) as attachments,
           (select count(*)::int from business_receipt_counters where business_id = $1) as counters,
           (select count(*)::int from business_document_settings where business_id = $1) as settings`,
          [ids.business],
        );

        const restarted = await client.query<{
          order_id: string;
          line_id: string;
        }>(
          `select po.id as order_id, l.id as line_id
           from purchase_orders po
           join purchase_order_lines l on l.purchase_order_id = po.id
          where po.business_id = $1 and po.order_number = 'PO-RST-1'`,
          [ids.business],
        );

        const receipt = await receive(client, restarted.rows[0].order_id, [
          { lineId: restarted.rows[0].line_id, quantity: "6" },
        ]);

        expect(cleared.rows[0]).toEqual({
          receipts: 0,
          evidence: 0,
          receipt_photos: 0,
          attachments: 0,
          counters: 0,
          settings: 0,
        });
        expect(receipt.rows[0]?.receipt_number).toBe("RCPT-0001");
      },
      { commit: true },
    );
  });
});
