import type { Metadata, Viewport } from "next";
import { Inter, Plus_Jakarta_Sans, Rajdhani } from "next/font/google";
import { Providers } from "@/components/providers";
import { Header } from "@/components/layout/header";
import { MobileNav } from "@/components/layout/mobile-nav";
import { Footer } from "@/components/layout/footer";
import { siteUrl } from "@/lib/format";
import { BOOT_SCRIPT } from "@/lib/preferences-boot";
import "./globals.css";

// Open-licensed (OFL) fonts, self-hosted by next/font at build time.
const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], weight: ["500", "600", "700", "800"], variable: "--font-jakarta", display: "swap" });
const rajdhani = Rajdhani({ subsets: ["latin"], weight: ["600", "700"], variable: "--font-rajdhani", display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: { default: "PlayNexus – Play Free Online Games", template: "%s | PlayNexus" },
  description: "Discover and play free browser games, challenge players, climb leaderboards and become a legend on PlayNexus.",
  applicationName: "PlayNexus",
  openGraph: { type: "website", siteName: "PlayNexus", title: "PlayNexus – Play Free Online Games", description: "Play More. Compete Harder. Become Legendary." },
  twitter: { card: "summary_large_image" },
  alternates: { canonical: "/" },
};

export const viewport: Viewport = { themeColor: "#090B14", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${jakarta.variable} ${rajdhani.variable}`} suppressHydrationWarning>
      {/* Applies saved comfort preferences (data-* on <html>) before first paint – see lib/preferences-boot.ts. */}
      <head><script dangerouslySetInnerHTML={{ __html: BOOT_SCRIPT }} /></head>
      <body className="font-sans">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-violet focus:px-4 focus:py-2">Skip to content</a>
        <Providers>
          <Header />
          <main id="main" className="min-h-[60vh]">{children}</main>
          <Footer />
          <MobileNav />
        </Providers>
      </body>
    </html>
  );
}
