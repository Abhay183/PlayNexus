import { Radio } from "lucide-react";
import { STATUS_LABEL, STATUS_TONE, type TournamentStatus } from "@/lib/tournaments";
import { Badge } from "@/components/ui/primitives";

export function StatusBadge({ status, registrationOpen, full }: { status: TournamentStatus; registrationOpen?: boolean; full?: boolean }) {
  if (status === "REGISTRATION" && !registrationOpen) return <Badge tone="warning">{full ? "Full" : "Registration closed"}</Badge>;
  return (
    <Badge tone={STATUS_TONE[status]} className="backdrop-blur">
      {status === "IN_PROGRESS" && <Radio size={12} className="animate-pulse motion-reduce:animate-none" />}
      {STATUS_LABEL[status]}
    </Badge>
  );
}
