/**
 * An ABN as the paper prints it: "51 824 753 556".
 *
 * The column stores eleven digits with no spaces, and the settings field starts from
 * the printed grouping. Both the letterhead preview and the receipt sheet call this,
 * so neither can show a shape the other does not — the preview used to print exactly
 * what was typed while the paper printed the stored digits.
 *
 * A value that is not eleven digits (a half-typed field, a legacy row) is returned as
 * given rather than reformatted into something that never existed.
 */
export function formatAbn(value: string | null): string {
  if (!value) return "";

  const digits = value.replace(/\D/g, "");
  if (digits.length !== 11) return value;

  return `${digits.slice(0, 2)} ${digits.slice(2, 5)} ${digits.slice(5, 8)} ${digits.slice(8)}`;
}
