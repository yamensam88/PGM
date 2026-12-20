import { Fragment } from "react";
import { DriverMetricBox } from "@/components/dashboard/DriverMetricBox";
import { SurfaceCard, CardLabel } from "@/components/layout/PageShell";

/**
 * HeadcountCard — bandeau "Effectifs chauffeurs", identique sur Direction,
 * Exploitation et RH.
 *
 * Les trois pages calculaient deja le meme effectif via lib/headcount, mais
 * chacune le dessinait a sa facon (tailles, separateurs, libelles differents).
 * Ce composant est desormais la seule ecriture de ce bandeau.
 *
 * Le libelle du dernier poste est "Non affectes" partout : c'est le nom du
 * champ dans lib/headcount, et "sur banc" est du jargon interne qu'un client
 * ne comprend pas. Le detail rappelle les deux formulations.
 */

export interface HeadcountCardProps {
  /** Intitule de la carte. Defaut : "Effectifs chauffeurs". */
  label?: string;
  actifs: number;
  presents: number;
  absents: number;
  conges: number;
  nonAffectes: number;
  actifsList: any[];
  presentsList: any[];
  absentsList: any[];
  congesList: any[];
  nonAffectesList: any[];
  className?: string;
}

export function HeadcountCard({
  label = "Effectifs chauffeurs",
  actifs,
  presents,
  absents,
  conges,
  nonAffectes,
  actifsList,
  presentsList,
  absentsList,
  congesList,
  nonAffectesList,
  className = "",
}: HeadcountCardProps) {
  const cells = [
    {
      count: actifs,
      label: actifs > 1 ? "Actifs" : "Actif",
      title: "Chauffeurs actifs",
      drivers: actifsList,
      valueClass: "text-slate-800",
      labelClass: "text-slate-400",
    },
    {
      count: presents,
      label: presents > 1 ? "Présents" : "Présent",
      title: "Chauffeurs présents",
      drivers: presentsList,
      valueClass: "text-emerald-500",
      labelClass: "text-emerald-500/70",
    },
    {
      count: absents,
      label: absents > 1 ? "Absents" : "Absent",
      title: "Chauffeurs absents",
      drivers: absentsList,
      valueClass: "text-[#0A1A2F]",
      labelClass: "text-[#0A1A2F]/60",
    },
    {
      count: conges,
      label: conges > 1 ? "Congés" : "Congé",
      title: "Chauffeurs en congés",
      drivers: congesList,
      valueClass: "text-teal-500",
      labelClass: "text-teal-400",
    },
    {
      count: nonAffectes,
      label: "Non affectés",
      title: "Chauffeurs non affectés (sur banc)",
      drivers: nonAffectesList,
      valueClass: "text-indigo-500",
      labelClass: "text-indigo-500/80",
    },
  ];

  return (
    <SurfaceCard className={`p-5 flex flex-col justify-between ${className}`}>
      <CardLabel>{label}</CardLabel>
      <div className="flex justify-between items-center pb-2">
        {cells.map((cell, i) => (
          <Fragment key={cell.title}>
            {i > 0 ? <div className="w-px self-stretch bg-slate-200/50 my-1 mx-1 2xl:mx-2" /> : null}
            <div className="text-center flex-1 min-w-0">
              <DriverMetricBox
                sizeClass="text-xl 2xl:text-2xl"
                valueClass={cell.valueClass}
                labelClass={cell.labelClass}
                count={cell.count}
                label={cell.label}
                title={cell.title}
                drivers={cell.drivers}
              />
            </div>
          </Fragment>
        ))}
      </div>
    </SurfaceCard>
  );
}
