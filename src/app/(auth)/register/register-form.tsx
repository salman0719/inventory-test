"use client";

import Link from "next/link";
import { useActionState, useState, type ChangeEvent } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { register, type RegisterState } from "./actions";

const BUSINESS_TYPE_LABELS = [
  { value: "cafe", label: "Café or restaurant" },
  { value: "retail", label: "Retail shop" },
  { value: "other", label: "Something else" },
];

type Fields = {
  fullName: string;
  businessName: string;
  businessType: string;
  email: string;
};

const EMPTY: Fields = {
  fullName: "",
  businessName: "",
  businessType: "cafe",
  email: "",
};

/**
 * The form has two modes. Opened from an invite link it asks for no business: the
 * business is the one the link belongs to, and the account joins it after the
 * address is confirmed. Opened on its own it is the owner registration it always was.
 */
export function RegisterForm({ inviteToken }: { inviteToken?: string }) {
  const [state, formAction, pending] = useActionState<RegisterState, FormData>(
    register,
    {},
  );
  // Controlled, because React resets a form after every action and a rejected
  // registration must not wipe what the applicant typed. The password is left out
  // of this state, so that the reset empties it.
  const [fields, setFields] = useState<Fields>(EMPTY);

  function bind(key: keyof Fields) {
    return {
      name: key,
      value: fields[key],
      onChange: (event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
        setFields((current) => ({ ...current, [key]: event.target.value })),
    };
  }

  if (state.sentTo) {
    return (
      <div className="flex flex-col gap-3">
        <div>
          <h2 className="text-[14px] font-semibold">Check your email</h2>
          <p className="mt-1 text-[12px] text-ink-muted">
            We sent a confirmation link to{" "}
            <span className="font-medium text-ink">{state.sentTo}</span>.{" "}
            {state.invite
              ? "Open it and the account joins the team straight away."
              : "Open it to finish registering; then we review the account before it opens."}
          </p>
        </div>
        {inviteToken ? (
          // An address that already has an account is answered with a user that has
          // no identities, the same as a new one, so no second account and no second
          // email exist. Without this the holder of an existing account waits for a
          // confirmation that will not come.
          <p className="text-[11px] text-ink-faint">
            Already have an account with that address? No new account was
            created:{" "}
            <Link
              href={`/sign-in?next=${encodeURIComponent(`/invite/${inviteToken}`)}`}
              className="underline hover:text-accent"
            >
              sign in
            </Link>{" "}
            and the link joins the account that already exists.
          </p>
        ) : null}
        <p className="text-[11px] text-ink-faint">
          Nothing after a few minutes? Check the spam folder, or{" "}
          <Link
            href={inviteToken ? `/register?invite=${inviteToken}` : "/register"}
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
      {inviteToken ? (
        <input type="hidden" name="inviteToken" value={inviteToken} />
      ) : null}

      <Field label="Your name">
        <Input
          {...bind("fullName")}
          size="lg"
          required
          autoComplete="name"
          maxLength={80}
        />
      </Field>

      {inviteToken ? null : (
        <>
          <Field label="Business name">
            <Input
              {...bind("businessName")}
              size="lg"
              required
              autoComplete="organization"
              maxLength={80}
            />
          </Field>

          <Field label="Business type">
            <Select {...bind("businessType")} size="lg">
              {BUSINESS_TYPE_LABELS.map((type) => (
                <option key={type.value} value={type.value}>
                  {type.label}
                </option>
              ))}
            </Select>
          </Field>
        </>
      )}

      <Field label="Email">
        <Input
          {...bind("email")}
          size="lg"
          type="email"
          required
          autoComplete="username"
        />
      </Field>

      <Field label="Password" hint="At least 8 characters.">
        {/*
          Uncontrolled on purpose. React empties the form after every action, so a
          rejected attempt leaves the box blank and ready for a new password. Holding
          it in state and pinning its value to "" when an error is showing looks
          frozen instead: every keystroke is written to state and immediately
          overwritten on screen by that "".
        */}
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
        {inviteToken ? "Create account and join" : "Create account"}
      </Button>

      <p className="text-[11px] text-ink-faint">
        {inviteToken
          ? "One account can work in one business. The confirmation email proves the address is yours."
          : "Every business is checked by hand before it opens, so the next step after confirming your address is a short wait."}
      </p>
    </form>
  );
}
