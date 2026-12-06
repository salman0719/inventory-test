// @vitest-environment jsdom
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A refused close must not cost the owner the explanation they just typed.
 *
 * React resets an uncontrolled form after every action, so a refusal from the
 * server used to leave the reason box empty behind the banner. The form now holds
 * the reason in state, so the banner is the only thing that changes.
 */

const mocks = vi.hoisted(() => ({ closeShortOrder: vi.fn() }));

vi.mock("@/app/(app)/purchase-orders/actions", () => ({
  closeShortOrder: mocks.closeShortOrder,
}));

const { CloseShortForm } =
  await import("@/components/purchase-orders/close-short-form");

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  // The form asks before it closes; jsdom does not implement confirm.
  vi.spyOn(window, "confirm").mockReturnValue(true);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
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

describe("close-short form after a refused close", () => {
  it("keeps the reason that was typed", async () => {
    mocks.closeShortOrder.mockResolvedValue({
      error: "Keep the note to 500 characters or fewer.",
    });

    await act(async () => {
      root.render(
        createElement(CloseShortForm, {
          orderId: "6f6621dc-de35-4fe4-9d75-9925405a25e2",
        }),
      );
    });

    typeInto('[name="reason"]', "Supplier cancelled the rest of the order.");

    await submit();
    await vi.waitFor(() => {
      expect(container.querySelector('[role="alert"]')?.textContent).toContain(
        "500 characters",
      );
    });

    expect(readValue('[name="reason"]')).toBe(
      "Supplier cancelled the rest of the order.",
    );
  });
});
