import type { ReactNode } from "react";

/**
 * PageHeader — en-tete unique de toutes les pages de l'espace dispatch.
 *
 * Le rendu de reference est celui du tableau de bord Direction :
 * icone indigo, titre extrabold, sous-titre gris, puis a droite une
 * pastille de contexte au-dessus des actions (filtre de periode, boutons).
 *
 * Toute page qui ecrit son propre <header> finit par diverger : c'est
 * exactement ce qui s'etait produit entre Direction, Exploitation et RH.
 */

interface PageHeaderProps {
  /** Icone lucide, rendue en indigo a la taille du titre. */
  icon?: ReactNode;
  title: string;
  description?: string;
  /** Pastille de contexte (ex. "12 tournees sur la periode"). */
  badge?: ReactNode;
  /** Filtre de periode, boutons d'action. */
  actions?: ReactNode;
}

export function PageHeader({ icon, title, description, badge, actions }: PageHeaderProps) {
  return (
    <div className="flex flex-col md:flex-row justify-between items-start md:items-end gap-x-6 gap-y-4 pb-4">
      <div className="min-w-0">
        <h1 className="text-3xl font-extrabold tracking-tight text-slate-900 flex items-center gap-3">
          {icon ? <span className="shrink-0 text-indigo-500 [&>svg]:w-7 [&>svg]:h-7">{icon}</span> : null}
          {title}
        </h1>
        {description ? (
          <p className="text-slate-500 mt-2 text-sm font-medium max-w-xl leading-relaxed">
            {description}
          </p>
        ) : null}
      </div>

      {badge || actions ? (
        <div className="flex flex-col items-start md:items-end gap-3 w-full md:w-auto">
          {badge ? <PageHeaderBadge>{badge}</PageHeaderBadge> : null}
          {actions ? (
            <div className="flex flex-wrap items-center gap-2 w-full md:w-auto md:justify-end">
              {actions}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** Pastille de contexte, isolee pour pouvoir etre reutilisee seule. */
export function PageHeaderBadge({ children }: { children: ReactNode }) {
  return (
    <div className="px-4 py-1.5 rounded-full bg-indigo-50 text-indigo-600 text-[11px] font-bold border border-indigo-100/50 uppercase tracking-widest shadow-sm whitespace-nowrap">
      {children}
    </div>
  );
}
