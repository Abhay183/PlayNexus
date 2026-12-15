import type { Metadata } from "next";
import { Suspense } from "react";
import { VerifyEmailScreen } from "@/components/verify-email-screen";

export const metadata: Metadata = { title: "Confirm your email", robots: { index: false } };

export default function Page() {
  return <Suspense><VerifyEmailScreen /></Suspense>;
}
