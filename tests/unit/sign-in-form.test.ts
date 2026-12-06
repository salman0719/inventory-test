// @vitest-environment jsdom
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A refused sign-in must keep the address, and must not keep the password.
 *
 * React resets an uncontrolled form after every action, so the email used to vanish
 * along with the password and had to be retyped. The email is now held in state; the
 * password stays uncontrolled, because the reset emptying a secret is the point.
 */

const mocks = vi.hoisted(() => ({ signIn: vi.fn() }));

vi.mock("@/app/(auth)/sign-in/actions", () => ({ signIn: mocks.signIn }));

const { SignInForm } = await import("@/app/(auth)/sign-in/sign-in-form");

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

describe("sign-in form after a refused sign-in", () => {
  it("keeps the email and clears the password", async () => {
    mocks.signIn.mockResolvedValue({
      error: "Email or password is not correct.",
    });

    await act(async () => {
      root.render(createElement(SignInForm, { next: "/products" }));
    });

    typeInto('[name="email"]', "sichen@gmail.com");
    typeInto('[name="password"]', "wrong-password");

    await submit();
    await vi.waitFor(() => {
      expect(container.querySelector('[role="alert"]')?.textContent).toContain(
        "not correct",
      );
    });

    expect(readValue('[name="email"]')).toBe("sichen@gmail.com");
    expect(readValue('[name="password"]')).toBe("");
  });
});
