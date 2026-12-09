import type { Metadata } from "next";
import { Suspense } from "react";
import { LoginForm } from "@/components/auth-forms";

export const metadata: Metadata = { title: "Log in", robots: { index: true } };

export default function Page() {
  return <Suspense><LoginForm /></Suspense>;
}
