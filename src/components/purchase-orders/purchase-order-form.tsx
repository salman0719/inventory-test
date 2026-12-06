"use client";

import { useActionState, useState } from "react";
import {
  saveOrder,
  type OrderFormState,
} from "@/app/(app)/purchase-orders/actions";
import { Button, ButtonLink } from "@/components/ui/button";
import {
  Field,
  Input,
  Select,
  Textarea,
  hintClass,
  labelClass,
} from "@/components/ui/field";
import { suggestedDeliveryDate } from "@/lib/purchase-order-input";

/**
 * The draft order editor: supplier, expected date, notes and the lines.
 *
 * The supplier comes first because that chooses the catalogue; the product select
 * shows every product linked to that supplier, and a product's cost pre-fills the
 * unit cost so the common case is one click per line.
 *
 * Quantities and costs stay strings: they are posted as numeric text and never
 * round through a float on the way to Postgres.
 */

type SupplierOption = {
  id: string;
  name: string;
  leadTimeDays: number | null;
};
type ProductOption = {
  id: string;
  name: string;
  sku: string;
  unitOfMeasure: string;
  costPrice: string;
  supplierIds: string[];
};

export type OrderFormDefaults = {
  id: string;
  supplierId: string;
  expectedDeliveryAt: string;
  notes: string;
  lines: { productId: string; quantity: string; unitCost: string }[];
};

type Row = {
  key: number;
  productId: string;
  quantity: string;
  unitCost: string;
};

let nextKey = 1;

function toRows(defaults: OrderFormDefaults): Row[] {
  if (defaults.lines.length === 0) {
    return [{ key: nextKey++, productId: "", quantity: "", unitCost: "" }];
  }
  return defaults.lines.map((line) => ({
    key: nextKey++,
    productId: line.productId,
    quantity: line.quantity,
    unitCost: line.unitCost,
  }));
}

export function PurchaseOrderForm({
  mode,
  suppliers,
  products,
  defaults,
  cancelHref,
}: {
  mode: "create" | "edit";
  suppliers: SupplierOption[];
  products: ProductOption[];
  defaults: OrderFormDefaults;
  cancelHref: string;
}) {
  const [state, formAction, pending] = useActionState<OrderFormState, FormData>(
    saveOrder,
    {},
  );
  const [supplierId, setSupplierId] = useState(defaults.supplierId);
  const [expectedDeliveryAt, setExpectedDeliveryAt] = useState(
    defaults.expectedDeliveryAt,
  );
  const [rows, setRows] = useState<Row[]>(() => toRows(defaults));
  // Held in state because React resets an uncontrolled form after every action: a
  // refused save would otherwise drop the notes back to the stored ones.
  const [notes, setNotes] = useState(defaults.notes);

  const supplierLeadTime = suppliers.find(
    (supplier) => supplier.id === supplierId,
  )?.leadTimeDays;

  const supplierProducts = products.filter((product) =>
    product.supplierIds.includes(supplierId),
  );

  function updateRow(key: number, patch: Partial<Row>) {
    setRows((current) =>
      current.map((row) => (row.key === key ? { ...row, ...patch } : row)),
    );
  }

  function chooseSupplier(value: string) {
    if (value === supplierId) return;
    const supplier = suppliers.find((option) => option.id === value);
    setSupplierId(value);
    // A line's product may not be linked to the new supplier; keeping it would
    // submit a product the new supplier does not sell.
    setRows([{ key: nextKey++, productId: "", quantity: "", unitCost: "" }]);
    // A suggestion the operator can overwrite, and only when they have not
    // already typed a date of their own.
    setExpectedDeliveryAt((current) =>
      current === ""
        ? (suggestedDeliveryDate(supplier?.leadTimeDays ?? null) ?? current)
        : current,
    );
  }

  function chooseProduct(row: Row, productId: string) {
    const product = products.find((option) => option.id === productId);
    updateRow(row.key, {
      productId,
      unitCost:
        row.unitCost.trim() === "" ? (product?.costPrice ?? "") : row.unitCost,
    });
  }

  return (
    <form action={formAction} className="flex flex-col gap-2.5">
      <input type="hidden" name="id" value={defaults.id} />

      <Field
        label="Supplier"
        hint={
          mode === "edit"
            ? "Changing the supplier clears the lines."
            : undefined
        }
      >
        <Select
          name="supplierId"
          required
          value={supplierId}
          onChange={(event) => chooseSupplier(event.target.value)}
        >
          <option value="">
            {suppliers.length === 0 ? "No suppliers yet" : "Choose a supplier"}
          </option>
          {suppliers.map((supplier) => (
            <option key={supplier.id} value={supplier.id}>
              {supplier.name}
            </option>
          ))}
        </Select>
      </Field>

      <Field label="Expected delivery">
        <Input
          type="date"
          name="expectedDeliveryAt"
          value={expectedDeliveryAt}
          onChange={(event) => setExpectedDeliveryAt(event.target.value)}
        />
        {supplierLeadTime !== null && supplierLeadTime !== undefined ? (
          <span className={hintClass}>
            {supplierLeadTime === 0
              ? "This supplier usually delivers the same day. "
              : `This supplier usually takes ${supplierLeadTime} calendar ${supplierLeadTime === 1 ? "day" : "days"}. `}
            The date is a suggestion you can change.
          </span>
        ) : null}
      </Field>

      <div className="flex flex-col gap-1.5">
        <span className={labelClass}>Lines</span>
        {rows.map((row) => {
          const product = products.find(
            (option) => option.id === row.productId,
          );
          return (
            <div
              key={row.key}
              className="grid grid-cols-[minmax(0,1fr)_72px_84px_auto] items-start gap-1.5"
            >
              <label className="flex min-w-0 flex-col gap-1">
                <span className="sr-only">Product</span>
                <Select
                  name="productId"
                  value={row.productId}
                  onChange={(event) => chooseProduct(row, event.target.value)}
                  disabled={supplierId === ""}
                  className="min-w-0"
                >
                  <option value="">
                    {supplierId === ""
                      ? "Supplier first"
                      : supplierProducts.length === 0
                        ? "No products for this supplier"
                        : "Choose a product"}
                  </option>
                  {supplierProducts.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.name} ({option.sku})
                    </option>
                  ))}
                </Select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="sr-only">Quantity</span>
                <Input
                  name="quantity"
                  inputMode="decimal"
                  placeholder="0"
                  value={row.quantity}
                  onChange={(event) =>
                    updateRow(row.key, { quantity: event.target.value })
                  }
                  mono
                />
                <span className="text-[10.5px] text-ink-faint">
                  {product?.unitOfMeasure ?? "qty"}
                </span>
              </label>
              <label className="flex flex-col gap-1">
                <span className="sr-only">Unit cost</span>
                <Input
                  name="unitCost"
                  inputMode="decimal"
                  placeholder="0.00"
                  value={row.unitCost}
                  onChange={(event) =>
                    updateRow(row.key, { unitCost: event.target.value })
                  }
                  mono
                />
                <span className="text-[10.5px] text-ink-faint">unit cost</span>
              </label>
              <button
                type="button"
                onClick={() =>
                  setRows((current) =>
                    current.length === 1
                      ? current
                      : current.filter((item) => item.key !== row.key),
                  )
                }
                disabled={rows.length === 1}
                aria-label="Remove line"
                className="inline-flex w-8 items-center justify-center rounded border border-line text-[15px] text-ink-muted hover:border-danger hover:text-danger disabled:opacity-40"
              >
                ×
              </button>
            </div>
          );
        })}

        <Button
          type="button"
          size="sm"
          className="mt-0.5 self-start"
          onClick={() =>
            setRows((current) => [
              ...current,
              { key: nextKey++, productId: "", quantity: "", unitCost: "" },
            ])
          }
          disabled={supplierId === ""}
        >
          Add line
        </Button>
      </div>

      <Field label="Notes">
        <Textarea
          name="notes"
          rows={2}
          maxLength={2000}
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          placeholder="Delivery instructions, account reference…"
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

      <div className="mt-0.5 flex items-center gap-2">
        <Button
          type="submit"
          variant="primary"
          disabled={supplierId === ""}
          pending={pending}
          pendingLabel="Saving…"
        >
          {mode === "create" ? "Save draft" : "Save changes"}
        </Button>
        {/* Closes the panel the same way its Close button does: no page render. */}
        <ButtonLink panel href={cancelHref}>
          Cancel
        </ButtonLink>
      </div>
    </form>
  );
}
