import type { Metadata } from "next";
import { PageHeading } from "@/components/games/game-browser";

export const metadata: Metadata = { title: "Terms and Conditions", alternates: { canonical: "/terms" } };

export default function TermsPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 pb-10 sm:px-6">
      <PageHeading eyebrow="Legal" title="Terms and Conditions" subtitle="Draft – to be reviewed by a qualified legal professional before public launch." />
      <div className="space-y-6 text-sm leading-relaxed text-fg/85 [&_h2]:mb-2 [&_h2]:font-display [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-fg">
        <section><h2>The service</h2><p>PlayNexus provides free browser games, accounts, leaderboards and community features. Features may change and the service is provided “as is” without guarantees of availability.</p></section>
        <section><h2>Your account</h2><p>Keep your password secret. You are responsible for activity on your account. One person, one account.</p></section>
        <section><h2>Fair play</h2><p>Do not cheat, tamper with game requests, exploit bugs, automate play or manipulate rankings. Suspicious scores may be rejected, and accounts that cheat may be suspended or banned.</p></section>
        <section><h2>Community conduct</h2><p>No harassment, hate speech, spam, impersonation or illegal content in usernames, profiles, reviews or messages. We may remove content and restrict accounts that break these rules.</p></section>
        <section><h2>No gambling</h2><p>PlayNexus has no real-money wagering, betting or prizes with monetary value. XP and achievements have no cash value.</p></section>
        <section><h2>Intellectual property</h2><p>Games, artwork and branding on PlayNexus belong to their respective owners. Do not copy or redistribute them without permission.</p></section>
        <section><h2>Termination</h2><p>You can stop using the service at any time. We may suspend accounts that violate these terms.</p></section>
      </div>
    </div>
  );
}
