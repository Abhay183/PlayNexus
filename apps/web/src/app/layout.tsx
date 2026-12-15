import type { Metadata, Viewport } from "next";
import { Archivo, Barlow_Condensed } from "next/font/google";
import { Providers } from "@/components/providers";
import { Header } from "@/components/layout/header";
import { VerifyBanner } from "@/components/layout/verify-banner";
import { MobileNav } from "@/components/layout/mobile-nav";
import { Footer } from "@/components/layout/footer";
import { ToastProvider } from "@/components/ui/toast";
import { siteUrl } from "@/lib/format";
import { BOOT_SCRIPT } from "@/lib/preferences-boot";
import "./globals.css";

// Open-licensed (OFL) fonts, self-hosted by next/font at build time.
// Archivo is a variable font (all weights in one file); Barlow Condensed is static, so only 600/700 ship.
const archivo = Archivo({ subsets: ["latin"], variable: "--font-archivo", display: "swap" });
const barlow = Barlow_Condensed({ subsets: ["latin"], weight: ["600", "700"], variable: "--font-barlow", display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: { default: "PlayNexus – Play Free Online Games", template: "%s | PlayNexus" },
  description: "Free browser games made in-house: arcade, puzzle, sports and a T20 cricket league. Play solo or against friends, no download.",
  applicationName: "PlayNexus",
  openGraph: { type: "website", siteName: "PlayNexus", title: "PlayNexus – Play Free Online Games", description: "Free browser games made in-house: arcade, puzzle, sports and a T20 cricket league." },
  twitter: { card: "summary_large_image" },
  alternates: { canonical: "/" },
};

export const viewport: Viewport = { themeColor: "#111111", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${archivo.variable} ${barlow.variable}`} suppressHydrationWarning>
      {/* Applies saved comfort preferences (data-* on <html>) before first paint – see lib/preferences-boot.ts. */}
      <head><script dangerouslySetInnerHTML={{ __html: BOOT_SCRIPT }} /></head>
      <body className="font-sans">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded focus:bg-accent focus:px-4 focus:py-2 focus:font-semibold focus:text-accent-ink">Skip to content</a>
        <Providers>
          <ToastProvider>
            <Header />
            <VerifyBanner />
            <main id="main" className="min-h-[60vh]">{children}</main>
            <Footer />
            <MobileNav />
          </ToastProvider>
        </Providers>
      </body>
    </html>
  );
}
