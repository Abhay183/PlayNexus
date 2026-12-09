import type { Metadata } from "next";
import Link from "next/link";
import { PageHeading } from "@/components/games/game-browser";
import { Card } from "@/components/ui/primitives";

export const metadata: Metadata = { title: "Contact Us", alternates: { canonical: "/contact" } };

// No paid form/email provider is used. The contact address is configured at build time.
const CONTACT_EMAIL = process.env.NEXT_PUBLIC_CONTACT_EMAIL;

export default function ContactPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 pb-10 sm:px-6">
      <PageHeading eyebrow="Get in touch" title="Contact Us" subtitle="We read every message." />
      <div className="grid gap-4 sm:grid-cols-2">
        <Card className="p-5">
          <h2 className="font-semibold">General enquiries</h2>
          {CONTACT_EMAIL ? (
            <p className="mt-1 text-sm text-muted">Email us at <a href={`mailto:${CONTACT_EMAIL}`} className="text-violet-soft underline">{CONTACT_EMAIL}</a>.</p>
          ) : (
            <p className="mt-1 text-sm text-muted">Our contact email isn&apos;t configured yet. Please use in-game reports for now.</p>
          )}
        </Card>
        <Card className="p-5">
          <h2 className="font-semibold">Report a game or player</h2>
          <p className="mt-1 text-sm text-muted">Use “Report a problem” on any game page. Reports go straight to our moderation queue.</p>
        </Card>
        <Card className="p-5 sm:col-span-2">
          <h2 className="font-semibold">Before you write</h2>
          <p className="mt-1 text-sm text-muted">Many questions are answered in the <Link href="/help" className="text-violet-soft underline">Help Center</Link>.</p>
        </Card>
      </div>
    </div>
  );
}
