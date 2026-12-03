"use client";

import { useActionState, useState, type ChangeEvent } from "react";
import {
  saveBusinessName,
  type BusinessProfileState,
} from "@/app/(app)/settings/actions";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";

/**
 * The one editable field on Settings.
 *
 * Controlled, because React resets an uncontrolled form after every action: a
 * rejected name (too long, or blank) would otherwise wipe what the operator typed
 * and leave the saved name in its place. `SupplierForm` documents the same reason.
 *
 * A non-owner sees a sentence instead of a form. Only an owner passes the
 * `businesses_update` policy, so a field a staff member cannot save would be a
 * dead control.
 */
export function BusinessProfileForm({
  name,
  canEdit,
}: {
  name: string;
  canEdit: boolean;
}) {
  const [state, formAction, pending] = useActionState<
    BusinessProfileState,
    FormData
  >(saveBusinessName, {});
  const [value, setValue] = useState(name);

  if (!canEdit) {
    return (
      <p className="text-[12px] text-ink-muted">
        Only the owner can rename the business. You can read the profile but not
        change it.
      </p>
    );
  }

  return (
    <form action={formAction} className="flex flex-col gap-2">
      <Field
        label="Business name"
        hint="Shown on every screen and in exported reports."
      >
        <Input
          name="name"
          value={value}
          onChange={(event: ChangeEvent<HTMLInputElement>) =>
            setValue(event.target.value)
          }
          required
          maxLength={80}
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
      {state.ok ? (
        <p role="status" className="text-[12px] text-success">
          Business name saved.
        </p>
      ) : null}

      <div className="flex items-center gap-2">
        <Button
          type="submit"
          variant="primary"
          pending={pending}
          pendingLabel="Saving…"
        >
          Save name
        </Button>
      </div>
    </form>
  );
}
