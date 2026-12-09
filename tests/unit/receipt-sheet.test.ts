import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { ReceiptDocument } from "@/lib/receipts";
import { ReceiptSheet } from "@/components/receipts/receipt-sheet";

/**
 * Slice S6's two document options, on the sheet itself.
 *
 * The logo replaces the wordmark and falls back to it when nothing is signed; the
 * appendix is printed only while the business's receipt options include it, even
 * though the receipt's evidence rows still exist. Both are checks on the document a
 * supplier is given, so they are asserted on the rendered markup rather than on the
 * settings row.
 */

const lineId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

function receipt(overrides: Partial<ReceiptDocument> = {}): ReceiptDocument {
  return {
    id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    number: "RCPT-0007",
    receivedAt: "2026-12-02T10:00:00.000Z",
    deliveredBy: null,
    receivedBy: "Amina Haddad",
    order: {
      id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      number: "PO-0001",
      status: "received",
      orderedAt: "2026-12-01T00:00:00.000Z",
      expectedDeliveryAt: "2026-12-02",
    },
    supplier: {
      name: "Sample Produce",
      contactName: null,
      email: null,
      phone: null,
      address: null,
    },
    business: { name: "Sample Cafe", currencyCode: "AUD" },
    letterhead: {
      logoPath: null,
      address: "12 Test Street",
      abn: "51824753556",
      email: "hello@example.invalid",
      footer: null,
      showAmounts: true,
      showEvidence: true,
      showSignatures: true,
    },
    lines: [
      {
        id: lineId,
        productName: "Tomatoes",
        sku: "TOM-1",
        unitOfMeasure: "kg",
        quantityOrdered: "10",
        receivedBefore: "0",
        earlierReceipts: [],
        received: "10",
        accepted: "9",
        damaged: "1",
        rejected: "0",
        totalReceived: "10",
        stillDue: "0",
        reason: "Bruised",
        unitCost: null,
        acceptedValue: null,
      },
    ],
    evidence: [],
    deliveryPhotos: [],
    totals: null,
    ...overrides,
  };
}

const photo = {
  id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
  lineId,
  width: 1600,
  height: 1200,
  caption: null,
  url: "https://example.test/photo.jpg",
};

function render(
  overrides: Partial<ReceiptDocument> = {},
  photos = [photo],
  logoUrl: string | null = null,
): string {
  return renderToStaticMarkup(
    createElement(ReceiptSheet, {
      receipt: receipt(overrides),
      photos,
      deliveryPhotos: [],
      logoUrl,
    }),
  );
}

describe("receipt sheet branding", () => {
  it("prints the wordmark when there is no logo", () => {
    const html = render();

    expect(html).toContain("receipt-wordmark");
    expect(html).toContain("Sample Cafe");
    expect(html).not.toContain("receipt-logo");
  });

  it("prints the signed logo instead of the wordmark, named for a screen reader", () => {
    const html = render({}, [photo], "https://example.test/logo.png");

    expect(html).toContain('src="https://example.test/logo.png"');
    expect(html).toContain('alt="Sample Cafe"');
    expect(html).toContain("receipt-logo");
    expect(html).not.toContain("receipt-wordmark");
  });

  it("falls back to the wordmark when a stored logo could not be signed", () => {
    const html = render(
      {
        letterhead: {
          ...receipt().letterhead,
          logoPath: "11111111-1111-4111-8111-111111111111/branding/logo.png",
        },
      },
      [photo],
      null,
    );

    expect(html).toContain("receipt-wordmark");
    expect(html).not.toContain("receipt-logo");
  });
});

describe("receipt sheet letterhead", () => {
  it("prints the stored ABN in the same grouping the preview uses", () => {
    const html = render();

    expect(html).toContain("ABN 51 824 753 556");
    expect(html).not.toContain("ABN 51824753556");
  });
});

describe("receipt sheet print policy", () => {
  it("marks the sheet printable for the owner and staff", () => {
    expect(render()).toContain('data-printable="true"');
  });

  it("withholds the sheet from paper for a viewer", () => {
    const html = renderToStaticMarkup(
      createElement(ReceiptSheet, {
        receipt: receipt(),
        photos: [photo],
        deliveryPhotos: [],
        printable: false,
      }),
    );

    expect(html).toContain('data-printable="false"');
  });
});

describe("receipt sheet options", () => {
  it("prints the photo appendix when the option is on", () => {
    expect(render()).toContain("Photo evidence");
  });

  it("prints a line's photos once, under the line that names them", () => {
    const html = render();

    // The bug this replaced: the work order's photos were order-scope and cited by
    // every delivered line, so one photo printed once per line. A photo now names
    // one line, so it appears once.
    expect(html.split("https://example.test/photo.jpg").length - 1).toBe(1);
    expect(html).toContain("receipt-evidence-line");
    expect(html).toContain('class="amounts">1 kg damaged');
  });

  it("prints the delivery's photos in their own block, after the lines", () => {
    const html = renderToStaticMarkup(
      createElement(ReceiptSheet, {
        receipt: receipt(),
        photos: [photo],
        deliveryPhotos: [
          {
            id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
            width: 1200,
            height: 1600,
            caption: "Pallet by the back door",
            url: "https://example.test/delivery.jpg",
          },
        ],
      }),
    );

    expect(html).toContain("Delivery");
    expect(html).toContain("https://example.test/delivery.jpg");
    expect(html).toContain("Pallet by the back door");
    expect(html.indexOf("https://example.test/photo.jpg")).toBeLessThan(
      html.indexOf("https://example.test/delivery.jpg"),
    );
  });

  it("leaves the appendix off when the option is off, even with cited photos", () => {
    const html = render({
      letterhead: { ...receipt().letterhead, showEvidence: false },
    });

    expect(html).not.toContain("Photo evidence");
    expect(html).not.toContain("https://example.test/photo.jpg");
  });

  it("prints signature lines only when the option is on", () => {
    const without = render({
      letterhead: { ...receipt().letterhead, showSignatures: false },
    });

    expect(render()).toContain("Received by (signature)");
    expect(without).not.toContain("Received by (signature)");
  });
});
