// @vitest-environment jsdom
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A refused category must not be retyped. React resets an uncontrolled form after
 * every action, so "That category already exists." used to empty the box; the name is
 * held in state now and only cleared once the category is actually added.
 */

const mocks = vi.hoisted(() => ({ addCategory: vi.fn() }));

vi.mock("@/app/(app)/products/actions", () => ({
  addCategory: mocks.addCategory,
}));

const { CategoryForm } = await import("@/components/products/category-form");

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

describe("category form", () => {
  it("keeps a refused name", async () => {
    mocks.addCategory.mockResolvedValue({
      error: "That category already exists.",
    });

    await act(async () => {
      root.render(createElement(CategoryForm));
    });

    typeInto('[name="name"]', "Packaging");

    await submit();
    await vi.waitFor(() => {
      expect(container.querySelector('[role="alert"]')?.textContent).toContain(
        "already exists",
      );
    });

    expect(readValue('[name="name"]')).toBe("Packaging");
  });

  it("empties the box once the category is added", async () => {
    mocks.addCategory.mockResolvedValue({ ok: true });

    await act(async () => {
      root.render(createElement(CategoryForm));
    });

    typeInto('[name="name"]', "Packaging");

    await submit();
    await vi.waitFor(() => {
      expect(container.querySelector('[role="status"]')?.textContent).toContain(
        "Category added",
      );
    });

    expect(readValue('[name="name"]')).toBe("");
  });
});
