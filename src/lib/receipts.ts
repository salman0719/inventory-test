import type { PoolClient } from "pg";
import { runInTenant, withTenant } from "./db";
import type { OrderStatus } from "./purchase-order-input";

/**
 * The receipt document's data access (S2) and the receipts list's (S3).
 *
 * Money is omitted in the query rather than hidden in the view (R7, decision 0018):
 * a staff receipt is a document with quantity columns and no money columns, not one
 * with blank cells, so printing it cannot leak a cost through the paper.
 *
 * The letterhead comes from `business_document_settings`; a business without a row
 * falls back to the wordmark and the defaults, which is what the coalesced booleans
 * below are for.
 */

export type ReceiptDocumentLine = {
  id: string;
  productName: string;
  sku: string;
  unitOfMeasure: string;
  /** On the order, so a part delivery shows what was expected. */
  quantityOrdered: string;
  /** What earlier deliveries of this order already took on the same line. */
  receivedBefore: string;
  /**
   * The receipts those quantities came from, oldest first; empty on the first. The
   * id is carried so the sheet can link each number on screen; the print shows the
   * number as plain text.
   */
  earlierReceipts: { id: string; number: string }[];
  received: string;
  accepted: string;
  damaged: string;
  rejected: string;
  /** Everything received on the line up to and including this delivery. */
  totalReceived: string;
  /** Ordered minus totalReceived, never below zero: what has not arrived yet. */
  stillDue: string;
  reason: string | null;
  /** Null when the reader may not see money. */
  unitCost: string | null;
  acceptedValue: string | null;
};

/** One photo cited by a receipt line, as the appendix prints it (R5). */
export type ReceiptEvidence = {
  id: string;
  lineId: string;
  storagePath: string;
  width: number;
  height: number;
  caption: string | null;
};

/** One photo the receipt carries as a whole, printed once after the lines (R5). */
export type ReceiptDeliveryPhoto = {
  id: string;
  storagePath: string;
  width: number;
  height: number;
  caption: string | null;
};

export type ReceiptDocument = {
  id: string;
  number: string;
  receivedAt: string;
  deliveredBy: string | null;
  /** The receiver's display name; null when that account is no longer a member. */
  receivedBy: string | null;
  order: {
    id: string;
    number: string;
    status: OrderStatus;
    orderedAt: string | null;
    expectedDeliveryAt: string | null;
  };
  supplier: {
    name: string;
    contactName: string | null;
    email: string | null;
    phone: string | null;
    address: string | null;
  };
  business: { name: string; currencyCode: string };
  letterhead: {
    logoPath: string | null;
    address: string | null;
    abn: string | null;
    email: string | null;
    footer: string | null;
    showAmounts: boolean;
    /** Whether the photo appendix is printed (S6); the data keeps every citation. */
    showEvidence: boolean;
    showSignatures: boolean;
  };
  lines: ReceiptDocumentLine[];
  /** The photos the lines cite, newest last, for the appendix (R5). */
  evidence: ReceiptEvidence[];
  /** The delivery's own photos, printed once after the lines (R5). */
  deliveryPhotos: ReceiptDeliveryPhoto[];
  /** Null when the reader may not see money. */
  totals: { accepted: string; damaged: string; rejected: string } | null;
};

type HeaderRow = {
  id: string;
  receipt_number: string;
  received_at: Date;
  delivered_by: string | null;
  received_by_name: string | null;
  order_id: string;
  order_number: string;
  status: string;
  ordered_at: Date | null;
  expected_delivery_at: string | null;
  supplier_name: string;
  contact_name: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  business_name: string;
  currency_code: string;
  logo_path: string | null;
  document_address: string | null;
  abn: string | null;
  document_email: string | null;
  receipt_footer: string | null;
  show_amounts: boolean;
  show_evidence: boolean;
  show_signatures: boolean;
  accepted_value?: string | null;
  damaged_value?: string | null;
  rejected_value?: string | null;
};

type LineRow = {
  id: string;
  product_name: string;
  sku: string;
  unit_of_measure: string;
  quantity_ordered: string;
  received_before: string;
  earlier_receipts: { id: string; number: string }[];
  received: string;
  accepted: string;
  damaged: string;
  rejected: string;
  total_received: string;
  still_due: string;
  discrepancy_reason: string | null;
  unit_cost?: string | null;
  accepted_value?: string | null;
};

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function iso(value: Date | null): string | null {
  return value?.toISOString() ?? null;
}

export async function getReceiptDocument(
  userId: string,
  businessId: string,
  receiptId: string,
  options: { canSeePrices?: boolean } = {},
  client?: PoolClient,
): Promise<ReceiptDocument | null> {
  if (!UUID_PATTERN.test(receiptId)) return null;
  const canSeePrices = options.canSeePrices === true;

  return runInTenant(userId, client, async (client) => {
    const header = await client.query<HeaderRow>(
      `select r.id, r.receipt_number, r.received_at, r.delivered_by,
              recv.display_name as received_by_name,
              po.id as order_id, po.order_number, po.status,
              po.ordered_at, po.expected_delivery_at::text as expected_delivery_at,
              s.name as supplier_name, s.contact_name, s.email, s.phone, s.address,
              b.name as business_name, b.currency_code,
              d.logo_path, d.document_address, d.abn, d.document_email,
              d.receipt_footer,
              coalesce(d.receipt_show_amounts, true) as show_amounts,
              coalesce(d.receipt_include_evidence, true) as show_evidence,
              coalesce(d.receipt_show_signatures, true) as show_signatures,
              t.accepted_value, t.damaged_value, t.rejected_value
         from purchase_receipts r
         join purchase_orders po
           on po.business_id = r.business_id and po.id = r.purchase_order_id
         join suppliers s
           on s.business_id = po.business_id and s.id = po.supplier_id
         join businesses b on b.id = r.business_id
         left join business_document_settings d on d.business_id = r.business_id
         left join lateral (
           select m.display_name
             from private.business_members_list(r.business_id) m
            where m.user_id = r.received_by
         ) recv on true
         left join lateral (
           select ${
             canSeePrices
               ? `coalesce(sum(rl.quantity_accepted * rl.unit_cost), 0)::numeric(12, 2)::text
                    as accepted_value,
                  coalesce(sum(rl.quantity_damaged * rl.unit_cost), 0)::numeric(12, 2)::text
                    as damaged_value,
                  coalesce(sum(rl.quantity_rejected * rl.unit_cost), 0)::numeric(12, 2)::text
                    as rejected_value`
               : `null::text as accepted_value, null::text as damaged_value,
                  null::text as rejected_value`
           }
             from purchase_receipt_lines rl
            where rl.business_id = r.business_id and rl.receipt_id = r.id
         ) t on true
        where r.business_id = $1 and r.id = $2`,
      [businessId, receiptId],
    );

    const row = header.rows[0];
    if (!row) return null;

    // The evidence is read from the join table, not from the order's gallery: a
    // photo is printed here only because a line on this receipt cites it.
    const evidence = await client.query<{
      id: string;
      line_id: string;
      storage_path: string;
      width: number;
      height: number;
      caption: string | null;
    }>(
      `select e.attachment_id as id, e.receipt_line_id as line_id,
              a.storage_path, a.width, a.height, a.caption
         from purchase_receipt_line_evidence e
         join purchase_receipt_lines rl
           on rl.business_id = e.business_id and rl.id = e.receipt_line_id
         join purchase_order_attachments a
           on a.business_id = e.business_id and a.id = e.attachment_id
        where e.business_id = $1 and rl.receipt_id = $2
        order by a.created_at, a.id`,
      [businessId, receiptId],
    );

    const deliveryPhotos = await client.query<{
      id: string;
      storage_path: string;
      width: number;
      height: number;
      caption: string | null;
    }>(
      `select a.id, a.storage_path, a.width, a.height, a.caption
         from purchase_receipt_photos p
         join purchase_order_attachments a
           on a.business_id = p.business_id and a.id = p.attachment_id
        where p.business_id = $1 and p.receipt_id = $2
        order by p.created_at, a.id`,
      [businessId, receiptId],
    );

    const lines = await client.query<LineRow>(
      `select rl.id, p.name as product_name, p.sku, p.unit_of_measure,
              pl.quantity_ordered::text as quantity_ordered,
              rl.quantity_received::text as received,
              rl.quantity_accepted::text as accepted,
              rl.quantity_damaged::text as damaged,
              rl.quantity_rejected::text as rejected,
              before.received_before::text as received_before,
              before.earlier_receipts,
              (before.received_before + rl.quantity_received)::text as total_received,
              greatest(
                pl.quantity_ordered - before.received_before - rl.quantity_received,
                0
              )::text as still_due,
              rl.discrepancy_reason,
              ${
                canSeePrices
                  ? "rl.unit_cost::text as unit_cost, round(rl.quantity_accepted * rl.unit_cost, 2)::text as accepted_value"
                  : "null::text as unit_cost, null::text as accepted_value"
              }
         from purchase_receipt_lines rl
         join purchase_order_lines pl
           on pl.business_id = rl.business_id
          and pl.id = rl.purchase_order_line_id
         join products p on p.business_id = pl.business_id and p.id = pl.product_id
         cross join lateral (
           -- Everything the same order line took on receipts issued before this
           -- one. The pair orders a reprint by the position the receipt had on
           -- the day it was issued, not by today's totals.
           select coalesce(sum(prev.quantity_received), 0) as received_before,
                  coalesce(json_agg(
                    json_build_object('id', pr.id, 'number', pr.receipt_number)
                    order by pr.received_at, pr.receipt_number
                  ) filter (where prev.quantity_received > 0), '[]'::json) as earlier_receipts
             from purchase_receipt_lines prev
             join purchase_receipts pr
               on pr.business_id = prev.business_id and pr.id = prev.receipt_id
            where prev.business_id = rl.business_id
              and prev.purchase_order_line_id = rl.purchase_order_line_id
              and (pr.received_at, pr.receipt_number) < ($3::timestamptz, $4::text)
         ) before
        where rl.business_id = $1 and rl.receipt_id = $2
        order by lower(p.name)`,
      [businessId, receiptId, row.received_at, row.receipt_number],
    );

    return {
      id: row.id,
      number: row.receipt_number,
      receivedAt: row.received_at.toISOString(),
      deliveredBy: row.delivered_by,
      receivedBy: row.received_by_name,
      order: {
        id: row.order_id,
        number: row.order_number,
        status: row.status as OrderStatus,
        orderedAt: iso(row.ordered_at),
        expectedDeliveryAt: row.expected_delivery_at,
      },
      supplier: {
        name: row.supplier_name,
        contactName: row.contact_name,
        email: row.email,
        phone: row.phone,
        address: row.address,
      },
      business: {
        name: row.business_name,
        currencyCode: row.currency_code,
      },
      letterhead: {
        logoPath: row.logo_path,
        address: row.document_address,
        abn: row.abn,
        email: row.document_email,
        footer: row.receipt_footer,
        showAmounts: row.show_amounts,
        showEvidence: row.show_evidence,
        showSignatures: row.show_signatures,
      },
      lines: lines.rows.map((line) => ({
        id: line.id,
        productName: line.product_name,
        sku: line.sku,
        unitOfMeasure: line.unit_of_measure,
        quantityOrdered: line.quantity_ordered,
        receivedBefore: line.received_before,
        earlierReceipts: line.earlier_receipts,
        received: line.received,
        accepted: line.accepted,
        damaged: line.damaged,
        rejected: line.rejected,
        totalReceived: line.total_received,
        stillDue: line.still_due,
        reason: line.discrepancy_reason,
        unitCost: line.unit_cost ?? null,
        acceptedValue: line.accepted_value ?? null,
      })),
      evidence: evidence.rows.map((photo) => ({
        id: photo.id,
        lineId: photo.line_id,
        storagePath: photo.storage_path,
        width: photo.width,
        height: photo.height,
        caption: photo.caption,
      })),
      deliveryPhotos: deliveryPhotos.rows.map((photo) => ({
        id: photo.id,
        storagePath: photo.storage_path,
        width: photo.width,
        height: photo.height,
        caption: photo.caption,
      })),
      totals: canSeePrices
        ? {
            accepted: row.accepted_value ?? "0",
            damaged: row.damaged_value ?? "0",
            rejected: row.rejected_value ?? "0",
          }
        : null,
    };
  });
}

/** One row of the receipts list (R3): enough to find a receipt and to see why. */
export type ReceiptListItem = {
  id: string;
  number: string;
  receivedAt: string;
  /** The receiver's display name; null when that account is no longer a member. */
  receivedBy: string | null;
  order: { id: string; number: string };
  supplier: { id: string; name: string };
  lineCount: number;
  damaged: string;
  rejected: string;
  /** Distinct photos cited by this receipt's lines; the appendix reads them in S4. */
  photoCount: number;
  /** What the accepted quantities were worth. Null when money is hidden. */
  acceptedValue: string | null;
};

export type ReceiptFilters = {
  search?: string;
  supplierId?: string;
  /** Inclusive `YYYY-MM-DD`, or "" for that end of the range being open. */
  from?: string;
  to?: string;
  canSeePrices?: boolean;
};

type ListRow = {
  id: string;
  receipt_number: string;
  received_at: Date;
  received_by_name: string | null;
  order_id: string;
  order_number: string;
  supplier_id: string;
  supplier_name: string;
  line_count: number;
  damaged: string;
  rejected: string;
  photo_count: number;
  accepted_value?: string | null;
};

function likePattern(search: string): string {
  return `%${search.replace(/[\\%_]/g, "\\$&")}%`;
}

/**
 * The receipts list, newest first.
 *
 * The damage and photo counts are per receipt rather than per line, so they come
 * from two laterals over the receipt's own lines: summing the lines in the join
 * would multiply each receipt by its line count and count a shared photo twice.
 */
export async function listReceipts(
  userId: string,
  businessId: string,
  options: ReceiptFilters = {},
  client?: PoolClient,
): Promise<ReceiptListItem[]> {
  const search = options.search?.trim().slice(0, 80) ?? "";
  const supplierId = options.supplierId?.trim() ?? "";
  const from = options.from?.trim() ?? "";
  const to = options.to?.trim() ?? "";
  const canSeePrices = options.canSeePrices === true;

  return runInTenant(userId, client, async (client) => {
    const result = await client.query<ListRow>(
      `select r.id, r.receipt_number, r.received_at,
              recv.display_name as received_by_name,
              po.id as order_id, po.order_number,
              s.id as supplier_id, s.name as supplier_name,
              lines.line_count, lines.damaged, lines.rejected,
              photos.photo_count,
              ${
                canSeePrices ? "lines.accepted_value" : "null::text"
              } as accepted_value
         from purchase_receipts r
         join purchase_orders po
           on po.business_id = r.business_id and po.id = r.purchase_order_id
         join suppliers s
           on s.business_id = po.business_id and s.id = po.supplier_id
         left join lateral (
           select m.display_name
             from private.business_members_list(r.business_id) m
            where m.user_id = r.received_by
         ) recv on true
         cross join lateral (
           select count(rl.id)::int as line_count,
                  coalesce(sum(rl.quantity_damaged), 0)::text as damaged,
                  coalesce(sum(rl.quantity_rejected), 0)::text as rejected,
                  coalesce(sum(rl.quantity_accepted * rl.unit_cost), 0)
                    ::numeric(12, 2)::text as accepted_value
             from purchase_receipt_lines rl
            where rl.business_id = r.business_id and rl.receipt_id = r.id
         ) lines
         cross join lateral (
           select count(distinct c.attachment_id)::int as photo_count
             from (
               select e.attachment_id
                 from purchase_receipt_line_evidence e
                 join purchase_receipt_lines rl
                   on rl.business_id = e.business_id
                  and rl.id = e.receipt_line_id
                where rl.business_id = r.business_id
                  and rl.receipt_id = r.id
               union all
               select p.attachment_id
                 from purchase_receipt_photos p
                where p.business_id = r.business_id
                  and p.receipt_id = r.id
             ) c
         ) photos
        where r.business_id = $1
          and ($2::text is null
               or r.receipt_number ilike $2
               or po.order_number ilike $2
               or s.name ilike $2)
          and ($3::uuid is null or s.id = $3)
          and ($4::date is null or r.received_at >= $4::date)
          and ($5::date is null or r.received_at < $5::date + 1)
        order by r.received_at desc, r.receipt_number desc
        limit 100`,
      [
        businessId,
        search === "" ? null : likePattern(search),
        supplierId === "" ? null : supplierId,
        from === "" ? null : from,
        to === "" ? null : to,
      ],
    );

    return result.rows.map((row) => ({
      id: row.id,
      number: row.receipt_number,
      receivedAt: row.received_at.toISOString(),
      receivedBy: row.received_by_name,
      order: { id: row.order_id, number: row.order_number },
      supplier: { id: row.supplier_id, name: row.supplier_name },
      lineCount: row.line_count,
      damaged: row.damaged,
      rejected: row.rejected,
      photoCount: row.photo_count,
      acceptedValue: row.accepted_value ?? null,
    }));
  });
}

/**
 * The suppliers the filter offers: those with a receipt, because a supplier who
 * has never delivered can only ever return an empty list.
 */
export async function listReceiptSuppliers(
  userId: string,
  businessId: string,
  client?: PoolClient,
): Promise<{ id: string; name: string }[]> {
  return runInTenant(userId, client, async (client) => {
    const result = await client.query<{ id: string; name: string }>(
      `select s.id, s.name
         from purchase_receipts r
         join purchase_orders po
           on po.business_id = r.business_id and po.id = r.purchase_order_id
         join suppliers s
           on s.business_id = po.business_id and s.id = po.supplier_id
        where r.business_id = $1
        group by s.id, s.name
        order by lower(s.name)`,
      [businessId],
    );
    return result.rows;
  });
}

/** Everything the receipts page reads, on one connection. */
export async function getReceiptsPage(
  userId: string,
  businessId: string,
  options: ReceiptFilters,
): Promise<{
  receipts: ReceiptListItem[];
  suppliers: { id: string; name: string }[];
}> {
  return withTenant(userId, async (client) => {
    const [receipts, suppliers] = await Promise.all([
      listReceipts(userId, businessId, options, client),
      listReceiptSuppliers(userId, businessId, client),
    ]);
    return { receipts, suppliers };
  });
}
