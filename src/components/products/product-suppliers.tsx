"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import {
  addSupplierLink,
  makeDefaultSupplier,
  removeSupplierLink,
  type SupplierLinkFormState,
} from "@/app/(app)/products/actions";
import type { ProductSupplierLink, SupplierOption } from "@/lib/products";
import { Button } from "@/components/ui/button";
import { Input, Select, labelClass } from "@/components/ui/field";

function leadTimeLabel(days: number | null): string {
  if (days === null) return "no lead time";
  if (days === 0) return "same day";
  return `${days} ${days === 1 ? "day" : "days"}`;
}

/**
 * The product's supplier links. The default row is the one the catalogue and
 * stock screens name; every other row is another wholesaler the product can be
 * ordered from. Only the default can be changed here by promoting an alternate;
 * the form's supplier select changes it from scratch.
 */
export function ProductSuppliers({
  productId,
  links,
  suppliers,
  canEdit,
}: {
  productId: string;
  links: ProductSupplierLink[];
  suppliers: SupplierOption[];
  canEdit: boolean;
}) {
  const [addState, addAction, adding] = useActionState<
    SupplierLinkFormState,
    FormData
  >(addSupplierLink, {});
  // Held in state because React resets an uncontrolled form after every action: a
  // refused link — a supplier already linked, a code another product uses — would
  // otherwise clear the supplier, its code and the lead time. A saved link redirects,
  // so there is nothing to clear here.
  const [supplierId, setSupplierId] = useState("");
  const [supplierSku, setSupplierSku] = useState("");
  const [leadTimeDays, setLeadTimeDays] = useState("");
  const addFormRef = useRef<HTMLFormElement>(null);

  const linked = new Set(links.map((link) => link.supplierId));
  const available = suppliers.filter((supplier) => !linked.has(supplier.id));

  // React resets the select's DOM value to its first option even though the held
  // choice never changed, so put it back once the action has returned. The text
  // fields are restored from their props.
  useEffect(() => {
    const select = addFormRef.current?.elements.namedItem("supplierId");
    if (select instanceof HTMLSelectElement) select.value = supplierId;
  }, [addState, supplierId]);

  return (
    <section className="border-t border-line px-3 py-2">
      <h3 className="text-section uppercase tracking-[0.07em] text-ink-muted">
        Suppliers
      </h3>
      <p className="mt-0.5 text-[11px] text-ink-faint">
        Every supplier here can be ordered from. The default is the one shown in
        the catalogue and stock screens.
      </p>

      {links.length === 0 ? (
        <p className="mt-1.5 text-[12px] text-warning">
          No supplier is linked. Edit the product to choose a default.
        </p>
      ) : (
        <ul className="mt-1.5 flex flex-col gap-1.5">
          {links.map((link) => (
            <li
              key={link.id}
              className="rounded border border-line bg-panel px-2 py-1.5"
            >
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <span className="text-[12.5px] font-medium">
                  {link.supplierName}
                </span>
                {link.isDefault ? (
                  <span className="rounded-full bg-accent-soft px-1.5 py-0.5 text-[9.5px] font-medium uppercase tracking-[0.05em] text-accent">
                    Default
                  </span>
                ) : null}
                <span className="ml-auto font-mono text-[10.5px] text-ink-faint">
                  {link.supplierSku ?? "no code"} ·{" "}
                  {leadTimeLabel(link.effectiveLeadTimeDays)}
                </span>
              </div>
              {link.leadTimeDays === null ? null : (
                <p className="text-[10.5px] text-ink-faint">
                  Set on this link, overriding the supplier&apos;s default.
                </p>
              )}
              {canEdit && !link.isDefault ? (
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  <DefaultLinkForm productId={productId} linkId={link.id} />
                  <RemoveLinkForm productId={productId} linkId={link.id} />
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {canEdit ? (
        <form
          ref={addFormRef}
          action={addAction}
          className="mt-2 flex flex-col gap-1.5"
        >
          <input type="hidden" name="productId" value={productId} />
          <span className={labelClass}>Add another supplier</span>
          {available.length === 0 ? (
            <p className="text-[11.5px] text-ink-faint">
              Every active supplier is already linked.
            </p>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-1.5">
                <Select
                  size="sm"
                  name="supplierId"
                  required
                  value={supplierId}
                  onChange={(event) => setSupplierId(event.target.value)}
                >
                  {" "}
                  <option value="">Choose a supplier</option>
                  {available.map((supplier) => (
                    <option key={supplier.id} value={supplier.id}>
                      {supplier.name}
                    </option>
                  ))}
                </Select>
                <Input
                  size="sm"
                  mono
                  name="supplierSku"
                  maxLength={60}
                  value={supplierSku}
                  onChange={(event) => setSupplierSku(event.target.value)}
                  placeholder="their code (optional)"
                />
              </div>
              <div className="flex flex-wrap items-end gap-1.5">
                <label className="flex min-w-[150px] flex-1 flex-col gap-1">
                  <span className={labelClass}>Lead time override</span>
                  <Input
                    size="sm"
                    name="leadTimeDays"
                    inputMode="numeric"
                    value={leadTimeDays}
                    onChange={(event) => setLeadTimeDays(event.target.value)}
                    placeholder="supplier default"
                  />
                </label>
                <Button
                  type="submit"
                  size="sm"
                  pending={adding}
                  pendingLabel="Adding…"
                >
                  Add supplier
                </Button>
              </div>
            </>
          )}
          {addState?.error ? (
            <p role="alert" className="text-[11.5px] text-danger">
              {addState.error}
            </p>
          ) : null}
        </form>
      ) : null}
    </section>
  );
}

function DefaultLinkForm({
  productId,
  linkId,
}: {
  productId: string;
  linkId: string;
}) {
  const [state, action, pending] = useActionState<
    SupplierLinkFormState,
    FormData
  >(makeDefaultSupplier, {});
  return (
    <form action={action} className="flex items-center gap-1.5">
      <input type="hidden" name="productId" value={productId} />
      <input type="hidden" name="linkId" value={linkId} />
      <Button type="submit" size="sm" pending={pending} pendingLabel="Saving…">
        Make default
      </Button>
      {state?.error ? (
        <span role="alert" className="text-[11px] text-danger">
          {state.error}
        </span>
      ) : null}
    </form>
  );
}

function RemoveLinkForm({
  productId,
  linkId,
}: {
  productId: string;
  linkId: string;
}) {
  const [state, action, pending] = useActionState<
    SupplierLinkFormState,
    FormData
  >(removeSupplierLink, {});
  return (
    <form action={action} className="flex items-center gap-1.5">
      <input type="hidden" name="productId" value={productId} />
      <input type="hidden" name="linkId" value={linkId} />
      <Button
        type="submit"
        size="sm"
        variant="danger"
        pending={pending}
        pendingLabel="Removing…"
      >
        Remove
      </Button>
      {state?.error ? (
        <span role="alert" className="text-[11px] text-danger">
          {state.error}
        </span>
      ) : null}
    </form>
  );
}
