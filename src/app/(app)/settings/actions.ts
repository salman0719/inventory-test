"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { businessNameSchema } from "@/lib/business-input";
import { getActiveBusiness, updateBusinessName } from "@/lib/businesses";
import { getSessionUser } from "@/lib/session";

/**
 * Rename the active business — the only profile field that can be changed.
 *
 * The business comes from the session, never from the form, so the id cannot be
 * pointed at another tenant. The role check mirrors the `businesses_update` policy
 * (owners only) and returns a sentence rather than letting a staff member's update
 * quietly touch no rows.
 */

export type BusinessProfileState = { error?: string; ok?: boolean };

function formValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

export async function saveBusinessName(
  _previous: BusinessProfileState,
  formData: FormData,
): Promise<BusinessProfileState> {
  const user = await getSessionUser();
  if (!user) redirect("/sign-in");

  const { active } = await getActiveBusiness(user.id);
  if (!active) return { error: "No business is available to update." };

  if (active.role !== "owner") {
    return { error: "Only the owner can rename the business." };
  }

  const parsed = businessNameSchema.safeParse({
    name: formValue(formData, "name"),
  });

  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "Check the name and try again.",
    };
  }

  const updated = await updateBusinessName(
    user.id,
    active.id,
    parsed.data.name,
  );
  if (!updated) {
    return { error: "The name could not be saved. Reload and try again." };
  }

  // The name is printed by the shell's business switcher and by screens other than
  // this one, so the whole layout is revalidated rather than this route alone.
  revalidatePath("/", "layout");

  return { ok: true };
}
