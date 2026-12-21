import type { ReactNode } from "react";

/**
 * PageShell — conteneur unique des pages de l'espace dispatch.
 *
 * Le padding exterieur et le fond sont deja poses par app/dispatch/layout.tsx.
 * Les pages ne doivent donc PAS remettre min-h-screen / bg-* / p-6 : c'est ce
 * qui creait des gouttieres differentes d'un ecran a l'autre.
 */
export function PageShell({
  children,
  width = "wide",
}: {
  children: ReactNode;
  /** "wide" : tableaux de bord (1600px). "narrow" : formulaires et reglages (1024px). */
  width?: "wide" | "narrow";
}) {
  const maxWidth = width === "narrow" ? "max-w-5xl" : "max-w-[1600px]";
  return (
    <div className={`${maxWidth} mx-auto space-y-8 pb-12 text-slate-800 font-sans antialiased`}>
      {children}
    </div>
  );
}

/**
 * SurfaceCard — la carte blanche de reference (tableau de bord Direction).
 * Bord discret, ring 1px, coins 2xl, ombre qui se leve au survol.
 */
export function SurfaceCard({
  children,
  className = "",
  as: Tag = "div",
}: {
  children: ReactNode;
  className?: string;
  /** Balise rendue, pour garder une liste semantique (ul > li) quand il le faut. */
  as?: "div" | "li" | "section" | "article";
}) {
  return (
    <Tag
      className={`bg-white border border-slate-100 shadow-[0_2px_10px_rgba(0,0,0,0.02)] ring-1 ring-slate-900/5 rounded-2xl hover:shadow-[0_8px_30px_rgb(0,0,0,0.04)] transition-all duration-300 ${className}`}
    >
      {children}
    </Tag>
  );
}

/** Intitule de carte : 10px, gras, majuscules, tres espace. */
export function CardLabel({ children }: { children: ReactNode }) {
  return (
    <h3 className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-4 whitespace-nowrap">
      {children}
    </h3>
  );
}
