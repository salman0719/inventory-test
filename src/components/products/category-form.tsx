"use client";

import { useActionState, useState } from "react";
import {
  addCategory,
  type CategoryFormState,
} from "@/app/(app)/products/actions";
import { Button } from "@/components/ui/button";
import { Input, labelClass } from "@/components/ui/field";

export function CategoryForm() {
  const [state, formAction, pending] = useActionState<
    CategoryFormState,
    FormData
  >(addCategory, {});
  // Held in state because React resets an uncontrolled form after every action: a
  // refused name — a category that already exists — would otherwise vanish. A name
  // that was added stays in the box, as it does on the profile form.
  const [name, setName] = useState("");

  return (
    <form action={formAction} className="flex flex-wrap items-start gap-2">
      <label className="flex flex-col gap-1">
        <span className={labelClass}>New category</span>
        <Input
          name="name"
          required
          maxLength={60}
          placeholder="e.g. Packaging"
          value={name}
          onChange={(event) => setName(event.target.value)}
          className="max-w-[190px]"
        />
      </label>
      <Button
        type="submit"
        variant="primary"
        pending={pending}
        pendingLabel="Adding…"
        className="mt-[18px]"
      >
        Add
      </Button>

      {state.error ? (
        <p role="alert" className="w-full text-[12px] text-danger">
          {state.error}
        </p>
      ) : null}
      {state.ok ? (
        <p role="status" className="w-full text-[12px] text-success">
          Category added.
        </p>
      ) : null}
    </form>
  );
}
