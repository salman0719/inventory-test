// @vitest-environment jsdom
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A refused delivery must not cost the operator the split they just typed.
 *
 * React resets an uncontrolled form after every action, so a refusal from the
 * server — "Enter a quantity for at least one line." — used to put every line back
 * to what the order owes. The form now holds its fields in state, so the banner is
 * the only thing that changes.
 */

const mocks = vi.hoisted(() => ({ recordReceipt: vi.fn() }));

vi.mock("@/app/(app)/purchase-orders/actions", () => ({
  recordReceipt: mocks.recordReceipt,
}));

const { ReceiveForm } =
  await import("@/components/purchase-orders/receive-form");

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
  const element = container.querySelector<HTMLInputElement>(selector);
  if (!element) throw new Error(`No field ${selector}`);
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )?.set;
  act(() => {
    setter?.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function readValue(selector: string): string {
  const element = container.querySelector<HTMLInputElement>(selector);
  if (!element) throw new Error(`No field ${selector}`);
  return element.value;
}

async function submit() {
  const form = container.querySelector("form");
  if (!form) throw new Error("No form rendered");
  await act(async () => {
    form.requestSubmit();
  });
}

describe("receive form after a refused delivery", () => {
  it("keeps the quantities and the note that were typed", async () => {
    mocks.recordReceipt.mockResolvedValue({
      error: "Enter a quantity for at least one line.",
    });

    await act(async () => {
      root.render(
        createElement(ReceiveForm, {
          orderId: "6f6621dc-de35-4fe4-9d75-9925405a25e2",
          idempotencyKey: "9b1f7c62-2c56-4f2b-8f0e-6b7a1d5c3e21",
          lines: [
            {
              id: "line-1",
              productName: "Tomatoes",
              unitOfMeasure: "kg",
              outstanding: 10,
            },
          ],
          photos: [],
        }),
      );
    });

    typeInto('[name="accepted"]', "0");
    typeInto('[name="damaged"]', "2");
    typeInto('[name="reason"]', "Split bags, two went soft.");

    await submit();
    await vi.waitFor(() => {
      expect(container.querySelector('[role="alert"]')?.textContent).toContain(
        "Enter a quantity for at least one line.",
      );
    });

    expect(readValue('[name="accepted"]')).toBe("0");
    expect(readValue('[name="damaged"]')).toBe("2");
    expect(readValue('[name="rejected"]')).toBe("0");
    expect(readValue('[name="reason"]')).toBe("Split bags, two went soft.");
  });

  it("posts a chosen photo with the line it proves", async () => {
    await act(async () => {
      root.render(
        createElement(ReceiveForm, {
          orderId: "6f6621dc-de35-4fe4-9d75-9925405a25e2",
          idempotencyKey: "9b1f7c62-2c56-4f2b-8f0e-6b7a1d5c3e21",
          lines: [
            {
              id: "line-1",
              productName: "Tomatoes",
              unitOfMeasure: "kg",
              outstanding: 10,
            },
          ],
          photos: [
            {
              id: "photo-1",
              caption: "Crate 2 on arrival",
              width: 1600,
              height: 1200,
              createdAt: "2026-11-02T10:00:00.000Z",
              createdBy: null,
              citedBy: [],
              url: null,
            },
          ],
        }),
      );
    });

    const chip = container.querySelector<HTMLButtonElement>(
      'button[aria-pressed="false"]',
    );
    if (!chip) throw new Error("No photo chip rendered");

    await act(async () => {
      chip.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(
      container.querySelector<HTMLInputElement>('[name="photos-line-1"]')
        ?.value,
    ).toBe("photo-1");

    // A second press takes the photo back off the line.
    await act(async () => {
      chip.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(container.querySelector('[name="photos-line-1"]')).toBeNull();
  });
});
