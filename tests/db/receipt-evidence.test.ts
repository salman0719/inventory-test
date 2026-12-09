import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Pool } from "pg";
import { databaseUrl } from "../../db/env";
import { receiveDelivery } from "../../src/lib/purchase-orders";
import { getReceiptDocument } from "../../src/lib/receipts";

/**
 * Per-line photo evidence (slice S5, R5/R10) through the paths the app uses.
 *
 * The receiving function's own refusals are covered in `receipt-documents.test.ts`;
 * this file is about the wire between the form and that function: the evidence map
 * `receiveDelivery` builds from the selected photo ids, and the appendix data
 * `getReceiptDocument` reads back. A photo on another order must still be refused,
 * with the receipt it would have numbered left unwritten.
 */

const pool = new Pool({ connectionString: databaseUrl(), max: 4 });

const ids = {
  business: randomUUID(),
  owner: randomUUID(),
  staff: randomUUID(),
  supplier: randomUUID(),
  otherSupplier: randomUUID(),
  tomatoes: randomUUID(),
  milk: randomUUID(),
  order: randomUUID(),
  otherOrder: randomUUID(),
  lineTomatoes: randomUUID(),
  lineMilk: randomUUID(),
  otherLine: randomUUID(),
  photoA: randomUUID(),
  photoB: randomUUID(),
  deliveryPhoto: randomUUID(),
  foreignPhoto: randomUUID(),
};

const businessIds = [ids.business];
const userIds = [ids.owner, ids.staff];

function photoPath(orderId: string, photoId: string): string {
  return `${ids.business}/purchase-orders/${orderId}/${photoId}.jpg`;
}

beforeAll(async () => {
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query(
      `insert into businesses (id, name, business_type)
       values ($1, 'Evidence Cafe', 'cafe')`,
      [ids.business],
    );
    await client.query(
      `insert into auth.users (id, email) values
         ($1, 'evidence-owner@test.invalid'), ($2, 'evidence-staff@test.invalid')`,
      userIds,
    );
    await client.query(
      `insert into business_members (business_id, user_id, role) values
         ($1, $2, 'owner'), ($1, $3, 'staff')`,
      [ids.business, ids.owner, ids.staff],
    );
    await client.query(
      `insert into suppliers (id, business_id, name) values
         ($1, $3, 'Evidence Produce'), ($2, $3, 'Evidence Dairy')`,
      [ids.supplier, ids.otherSupplier, ids.business],
    );
    await client.query(
      `insert into products (id, business_id, name, sku, unit_of_measure, cost_price)
       values ($1, $2, 'Tomatoes', 'EVI-1', 'kg', 4.50),
              ($3, $2, 'Milk', 'EVI-2', 'bottle', 2.00)`,
      [ids.tomatoes, ids.business, ids.milk],
    );
    await client.query(
      `insert into purchase_orders
         (id, business_id, supplier_id, order_number, status)
       values ($1, $2, $3, 'PO-EVI-1', 'ordered'),
              ($4, $2, $5, 'PO-EVI-2', 'ordered')`,
      [
        ids.order,
        ids.business,
        ids.supplier,
        ids.otherOrder,
        ids.otherSupplier,
      ],
    );
    await client.query(
      `insert into purchase_order_lines
         (id, business_id, purchase_order_id, product_id, quantity_ordered, unit_cost)
       values ($1, $3, $4, $5, 10, 4.50),
              ($2, $3, $4, $6, 5, 2.00),
              ($7, $3, $8, $6, 5, 2.00)`,
      [
        ids.lineTomatoes,
        ids.lineMilk,
        ids.business,
        ids.order,
        ids.tomatoes,
        ids.milk,
        ids.otherLine,
        ids.otherOrder,
      ],
    );

    await client.query(
      `insert into purchase_order_attachments
         (id, business_id, purchase_order_id, purchase_order_line_id,
          storage_path, mime_type, size_bytes, width, height, created_by,
          created_at)
       values ($1, $4, $5, $11, $6, 'image/jpeg', 240000, 1600, 1200, $7,
               '2026-11-02T10:00:00Z'),
              ($2, $4, $5, $11, $8, 'image/jpeg', 180000, 1200, 1600, $7,
               '2026-11-02T10:05:00Z'),
              ($3, $4, $9, $12, $10, 'image/jpeg', 150000, 1600, 1600, $7,
               '2026-11-02T10:10:00Z'),
              ($13, $4, $5, null, $14, 'image/jpeg', 120000, 1600, 1200, $7,
               '2026-11-02T10:15:00Z')`,
      [
        ids.photoA,
        ids.photoB,
        ids.foreignPhoto,
        ids.business,
        ids.order,
        photoPath(ids.order, ids.photoA),
        ids.owner,
        photoPath(ids.order, ids.photoB),
        ids.otherOrder,
        photoPath(ids.otherOrder, ids.foreignPhoto),
        ids.lineTomatoes,
        ids.otherLine,
        ids.deliveryPhoto,
        photoPath(ids.order, ids.deliveryPhoto),
      ],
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
  await pool.query("delete from businesses where id = any($1::uuid[])", [
    businessIds,
  ]);
  await pool.query("delete from auth.users where id = any($1::uuid[])", [
    userIds,
  ]);
  await pool.end();
});

async function receiptIds(orderId: string): Promise<string[]> {
  const result = await pool.query<{ id: string }>(
    "select id from purchase_receipts where purchase_order_id = $1 order by received_at",
    [orderId],
  );
  return result.rows.map((row) => row.id);
}

describe("per-line photo evidence", () => {
  it("records the chosen photos against the receipt's own lines", async () => {
    const result = await receiveDelivery(ids.owner, ids.business, {
      orderId: ids.order,
      idempotencyKey: randomUUID(),
      deliveryPhotos: [ids.deliveryPhoto],
      lines: [
        {
          lineId: ids.lineTomatoes,
          accepted: "4",
          damaged: "1",
          rejected: "0",
          reason: "One crate crushed",
          photos: [ids.photoA, ids.photoB],
        },
      ],
    });

    expect(result.ok).toBe(true);

    const [receiptId] = await receiptIds(ids.order);
    expect(receiptId).toBeTruthy();

    const document = await getReceiptDocument(
      ids.owner,
      ids.business,
      receiptId ?? "",
      { canSeePrices: true },
    );
    expect(document).not.toBeNull();

    // Both photos, in the order they were added, and both hanging off the receipt
    // line the tomatoes were received on — not off the order line the form named.
    expect(document?.evidence.map((photo) => photo.id)).toEqual([
      ids.photoA,
      ids.photoB,
    ]);

    const tomatoesLine = document?.lines.find(
      (line) => line.productName === "Tomatoes",
    );
    expect(
      document?.evidence.every((photo) => photo.lineId === tomatoesLine?.id),
    ).toBe(true);
    expect(document?.evidence[0]?.width).toBe(1600);
    expect(document?.evidence[0]?.caption).toBeNull();

    // The delivery's own photo is cited by the receipt, once, not by a line.
    expect(document?.deliveryPhotos.map((photo) => photo.id)).toEqual([
      ids.deliveryPhoto,
    ]);
  });

  it("refuses a photo from another order and records no second receipt", async () => {
    const before = await receiptIds(ids.order);

    const result = await receiveDelivery(ids.owner, ids.business, {
      orderId: ids.order,
      idempotencyKey: randomUUID(),
      deliveryPhotos: [],
      lines: [
        {
          lineId: ids.lineMilk,
          accepted: "1",
          damaged: "0",
          rejected: "0",
          reason: "",
          photos: [ids.foreignPhoto],
        },
      ],
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain(
        "A photo can only prove the line it was taken for.",
      );
    }
    expect(await receiptIds(ids.order)).toEqual(before);
  });

  it("lets staff cite an existing photo on another order", async () => {
    const result = await receiveDelivery(ids.staff, ids.business, {
      orderId: ids.otherOrder,
      idempotencyKey: randomUUID(),
      deliveryPhotos: [],
      lines: [
        {
          lineId: ids.otherLine,
          accepted: "2",
          damaged: "0",
          rejected: "0",
          reason: "",
          photos: [ids.foreignPhoto],
        },
      ],
    });

    expect(result.ok).toBe(true);

    const [receiptId] = await receiptIds(ids.otherOrder);
    const document = await getReceiptDocument(
      ids.staff,
      ids.business,
      receiptId ?? "",
    );
    expect(document?.evidence.map((photo) => photo.id)).toEqual([
      ids.foreignPhoto,
    ]);
    // A staff receipt with no money columns still prints its photo appendix.
    expect(document?.totals).toBeNull();
  });
});
