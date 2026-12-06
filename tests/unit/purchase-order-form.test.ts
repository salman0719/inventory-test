// @vitest-environment jsdom
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A refused save must not drop the notes. The editor's other fields were already
 * held in state; the notes box still took its default value, and React's post-action
 * reset put the stored notes back, losing the delivery instructions just typed.
 */

const mocks = vi.hoisted(() => ({ saveOrder: vi.fn() }));

vi.mock("@/app/(app)/purchase-orders/actions", () => ({
  saveOrder: mocks.saveOrder,
}));

const { PurchaseOrderForm } =
  await import("@/components/purchase-orders/purchase-order-form");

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

function choose(selector: string, value: string) {
  const element = container.querySelector<HTMLSelectElement>(selector);
  if (!element) throw new Error(`No select ${selector}`);
  const setter = Object.getOwnPropertyDescriptor(
    HTMLSelectElement.prototype,
    "value",
  )?.set;
  act(() => {
    setter?.call(element, value);
    element.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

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

function readValue(selector: string): string {
  const element = container.querySelector<
    HTMLInputElement | HTMLTextAreaElement
  >(selector);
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

describe("purchase order form after a refused save", () => {
  it("keeps the notes that were typed", async () => {
    mocks.saveOrder.mockResolvedValue({
      error: "Enter the quantity as a number, for example 6 or 2.5.",
    });

    await act(async () => {
      root.render(
        createElement(PurchaseOrderForm, {
          mode: "create",
          suppliers: [{ id: "supplier-1", name: "Fresh Co", leadTimeDays: 2 }],
          products: [
            {
              id: "product-1",
              name: "Tomatoes",
              sku: "TOM-1",
              unitOfMeasure: "kg",
              costPrice: "4.20",
              supplierIds: ["supplier-1"],
            },
          ],
          defaults: {
            id: "",
            supplierId: "",
            expectedDeliveryAt: "",
            notes: "",
            lines: [],
          },
          cancelHref: "/purchase-orders",
        }),
      );
    });

    choose('[name="supplierId"]', "supplier-1");
    typeInto('[name="notes"]', "Leave at the back door before 9am.");

    await submit();
    await vi.waitFor(() => {
      expect(container.querySelector('[role="alert"]')?.textContent).toContain(
        "Enter the quantity",
      );
    });

    expect(readValue('[name="notes"]')).toBe(
      "Leave at the back door before 9am.",
    );
  });
});
