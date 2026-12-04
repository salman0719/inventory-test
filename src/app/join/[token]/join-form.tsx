"use client";

import Link from "next/link";
import { useActionState, useState, type ChangeEvent } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { joinPath } from "@/lib/invite-input";
import { joinWithInvite, type JoinState } from "./actions";

type Fields = { fullName: string; email: string };

const EMPTY: Fields = { fullName: "", email: "" };

/**
 * The account form for someone joining a team.
 *
 * It asks for no business, because the link decides which business: this is the only
 * registration a joiner ever sees, and it is not the owner's form. The address the
 * link names is shown masked, because the token can be forwarded; the action compares
 * the typed one before spending a confirmation email. The masking happens on the
 * server: a raw address in this component's props would reach the browser.
 */
export function JoinForm({
  inviteToken,
  maskedEmail,
}: {
  inviteToken: string;
  maskedEmail: string | null;
}) {
  const [state, formAction, pending] = useActionState<JoinState, FormData>(
    joinWithInvite,
    {},
  );
  // Controlled, because React resets a form after every action and a rejected
  // registration must not wipe what the person typed. The password is left out, so the
  // reset empties it.
  const [fields, setFields] = useState<Fields>(EMPTY);

  function bind(key: keyof Fields) {
    return {
      name: key,
      value: fields[key],
      onChange: (event: ChangeEvent<HTMLInputElement>) =>
        setFields((current) => ({ ...current, [key]: event.target.value })),
    };
  }

  if (state.sentTo) {
    return (
      <div className="flex flex-col gap-3">
        <div>
          <h2 className="text-[14px] font-semibold">Check your email</h2>
          <p className="mt-1 text-[12px] text-ink-muted">
            If that address is new, a confirmation link is on its way to{" "}
            <span className="font-medium text-ink">{state.sentTo}</span>. Open
            it and the account joins the team straight away.
          </p>
        </div>
        {/* An address that already has an account is answered with a user that has no
            identities, exactly like a new one, so no second account and no second
            email exist. Without this the holder of an existing account waits for a
            confirmation that will not come. */}
        <p className="text-[11px] text-ink-faint">
          Already have an account with that address? No new account was created:{" "}
          <Link
            href={`/sign-in?next=${encodeURIComponent(joinPath(inviteToken))}`}
            className="underline hover:text-accent"
          >
            sign in
          </Link>{" "}
          and the link joins the account that already exists.
        </p>
        <p className="text-[11px] text-ink-faint">
          Nothing after a few minutes? Check the spam folder, or{" "}
          <Link
            href={joinPath(inviteToken)}
            className="underline hover:text-accent"
          >
            start again with another address
          </Link>
          .
        </p>
      </div>
    );
  }

  return (
    <form action={formAction} className="flex flex-col gap-3">
      <input type="hidden" name="inviteToken" value={inviteToken} />

      <Field label="Your name">
        <Input
          {...bind("fullName")}
          size="lg"
          required
          autoComplete="name"
          maxLength={80}
        />
      </Field>

      <Field
        label="Email"
        hint={
          maskedEmail ? `This invitation is for ${maskedEmail}.` : undefined
        }
      >
        <Input
          {...bind("email")}
          size="lg"
          type="email"
          required
          autoComplete="username"
        />
      </Field>

      <Field label="Password" hint="At least 8 characters.">
        {/* Uncontrolled on purpose: React empties the form after every action, so a
            rejected attempt leaves the box blank and ready for a new password. */}
        <Input
          name="password"
          size="lg"
          type="password"
          required
          minLength={8}
          maxLength={72}
          autoComplete="new-password"
        />
      </Field>

      {state.error ? (
        <p
          role="alert"
          className="rounded border border-line bg-danger-soft px-2.5 py-2 text-[12px] text-danger"
        >
          {state.error}
        </p>
      ) : null}

      <Button
        type="submit"
        variant="primary"
        size="lg"
        className="mt-1"
        pending={pending}
        pendingLabel="Creating the account…"
      >
        Create account and join
      </Button>

      <p className="text-[11px] text-ink-faint">
        One account can work in one business. The confirmation email proves the
        address is yours.
      </p>
    </form>
  );
}
