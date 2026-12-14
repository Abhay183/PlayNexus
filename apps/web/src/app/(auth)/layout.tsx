import { Mascot } from "@/components/ui/mascot";

const ACCOUNT_GETS = [
  ["Scores that count", "Finished runs are checked by the server and put on the leaderboards."],
  ["XP and achievements", "Every game you finish adds XP. Levels and achievements follow."],
  ["Friends and messages", "Add people you play with, message them and invite them to a match."],
  ["Favourites and history", "Keep a shortlist of games and a record of everything you've played."],
] as const;

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto grid max-w-7xl gap-10 px-4 py-8 sm:px-6 sm:py-12 lg:grid-cols-[minmax(0,440px)_minmax(0,1fr)] lg:gap-20 lg:px-8 lg:py-16">
      <div className="w-full max-w-[440px] justify-self-center lg:justify-self-start">
        <div className="rounded-md border border-line bg-card p-5 sm:p-8">{children}</div>
      </div>

      <aside aria-labelledby="account-gets" className="hidden self-start border-l border-line pl-10 lg:block">
        <h2 id="account-gets" className="font-display text-[1.75rem] font-semibold leading-none">What an account is for</h2>
        <p className="mt-2 max-w-md text-sm text-muted">You don&apos;t need one to play. Single-player games work as a guest; an account keeps what you do.</p>
        <dl className="mt-8 max-w-md divide-y divide-line border-y border-line">
          {ACCOUNT_GETS.map(([t, d]) => (
            <div key={t} className="py-4">
              <dt className="font-semibold">{t}</dt>
              <dd className="mt-1 text-sm text-muted">{d}</dd>
            </div>
          ))}
        </dl>
        <figure className="mt-8 flex items-center gap-4">
          <Mascot pose="wave" size={88} float={false} />
          <figcaption className="max-w-xs text-sm text-muted">Nexo here. Log in once and your scores follow you to any device.</figcaption>
        </figure>
      </aside>
    </div>
  );
}
