import { PageHeader } from "@/components/page-header";
import { ButtonLink } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";

/**
 * Shared shell for sections that are not built yet. It states what is coming and
 * when, rather than showing controls that do nothing.
 */
export function SectionPlaceholder({
  title,
  description,
  emptyTitle,
  emptyBody,
  nextHref,
  nextLabel,
}: {
  title: string;
  description: string;
  emptyTitle: string;
  emptyBody: string;
  nextHref?: string;
  nextLabel?: string;
}) {
  return (
    <section className="flex flex-col gap-4">
      <PageHeader title={title} summary={description} />
      <Notice
        title={emptyTitle}
        action={
          nextHref && nextLabel ? (
            <ButtonLink href={nextHref}>{nextLabel}</ButtonLink>
          ) : undefined
        }
      >
        {emptyBody}
      </Notice>
    </section>
  );
}
