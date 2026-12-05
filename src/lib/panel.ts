import { z } from "zod";

/**
 * The request every panel endpoint accepts.
 *
 * A row click asks for one panel's data instead of re-rendering the page, so this is
 * a server boundary: the mode and the id are validated here, and the business is
 * never part of the request — each endpoint resolves it from the session and the
 * active-business cookie, so an id from another tenant does not resolve.
 */
export const panelRequestSchema = z.object({
  mode: z.enum(["create", "edit", "detail"]),
  id: z.string().trim().max(64).default(""),
  // `z.coerce.boolean()` would read the string "false" as true.
  saved: z
    .union([z.literal("true"), z.literal("false")])
    .default("false")
    .transform((value) => value === "true"),
});

export type PanelRequest = z.infer<typeof panelRequestSchema>;

export type PanelMode = PanelRequest["mode"];

/** The query param each screen names its open row with. */
export type PanelIdKey = "order" | "product" | "supplier";

/**
 * The mode a panel URL asks for.
 *
 * The panel's mode lives in the URL beside the row it shows, and this is the one
 * place that reads it: a row's id wins over `new`, because `new=true` describes
 * a panel with no row in it, so a URL carrying both is asking for that row.
 * Reading it here keeps the order, product and supplier screens from drifting
 * apart on a rule they all need.
 */
export function panelMode(id: string, params: URLSearchParams): PanelMode {
  if (id === "") return params.get("new") === "true" ? "create" : "detail";
  return params.get("edit") === "true" ? "edit" : "detail";
}

/**
 * The overrides that make a row link.
 *
 * A row click is a new place that replaces whatever the panel was showing, so a
 * row link never carries `new`, `edit` or `saved`: a create or edit panel left
 * open in the URL must not reopen over the row that was clicked. The list's own
 * state (search, filters, sort, page) is the caller's, so only the panel params
 * are decided here.
 */
export function rowPanelParams(
  idKey: PanelIdKey,
  id: string,
): Record<string, string | undefined> {
  return { [idKey]: id, new: undefined, edit: undefined, saved: undefined };
}
