// @vitest-environment jsdom
import { act, createElement, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CardBody } from "@/components/list-card";

/**
 * The body both phone cards share: the head, the figure grid, the footer.
 *
 * The grid is CSS, but what it has to lay out is not: every figure keeps its
 * label beside its value in the order it was passed, an odd count leaves its
 * last figure in one half of the two columns instead of stretching it, and the
 * head renders the chip and the aside it was given, and neither when it was
 * not.
 */

/** Whatever the body accepts today; the test does not redeclare its props. */
type BodyProps = ComponentProps<typeof CardBody>;

const stockFigures = [
  { label: "On hand", value: "12" },
  { label: "Reorder at", value: "6" },
  { label: "Cost", value: "$4.20" },
];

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
});

async function render(props: BodyProps) {
  await act(async () => {
    root.render(createElement(CardBody, props));
  });
}

/** The body is a fragment, so its bands are the container's own children. */
function head(): HTMLElement {
  const element = container.firstElementChild;
  if (!(element instanceof HTMLElement)) {
    throw new Error("No card head rendered");
  }
  return element;
}

function grid(): HTMLElement {
  const element = container.children[1];
  if (!(element instanceof HTMLElement)) {
    throw new Error("No figure grid rendered");
  }
  return element;
}

/** Every grid cell, read as a label and the value it is paired with. */
function figures(): { label: string; value: string; cell: HTMLElement }[] {
  return Array.from(grid().children).map((cell) => {
    if (!(cell instanceof HTMLElement)) {
      throw new Error("A figure is not an element");
    }
    const label = cell.firstElementChild;
    const value = cell.lastElementChild;
    if (!label || !value) {
      throw new Error("A figure is missing its label or its value");
    }
    return {
      label: label.textContent ?? "",
      value: value.textContent ?? "",
      cell,
    };
  });
}

describe("the phone card body", () => {
  it("keeps every figure's label with its value, in the order passed", async () => {
    await render({
      title: "Almond milk",
      meta: "PRO-ALM-01 · Dairy",
      figures: stockFigures,
    });

    const cells = figures();
    expect(cells.map(({ label }) => label)).toEqual([
      "On hand",
      "Reorder at",
      "Cost",
    ]);
    expect(cells.map(({ value }) => value)).toEqual(["12", "6", "$4.20"]);
    // Label and value are separate elements; a long value needs the value side
    // to itself or it has nowhere to wrap.
    for (const { cell } of cells) expect(cell.children).toHaveLength(2);
    // The grid is the band under the head, not a line inside it.
    expect(grid().previousElementSibling).toBe(head());
  });

  it("leaves the last figure of an odd count in one half", async () => {
    await render({ title: "Almond milk", figures: stockFigures });

    const cells = figures().map(({ cell }) => cell);
    expect(cells).toHaveLength(3);
    const gridClasses = grid().className.split(/\s+/);
    expect(gridClasses).toContain("grid");
    expect(gridClasses).toContain("grid-cols-2");
    // The third figure starts the second row's first half, and no cell is told
    // to span both columns, so the half beside it stays empty. A span of one
    // would still sit in its half; only a span of two would cross it.
    for (const cell of cells) {
      const classes = cell.className.split(/\s+/);
      expect(classes).not.toContain("col-span-2");
      expect(classes).not.toContain("col-span-full");
    }
    // No filler cell is added for the empty half.
    expect(grid().childElementCount).toBe(3);
  });

  it("puts the aside in the head, beside the title", async () => {
    await render({
      title: "Almond milk",
      meta: "PRO-ALM-01",
      aside: "12 Nov",
      figures: stockFigures,
    });

    const row = head();
    // A row, not a column: the date sits beside the title block.
    expect(row.className).toContain("flex");
    expect(row.className).not.toContain("flex-col");
    expect(row.children[0]?.textContent).toContain("Almond milk");

    const aside = Array.from(row.children).find(
      (child) => child.textContent === "12 Nov",
    );
    if (!aside) throw new Error("The date is not in the head");
    expect(aside.parentElement).toBe(row);
    expect(row.children[0]?.contains(aside)).toBe(false);
    // It is the head's context, not a figure or part of the meta line.
    expect(grid().textContent).not.toContain("12 Nov");
    expect(row.textContent).toContain("PRO-ALM-01");
  });

  it("renders exactly the chip or aside it was given", async () => {
    const badge = createElement("span", null, "Low");

    await render({ title: "Almond milk", badge, figures: stockFigures });
    // The title block and the chip, and no empty aside beside them.
    expect(head().children).toHaveLength(2);
    expect(head().children[1]?.textContent).toBe("Low");

    await act(async () => root.unmount());
    root = createRoot(container);
    await render({
      title: "Almond milk",
      aside: "12 Nov",
      figures: stockFigures,
    });
    expect(head().children).toHaveLength(2);
    expect(head().children[1]?.textContent).toBe("12 Nov");

    await act(async () => root.unmount());
    root = createRoot(container);
    await render({
      title: "Almond milk",
      badge,
      aside: "12 Nov",
      figures: stockFigures,
    });
    // Both were passed, so both render: the chip, then the date at the edge.
    expect(head().children).toHaveLength(3);
    expect(head().children[1]?.textContent).toBe("Low");
    expect(head().children[2]?.textContent).toBe("12 Nov");
  });
});
