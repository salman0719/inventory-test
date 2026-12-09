import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Pool } from "pg";
import { databaseUrl } from "../../db/env";
import {
  getReceiptsPage,
  listReceipts,
  listReceiptSuppliers,
} from "../../src/lib/receipts";

/**
 * The receipts list (slice S3, R3/D7) against real Postgres.
 *
 * The list is a read, so what it needs a database for is the shape of the answer:
 * the damage and photo counts are per receipt rather than per line, the search
 * spans three columns that live in three tables, and the value column is decided by
 * the reader rather than by the screen. Everything is committed once in `beforeAll`
 * and read back through the application's own functions, as `app_user` sees it.
 */

const pool = new Pool({ connectionString: databaseUrl(), max: 4 });

const ids = {
  business: randomUUID(),
  otherBusiness: randomUUID(),
  owner: randomUUID(),
  staff: randomUUID(),
  viewer: randomUUID(),
  otherOwner: randomUUID(),
  produce: randomUUID(),
  dairy: randomUUID(),
  otherSupplier: randomUUID(),
  tomatoes: randomUUID(),
  milk: randomUUID(),
  otherBeans: randomUUID(),
  orderProduce: randomUUID(),
  orderDairy: randomUUID(),
  otherOrder: randomUUID(),
  lineTomatoes: randomUUID(),
  lineMilk: randomUUID(),
  lineDairy: randomUUID(),
  firstReceipt: randomUUID(),
  secondReceipt: randomUUID(),
  otherReceipt: randomUUID(),
  attachment: randomUUID(),
};

const businessIds = [ids.business, ids.otherBusiness];
const userIds = [ids.owner, ids.staff, ids.viewer, ids.otherOwner];

/**
 * The three receipts are written directly as the owner role: this file is about
 * what the list reads, and the receiving function that writes these rows has its
 * own tests in `receipt-documents.test.ts`.
 */
beforeAll(async () => {
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query(
      `insert into businesses (id, name, business_type)
       values ($1, 'List Cafe', 'cafe'), ($2, 'List Shop', 'retail')`,
      businessIds,
    );
    await client.query(
      `insert into auth.users (id, email) values
         ($1, 'list-owner@test.invalid'), ($2, 'list-staff@test.invalid'),
         ($3, 'list-viewer@test.invalid'), ($4, 'list-other@test.invalid')`,
      userIds,
    );
    // The receiver's name in the list is the shared lookup's answer, so the owner
    // is the one account with a full name; the others fall back to their address.
    await client.query(
      `update auth.users set raw_user_meta_data = '{"full_name": "Amina Haddad"}'
        where id = $1`,
      [ids.owner],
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
         ($1, $2, 'List Produce'), ($3, $2, 'List Dairy'),
         ($4, $5, 'Other Grocer')`,
      [
        ids.produce,
        ids.business,
        ids.dairy,
        ids.otherSupplier,
        ids.otherBusiness,
      ],
    );
    await client.query(
      `insert into products (id, business_id, name, sku, unit_of_measure, cost_price)
       values ($1, $2, 'Tomatoes', 'LST-1', 'kg', 4.50),
              ($3, $2, 'Milk', 'LST-2', 'bottle', 2.00),
              ($4, $5, 'Other beans', 'LST-3', 'kg', 20.00)`,
      [ids.tomatoes, ids.business, ids.milk, ids.otherBeans, ids.otherBusiness],
    );

    await client.query(
      `insert into purchase_orders
         (id, business_id, supplier_id, order_number, status) values
         ($1, $2, $3, 'PO-LIST-1', 'received'),
         ($4, $2, $5, 'PO-LIST-2', 'received'),
         ($6, $7, $8, 'PO-LIST-OTHER', 'received')`,
      [
        ids.orderProduce,
        ids.business,
        ids.produce,
        ids.orderDairy,
        ids.dairy,
        ids.otherOrder,
        ids.otherBusiness,
        ids.otherSupplier,
      ],
    );
    await client.query(
      `insert into purchase_order_lines
         (id, business_id, purchase_order_id, product_id, quantity_ordered, unit_cost)
       values ($1, $2, $3, $4, 10, 4.50),
              ($5, $2, $3, $6, 5, 2.00),
              ($7, $2, $8, $6, 6, 2.00)`,
      [
        ids.lineTomatoes,
        ids.business,
        ids.orderProduce,
        ids.tomatoes,
        ids.lineMilk,
        ids.milk,
        ids.lineDairy,
        ids.orderDairy,
      ],
    );

    await client.query(
      `insert into purchase_receipts
         (id, business_id, purchase_order_id, received_at, received_by,
          idempotency_key, receipt_number) values
         ($1, $2, $3, '2026-11-02T10:00:00Z', $4, $5, 'RCPT-0001'),
         ($6, $2, $7, '2026-11-20T09:00:00Z', $8, $9, 'RCPT-0002'),
         ($10, $11, $12, '2026-11-10T12:00:00Z', $13, $14, 'RCPT-0001')`,
      [
        ids.firstReceipt,
        ids.business,
        ids.orderProduce,
        ids.owner,
        randomUUID(),
        ids.secondReceipt,
        ids.orderDairy,
        ids.staff,
        randomUUID(),
        ids.otherReceipt,
        ids.otherBusiness,
        ids.otherOrder,
        ids.otherOwner,
        randomUUID(),
      ],
    );
    await client.query(
      `insert into purchase_receipt_lines
         (id, business_id, receipt_id, purchase_order_line_id,
          quantity_received, quantity_accepted, quantity_damaged,
          quantity_rejected, discrepancy_reason, unit_cost) values
         ($1, $2, $3, $4, 4, 3, 1, 0, 'One crate crushed', 4.50),
         ($5, $2, $3, $6, 2, 1.5, 0, 0.5, 'Two bottles short-dated', 2.00),
         ($7, $2, $8, $9, 6, 6, 0, 0, null, 2.00)`,
      [
        ids.lineTomatoes,
        ids.business,
        ids.firstReceipt,
        ids.lineTomatoes,
        ids.lineMilk,
        ids.lineMilk,
        ids.lineDairy,
        ids.secondReceipt,
        ids.lineDairy,
      ],
    );

    // One photo cited by the first receipt's line: the count is the photo, not the
    // number of evidence rows.
    await client.query(
      `insert into purchase_order_attachments
         (id, business_id, purchase_order_id, storage_path, mime_type,
          size_bytes, width, height, created_by)
       values ($1, $2, $3, $4, 'image/jpeg', 120000, 1600, 1200, $5)`,
      [
        ids.attachment,
        ids.business,
        ids.orderProduce,
        `${ids.business}/purchase-orders/${ids.orderProduce}/${randomUUID()}.jpg`,
        ids.owner,
      ],
    );
    await client.query(
      `insert into purchase_receipt_line_evidence
         (business_id, receipt_line_id, attachment_id)
       values ($1, $2, $3)`,
      [ids.business, ids.lineTomatoes, ids.attachment],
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

const ownerRead = {
  search: "",
  supplierId: "",
  from: "",
  to: "",
  canSeePrices: true,
};

describe("the receipts list", () => {
  it("reads a receipt with the counts the row prints", async () => {
    const receipts = await listReceipts(ids.owner, ids.business, ownerRead);
    const first = receipts.find((receipt) => receipt.number === "RCPT-0001");

    expect(receipts).toHaveLength(2);
    expect(first).toEqual({
      id: ids.firstReceipt,
      number: "RCPT-0001",
      receivedAt: "2026-11-02T10:00:00.000Z",
      receivedBy: "Amina Haddad",
      order: { id: ids.orderProduce, number: "PO-LIST-1" },
      supplier: { id: ids.produce, name: "List Produce" },
      // Two lines, not the four rows a plain join would produce.
      lineCount: 2,
      damaged: "1.000",
      rejected: "0.500",
      photoCount: 1,
      // 3 × 4.50 + 1.5 × 2.00: accepted quantities only.
      acceptedValue: "16.50",
    });
  });

  it("finds a receipt by number, order and supplier", async () => {
    const numbers = async (search: string) =>
      (
        await listReceipts(ids.owner, ids.business, { ...ownerRead, search })
      ).map((receipt) => receipt.number);

    expect(await numbers("RCPT-0002")).toEqual(["RCPT-0002"]);
    expect(await numbers("PO-LIST-1")).toEqual(["RCPT-0001"]);
    expect(await numbers("dairy")).toEqual(["RCPT-0002"]);
    // A prefix matches, and the search is not anchored to one column.
    expect(await numbers("rcpt")).toEqual(["RCPT-0002", "RCPT-0001"]);
    expect(await numbers("nothing like this")).toEqual([]);
  });

  it("filters to one supplier", async () => {
    const receipts = await listReceipts(ids.owner, ids.business, {
      ...ownerRead,
      supplierId: ids.dairy,
    });
    expect(receipts.map((receipt) => receipt.number)).toEqual(["RCPT-0002"]);
  });

  it("filters by received date, counting the last day whole", async () => {
    const on = async (from: string, to: string) =>
      (
        await listReceipts(ids.owner, ids.business, { ...ownerRead, from, to })
      ).map((receipt) => receipt.number);

    expect(await on("2026-11-02", "2026-11-02")).toEqual(["RCPT-0001"]);
    expect(await on("2026-11-02", "")).toEqual(["RCPT-0002", "RCPT-0001"]);
    // The bound is the day, not midnight: a receipt received later that day is in.
    expect(await on("", "2026-11-02")).toEqual(["RCPT-0001"]);
    expect(await on("2026-11-03", "2026-11-19")).toEqual([]);
  });

  it("lists the newest receipt first", async () => {
    const receipts = await listReceipts(ids.owner, ids.business, ownerRead);
    expect(receipts.map((receipt) => receipt.receivedAt)).toEqual([
      "2026-11-20T09:00:00.000Z",
      "2026-11-02T10:00:00.000Z",
    ]);
  });

  it("gives the value to the owner and no money to anyone else", async () => {
    const staff = await listReceipts(ids.staff, ids.business, {
      ...ownerRead,
      canSeePrices: false,
    });
    const viewer = await listReceipts(ids.viewer, ids.business, {
      ...ownerRead,
      canSeePrices: false,
    });

    expect(staff).toHaveLength(2);
    expect(staff.every((receipt) => receipt.acceptedValue === null)).toBe(true);
    expect(viewer.every((receipt) => receipt.acceptedValue === null)).toBe(
      true,
    );
    // The counts a staff member needs are still there.
    expect(
      staff.find((receipt) => receipt.number === "RCPT-0001"),
    ).toMatchObject({ lineCount: 2, damaged: "1.000", rejected: "0.500" });
  });

  it("keeps another business's receipts out of the list and its filters", async () => {
    const mine = await listReceipts(ids.owner, ids.business, ownerRead);
    // "Produce" names a supplier in the first business and nothing in the second.
    const theirs = await listReceipts(ids.otherOwner, ids.otherBusiness, {
      ...ownerRead,
      search: "Produce",
    });

    expect(mine.map((receipt) => receipt.id)).not.toContain(ids.otherReceipt);
    expect(theirs).toEqual([]);
  });

  it("offers the filter only the suppliers that have a receipt", async () => {
    const suppliers = await listReceiptSuppliers(ids.owner, ids.business);
    expect(suppliers).toEqual([
      { id: ids.dairy, name: "List Dairy" },
      { id: ids.produce, name: "List Produce" },
    ]);
  });

  it("reads the list and its supplier filter in one round trip", async () => {
    const page = await getReceiptsPage(ids.owner, ids.business, ownerRead);
    expect(page.receipts).toHaveLength(2);
    expect(page.suppliers).toHaveLength(2);
  });
});
