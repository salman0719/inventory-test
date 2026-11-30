"use client";

import { useActionState, useState } from "react";
import {
  saveStocktakeAction,
  type StocktakeFormState,
} from "@/app/(app)/stocktake/actions";
import { formatQuantity } from "@/lib/product-input";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { Table, TableHead, TableRow, Td, Th } from "@/components/ui/table";

export type CountLine = {
  id: string;
  productName: string;
  sku: string;
  unitOfMeasure: string;
  expectedQuantity: string;
  countedQuantity: string | null;
};

/**
 * The count sheet. A blank box is "not counted yet"; completing posts one ledger
 * adjustment per entered product, from the live on-hand figure rather than the
 * snapshot beside it. Both buttons submit the same transaction, so the sheet that
 * is completed is exactly the one on screen.
 */
export function CountForm({
  sessionId,
  reference,
  lines,
}: {
  sessionId: string;
  reference: string;
  lines: CountLine[];
}) {
  const [state, formAction, pending] = useActionState<
    StocktakeFormState,
    FormData
  >(saveStocktakeAction, {});
  const [counts, setCounts] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      lines.map((line) => [line.id, line.countedQuantity ?? ""]),
    ),
  );

  return (
    <form action={formAction} className="flex flex-col gap-3">
      <input type="hidden" name="sessionId" value={sessionId} />

      <div className="flex flex-col gap-2 min-[900px]:hidden">
        {lines.map((line) => (
          <div
            key={line.id}
            className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-3"
          >
            <div>
              <div className="text-[13.5px] leading-tight font-semibold">
                {line.productName}
              </div>
              <div className="mt-0.5 font-mono text-[10.5px] text-ink-faint">
                {line.sku}
              </div>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11.5px] text-ink-muted">
                On hand {formatQuantity(line.expectedQuantity)}{" "}
                <span className="text-[10.5px] text-ink-faint">
                  {line.unitOfMeasure}
                </span>
              </span>
              <Input
                size="sm"
                mono
                inputMode="decimal"
                aria-label={`Counted quantity for ${line.productName}`}
                value={counts[line.id] ?? ""}
                onChange={(event) =>
                  setCounts((current) => ({
                    ...current,
                    [line.id]: event.target.value,
                  }))
                }
                placeholder="—"
                className="max-w-24 text-right"
              />
            </div>
          </div>
        ))}
      </div>

      <div className="hidden overflow-x-auto rounded border border-line min-[900px]:block">
        <Table className="min-w-[520px]">
          <TableHead>
            <tr>
              <Th>Product</Th>
              <Th align="right">On hand at start</Th>
              <Th align="right">Counted</Th>
            </tr>
          </TableHead>
          <tbody>
            {lines.map((line) => (
              <TableRow key={line.id}>
                <Td>
                  <input type="hidden" name="lineId" value={line.id} />
                  <span className="block text-[12.5px]">
                    {line.productName}
                  </span>
                  <span className="block font-mono text-[10.5px] text-ink-faint">
                    {line.sku}
                  </span>
                </Td>
                <Td numeric className="text-[12px]">
                  {formatQuantity(line.expectedQuantity)}{" "}
                  <span className="text-[10.5px] text-ink-faint">
                    {line.unitOfMeasure}
                  </span>
                </Td>
                <Td align="right">
                  <Input
                    size="sm"
                    mono
                    name={`count:${line.id}`}
                    inputMode="decimal"
                    aria-label={`Counted quantity for ${line.productName}`}
                    value={counts[line.id] ?? ""}
                    onChange={(event) =>
                      setCounts((current) => ({
                        ...current,
                        [line.id]: event.target.value,
                      }))
                    }
                    placeholder="—"
                    className="ml-auto max-w-24 text-right"
                  />
                </Td>
              </TableRow>
            ))}
          </tbody>
        </Table>
      </div>

      <p className="text-[11px] text-ink-muted">
        Leave a product blank to skip it. Completing adjusts every entered
        product to its count; a count that matches the ledger writes nothing.
      </p>

      {state.error ? (
        <p
          role="alert"
          className="rounded border border-line bg-danger-soft px-2.5 py-2 text-[12px] text-danger"
        >
          {state.error}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          name="intent"
          value="save"
          pending={pending}
          pendingLabel="Saving…"
        >
          Save counts
        </Button>
        <Button
          type="submit"
          name="intent"
          value="complete"
          variant="primary"
          pending={pending}
          onClick={(event) => {
            if (
              !window.confirm(
                `Complete ${reference} and adjust the ledger to these counts?`,
              )
            ) {
              event.preventDefault();
            }
          }}
        >
          Complete stocktake
        </Button>
      </div>
    </form>
  );
}
