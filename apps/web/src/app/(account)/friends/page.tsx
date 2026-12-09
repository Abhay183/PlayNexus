import type { Metadata } from "next";
import { FriendsView } from "@/components/social/friends-view";

export const metadata: Metadata = { title: "Friends", robots: { index: false } };

const TABS = ["friends", "requests", "find", "following", "blocked"] as const;

export default async function FriendsPage({ searchParams }: PageProps<"/friends">) {
  const tab = (await searchParams).tab;
  const initial = TABS.find((t) => t === tab) ?? "friends";
  return <FriendsView initialTab={initial} />;
}
