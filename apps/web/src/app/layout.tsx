import type { Metadata, Viewport } from "next";
import { Archivo, Instrument_Sans } from "next/font/google";
import { Providers } from "@/components/providers";
import { Header } from "@/components/layout/header";
import { VerifyBanner } from "@/components/layout/verify-banner";
import { MobileNav } from "@/components/layout/mobile-nav";
import { ServerWakeNotice } from "@/components/layout/server-wake-notice";
import { Footer } from "@/components/layout/footer";
import { ToastProvider } from "@/components/ui/toast";
import { siteUrl } from "@/lib/format";
import { BOOT_SCRIPT } from "@/lib/preferences-boot";
import { THEME_BOOT } from "@/lib/theme-boot";
import "./globals.css";

// Open-licensed (OFL) fonts, self-hosted by next/font at build time.
// Both are variable fonts (every weight in one file): Instrument Sans for body and UI, Archivo for headings
// (its width axis lets headings run slightly expanded – see .font-display in globals.css).
const instrument = Instrument_Sans({ subsets: ["latin"], variable: "--font-instrument", display: "swap" });
const archivo = Archivo({ subsets: ["latin"], variable: "--font-archivo", display: "swap", axes: ["wdth"] });

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: { default: "PlayNexus – Play Free Online Games", template: "%s | PlayNexus" },
  description: "Free browser games made in-house: arcade, puzzle, sports and a T20 cricket league. Play solo or against friends, no download.",
  applicationName: "PlayNexus",
  openGraph: { type: "website", siteName: "PlayNexus", title: "PlayNexus – Play Free Online Games", description: "Free browser games made in-house: arcade, puzzle, sports and a T20 cricket league." },
  twitter: { card: "summary_large_image" },
  alternates: { canonical: "/" },
};

export const viewport: Viewport = {
  themeColor: "#0b0c10", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${instrument.variable} ${archivo.variable}`} data-theme="dark" suppressHydrationWarning>
      {/* Applies the saved theme and comfort preferences (data-* on <html>) before first paint – see lib/theme.ts and lib/preferences-boot.ts. */}
      <head><script dangerouslySetInnerHTML={{ __html: THEME_BOOT + BOOT_SCRIPT }} /></head>
      <body className="font-sans">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded focus:bg-accent focus:px-4 focus:py-2 focus:font-semibold focus:text-accent-ink">Skip to content</a>
        <Providers>
          <ToastProvider>
            <Header />
            <VerifyBanner />
            <main id="main" className="min-h-[60vh]">{children}</main>
            <Footer />
            <MobileNav />
            <ServerWakeNotice />
          </ToastProvider>
        </Providers>
      </body>
    </html>
  );
}
