// @vitest-environment jsdom
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A refused invite must keep the address. React resets an uncontrolled form after
 * every action, so "That address already belongs to a business" used to empty the
 * field; it is held in state now and only emptied once a link is made.
 */

const mocks = vi.hoisted(() => ({
  createTeamInvite: vi.fn(),
  revokeTeamInvite: vi.fn(),
}));

vi.mock("@/app/(app)/settings/actions", () => ({
  createTeamInvite: mocks.createTeamInvite,
  revokeTeamInvite: mocks.revokeTeamInvite,
}));

const { InvitePanel } = await import("@/components/settings/invite-panel");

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

describe("invite panel", () => {
  it("keeps the address that was typed", async () => {
    mocks.createTeamInvite.mockResolvedValue({
      error:
        "That address already belongs to a business, so it cannot be invited.",
    });

    await act(async () => {
      root.render(createElement(InvitePanel, { invites: [] }));
    });

    typeInto('[name="email"]', "rae@example.com");

    await submit();
    await vi.waitFor(() => {
      expect(container.querySelector('[role="alert"]')?.textContent).toContain(
        "already belongs",
      );
    });

    expect(readValue('[name="email"]')).toBe("rae@example.com");
  });

  it("empties the address once a link is made", async () => {
    mocks.createTeamInvite.mockResolvedValue({
      ok: true,
      url: "http://localhost:25000/invite/abc",
      expiresAt: "2026-12-13T00:00:00.000Z",
      email: "rae@example.com",
    });

    await act(async () => {
      root.render(createElement(InvitePanel, { invites: [] }));
    });

    typeInto('[name="email"]', "rae@example.com");

    await submit();
    await vi.waitFor(() => {
      expect(container.textContent).toContain(
        "http://localhost:25000/invite/abc",
      );
    });

    expect(readValue('[name="email"]')).toBe("");
  });
});
