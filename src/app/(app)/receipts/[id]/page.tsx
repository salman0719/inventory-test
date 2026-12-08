import { notFound } from "next/navigation";
import { NoBusinessNotice } from "@/components/no-business-notice";
import { ReceiptSheet } from "@/components/receipts/receipt-sheet";
import { ReceiptToolbar } from "@/components/receipts/receipt-toolbar";
import { ButtonLink } from "@/components/ui/button";
import { getActiveBusiness } from "@/lib/businesses";
import { signPhotoPaths } from "@/lib/order-photos";
import { canExportReports, canSeePrices } from "@/lib/permissions";
import { getReceiptDocument } from "@/lib/receipts";
import { getSessionUser } from "@/lib/session";

/**
 * One receipt, as the A4 document the supplier is given (slice S2, R2).
 *
 * It is a route of its own rather than a mode of the order panel: the panel is a
 * column beside a list, and printing it would print the list with it. The toolbar
 * above the sheet is hidden by the print rules, so what prints is the sheet alone.
 *
 * Printing is a receipt leaving the app, so the toolbar follows `canExportReports`:
 * an owner or staff member prints, a viewer reads the sheet on screen only (R8).
 */
export default async function ReceiptPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await getSessionUser();
  if (!user) return null;

  const { active } = await getActiveBusiness(user.id);
  if (!active) return <NoBusinessNotice />;
  const canPrint = canExportReports(active.role);

  // A receipt in another business reads as missing: the query scopes to this
  // business and the policies scope to membership, so this is not a separate check.
  const { id } = await params;
  const receipt = await getReceiptDocument(user.id, active.id, id, {
    canSeePrices: canSeePrices(active.role),
  });
  if (!receipt) notFound();

  // The logo and the appendix's photos are signed here — per request, never
  // stored — and the sheet stays a pure render of what it is given. When the business
  // has turned the appendix off, its photos are not signed at all: nothing would
  // print them.
  const evidencePaths = receipt.letterhead.showEvidence
    ? [
        ...receipt.evidence.map((photo) => photo.storagePath),
        ...receipt.deliveryPhotos.map((photo) => photo.storagePath),
      ]
    : [];
  const logoPath = receipt.letterhead.logoPath;
  const signed = await signPhotoPaths(
    logoPath ? [logoPath, ...evidencePaths] : evidencePaths,
  );
  const logoUrl = logoPath ? (signed.get(logoPath) ?? null) : null;

  const photos = receipt.evidence.map((photo) => ({
    id: photo.id,
    lineId: photo.lineId,
    width: photo.width,
    height: photo.height,
    caption: photo.caption,
    url: signed.get(photo.storagePath) ?? null,
  }));
  const deliveryPhotos = receipt.deliveryPhotos.map((photo) => ({
    id: photo.id,
    width: photo.width,
    height: photo.height,
    caption: photo.caption,
    url: signed.get(photo.storagePath) ?? null,
  }));

  return (
    <section className="flex flex-col gap-4">
      <h1 className="sr-only">Goods received receipt {receipt.number}</h1>

      <ReceiptToolbar canPrint={canPrint}>
        <ButtonLink
          href={`/purchase-orders?order=${receipt.order.id}`}
          variant="secondary"
        >
          Purchase order
        </ButtonLink>
      </ReceiptToolbar>

      <ReceiptSheet
        receipt={receipt}
        photos={photos}
        deliveryPhotos={deliveryPhotos}
        logoUrl={logoUrl}
        printable={canPrint}
      />
    </section>
  );
}
