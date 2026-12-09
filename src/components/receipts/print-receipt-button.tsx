"use client";

import { Button } from "@/components/ui/button";

/**
 * Printing is the browser's own dialog (R2): no server renderer, no stored PDF.
 * Choosing "Save as PDF" as the destination is the export.
 */
export function PrintReceiptButton() {
  return (
    <Button variant="primary" onClick={() => window.print()}>
      Print / Save as PDF
    </Button>
  );
}
