import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { AuthProvider } from "@/components/auth/AuthProvider";
import { Toaster } from "@/components/ui/sonner";
import NextTopLoader from 'nextjs-toploader';

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// Une seule promesse, reprise partout. Auparavant quatre formulations coexistaient
// (« chiffrez vos appels d'offres », « ERP dernier kilometre », « detectez les fraudes »,
// « Cockpit Financier ») : quatre categories mentales, donc aucun bouche-a-oreille possible.
const PGM_TAGLINE =
  "Savoir si un contrat est rentable avant de le signer — pour les transporteurs et sous-traitants du dernier kilomètre.";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL || "https://pgm-ruddy.vercel.app"),
  title: {
    default: "PGM | Pilotage • Gestion • Maîtrise",
    template: "%s",
  },
  description: PGM_TAGLINE,
  manifest: "/manifest.json",
  applicationName: "PGM",
  // Sans ces balises, un lien partagé sur WhatsApp ou LinkedIn s'affichait nu.
  openGraph: {
    type: "website",
    locale: "fr_FR",
    siteName: "PGM",
    title: "PGM — Le cockpit financier du transport",
    description: PGM_TAGLINE,
    images: [{ url: "/logo.png", width: 512, height: 512, alt: "PGM" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "PGM — Le cockpit financier du transport",
    description: PGM_TAGLINE,
    images: ["/logo.png"],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "PGM App",
  },
};

export const viewport: Viewport = {
  themeColor: "#4f46e5",
  width: "device-width",
  initialScale: 1,
  // maximumScale/userScalable retirés : bloquer le zoom est un échec du critère WCAG 1.4.4,
  // et les utilisateurs visés — des dirigeants de PME, souvent sur le terrain — zooment.
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="fr" suppressHydrationWarning>
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased`}
      >
        <NextTopLoader color="#4f46e5" showSpinner={false} />
        <AuthProvider>
          {children}
          <Toaster position="bottom-right" richColors theme="system" />
        </AuthProvider>
        {/*
          Mesure d'audience et performance Vercel, chargees par leur script natif
          plutot que par le paquet npm : aucune dependance a installer, aucune cle.
          Elles ne remontent rien tant que « Web Analytics » et « Speed Insights »
          ne sont pas activees dans le projet Vercel (deux interrupteurs).
          Aucune donnee personnelle n'est transmise : pages vues et temps de rendu.
        */}
        <script defer src="/_vercel/insights/script.js" />
        <script defer src="/_vercel/speed-insights/script.js" />
      </body>
    </html>
  );
}
