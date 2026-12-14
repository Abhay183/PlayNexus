"use client";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import { errorText, useAdminMe } from "@/lib/admin";
import { Alert, Badge, Field, Input, SectionHeader, Skeleton, Textarea } from "@/components/ui/primitives";
import { useConfirm } from "@/components/social/confirm";
import { Button } from "@/components/ui/button";
import { AdminHeading } from "@/components/admin/admin-shell";

interface Announcement { id: string; title: string; body: string; active: boolean; createdAt: string }
interface Category { slug: string; name: string; description: string; icon: string; gameCount: number }

export default function AdminContentPage() {
  const { data: staff } = useAdminMe();
  return (
    <div className="space-y-10">
      <AdminHeading title="Content" subtitle="Announcements and category text. The home page is cached, so changes can take a minute or two to show up." />
      <Announcements />
      {staff?.permissions.includes("games.manage") && <Categories />}
    </div>
  );
}

function Announcements() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["admin", "announcements"], queryFn: () => api<Announcement[]>("/admin/announcements") });
  const [title, setTitle] = useState(""), [body, setBody] = useState("");
  const refresh = () => qc.invalidateQueries({ queryKey: ["admin", "announcements"] });
  const create = useMutation({
    mutationFn: () => api("/admin/announcements", { json: { title, body, active: true } }),
    onSuccess: () => { setTitle(""); setBody(""); refresh(); },
  });
  const patch = useMutation({ mutationFn: ({ id, active }: { id: string; active: boolean }) => api(`/admin/announcements/${id}`, { method: "PATCH", json: { active } }), onSuccess: refresh });
  const remove = useMutation({ mutationFn: (id: string) => api(`/admin/announcements/${id}`, { method: "DELETE" }), onSuccess: refresh });
  const [confirmUi, confirm] = useConfirm();

  return (
    <section aria-labelledby="h-ann">
      {confirmUi}
      <SectionHeader id="h-ann" title="Announcements" subtitle="Live ones show at the top of the home page: up to 3, newest first." />
      <div className="mb-6 max-w-2xl rounded-md border border-line bg-bg-2 p-4 sm:p-5">
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
          <Field label="Title" htmlFor="ann-title"><Input id="ann-title" required minLength={3} maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
          <Field label="Message" htmlFor="ann-body" hint={`Plain text. ${body.length} of 2,000 characters.`}><Textarea id="ann-body" required minLength={3} maxLength={2000} rows={3} value={body} onChange={(e) => setBody(e.target.value)} /></Field>
          {create.error && <Alert>{errorText(create.error)}</Alert>}
          <div className="flex justify-end"><Button type="submit" loading={create.isPending}>{create.isPending ? "Publishing…" : "Publish"}</Button></div>
        </form>
      </div>
      {list.isLoading ? <Skeleton className="h-24" /> : (
        <div>
          {(patch.error || remove.error) && <Alert>{errorText(patch.error ?? remove.error)}</Alert>}
          <ul className="divide-y divide-line border-y border-line">
          {(list.data ?? []).map((a) => (
            <li key={a.id} className="flex flex-wrap items-start gap-3 py-4">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{a.title} <Badge tone={a.active ? "success" : "neutral"} className="ml-1">{a.active ? "live" : "hidden"}</Badge></p>
                <p className="mt-1 whitespace-pre-wrap break-words text-sm text-muted">{a.body}</p>
                <p className="mt-1 text-xs text-subtle">Created {timeAgo(a.createdAt)}</p>
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" disabled={patch.isPending} onClick={() => patch.mutate({ id: a.id, active: !a.active })}>{a.active ? "Hide" : "Show"}</Button>
                <Button size="sm" variant="danger" disabled={remove.isPending} onClick={async () => { if (await confirm({ title: `Delete “${a.title}”?`, body: "It's removed for good. Hide it instead if you might want it back.", confirmLabel: "Delete", danger: true })) remove.mutate(a.id); }}>Delete</Button>
              </div>
            </li>
          ))}
          {list.data?.length === 0 && <li className="py-5 text-sm text-muted">No announcements yet.</li>}
          </ul>
        </div>
      )}
    </section>
  );
}

function Categories() {
  const cats = useQuery({ queryKey: ["categories"], queryFn: () => api<Category[]>("/categories") });
  const [edit, setEdit] = useState<string | null>(null);
  return (
    <section aria-labelledby="h-cat">
      <SectionHeader id="h-cat" title="Categories" subtitle="Names and descriptions on the category pages. Slugs stay fixed so links keep working." />
      {cats.isLoading ? <Skeleton className="h-40" /> : (
        <div className="divide-y divide-line border-y border-line">
          {(cats.data ?? []).map((c) => edit === c.slug
            ? <CategoryForm key={c.slug} cat={c} onDone={() => setEdit(null)} />
            : (
              <div key={c.slug} className="flex items-center gap-3 py-3 text-sm">
                <div className="min-w-0 flex-1"><p className="font-medium">{c.name} <span className="text-xs text-muted">/{c.slug} · {c.gameCount} games</span></p><p className="truncate text-xs text-muted">{c.description}</p></div>
                <Button size="sm" variant="secondary" aria-label={`Edit ${c.name}`} onClick={() => setEdit(c.slug)}>Edit</Button>
              </div>
            ))}
        </div>
      )}
    </section>
  );
}

function CategoryForm({ cat, onDone }: { cat: Category; onDone: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState(cat.name), [description, setDescription] = useState(cat.description);
  const save = useMutation({
    mutationFn: () => api(`/admin/categories/${cat.slug}`, { method: "PATCH", json: { name, description } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["categories"] }); onDone(); },
  });
  return (
    <form className="space-y-3 py-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <div className="grid gap-3 sm:grid-cols-[1fr_2fr]">
        <Field label="Name" htmlFor={`cat-${cat.slug}-name`}><Input id={`cat-${cat.slug}-name`} required minLength={2} maxLength={40} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Description" htmlFor={`cat-${cat.slug}-desc`}><Input id={`cat-${cat.slug}-desc`} required minLength={5} maxLength={300} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
      </div>
      {save.error && <Alert>{errorText(save.error)}</Alert>}
      <div className="flex justify-end gap-2"><Button type="button" variant="ghost" size="sm" onClick={onDone}>Cancel</Button><Button type="submit" size="sm" loading={save.isPending}>Save</Button></div>
    </form>
  );
}
