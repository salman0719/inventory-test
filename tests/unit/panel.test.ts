import { describe, expect, it } from "vitest";
import { panelMode, rowPanelParams } from "@/lib/panel";

function params(query: string): URLSearchParams {
  return new URLSearchParams(query);
}

describe("panelMode", () => {
  it("opens the create form only when no row is named", () => {
    expect(panelMode("", params("new=true"))).toBe("create");
    expect(panelMode("", params(""))).toBe("detail");
  });

  it("opens the row a URL names, even beside the create flag", () => {
    // The regression this replaced: the list kept `new=true` in its row links, so
    // a row click reopened the blank editor instead of the row.
    expect(panelMode("abc", params("new=true"))).toBe("detail");
    expect(panelMode("abc", params(""))).toBe("detail");
  });

  it("edits only the row a URL names", () => {
    expect(panelMode("abc", params("edit=true"))).toBe("edit");
    expect(panelMode("abc", params("edit=true&new=true"))).toBe("edit");
    expect(panelMode("", params("edit=true"))).toBe("detail");
  });
});

describe("rowPanelParams", () => {
  it("names the row and clears the panel's own flags", () => {
    expect(rowPanelParams("order", "abc")).toEqual({
      order: "abc",
      new: undefined,
      edit: undefined,
      saved: undefined,
    });
    expect(rowPanelParams("product", "p1")).toMatchObject({ product: "p1" });
    expect(rowPanelParams("supplier", "s1")).toMatchObject({ supplier: "s1" });
  });

  it("leaves no flag for a view's href defaults to keep", () => {
    const merged = {
      product: undefined,
      new: "true",
      edit: "true",
      saved: "true",
      ...rowPanelParams("product", "p1"),
    };

    expect(merged.product).toBe("p1");
    expect(merged.new).toBeUndefined();
    expect(merged.edit).toBeUndefined();
    expect(merged.saved).toBeUndefined();
  });

  it("leaves the list's own state alone", () => {
    const merged = {
      q: "beans",
      archived: "true",
      product: undefined,
      ...rowPanelParams("product", "p1"),
    };

    expect(merged).toEqual({
      q: "beans",
      archived: "true",
      product: "p1",
    });
  });
});
