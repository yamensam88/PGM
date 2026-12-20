import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { LEGAL_LAST_UPDATED } from "@/lib/legal";

export default function LegalLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-white text-slate-800">
      <header className="border-b border-slate-200">
        <div className="mx-auto max-w-3xl px-5 py-5 flex items-center justify-between gap-4">
          <Link href="/" className="inline-flex items-center gap-2 text-sm text-slate-500 hover:text-slate-900 transition-colors">
            <ArrowLeft className="w-4 h-4" />
            Retour à l&apos;accueil
          </Link>
          <span className="font-semibold tracking-tight">PGM</span>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-5 py-12">
        <article className="legal-prose">{children}</article>

        <nav className="mt-16 pt-6 border-t border-slate-200 flex flex-wrap gap-x-6 gap-y-2 text-sm">
          <Link href="/mentions-legales" className="text-slate-500 hover:text-slate-900">Mentions légales</Link>
          <Link href="/confidentialite" className="text-slate-500 hover:text-slate-900">Politique de confidentialité</Link>
          <Link href="/cgv" className="text-slate-500 hover:text-slate-900">Conditions générales</Link>
          <Link href="/sous-traitance" className="text-slate-500 hover:text-slate-900">Contrat de sous-traitance (RGPD)</Link>
        </nav>

        <p className="mt-6 text-xs text-slate-400">
          Dernière mise à jour : {new Date(LEGAL_LAST_UPDATED).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })}
        </p>
      </main>

      <style>{`
        .legal-prose h1 { font-size: 1.875rem; font-weight: 700; letter-spacing: -0.02em; margin-bottom: 0.5rem; color: #0f172a; }
        .legal-prose .lede { color: #64748b; margin-bottom: 2.5rem; }
        .legal-prose h2 { font-size: 1.125rem; font-weight: 600; margin-top: 2.5rem; margin-bottom: 0.75rem; color: #0f172a; }
        .legal-prose h3 { font-size: 0.95rem; font-weight: 600; margin-top: 1.5rem; margin-bottom: 0.4rem; color: #0f172a; }
        .legal-prose p { margin-bottom: 0.9rem; line-height: 1.7; }
        .legal-prose ul { margin: 0 0 1rem 0; padding-left: 1.25rem; list-style: disc; }
        .legal-prose li { margin-bottom: 0.4rem; line-height: 1.65; }
        .legal-prose dl { margin: 0 0 1rem 0; }
        .legal-prose dt { font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.06em; color: #94a3b8; margin-top: 0.85rem; }
        .legal-prose dd { margin: 0.15rem 0 0 0; }
        .legal-prose table { width: 100%; border-collapse: collapse; font-size: 0.875rem; margin-bottom: 1rem; }
        .legal-prose th, .legal-prose td { text-align: left; padding: 0.6rem 0.75rem; border-bottom: 1px solid #e2e8f0; vertical-align: top; }
        .legal-prose th { font-size: 0.7rem; text-transform: uppercase; letter-spacing: 0.06em; color: #94a3b8; font-weight: 500; }
        .legal-prose .scroll { overflow-x: auto; }
      `}</style>
    </div>
  );
}
