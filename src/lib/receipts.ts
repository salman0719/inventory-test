import type { PoolClient } from "pg";
import { runInTenant } from "./db";
import type { OrderStatus } from "./purchase-order-input";

/**
 * The receipt document's data access (slice S2).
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
  received: string;
  accepted: string;
  damaged: string;
  rejected: string;
  reason: string | null;
  /** Null when the reader may not see money. */
  unitCost: string | null;
  acceptedValue: string | null;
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
    showSignatures: boolean;
  };
  lines: ReceiptDocumentLine[];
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
  received: string;
  accepted: string;
  damaged: string;
  rejected: string;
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

    const lines = await client.query<LineRow>(
      `select rl.id, p.name as product_name, p.sku, p.unit_of_measure,
              pl.quantity_ordered::text as quantity_ordered,
              rl.quantity_received::text as received,
              rl.quantity_accepted::text as accepted,
              rl.quantity_damaged::text as damaged,
              rl.quantity_rejected::text as rejected,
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
        where rl.business_id = $1 and rl.receipt_id = $2
        order by lower(p.name)`,
      [businessId, receiptId],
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
        showSignatures: row.show_signatures,
      },
      lines: lines.rows.map((line) => ({
        id: line.id,
        productName: line.product_name,
        sku: line.sku,
        unitOfMeasure: line.unit_of_measure,
        quantityOrdered: line.quantity_ordered,
        received: line.received,
        accepted: line.accepted,
        damaged: line.damaged,
        rejected: line.rejected,
        reason: line.discrepancy_reason,
        unitCost: line.unit_cost ?? null,
        acceptedValue: line.accepted_value ?? null,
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
