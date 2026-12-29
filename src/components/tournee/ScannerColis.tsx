"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { trouverArret, type Tournee } from "@/lib/tournee-commune";

/** Safari (iPhone) n'a pas de lecteur de codes-barres integre : on charge ZXing, une seule fois, a la demande. */
let zxing: Promise<any> | null = null;
function chargerZxing(): Promise<any> {
  zxing ||= new Promise((ok, ko) => {
    if ((window as any).ZXing) return ok((window as any).ZXing);
    const s = document.createElement("script");
    s.src = "/vendor/zxing-0.21.3.min.js";
    s.onload = () => ok((window as any).ZXing);
    s.onerror = () => { zxing = null; s.remove(); ko(new Error("Lecteur indisponible")); };
    document.head.appendChild(s);
  });
  return zxing;
}
type Lecteur = (c: HTMLCanvasElement) => Promise<string[]>;
async function creerLecteur(): Promise<Lecteur> {
  const BD = (window as any).BarcodeDetector;
  try {
    const formats: string[] = await BD.getSupportedFormats();
    if (formats.includes("code_128")) {
      const det = new BD({ formats });
      return async (c) => (await det.detect(c)).map((x: any) => x.rawValue as string);
    }
  } catch { /* pas de lecteur integre */ }
  const Z = await chargerZxing(), F = Z.BarcodeFormat, r = new Z.MultiFormatReader();
  r.setHints(new Map<any, any>([
    [Z.DecodeHintType.TRY_HARDER, true],
    [Z.DecodeHintType.POSSIBLE_FORMATS, [F.CODE_128, F.CODE_39, F.ITF, F.EAN_13, F.QR_CODE, F.DATA_MATRIX, F.PDF_417]],
  ]));
  return async (c) => {
    try { return [r.decodeWithState(new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(c)))).getText()]; } catch { return []; }
  };
}

type Resultat = { arret: number; client: number; ref: string } | { inconnu: string } | null;

export function ScannerColis({ tournee, charges, onCharge, onFermer }: { tournee: Tournee; charges: string[]; onCharge: (ref: string) => void; onFermer: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [res, setRes] = useState<Resultat>(null);
  const [camera, setCamera] = useState<"attente" | "ok" | string>("attente");
  const [saisie, setSaisie] = useState("");
  const dernier = useRef<{ code: string; t: number }>({ code: "", t: 0 });
  const son = useRef<AudioContext | null>(null);

  const bip = useCallback((ok: boolean) => {
    try {
      navigator.vibrate?.(ok ? 80 : [80, 60, 80]);
      son.current ||= new AudioContext();
      const c = son.current, o = c.createOscillator(), g = c.createGain();
      o.frequency.value = ok ? 1050 : 240; g.gain.value = 0.12;
      o.connect(g).connect(c.destination); o.start(); o.stop(c.currentTime + (ok ? 0.1 : 0.3));
    } catch { /* le son est un confort */ }
  }, []);
  const lu = useCallback((codes: string[], force = false) => {
    if (!codes.length) return;
    // Une etiquette porte souvent plusieurs codes : on retient celui de la tournee.
    const code = codes.find((c) => trouverArret(tournee.stops, c)) ?? codes[0], now = Date.now();
    if (!force && code === dernier.current.code && now - dernier.current.t < 2500) { dernier.current.t = now; return; }
    dernier.current = { code, t: now };
    const x = trouverArret(tournee.stops, code);
    setRes(x ?? { inconnu: code.slice(0, 60) });
    if (x) onCharge(x.ref);
    bip(!!x);
  }, [tournee.stops, onCharge, bip]);
  const surLecture = useRef(lu);
  useEffect(() => { surLecture.current = lu; }, [lu]);

  useEffect(() => {
    let vivant = true, flux: MediaStream | null = null;
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new DOMException("", "NotFoundError");
        flux = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 } } });
        const v = video.current;
        if (!vivant || !v) { flux.getTracks().forEach((t) => t.stop()); return; }
        v.srcObject = flux;
        await v.play();
        const lire = await creerLecteur();
        setCamera("ok");
        const c = document.createElement("canvas");
        while (vivant) {
          if (v.videoWidth) {
            // Seule la partie visible est lue : le chauffeur vise ce qu'il voit.
            const W = v.videoWidth, H = v.videoHeight, k = v.clientWidth / Math.max(1, v.clientHeight), w = Math.min(W, H * k), h = Math.min(H, W / k);
            c.width = w; c.height = h;
            c.getContext("2d", { willReadFrequently: true })?.drawImage(v, (W - w) / 2, (H - h) / 2, w, h, 0, 0, w, h);
            const codes = await lire(c).catch(() => []);
            if (vivant) surLecture.current(codes);
          }
          await new Promise((z) => setTimeout(z, 150));
        }
      } catch (e) {
        if (!vivant) return;
        const n = e instanceof Error ? e.name : "";
        setCamera(n === "NotAllowedError" ? "La caméra est bloquée. Autorise-la dans les réglages du téléphone pour ce site, puis rouvre le scan." : n === "NotFoundError" ? "Aucune caméra trouvée." : "La caméra ne démarre pas. Ferme les autres applications qui l'utilisent, puis réessaie.");
      }
    })();
    return () => { vivant = false; flux?.getTracks().forEach((t) => t.stop()); };
  }, []);
  useEffect(() => () => { son.current?.close().catch(() => {}); }, []);

  const numeros = tournee.stops.flatMap((s, i) => s.p.map(([, ref]) => ({ i, ref })));
  const manque = numeros.filter((x) => !charges.includes(x.ref));
  const client = res && "arret" in res ? tournee.clients[res.client] : null;

  return (
    <div role="dialog" aria-modal="true" aria-label="Scanner les colis" className="fixed inset-0 z-[300] flex flex-col bg-white pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]">
      <div className="flex items-center justify-between px-4 py-3">
        <h2 className="text-lg font-extrabold text-zinc-900">Scanner les colis</h2>
        <button type="button" onClick={onFermer} className="rounded-xl border border-zinc-300 px-4 py-2.5 font-bold text-zinc-800">Fermer</button>
      </div>
      <div className="relative mx-4 h-[30dvh] shrink-0 overflow-hidden rounded-2xl bg-zinc-900">
        <video ref={video} playsInline muted className="h-full w-full object-cover" />
        {camera === "ok" ? <i className="absolute left-[8%] right-[8%] top-1/2 h-0.5 bg-red-500" />
          : <p className="absolute inset-0 flex items-center justify-center p-6 text-center font-semibold text-white" role="status">{camera === "attente" ? "Ouverture de la caméra…" : camera}</p>}
      </div>
      <div aria-live="assertive" className="m-4 flex min-h-0 flex-1 flex-col justify-center overflow-y-auto rounded-2xl p-5" style={client ? { background: client.col, color: client.txt } : { background: "#eef1f4", color: "#18181b" }}>
        {!res ? <><p className="text-xl font-extrabold">Vise le code-barres du colis</p><p className="mt-1">Son numéro dans la tournée s&apos;affiche ici.</p></>
          : "inconnu" in res ? <><p className="text-xl font-extrabold">Ce colis n&apos;est pas dans la tournée</p><p className="mt-1 [overflow-wrap:anywhere]">Numéro lu : {res.inconnu}</p></>
          : <><p className="text-[min(34vw,150px)] font-black leading-none tabular-nums">{res.arret + 1}</p><p className="mt-1 text-2xl font-extrabold">{client?.nom}</p><p className="[overflow-wrap:anywhere]">{tournee.stops[res.arret].a}</p>{tournee.stops[res.arret].p.length > 1 && <p className="font-bold">{tournee.stops[res.arret].p.length} colis à cette adresse</p>}</>}
      </div>
      <form className="flex gap-2 px-4" onSubmit={(e) => { e.preventDefault(); if (saisie.trim()) lu([saisie.trim()], true); setSaisie(""); }}>
        <input value={saisie} onChange={(e) => setSaisie(e.target.value)} placeholder="Ou tape le numéro du colis" aria-label="Numéro du colis" autoComplete="off" autoCapitalize="characters" className="min-w-0 flex-1 rounded-xl border border-zinc-300 px-3 py-3 text-base text-zinc-900" />
        <button className="rounded-xl bg-zinc-900 px-4 font-bold text-white">Chercher</button>
      </form>
      <p className="max-h-20 overflow-y-auto px-4 py-3 text-sm text-zinc-700">
        <b>{numeros.length - manque.length} colis scannés sur {numeros.length}.</b>
        {manque.length > 0 && manque.length <= 12 && <> Il manque {manque.map((x) => `n° ${x.i + 1} (${x.ref})`).join(", ")}.</>}
      </p>
    </div>
  );
}
