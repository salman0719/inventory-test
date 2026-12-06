"use client";

import { useActionState, useRef, useState, type ReactNode } from "react";
import {
  removeBusinessLogo,
  saveDocumentBrandingAction,
  saveReceiptOptionsAction,
  type DocumentSettingsState,
} from "@/app/(app)/settings/actions";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea, labelClass } from "@/components/ui/field";
import type { DocumentSettings as Settings } from "@/lib/document-settings";
import { uploadBusinessLogo } from "./upload-business-logo";

/**
 * Branding and receipt settings (slice S6, R6).
 *
 * Two cards, because the logo is the business mark and does not belong inside a
 * receipt-only card: Branding writes the mark and the letterhead, Receipts writes the
 * footer and the three print options. The preview beside them is the live letterhead:
 * it is the same markup the sheet uses, so a saved field is what the paper shows, and
 * a toggle is visible before it is saved.
 *
 * Only an owner gets controls. A staff member or viewer reads the same values and the
 * same preview, with a sentence instead of a form — a field they cannot save would be
 * a dead control, and the database refuses the write either way.
 *
 * The logo upload is separate from the Save buttons: it writes the path as soon as the
 * object is confirmed, so Replace/Remove act at once while the text fields wait for
 * their own submit.
 */

type Props = {
  businessName: string;
  settings: Settings;
  /** A signed URL for the stored logo, or null when there is none to show. */
  logoUrl: string | null;
  canEdit: boolean;
};

/** "51824753556" as it is printed, for the field's starting value. */
function groupAbn(value: string): string {
  const digits = value.replace(/\D/g, "").slice(0, 11);
  return [
    digits.slice(0, 2),
    digits.slice(2, 5),
    digits.slice(5, 8),
    digits.slice(8, 11),
  ]
    .filter(Boolean)
    .join(" ");
}

function Card({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className="rounded border border-line bg-panel"
    >
      <header className="border-b border-line px-3 py-2">
        <h2 id={`${id}-heading`} className="text-[13px] font-semibold">
          {title}
        </h2>
        <p className="text-[11px] text-ink-muted">{description}</p>
      </header>
      <div className="flex flex-col gap-3 px-3 py-3">{children}</div>
    </section>
  );
}

function Toggle({
  name,
  label,
  hint,
  checked,
  onChange,
}: {
  name: string;
  label: string;
  hint: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex items-start gap-2">
      <input
        type="checkbox"
        name={name}
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-0.5 size-4 accent-accent"
      />
      <span className="text-[12px] leading-snug">
        {label}
        <span className="block text-[11px] text-ink-faint">{hint}</span>
      </span>
    </label>
  );
}

/**
 * The letterhead as the sheet prints it. Reusing the receipt's own classes is the
 * point: a preview drawn with different styles could agree with the settings and
 * still disagree with the paper.
 */
function LetterheadPreview({
  businessName,
  logoUrl,
  address,
  abn,
  email,
  footer,
  showAmounts,
  showEvidence,
  showSignatures,
}: {
  businessName: string;
  logoUrl: string | null;
  address: string;
  abn: string;
  email: string;
  footer: string;
  showAmounts: boolean;
  showEvidence: boolean;
  showSignatures: boolean;
}) {
  return (
    <div className="receipt-letterhead-preview">
      <div className="receipt-head">
        <div>
          <div className="receipt-brand-block">
            {logoUrl ? (
              <>
                {/* The private bucket's signed URL, printed as itself: no optimiser
                    sits between storage and the paper (R4). */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  className="receipt-logo"
                  src={logoUrl}
                  alt={businessName}
                />
              </>
            ) : (
              <div className="receipt-wordmark">{businessName}</div>
            )}
          </div>
          <address className="receipt-brand">
            {address ? (
              <span className="whitespace-pre-line">{address}</span>
            ) : null}
            {abn ? <div>ABN {abn}</div> : null}
            {email ? <div>{email}</div> : null}
          </address>
        </div>
        <div className="receipt-meta">
          <div className="receipt-kicker">Goods received receipt</div>
          <div className="receipt-number">RCPT-0007</div>
          <div className="receipt-meta-line">Sample document</div>
        </div>
      </div>

      <div className="receipt-preview-body">
        <div className="receipt-label">Supplier</div>
        <strong>Sample supplier</strong>
        <p className="receipt-preview-note">
          {showAmounts
            ? "Unit cost and value print on the owner's copy."
            : "Unit cost and value are hidden on the printed copy."}{" "}
          {showEvidence
            ? "A photo appendix starts on its own page."
            : "The photo appendix is not printed."}
        </p>
      </div>

      {showSignatures ? (
        <div className="receipt-sig">
          <div>Received by (signature)</div>
          <div>Supplier representative</div>
        </div>
      ) : null}

      {footer ? <footer className="receipt-foot">{footer}</footer> : null}
    </div>
  );
}

export function DocumentSettings({
  businessName,
  settings,
  logoUrl: initialLogoUrl,
  canEdit,
}: Props) {
  const [brandingState, brandingAction, brandingPending] = useActionState<
    DocumentSettingsState,
    FormData
  >(saveDocumentBrandingAction, {});
  const [optionsState, optionsAction, optionsPending] = useActionState<
    DocumentSettingsState,
    FormData
  >(saveReceiptOptionsAction, {});

  const [logoPath, setLogoPath] = useState(settings.logoPath);
  const [logoUrl, setLogoUrl] = useState(initialLogoUrl);
  const [logoBusy, setLogoBusy] = useState(false);
  const [logoError, setLogoError] = useState("");
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const [address, setAddress] = useState(settings.address ?? "");
  const [abn, setAbn] = useState(settings.abn ? groupAbn(settings.abn) : "");
  const [email, setEmail] = useState(settings.email ?? "");
  const [footer, setFooter] = useState(settings.footer ?? "");
  const [showAmounts, setShowAmounts] = useState(settings.showAmounts);
  const [showEvidence, setShowEvidence] = useState(settings.showEvidence);
  const [showSignatures, setShowSignatures] = useState(settings.showSignatures);

  const hasLogo = logoPath !== null;

  async function handleLogo(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;

    setLogoBusy(true);
    setLogoError("");

    const saved = await uploadBusinessLogo(file);

    setLogoBusy(false);
    setConfirmingRemove(false);
    if (inputRef.current) inputRef.current.value = "";

    if (!saved.ok) {
      setLogoError(saved.error);
      return;
    }

    setLogoPath(saved.logoPath);
    setLogoUrl(saved.url);
  }

  async function handleRemove() {
    if (!confirmingRemove) {
      setConfirmingRemove(true);
      return;
    }

    setLogoBusy(true);
    setLogoError("");

    const removed = await removeBusinessLogo();

    setLogoBusy(false);
    setConfirmingRemove(false);

    if (!removed.ok) {
      setLogoError(removed.error);
      return;
    }

    setLogoPath(null);
    setLogoUrl(null);
  }

  const preview = (
    <LetterheadPreview
      businessName={businessName}
      logoUrl={logoUrl}
      address={address}
      abn={abn}
      email={email}
      footer={footer}
      showAmounts={showAmounts}
      showEvidence={showEvidence}
      showSignatures={showSignatures}
    />
  );

  const logoBlock = (
    <div className="flex flex-wrap items-center gap-3">
      <div className="flex h-16 w-28 items-center justify-center rounded border border-line bg-surface px-2">
        {logoUrl ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={logoUrl}
              alt={businessName}
              className="max-h-12 max-w-full object-contain"
            />
          </>
        ) : (
          <span className="text-center text-[10.5px] text-ink-faint">
            {hasLogo ? "Logo set" : "Wordmark only"}
          </span>
        )}
      </div>

      {canEdit ? (
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <label
              className={`inline-flex cursor-pointer items-center rounded border border-line px-2 py-1 text-[11.5px] hover:border-accent hover:text-accent ${
                logoBusy ? "pointer-events-none opacity-50" : ""
              }`}
            >
              {logoBusy
                ? "Uploading…"
                : hasLogo
                  ? "Replace logo"
                  : "Upload logo"}
              <input
                ref={inputRef}
                type="file"
                accept="image/png,image/webp"
                disabled={logoBusy}
                className="sr-only"
                onChange={(event) => void handleLogo(event.target.files)}
              />
            </label>
            {hasLogo ? (
              <button
                type="button"
                onClick={() => void handleRemove()}
                disabled={logoBusy}
                className="text-[11.5px] text-ink-muted underline-offset-2 hover:text-danger hover:underline disabled:opacity-50"
              >
                {confirmingRemove ? "Remove logo?" : "Remove"}
              </button>
            ) : null}
          </div>
          <span className="text-[10.5px] text-ink-faint">
            PNG or WebP, at most 300 KB. Reduced to a 640 px edge before upload.
          </span>
        </div>
      ) : null}
    </div>
  );

  return (
    <div className="grid items-start gap-4 min-[900px]:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col gap-4">
        <Card
          id="branding"
          title="Branding"
          description="The business mark and the letterhead every document prints."
        >
          {logoBlock}

          {canEdit ? (
            <form action={brandingAction} className="flex flex-col gap-3">
              <Field
                label="Address"
                hint="Printed under the business mark, one or two lines."
              >
                <Textarea
                  name="address"
                  rows={3}
                  maxLength={500}
                  value={address}
                  onChange={(event) => setAddress(event.target.value)}
                />
              </Field>

              <div className="grid gap-3 min-[600px]:grid-cols-2">
                <Field label="ABN" hint="Eleven digits; spaces are fine.">
                  <Input
                    name="abn"
                    inputMode="numeric"
                    maxLength={14}
                    value={abn}
                    onChange={(event) => setAbn(event.target.value)}
                  />
                </Field>
                <Field
                  label="Contact email"
                  hint="Printed in the letterhead; the future reply-to."
                >
                  <Input
                    name="email"
                    type="email"
                    maxLength={160}
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                  />
                </Field>
              </div>

              {brandingState.error ? (
                <p
                  role="alert"
                  className="rounded border border-line bg-danger-soft px-2.5 py-2 text-[12px] text-danger"
                >
                  {brandingState.error}
                </p>
              ) : null}
              {brandingState.ok ? (
                <p role="status" className="text-[12px] text-success">
                  Branding saved.
                </p>
              ) : null}

              <div>
                <Button
                  type="submit"
                  variant="primary"
                  pending={brandingPending}
                  pendingLabel="Saving…"
                >
                  Save branding
                </Button>
              </div>
            </form>
          ) : (
            <dl className="flex flex-col gap-2 text-[12px]">
              <div>
                <dt className={labelClass}>Address</dt>
                <dd className="whitespace-pre-line">{address || "Not set"}</dd>
              </div>
              <div>
                <dt className={labelClass}>ABN</dt>
                <dd>{abn || "Not set"}</dd>
              </div>
              <div>
                <dt className={labelClass}>Contact email</dt>
                <dd>{email || "Not set"}</dd>
              </div>
            </dl>
          )}
        </Card>

        <Card
          id="receipts"
          title="Receipts"
          description="What the printed document carries, beyond the delivery itself."
        >
          {canEdit ? (
            <form action={optionsAction} className="flex flex-col gap-3">
              <Field
                label="Footer note"
                hint="A returns address, a thank-you, a note about claims — at most 400 characters."
              >
                <Textarea
                  name="footer"
                  rows={2}
                  maxLength={400}
                  value={footer}
                  onChange={(event) => setFooter(event.target.value)}
                />
              </Field>

              <fieldset className="flex flex-col gap-2">
                <legend className={labelClass}>Printed on receipts</legend>
                <Toggle
                  name="showAmounts"
                  label="Show amounts"
                  hint="Unit cost and value on the owner's copy. Staff and viewers never see money."
                  checked={showAmounts}
                  onChange={setShowAmounts}
                />
                <Toggle
                  name="showEvidence"
                  label="Include photo evidence"
                  hint="The appendix of the photos the lines cite, starting on its own page."
                  checked={showEvidence}
                  onChange={setShowEvidence}
                />
                <Toggle
                  name="showSignatures"
                  label="Signature lines"
                  hint="A line for the receiver and one for the supplier's representative."
                  checked={showSignatures}
                  onChange={setShowSignatures}
                />
              </fieldset>

              {optionsState.error ? (
                <p
                  role="alert"
                  className="rounded border border-line bg-danger-soft px-2.5 py-2 text-[12px] text-danger"
                >
                  {optionsState.error}
                </p>
              ) : null}
              {optionsState.ok ? (
                <p role="status" className="text-[12px] text-success">
                  Receipt options saved.
                </p>
              ) : null}

              <div>
                <Button
                  type="submit"
                  variant="primary"
                  pending={optionsPending}
                  pendingLabel="Saving…"
                >
                  Save receipt options
                </Button>
              </div>
            </form>
          ) : (
            <div className="flex flex-col gap-2 text-[12px]">
              <div>
                <div className={labelClass}>Footer note</div>
                <p className="whitespace-pre-line">
                  {footer || "No footer note."}
                </p>
              </div>
              <ul className="flex flex-col gap-1">
                <li>
                  Amounts:{" "}
                  {showAmounts ? "shown on the owner's copy" : "hidden"}
                </li>
                <li>
                  Photo appendix:{" "}
                  {showEvidence ? "printed on its own page" : "not printed"}
                </li>
                <li>
                  Signature lines: {showSignatures ? "printed" : "not printed"}
                </li>
              </ul>
            </div>
          )}
        </Card>

        {!canEdit ? (
          <p className="text-[12px] text-ink-muted">
            Only the owner can change branding or receipt settings. You can read
            them here, and every receipt prints them.
          </p>
        ) : null}
      </div>

      <section
        aria-labelledby="letterhead-heading"
        className="rounded border border-line bg-panel"
      >
        <header className="border-b border-line px-3 py-2">
          <h2 id="letterhead-heading" className="text-[13px] font-semibold">
            Letterhead preview
          </h2>
          <p className="text-[11px] text-ink-muted">
            The same markup the receipt sheet prints, filled as you type.
          </p>
        </header>
        <div className="px-3 py-3">
          {preview}
          <p className="mt-2 text-[11px] text-ink-faint">
            Blank fields are left off the paper rather than printed as a label
            with nothing after it.
          </p>
        </div>
      </section>

      {logoError ? (
        <p
          role="alert"
          className="rounded border border-line bg-danger-soft px-2.5 py-2 text-[12px] text-danger min-[900px]:col-span-2"
        >
          {logoError}
        </p>
      ) : null}
    </div>
  );
}
