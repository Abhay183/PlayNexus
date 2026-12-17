import { LinkButton } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="mx-auto flex min-h-[65dvh] max-w-lg flex-col items-center justify-center px-4 py-12 text-center">
      <p className="font-display text-[7rem] font-bold leading-none tracking-[-0.05em] text-fg/[0.08] tabular-nums sm:text-[9rem]" aria-hidden>404</p>
      <h1 className="-mt-6 font-display text-[1.875rem] font-bold leading-tight tracking-[-0.02em] sm:-mt-8">Nothing at this address</h1>
      <p className="mt-3 text-muted">The link may be old, or the page has moved.</p>
      <div className="mt-7 flex flex-wrap justify-center gap-3">
        <LinkButton href="/games">Browse games</LinkButton>
        <LinkButton href="/" variant="secondary">Go to the home page</LinkButton>
      </div>
    </div>
  );
}
