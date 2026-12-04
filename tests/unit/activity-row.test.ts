import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ActivityRow } from "@/components/activity/activity-row";
import type { ActivityEntry } from "@/lib/activity";

/**
 * A role change reads as "Changed Ana Cruz's role" plus two tags.
 *
 * The stored sentence used to be "Changed owner from owner to viewer" — the same
 * words as a handle and as a role, three times in one line — and even with a name the
 * pair sat in running text. The roles live in `detail` and the row draws them, so this
 * checks the row and not only the write: the sentence carries no roles and the pair is
 * two tags with an arrow between them, read as "Owner to Viewer".
 */
const entry: ActivityEntry = {
  id: "3f0f9ad2-1f4e-4a54-9c8b-6c3f1c1e0a11",
  action: "member.role_changed",
  entityType: "member",
  entityId: "56ac05d1-b60f-4a8c-ba7b-bbf1a526eba9",
  summary: "Changed Ana Cruz's role",
  actorName: "Amina Haddad",
  createdAt: "2026-12-04T10:00:00.000Z",
  orderId: null,
  roleChange: { from: "owner", to: "staff" },
};

describe("an activity row", () => {
  it("draws a role change as two tags, not as words in the sentence", () => {
    const html = renderToStaticMarkup(createElement(ActivityRow, { entry }));

    expect(html).toContain("Changed Ana Cruz");
    expect(html).not.toContain("from owner");
    expect(html).toContain(">Owner<");
    expect(html).toContain(">Staff<");
    // The arrow is decoration; the whole pair is one labelled image to a reader.
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('aria-label="Owner to Staff"');
    expect(html).not.toContain(">from<");
    expect(html).not.toContain(">to<");
  });

  it("leaves an ordinary row without tags", () => {
    const plain: ActivityEntry = {
      ...entry,
      action: "product.created",
      entityType: "product",
    };
    delete plain.roleChange;

    const html = renderToStaticMarkup(
      createElement(ActivityRow, { entry: plain }),
    );

    expect(html).not.toContain(">Owner<");
  });
});
