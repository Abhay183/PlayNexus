import type { Metadata } from "next";
import { PageHeading } from "@/components/games/game-browser";

export const metadata: Metadata = { title: "Privacy Policy", alternates: { canonical: "/privacy" } };

export default function PrivacyPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 pb-10 sm:px-6">
      <PageHeading eyebrow="Legal" title="Privacy Policy" subtitle="Draft – to be reviewed by a qualified legal professional before public launch." />
      <div className="space-y-6 text-sm leading-relaxed text-fg/85 [&_h2]:mb-2 [&_h2]:font-display [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-fg">
        <section><h2>What we collect</h2><p>Account data you give us (email, username, password stored only as an Argon2id hash, optional profile details and avatar). Gameplay data: game sessions, scores, durations, achievements, XP and favorites. Technical data: IP address and browser user agent for login sessions, rate limiting and security logs.</p></section>
        <section><h2>Guests</h2><p>If you play without an account we record an anonymous play session (game, start time, score) to count plays. It isn&apos;t linked to you. Your personal best and sound setting are stored in your browser&apos;s local storage.</p></section>
        <section><h2>How we use it</h2><p>To run your account, show leaderboards and profiles, prevent cheating and abuse, and keep the service secure. We do not sell personal data and we do not run third-party advertising or tracking scripts.</p></section>
        <section><h2>Cookies</h2><p>We use one essential, HTTP-only session cookie to keep you logged in. No analytics or advertising cookies.</p></section>
        <section><h2>Visibility</h2><p>Your username, display name, avatar, level and leaderboard positions are public. You can make your stats and achievements private in Settings.</p></section>
        <section><h2>Your rights</h2><p>You can view and edit your profile at any time. Depending on where you live (for example under GDPR) you may have rights to access, correct, export or delete your data – contact us to exercise them.</p></section>
        <section><h2>Retention & security</h2><p>Data is kept while your account is active. Passwords are hashed, sessions can be revoked, and administrative actions are audit-logged.</p></section>
        <section><h2>Children</h2><p>If you are under the age of digital consent in your country, ask a parent or guardian before creating an account.</p></section>
      </div>
    </div>
  );
}
