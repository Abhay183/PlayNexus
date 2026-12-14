import { STATUS_LABEL, type TournamentStatus } from "@/lib/tournaments";
import { Badge, type BadgeTone } from "@/components/ui/primitives";

const TONE: Record<TournamentStatus, BadgeTone> = { DRAFT: "neutral", REGISTRATION: "accent", IN_PROGRESS: "success", COMPLETED: "neutral", CANCELLED: "danger" };
const LABEL: Partial<Record<TournamentStatus, string>> = { REGISTRATION: "Sign-up open", COMPLETED: "Finished" };

export function StatusBadge({ status, registrationOpen, full }: { status: TournamentStatus; registrationOpen?: boolean; full?: boolean }) {
  if (status === "REGISTRATION" && !registrationOpen) return <Badge tone="neutral">{full ? "Full" : "Sign-up closed"}</Badge>;
  return <Badge tone={TONE[status]}>{LABEL[status] ?? STATUS_LABEL[status]}</Badge>;
}
