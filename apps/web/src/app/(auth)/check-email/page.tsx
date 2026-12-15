import type { Metadata } from "next";
import { Suspense } from "react";
import { CheckEmail } from "@/components/auth-forms";

export const metadata: Metadata = { title: "Check your inbox", robots: { index: false } };

export default function Page() {
  return <Suspense><CheckEmail /></Suspense>;
}
