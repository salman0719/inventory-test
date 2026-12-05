"use client";

import { Select, labelClass } from "@/components/ui/field";
import { useRouter } from "next/navigation";
import { useRef, useState, type ChangeEvent } from "react";
import {
  confirmProductImport,
  previewProductImport,
  type ConfirmImportResult,
} from "@/app/(app)/import/actions";
import { toCsv } from "@/lib/csv";
import type { ImportPageData } from "@/lib/csv-import";
import {
  HEADER_ROW_LIMIT,
  IMPORT_FIELDS,
  IMPORT_LIMITS,
  groupCreateNotices,
  groupMissingNotices,
  mapHeaders,
  productTemplateRows,
  sampleValues,
  suggestHeaderRow,
  type ColumnMatch,
  type ImportEvaluation,
  type ImportField,
  type ImportOptions,
} from "@/lib/import-input";
import { formatMoney } from "@/lib/product-input";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink, buttonClass } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableHead, TableRow, Td, Th } from "@/components/ui/table";
import { CappedList } from "./capped-list";
import { ImportHistory } from "./import-history";
import { readCsvFile } from "./read-csv-file";

type Step = 1 | 2 | 3 | 4;

const STEPS = ["Choose a file", "Match columns", "Review", "Done"] as const;

const DEFAULT_OPTIONS: ImportOptions = {
  updateExisting: false,
  createSuppliers: false,
  createCategories: true,
  partial: false,
};

/** The review paints this many valid rows; the rest is one click away. */
const VALID_ROWS_SHOWN = 10;

type ImportResult = Extract<ConfirmImportResult, { ok: true }>;

export function ImportWorkbench({
  data,
  currency,
}: {
  data: ImportPageData;
  currency: string;
}) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);

  const [step, setStep] = useState<Step>(1);
  const [busy, setBusy] = useState(false);
  // Checking options re-runs the review; importing writes rows. They are two
  // requests, so the button label must not follow the re-check.
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [filename, setFilename] = useState("");
  const [rows, setRows] = useState<string[][]>([]);
  const [headerRow, setHeaderRow] = useState(1);
  const [suggestedHeaderRow, setSuggestedHeaderRow] = useState<number | null>(
    null,
  );
  const [mapping, setMapping] = useState<ColumnMatch[]>([]);
  const [defaultSupplierId, setDefaultSupplierId] = useState("");
  const [options, setOptions] = useState<ImportOptions>(DEFAULT_OPTIONS);
  const [evaluation, setEvaluation] = useState<ImportEvaluation | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState(() =>
    crypto.randomUUID(),
  );

  const headers = rows[headerRow - 1] ?? [];
  const dataRowCount = Math.max(rows.length - headerRow, 0);
  const mapped = new Set(
    mapping
      .map((match) => match.field)
      .filter((field): field is ImportField => field !== null),
  );
  const mappingComplete = mapped.has("name") && mapped.has("sku");
  const openingCount =
    evaluation?.rows.filter(
      (row) => row.status === "new" && Number(row.values?.opening ?? 0) > 0,
    ).length ?? 0;

  function buildRequest(nextOptions: ImportOptions) {
    return {
      filename: filename.trim() === "" ? "products.csv" : filename,
      rowOffset: headerRow + 1,
      rows: rows.slice(headerRow),
      mapping: mapping.map((match) => ({
        index: match.index,
        field: match.field,
      })),
      defaultSupplierId: defaultSupplierId === "" ? null : defaultSupplierId,
      options: nextOptions,
      idempotencyKey,
    };
  }

  async function readFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setError(null);
    setNotice(null);

    const read = await readCsvFile(file);
    if (!read.ok) {
      setError(read.error);
      return;
    }

    setNotice(read.notice);
    const suggestion = suggestHeaderRow(read.rows);
    setRows(read.rows);
    setFilename(read.filename);
    setHeaderRow(suggestion?.rowNumber ?? 1);
    setSuggestedHeaderRow(
      suggestion && suggestion.rowNumber > 1 ? suggestion.rowNumber : null,
    );
    setMapping(suggestion?.mapping ?? mapHeaders(read.rows[0] ?? []));
    setDefaultSupplierId("");
    setOptions(DEFAULT_OPTIONS);
    setEvaluation(null);
    setResult(null);
    setIdempotencyKey(crypto.randomUUID());
    setStep(2);
  }

  function chooseHeaderRow(value: number) {
    setHeaderRow(value);
    setMapping(mapHeaders(rows[value - 1] ?? []));
    setEvaluation(null);
  }

  function chooseField(index: number, field: ImportField | "") {
    setMapping((current) =>
      current.map((match, currentIndex) => {
        if (currentIndex === index) {
          return { ...match, field: field === "" ? null : field, source: null };
        }
        if (field !== "" && match.field === field) {
          return { ...match, field: null, source: null };
        }
        return match;
      }),
    );
  }

  async function preview(nextOptions: ImportOptions = options) {
    setError(null);
    if (!mappingComplete) {
      setError("Map Product name and SKU before checking the file.");
      return;
    }
    if (dataRowCount > IMPORT_LIMITS.rows) {
      setError(
        `This file has ${dataRowCount} product rows. The limit is ${IMPORT_LIMITS.rows}; split it before importing.`,
      );
      return;
    }

    setChecking(true);
    try {
      const response = await previewProductImport(buildRequest(nextOptions));
      if (!response.ok) {
        setError(response.error);
        return;
      }
      setEvaluation(response.evaluation);
      setStep(3);
    } catch {
      setError("The file could not be checked. Reload and try again.");
    } finally {
      setChecking(false);
    }
  }

  async function changeOption(key: keyof ImportOptions, value: boolean) {
    const next = { ...options, [key]: value };
    setOptions(next);
    if (key === "partial") return;
    await preview(next);
  }

  async function confirm() {
    setError(null);
    setBusy(true);
    try {
      const response = await confirmProductImport(buildRequest(options));
      if (!response.ok) {
        setError(response.error);
        return;
      }
      setResult(response);
      setStep(4);
      router.refresh();
    } catch {
      setError("The import was not saved. Reload and try again.");
    } finally {
      setBusy(false);
    }
  }

  function anotherFile() {
    setStep(1);
    setRows([]);
    setFilename("");
    setMapping([]);
    setHeaderRow(1);
    setSuggestedHeaderRow(null);
    setDefaultSupplierId("");
    setOptions(DEFAULT_OPTIONS);
    setEvaluation(null);
    setResult(null);
    setError(null);
    setNotice(null);
    setIdempotencyKey(crypto.randomUUID());
  }

  function downloadTemplate() {
    const blob = new Blob([toCsv(productTemplateRows())], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "product-import-template.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="flex max-w-[980px] flex-col gap-3">
      <ol
        className="grid grid-cols-2 gap-1.5 min-[600px]:flex min-[600px]:flex-wrap"
        aria-label="Import steps"
      >
        {STEPS.map((label, index) => {
          const number = (index + 1) as Step;
          const current = step === number;
          const complete = step > number;
          return (
            <li
              key={label}
              aria-current={current ? "step" : undefined}
              className={`flex items-center gap-1.5 rounded border px-2 py-1 text-[11px] ${
                current
                  ? "border-accent bg-accent-soft text-accent"
                  : complete
                    ? "border-success/40 bg-success-soft text-success"
                    : "border-line bg-surface text-ink-muted"
              }`}
            >
              <span className="grid h-5 w-5 place-items-center rounded-full border border-current font-mono text-[10px]">
                {number}
              </span>
              {label}
            </li>
          );
        })}
      </ol>

      {error ? (
        <p
          role="alert"
          className="rounded border border-danger/40 bg-danger-soft px-3 py-2 text-[12px] text-danger"
        >
          {error}
        </p>
      ) : null}

      {notice ? (
        <p
          role="status"
          className="rounded border border-warning/40 bg-warning-soft px-3 py-2 text-[12px] text-warning"
        >
          {notice}
        </p>
      ) : null}

      {step === 1 ? (
        <>
          <div className="grid gap-3 min-[760px]:grid-cols-2">
            <section className="rounded border border-line bg-surface">
              <header className="border-b border-line px-3 py-2">
                <h2 className="text-[13px] font-semibold">
                  Upload a CSV or TSV
                </h2>
                <p className="text-[11px] text-ink-muted">
                  One row per product. The file is read in this browser; only
                  the mapped rows are sent to be checked.
                </p>
              </header>
              <div className="flex flex-col gap-2 px-3 py-3">
                <label
                  className={buttonClass({
                    variant: "primary",
                    className: "w-fit cursor-pointer",
                  })}
                >
                  Choose a file
                  <input
                    ref={fileRef}
                    type="file"
                    accept=".csv,.tsv,text/csv,text/tab-separated-values"
                    className="sr-only"
                    onChange={readFile}
                  />
                </label>
                <p className="text-[11px] text-ink-muted">
                  {IMPORT_LIMITS.rows} rows, {IMPORT_LIMITS.columns} columns and
                  1 MB maximum. Comma, semicolon and tab separated files are
                  read.
                </p>
              </div>
            </section>

            <section className="rounded border border-line bg-surface">
              <header className="border-b border-line px-3 py-2">
                <h2 className="text-[13px] font-semibold">
                  Start from the template
                </h2>
                <p className="text-[11px] text-ink-muted">
                  The template, the import and a future export share one column
                  list, so a template file maps without changes.
                </p>
              </header>
              <div className="flex flex-col gap-2 px-3 py-3">
                <Button
                  type="button"
                  className="w-fit"
                  onClick={downloadTemplate}
                >
                  Download template
                </Button>
                <p className="text-[11px] text-ink-muted">
                  Required columns: Product name and SKU. Unit, cost and reorder
                  level have defaults.
                </p>
              </div>
            </section>
          </div>

          <ImportHistory history={data.history} />
        </>
      ) : null}

      {step === 2 ? (
        <section className="rounded border border-line bg-surface">
          <header className="flex flex-wrap items-start gap-x-3 gap-y-1 border-b border-line px-3 py-2">
            <div>
              <h2 className="text-[13px] font-semibold">Match your columns</h2>
              <p className="text-[11px] text-ink-muted">
                {filename} · {dataRowCount} product row
                {dataRowCount === 1 ? "" : "s"} · {headers.length} column
                {headers.length === 1 ? "" : "s"}
              </p>
            </div>
            <Button type="button" className="ml-auto" onClick={anotherFile}>
              Choose another file
            </Button>
          </header>

          <div className="flex flex-wrap items-end gap-3 border-b border-line px-3 py-2.5">
            <label className="flex flex-col gap-1">
              <span className={` flex items-center gap-1.5`}>
                Header row
                {suggestedHeaderRow === headerRow ? (
                  <span className="rounded bg-success-soft px-1.5 py-0.5 text-[10px] font-medium normal-case tracking-normal text-success">
                    Suggested
                  </span>
                ) : null}
              </span>
              <Select
                value={headerRow}
                onChange={(event) =>
                  chooseHeaderRow(Number(event.target.value))
                }
              >
                {Array.from(
                  {
                    length: Math.min(
                      HEADER_ROW_LIMIT,
                      Math.max(rows.length - 1, 1),
                    ),
                  },
                  (_, index) => index + 1,
                ).map((number) => (
                  <option key={number} value={number}>
                    Row {number}
                  </option>
                ))}
              </Select>
            </label>

            <label className="flex min-w-[240px] flex-col gap-1">
              <span className={labelClass}>Supplier for rows without one</span>
              <Select
                value={defaultSupplierId}
                onChange={(event) => setDefaultSupplierId(event.target.value)}
              >
                <option value="">Use a Supplier column</option>
                {data.suppliers.map((supplier) => (
                  <option key={supplier.id} value={supplier.id}>
                    {supplier.name}
                  </option>
                ))}
              </Select>
            </label>

            {suggestedHeaderRow !== null && suggestedHeaderRow === headerRow ? (
              <p className="basis-full text-[11px] text-success">
                Column names found on row {suggestedHeaderRow}. Check the
                mapping before continuing, or choose another header row.
              </p>
            ) : null}
          </div>

          <ul className="flex flex-col min-[900px]:hidden">
            {mapping.map((match) => (
              <li
                key={match.index}
                className="flex flex-col gap-1.5 border-b border-line px-3 py-2.5 last:border-0"
              >
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <span className="text-[12px] font-medium">
                    {headers[match.index]?.trim() || "(blank header)"}
                  </span>
                  {match.field ? (
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                        match.source === "header" || match.source === "alias"
                          ? "bg-success-soft text-success"
                          : "bg-warning-soft text-warning"
                      }`}
                    >
                      {match.source === "header"
                        ? "Header"
                        : match.source === "alias"
                          ? "Alias"
                          : "Manual"}
                    </span>
                  ) : null}
                </div>
                <p className="text-[11px] text-ink-muted">
                  <span className="text-ink-faint">Sample </span>
                  {sampleValues(rows.slice(headerRow), match.index).join(
                    " · ",
                  ) || "—"}
                </p>
                <label className="flex flex-col gap-1">
                  <span className={labelClass}>Import as</span>
                  <Select
                    aria-label={`Import ${headers[match.index] ?? "column"} as`}
                    value={match.field ?? ""}
                    onChange={(event) =>
                      chooseField(
                        match.index,
                        event.target.value as ImportField | "",
                      )
                    }
                  >
                    <option value="">Ignore this column</option>
                    {IMPORT_FIELDS.map((field) => (
                      <option key={field.key} value={field.key}>
                        {field.label}
                        {field.required ? " (required)" : ""}
                      </option>
                    ))}
                  </Select>
                </label>
              </li>
            ))}
          </ul>

          <div className="table-wrap hidden overflow-x-auto min-[900px]:block">
            <Table size="sm" className="min-w-[640px]">
              <TableHead>
                <tr>
                  <Th>CSV column</Th>
                  <Th>Sample values</Th>
                  <Th>Import as</Th>
                </tr>
              </TableHead>
              <tbody>
                {mapping.map((match) => (
                  <TableRow key={match.index}>
                    <Td>
                      <span className="font-medium">
                        {headers[match.index]?.trim() || "(blank header)"}
                      </span>
                      {match.field ? (
                        <span
                          className={`ml-2 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                            match.source === "header" ||
                            match.source === "alias"
                              ? "bg-success-soft text-success"
                              : "bg-warning-soft text-warning"
                          }`}
                        >
                          {match.source === "header"
                            ? "Header"
                            : match.source === "alias"
                              ? "Alias"
                              : "Manual"}
                        </span>
                      ) : null}
                    </Td>
                    <Td className="text-ink-muted">
                      {sampleValues(rows.slice(headerRow), match.index).join(
                        " · ",
                      ) || "—"}
                    </Td>
                    <Td>
                      <Select
                        aria-label={`Import ${headers[match.index] ?? "column"} as`}
                        value={match.field ?? ""}
                        onChange={(event) =>
                          chooseField(
                            match.index,
                            event.target.value as ImportField | "",
                          )
                        }
                        className="min-w-[180px]"
                      >
                        <option value="">Ignore this column</option>
                        {IMPORT_FIELDS.map((field) => (
                          <option key={field.key} value={field.key}>
                            {field.label}
                            {field.required ? " (required)" : ""}
                          </option>
                        ))}
                      </Select>
                    </Td>
                  </TableRow>
                ))}
              </tbody>
            </Table>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-line px-3 py-2.5">
            <p className="text-[11px] text-ink-muted">
              {mappingComplete
                ? "Product name and SKU are mapped."
                : "Map Product name and SKU to continue."}
            </p>
            <div className="ml-auto flex items-center gap-2">
              <Button type="button" onClick={anotherFile}>
                Back
              </Button>
              <Button
                type="button"
                variant="primary"
                disabled={checking || busy || !mappingComplete}
                pending={checking}
                pendingLabel="Checking…"
                onClick={() => preview()}
              >
                Continue to review
              </Button>
            </div>
          </div>
        </section>
      ) : null}

      {step === 3 && evaluation ? (
        <ReviewStep
          evaluation={evaluation}
          options={options}
          busy={busy}
          checking={checking}
          currency={currency}
          openingCount={openingCount}
          onChangeOption={changeOption}
          onBack={() => {
            setError(null);
            setStep(2);
          }}
          onConfirm={confirm}
        />
      ) : null}

      {step === 4 && result ? (
        <>
          <section className="rounded border border-success/40 bg-success-soft px-4 py-3">
            <h2 className="text-[14px] font-semibold text-success">
              Import complete
            </h2>
            <p className="mt-0.5 text-[12px] text-ink">
              {result.imported} new product
              {result.imported === 1 ? "" : "s"}
              {result.updated > 0 ? `, ${result.updated} updated` : ""}
              {result.openingMovements > 0
                ? `, ${result.openingMovements} opening balance${
                    result.openingMovements === 1 ? "" : "s"
                  } written`
                : ""}
              {result.skipped > 0 ? `, ${result.skipped} skipped` : ""}.
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <ButtonLink href="/products" variant="primary">
                Open products
              </ButtonLink>
              <ButtonLink href="/activity">View activity</ButtonLink>
              <Button type="button" variant="ghost" onClick={anotherFile}>
                Import another file
              </Button>
            </div>
          </section>

          <ImportHistory history={data.history} />
        </>
      ) : null}
    </div>
  );
}

function ReviewStep({
  evaluation,
  options,
  busy,
  checking,
  currency,
  openingCount,
  onChangeOption,
  onBack,
  onConfirm,
}: {
  evaluation: ImportEvaluation;
  options: ImportOptions;
  busy: boolean;
  checking: boolean;
  currency: string;
  openingCount: number;
  onChangeOption: (key: keyof ImportOptions, value: boolean) => void;
  onBack: () => void;
  onConfirm: () => void;
}) {
  const { counts } = evaluation;
  const importable = counts.newRows + counts.updateRows;
  const skipped = counts.errorRows + counts.skippedRows;
  const errors = evaluation.rows
    .filter((row) => row.status === "error")
    .flatMap((row) => row.errors.map((message) => ({ row, message })));
  const { notices: createNotices, rowWarnings } = groupCreateNotices(
    evaluation.rows,
  );
  const { notices: missingNotices, rowErrors } = groupMissingNotices(
    evaluation.rows,
  );
  const valid = evaluation.rows.filter(
    (row) => row.status === "new" || row.status === "update",
  );
  // A 500-row file would make the review step unreasonably tall, so only the
  // first rows paint until the reader asks for the rest.
  const [showAllValid, setShowAllValid] = useState(false);
  const preview = showAllValid ? valid : valid.slice(0, VALID_ROWS_SHOWN);

  return (
    <section className="rounded border border-line bg-surface">
      <header className="border-b border-line px-3 py-2">
        <h2 className="text-[13px] font-semibold">Review the import</h2>
        <p className="text-[11px] text-ink-muted">
          Every row is checked against the current catalogue. Nothing is written
          until you confirm.
        </p>
      </header>

      <dl className="grid grid-cols-2 gap-2 px-3 py-2.5 min-[680px]:grid-cols-6">
        <Figure label="Rows" value={counts.totalRows} />
        <Figure label="New" value={counts.newRows} tone="success" />
        <Figure label="Update" value={counts.updateRows} />
        <Figure label="Opening" value={openingCount} />
        <Figure label="Skipped" value={counts.skippedRows} />
        <Figure label="Errors" value={counts.errorRows} tone="danger" />
      </dl>

      {errors.length > 0 ? (
        <div className="mx-3 mb-2.5 rounded border border-danger/40 bg-danger-soft px-2.5 py-2">
          <p className="text-[12px] font-medium text-danger">
            {counts.errorRows} row{counts.errorRows === 1 ? "" : "s"} cannot be
            imported
          </p>
          {missingNotices.length > 0 ? (
            <ul className="mt-1 space-y-0.5 text-[11px] text-danger">
              {missingNotices.map((notice) => (
                <li
                  key={`${notice.kind}-${notice.name}`}
                  className="flex flex-wrap items-baseline gap-x-1"
                >
                  {notice.kind === "category" ? "Category" : "Supplier"}{" "}
                  <Badge variant="pill">{notice.name}</Badge>{" "}
                  {notice.kind === "category"
                    ? "does not exist"
                    : "is not a supplier yet"}{" "}
                  <span className="text-danger/80">
                    {`— ${formatRows(notice.rows)}.`}
                  </span>{" "}
                  {notice.kind === "category"
                    ? "Tick “Create missing categories” or add it first."
                    : "Tick “Create missing suppliers” or add it first."}
                </li>
              ))}
            </ul>
          ) : null}
          {rowErrors.length > 0 ? (
            <CappedList
              entries={rowErrors.map((error, index) => ({
                key: `${error.rowNumber}-error-${index}`,
                rowNumber: error.rowNumber,
                message: error.message,
              }))}
              limit={30}
              noun="errors"
              listClassName="mt-1 space-y-0.5 text-[11px] text-danger"
              toneClassName="text-danger"
            />
          ) : null}
          <p className="mt-1 text-[11px] text-danger">
            Fix the file and upload it again, or import only the valid rows.
          </p>
        </div>
      ) : null}

      {createNotices.length > 0 || rowWarnings.length > 0 ? (
        <div className="mx-3 mb-2.5 rounded border border-warning/40 bg-warning-soft px-2.5 py-2">
          <p className="text-[12px] font-medium text-warning">
            {counts.warningRows} row{counts.warningRows === 1 ? "" : "s"} with a
            warning
          </p>
          {createNotices.length > 0 ? (
            <ul className="mt-1 space-y-0.5 text-[11px] text-warning">
              {createNotices.map((notice) => (
                <li
                  key={`${notice.kind}-${notice.name}`}
                  className="flex flex-wrap items-baseline gap-x-1"
                >
                  {notice.kind === "category" ? "Category" : "Supplier"}{" "}
                  <Badge variant="pill" tone="neutral">
                    {notice.name}
                  </Badge>{" "}
                  will be created{" "}
                  <span className="text-warning/80">
                    {`— ${formatRows(notice.rows)}`}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          {rowWarnings.length > 0 ? (
            <CappedList
              entries={rowWarnings.map((warning, index) => ({
                key: `${warning.rowNumber}-warning-${index}`,
                rowNumber: warning.rowNumber,
                message: warning.message,
              }))}
              limit={8}
              noun="warnings"
              listClassName="mt-1 space-y-0.5 text-[11px] text-warning"
              toneClassName="text-warning"
            />
          ) : null}
        </div>
      ) : null}

      <div className="mx-3 mb-2.5 rounded border border-line">
        <ul className="flex flex-col min-[900px]:hidden">
          {preview.map((row) => (
            <li
              key={row.rowNumber}
              className="border-b border-line px-2 py-1.5 last:border-0"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-[12px] font-medium">{row.name}</p>
                  <p className="font-mono text-[11px] text-ink-faint">
                    {row.sku}
                  </p>
                </div>
                <span
                  className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                    row.status === "update"
                      ? "bg-warning-soft text-warning"
                      : "bg-success-soft text-success"
                  }`}
                >
                  {row.status === "update" ? "Update" : "New"}
                </span>
              </div>
              <p className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-ink-muted">
                <span>
                  Row <span className="font-mono">{row.rowNumber}</span>
                </span>
                <span>
                  Opening{" "}
                  <span className="font-mono text-ink">
                    {row.values?.opening ?? "0"}
                  </span>
                </span>
                <span>
                  Cost{" "}
                  <span className="font-mono text-ink">
                    {row.values?.costPrice === null ||
                    row.values?.costPrice === undefined
                      ? "—"
                      : formatMoney(row.values.costPrice, currency)}
                  </span>
                </span>
              </p>
            </li>
          ))}
        </ul>

        <div className="table-wrap hidden overflow-x-auto min-[900px]:block">
          <Table size="sm" className="min-w-[560px]">
            <TableHead>
              <tr>
                <Th>Row</Th>
                <Th>Product</Th>
                <Th>SKU</Th>
                <Th align="right">Opening</Th>
                <Th align="right">Cost</Th>
                <Th>Action</Th>
              </tr>
            </TableHead>
            <tbody>
              {preview.map((row) => (
                <TableRow key={row.rowNumber}>
                  <Td className="font-mono text-[11px] text-ink-muted">
                    {row.rowNumber}
                  </Td>
                  <Td>{row.name}</Td>
                  <Td className="font-mono">{row.sku}</Td>
                  <Td numeric>{row.values?.opening ?? "0"}</Td>
                  <Td numeric>
                    {row.values?.costPrice === null ||
                    row.values?.costPrice === undefined
                      ? "—"
                      : formatMoney(row.values.costPrice, currency)}
                  </Td>
                  <Td>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                        row.status === "update"
                          ? "bg-warning-soft text-warning"
                          : "bg-success-soft text-success"
                      }`}
                    >
                      {row.status === "update" ? "Update" : "New"}
                    </span>
                  </Td>
                </TableRow>
              ))}
            </tbody>
          </Table>
        </div>
        {importable > VALID_ROWS_SHOWN ? (
          <p className="flex flex-wrap items-baseline gap-x-1 border-t border-line px-2 py-1 text-[11px] text-ink-muted">
            {showAllValid ? (
              <span>Showing all {importable} valid rows.</span>
            ) : (
              <span>
                and {importable - preview.length} more valid row
                {importable - preview.length === 1 ? "" : "s"}.
              </span>
            )}
            <button
              type="button"
              aria-expanded={showAllValid}
              onClick={() => setShowAllValid((value) => !value)}
              className="cursor-pointer font-medium underline underline-offset-2 hover:text-ink"
            >
              {showAllValid ? "Show fewer" : `Show all ${importable}`}
            </button>
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-2 border-t border-line px-3 py-2.5">
        <label className="flex items-start gap-2 text-[12px]">
          <Checkbox
            checked={options.updateExisting}
            onChange={(event) =>
              onChangeOption("updateExisting", event.target.checked)
            }
            disabled={busy || checking}
          />
          <span>
            <span className="font-medium">Update existing products</span>
            <span className="block text-[11px] text-ink-muted">
              SKU is the key. Catalogue fields are refreshed; stock is never
              changed.
            </span>
          </span>
        </label>

        <label className="flex items-start gap-2 text-[12px]">
          <Checkbox
            checked={options.createSuppliers}
            onChange={(event) =>
              onChangeOption("createSuppliers", event.target.checked)
            }
            disabled={busy || checking}
          />
          <span>
            <span className="font-medium">Create missing suppliers</span>
            <span className="block text-[11px] text-ink-muted">
              Off by default. The names that would be created are listed above.
            </span>
          </span>
        </label>

        <label className="flex items-start gap-2 text-[12px]">
          <Checkbox
            checked={options.createCategories}
            onChange={(event) =>
              onChangeOption("createCategories", event.target.checked)
            }
            disabled={busy || checking}
          />
          <span>
            <span className="font-medium">Create missing categories</span>
            <span className="block text-[11px] text-ink-muted">
              Blank categories stay empty; an existing name is reused.
            </span>
          </span>
        </label>

        {counts.errorRows > 0 ? (
          <label className="flex items-start gap-2 text-[12px]">
            <Checkbox
              checked={options.partial}
              onChange={(event) =>
                onChangeOption("partial", event.target.checked)
              }
              disabled={busy || checking}
            />
            <span>
              <span className="font-medium text-warning">
                Import valid rows only
              </span>
              <span className="block text-[11px] text-ink-muted">
                Skips {counts.errorRows} invalid row
                {counts.errorRows === 1 ? "" : "s"} and {counts.skippedRows}{" "}
                blank row
                {counts.skippedRows === 1 ? "" : "s"}. The skipped count is kept
                in history.
              </span>
            </span>
          </label>
        ) : null}

        {checking ? (
          <p role="status" className="text-[11px] text-ink-muted">
            Rechecking the file against these settings…
          </p>
        ) : null}

        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <Button type="button" onClick={onBack}>
            Back to matching
          </Button>
          <Button
            type="button"
            variant="primary"
            className="ml-auto"
            disabled={
              busy ||
              checking ||
              importable === 0 ||
              (counts.errorRows > 0 && !options.partial)
            }
            pending={busy}
            pendingLabel="Importing…"
            onClick={onConfirm}
          >
            {counts.errorRows > 0 && !options.partial
              ? `Fix ${counts.errorRows} row${
                  counts.errorRows === 1 ? "" : "s"
                } to continue`
              : counts.errorRows > 0
                ? `Import ${importable} valid, skip ${skipped}`
                : `Import ${importable} product${importable === 1 ? "" : "s"}`}
          </Button>
        </div>
      </div>
    </section>
  );
}

/** The rows behind one creation notice; long lists keep the count visible. */
function formatRows(rows: number[]): string {
  const noun = rows.length === 1 ? "row" : "rows";
  const shown = rows.slice(0, 6).join(", ");
  const hidden = rows.length - 6;
  return hidden > 0
    ? `${noun} ${shown} and ${hidden} more`
    : `${noun} ${shown}`;
}

function Figure({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone?: "success" | "danger";
}) {
  return (
    <div>
      <dt className={labelClass}>{label}</dt>
      <dd
        className={`font-mono text-[15px] ${
          tone === "success"
            ? "text-success"
            : tone === "danger" && value > 0
              ? "text-danger"
              : ""
        }`}
      >
        {value}
      </dd>
    </div>
  );
}
