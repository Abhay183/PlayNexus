"use client";
import { RotateCcw } from "lucide-react";
import { Button, LinkButton } from "@/components/ui/button";
import { EmptyDoodle } from "@/components/ui/doodle";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto flex min-h-[65dvh] max-w-lg flex-col items-center justify-center px-4 py-12 text-center">
      <EmptyDoodle kind="oops" className="h-28 w-28" />
      <h1 className="mt-5 font-display text-[2.25rem] font-bold leading-none">This page broke</h1>
      <p className="mt-3 text-muted">Something failed while loading it. Trying again usually fixes it. If it keeps happening, tell us on the contact page.</p>
      {error.digest && <p className="mt-2 text-xs text-subtle">Reference: <span className="font-mono">{error.digest}</span></p>}
      <div className="mt-7 flex flex-wrap justify-center gap-3">
        <Button onClick={reset}><RotateCcw size={17} aria-hidden /> Try again</Button>
        <LinkButton href="/" variant="secondary">Go to the home page</LinkButton>
      </div>
    </div>
  );
}
