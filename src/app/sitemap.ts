import type { MetadataRoute } from "next";

// Repli sur le domaine officiel : un plan de site qui annonce une adresse
// morte vaut moins que pas de plan du tout. La variable reste la source de
// verite — elle seule suit un changement de domaine sans redeploiement.
const base = process.env.NEXT_PUBLIC_APP_URL || "https://pgm.supply";

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  return [
    { url: `${base}/`, lastModified: now, changeFrequency: "weekly", priority: 1 },
    { url: `${base}/register`, lastModified: now, changeFrequency: "monthly", priority: 0.8 },
    { url: `${base}/mentions-legales`, lastModified: now, changeFrequency: "yearly", priority: 0.2 },
    { url: `${base}/confidentialite`, lastModified: now, changeFrequency: "yearly", priority: 0.2 },
    { url: `${base}/cgv`, lastModified: now, changeFrequency: "yearly", priority: 0.2 },
    { url: `${base}/sous-traitance`, lastModified: now, changeFrequency: "yearly", priority: 0.2 },
  ];
}
