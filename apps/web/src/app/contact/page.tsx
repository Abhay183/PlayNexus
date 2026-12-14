import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Contact", alternates: { canonical: "/contact" } };

// No paid form/email provider is used. The contact address is configured at build time.
const CONTACT_EMAIL = process.env.NEXT_PUBLIC_CONTACT_EMAIL;
const link = "font-medium text-fg underline decoration-line-strong underline-offset-4 hover:text-accent hover:decoration-accent";

export default function ContactPage() {
  return (
    <div className="mx-auto max-w-5xl px-4 pb-12 pt-8 sm:px-6 lg:pt-12">
      <header className="max-w-2xl">
        <h1 className="font-display text-[2.25rem] font-semibold leading-none sm:text-[3rem]">Contact</h1>
        <p className="mt-3 text-muted">We read every message. Pick whichever fits.</p>
      </header>
      <dl className="mt-10 max-w-3xl border-t border-line">
        <div className="grid gap-1 border-b border-line py-5 sm:grid-cols-[220px_minmax(0,1fr)] sm:gap-8">
          <dt className="font-semibold">General questions</dt>
          <dd className="text-muted">
            {CONTACT_EMAIL
              ? <>Email <a href={`mailto:${CONTACT_EMAIL}`} className={`${link} break-all`}>{CONTACT_EMAIL}</a>.</>
              : <>We haven&apos;t set up a contact email yet. For now, log in and use “Report a problem” on a game page.</>}
          </dd>
        </div>
        <div className="grid gap-1 border-b border-line py-5 sm:grid-cols-[220px_minmax(0,1fr)] sm:gap-8">
          <dt className="font-semibold">A broken game</dt>
          <dd className="text-muted">Log in, then use “Report a problem” on the game&apos;s page. Reports go straight to the moderators.</dd>
        </div>
        <div className="grid gap-1 border-b border-line py-5 sm:grid-cols-[220px_minmax(0,1fr)] sm:gap-8">
          <dt className="font-semibold">A player</dt>
          <dd className="text-muted">Open their profile, choose the “…” button and then Report player.</dd>
        </div>
        <div className="grid gap-1 border-b border-line py-5 sm:grid-cols-[220px_minmax(0,1fr)] sm:gap-8">
          <dt className="font-semibold">Before you write</dt>
          <dd className="text-muted">A lot of questions are answered on the <Link href="/help" className={link}>help page</Link>.</dd>
        </div>
      </dl>
    </div>
  );
}
