import type { ReactNode } from "react";
import { PrintReceiptButton } from "./print-receipt-button";

/**
 * The receipt's toolbar, and the print policy that belongs to it.
 *
 * Printing is the receipt leaving the app, so the control follows
 * `canExportReports`: an owner or staff member prints, a viewer does not (D4, R8).
 * Hiding the button is only half the guard — the browser's own print command would
 * still reach the sheet — so the page marks the sheet non-printable as well, and
 * this component supplies the sentence that appears on paper in its place.
 */
export function ReceiptToolbar({
  canPrint,
  children,
}: {
  canPrint: boolean;
  /** The leading action, kept with the page so the toolbar stays presentational. */
  children?: ReactNode;
}) {
  return (
    <>
      <div className="receipt-toolbar flex flex-wrap items-center gap-2">
        {children}
        {canPrint ? (
          <>
            <span className="grow" />
            <PrintReceiptButton />
          </>
        ) : null}
      </div>

      <p className="receipt-hint text-[11.5px] text-ink-faint">
        {canPrint
          ? "A4 · printing opens the browser dialog; choose “Save as PDF” as the destination."
          : "Printing a receipt is limited to the owner and staff."}
      </p>

      {canPrint ? null : (
        <p className="receipt-print-blocked">
          A receipt is printed by the owner or staff. This copy stays on screen.
        </p>
      )}
    </>
  );
}
