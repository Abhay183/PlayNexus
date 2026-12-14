import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Keyboard, MousePointerClick, Target, Trophy } from "lucide-react";
import { Fragment } from "react";
import type { GameGuide, GuideControl } from "@/lib/game-guides";
import { cn } from "@/lib/format";
import { Kbd, KeyList } from "@/components/ui/kbd";

/**
 * "How to play" for a game: goal, numbered steps, scoring and a controls table that separates the
 * keyboard from mouse / touch. `full` is the game page; `compact` fits the in-game help and the play sidebar.
 * Games without a structured guide fall back to their plain instructions and controls.
 */

/** Arrow keys as icons: the body font draws ← and → much smaller than ↑ and ↓. */
const ARROW_ICON = { "←": ArrowLeft, "→": ArrowRight, "↑": ArrowUp, "↓": ArrowDown } as const;
const ARROW_NAME = { "←": "Left arrow", "→": "Right arrow", "↑": "Up arrow", "↓": "Down arrow" } as const;
function Cap({ k }: { k: string }) {
  const Icon = ARROW_ICON[k as keyof typeof ARROW_ICON];
  return Icon ? <Kbd><Icon className="h-3 w-3" strokeWidth={2.25} aria-label={ARROW_NAME[k as keyof typeof ARROW_NAME]} /></Kbd> : <Kbd>{k}</Kbd>;
}

/** One key cap per item; "Shift + Space" becomes two caps joined by "+"; longer phrases stay as text. */
function Keys({ keys }: { keys: string[] }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <span aria-hidden className="contents">
      {keys.map((k, i) => (
        <Fragment key={k + i}>
          {i > 0 && <span className="px-0.5 text-[11px] text-subtle" aria-hidden>/</span>}
          {k.split(" + ").map((part, j, all) => (
            <Fragment key={part + j}>
              {/^\S{1,9}$/.test(part) ? <Cap k={part} /> : <span className="text-xs font-medium text-fg/90">{part}</span>}
              {j < all.length - 1 && <span className="text-[11px] text-subtle" aria-hidden>+</span>}
            </Fragment>
          ))}
        </Fragment>
      ))}
      </span>
      <span className="sr-only">{keys.map((k) => ARROW_NAME[k as keyof typeof ARROW_NAME] ?? k).join(", or ")}</span>
    </span>
  );
}

const dash = <span className="text-subtle" aria-label="none">–</span>;

export function ControlsTable({ controls, compact = false }: { controls: GuideControl[]; compact?: boolean }) {
  const hasKeys = controls.some((c) => c.keys?.length);
  const hasPointer = controls.some((c) => c.pointer);
  if (compact) {
    // Stacked: action, then each input method on its own line. Fits a narrow panel.
    return (
      <dl className="divide-y divide-line border-y border-line">
        {controls.map((c) => (
          <div key={c.action} className="py-2.5">
            <dt className="text-sm font-medium">{c.action}</dt>
            <dd className="mt-1.5 space-y-1.5 text-xs text-muted">
              {c.keys?.length ? <span className="flex items-start gap-2"><Keyboard className="mt-1 h-3.5 w-3.5 shrink-0" aria-label="Keyboard" /><Keys keys={c.keys} /></span> : null}
              {c.pointer ? <span className="flex items-start gap-2"><MousePointerClick className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-label="Mouse or touch" /><span className="text-fg/80">{c.pointer}</span></span> : null}
            </dd>
          </div>
        ))}
      </dl>
    );
  }
  return (
    <div className="overflow-hidden rounded-md border border-line">
      <table className="w-full border-collapse text-left text-sm">
        <caption className="sr-only">Controls</caption>
        <thead className="hidden bg-bg-2 text-xs text-muted sm:table-header-group">
          <tr>
            <th scope="col" className="w-[34%] px-4 py-2.5 font-medium">Action</th>
            {hasKeys && <th scope="col" className="px-4 py-2.5 font-medium"><span className="inline-flex items-center gap-1.5"><Keyboard className="h-3.5 w-3.5" aria-hidden /> Keyboard</span></th>}
            {hasPointer && <th scope="col" className="px-4 py-2.5 font-medium"><span className="inline-flex items-center gap-1.5"><MousePointerClick className="h-3.5 w-3.5" aria-hidden /> Mouse and touch</span></th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {controls.map((c) => (
            <tr key={c.action} className="grid grid-cols-1 gap-1.5 px-4 py-3 sm:table-row sm:p-0">
              <th scope="row" className="font-medium sm:px-4 sm:py-3 sm:align-top">{c.action}</th>
              {hasKeys && (
                <td className="flex items-start gap-2 sm:table-cell sm:px-4 sm:py-3 sm:align-top">
                  <Keyboard className="mt-1 h-3.5 w-3.5 shrink-0 text-muted sm:hidden" aria-label="Keyboard" />
                  {c.keys?.length ? <Keys keys={c.keys} /> : <span className="hidden sm:inline">{dash}</span>}
                </td>
              )}
              {hasPointer && (
                <td className={cn("flex items-start gap-2 text-fg/80 sm:table-cell sm:px-4 sm:py-3 sm:align-top", !c.pointer && "max-sm:hidden")}>
                  <MousePointerClick className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted sm:hidden" aria-label="Mouse or touch" />
                  {c.pointer ?? dash}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Full guide for the game page. */
export function GameGuideFull({ guide }: { guide: GameGuide }) {
  return (
    <div className="space-y-10">
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div>
          <p className="flex items-start gap-3 rounded-md border border-line border-l-[3px] border-l-accent bg-bg-2 px-4 py-3">
            <Target className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden />
            <span><span className="font-semibold">Goal:</span> {guide.goal}</span>
          </p>
          <ol className="mt-5 space-y-4">
            {guide.steps.map((s, i) => (
              <li key={i} className="grid grid-cols-[2rem_minmax(0,1fr)] gap-3">
                <span className="grid h-8 w-8 place-items-center rounded border border-line-strong font-display text-base font-semibold tabular-nums" aria-hidden>{i + 1}</span>
                <span className="pt-1 leading-relaxed text-fg/90">{s}</span>
              </li>
            ))}
          </ol>
          {guide.notes && guide.notes.length > 0 && (
            <div className="mt-7">
              <h3 className="font-display text-xl font-semibold">Good to know</h3>
              <ul className="mt-2 space-y-2 text-sm leading-relaxed text-muted [&>li]:relative [&>li]:pl-4 [&>li]:before:absolute [&>li]:before:left-0 [&>li]:before:top-[0.6em] [&>li]:before:h-1 [&>li]:before:w-1 [&>li]:before:rounded-full [&>li]:before:bg-line-strong">
                {guide.notes.map((n, i) => <li key={i}>{n}</li>)}
              </ul>
            </div>
          )}
        </div>
        <aside aria-labelledby="scoring-h" className="h-fit rounded-md border border-line bg-card p-5">
          <h3 id="scoring-h" className="flex items-center gap-2 font-display text-xl font-semibold"><Trophy className="h-4 w-4 text-accent" aria-hidden /> Scoring</h3>
          <ul className="mt-3 divide-y divide-line text-sm leading-relaxed">
            {guide.scoring.map((s, i) => <li key={i} className="py-2.5 first:pt-0 last:pb-0">{s}</li>)}
          </ul>
        </aside>
      </div>
    </div>
  );
}

/** Compact guide for the in-game "How to play" panel. */
export function GameGuideCompact({ guide }: { guide: GameGuide }) {
  return (
    <div className="space-y-4 text-left">
      <p className="text-sm"><span className="font-semibold text-accent">Goal:</span> {guide.goal}</p>
      <ol className="list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-fg/85 marker:text-subtle">
        {guide.steps.map((s, i) => <li key={i}>{s}</li>)}
      </ol>
      <div>
        <p className="text-xs font-semibold text-muted">Scoring</p>
        <ul className="mt-1 space-y-1 text-sm leading-relaxed text-fg/85">{guide.scoring.map((s, i) => <li key={i}>{s}</li>)}</ul>
      </div>
      <div>
        <p className="mb-1 text-xs font-semibold text-muted">Controls</p>
        <ControlsTable controls={guide.controls} compact />
      </div>
    </div>
  );
}

/** Fallback for a game without a structured guide: its plain controls list. */
export function PlainControls({ controls }: { controls: { action: string; keys: string }[] }) {
  return (
    <dl className="border-t border-line">
      {controls.map((c) => (
        <div key={c.action} className="flex items-center justify-between gap-4 border-b border-line py-2.5 text-sm">
          <dt className="text-muted">{c.action}</dt>
          <dd className="text-right"><KeyList keys={c.keys} /></dd>
        </div>
      ))}
    </dl>
  );
}
