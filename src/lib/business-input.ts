import { z } from "zod";

/**
 * Business profile validation.
 *
 * The name is the only field the profile form posts. Type is fixed because it
 * decides which lists and units the screen offers, and currency is a decision
 * rather than a field: changing it would relabel every stored amount without
 * converting anything. Both are shown as facts instead of disabled inputs.
 *
 * The limits are registration's (`src/lib/signup.ts`), so a name a business could
 * be registered with can also be saved here.
 */
export const businessNameSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Enter a business name.")
    .max(80, "Keep the business name to 80 characters or fewer."),
});

export type BusinessNameInput = z.infer<typeof businessNameSchema>;
