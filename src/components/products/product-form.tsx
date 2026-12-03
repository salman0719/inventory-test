"use client";

import { useActionState, useState, type ChangeEvent } from "react";
import {
  saveProduct,
  type ProductFormState,
} from "@/app/(app)/products/actions";
import { Button, ButtonLink } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import type { ProductDefaults } from "@/lib/product-defaults";
import type {
  CategoryOption,
  ProductSupplierLink,
  SupplierOption,
} from "@/lib/products";

const UNITS = [
  "ea",
  "kg",
  "g",
  "L",
  "mL",
  "box",
  "pack",
  "case",
  "bag",
  "bottle",
  "can",
  "roll",
  "dozen",
];

/** Prices arrive from Postgres as numeric strings, which the form shows as-is. */
function toField(value: string | null): string {
  return value ?? "";
}

type Fields = {
  name: string;
  sku: string;
  barcode: string;
  supplierSku: string;
  unitOfMeasure: string;
  categoryId: string;
  supplierId: string;
  costPrice: string;
  sellingPrice: string;
  reorderLevel: string;
  targetStockLevel: string;
  description: string;
};

function initialFields(
  defaults: ProductDefaults,
  links: ProductSupplierLink[],
): Fields {
  const defaultLink = links.find((link) => link.isDefault);
  return {
    name: defaults.name,
    sku: defaults.sku,
    barcode: toField(defaults.barcode),
    supplierSku: toField(defaultLink?.supplierSku ?? null),
    unitOfMeasure: defaults.unitOfMeasure,
    categoryId: defaults.categoryId ?? "",
    supplierId: defaultLink?.supplierId ?? "",
    costPrice: toField(defaults.costPrice),
    sellingPrice: toField(defaults.sellingPrice),
    reorderLevel: defaults.reorderLevel,
    targetStockLevel: toField(defaults.targetStockLevel),
    description: toField(defaults.description),
  };
}

export function ProductForm({
  defaults,
  categories,
  suppliers,
  links,
  cancelHref,
  canSeePrices,
}: {
  defaults: ProductDefaults;
  categories: CategoryOption[];
  suppliers: SupplierOption[];
  links: ProductSupplierLink[];
  cancelHref: string;
  /** Staff edit the catalogue without any price field. */
  canSeePrices: boolean;
}) {
  const [state, formAction, pending] = useActionState<
    ProductFormState,
    FormData
  >(saveProduct, {});
  // Controlled, because React resets an uncontrolled form after every action: a
  // rejected save (a duplicate SKU, a name that is too long) would otherwise wipe
  // everything the operator typed. MovementForm documents the same reason.
  const [fields, setFields] = useState<Fields>(() =>
    initialFields(defaults, links),
  );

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

  /**
   * The code belongs to the chosen supplier, not to the product. Picking a
   * supplier that is already linked loads its saved code; a new supplier starts
   * blank, so the old supplier's code cannot silently move across.
   */
  function chooseSupplier(supplierId: string) {
    const link = links.find((option) => option.supplierId === supplierId);
    setFields((current) => ({
      ...current,
      supplierId,
      supplierSku: link?.supplierSku ?? "",
    }));
  }

  return (
    <form action={formAction} className="flex flex-col gap-2.5">
      <input type="hidden" name="id" value={defaults.id} />

      <Field label="Name">
        <Input {...bind("name")} required maxLength={120} />
      </Field>

      <div className="grid grid-cols-2 gap-2">
        <Field label="SKU">
          <Input {...bind("sku")} required maxLength={40} mono />
        </Field>
        <Field label="Unit">
          <Input
            {...bind("unitOfMeasure")}
            required
            maxLength={12}
            list="product-units"
          />
          <datalist id="product-units">
            {UNITS.map((unit) => (
              <option key={unit} value={unit} />
            ))}
          </datalist>
        </Field>
      </div>

      <Field
        label="Barcode"
        hint="Used by the scanner. Leave it blank when the product has no barcode."
      >
        <Input
          {...bind("barcode")}
          maxLength={80}
          placeholder="optional — the manufacturer's barcode"
          mono
        />
      </Field>

      <Field label="Category">
        <Select {...bind("categoryId")}>
          <option value="">No category</option>
          {categories.map((category) => (
            <option key={category.id} value={category.id}>
              {category.name}
            </option>
          ))}
        </Select>
      </Field>

      <Field
        label="Default supplier"
        hint="A product needs a default supplier. Add other suppliers from the product panel after saving."
      >
        <Select
          name="supplierId"
          value={fields.supplierId}
          onChange={(event) => chooseSupplier(event.target.value)}
          required
          disabled={suppliers.length === 0}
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

      <Field label="Default supplier code">
        <Input
          {...bind("supplierSku")}
          maxLength={60}
          placeholder="optional — the code on their invoice"
          mono
        />
      </Field>

      {canSeePrices ? (
        <div className="grid grid-cols-3 gap-2">
          <Field label="Cost">
            <Input {...bind("costPrice")} required inputMode="decimal" mono />
          </Field>
          <Field label="Sell">
            <Input
              {...bind("sellingPrice")}
              inputMode="decimal"
              placeholder="optional"
              mono
            />
          </Field>
          <Field label="Reorder">
            <Input
              {...bind("reorderLevel")}
              required
              inputMode="decimal"
              mono
            />
          </Field>
        </div>
      ) : (
        <>
          <p className="text-[11.5px] text-ink-muted">
            Prices are set by the owner. Saving this form leaves the stored cost
            and selling price unchanged.
          </p>
          <Field label="Reorder">
            <Input
              {...bind("reorderLevel")}
              required
              inputMode="decimal"
              mono
            />
          </Field>
        </>
      )}

      <Field
        label="Target stock"
        hint="Reorder suggestions aim for this level. Leave it blank to use twice the reorder level."
      >
        <Input
          {...bind("targetStockLevel")}
          inputMode="decimal"
          placeholder="optional"
          mono
        />
      </Field>

      <Field label="Description">
        <Textarea {...bind("description")} rows={3} maxLength={2000} />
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
          Save product
        </Button>
        {/* Closes the panel the same way its Close button does: no page render. */}
        <ButtonLink panel href={cancelHref}>
          Cancel
        </ButtonLink>
      </div>
    </form>
  );
}
