import type { RegistrationStatus } from "@/lib/admin";
import { Badge, type BadgeTone } from "@/components/ui/badge";

/**
 * The one place a registration's state gets a colour, so the queue, the detail panel
 * and the overview cannot disagree about what "pending" looks like.
 */
const TONE: Record<RegistrationStatus, { label: string; tone: BadgeTone }> = {
  pending: { label: "Waiting", tone: "warning" },
  approved: { label: "Approved", tone: "success" },
  rejected: { label: "Rejected", tone: "danger" },
};

export function StatusChip({ status }: { status: RegistrationStatus }) {
  const { label, tone } = TONE[status];
  return (
    <Badge tone={tone} variant="decision">
      {label}
    </Badge>
  );
}
