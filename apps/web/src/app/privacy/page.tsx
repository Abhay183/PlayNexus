import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";

export const metadata: Metadata = { title: "Privacy policy", alternates: { canonical: "/privacy" } };

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy policy"
      intro={<p>What we collect when you use PlayNexus, why, and what you can do about it.</p>}
      note="This is a draft. It will be reviewed by a qualified legal professional before public launch."
      sections={[
        {
          id: "collect", title: "What we collect", body: (
            <ul>
              <li><strong className="font-semibold text-fg">Account data you give us:</strong> email, username, and your password – stored only as an Argon2id hash. Optional profile details and an avatar.</li>
              <li><strong className="font-semibold text-fg">Gameplay data:</strong> game sessions, scores, durations, achievements, XP and favourites.</li>
              <li><strong className="font-semibold text-fg">Technical data:</strong> IP address and browser user agent, for login sessions, rate limiting and security logs.</li>
            </ul>
          ),
        },
        {
          id: "guests", title: "Playing as a guest", body: (
            <p>If you play without an account, we record an anonymous play session (the game, start time and score) to count plays. It isn&apos;t linked to you. Your personal best and sound setting are kept in your browser&apos;s local storage.</p>
          ),
        },
        {
          id: "use", title: "How we use it", body: (
            <>
              <p>To run your account, show leaderboards and profiles, prevent cheating and abuse, and keep the service secure.</p>
              <p>We don&apos;t sell personal data, and we don&apos;t run third-party advertising or tracking scripts.</p>
            </>
          ),
        },
        {
          id: "cookies", title: "Cookies", body: (
            <p>We use one essential, HTTP-only session cookie to keep you logged in. There are no analytics or advertising cookies.</p>
          ),
        },
        {
          id: "visibility", title: "What other people can see", body: (
            <p>Your username, display name, avatar, level and leaderboard positions are public. You can make your stats and achievements private in Settings.</p>
          ),
        },
        {
          id: "rights", title: "Your rights", body: (
            <p>You can view and edit your profile at any time. Depending on where you live (for example under the GDPR) you may have the right to access, correct, export or delete your data. Contact us to use them.</p>
          ),
        },
        {
          id: "retention", title: "Retention and security", body: (
            <p>We keep your data while your account is active. Passwords are hashed, sessions can be revoked, and administrative actions are recorded in an audit log.</p>
          ),
        },
        {
          id: "children", title: "Children", body: (
            <p>If you are under the age of digital consent in your country, ask a parent or guardian before creating an account.</p>
          ),
        },
      ]}
    />
  );
}
