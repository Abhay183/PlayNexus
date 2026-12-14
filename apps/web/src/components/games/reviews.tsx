"use client";
import Link from "next/link";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Star } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import type { Paginated } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Alert, Avatar, Textarea } from "@/components/ui/primitives";
import { useViewer } from "./use-viewer";

interface Review { id: string; rating: number; body: string | null; createdAt: string; user: { username: string; profile: { avatarUrl: string | null; displayName: string } | null } }

function Stars({ value, onChange, size = 16 }: { value: number; onChange?: (v: number) => void; size?: number }) {
  return (
    <div className="flex gap-0.5" role={onChange ? "radiogroup" : undefined} aria-label={onChange ? "Rating" : `${value} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((i) =>
        onChange ? (
          <button key={i} type="button" role="radio" aria-checked={value === i} aria-label={`${i} star${i > 1 ? "s" : ""}`} onClick={() => onChange(i)} className="grid h-10 w-10 place-items-center rounded text-accent transition-colors hover:bg-white/[0.06] pointer-coarse:h-11 pointer-coarse:w-11">
            <Star size={size} fill={i <= value ? "currentColor" : "none"} />
          </button>
        ) : (
          <Star key={i} size={size} className="text-accent" fill={i <= value ? "currentColor" : "none"} aria-hidden />
        ),
      )}
    </div>
  );
}

export function Reviews({ slug }: { slug: string }) {
  // The page HTML is cached and rendered without a session, so the sign-in dependent form only renders
  // after hydration – otherwise the server (signed out) and client (signed in) markup differ.
  const { me, loading: meLoading } = useViewer();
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
      <h2 id="reviews-h" className="mb-4 flex items-baseline gap-2.5 font-display text-[1.75rem] font-semibold leading-none">Reviews{data && data.total > 0 && <span className="font-sans text-sm font-medium tabular-nums text-subtle">{data.total}</span>}</h2>
      {meLoading ? (
        <div className="mb-6 h-12 rounded-md border border-line bg-bg-2" aria-hidden />
      ) : me ? (
        <form className="mb-6 space-y-3 rounded-md border border-line bg-bg-2 p-4" onSubmit={(e) => { e.preventDefault(); if (rating) submit.mutate(); }}>
          <p className="text-sm font-medium">Your rating <span className="font-normal text-muted">(you can rate a game once you&apos;ve played it)</span></p>
          <Stars value={rating} onChange={setRating} size={22} />
          <Textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={1000} placeholder="What did you think? Optional." aria-label="Review text" />
          {submit.error && <Alert>{submit.error instanceof ApiError ? submit.error.message : "Couldn't save your review. Try again."}</Alert>}
          {submit.isSuccess && <Alert tone="success">Saved. Thanks for rating it.</Alert>}
          <Button type="submit" size="sm" disabled={!rating} loading={submit.isPending}>Post review</Button>
        </form>
      ) : (
        <p className="mb-6 text-sm text-muted"><Link href={`/login?next=/games/${slug}`} className="font-medium text-fg underline underline-offset-4 hover:text-accent">Log in</Link> to rate this game.</p>
      )}
      {isLoading ? (
        <div className="space-y-3">{[0, 1].map((i) => <div key={i} className="skeleton h-20 rounded-md" />)}</div>
      ) : !data?.items.length ? (
        <p className="border-t border-line py-5 text-sm text-muted">No reviews yet.</p>
      ) : (
        <ul className="border-t border-line">
          {data.items.map((r) => (
            <li key={r.id} className="border-b border-line py-4">
              <div className="flex items-center gap-3">
                <Avatar src={r.user.profile?.avatarUrl} name={r.user.username} size={32} />
                <div className="min-w-0 flex-1">
                  <Link href={`/u/${r.user.username}`} className="text-sm font-semibold hover:text-accent">{r.user.profile?.displayName ?? r.user.username}</Link>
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
