"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { registerOrganization } from "@/lib/actions";
import { PASSWORD_MIN_LENGTH, checkPasswordRules } from "@/lib/password-rules";
import { genererPhraseDePasse, solidite } from "@/lib/passphrase";
import { TRIAL_DURATION_DAYS } from "@/lib/plans";
import { Truck, ArrowLeft, ArrowRight, ShieldCheck, Mail, Lock, Building, User, Eye, EyeOff, Wand2 } from "lucide-react";

export default function RegisterPage() {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  // La politique de mot de passe est appliquee par le serveur. L'afficher ici
  // evite au client de decouvrir la regle en echouant : c'est la premiere page
  // qu'il voit du produit.
  const [password, setPassword] = useState("");
  const [identity, setIdentity] = useState({ email: "", firstName: "", lastName: "", companyName: "" });
  const passwordCheck = password.length > 0 ? checkPasswordRules(password, identity) : null;
  // Une phrase de passe proposee doit pouvoir etre LUE : sinon personne ne la
  // note, et le premier echec de connexion suit.
  const [visible, setVisible] = useState(false);
  const [propose, setPropose] = useState(false);
  const force = solidite(password);

  const proposer = () => {
    try {
      setPassword(genererPhraseDePasse());
      setVisible(true);
      setPropose(true);
      setError(null);
    } catch {
      setError("Votre navigateur ne permet pas de générer une phrase de passe sûre. Saisissez-la vous-même.");
    }
  };

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    const formData = new FormData(e.currentTarget);

    startTransition(async () => {
      const result = await registerOrganization(formData);
      if (result.success) {
        router.push("/login?registered=true");
      } else {
        setError(result.error);
      }
    });
  };

  return (
    <div className="min-h-screen bg-[#030712] text-zinc-50 flex font-sans">
      
      <div className="w-full lg:w-1/2 flex flex-col justify-center px-8 sm:px-16 lg:px-24 relative">
         <Link href="/" className="absolute top-6 left-6 md:top-8 md:left-8 flex items-center gap-2 text-zinc-400 hover:text-white transition-colors text-sm font-medium">
            <ArrowLeft className="w-4 h-4" /> Retour à l'accueil
         </Link>
         <div className="max-w-md w-full mx-auto mt-12 md:mt-0">
            {/* Logo */}
            <div className="flex items-center gap-2 mb-12 w-fit">
               <div className="w-8 h-8 bg-gradient-to-br from-indigo-500 to-red-500 rounded-lg shadow-sm flex items-center justify-center">
                  <Truck className="w-4 h-4 text-white" />
               </div>
               <span className="text-xl font-extrabold tracking-tight text-white">PGM</span>
            </div>

            <h1 className="text-3xl font-bold tracking-tight text-white mb-2">Créer votre espace</h1>
            <p className="text-zinc-400 mb-8 leading-relaxed">
               L'ERP d'excellence pour la livraison du dernier kilomètre. {TRIAL_DURATION_DAYS} jours d'essai, sans carte de crédit, sans engagement.
            </p>

            <form onSubmit={handleSubmit} className="space-y-5">
               {error && (
                 <div className="p-4 bg-red-500/10 border border-red-500/20 text-red-500 text-sm font-medium rounded-xl flex items-start gap-3">
                    <ShieldAlert className="w-5 h-5 shrink-0" />
                    <span>{error}</span>
                 </div>
               )}

               <div className="space-y-2">
                  <label className="text-sm font-medium text-zinc-300">Nom de l'entreprise</label>
                  <div className="relative">
                     <Building className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
                     <input required name="companyName" type="text" placeholder="Transports Dupont"
                            onChange={(e) => setIdentity((v) => ({ ...v, companyName: e.target.value }))} 
                            className="w-full bg-zinc-900 border border-zinc-800 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 text-white rounded-xl h-12 pl-10 pr-4 transition-colors placeholder:text-zinc-600 outline-none" />
                  </div>
               </div>

               <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                     <label className="text-sm font-medium text-zinc-300">Prénom Administrateur</label>
                     <div className="relative">
                        <User className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
                        <input required name="adminFirstName" type="text" placeholder="Jean"
                               onChange={(e) => setIdentity((v) => ({ ...v, firstName: e.target.value }))} 
                               className="w-full bg-zinc-900 border border-zinc-800 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 text-white rounded-xl h-12 pl-10 pr-4 transition-colors placeholder:text-zinc-600 outline-none" />
                     </div>
                  </div>
                  <div className="space-y-2">
                     <label className="text-sm font-medium text-zinc-300">Nom</label>
                     <input required name="adminLastName" type="text" placeholder="Dupont"
                               onChange={(e) => setIdentity((v) => ({ ...v, lastName: e.target.value }))} 
                            className="w-full bg-zinc-900 border border-zinc-800 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 text-white rounded-xl h-12 px-4 transition-colors placeholder:text-zinc-600 outline-none" />
                  </div>
               </div>

               <div className="space-y-2">
                  <label className="text-sm font-medium text-zinc-300">Courriel Professionnel</label>
                  <div className="relative">
                     <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
                     <input required name="email" type="email" placeholder="jean@transports-dupont.fr"
                            onChange={(e) => setIdentity((v) => ({ ...v, email: e.target.value }))} 
                            className="w-full bg-zinc-900 border border-zinc-800 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 text-white rounded-xl h-12 pl-10 pr-4 transition-colors placeholder:text-zinc-600 outline-none" />
                  </div>
               </div>

               <div className="space-y-2">
                  <div className="flex items-baseline justify-between gap-3">
                    <label className="text-sm font-medium text-zinc-300">Mot de passe robuste</label>
                    <button
                      type="button"
                      onClick={proposer}
                      className="flex items-center gap-1.5 text-xs font-semibold text-indigo-400 hover:text-indigo-300 transition-colors"
                    >
                      <Wand2 className="w-3.5 h-3.5" /> Proposer une phrase de passe
                    </button>
                  </div>
                  <div className="relative">
                     <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
                     <input required name="password" type={visible ? "text" : "password"} placeholder="••••••••"
                            minLength={PASSWORD_MIN_LENGTH}
                            value={password}
                            onChange={(e) => { setPassword(e.target.value); setPropose(false); }}
                            autoComplete="new-password"
                            aria-describedby="regles-mdp"
                            className="w-full bg-zinc-900 border border-zinc-800 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 text-white rounded-xl h-12 pl-10 pr-11 transition-colors placeholder:text-zinc-600 outline-none font-mono text-[13px]" />
                     <button
                       type="button"
                       onClick={() => setVisible((v) => !v)}
                       aria-label={visible ? "Masquer le mot de passe" : "Afficher le mot de passe"}
                       className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300 transition-colors"
                     >
                       {visible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                     </button>
                  </div>

                  {/* Quatre segments : on montre ou on en est AVANT d'envoyer. */}
                  {password.length > 0 && (
                    <div className="flex items-center gap-2">
                      <div className="flex gap-1 flex-1">
                        {[0, 1, 2, 3].map((i) => (
                          <span
                            key={i}
                            className={`h-1 flex-1 rounded-full transition-colors ${
                              i < force.niveau
                                ? force.ton === "vert"
                                  ? "bg-emerald-500"
                                  : force.ton === "ambre"
                                    ? "bg-amber-400"
                                    : force.ton === "orange"
                                      ? "bg-orange-500"
                                      : "bg-rose-500"
                                : "bg-zinc-800"
                            }`}
                          />
                        ))}
                      </div>
                      <span className="text-[11px] font-medium text-zinc-400 w-20 text-right">{force.label}</span>
                    </div>
                  )}

                  {propose && (
                    <p className="text-xs text-emerald-400 leading-relaxed">
                      Phrase de passe générée au hasard : notez-la maintenant, elle ne sera plus
                      affichée. Elle n&apos;a jamais pu fuiter, puisqu&apos;elle vient d&apos;être créée.
                    </p>
                  )}
                  <p id="regles-mdp" className={`text-xs leading-relaxed ${
                    passwordCheck === null ? "text-zinc-500" : passwordCheck.ok ? "text-emerald-400" : "text-amber-400"
                  }`}>
                    {passwordCheck === null
                      ? `${PASSWORD_MIN_LENGTH} caractères minimum, et ni votre nom ni votre adresse e-mail.`
                      : passwordCheck.ok
                        ? "Ce mot de passe convient."
                        : passwordCheck.error}
                  </p>
                  <p className="text-xs text-zinc-600 leading-relaxed">
                    Les mots de passe apparus dans une fuite de données connue sont refusés,
                    même s&apos;ils respectent ces règles.
                  </p>
               </div>

               <label className="flex items-start gap-3 text-xs text-zinc-400 leading-relaxed cursor-pointer">
                  <input required name="acceptCgv" type="checkbox"
                         className="mt-0.5 h-4 w-4 shrink-0 rounded border-zinc-700 bg-zinc-900 accent-indigo-500" />
                  <span>
                    J&apos;accepte les{" "}
                    <Link href="/cgv" target="_blank" className="text-indigo-400 hover:text-indigo-300 underline underline-offset-2">
                      conditions générales
                    </Link>{" "}
                    et la{" "}
                    <Link href="/confidentialite" target="_blank" className="text-indigo-400 hover:text-indigo-300 underline underline-offset-2">
                      politique de confidentialité
                    </Link>.
                  </span>
               </label>

               <button type="submit" disabled={isPending} 
                       className="w-full h-12 bg-indigo-500 hover:bg-indigo-600 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold rounded-xl transition-colors shadow-lg shadow-indigo-500/20 flex items-center justify-center gap-2 mt-4">
                  {isPending ? "Création de la base de données..." : "Démarrer l'essai"} <ArrowRight className="w-4 h-4" />
               </button>

               <p className="text-center text-sm text-zinc-500 mt-6">
                 Vous avez déjà un espace B2B ? <Link href="/login" className="text-indigo-400 hover:text-indigo-300 font-medium transition-colors">Connectez-vous</Link>.
               </p>
            </form>
         </div>
      </div>

      {/* Right Panel: Value Proposition Cover */}
      <div className="hidden lg:flex flex-1 relative bg-zinc-900 border-l border-white/5 overflow-hidden items-center justify-center">
         {/* Background Effects */}
         <div className="absolute inset-0 bg-gradient-to-br from-zinc-900 via-black to-zinc-900 z-0" />
         <div className="absolute top-1/4 right-1/4 w-96 h-96 bg-indigo-500/10 blur-[100px] rounded-full" />
         <div className="absolute bottom-1/4 left-1/4 w-96 h-96 bg-emerald-500/10 blur-[100px] rounded-full" />
         
         {/* Content overlay */}
         <div className="relative z-10 max-w-lg px-12">
            <ShieldCheck className="w-16 h-16 text-emerald-500 mb-8 drop-shadow-[0_0_15px_rgba(16,185,129,0.3)]" />
            <h2 className="text-4xl font-bold text-white mb-6 leading-tight">
               L'écosystème où chaque kilomètre parcouru génère un centime d'intelligence.
               <span className="text-indigo-500">.</span>
            </h2>
            
            <div className="space-y-6 mt-12">
               <div className="flex gap-4">
                  <div className="w-8 h-8 rounded-full bg-white/10 border border-white/10 flex items-center justify-center shrink-0">
                     <span className="text-sm font-bold text-zinc-300">1</span>
                  </div>
                  <div>
                     <h4 className="font-bold text-zinc-200">Cloisonnement strict des données</h4>
                     <p className="text-sm text-zinc-500 mt-1 leading-relaxed">Chaque requête est filtrée par organisation, et des tests automatisés vérifient à chaque mise en ligne qu'aucun espace ne peut en lire un autre. Vos marges restent les vôtres.</p>
                  </div>
               </div>
               
               <div className="flex gap-4">
                  <div className="w-8 h-8 rounded-full bg-white/10 border border-white/10 flex items-center justify-center shrink-0">
                     <span className="text-sm font-bold text-zinc-300">2</span>
                  </div>
                  <div>
                     <h4 className="font-bold text-zinc-200">Vous payez vos véhicules actifs</h4>
                     <p className="text-sm text-zinc-500 mt-1 leading-relaxed">29 € jusqu'au 5e véhicule, 22 € du 6e au 15e, 16 € ensuite. Un véhicule qui sort de la flotte sort de la facture, et un véhicule de plus ne change jamais le prix des précédents.</p>
                  </div>
               </div>
            </div>
         </div>
         
         {/* Decorative Grid Overlay */}
         <div className="absolute inset-0 bg-[url('https://grainy-gradients.vercel.app/noise.svg')] opacity-[0.015] mix-blend-overlay z-0" />
      </div>
    </div>
  );
}

function ShieldAlert(props: any) {
  return (
    <svg {...props} xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}
