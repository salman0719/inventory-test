import { Fragment } from "react";
import { formatAbn } from "@/lib/format-abn";
import { formatDay, formatMoment } from "@/lib/format-dates";
import { formatMoney, formatQuantity } from "@/lib/product-input";
import type { ReceiptDocument } from "@/lib/receipts";

/**
 * The A4 sheet (R2, R12).
 *
 * It is a document, not a screen: no chips and no row actions. The one link is the
 * earlier receipt number on a line. On screen the accent colour and the underline
 * mark it as a link; the print rule in globals.css puts it back to plain text, so the
 * paper reads exactly as it did before the link existed. Every value comes from the
 * receipt, the order it belongs to and the business's letterhead, so the same markup
 * is what the browser prints — screen and paper cannot disagree.
 *
 * Amounts are decided in two steps that do not mix: the query omits them for anyone
 * but an owner (R7, decision 0018), and this business setting hides them on the
 * owner's own copy. Neither can reveal a cost the role withheld, and the copy with
 * no money columns says nothing about it: it is the whole document for that reader,
 * not a document with a hole in it, so the summary simply has no totals block.
 */
/** One signed photo in the appendix; the line it proves is looked up by id. */
export type ReceiptAppendixPhoto = {
  id: string;
  lineId: string;
  width: number;
  height: number;
  caption: string | null;
  /** Null when storage could not sign a URL for this request. */
  url: string | null;
};

/** One signed photo of the delivery as a whole, printed once after the lines. */
export type ReceiptDeliveryPhoto = {
  id: string;
  width: number;
  height: number;
  caption: string | null;
  url: string | null;
};

export function ReceiptSheet({
  receipt,
  photos,
  deliveryPhotos,
  logoUrl = null,
  printable = true,
}: {
  receipt: ReceiptDocument;
  /** The photos the receipt's lines cite, already signed (R5). */
  photos: ReceiptAppendixPhoto[];
  /** The delivery's own photos, already signed (R5). */
  deliveryPhotos: ReceiptDeliveryPhoto[];
  /**
   * The business logo, signed for this request. Null prints the wordmark, which is
   * also the fallback when a stored logo could not be signed (S6).
   */
  logoUrl?: string | null;
  /**
   * Whether this reader's copy may become paper. A viewer reads the sheet on screen
   * but does not print it (R8), and the print rules hide the marked sheet so the
   * browser's own command cannot do what the toolbar refuses.
   */
  printable?: boolean;
}) {
  const { letterhead, supplier, order, lines } = receipt;
  const currency = receipt.business.currencyCode;
  const moneyByRole = receipt.totals !== null;
  const showMoney = moneyByRole && letterhead.showAmounts;
  const writtenOff =
    Number(receipt.totals?.damaged ?? 0) +
    Number(receipt.totals?.rejected ?? 0);
  const discrepancies = lines.filter(
    (line) => Number(line.damaged) + Number(line.rejected) > 0,
  );

  return (
    <article
      className="receipt-sheet"
      data-printable={printable ? "true" : "false"}
      aria-label={`Goods received receipt ${receipt.number}`}
    >
      <header className="receipt-head">
        <div>
          <div className="receipt-brand-block">
            {logoUrl ? (
              <>
                {/* The private bucket's signed URL, printed as itself: no optimiser
                    sits between the bucket and the paper (R4). */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  className="receipt-logo"
                  src={logoUrl}
                  alt={receipt.business.name}
                />
              </>
            ) : (
              <div className="receipt-wordmark">{receipt.business.name}</div>
            )}
          </div>
          <address className="receipt-brand">
            {letterhead.address ? (
              <span className="whitespace-pre-line">{letterhead.address}</span>
            ) : null}
            {letterhead.abn ? <div>ABN {formatAbn(letterhead.abn)}</div> : null}
            {letterhead.email ? <div>{letterhead.email}</div> : null}
          </address>
        </div>
        <div className="receipt-meta">
          <div className="receipt-kicker">Goods received receipt</div>
          <div className="receipt-number">{receipt.number}</div>
          <div className="receipt-meta-line">
            Issued {formatMoment(receipt.receivedAt)}
          </div>
        </div>
      </header>

      <div className="receipt-parties">
        <div className="receipt-party">
          <div className="receipt-label">Supplier</div>
          <strong>{supplier.name}</strong>
          {supplier.contactName ? <div>{supplier.contactName}</div> : null}
          {supplier.address ? (
            <div className="whitespace-pre-line">{supplier.address}</div>
          ) : null}
          {[supplier.email, supplier.phone].filter(Boolean).length > 0 ? (
            <div>
              {[supplier.email, supplier.phone].filter(Boolean).join(" · ")}
            </div>
          ) : null}
        </div>

        <div className="receipt-party">
          <div className="receipt-label">Delivery</div>
          <dl className="receipt-facts">
            <div>
              <dt>Purchase order</dt>
              <dd className="font-mono">{order.number}</dd>
            </div>
            <div>
              <dt>Ordered</dt>
              <dd>{formatMoment(order.orderedAt)}</dd>
            </div>
            <div>
              <dt>Expected</dt>
              <dd>{formatDay(order.expectedDeliveryAt)}</dd>
            </div>
            <div>
              <dt>Received</dt>
              <dd>{formatMoment(receipt.receivedAt)}</dd>
            </div>
            {receipt.deliveredBy ? (
              <div>
                <dt>Delivered by</dt>
                <dd>{receipt.deliveredBy}</dd>
              </div>
            ) : null}
            {receipt.receivedBy ? (
              <div>
                <dt>Received by</dt>
                <dd>{receipt.receivedBy}</dd>
              </div>
            ) : null}
          </dl>
        </div>
      </div>

      <div className="receipt-table-wrap">
        <table className="receipt-table">
          <caption className="sr-only">Lines received on delivery</caption>
          <thead>
            <tr>
              <th>Item</th>
              <th className="num">Ordered</th>
              <th className="num">Before</th>
              <th className="num">Received</th>
              <th className="num">Accepted</th>
              <th className="num">Damaged</th>
              <th className="num">Rejected</th>
              <th className="num">Total</th>
              <th className="num">Due</th>
              {showMoney ? (
                <>
                  <th className="num">Unit cost</th>
                  <th className="num">Value</th>
                </>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {lines.map((line) => (
              <tr key={line.id}>
                <td>
                  {line.productName}
                  <span className="receipt-item-meta">
                    {line.unitOfMeasure}
                  </span>
                  {line.earlierReceipts.length > 0 ? (
                    <span className="receipt-item-meta">
                      Earlier:{" "}
                      {line.earlierReceipts.map((earlier, index) => (
                        <Fragment key={earlier.id}>
                          {index > 0 ? ", " : null}
                          <a
                            className="receipt-earlier-link"
                            href={`/receipts/${earlier.id}`}
                            title={`Open ${earlier.number}`}
                          >
                            {earlier.number}
                          </a>
                        </Fragment>
                      ))}
                    </span>
                  ) : null}
                </td>
                <td className="num">{formatQuantity(line.quantityOrdered)}</td>
                <td className="num">
                  {Number(line.receivedBefore) > 0
                    ? formatQuantity(line.receivedBefore)
                    : "—"}
                </td>
                <td className="num">{formatQuantity(line.received)}</td>
                <td className="num">{formatQuantity(line.accepted)}</td>
                <td className="num">{formatQuantity(line.damaged)}</td>
                <td className="num">{formatQuantity(line.rejected)}</td>
                <td className="num">{formatQuantity(line.totalReceived)}</td>
                <td className="num">
                  {Number(line.stillDue) > 0
                    ? formatQuantity(line.stillDue)
                    : "—"}
                </td>
                {showMoney ? (
                  <>
                    <td className="num">
                      {formatMoney(line.unitCost, currency)}
                    </td>
                    <td className="num">
                      {formatMoney(line.acceptedValue, currency)}
                    </td>
                  </>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* A part delivery reads as a shortage unless the sheet says which numbers
          belong to the order and which to this drop. */}
      <p className="receipt-note">
        Ordered is the whole order. Before is what earlier deliveries on it
        already took, and Received is this delivery. Total is everything
        received on the line so far. Due has not arrived yet; a dash means the
        line is complete.
      </p>

      <div className="receipt-summary">
        <p className="receipt-disclaimer">
          This is a receiving record, not a tax invoice. Accepted quantities are
          the only ones added to stock; damaged and rejected quantities are
          recorded for a credit or replacement.
        </p>
        {showMoney && receipt.totals ? (
          <table className="receipt-totals">
            <tbody>
              <tr>
                <td>Goods added to stock</td>
                <td>{formatMoney(receipt.totals.accepted, currency)}</td>
              </tr>
              {Number(receipt.totals.damaged) > 0 ? (
                <tr className="written">
                  <td>Damaged</td>
                  <td>{formatMoney(receipt.totals.damaged, currency)}</td>
                </tr>
              ) : null}
              {Number(receipt.totals.rejected) > 0 ? (
                <tr className="written">
                  <td>Rejected</td>
                  <td>{formatMoney(receipt.totals.rejected, currency)}</td>
                </tr>
              ) : null}
              <tr className="grand">
                <td>{writtenOff > 0 ? "Written off" : "Total"}</td>
                <td>
                  {formatMoney(
                    writtenOff > 0 ? writtenOff : receipt.totals.accepted,
                    currency,
                  )}
                </td>
              </tr>
            </tbody>
          </table>
        ) : null}
      </div>

      {discrepancies.length > 0 ? (
        <section className="receipt-section">
          <h2>Damaged and rejected</h2>
          {discrepancies.map((line) => {
            const parts: string[] = [];
            if (Number(line.damaged) > 0) {
              parts.push(
                `${formatQuantity(line.damaged)} ${line.unitOfMeasure} damaged`,
              );
            }
            if (Number(line.rejected) > 0) {
              parts.push(
                `${formatQuantity(line.rejected)} ${line.unitOfMeasure} rejected`,
              );
            }
            return (
              <div key={line.id} className="receipt-discrepancy">
                <strong>{line.productName}</strong>
                <span className="amounts">{parts.join(" · ")}</span>
                <p>{line.reason ?? "No reason recorded."}</p>
              </div>
            );
          })}
        </section>
      ) : null}

      {letterhead.showEvidence &&
      (photos.length > 0 || deliveryPhotos.length > 0) ? (
        <section className="receipt-section receipt-appendix">
          <h2>Photo evidence</h2>
          {/* One block per line, in the table's order: every photo is printed once,
              under the line it was taken for. The old sheet titled each copy of a
              photo with its line, so a shared photo printed twice. */}
          {lines.map((line) => {
            const linePhotos = photos.filter(
              (photo) => photo.lineId === line.id,
            );
            if (linePhotos.length === 0) return null;

            const amounts: string[] = [];
            if (Number(line.damaged) > 0) {
              amounts.push(
                `${formatQuantity(line.damaged)} ${line.unitOfMeasure} damaged`,
              );
            }
            if (Number(line.rejected) > 0) {
              amounts.push(
                `${formatQuantity(line.rejected)} ${line.unitOfMeasure} rejected`,
              );
            }

            return (
              <div key={line.id} className="receipt-evidence-line">
                <h3>
                  {line.productName}
                  <span className="amounts">
                    {amounts.length > 0
                      ? amounts.join(" · ")
                      : "No damage or rejection"}
                  </span>
                </h3>
                <div className="receipt-photos">
                  {linePhotos.map((photo) => (
                    <ReceiptFigure
                      key={photo.id}
                      photo={photo}
                      alt={
                        photo.caption ??
                        `Photo of ${line.productName} on arrival`
                      }
                    />
                  ))}
                </div>
              </div>
            );
          })}

          {deliveryPhotos.length > 0 ? (
            <div className="receipt-evidence-line">
              <h3>
                Delivery
                <span className="amounts">The whole delivery</span>
              </h3>
              <div className="receipt-photos">
                {deliveryPhotos.map((photo) => (
                  <ReceiptFigure
                    key={photo.id}
                    photo={photo}
                    alt={photo.caption ?? "Photo of the delivery on arrival"}
                  />
                ))}
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      {letterhead.showSignatures ? (
        <div className="receipt-sig">
          <div>Received by (signature)</div>
          <div>Supplier representative</div>
        </div>
      ) : null}

      {letterhead.footer ? (
        <footer className="receipt-foot">{letterhead.footer}</footer>
      ) : null}
    </article>
  );
}

/** One printed photo, with the caption the uploader gave it when there was one. */
function ReceiptFigure({
  photo,
  alt,
}: {
  photo: {
    width: number;
    height: number;
    caption: string | null;
    url: string | null;
  };
  alt: string;
}) {
  return (
    <figure className="receipt-photo">
      {photo.url ? (
        <>
          {/* The signed storage URL, printed as itself: no optimiser sits between
              the bucket and the paper (R4). */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={photo.url}
            width={photo.width}
            height={photo.height}
            alt={alt}
            loading="lazy"
            decoding="async"
          />
        </>
      ) : (
        <div className="receipt-photo-missing">
          Photo unavailable — open the receipt online to view it.
        </div>
      )}
      {photo.caption ? (
        <figcaption>
          <span className="caption">{photo.caption}</span>
        </figcaption>
      ) : null}
    </figure>
  );
}
