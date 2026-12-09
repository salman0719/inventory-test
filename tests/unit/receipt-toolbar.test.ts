import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ReceiptToolbar } from "@/components/receipts/receipt-toolbar";

/**
 * D4's print policy on the receipt toolbar.
 *
 * Printing is a receipt leaving the app, so it follows `canExportReports`: the owner
 * and staff get the control, a viewer gets the sentence and the paper-side refusal.
 * The assertion is on the markup, because the markup is what the browser prints.
 */

const link = createElement(
  "a",
  { href: "/purchase-orders?order=x" },
  "Purchase order",
);

function render(canPrint: boolean): string {
  return renderToStaticMarkup(
    createElement(ReceiptToolbar, { canPrint }, link),
  );
}

describe("receipt toolbar print policy", () => {
  it("gives an owner or staff member the print control", () => {
    const html = render(true);

    expect(html).toContain("Print / Save as PDF");
    expect(html).toContain("A4 · printing opens the browser dialog");
    expect(html).not.toContain("receipt-print-blocked");
    expect(html).not.toContain("limited to the owner and staff");
  });

  it("leaves a viewer without a print control, with the refusal instead", () => {
    const html = render(false);

    expect(html).not.toContain("Print / Save as PDF");
    expect(html).toContain(
      "Printing a receipt is limited to the owner and staff.",
    );
    expect(html).toContain('class="receipt-print-blocked"');
    expect(html).toContain("Purchase order");
  });
});
