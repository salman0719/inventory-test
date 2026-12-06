"use client";

import { useActionState, useState } from "react";
import {
  deleteCategoryAction,
  renameCategoryAction,
  type CategoryDeleteState,
  type CategoryRenameState,
} from "@/app/(app)/products/actions";
import type { CategoryOption } from "@/lib/products";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { CategoryForm } from "./category-form";

export function CategoryManager({
  categories,
  canEdit,
}: {
  categories: CategoryOption[];
  canEdit: boolean;
}) {
  return (
    <div className="overflow-hidden rounded border border-line bg-surface">
      {canEdit ? (
        <div className="border-b border-line px-3 py-2.5">
          <CategoryForm />
        </div>
      ) : null}

      {categories.length === 0 ? (
        <p className="px-3 py-4 text-[12px] text-ink-muted">
          No categories yet.
          {canEdit ? " Add the first one above." : ""}
        </p>
      ) : (
        <ul className="divide-y divide-line">
          {categories.map((category) => (
            <CategoryRow
              key={`${category.id}|${category.name}`}
              category={category}
              canEdit={canEdit}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function CategoryRow({
  category,
  canEdit,
}: {
  category: CategoryOption;
  canEdit: boolean;
}) {
  const [editing, setEditing] = useState(false);
  // Held from the row's name each time editing starts, because React resets an
  // uncontrolled form after every action: a refused rename would otherwise fall back
  // to the old name and lose what was typed. Cancel throws the draft away.
  const [name, setName] = useState(category.name);
  const [renameState, renameAction, renamePending] = useActionState<
    CategoryRenameState,
    FormData
  >(renameCategoryAction, {});
  const [deleteState, deleteAction, deletePending] = useActionState<
    CategoryDeleteState,
    FormData
  >(deleteCategoryAction, {});

  // A saved rename revalidates the list, so the row remounts on its new name
  // (see the key above) and editing resets without an effect.

  return (
    <li className="flex flex-col gap-2 px-3 py-2">
      <div className="flex items-center gap-3">
        {editing ? (
          <form
            action={renameAction}
            className="flex flex-1 flex-wrap items-center gap-2"
          >
            <input type="hidden" name="id" value={category.id} />
            <label className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="sr-only">Category name</span>
              <Input
                name="name"
                required
                maxLength={60}
                value={name}
                onChange={(event) => setName(event.target.value)}
                aria-label={`Rename ${category.name}`}
                className="min-w-0"
              />
            </label>
            <Button
              type="submit"
              variant="primary"
              pending={renamePending}
              pendingLabel="Saving…"
            >
              Save
            </Button>
            <Button type="button" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </form>
        ) : (
          <>
            <span className="min-w-0 flex-1 truncate text-[13px]">
              {category.name}
            </span>
            <span className="font-mono text-[11px] text-ink-faint">
              {category.productCount} product
              {category.productCount === 1 ? "" : "s"}
            </span>
            {canEdit ? (
              <>
                <Button
                  type="button"
                  onClick={() => {
                    setName(category.name);
                    setEditing(true);
                  }}
                  aria-label={`Rename ${category.name}`}
                >
                  Rename
                </Button>
                <form
                  action={deleteAction}
                  onSubmit={(event) => {
                    if (
                      !window.confirm(
                        category.productCount > 0
                          ? `Delete "${category.name}"? It is still used by ${category.productCount} product${category.productCount === 1 ? "" : "s"}, so this will be refused. Move those products first.`
                          : `Delete "${category.name}"? This cannot be undone.`,
                      )
                    ) {
                      event.preventDefault();
                    }
                  }}
                >
                  <input type="hidden" name="id" value={category.id} />
                  <Button
                    type="submit"
                    variant="danger"
                    pending={deletePending}
                    pendingLabel="Deleting…"
                    aria-label={`Delete ${category.name}`}
                  >
                    Delete
                  </Button>
                </form>
              </>
            ) : null}
          </>
        )}
      </div>

      {renameState.error ? (
        <p role="alert" className="text-[12px] text-danger">
          {renameState.error}
        </p>
      ) : null}
      {deleteState.error ? (
        <p role="alert" className="text-[12px] text-danger">
          {deleteState.error}
        </p>
      ) : null}
    </li>
  );
}
