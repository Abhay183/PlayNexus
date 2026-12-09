import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/format";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/admin", "/api/", "/dashboard", "/settings", "/history", "/favorites", "/notifications", "/friends", "/messages", "/reset-password", "/verify-email"] }],
    sitemap: `${siteUrl()}/sitemap.xml`,
  };
}
