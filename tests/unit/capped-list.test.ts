// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CappedList, type CappedEntry } from "@/components/import/capped-list";

/**
 * The import review step caps long error/warning lists behind a toggle button:
 * capped with a "Show all N (M more)" button, expandable to everything, and
 * collapsing back. A re-upload (new entries) resets to capped.
 */
function entries(count: number, prefix: string): CappedEntry[] {
  return Array.from({ length: count }, (_, index) => ({
    key: `${prefix}-${index}`,
    rowNumber: index + 2,
    message: `${prefix} message ${index}`,
  }));
}

let container: HTMLDivElement;
let root: Root;

function render(list: CappedEntry[]) {
  act(() => {
    root.render(
      createElement(CappedList, {
        entries: list,
        limit: 3,
        noun: "errors",
        listClassName: "errors",
        toneClassName: "tone",
      }),
    );
  });
}

function items(): string[] {
  return Array.from(container.querySelectorAll("li")).map(
    (item) => item.textContent ?? "",
  );
}

function button(): HTMLButtonElement | null {
  return container.querySelector("button");
}

function click(target: HTMLButtonElement | null) {
  act(() => {
    target?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

beforeEach(() => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
});

describe("CappedList", () => {
  it("caps the list and labels the button with the hidden count", () => {
    render(entries(5, "a"));
    expect(items()).toHaveLength(3);
    expect(button()?.textContent).toBe("Show all 5 errors (2 more)");
    expect(button()?.getAttribute("aria-expanded")).toBe("false");
  });

  it("expands to every entry and collapses back", () => {
    render(entries(5, "b"));
    click(button());
    expect(items()).toHaveLength(5);
    expect(button()?.textContent).toBe("Show fewer errors");
    expect(button()?.getAttribute("aria-expanded")).toBe("true");
    click(button());
    expect(items()).toHaveLength(3);
    expect(button()?.textContent).toBe("Show all 5 errors (2 more)");
  });

  it("renders short lists with no button", () => {
    render(entries(2, "c"));
    expect(items()).toHaveLength(2);
    expect(button()).toBeNull();
  });

  it("resets to capped when a new file produces new entries", () => {
    render(entries(5, "d"));
    click(button());
    expect(items()).toHaveLength(5);
    render(entries(5, "e"));
    expect(items()).toHaveLength(3);
    expect(button()?.textContent).toBe("Show all 5 errors (2 more)");
  });
});
