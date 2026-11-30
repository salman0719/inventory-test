"use client";

import { useActionState, useState, type ChangeEvent } from "react";
import {
  saveSupplier,
  type SupplierFormState,
} from "@/app/(app)/suppliers/actions";
import { Button, ButtonLink } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/field";
import type { SupplierDefaults } from "@/lib/supplier-defaults";

function toField(value: string | null): string {
  return value ?? "";
}

type Fields = {
  name: string;
  contactName: string;
  email: string;
  phone: string;
  address: string;
  notes: string;
  leadTimeDays: string;
};

function initialFields(defaults: SupplierDefaults): Fields {
  return {
    name: defaults.name,
    contactName: toField(defaults.contactName),
    email: toField(defaults.email),
    phone: toField(defaults.phone),
    address: toField(defaults.address),
    notes: toField(defaults.notes),
    leadTimeDays: defaults.leadTimeDays?.toString() ?? "",
  };
}

export function SupplierForm({
  defaults,
  cancelHref,
}: {
  defaults: SupplierDefaults;
  cancelHref: string;
}) {
  const [state, formAction, pending] = useActionState<
    SupplierFormState,
    FormData
  >(saveSupplier, {});
  // Controlled, because React resets an uncontrolled form after every action: a
  // rejected save (a name that is too long, a malformed email) would otherwise
  // wipe everything the operator typed. MovementForm documents the same reason.
  const [fields, setFields] = useState<Fields>(() => initialFields(defaults));

  function bind(key: keyof Fields) {
    return {
      name: key,
      value: fields[key],
      onChange: (
        event: ChangeEvent<
          HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
        >,
      ) => setFields((current) => ({ ...current, [key]: event.target.value })),
    };
  }

  return (
    <form action={formAction} className="flex flex-col gap-2.5">
      <input type="hidden" name="id" value={defaults.id} />

      <Field label="Business name">
        <Input {...bind("name")} required maxLength={120} />
      </Field>

      <Field label="Contact name">
        <Input {...bind("contactName")} maxLength={80} placeholder="optional" />
      </Field>

      <Field label="Email">
        <Input
          {...bind("email")}
          type="email"
          maxLength={120}
          placeholder="optional"
        />
      </Field>

      <Field label="Phone">
        <Input {...bind("phone")} maxLength={40} placeholder="optional" />
      </Field>

      <Field
        label="Lead time (days)"
        hint="Calendar days from ordering to delivery. Used to pre-fill the expected date on a draft order."
      >
        <Input
          {...bind("leadTimeDays")}
          inputMode="numeric"
          maxLength={3}
          placeholder="optional"
          mono
        />
      </Field>

      <Field label="Address">
        <Textarea
          {...bind("address")}
          rows={2}
          maxLength={200}
          placeholder="optional"
        />
      </Field>

      <Field label="Notes">
        <Textarea
          {...bind("notes")}
          rows={3}
          maxLength={2000}
          placeholder="delivery days, order cut-off, account terms"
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

      <div className="mt-1 flex items-center gap-2">
        <Button
          type="submit"
          variant="primary"
          pending={pending}
          pendingLabel="Saving…"
        >
          Save supplier
        </Button>
        {/* Closes the panel the same way its Close button does: no page render. */}
        <ButtonLink panel href={cancelHref}>
          Cancel
        </ButtonLink>
      </div>
    </form>
  );
}
