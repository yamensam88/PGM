"use client";

import { useEffect } from "react";

/**
 * Dernier filet : attrape une erreur de rendu qu'aucune frontiere n'a interceptee.
 * Sans ce fichier, Next.js affiche une page blanche et l'erreur n'est signalee
 * nulle part — c'est exactement ce qui se passait jusqu'ici.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    try {
      fetch("/api/client-error", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: error?.message,
          stack: error?.stack,
          digest: error?.digest,
          route: typeof window !== "undefined" ? window.location.pathname : null,
        }),
        keepalive: true,
      }).catch(() => {});
    } catch {
      /* une panne de journalisation ne doit pas aggraver la panne */
    }
  }, [error]);

  return (
    <html lang="fr">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#f5f6f8",
          color: "#171a1f",
          fontFamily: "system-ui, -apple-system, Segoe UI, sans-serif",
          padding: "24px",
        }}
      >
        <div style={{ maxWidth: 480, textAlign: "center" }}>
          <h1 style={{ fontSize: 22, fontWeight: 700, margin: "0 0 10px" }}>
            Cette page n&apos;a pas pu s&apos;afficher
          </h1>
          <p style={{ color: "#596170", fontSize: 15, lineHeight: 1.55, margin: "0 0 22px" }}>
            L&apos;incident a été enregistré. Vos données ne sont pas affectées.
            {error?.digest ? (
              <>
                {" "}
                Référence&nbsp;: <code>{error.digest}</code>
              </>
            ) : null}
          </p>
          <button
            type="button"
            onClick={reset}
            style={{
              background: "#4f46e5",
              color: "#fff",
              border: 0,
              borderRadius: 10,
              padding: "11px 22px",
              fontSize: 15,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Réessayer
          </button>
        </div>
      </body>
    </html>
  );
}
