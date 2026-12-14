# PlayNexus UI kit

"Arcade editorial": dark, warm, flat. Amber (`accent`) is the one brand colour. Spec: the redesign brief.
Import from `@/components/ui/<file>`. Every component is server-safe unless marked *(client)*.

## Tokens (app/globals.css)

| Use | Class |
| --- | --- |
| Page / raised / card / hover | `bg-bg`, `bg-bg-2`, `bg-card`, `bg-card-hover` |
| Borders | `border-line` (default), `border-line-strong` (hover, inputs) |
| Text | `text-fg`, `text-muted` (secondary), `text-subtle` (tertiary, labels) |
| Brand | `bg-accent text-accent-ink` (primary action), `text-accent` (active, key number), `bg-accent-soft` (selected) |
| Meaning only | `success`, `danger`, `warning`, `info` |
| Fonts | `font-display` (Barlow Condensed 600/700, titles + big numbers), default body is Archivo. Numbers: `tabular-nums` |
| Floating layers only | `shadow-[var(--shadow-float)]` |
| Phone tab bar height | `var(--mobile-nav-h)` (0 on desktop). Fixed bottom UI must sit above it |

Legacy aliases still exist so un-migrated pages render: `violet`/`violet-soft` -> amber, `cyan` -> info,
`font-gaming` -> display, `.glass` (flat card), `.text-gradient` (amber text), `--shadow-glow` (1px ring),
`animate-float`/`animate-glow` (no-ops). **Don't use them in new code**; replace them in files you own.

## Components

| Component | File | API |
| --- | --- | --- |
| `Button`, `LinkButton`, `IconButton`, `buttonClass()` | button.tsx | `variant`: `primary` (amber, one per view) / `secondary` (outline) / `ghost` / `danger` (`outline` = legacy secondary). `size`: `sm` / `md` / `lg` / `icon`. `loading`. `IconButton` requires `aria-label`. Touch screens get 40–44px height automatically |
| `Badge` | primitives.tsx | `tone`: `neutral` / `accent` (solid amber) / `success` / `danger` / `info` / `warning`. Legacy `default`/`violet`/`cyan` |
| `Card` | primitives.tsx | `interactive` adds the standard hover (border + fill, no lift) |
| `SectionHeader` | primitives.tsx | `title`, `subtitle?`, `count?`, `href?` + `linkLabel?` ("See all"), `action?`, `as` (`h2`/`h3`), `id` (use for `aria-labelledby`). `icon` is legacy: leave it out |
| `EmptyState` | primitives.tsx | `title`, `description?`, `action?`, `mascot?` (Nexo pose), `tone?`, `compact?` |
| `Input`, `Textarea`, `Select`, `Field` | primitives.tsx | Plain elements, styled. `Field` = label + hint/error. Set `aria-invalid` for the red border |
| `Checkbox` | primitives.tsx | Input props + `label`, `description?` |
| `Switch` *(client usage)* | primitives.tsx | `checked`, `onChange(next)`, `label`, `description?`, `id?` |
| `Alert` | primitives.tsx | `tone`: `danger` / `success` / `info` (left rule, flat) |
| `Avatar` | primitives.tsx | `src?`, `name`, `size`. Initials fallback on a flat colour |
| `ProgressBar` | primitives.tsx | `value` 0–1, `label?` |
| `StatBlock`, `StatGroup` | primitives.tsx | `label`, `value`, `hint?`, `accent?` (amber value; one per group). Wrap in `StatGroup` (`<dl>`) |
| `Skeleton` + page skeletons | primitives.tsx, skeletons.tsx | `PageShell`, `TitleSkeleton`, `GridSkeleton`, `RailSkeleton`, `HeroSkeleton`, `TableSkeleton`, `PanelsSkeleton` |
| `GameCard`, `GameCardSkeleton` | game-card.tsx | `game`, `meta?` (ONE line; defaults to category), `aspect` `16/10` / `4/3`, `size`, `titleAs`. Card opens `/games/slug`; amber Play button (hover/focus, always on touch) opens `/play/slug` |
| `Tabs`, `TabPanel` *(client)* | tabs.tsx | `items: {value,label,count?,href?}[]`, `value`, `onChange`, `label`. All items with `href` = link tabs (nav + `aria-current`) |
| `Dialog`, `Sheet` *(client)* | dialog.tsx | `open`, `onClose`, `title`, `description?`, `footer?`, `dismissible?`. Native `<dialog>`: focus trap, Esc, scroll lock. `Sheet` = bottom sheet on phones, right panel from md |
| `ToastProvider`, `useToast()` *(client)* | toast.tsx | Mounted in layout. `useToast().show("Saved", { tone: "success", action?, duration? })` |
| `Table`, `Th`, `Td` | table.tsx | Scrolls inside its own box. `numeric` right-aligns tabular numbers |
| `Pagination` | pagination.tsx | `page`, `totalPages`, `hrefFor(p)` (links, crawlable) |
| `Kbd`, `KeyList` | kbd.tsx | Key caps |
| `Logo`, `LogoMark` | logo.tsx | Flat amber mark + wordmark |
| `Mascot` (Nexo) | mascot.tsx | `pose`, `tone` (default `amber`), `size`, `float` (pass `false`; no decorative bobbing) |

## Do

- Sentence-case titles that say what the thing is ("New this week", "Your recent games"). Buttons are verbs ("Play", "Save changes").
- One primary (amber) button per view; everything else secondary/ghost.
- Separate with rules (`border-t border-line`) and whitespace; vary layouts (rows, dense lists, tables, splits).
- `rounded-md` for cards/panels, `rounded` for buttons/inputs/badges, `rounded-full` only for avatars/switches.
- Hover = `border-line-strong` + `bg-card-hover`. Transitions 120–180 ms ease-out on colour/opacity.
- Real numbers from the API only; hide a stat rather than show a made-up one.
- Keep keyboard focus visible (global 2px amber outline). Touch targets ≥ 44px (`pointer-coarse:` helpers).
- Show each game at most once per page.
- Nexo stays where it already appears (empty/error states, footer, puzzles on home).

## Don't

- Gradients (except black->transparent scrims over game art), glows, coloured shadows, `backdrop-blur` on cards, gradient text or pills.
- `rounded-xl`/`2xl`/`3xl` boxes; hover lift/scale on cards (artwork may zoom ≤ 3%).
- Icon tile + UPPERCASE tracked eyebrow + title + subtitle on every section; decorative icons on headings; Sparkles.
- Trust-badge strips, repeated CTA banners, slogans ("Unleash", "Level up your…", "Ready, player one?"), exclamation marks outside games.
- Pulsing/bouncing decoration. Respect `prefers-reduced-motion` and `html[data-effects="reduced"]` (blur/shadow/art zoom off).
