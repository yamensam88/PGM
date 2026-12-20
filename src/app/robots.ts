import type { MetadataRoute } from "next";

const base = process.env.NEXT_PUBLIC_APP_URL || "https://pgm-ruddy.vercel.app";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        // Les espaces authentifies n'ont rien a faire dans un index public.
        disallow: ["/dispatch/", "/driver/", "/super-admin/", "/api/", "/reset-password", "/forgot-password"],
      },
    ],
    sitemap: `${base}/sitemap.xml`,
  };
}
