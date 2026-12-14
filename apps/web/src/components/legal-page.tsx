import type { ReactNode } from "react";

export interface LegalSection { id: string; title: string; body: ReactNode }

/** Shared layout for /privacy and /terms: numbered sections, an "On this page" list beside them on wide screens. */
export function LegalPage({ title, intro, sections, note }: { title: string; intro: ReactNode; sections: LegalSection[]; note?: ReactNode }) {
  return (
    <div className="mx-auto max-w-5xl px-4 pb-12 pt-8 sm:px-6 lg:pt-12">
      <header className="max-w-2xl border-b border-line pb-8">
        <h1 className="font-display text-[2.25rem] font-semibold leading-none sm:text-[3rem]">{title}</h1>
        <div className="mt-3 text-muted">{intro}</div>
        {note && <p className="mt-5 rounded border border-line border-l-[3px] border-l-warning bg-bg-2 px-3 py-2.5 text-sm">{note}</p>}
      </header>
      <div className="grid gap-10 pt-8 lg:grid-cols-[minmax(0,1fr)_220px]">
        <ol className="max-w-2xl space-y-8">
          {sections.map((s, i) => (
            <li key={s.id} id={s.id} className="scroll-mt-24">
              <h2 className="flex gap-3 font-display text-[1.375rem] font-semibold leading-tight">
                <span className="w-6 shrink-0 tabular-nums text-subtle">{i + 1}</span>{s.title}
              </h2>
              <div className="mt-2 space-y-3 pl-9 leading-relaxed text-fg/85 [&_ul]:list-disc [&_ul]:space-y-1.5 [&_ul]:pl-5 [&_li]:marker:text-subtle">{s.body}</div>
            </li>
          ))}
        </ol>
        <nav aria-label="On this page" className="hidden lg:block">
          <div className="sticky top-24">
            <p className="mb-3 text-sm font-semibold">On this page</p>
            <ol className="space-y-2 border-l border-line text-sm">
              {sections.map((s) => (
                <li key={s.id}><a href={`#${s.id}`} className="-ml-px block border-l border-transparent pl-3 text-muted transition-colors hover:border-accent hover:text-fg">{s.title}</a></li>
              ))}
            </ol>
          </div>
        </nav>
      </div>
    </div>
  );
}
