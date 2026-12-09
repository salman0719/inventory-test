import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Pool } from "pg";
import { databaseUrl } from "../../db/env";
import {
  findOrderPhotoPath,
  listOrderPhotos,
  removeOrderPhoto,
} from "../../src/lib/order-photos";
import { getPurchaseOrder } from "../../src/lib/purchase-orders";

/**
 * The order photos (slice S4, R4/R10/R11) against real Postgres.
 *
 * Two things here are database behaviour rather than view behaviour: the count the
 * order list prints is per photo, and a photo a receipt cites cannot be deleted.
 * The citation refusal is asserted twice — through the application's own function,
 * which is what prints "Used by RCPT-0007", and with a plain delete, so the foreign
 * key is shown to be the authority rather than the check above it.
 */

const pool = new Pool({ connectionString: databaseUrl(), max: 4 });

const ids = {
  business: randomUUID(),
  otherBusiness: randomUUID(),
  owner: randomUUID(),
  staff: randomUUID(),
  otherOwner: randomUUID(),
  supplier: randomUUID(),
  product: randomUUID(),
  order: randomUUID(),
  line: randomUUID(),
  receipt: randomUUID(),
  receiptLine: randomUUID(),
  citedPhoto: randomUUID(),
  freePhoto: randomUUID(),
  deliveryPhoto: randomUUID(),
};

const businessIds = [ids.business, ids.otherBusiness];
const userIds = [ids.owner, ids.staff, ids.otherOwner];

const citedPath = `${ids.business}/purchase-orders/${ids.order}/${ids.citedPhoto}.jpg`;
const freePath = `${ids.business}/purchase-orders/${ids.order}/${ids.freePhoto}.jpg`;
const deliveryPath = `${ids.business}/purchase-orders/${ids.order}/${ids.deliveryPhoto}.jpg`;

beforeAll(async () => {
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query(
      `insert into businesses (id, name, business_type)
       values ($1, 'Photo Cafe', 'cafe'), ($2, 'Photo Shop', 'retail')`,
      businessIds,
    );
    await client.query(
      `insert into auth.users (id, email) values
         ($1, 'photo-owner@test.invalid'), ($2, 'photo-staff@test.invalid'),
         ($3, 'photo-other@test.invalid')`,
      userIds,
    );
    await client.query(
      `insert into business_members (business_id, user_id, role) values
         ($1, $2, 'owner'), ($1, $3, 'staff'), ($4, $5, 'owner')`,
      [ids.business, ids.owner, ids.staff, ids.otherBusiness, ids.otherOwner],
    );
    await client.query(
      `insert into suppliers (id, business_id, name)
       values ($1, $2, 'Photo Produce')`,
      [ids.supplier, ids.business],
    );
    await client.query(
      `insert into products (id, business_id, name, sku, unit_of_measure, cost_price)
       values ($1, $2, 'Tomatoes', 'PHO-1', 'kg', 4.50)`,
      [ids.product, ids.business],
    );
    await client.query(
      `insert into purchase_orders
         (id, business_id, supplier_id, order_number, status)
       values ($1, $2, $3, 'PO-PHOTO-1', 'received')`,
      [ids.order, ids.business, ids.supplier],
    );
    await client.query(
      `insert into purchase_order_lines
         (id, business_id, purchase_order_id, product_id, quantity_ordered,
          received_quantity, unit_cost)
       values ($1, $2, $3, $4, 10, 10, 4.50)`,
      [ids.line, ids.business, ids.order, ids.product],
    );
    await client.query(
      `insert into purchase_receipts
         (id, business_id, purchase_order_id, received_at, received_by,
          idempotency_key, receipt_number)
       values ($1, $2, $3, '2026-11-02T10:00:00Z', $4, $5, 'RCPT-0007')`,
      [ids.receipt, ids.business, ids.order, ids.owner, randomUUID()],
    );
    await client.query(
      `insert into purchase_receipt_lines
         (id, business_id, receipt_id, purchase_order_line_id,
          quantity_received, quantity_accepted, unit_cost)
       values ($1, $2, $3, $4, 10, 10, 4.50)`,
      [ids.receiptLine, ids.business, ids.receipt, ids.line],
    );

    // Three photos on the order, at distinct times so the read order is
    // `created_at` rather than an accident of insertion: one a line cites, one the
    // receipt cites as a delivery photo, and one nothing has used yet.
    await client.query(
      `insert into purchase_order_attachments
         (id, business_id, purchase_order_id, storage_path, mime_type,
          size_bytes, width, height, created_by, created_at)
       values ($1, $2, $3, $4, 'image/jpeg', 240000, 1600, 1200, $5,
               '2026-11-02T10:00:00Z'),
              ($6, $2, $3, $7, 'image/jpeg', 180000, 1200, 1600, $5,
               '2026-11-02T10:05:00Z'),
              ($8, $2, $3, $9, 'image/jpeg', 120000, 1600, 1200, $5,
               '2026-11-02T10:10:00Z')`,
      [
        ids.citedPhoto,
        ids.business,
        ids.order,
        citedPath,
        ids.owner,
        ids.freePhoto,
        freePath,
        ids.deliveryPhoto,
        deliveryPath,
      ],
    );
    await client.query(
      `insert into purchase_receipt_line_evidence
         (business_id, receipt_line_id, attachment_id)
       values ($1, $2, $3)`,
      [ids.business, ids.receiptLine, ids.citedPhoto],
    );
    await client.query(
      `insert into purchase_receipt_photos
         (business_id, receipt_id, attachment_id)
       values ($1, $2, $3)`,
      [ids.business, ids.receipt, ids.deliveryPhoto],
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

async function photoRows(): Promise<number> {
  const result = await pool.query<{ n: number }>(
    "select count(*)::int as n from purchase_order_attachments where business_id = $1",
    [ids.business],
  );
  return result.rows[0]?.n ?? 0;
}

describe("the order photos", () => {
  it("lists only the photos no receipt cites, as the next delivery's", async () => {
    const photos = await listOrderPhotos(ids.owner, ids.business, ids.order);

    // The line photo and the delivery photo are on receipts now; the spare is what
    // the receiving form would show for the next delivery.
    expect(photos.map((photo) => photo.id)).toEqual([ids.freePhoto]);
    expect(photos[0]).toMatchObject({
      storagePath: freePath,
      width: 1200,
      height: 1600,
      lineId: null,
    });
  });

  it("counts each photo once for the order list", async () => {
    const detail = await getPurchaseOrder(ids.owner, ids.business, ids.order);
    expect(detail?.order.photoCount).toBe(3);
  });

  it("finds a photo's path for the business that owns it", async () => {
    expect(
      await findOrderPhotoPath(ids.owner, ids.business, ids.citedPhoto),
    ).toBe(citedPath);
    expect(
      await findOrderPhotoPath(ids.staff, ids.business, ids.citedPhoto),
    ).toBe(citedPath);
  });

  it("has no path for a photo in another business", async () => {
    expect(
      await findOrderPhotoPath(ids.otherOwner, ids.business, ids.citedPhoto),
    ).toBeNull();
  });

  it("refuses a cited line photo and names the receipt", async () => {
    const refused = await removeOrderPhoto(
      ids.owner,
      ids.business,
      ids.order,
      ids.citedPhoto,
    );

    expect(refused.ok).toBe(false);
    if (!refused.ok) {
      expect(refused.error).toContain("RCPT-0007");
    }
    expect(await photoRows()).toBe(3);
  });

  it("refuses a photo the receipt carries as its delivery photo", async () => {
    const refused = await removeOrderPhoto(
      ids.owner,
      ids.business,
      ids.order,
      ids.deliveryPhoto,
    );

    expect(refused.ok).toBe(false);
    if (!refused.ok) {
      expect(refused.error).toContain("RCPT-0007");
    }
    expect(await photoRows()).toBe(3);
  });

  it("keeps the foreign key as the authority when the route check is skipped", async () => {
    await expect(
      pool.query("delete from purchase_order_attachments where id = $1", [
        ids.citedPhoto,
      ]),
    ).rejects.toMatchObject({ code: "23503" });
    expect(await photoRows()).toBe(3);
  });

  it("leaves another member's photo to them", async () => {
    await expect(
      (async () => {
        const refused = await removeOrderPhoto(
          ids.staff,
          ids.business,
          ids.order,
          ids.freePhoto,
        );
        expect(refused.ok).toBe(false);
      })(),
    ).resolves.toBeUndefined();
    expect(await photoRows()).toBe(3);
  });

  it("hides the order from another business", async () => {
    expect(
      await listOrderPhotos(ids.otherOwner, ids.business, ids.order),
    ).toEqual([]);

    const refused = await removeOrderPhoto(
      ids.otherOwner,
      ids.business,
      ids.order,
      ids.freePhoto,
    );
    expect(refused.ok).toBe(false);
    expect(await photoRows()).toBe(3);
  });

  it("refuses a path that points at another business", async () => {
    await expect(
      pool.query(
        `insert into purchase_order_attachments
           (business_id, purchase_order_id, storage_path, mime_type,
            size_bytes, width, height)
         values ($1, $2, $3, 'image/jpeg', 120000, 1600, 1200)`,
        [
          ids.business,
          ids.order,
          `${ids.otherBusiness}/purchase-orders/${ids.order}/${randomUUID()}.jpg`,
        ],
      ),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("removes an uncited photo and returns its object path", async () => {
    const removed = await removeOrderPhoto(
      ids.owner,
      ids.business,
      ids.order,
      ids.freePhoto,
    );

    expect(removed).toEqual({ ok: true, storagePath: freePath });
    expect(await photoRows()).toBe(2);
  });

  it("does not report a second removal as a success", async () => {
    const again = await removeOrderPhoto(
      ids.owner,
      ids.business,
      ids.order,
      ids.freePhoto,
    );
    expect(again.ok).toBe(false);
  });
});
