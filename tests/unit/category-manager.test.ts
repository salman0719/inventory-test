// @vitest-environment jsdom
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A refused rename must not fall back to the stored name. The input used to take the
 * category's name as its default value, and React's post-action reset put it back
 * there, losing the edit. It is held in state now, seeded when editing starts.
 */

const mocks = vi.hoisted(() => ({
  addCategory: vi.fn(),
  renameCategoryAction: vi.fn(),
  deleteCategoryAction: vi.fn(),
}));

vi.mock("@/app/(app)/products/actions", () => ({
  addCategory: mocks.addCategory,
  renameCategoryAction: mocks.renameCategoryAction,
  deleteCategoryAction: mocks.deleteCategoryAction,
}));

const { CategoryManager } =
  await import("@/components/products/category-manager");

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

async function renderAndRename() {
  await act(async () => {
    root.render(
      createElement(CategoryManager, {
        categories: [{ id: "category-1", name: "Produce", productCount: 0 }],
        canEdit: true,
      }),
    );
  });

  const rename = container.querySelector<HTMLButtonElement>(
    'button[aria-label="Rename Produce"]',
  );
  if (!rename) throw new Error("No rename button");
  act(() => rename.click());
}

async function submitRename() {
  const input = container.querySelector<HTMLInputElement>(
    'input[aria-label="Rename Produce"]',
  );
  const form = input?.closest("form");
  if (!form) throw new Error("No rename form");
  await act(async () => {
    form.requestSubmit();
  });
}

describe("category rename", () => {
  it("keeps a refused name instead of reverting to the stored one", async () => {
    mocks.renameCategoryAction.mockResolvedValue({
      error: "That category already exists.",
    });

    await renderAndRename();
    typeInto('input[aria-label="Rename Produce"]', "Fresh produce");

    await submitRename();
    await vi.waitFor(() => {
      expect(container.querySelector('[role="alert"]')?.textContent).toContain(
        "already exists",
      );
    });

    const input = container.querySelector<HTMLInputElement>(
      'input[aria-label="Rename Produce"]',
    );
    expect(input?.value).toBe("Fresh produce");
  });
});
