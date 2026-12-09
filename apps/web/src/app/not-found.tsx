import { Compass, Home } from "lucide-react";
import { LinkButton } from "@/components/ui/button";
import { Mascot } from "@/components/ui/mascot";

export default function NotFound() {
  return (
    <div className="mx-auto flex min-h-[65vh] max-w-lg flex-col items-center justify-center px-4 py-12 text-center">
      <div className="relative">
        <p aria-hidden className="pointer-events-none absolute inset-x-0 -top-6 select-none font-display text-[9rem] font-extrabold leading-none tracking-tighter text-white/[0.04]">404</p>
        <Mascot pose="lost" size={180} />
      </div>
      <p className="mt-2 font-gaming text-sm font-bold uppercase tracking-[0.3em] text-cyan">Error 404</p>
      <h1 className="mt-2 font-display text-3xl font-bold tracking-tight">This level doesn&apos;t exist</h1>
      <p className="mt-2 text-muted">Nexo searched everywhere. The page you&apos;re looking for has moved or never spawned.</p>
      <div className="mt-7 flex flex-wrap justify-center gap-3">
        <LinkButton href="/"><Home size={17} /> Back home</LinkButton>
        <LinkButton href="/games" variant="secondary"><Compass size={17} /> Explore games</LinkButton>
      </div>
    </div>
  );
}
