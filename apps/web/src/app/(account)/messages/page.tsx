import type { Metadata } from "next";
import { MessagesView } from "@/components/social/messages-view";

export const metadata: Metadata = { title: "Messages", robots: { index: false } };

export default async function MessagesPage({ searchParams }: PageProps<"/messages">) {
  const c = (await searchParams).c;
  return <MessagesView initial={typeof c === "string" && /^[a-z0-9]{10,40}$/.test(c) ? c : null} />;
}
