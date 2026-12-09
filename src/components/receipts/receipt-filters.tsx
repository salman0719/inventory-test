import { FilterForm } from "@/components/filter-form";
import { FilterSearch } from "@/components/filter-search";
import { MobileFilters, type FilterChip } from "@/components/mobile-filters";
import { Input, Select, labelClass } from "@/components/ui/field";

/** The current view without one filter; the phone's chips are links to it. */
function hrefWith(values: {
  q?: string;
  supplier?: string;
  from?: string;
  to?: string;
}): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value) search.set(key, value);
  }
  const query = search.toString();
  return query ? `/receipts?${query}` : "/receipts";
}

/**
 * The receipts filters (R3, D7): search over the receipt number, the order and the
 * supplier, one supplier, and a received-date range.
 *
 * Nothing here is a status or a bulk action. A receipt is already a finished event,
 * so the only questions worth asking of the list are "which one" and "between when",
 * and the URL carries them so a range can be sent to whoever is chasing a credit.
 *
 * Below 600px the search keeps its own row and the rest open in a sheet; from 600px
 * up the same three fields render in the inline bar.
 */
export function ReceiptFilters({
  q,
  supplierId,
  from,
  to,
  suppliers,
}: {
  q: string;
  supplierId: string;
  from: string;
  to: string;
  suppliers: { id: string; name: string }[];
}) {
  const filtered = q !== "" || supplierId !== "" || from !== "" || to !== "";
  const supplierName = suppliers.find(
    (supplier) => supplier.id === supplierId,
  )?.name;

  const chips: FilterChip[] = [];
  if (supplierId !== "") {
    chips.push({
      label: `Supplier: ${supplierName ?? "Selected"}`,
      href: hrefWith({ q, from, to }),
    });
  }
  if (from !== "") {
    chips.push({
      label: `From ${from}`,
      href: hrefWith({ q, supplier: supplierId, to }),
    });
  }
  if (to !== "") {
    chips.push({
      label: `To ${to}`,
      href: hrefWith({ q, supplier: supplierId, from }),
    });
  }

  // Keyed by the URL's values: the fields are uncontrolled, so a change made
  // outside them — a chip, Clear, Back — has to remount them to show it.
  const fields = (
    <div
      key={`${supplierId}|${from}|${to}`}
      className="flex flex-col gap-3 min-[600px]:contents"
    >
      <label className="flex flex-col gap-1">
        <span className={labelClass}>Supplier</span>
        <Select
          name="supplier"
          defaultValue={supplierId}
          className="min-[600px]:w-auto"
        >
          <option value="">All suppliers</option>
          {suppliers.map((supplier) => (
            <option key={supplier.id} value={supplier.id}>
              {supplier.name}
            </option>
          ))}
        </Select>
      </label>
      <label className="flex flex-col gap-1">
        <span className={labelClass}>Received from</span>
        <Input
          type="date"
          name="from"
          defaultValue={from}
          className="min-[600px]:w-auto"
        />
      </label>
      <label className="flex flex-col gap-1">
        <span className={labelClass}>Received to</span>
        <Input
          type="date"
          name="to"
          defaultValue={to}
          className="min-[600px]:w-auto"
        />
      </label>
    </div>
  );

  return (
    <>
      <div className="hidden min-[600px]:block">
        <FilterForm action="/receipts" filtered={filtered}>
          <label className="flex flex-col gap-1">
            <span className={labelClass}>Search</span>
            <FilterSearch
              value={q}
              placeholder="Receipt, order or supplier"
              className="max-w-[240px]"
            />
          </label>
          {fields}
        </FilterForm>
      </div>

      <MobileFilters
        action="/receipts"
        filtered={filtered}
        q={q}
        searchLabel="Search receipts"
        searchPlaceholder="Receipt, order or supplier"
        chips={chips}
      >
        {fields}
      </MobileFilters>
    </>
  );
}
