import type { MetadataRoute } from "next";

const base = process.env.APP_URL ?? "http://localhost:3000";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: ["/", "/register", "/login", "/terms", "/privacy"],
      disallow: [
        "/api/",
        "/admin/",
        "/farmer/",
        "/buyer/",
        "/transport/",
        "/account/",
        "/mock-pay/",
      ],
    },
    sitemap: `${base}/sitemap.xml`,
  };
}
