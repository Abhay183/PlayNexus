"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { useMe } from "@/lib/hooks";
import { EmptyState } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";

/** Opens (or reuses) the private room for a tournament match, then sends the player into it. */
export function PlayRedirect({ slug, matchId }: { slug: string; matchId: string }) {
  const router = useRouter();
  const { data: me, isLoading } = useMe();
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (isLoading || started.current) return;
    started.current = true;
    if (!me) {
      router.replace(`/login?next=${encodeURIComponent(`/tournaments/${slug}/play/${matchId}`)}`);
      return;
    }
    api<{ code: string }>(`/tournaments/${slug}/matches/${matchId}/play`, { method: "POST" })
      .then(({ code }) => router.replace(`/multiplayer/room/${code}`))
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "Couldn't open the match room"));
  }, [isLoading, me, router, slug, matchId]);

  if (error) {
    return <EmptyState mascot="oops" title={error} description="Check the tournament page for your current match." action={<LinkButton href={`/tournaments/${slug}`}>Back to tournament</LinkButton>} />;
  }
  return (
    <div role="status" aria-live="polite" className="flex flex-col items-center gap-3 rounded-md border border-line bg-bg-2 p-10 text-center">
      <span className="h-8 w-8 animate-spin rounded-full border-2 border-accent border-t-transparent motion-reduce:animate-none" aria-hidden />
      <p className="font-display text-xl font-semibold">Opening your match room…</p>
      <p className="text-sm text-muted">Only you and your opponent can join it.</p>
    </div>
  );
}
