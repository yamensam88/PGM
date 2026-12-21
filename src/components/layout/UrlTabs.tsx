"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Tabs } from "@/components/ui/tabs";

/**
 * Onglets dont la valeur d'ouverture vient de l'URL, meme apres une navigation
 * cote client.
 *
 * Pourquoi ce composant existe : le routeur de Next.js garde en memoire les
 * pages deja visitees. Un lien vers /dispatch/runs?tab=vehicles pouvait donc
 * reafficher la version precedemment mise en cache — celle ouverte sur l'onglet
 * Tournees — alors que l'URL, elle, demandait bien la Flotte. Concretement :
 * deux boutons strictement identiques, l'un qui marchait, l'autre non, selon
 * ce qui avait ete consulte avant. Introuvable a la lecture du code.
 *
 * La valeur rendue par le serveur sert au premier affichage ; au montage, le
 * composant relit l'URL reelle du navigateur et se corrige si elle differe.
 * Il ne touche a rien quand l'URL ne porte aucun onglet, pour ne pas ramener
 * l'utilisateur en arriere quand un filtre de date change l'adresse.
 */
export function UrlTabs({
  serverValue,
  allowed,
  param = "tab",
  className,
  children,
}: {
  /** Valeur calculee cote serveur, utilisee au premier rendu. */
  serverValue: string;
  /** Les onglets existants : une valeur inconnue dans l'URL est ignoree. */
  allowed: readonly string[];
  param?: string;
  className?: string;
  children: ReactNode;
}) {
  const [value, setValue] = useState(serverValue);

  useEffect(() => {
    const asked = new URLSearchParams(window.location.search).get(param);
    if (asked && allowed.includes(asked) && asked !== value) setValue(asked);
    // Au montage uniquement : l'utilisateur reste maitre de ses clics ensuite.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Tabs
      value={value}
      onValueChange={(next) => setValue(String(next))}
      className={className}
    >
      {children}
    </Tabs>
  );
}
