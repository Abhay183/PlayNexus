import { LinkButton } from "@/components/ui/button";
import { Mascot } from "@/components/ui/mascot";

export default function NotFound() {
  return (
    <div className="mx-auto flex min-h-[65dvh] max-w-lg flex-col items-center justify-center px-4 py-12 text-center">
      <Mascot pose="lost" size={160} float={false} />
      <p className="mt-4 text-sm font-semibold tabular-nums text-accent">404</p>
      <h1 className="mt-1 font-display text-[2.25rem] font-bold leading-none">Nothing at this address</h1>
      <p className="mt-3 text-muted">Nexo checked. The link may be old, or the page was moved or removed.</p>
      <div className="mt-7 flex flex-wrap justify-center gap-3">
        <LinkButton href="/games">Browse games</LinkButton>
        <LinkButton href="/" variant="secondary">Go to the home page</LinkButton>
      </div>
    </div>
  );
}
