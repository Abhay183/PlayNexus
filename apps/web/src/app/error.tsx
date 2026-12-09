"use client";
import { RotateCcw } from "lucide-react";
import { Button, LinkButton } from "@/components/ui/button";
import { Mascot } from "@/components/ui/mascot";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="mx-auto flex min-h-[65vh] max-w-lg flex-col items-center justify-center px-4 py-12 text-center">
      <Mascot pose="oops" tone="cyan" size={170} />
      <h1 className="mt-4 font-display text-3xl font-bold tracking-tight">Something went wrong</h1>
      <p className="mt-2 text-muted">We couldn&apos;t load this page. It&apos;s usually temporary, so please try again.</p>
      <div className="mt-7 flex flex-wrap justify-center gap-3">
        <Button onClick={reset}><RotateCcw size={17} /> Try again</Button>
        <LinkButton href="/" variant="secondary">Back home</LinkButton>
      </div>
    </div>
  );
}
