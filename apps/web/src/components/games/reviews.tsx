"use client";
import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Star } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { useMe } from "@/lib/hooks";
import { timeAgo } from "@/lib/format";
import type { Paginated } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Alert, Avatar, Textarea } from "@/components/ui/primitives";

interface Review { id: string; rating: number; body: string | null; createdAt: string; user: { username: string; profile: { avatarUrl: string | null; displayName: string } | null } }

function Stars({ value, onChange, size = 16 }: { value: number; onChange?: (v: number) => void; size?: number }) {
  return (
    <div className="flex gap-0.5" role={onChange ? "radiogroup" : undefined} aria-label={onChange ? "Rating" : `${value} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((i) =>
        onChange ? (
          <button key={i} type="button" role="radio" aria-checked={value === i} aria-label={`${i} star${i > 1 ? "s" : ""}`} onClick={() => onChange(i)} className="text-warning">
            <Star size={size} fill={i <= value ? "currentColor" : "none"} />
          </button>
        ) : (
          <Star key={i} size={size} className="text-warning" fill={i <= value ? "currentColor" : "none"} aria-hidden />
        ),
      )}
    </div>
  );
}

const noopSubscribe = () => () => {};

export function Reviews({ slug }: { slug: string }) {
  const { data: me, isLoading: meLoading } = useMe();
  // The page HTML is cached and rendered without a session, so the sign-in dependent form only renders
  // after hydration – otherwise the server (signed out) and client (signed in) markup differ.
  const hydrated = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const { data, isLoading } = useQuery({ queryKey: ["reviews", slug, page], queryFn: () => api<Paginated<Review>>(`/games/${slug}/reviews?page=${page}`) });
  const [rating, setRating] = useState(0);
  const [body, setBody] = useState("");
  const submit = useMutation({
    mutationFn: () => api(`/games/${slug}/review`, { method: "PUT", json: { rating, body: body.trim() || undefined } }),
    onSuccess: () => { setBody(""); void qc.invalidateQueries({ queryKey: ["reviews", slug] }); },
  });

  return (
    <section aria-labelledby="reviews-h">
      <h2 id="reviews-h" className="mb-4 font-display text-xl font-bold">Player reviews</h2>
      {!hydrated || meLoading ? (
        <div className="mb-6 h-12 rounded-xl border border-line bg-card/50" aria-hidden />
      ) : me ? (
        <form className="mb-6 space-y-3 rounded-xl border border-line bg-card p-4" onSubmit={(e) => { e.preventDefault(); if (rating) submit.mutate(); }}>
          <p className="text-sm font-medium">Rate this game</p>
          <Stars value={rating} onChange={setRating} size={22} />
          <Textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={1000} placeholder="What did you think? (optional)" aria-label="Review text" />
          {submit.error && <Alert>{submit.error instanceof ApiError ? submit.error.message : "Couldn't save review"}</Alert>}
          {submit.isSuccess && <Alert tone="success">Thanks! Your review was saved.</Alert>}
          <Button type="submit" size="sm" disabled={!rating} loading={submit.isPending}>Submit review</Button>
        </form>
      ) : (
        <p className="mb-6 text-sm text-muted"><Link href={`/login?next=/games/${slug}`} className="text-violet-soft hover:underline">Log in</Link> to rate and review this game.</p>
      )}
      {isLoading ? (
        <div className="space-y-3">{[0, 1].map((i) => <div key={i} className="skeleton h-20 rounded-xl" />)}</div>
      ) : !data?.items.length ? (
        <p className="rounded-xl border border-dashed border-line px-4 py-6 text-sm text-muted">No reviews yet – be the first to share your thoughts.</p>
      ) : (
        <ul className="space-y-3">
          {data.items.map((r) => (
            <li key={r.id} className="rounded-xl border border-line bg-card p-4">
              <div className="flex items-center gap-3">
                <Avatar src={r.user.profile?.avatarUrl} name={r.user.username} size={32} />
                <div className="min-w-0 flex-1">
                  <Link href={`/u/${r.user.username}`} className="text-sm font-semibold hover:text-violet-soft">{r.user.profile?.displayName ?? r.user.username}</Link>
                  <p className="text-xs text-muted">{timeAgo(r.createdAt)}</p>
                </div>
                <Stars value={r.rating} />
              </div>
              {r.body && <p className="mt-3 whitespace-pre-line text-sm text-fg/90">{r.body}</p>}
            </li>
          ))}
        </ul>
      )}
      {data && data.totalPages > 1 && (
        <div className="mt-4 flex justify-center gap-2">
          <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Button>
          <Button size="sm" variant="secondary" disabled={page >= data.totalPages} onClick={() => setPage((p) => p + 1)}>Next</Button>
        </div>
      )}
    </section>
  );
}
