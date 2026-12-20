import { Fragment } from "react";
import { VehicleMetricBox } from "@/components/dashboard/VehicleMetricBox";
import { SurfaceCard, CardLabel } from "@/components/layout/PageShell";

/**
 * FleetCard — bandeau "Etat du parc", identique sur Direction et Exploitation.
 * Meme remarque que HeadcountCard : ce bandeau etait ecrit deux fois.
 */

export interface FleetCardProps {
  label?: string;
  actifs: number;
  maintenance: number;
  inactifs: number;
  actifsList: any[];
  maintenanceList: any[];
  inactifsList: any[];
  className?: string;
}

export function FleetCard({
  label = "État du parc",
  actifs,
  maintenance,
  inactifs,
  actifsList,
  maintenanceList,
  inactifsList,
  className = "",
}: FleetCardProps) {
  const cells = [
    {
      count: actifs,
      label: actifs > 1 ? "Actifs" : "Actif",
      title: "Véhicules actifs",
      vehicles: actifsList,
      valueClass: "text-emerald-500",
      labelClass: "text-emerald-500/70",
    },
    {
      count: maintenance,
      label: "En maint.",
      title: "Véhicules en maintenance",
      vehicles: maintenanceList,
      valueClass: "text-amber-500",
      labelClass: "text-amber-500/70",
    },
    {
      count: inactifs,
      label: inactifs > 1 ? "Inactifs" : "Inactif",
      title: "Véhicules inactifs",
      vehicles: inactifsList,
      valueClass: "text-slate-400",
      labelClass: "text-slate-400/80",
    },
  ];

  return (
    <SurfaceCard className={`p-5 flex flex-col justify-between ${className}`}>
      <CardLabel>{label}</CardLabel>
      <div className="flex justify-between items-center pb-2">
        {cells.map((cell, i) => (
          <Fragment key={cell.title}>
            {i > 0 ? <div className="w-px self-stretch bg-slate-200/50 my-1 mx-2" /> : null}
            <div className="text-center flex-1 min-w-0">
              <VehicleMetricBox
                valueClass={cell.valueClass}
                labelClass={cell.labelClass}
                count={cell.count}
                label={cell.label}
                title={cell.title}
                vehicles={cell.vehicles}
              />
            </div>
          </Fragment>
        ))}
      </div>
    </SurfaceCard>
  );
}
