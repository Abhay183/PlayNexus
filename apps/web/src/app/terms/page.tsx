import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";

export const metadata: Metadata = { title: "Terms and conditions", alternates: { canonical: "/terms" } };

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms and conditions"
      intro={<p>The rules for using PlayNexus. By making an account or playing, you agree to them.</p>}
      note="This is a draft. It will be reviewed by a qualified legal professional before public launch."
      sections={[
        {
          id: "service", title: "The service", body: (
            <p>PlayNexus provides free browser games, accounts, leaderboards and community features. Features may change, and the service is provided “as is”, without guarantees of availability.</p>
          ),
        },
        {
          id: "account", title: "Your account", body: (
            <p>Keep your password secret. You are responsible for activity on your account. One person, one account.</p>
          ),
        },
        {
          id: "fair-play", title: "Fair play", body: (
            <>
              <p>Don&apos;t cheat, tamper with game requests, exploit bugs, automate play or manipulate rankings.</p>
              <p>Suspicious scores may be rejected, and accounts that cheat may be suspended or banned.</p>
            </>
          ),
        },
        {
          id: "conduct", title: "How to behave", body: (
            <p>No harassment, hate speech, spam, impersonation or illegal content in usernames, profiles, reviews or messages. We may remove content and restrict accounts that break these rules.</p>
          ),
        },
        {
          id: "gambling", title: "No gambling", body: (
            <p>PlayNexus has no real-money wagering, betting or prizes with monetary value. XP and achievements have no cash value.</p>
          ),
        },
        {
          id: "ip", title: "Intellectual property", body: (
            <p>Games, artwork and branding on PlayNexus belong to their respective owners. Don&apos;t copy or redistribute them without permission.</p>
          ),
        },
        {
          id: "termination", title: "Ending things", body: (
            <p>You can stop using the service at any time. We may suspend accounts that break these terms.</p>
          ),
        },
      ]}
    />
  );
}
