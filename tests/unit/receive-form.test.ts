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
 *
 * Photos belong to the line they were taken for (at most two) or to the delivery as
 * a whole (at most three, collected after the lines), and each strip posts only its
 * own scope, so a photo is printed once on the receipt.
 */

const mocks = vi.hoisted(() => ({
  recordReceipt: vi.fn(),
  uploadOrderPhoto: vi.fn(),
}));

vi.mock("@/app/(app)/purchase-orders/actions", () => ({
  recordReceipt: mocks.recordReceipt,
}));

vi.mock("@/app/(app)/purchase-orders/photo-actions", () => ({
  removePhoto: vi.fn(),
}));

vi.mock("@/components/purchase-orders/upload-order-photo", () => ({
  uploadOrderPhoto: mocks.uploadOrderPhoto,
}));

const { ReceiveForm } =
  await import("@/components/purchase-orders/receive-form");

const orderId = "6f6621dc-de35-4fe4-9d75-9925405a25e2";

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

/** A pending photo: one nothing has cited yet, on a line or on the delivery. */
function photo(id: string, caption: string, lineId: string | null = null) {
  return {
    id,
    lineId,
    caption,
    width: 1600,
    height: 1200,
    createdAt: "2026-11-02T10:00:00.000Z",
    createdBy: null,
    url: null,
  };
}

const LINES = [
  {
    id: "line-1",
    productName: "Tomatoes",
    unitOfMeasure: "kg",
    outstanding: 10,
  },
  {
    id: "line-2",
    productName: "Basil",
    unitOfMeasure: "bunch",
    outstanding: 4,
  },
];

async function renderForm(photos: ReturnType<typeof photo>[] = []) {
  await act(async () => {
    root.render(
      createElement(ReceiveForm, {
        orderId,
        idempotencyKey: "9b1f7c62-2c56-4f2b-8f0e-6b7a1d5c3e21",
        lines: LINES,
        photos,
      }),
    );
  });
}

/** The `photos-{lineId}` field a rendered line posts for one photo. */
function fields(lineId: string, photoId: string) {
  return container.querySelectorAll<HTMLInputElement>(
    `input[name="photos-${lineId}"][value="${photoId}"]`,
  );
}

/** The receipt-level field a delivery photo posts. */
function deliveryFields(photoId: string) {
  return container.querySelectorAll<HTMLInputElement>(
    `input[name="deliveryPhoto"][value="${photoId}"]`,
  );
}

/** The pickers: one per line strip, plus the delivery's. */
function pickers() {
  return container.querySelectorAll<HTMLInputElement>('input[type="file"]');
}

describe("receive form after a refused delivery", () => {
  it("keeps the quantities and the note that were typed", async () => {
    mocks.recordReceipt.mockResolvedValue({
      error: "Enter a quantity for at least one line.",
    });

    await renderForm();

    typeInto('[name="accepted"]', "0");
    typeInto('[name="damaged"]', "2");
    typeInto('[name="reason"]', "Split bags, two went soft.");

    const form = container.querySelector("form");
    if (!form) throw new Error("No form rendered");
    await act(async () => {
      form.requestSubmit();
    });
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
});

describe("the photos in the receive form", () => {
  it("posts a line's photo under that line and nowhere else", async () => {
    await renderForm([
      photo("photo-1", "Crate 2 on arrival", "line-1"),
      photo("photo-2", "Crate 3", "line-2"),
      photo("delivery-1", "Pallet by the door"),
    ]);

    expect(fields("line-1", "photo-1").length).toBe(1);
    expect(fields("line-1", "photo-2").length).toBe(0);
    expect(fields("line-2", "photo-2").length).toBe(1);
    expect(deliveryFields("delivery-1").length).toBe(1);

    // The old sheet printed an order photo once per delivered line; nothing is
    // repeated across lines now.
    expect(fields("line-1", "delivery-1").length).toBe(0);
    expect(fields("line-2", "delivery-1").length).toBe(0);
  });

  it("names each scope's limit beside its photos", async () => {
    await renderForm([
      photo("photo-1", "Crate 2", "line-1"),
      photo("photo-2", "Crate 3", "line-1"),
      photo("delivery-1", "Pallet", null),
    ]);

    expect(container.textContent).toContain("This line's photos");
    expect(container.textContent).toContain("2 of 2");
    expect(container.textContent).toContain("Delivery photos");
    expect(container.textContent).toContain("1 of 3");
    expect(container.textContent).toContain("Printed once, after the lines.");

    // The full line offers no picker; the empty line and the delivery do.
    expect(pickers().length).toBe(2);
  });

  it("offers one picker per line plus one for the delivery", async () => {
    await renderForm();

    expect(pickers().length).toBe(3);
    expect(container.textContent).toContain("0 of 2");
    expect(container.textContent).toContain("0 of 3");
    // The link to a separate gallery and its sentence are gone: the photos are here.
    expect(container.querySelector('a[href="#order-photos"]')).toBeNull();
    expect(container.textContent).not.toContain(
      "Every photo on the order goes on the receipt.",
    );
  });

  it("uploads a picked file into the scope whose strip it came from", async () => {
    mocks.uploadOrderPhoto.mockResolvedValue({
      ok: true,
      photo: photo("photo-9", "Crate 4", "line-2"),
    });

    await renderForm();

    const input = pickers()[1];
    if (!input) throw new Error("No picker for the second line");
    const file = new File(["bytes"], "crate.jpg", { type: "image/jpeg" });
    Object.defineProperty(input, "files", { value: [file] });

    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(mocks.uploadOrderPhoto).toHaveBeenCalledWith(
      orderId,
      file,
      "line-2",
    );
    await vi.waitFor(() => {
      expect(fields("line-2", "photo-9").length).toBe(1);
    });
  });
});
