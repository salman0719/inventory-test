// @vitest-environment jsdom
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The Branding and Receipts cards (S6) as an owner and as everyone else.
 *
 * What matters here is not the form's plumbing but the two promises the screen makes:
 * the preview is the letterhead as it will print, and a staff member or viewer sees
 * the same values without a control they cannot save.
 */

const mocks = vi.hoisted(() => ({
  saveDocumentBrandingAction: vi.fn(),
  saveReceiptOptionsAction: vi.fn(),
  removeBusinessLogo: vi.fn(),
  requestLogoUpload: vi.fn(),
  confirmLogoUpload: vi.fn(),
}));

vi.mock("@/app/(app)/settings/actions", () => ({
  saveDocumentBrandingAction: mocks.saveDocumentBrandingAction,
  saveReceiptOptionsAction: mocks.saveReceiptOptionsAction,
  removeBusinessLogo: mocks.removeBusinessLogo,
  requestLogoUpload: mocks.requestLogoUpload,
  confirmLogoUpload: mocks.confirmLogoUpload,
}));

const { DocumentSettings } =
  await import("@/components/settings/document-settings");

const settings = {
  logoPath: null,
  address: null,
  abn: null,
  email: null,
  footer: null,
  showAmounts: true,
  showEvidence: true,
  showSignatures: true,
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.clearAllMocks();
});

function typeInto(selector: string, value: string) {
  const element = container.querySelector<
    HTMLInputElement | HTMLTextAreaElement
  >(selector);
  if (!element) throw new Error(`No field ${selector}`);

  const prototype =
    element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;

  act(() => {
    setter?.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function valueOf(selector: string): string {
  const element = container.querySelector<
    HTMLInputElement | HTMLTextAreaElement
  >(selector);
  if (!element) throw new Error(`No field ${selector}`);
  return element.value;
}

async function render(canEdit: boolean) {
  await act(async () => {
    root.render(
      createElement(DocumentSettings, {
        businessName: "Sample Cafe",
        settings,
        logoUrl: null,
        canEdit,
      }),
    );
  });
}

describe("owner view", () => {
  it("fills the preview's letterhead as the address is typed", async () => {
    await render(true);

    expect(container.querySelector(".receipt-brand")?.textContent).toBe("");

    typeInto('textarea[name="address"]', "12 Test Street\nSuburb NSW 2000");

    expect(container.querySelector(".receipt-brand")?.textContent).toContain(
      "12 Test Street",
    );
    expect(container.querySelector(".receipt-brand")?.textContent).toContain(
      "Suburb NSW 2000",
    );
  });

  it("drops the signature lines from the preview when the option is off", async () => {
    await render(true);

    const toggle = container.querySelector<HTMLInputElement>(
      'input[name="showSignatures"]',
    );
    if (!toggle) throw new Error("No signature toggle");

    expect(container.querySelector(".receipt-sig")).not.toBeNull();

    act(() => toggle.click());

    expect(container.querySelector(".receipt-sig")).toBeNull();
  });

  it("keeps the typed address when the save is refused", async () => {
    mocks.saveDocumentBrandingAction.mockResolvedValue({
      error: "Enter the 11-digit ABN, digits only, or leave it blank.",
    });

    await render(true);
    typeInto('textarea[name="address"]', "12 Test Street");

    const form = container.querySelector("form");
    if (!form) throw new Error("No form rendered");
    await act(async () => {
      form.requestSubmit();
    });

    await vi.waitFor(() => {
      expect(container.querySelector('[role="alert"]')?.textContent).toContain(
        "11-digit ABN",
      );
    });

    expect(valueOf('textarea[name="address"]')).toBe("12 Test Street");
  });
});

describe("staff and viewer view", () => {
  it("shows the values and the preview with no save controls", async () => {
    await act(async () => {
      root.render(
        createElement(DocumentSettings, {
          businessName: "Sample Cafe",
          settings: {
            ...settings,
            address: "12 Test Street",
            showEvidence: false,
          },
          logoUrl: null,
          canEdit: false,
        }),
      );
    });

    expect(container.querySelector("form")).toBeNull();
    expect(container.textContent).toContain(
      "Only the owner can change branding or receipt settings.",
    );
    expect(container.textContent).toContain("12 Test Street");
    expect(container.textContent).toContain("not printed");
    expect(
      container.querySelector(".receipt-letterhead-preview"),
    ).not.toBeNull();
  });
});
