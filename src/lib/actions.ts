/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unused-vars */
"use server";

import prisma from "@/lib/prisma";
import { assertStrongPassword } from "@/lib/password";
import { TRIAL_DURATION_DAYS } from "@/lib/plans";
import { normalizeWorker } from "@/lib/worker";
import { clearFailedAttempts } from "@/lib/login-throttle";
import { driverCostFor, computeRunRevenue, deriveDeliveredPackages } from "@/lib/finance";
import { allocateFuelCost } from "@/lib/fuel-allocation";
import { fuelRateFor } from "@/lib/fuel-rate-db";
import { countWorkingDays } from "@/lib/calendar";
import { computeLeaveBalance, leaveEventsFilter } from "@/lib/leave";
import { hrSettingsFor } from "@/lib/hr-settings";
import { randomBytes } from "crypto";
import { blockingMessage, kmNonConfirmes } from "@/lib/run-validation";
import { periodeAbsenceRefusee, finEffective, estNonTravaille } from "@/lib/absence";
import { logAppError } from "@/lib/observability";
import { LEGAL_LAST_UPDATED } from "@/lib/legal";
import { requireSession, requireDirection, requireRole, requireOwner, requireFeature, assertTrialQuota, etatQuotaVehicules, assertCanOperateRun, resolveSessionDriver, assertBelongsToOrg, getMasterOrgId } from "@/lib/authz"; // fix P0-05/P0-07 + SA-C1
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import bcrypt from "bcryptjs";
import { sendWelcomeEmail } from "@/lib/emails";

/**
 * Server Action: SaaS B2B Client Registration
 */
export async function registerOrganization(formData: FormData) {
  try {
    const companyName = formData.get("companyName") as string;
    const adminFirstName = formData.get("adminFirstName") as string;
    const adminLastName = formData.get("adminLastName") as string;
    const email = formData.get("email") as string;
    const password = formData.get("password") as string;

    if (!companyName || !adminFirstName || !adminLastName || !email || !password) {
      throw new Error("Veuillez remplir tous les champs.");
    }

    // L'acceptation des CGV est verifiee cote serveur : une case cochee dans le
    // navigateur ne prouve rien, et le bareme au vehicule y est contractuel.
    if (formData.get("acceptCgv") !== "on") {
      throw new Error("Vous devez accepter les conditions générales pour créer votre espace.");
    }

    // isolation-ok : unicite de l'identifiant a l'inscription, avant toute session.
    // L'adresse est unique sur toute la table : la verification ne PEUT pas etre
    // restreinte a un espace, sinon deux espaces accepteraient le meme identifiant
    // et la connexion deviendrait ambigue.
    const existingUser = await prisma.user.findUnique({ where: { email } });
    if (existingUser) throw new Error("Cet email est déjà utilisé sur la plateforme.");

    // Politique de mot de passe (12 car. mini + controle des fuites connues).
    await assertStrongPassword(password, { email, firstName: adminFirstName, lastName: adminLastName, companyName });

    // Date de fin d'essai posee explicitement a l'inscription : un essai sans terme
    // est un abonnement gratuit a vie. Le repli created_at + 7 j reste en place dans
    // lib/plans.ts pour les organisations creees avant cette regle.
    const trialEndsAt = new Date(Date.now() + TRIAL_DURATION_DAYS * 24 * 60 * 60 * 1000);

    const organization = await prisma.organization.create({
      data: {
        name: companyName,
        subscription_plan: 'starter', // fix R2 : défaut sain (le webhook élèvera le palier après paiement)
        subscription_status: 'trialing',
        settings_json: {
          trial_ends_at: trialEndsAt.toISOString(),
          // Trace de l'acceptation : sans date ni version, un consentement ne
          // vaut rien le jour ou il est conteste.
          cgv_accepted_at: new Date().toISOString(),
          cgv_version: LEGAL_LAST_UPDATED,
        }
      }
    });

    const hashedPassword = await bcrypt.hash(password, 10);
    const orgAdmin = await prisma.user.create({
      data: {
        email,
        password_hash: hashedPassword,
        first_name: adminFirstName,
        last_name: adminLastName,
        role: "owner",
        organization_id: organization.id
      }
    });

    // Message de bienvenue.
    //
    // IL EST ATTENDU, PAS LANCE EN ARRIERE-PLAN. C'est la correction du
    // 24/12/2026, et la cause d'une panne restee invisible pendant des mois :
    // l'appel etait lance sans await, pour << ne pas bloquer la creation du
    // compte >>. Sur Vercel, l'instance qui sert une action serveur est GELEE
    // des que la reponse part. La promesse flottante n'avait jamais le temps
    // d'atteindre Resend : aucun message envoye, aucune erreur journalisee,
    // rien dans le tableau de bord Resend. Une panne parfaitement muette.
    //
    // La preuve etait dans le code : tous les autres envois du projet sont
    // attendus, et tous arrivent. Celui-ci etait le seul a ne pas l'etre, et le
    // seul a ne jamais partir.
    //
    // Attendre coute environ trois dixiemes de seconde a l'inscription. Ne pas
    // attendre coutait le message de bienvenue de chaque client.
    try {
      await sendWelcomeEmail(email, adminFirstName, companyName);
    } catch (e: unknown) {
      // sendWelcomeEmail intercepte deja ses propres erreurs ; ce filet ne sert
      // qu'a garantir qu'une inscription ne peut jamais echouer a cause d'un
      // e-mail.
      await logAppError({
        organizationId: organization.id,
        message: `Message de bienvenue non envoyé : ${e instanceof Error ? e.message : String(e)}`,
        route: "/register",
        origin: "server",
      });
    }

    return { success: true };
  } catch (error: any) {
    console.error("Erreur registerOrganization:", error);
    return { success: false, error: error.message || "Erreur de création." };
  }
}

/**
 * Server Action: Super-Admin toggle organization status
 */
export async function toggleSaaSClientStatus(formData: FormData) {
  try {
    // fix SA-M2 : page Super Admin owner-only -> action owner-only (avant : requireDirection = admin OU owner)
    await requireOwner();
    const session = await getServerSession(authOptions);
    const orgId = session?.user?.organization_id;
    if (!orgId) throw new Error("Non autorisé.");

    // Security check: Must be Super Admin (Master Org)
    // fix SA-C1 : source autoritaire de l'org maîtresse (MASTER_ORG_ID, sinon la plus ancienne)
    const masterOrgId = await getMasterOrgId();
    if (masterOrgId !== orgId) {
      throw new Error("Action réservée au Super Admin.");
    }

    const targetOrgId = formData.get("orgId") as string;
    const action = formData.get("action") as string; // 'suspend' or 'activate'

    if (!targetOrgId || !action) throw new Error("Paramètres manquants.");

    // fix SA-M1 : anti-auto-suspension côté serveur (l'UI seule ne suffit pas, POST forgé possible)
    if (action === 'suspend' && targetOrgId === masterOrgId) {
      return { success: false, error: "Impossible de suspendre l'organisation maîtresse." };
    }

    // fix SA-C2 : ne JAMAIS écrire 'active' en dur (= accès payant gratuit, cf. P0-02).
    // Suspension : on mémorise le statut courant dans settings_json (status_before_suspend).
    // Réactivation : on restaure ce statut s'il existe, sinon 'trialing' (jamais 'active' gratuit).
    const target = await prisma.organization.findUnique({
      where: { id: targetOrgId },
      select: { subscription_status: true, settings_json: true },
    });
    if (!target) throw new Error("Organisation introuvable.");

    // settings_json peut être une string JSON ou un objet (comme le gère le webhook / cron).
    const settings: any =
      typeof target.settings_json === 'string'
        ? JSON.parse(target.settings_json)
        : (target.settings_json as any) || {};

    let newStatus: string;
    if (action === 'suspend') {
      // Mémorise le statut courant avant de suspendre (ne pas écraser les autres clés).
      settings.status_before_suspend = target.subscription_status;
      newStatus = 'suspended';
    } else {
      // Restaure le dernier statut connu, sinon retombe sur 'trialing' (jamais 'active' en dur).
      newStatus = settings.status_before_suspend || 'trialing';
      delete settings.status_before_suspend; // nettoyage après restauration
    }

    await prisma.organization.update({
      where: { id: targetOrgId },
      data: { subscription_status: newStatus, settings_json: settings }
    });

    revalidatePath("/super-admin");
    return { success: true };
  } catch (error: any) {
    console.error("Erreur toggleSaaSClientStatus:", error);
    return { success: false, error: error.message || "Erreur de mise à jour." };
  }
}

/**
 * Server Action: Update Billing Interval (Monthly / Annual)
 */
/**
 * RETIREE le 24/12/2026.
 *
 * updateBillingInterval() etait branchee sur les deux onglets << Mensuel >> et
 * << Annuel >> de l'ecran Abonnement. Elle ne changeait aucune periodicite :
 * elle ouvrait Stripe Checkout immediatement, et sans le nombre de vehicules
 * choisi. Cliquer sur << Annuel >> pour comparer les prix envoyait donc droit a
 * la page de paiement, pour un seul vehicule.
 *
 * La periodicite est desormais un etat d'affichage dans FleetSizeChooser, et
 * seul le bouton qui annonce un paiement en declenche un.
 */

/**
 * Server Action: Create Driver & User
 */
export async function createDriver(formData: FormData) {
  try {
    await requireRole(["hr"]);
    const session = await getServerSession(authOptions);
    if (!session?.user?.organization_id) throw new Error("Non autorisé.");
    const orgId = session.user.organization_id;

    const email = formData.get("email") as string;
    const phone = formData.get("phone") as string;
    const password = formData.get("password") as string;
    let firstName = formData.get("firstName") as string;
    let lastName = formData.get("lastName") as string;
    const baseCost = Number(formData.get("cost") || 150);

    if (!email || !password) throw new Error("Email et mot de passe sont requis.");

    // Auto-generate names from email if missing
    if (!firstName || !lastName) {
      const parts = email.split('@')[0].split(/[._-]/);
      firstName = firstName || (parts[0] ? parts[0].charAt(0).toUpperCase() + parts[0].slice(1) : 'Chauffeur');
      lastName = lastName || (parts[1] ? parts[1].charAt(0).toUpperCase() + parts[1].slice(1) : 'Standard');
    }

    // Check if email is already taken
    const existingUser = await prisma.user.findUnique({ where: { email } });
    if (existingUser) throw new Error("Cet email est déjà utilisé par un autre compte.");

    await assertStrongPassword(password, { email, firstName, lastName });

    // 1. Create a User for authentication
    const hashedPassword = await bcrypt.hash(password, 10);
    const user = await prisma.user.create({
      data: {
        email,
        password_hash: hashedPassword,
        first_name: firstName,
        last_name: lastName,
        role: "driver",
        organization_id: orgId
      }
    });

    // 2. Create the associated Driver profile
    await prisma.driver.create({
      data: {
        organization_id: orgId,
        user_id: user.id, // fix R1 : lie le Driver au compte User créé (fiabilise resolveSessionDriver P0-05)
        first_name: firstName,
        last_name: lastName,
        email: email,
        phone: phone || null,
        status: "active",
        daily_base_cost: baseCost
      }
    });

    revalidatePath("/dispatch/drivers");
    revalidatePath("/dispatch/hr");
    revalidatePath("/dispatch/runs");
    revalidatePath("/dispatch/dashboard");
    return { success: true };
    
  } catch (error: any) {
    console.error("Erreur createDriver:", error);
    return { success: false, error: error.message || "Erreur lors de la création." };
  }
}

/**
 * Server Action: Create Employee (Salarié)
 */
export async function createEmployee(formData: FormData) {
  try {
    await requireRole(["hr"]);
    await requireFeature("hr");
    const session = await getServerSession(authOptions);
    if (!session?.user?.organization_id) throw new Error("Non autorisé.");
    const orgId = session.user.organization_id;

    const firstName = formData.get("firstName") as string;
    const lastName = formData.get("lastName") as string;
    const phone = formData.get("phone") as string;
    const jobTitle = formData.get("jobTitle") as string;
    const employmentTypeRaw = formData.get("employmentType") as string;
    const workerTypeRaw = (formData.get("workerType") as string) || "salarie";
    // Coherence salarie / independant imposee a l'ecriture : un independant ne peut pas
    // porter un contrat de travail (CDI, CDD...), et inversement. Sans ce garde-fou,
    // la base accumule des fiches « CDI + Independant », juridiquement impossibles et
    // qui constituent un faisceau d'indices de requalification (art. L8221-6).
    const { worker_type: workerType, employment_type: employmentType } = normalizeWorker({
      worker_type: workerTypeRaw,
      employment_type: employmentTypeRaw,
    });
    const payMode = (formData.get("payMode") as string) || "daily";
    const costPerPackage = formData.get("costPerPackage") ? parseFloat(formData.get("costPerPackage") as string) : 0;
    const hireDateStr = formData.get("hireDate") as string;
    const dailyCostStr = formData.get("dailyCost") as string;
    const monthlyCostStr = formData.get("monthlyCost") as string;
    const monthlyNetSalaryStr = formData.get("monthlyNetSalary") as string;
    const monthlyGrossSalaryStr = formData.get("monthlyGrossSalary") as string;
    
    const paidLeaveBalanceStr = formData.get("paidLeaveBalance") as string;
    const paidLeaveReferenceDateStr = formData.get("paidLeaveReferenceDate") as string;
    const justifiedAbsencesStr = formData.get("justifiedAbsences") as string;
    const unjustifiedAbsencesStr = formData.get("unjustifiedAbsences") as string;
    
    if (!firstName || !lastName || !jobTitle || !employmentType || !hireDateStr) {
       throw new Error("Tous les champs sont requis.");
    }

    const dailyCost = dailyCostStr ? Number(dailyCostStr) : 150;
    const globalMonthlyCost = monthlyCostStr ? Number(monthlyCostStr) : null;

    const monthlyNetSalary = monthlyNetSalaryStr ? Number(monthlyNetSalaryStr) : null;
    const monthlyGrossSalary = monthlyGrossSalaryStr ? Number(monthlyGrossSalaryStr) : null;

    const hireDate = new Date(hireDateStr);

    let createdEmail = null;
    let createdPassword = null;
    let userId = null;

    const customEmail = formData.get("driverEmail") as string;
    const customPassword = formData.get("driverPassword") as string;

    // Logique spécifique si c'est un Chauffeur
    if (jobTitle === "Chauffeur") {
       if (customEmail && customEmail.trim() !== "") {
          createdEmail = customEmail.trim();
          // Verify if custom email already exists
          // isolation-ok : meme raison, l'identifiant est unique sur toute la table.
          if (await prisma.user.findUnique({ where: { email: createdEmail } })) {
             throw new Error("Cet email est déjà pris. Veuillez en choisir un autre.");
          }
       } else {
          createdEmail = `${firstName.toLowerCase().replace(/[^a-z0-9]/g, '')}.${lastName.toLowerCase().replace(/[^a-z0-9]/g, '')}@chauffeur.transportos.com`;
          // Handle duplicate emails in this fallback format
          let uniqueEmail = createdEmail;
          let counter = 1;
          // isolation-ok : recherche d'un identifiant libre, unicite globale.
          while (await prisma.user.findUnique({ where: { email: uniqueEmail } })) {
             uniqueEmail = `${firstName.toLowerCase().replace(/[^a-z0-9]/g, '')}.${lastName.toLowerCase().replace(/[^a-z0-9]/g, '')}${counter}@chauffeur.transportos.com`;
             counter++;
          }
          createdEmail = uniqueEmail;
       }

       if (customPassword && customPassword.trim() !== "") {
          createdPassword = customPassword.trim();
          // Un mot de passe choisi par l'employeur doit respecter la meme politique
          // que celui choisi par l'utilisateur lui-meme.
          await assertStrongPassword(createdPassword, { email: createdEmail, firstName, lastName });
       } else {
          // Mot de passe temporaire ALÉATOIRE (à changer à la 1re connexion) — plus de secret partagé en dur.
          createdPassword = "Pgm-" + randomBytes(6).toString("hex") + "!";
       }

       const hashedPassword = await bcrypt.hash(createdPassword, 10);
       const user = await prisma.user.create({
         data: {
           email: createdEmail,
           password_hash: hashedPassword,
           first_name: firstName,
           last_name: lastName,
           role: "driver",
           organization_id: orgId
         }
       });
       userId = user.id;
    }

    // Create the generic profile in the Drivers table used for HR
    await prisma.driver.create({
      data: {
        organization_id: orgId,
        user_id: userId,
        first_name: firstName,
        last_name: lastName,
        job_title: jobTitle,
        employment_type: employmentType,
        worker_type: workerType,
        pay_mode: payMode,
        cost_per_package: costPerPackage,
        hire_date: hireDate,
        email: createdEmail,
        phone: phone || null,
        status: "active",
        daily_base_cost: dailyCost,
        hourly_cost: globalMonthlyCost,
        monthly_net_salary: monthlyNetSalary,
        monthly_gross_salary: monthlyGrossSalary,
        paid_leave_balance: paidLeaveBalanceStr ? Number(paidLeaveBalanceStr) : 0,
        paid_leave_reference_date: paidLeaveReferenceDateStr ? new Date(paidLeaveReferenceDateStr) : null,
        justified_absences: justifiedAbsencesStr ? Number(justifiedAbsencesStr) : 0,
        unjustified_absences: unjustifiedAbsencesStr ? Number(unjustifiedAbsencesStr) : 0,
      } as any // Bypass strict typescript generated schema if needed 
    });

    revalidatePath("/dispatch/hr");
    revalidatePath("/dispatch/runs");
    revalidatePath("/dispatch/drivers");
    revalidatePath("/dispatch/dashboard");
    
    if (jobTitle === "Chauffeur") {
      return { success: true, isDriver: true, email: createdEmail, password: createdPassword };
    } else {
      return { success: true, isDriver: false };
    }

  } catch (error: any) {
    console.error("Erreur createEmployee:", error);
    return { success: false, error: error.message || "Erreur lors de l'ajout du salarié." };
  }
}

/**
 * Server Action: Update Employee (Salarié)
 */
export async function updateEmployee(formData: FormData) {
  try {
    await requireRole(["hr"]);
    const session = await getServerSession(authOptions);
    if (!session?.user?.organization_id) throw new Error("Non autorisé.");
    const orgId = session.user.organization_id;

    const driverId = formData.get("driverId") as string;
    const firstName = formData.get("firstName") as string;
    const lastName = formData.get("lastName") as string;
    const phone = formData.get("phone") as string;
    const email = formData.get("email") as string; // Optional custom email update for Driver profile
    const jobTitle = formData.get("jobTitle") as string;
    const employmentTypeRaw = formData.get("employmentType") as string;
    const workerTypeRaw = (formData.get("workerType") as string) || "salarie";
    // Coherence salarie / independant imposee a l'ecriture : un independant ne peut pas
    // porter un contrat de travail (CDI, CDD...), et inversement. Sans ce garde-fou,
    // la base accumule des fiches « CDI + Independant », juridiquement impossibles et
    // qui constituent un faisceau d'indices de requalification (art. L8221-6).
    const { worker_type: workerType, employment_type: employmentType } = normalizeWorker({
      worker_type: workerTypeRaw,
      employment_type: employmentTypeRaw,
    });
    const payMode = (formData.get("payMode") as string) || "daily";
    const costPerPackage = formData.get("costPerPackage") ? parseFloat(formData.get("costPerPackage") as string) : 0;
    const dailyCostEdit = formData.get("dailyCost") ? parseFloat(formData.get("dailyCost") as string) : null;
    // Garde-fou : un cout JOURNALIER a quatre chiffres est, en pratique, un montant
    // MENSUEL saisi dans le mauvais champ — ce qui multiplie par ~25 la masse salariale
    // et fait basculer toute la marge. Le formulaire deduit desormais le journalier du
    // mensuel ; ce controle protege les autres appelants.
    if (dailyCostEdit !== null && dailyCostEdit > 1000) {
      throw new Error(
        `Coût journalier de ${dailyCostEdit} € : c'est vraisemblablement un montant mensuel. Saisissez le coût global mensuel, le journalier en sera déduit.`
      );
    }
    const hireDateStr = formData.get("hireDate") as string;
    
    const paidLeaveBalanceStr = formData.get("paidLeaveBalance") as string;
    const paidLeaveReferenceDateStr = formData.get("paidLeaveReferenceDate") as string;
    const justifiedAbsencesStr = formData.get("justifiedAbsences") as string;
    const unjustifiedAbsencesStr = formData.get("unjustifiedAbsences") as string;
    
    const status = formData.get("status") as string || "active";
    const departureDateStr = formData.get("departureDate") as string;
    const departureReason = formData.get("departureReason") as string;
    const departureComments = formData.get("departureComments") as string;

    if (!driverId || !firstName || !lastName || !jobTitle || !employmentType || !hireDateStr) {
       throw new Error("Tous les champs obligatoires doivent être remplis.");
    }

    const hireDate = new Date(hireDateStr);
    const departureDate = departureDateStr ? new Date(departureDateStr) : null;

    // Fetch existing driver to find linked user
    const existingDriver = await prisma.driver.findFirst({
       where: { id: driverId, organization_id: orgId }
    });

    if (!existingDriver) throw new Error("Salarié introuvable.");

    let newEmail = email ? email.trim() : null;

    await prisma.$transaction(async (tx) => {
       // Update User if it exists and email has changed
       if (existingDriver.user_id && newEmail && newEmail !== existingDriver.email) {
          // Check if new email already explicitly taken by someone else
          const emailCheck = await tx.user.findFirst({
             where: { email: newEmail, id: { not: existingDriver.user_id } }
          });
          if (emailCheck) {
             throw new Error("Cet email est déjà utilisé par un autre compte utilisateur.");
          }
          await tx.user.update({
             where: { id: existingDriver.user_id },
             data: {
                first_name: firstName,
                last_name: lastName,
                email: newEmail
             }
          });
       } else if (existingDriver.user_id) {
          // Just update names
          await tx.user.update({
             where: { id: existingDriver.user_id },
             data: {
                first_name: firstName,
                last_name: lastName,
             }
          });
       }

       // Update Driver
       await tx.driver.update({
          where: { id: driverId },
          data: {
             first_name: firstName,
             last_name: lastName,
             email: newEmail || null,
             phone: phone || null,
             job_title: jobTitle,
             employment_type: employmentType,
             worker_type: workerType,
             pay_mode: payMode,
             cost_per_package: costPerPackage,
             daily_base_cost: (payMode === "daily" && dailyCostEdit !== null) ? dailyCostEdit : undefined,
             hourly_cost: (payMode === "daily" && dailyCostEdit !== null) ? dailyCostEdit * 25.33 : undefined,
             hire_date: hireDate,
             paid_leave_balance: paidLeaveBalanceStr ? Number(paidLeaveBalanceStr) : 0,
             paid_leave_reference_date: paidLeaveReferenceDateStr ? new Date(paidLeaveReferenceDateStr) : null,
             justified_absences: justifiedAbsencesStr ? Number(justifiedAbsencesStr) : 0,
             unjustified_absences: unjustifiedAbsencesStr ? Number(unjustifiedAbsencesStr) : 0,
             status: status,
             departure_date: departureDate,
             departure_reason: departureReason || null,
             departure_comments: departureComments || null,
          } as any
       });
    });

    revalidatePath("/dispatch/hr");
    revalidatePath("/dispatch/runs");
    revalidatePath("/dispatch/drivers");
    revalidatePath("/dispatch/dashboard");
    
    return { success: true };
  } catch (error: any) {
    console.error("Erreur updateEmployee:", error);
    return { success: false, error: error.message || "Erreur lors de la mise à jour." };
  }
}

/**
 * Server Action: Create Admin/HR/Dispatch User
 */
export async function createAdminUser(formData: FormData) {
  try {
    await requireDirection();
    const session = await getServerSession(authOptions);
    if (!session?.user?.organization_id) throw new Error("Non autorisé.");
    const orgId = session.user.organization_id;

    const firstName = formData.get("firstName") as string;
    const lastName = formData.get("lastName") as string;
    const role = formData.get("role") as string; // admin, dispatcher, hr

    const email = formData.get("email") as string;
    const password = formData.get("password") as string;

    if (!firstName || !lastName || !role || !email || !password) {
      throw new Error("Veuillez remplir les champs obligatoires.");
    }
    const ALLOWED_ROLES = ["admin", "dispatcher", "hr", "finance"];
    if (!ALLOWED_ROLES.includes(role)) {
      throw new Error("Rôle non autorisé.");
    }

    await assertStrongPassword(password, { email, firstName, lastName });

    const hashedPassword = await bcrypt.hash(password, 10);

    const newUser = await prisma.user.create({
      data: {
        organization_id: orgId,
        email: email.trim(),
        password_hash: hashedPassword,
        first_name: firstName,
        last_name: lastName,
        role: role,
        status: "active"
      }
    });

    revalidatePath("/dispatch/settings");
    
    return { 
      success: true, 
      email: email.trim(), 
      password: password 
    };
  } catch (error: any) {
    console.error("Erreur createAdminUser:", error);
    // Generic duplicate check
    if (error.code === 'P2002') {
       return { success: false, error: "Un utilisateur avec ce nom/email existe déjà." };
    }
    return { success: false, error: error.message || "Erreur lors de la création de l'utilisateur." };
  }
}

/**
 * Server Action: Delete Admin/HR/Dispatch User
 */
export async function deleteAdminUser(userId: string) {
  try {
    await requireDirection();
    const session = await getServerSession(authOptions);
    if (!session?.user?.organization_id) throw new Error("Non autorisé.");
    const orgId = session.user.organization_id;

    if (session.user.id === userId) {
       throw new Error("Vous ne pouvez pas supprimer votre propre compte.");
    }

    const targetUser = await prisma.user.findFirst({
       where: { id: userId, organization_id: orgId }
    });

    if (!targetUser) throw new Error("Utilisateur introuvable.");

    await prisma.user.delete({
       where: { id: userId }
    });

    revalidatePath("/dispatch/settings");
    return { success: true };
  } catch (error: any) {
    console.error("Erreur deleteAdminUser:", error);
    return { success: false, error: error.message || "Erreur lors de la suppression." };
  }
}

/**
 * Server Action: Update Admin/HR/Dispatch User Password
 */
export async function updateAdminUserPassword(userId: string, newPasswordStr: string) {
  try {
    await requireDirection();
    const session = await getServerSession(authOptions);
    if (!session?.user?.organization_id) throw new Error("Non autorisé.");
    const orgId = session.user.organization_id;

    if (!userId || !newPasswordStr || newPasswordStr.trim() === "") {
       throw new Error("Mot de passe invalide.");
    }

    const targetUser = await prisma.user.findFirst({
       where: { id: userId, organization_id: orgId }
    });

    if (!targetUser) throw new Error("Utilisateur introuvable.");

    await assertStrongPassword(newPasswordStr, {
      email: targetUser.email,
      firstName: targetUser.first_name,
      lastName: targetUser.last_name,
    });

    const hashedPassword = await bcrypt.hash(newPasswordStr, 10);

    await prisma.user.update({
       where: { id: userId },
       data: { password_hash: hashedPassword }
    });

    return { success: true };
  } catch (error: any) {
    console.error("Erreur updateAdminUserPassword:", error);
    return { success: false, error: error.message || "Erreur lors de la modification du mot de passe." };
  }
}

/**
 * Server Action: Delete Driver
 */
export async function deleteDriver(driverId: string) {
  try {
    await requireDirection();
    const session = await getServerSession(authOptions);
    if (!session?.user?.organization_id) throw new Error("Non autorisé.");
    const orgId = session.user.organization_id;

    // Fetch the driver to ensure it belongs to the org, and to get user_id
    const driver = await prisma.driver.findFirst({
       where: { id: driverId, organization_id: orgId }
    });

    if (!driver) {
       throw new Error("Chauffeur introuvable.");
    }

    // Delete in transaction
    await prisma.$transaction(async (tx) => {
       // Explicitly delete related records to bypass referential integrity Restrict
       // This allows wiping out fake accounts and all their simulated data
       await tx.eventsLog.deleteMany({ where: { driver_id: driverId } });
       await tx.incident.deleteMany({ where: { driver_id: driverId } });
       await tx.financialEntry.deleteMany({ where: { driver_id: driverId } });
       await tx.hrEvent.deleteMany({ where: { driver_id: driverId } });
       await tx.hrDocument.deleteMany({ where: { driver_id: driverId } });
       
       // Daily runs must be deleted, but because FuelLogs and FinancialEntries 
       // point to them with SetNull, we can safely delete Many runs directly.
       await tx.dailyRun.deleteMany({ where: { driver_id: driverId } });

       // Delete the driver profile
       await tx.driver.delete({
          where: { id: driverId }
       });
       
       // If there's an associated User account, delete it too
       if (driver.user_id) {
          await tx.user.delete({
             where: { id: driver.user_id }
          });
       }
    });

    revalidatePath("/dispatch/runs");
    revalidatePath("/dispatch/hr");
    revalidatePath("/dispatch/drivers");
    revalidatePath("/dispatch/dashboard");
    
    return { success: true };
  } catch (error: any) {
    console.error("Erreur deleteDriver:", error);
    return { success: false, error: error.message || "Erreur lors de la suppression du chauffeur." };
  }
}

/**
 * Server Action: Update Driver Net Salary (HR)
 */
export async function updateDriverNetSalary(formData: FormData) {
  try {
    await requireDirection();
    const session = await getServerSession(authOptions);
    if (!session?.user?.organization_id) throw new Error("Non autorisé.");
    const orgId = session.user.organization_id;

    const driverId = formData.get("driverId") as string;
    const netSalaryStr = formData.get("netSalary") as string;
    const grossSalaryStr = formData.get("grossSalary") as string;

    if (!driverId) throw new Error("ID du chauffeur manquant.");

    // If empty string, set to null to fallback to auto-estimation
    const netSalary = (netSalaryStr && netSalaryStr.trim() !== "") ? Number(netSalaryStr) : null;
    const grossSalary = (grossSalaryStr && grossSalaryStr.trim() !== "") ? Number(grossSalaryStr) : null;

    if (netSalary !== null && (isNaN(netSalary) || netSalary < 0)) {
       throw new Error("Salaire net invalide.");
    }
    if (grossSalary !== null && (isNaN(grossSalary) || grossSalary < 0)) {
       throw new Error("Salaire brut invalide.");
    }
    // Un brut inferieur au net est impossible : c'est une inversion de saisie,
    // et elle fausserait toutes les retenues du salarie concerne.
    if (grossSalary !== null && netSalary !== null && grossSalary < netSalary) {
       throw new Error("Le salaire brut ne peut pas être inférieur au net : les deux montants semblent inversés.");
    }

    await prisma.driver.update({
       where: { id: driverId, organization_id: orgId },
       data: {
         monthly_net_salary: netSalary,
         // Le champ n'est ecrit que s'il est present : une modale qui ne
         // l'affiche pas ne doit pas l'effacer en silence.
         ...(formData.has("grossSalary") ? { monthly_gross_salary: grossSalary } : {}),
       } as any
    });

    revalidatePath("/dispatch/hr");
    revalidatePath("/dispatch/dashboard");
    return { success: true };
  } catch (error: any) {
    console.error("Erreur updateDriverNetSalary:", error);
    return { success: false, error: error.message || "Erreur lors de la mise à jour." };
  }
}

/**
 * Server Action: Update Driver Global Cost (HR)
 */
export async function updateDriverGlobalCost(formData: FormData) {
  try {
    await requireDirection();
    const session = await getServerSession(authOptions);
    if (!session?.user?.organization_id) throw new Error("Non autorisé.");
    const orgId = session.user.organization_id;

    const driverId = formData.get("driverId") as string;
    const globalCostStr = formData.get("globalCost") as string;
    
    if (!driverId || !globalCostStr) throw new Error("Données manquantes.");

    const globalCost = Number(globalCostStr);
    if (isNaN(globalCost) || globalCost < 0) {
       throw new Error("Coût global invalide.");
    }

    // Convert back to daily base cost based on the 25.33 ratio
    const newDailyCost = globalCost / 25.33;

    await prisma.driver.update({
       where: { id: driverId, organization_id: orgId },
       data: { 
          daily_base_cost: newDailyCost,
          hourly_cost: globalCost // We use the unused hourly_cost field to store the EXACT monthly global cost inputted by the user to avoid 9-cents rounding errors
       } as any
    });

    revalidatePath("/dispatch/hr");
    revalidatePath("/dispatch/dashboard"); // Since cost impacts dash
    revalidatePath("/dispatch/runs");
    return { success: true };
  } catch (error: any) {
    console.error("Erreur updateDriverGlobalCost:", error);
    return { success: false, error: error.message || "Erreur lors de la mise à jour." };
  }
}

/**
 * Server Action: Update Driver Bonus Amount (HR)
 */
export async function updateDriverBonusAmount(formData: FormData) {
  try {
    await requireDirection();
    const session = await getServerSession(authOptions);
    if (!session?.user?.organization_id) throw new Error("Non autorisé.");
    const orgId = session.user.organization_id;

    const driverId = formData.get("driverId") as string;
    const amountStr = formData.get("amount") as string;
    
    if (!driverId || !amountStr) throw new Error("Données manquantes.");

    const base_bonus_amount = Number(amountStr);
    if (isNaN(base_bonus_amount) || base_bonus_amount < 0) {
       throw new Error("Montant invalide.");
    }

    await prisma.driver.update({
       where: { id: driverId, organization_id: orgId },
       data: { base_bonus_amount } as any
    });

    revalidatePath("/dispatch/hr");
    revalidatePath("/dispatch/dashboard");
    return { success: true };
  } catch (error: any) {
    console.error("Erreur updateDriverBonusAmount:", error);
    return { success: false, error: error.message || "Erreur." };
  }
}

/**
 * Server Action: Toggle Monthly Bonus (HR)
 */
export async function toggleMonthlyBonus(formData: FormData) {
  try {
    await requireRole(["hr"]);
    const session = await getServerSession(authOptions);
    if (!session?.user?.organization_id) throw new Error("Non autorisé.");
    const orgId = session.user.organization_id;

    const driverId = formData.get("driverId") as string;
    const action = formData.get("action") as string; // grant, refuse, revoke
    const month = Number(formData.get("month")); // 0-based
    const year = Number(formData.get("year"));
    const amountStr = formData.get("amount") as string;

    if (!driverId || !action || isNaN(month) || isNaN(year)) throw new Error("Données manquantes.");

    // fix P0-06 : le driverId vient du formulaire — on vérifie qu'il appartient bien à l'org de la session avant toute écriture.
    const targetDriver = await prisma.driver.findFirst({ where: { id: driverId, organization_id: orgId }, select: { id: true } });
    if (!targetDriver) throw new Error("Chauffeur introuvable dans votre société.");

    const startDate = new Date(year, month, 1);
    const endDate = new Date(year, month + 1, 0, 23, 59, 59);

    await prisma.$transaction(async (tx) => {
       const existingEvents = await tx.hrEvent.findMany({
          where: {
             driver_id: driverId,
             event_type: 'bonus',
             start_date: { gte: startDate, lte: endDate }
          }
       });

       if (existingEvents.length > 0) {
          await tx.hrEvent.deleteMany({
             where: { id: { in: existingEvents.map((e: any) => e.id) }, organization_id: orgId } // fix P0-06
          });
       }

       if (action === "grant") {
          await tx.hrEvent.create({
             data: {
                organization_id: orgId,
                driver_id: driverId,
                event_type: 'bonus',
                start_date: startDate, 
                status: 'granted',
                notes: amountStr || "0"
             } as any
          });
       } else if (action === "refuse") {
          await tx.hrEvent.create({
             data: {
                organization_id: orgId,
                driver_id: driverId,
                event_type: 'bonus',
                start_date: startDate,
                status: 'refused',
                notes: "0"
             } as any
          });
       }
    });

    revalidatePath("/dispatch/hr");
    revalidatePath("/dispatch/dashboard");
    return { success: true };
  } catch (error: any) {
    console.error("Erreur toggleMonthlyBonus:", error);
    return { success: false, error: error.message || "Erreur." };
  }
}

/**
 * Server Action: Finish Daily Run
 * Uses Prisma Transactions to ensure atomicity.
 */
export async function finishRun(formData: FormData) {
  
  try {
    const session = await getServerSession(authOptions);
    if (!session || !session.user || !session.user.organization_id) {
        throw new Error("Non autorisé. Veuillez vous connecter.");
    }
    const orgId = session.user.organization_id;

    const runId = formData.get("runId") as string;
    const km_start_input = formData.get("km_start");
    const km_start = km_start_input ? Number(km_start_input) : null;
    const km_end = Number(formData.get("km_end"));
    const stops_done = Number(formData.get("stops_done"));
    const failed_stops = Number(formData.get("failed_stops") || 0);
    const advised_parcels_direct = Number(formData.get("advised_parcels_direct") || 0);
    const advised_parcels_relay = Number(formData.get("advised_parcels_relay") || 0);
    const advised_parcels = advised_parcels_direct + advised_parcels_relay;
    const packages_returned = Number(formData.get("packages_returned") || 0);
    const return_notes = formData.get("return_notes") as string || undefined;
    const proof_of_return_photo_url = formData.get("proof_of_return_photo_url") as string || undefined;

    // Validation métier stricte
    if (!runId) throw new Error("ID de tournée manquant.");
    if (km_start !== null && isNaN(km_start)) throw new Error("Kilométrage de départ invalide.");
    if (isNaN(km_end)) throw new Error("Kilométrage de fin invalide.");
    if (stops_done < 0 || failed_stops < 0 || advised_parcels < 0) {
      throw new Error("Les quantités (stops, colis) doivent être positives ou nulles.");
    }

    // Garde-fou de saisie, premiere passe : le kilometrage, avant meme d'aller
    // chercher la tournee. Une faute de frappe sur le compteur declenche la
    // penalite de depassement kilometrique du contrat de location : un cas reel
    // a produit 3 288,87 EUR de cout vehicule sur une seule tournee, pour
    // 15 129 km saisis en une journee.
    // Le controle des COLIS a besoin du chargement, qui est porte par la
    // tournee : il a lieu plus bas, une fois celle-ci chargee.
    const kmBlocage = blockingMessage({ km_start, km_end });
    if (kmBlocage) throw new Error(kmBlocage);

    // Optional Fuel Section
    const fuel_price = formData.get("fuel_price") ? Number(formData.get("fuel_price")) : undefined;
    const fuel_liters = formData.get("fuel_liters") ? Number(formData.get("fuel_liters")) : undefined;
    const fuel_receipt_file = formData.get("fuel_receipt") as File | null;

    // 1. Fetch related data to perform calculations
    console.log(`▶ [finishRun] Récupération de la tournée ${runId}`);
    const run = await prisma.dailyRun.findUnique({
      where: { 
          id: runId,
          organization_id: orgId 
      },
      include: {
        rate_card: true,
        driver: true,
        vehicle: true,
        organization: true
      }
    });

    if (!run) throw new Error("Tournée introuvable ou non autorisée.");
    // fix P0-05 : un chauffeur ne peut clôturer QUE sa propre tournée (Direction/Exploitation = override)
    await assertCanOperateRun(run);
    if (run.status === "completed") throw new Error("Cette tournée est déjà clôturée.");
    
    const final_km_start = km_start !== null ? km_start : (run.km_start !== null ? Number(run.km_start) : null);
    if (final_km_start !== null && km_end < final_km_start) {
      throw new Error(`Le kilométrage de fin (${km_end}) ne peut être inférieur au kilométrage de départ (${final_km_start}).`);
    }

    // Garde-fou de saisie, seconde passe : les COLIS. Le chargement n'etait
    // connu qu'ici, et ce controle ne tournait donc pas sur cet ecran : 38
    // tournees de la base portent plus de colis sortis (livres + avises +
    // retours) qu'il n'en a ete charge. Ce chemin les laissait passer.
    const colisBlocage = blockingMessage({
      km_start: final_km_start,
      km_end,
      packages_loaded: Number(run.packages_loaded || 0),
      packages_delivered: Math.max(0, Number(run.packages_loaded || 0) - advised_parcels_direct - packages_returned),
      packages_advised: advised_parcels_direct,
      packages_returned,
    });
    if (colisBlocage) throw new Error(colisBlocage);
    const kmAVerifier = kmNonConfirmes(final_km_start, km_end, formData.get("km_verifie"));
    if (kmAVerifier) throw new Error(kmAVerifier);

    // 2. Formulate Cost & Revenue based on fetched parameters
    const base_flat = Number(run.rate_card?.base_daily_flat || 0);
    const price_stop = Number(run.rate_card?.unit_price_stop || 0);
    const price_parcel = Number(run.rate_card?.unit_price_package || 0);
    const bonus_relay = Number(run.rate_card?.bonus_relay_point || 0);
    const price_km = Number((run.rate_card as { unit_price_km?: unknown } | null)?.unit_price_km || 0);
    
    // La facturation se fait au colis livre, avec un tarif distinct pour le
    // relais. La derivation est commune a tous les ecrans de cloture depuis
    // deriveDeliveredPackages : les relais s'AJOUTENT au chargement, les deux
    // flux sont independants. C'est ce que disent les 1 158 tournees de la base.
    const { directDelivered: direct_delivered, relayDelivered: relay_delivered } =
      deriveDeliveredPackages({
        loaded: run.packages_loaded,
        relayPlanned: run.packages_relay,
        advisedDirect: advised_parcels_direct,
        advisedRelay: advised_parcels_relay,
        returned: packages_returned,
      });
    
    const km_factures = Math.max(0, km_end - (final_km_start !== null ? final_km_start : km_end));
    const revenue_calculated = computeRunRevenue({ rate_card: { base_daily_flat: base_flat, unit_price_stop: price_stop, unit_price_package: price_parcel, bonus_relay_point: bonus_relay, unit_price_km: price_km }, packages_delivered: direct_delivered, packages_relay: relay_delivered, packages_advised_relay: 0, stops_completed: stops_done, km_total: km_factures });
    
    console.log(`▶ [finishRun] Calcul revenue_calculated: ${revenue_calculated}€`);

    // fix P0-09 : la déduplication "première tournée du jour" doit se baser sur la DATE MÉTIER de la tournée (run.date),
    // pas sur la date serveur. Sinon une clôture après minuit réimpute salaire journalier + part fixe véhicule de la veille.
    const startOfDay = new Date(run.date);
    startOfDay.setUTCHours(0, 0, 0, 0);
    const endOfDay = new Date(run.date);
    endOfDay.setUTCHours(23, 59, 59, 999);

    const priorDriverRuns = await prisma.dailyRun.count({
      where: { organization_id: orgId, driver_id: run.driver_id, date: { gte: startOfDay, lte: endOfDay }, id: { not: runId }, status: 'completed' }
    });
    const isWorkingDayRun = countWorkingDays(new Date(run.date), new Date(run.date)) > 0;
    const cost_driver = driverCostFor(run.driver, direct_delivered + relay_delivered, priorDriverRuns === 0, isWorkingDayRun);
    console.log(`▶ [finishRun] Calcul cost_driver (Prorata): ${cost_driver}€`);

    // Cost Fleet: default_run_cost + fuel_amount + ( (km_end - km_start) * cost_per_km )
    const priorVehicleRuns = await prisma.dailyRun.count({
      where: { organization_id: orgId, vehicle_id: run.vehicle_id, date: { gte: startOfDay, lte: endOfDay }, id: { not: runId }, status: 'completed' }
    });
    const base_fleet_cost = (priorVehicleRuns > 0 || !isWorkingDayRun) ? 0 : (Number(run.vehicle.fixed_monthly_cost || 0) + Number(run.vehicle.rental_monthly_cost || 0) + Number(run.vehicle.insurance_monthly_cost || 0)) / 25.33; // Lissé sur jours ouvrés (dim/fériés exclus)
    
    const km_diff = Math.max(0, km_end - (final_km_start !== null ? final_km_start : km_end)); // fallback to 0 if km_start missing
    
    let variable_fleet_cost = 0;

    if (run.vehicle.ownership_type === 'rented') {
       // On récupère le nombre de kilomètres roulés CE mois-ci (civil) AVANT cette tournée
       const runDate = new Date(run.date);
       const startOfMonth = new Date(runDate.getFullYear(), runDate.getMonth(), 1);
       const endOfMonth = new Date(runDate.getFullYear(), runDate.getMonth() + 1, 0, 23, 59, 59, 999);
       
       const previousRunsThisMonth = await prisma.dailyRun.findMany({
         where: {
           organization_id: orgId,
           vehicle_id: run.vehicle_id,
           date: { gte: startOfMonth, lte: endOfMonth },
           id: { not: runId },
           status: 'completed'
         },
         select: { km_total: true, km_end: true, km_start: true }
       });

       const km_already_driven = previousRunsThisMonth.reduce((sum, r) => sum + (r.km_total || Math.max(0, (Number(r.km_end) || 0) - (Number(r.km_start) || 0))), 0);
       const limit = Number(run.vehicle.monthly_km_limit || 4000);
       const penalty_cost = Number(run.vehicle.extra_km_cost || 0.18);

       if (km_already_driven + km_diff <= limit) {
          variable_fleet_cost = 0;
       } else if (km_already_driven < limit && km_already_driven + km_diff > limit) {
          const excess_km = (km_already_driven + km_diff) - limit;
          variable_fleet_cost = excess_km * penalty_cost;
       } else if (km_already_driven >= limit) {
          variable_fleet_cost = km_diff * penalty_cost;
       }
    } else {
       // En Propre : Coût kilométrique constant
       const cost_per_km = Number(run.vehicle.internal_cost_per_km || 0);
       variable_fleet_cost = km_diff * cost_per_km;
    }

    // Le plein paye, qui ira au journal : c'est la DEPENSE.
    let plein_paye = 0;
    let actual_fuel_price = 1.80; // repli si aucun prix n'est connu
    if (fuel_liters && fuel_liters > 0) {
       const orgSettings = run.organization?.settings_json as { fuel_price_per_liter?: number } | null;
       actual_fuel_price = fuel_price && fuel_price > 0 ? fuel_price : (orgSettings?.fuel_price_per_liter || 1.80);
       plein_paye = fuel_liters * actual_fuel_price;
    }

    // Le carburant porte par la TOURNEE : une repartition au kilometre, pas la
    // depense. Un plein ne coincide pas avec une tournee — 60 litres mis mardi
    // couvrent mardi, mercredi et la moitie de jeudi. Les imputer a mardi
    // rendait mardi desastreux, mercredi excellent, et aucun des deux vrai.
    // Une tournee sans plein affichait meme zero carburant.
    //
    // Le taux vient de l'historique des pleins, jamais d'une saisie. Sans
    // reference fiable, on garde l'ancien calcul plutot que d'ecrire un chiffre
    // invente.
    const tauxCarburant = await fuelRateFor(orgId, run.vehicle_id);
    const reparti = allocateFuelCost(km_diff, tauxCarburant);
    const final_fuel_amount = reparti ?? plein_paye;
    console.log(`▶ [finishRun] Carburant : ${reparti !== null ? `reparti ${km_diff} km x ${tauxCarburant.costPerKm} (${tauxCarburant.source})` : "repli aux litres"} = ${final_fuel_amount}€ ; plein paye ${plein_paye}€`);

    const cost_fleet = base_fleet_cost + variable_fleet_cost + final_fuel_amount;
    console.log(`▶ [finishRun] Calcul cost_fleet: ${cost_fleet}€ (base: ${base_fleet_cost}, variable: ${variable_fleet_cost}, fuel: ${final_fuel_amount})`);

    // 3. Execute Transaction
    console.log(`▶ [finishRun] Début de la transaction Prisma...`);
    await prisma.$transaction(async (tx) => {
      
      // A. Create Fuel/Financial Entry if provided
      // Le journal enregistre le PLEIN PAYE, pas la repartition : la depense
      // reelle est celle de la pompe, et c'est elle qui sert de contre-mesure.
      if (plein_paye > 0) {
        console.log(`▶ [finishRun] Création FuelLog et FinancialEntry pour ${plein_paye}€`);
        // 1. Generate Fuel Log
        let receiptUrl = null;
        if (fuel_receipt_file && fuel_receipt_file.size > 0) {
           receiptUrl = `/uploads/${run.organization_id}/${runId}/${fuel_receipt_file.name.replace(/[^a-zA-Z0-9.-]/g, '_')}`;
        }

        await tx.fuelLog.create({
          data: {
            organization_id: run.organization_id,
            vehicle_id: run.vehicle_id,
            run_id: runId,
            total_cost: plein_paye,
            liters: fuel_liters || 0,
            price_per_liter: actual_fuel_price,
            fueled_at: new Date(),
            receipt_url: receiptUrl,
          }
        });
        // 2. Generate Financial Ledger Entry
        await tx.financialEntry.create({
          data: {
            organization_id: run.organization_id,
            vehicle_id: run.vehicle_id,
            run_id: runId,
            entry_type: 'cost',
            category: 'fuel_cost',
            amount: plein_paye,
            entry_date: new Date(),
            description: `Fuel end of run ${runId}`
          }
        });
      }

      // B. Update the Daily Run using updateMany for optimistic locking / atomic race condition check
      console.log(`▶ [finishRun] Mise à jour de la DailyRun ${runId}`);
      const base_and_variable_fleet_cost = base_fleet_cost + variable_fleet_cost;
      
      const updateResult = await tx.dailyRun.updateMany({
        where: { id: runId, status: { not: "completed" } },
        data: {
          km_start: final_km_start !== null ? final_km_start : undefined,
          km_end,
          stops_completed: stops_done,
          stops_failed: failed_stops,
          packages_advised: advised_parcels,
          packages_advised_direct: advised_parcels_direct,
          packages_advised_relay: advised_parcels_relay,
          packages_returned: packages_returned,
          packages_delivered: direct_delivered, // livrés DIRECTS (hors relais) — convention unifiée
          notes: return_notes || null,
          status: "completed",
          return_time: new Date(),
          revenue_calculated,
          cost_driver,
          cost_vehicle: base_and_variable_fleet_cost,
          cost_fuel: final_fuel_amount,
          margin_net: revenue_calculated - cost_driver - base_and_variable_fleet_cost - final_fuel_amount,
          km_total: Math.max(0, km_end - (final_km_start !== null ? final_km_start : km_end))
        }
      });

      if (updateResult.count === 0) {
        throw new Error("Cette tournée a déjà été clôturée ou a été modifiée concurremment.");
      }

      const new_km_diff = Math.max(0, km_end - (final_km_start !== null ? final_km_start : km_end));
      const old_km_diff = Number(run.km_total || 0);
      const km_delta = new_km_diff - old_km_diff;

      if (km_delta !== 0) {
        console.log(`▶ [finishRun] Maj kilometrage différentiel: ${km_delta}km`);
        await tx.vehicle.update({
          where: { id: run.vehicle_id },
          data: { current_km: Math.max(0, (run.vehicle.current_km || 0) + km_delta) }
        });
      }

      // C. Create Full Financial Entries Ledger for this Run
      console.log(`▶ [finishRun] Création du Ledger Financier (CA, Chauffeur, Véhicule)`);
      await tx.financialEntry.createMany({
        data: [
          {
            organization_id: run.organization_id,
            vehicle_id: run.vehicle_id,
            driver_id: run.driver_id,
            client_id: run.client_id,
            run_id: runId,
            entry_type: 'revenue',
            category: 'delivery_revenue',
            amount: revenue_calculated,
            entry_date: new Date(),
            description: `Chiffre d'Affaires - Tournée ${run.run_code || runId}`
          },
          {
            organization_id: run.organization_id,
            vehicle_id: run.vehicle_id,
            driver_id: run.driver_id,
            run_id: runId,
            entry_type: 'cost',
            category: 'driver_cost',
            amount: cost_driver,
            entry_date: new Date(),
            description: `Coût Chauffeur - Tournée ${run.run_code || runId}`
          },
          {
            organization_id: run.organization_id,
            vehicle_id: run.vehicle_id,
            run_id: runId,
            entry_type: 'cost',
            category: 'vehicle_wear_cost',
            amount: base_and_variable_fleet_cost,
            entry_date: new Date(),
            description: `Coût Véhicule (fixe + km) - Tournée ${run.run_code || runId}`
          }
        ]
      });

      // C. Insert logic to Events Log
      console.log(`▶ [finishRun] Création de l'EventsLog`);
      await tx.eventsLog.create({
        data: {
          organization_id: run.organization_id,
          run_id: runId,
          event_type: 'run_completed',
          metadata_json: { 
            km_end, 
            stops_completed: stops_done, 
            revenue_calculated, 
            cost_vehicle: base_fleet_cost + variable_fleet_cost, 
            cost_fuel: final_fuel_amount,
            cost_driver,
            margin_net: revenue_calculated - cost_driver - (base_fleet_cost + variable_fleet_cost) - final_fuel_amount
          }
        }
      });

    });

    console.log(`▶ [finishRun] Succès. Revalidation des chemins.`);
    // Revalidate layout to update dispatch dashboard
    revalidatePath("/dispatch/dashboard");
    revalidatePath("/dispatch/runs");
    revalidatePath("/dispatch/hr");
    revalidatePath(`/driver/runs/${runId}/finish`);
    
    return { success: true, message: "Tournée clôturée et calculs de marges appliqués." };
  } catch (err: any) {
    console.error("▶ [finishRun] Erreur interceptée :", err);
    return { success: false, error: err.message || "Une erreur interne est survenue." };
  }
}

/**
 * Server Action: Delete Daily Run (For cleaning faux runs)
 */
export async function deleteRun(runId: string) {
  try {
    await requireRole(["dispatcher", "manager"]);
    const session = await getServerSession(authOptions);
    if (!session?.user?.organization_id) throw new Error("Non autorisé.");
    const orgId = session.user.organization_id;

    const run = await prisma.dailyRun.findFirst({
       where: { id: runId, organization_id: orgId }
    });

    if (!run) {
       throw new Error("Tournée introuvable.");
    }

    await prisma.$transaction(async (tx) => {
       await tx.eventsLog.deleteMany({ where: { run_id: runId } });
       await tx.incident.deleteMany({ where: { run_id: runId } });
       await tx.financialEntry.deleteMany({ where: { run_id: runId } });
       await tx.fuelLog.deleteMany({ where: { run_id: runId } });
       
       await tx.dailyRun.delete({ where: { id: runId } });

       if (run.vehicle_id && run.km_total && run.km_total > 0) {
           const vehicle = await tx.vehicle.findUnique({ where: { id: run.vehicle_id } });
           if (vehicle) {
               await tx.vehicle.update({
                  where: { id: run.vehicle_id },
                  data: { current_km: Math.max(0, (vehicle.current_km || 0) - Number(run.km_total)) }
               });
           }
       }
    });

    revalidatePath("/dispatch/runs");
    revalidatePath("/dispatch/dashboard");
    revalidatePath("/dispatch/hr");
    
    return { success: true };
  } catch (error: any) {
    console.error("Erreur deleteRun:", error);
    return { success: false, error: error.message || "Erreur lors de la suppression." };
  }
}

/**
 * Server Action: Report Incident
 */
export async function reportIncident(formData: FormData) {
  const session = await getServerSession(authOptions);
  if (!session || !session.user || !session.user.organization_id) {
      throw new Error("Non autorisé.");
  }
  const orgId = session.user.organization_id;

  const runId = formData.get("runId") as string;
  const type = formData.get("type") as string;
  const severity = formData.get("severity") as string;
  const description = formData.get("description") as string;
  const proof_url = formData.get("proof_url") as string | undefined;
  
  const gps_lat = formData.get("gps_lat") ? parseFloat(formData.get("gps_lat") as string) : undefined;
  const gps_lng = formData.get("gps_lng") ? parseFloat(formData.get("gps_lng") as string) : undefined;

  const run = await prisma.dailyRun.findUnique({
    where: { 
        id: runId,
        organization_id: orgId
    },
    select: { organization_id: true, driver_id: true } // fix P0-05
  });

  if (!run) throw new Error("Run not found or unauthorized");
  // fix P0-05 : un chauffeur ne peut signaler un incident QUE sur sa propre tournée (Direction/Exploitation = override)
  await assertCanOperateRun(run);

  await prisma.incident.create({
    data: {
      organization_id: run.organization_id,
      run_id: runId,
      incident_type: type,
      severity,
      description,
      photo_evidence_url: proof_url || null,
      gps_latitude: gps_lat,
      gps_longitude: gps_lng,
      ai_validation_flag: false,
      resolution_status: "pending",
    }
  });

  revalidatePath("/dispatch/dashboard");
  revalidatePath("/dispatch/runs");
  revalidatePath(`/driver/runs/${runId}/incident`);
  
  return { success: true };
}

/**
 * Server Action: Start Daily Run
 */
export async function startRun(formData: FormData) {
  try {
    const session = await getServerSession(authOptions);
    if (!session || !session.user || !session.user.organization_id) {
        throw new Error("Non autorisé.");
    }
    const orgId = session.user.organization_id;

    const runId = formData.get("runId") as string;
    const vehicle_id = formData.get("vehicle_id") as string;
    const km_start = Number(formData.get("km_start"));
    const packages_loaded = Number(formData.get("packages_loaded"));
    const packages_relay = Number(formData.get("packages_relay"));

    if (!runId || !vehicle_id || isNaN(km_start) || isNaN(packages_loaded) || isNaN(packages_relay)) {
      throw new Error("Veuillez remplir correctement tous les champs obligatoires.");
    }

    const run = await prisma.dailyRun.findUnique({
      where: { id: runId, organization_id: orgId },
      include: { driver: true }
    });

    if (!run) throw new Error("Tournée introuvable.");
    // fix P0-05 : un chauffeur ne peut démarrer QUE sa propre tournée (Direction/Exploitation = override)
    await assertCanOperateRun(run);
    // fix P0-07 : le vehicle_id reçu du client doit appartenir à l'organisation avant d'être écrit sur la tournée.
    await assertBelongsToOrg("vehicle", vehicle_id, orgId);
    if (run.status !== "planned") throw new Error("Cette tournée ne peut pas être démarrée.");

    await prisma.$transaction(async (tx) => {
      const updateResult = await tx.dailyRun.updateMany({
        where: { id: runId, status: "planned" },
        data: {
          vehicle_id,
          km_start,
          packages_loaded,
          packages_relay,
          status: "in_progress",
          departure_time: new Date(),
        }
      });

      if (updateResult.count === 0) {
        throw new Error("Impossible de démarrer cette tournée. Elle est déjà en cours ou clôturée.");
      }

      await tx.eventsLog.create({
        data: {
          organization_id: orgId,
          run_id: runId,
          driver_id: run.driver_id,
          vehicle_id,
          event_type: "run_started",
          metadata_json: { km_start, packages_loaded, packages_relay }
        }
      });
    });

    revalidatePath("/dispatch/dashboard");
    revalidatePath("/dispatch/runs");
    revalidatePath("/driver");
    revalidatePath(`/driver/runs/${runId}/start`);

    return { success: true };
  } catch (err: any) {
    console.error("▶ [startRun] Erreur interceptée :", err);
    return { success: false, error: err.message || "Une erreur interne est survenue." };
  }
}

/**
 * Server Action: Create Daily Run
 */
export async function createRun(formData: FormData) {
  await requireRole(["dispatcher", "manager"]);
  const session = await getServerSession(authOptions);
  if (!session || !session.user || !session.user.organization_id) {
      throw new Error("Non autorisé.");
  }
  const orgId = session.user.organization_id;
  await assertTrialQuota(orgId, "runs");

  const driver_id = formData.get("driver_id") as string;
  const vehicle_id = formData.get("vehicle_id") as string;
  const zone_id = formData.get("zone_id") as string;
  const date_input = formData.get("date") as string;
  
  const km_start = Number(formData.get("km_start") || 0);
  const km_end = Number(formData.get("km_end") || 0);
  const fuel_liters = Number(formData.get("fuel_liters") || 0);
  const fuel_price_str = formData.get("fuel_price");
  const fuel_price = fuel_price_str ? Number(fuel_price_str) : null;
  const fuel_receipt = formData.get("fuel_receipt") as File | null;
  const markCompleted = formData.get("mark_completed") === "yes";

  if (!driver_id || !vehicle_id || !zone_id || !date_input) {
    throw new Error("Veuillez remplir tous les champs obligatoires (date, zone, chauffeur, véhicule).");
  }

  // Garde-fou de saisie. Ce formulaire est le plus utilise des trois et il
  // n'etait pas controle : c'est par lui qu'est entree la tournee a 15 129 km,
  // qui a produit 3 288,87 EUR de cout vehicule fantome en une journee.
  const kmBlocageCreation = blockingMessage({ km_start, km_end });
  if (kmBlocageCreation) throw new Error(kmBlocageCreation);
  const kmAVerifierCreation = kmNonConfirmes(km_start, km_end, formData.get("km_verifie"));
  if (kmAVerifierCreation) return { success: false, error: kmAVerifierCreation };

  // fix P0-07 : tout id reçu du client doit appartenir à l'organisation, quel que soit le statut du run.
  await assertBelongsToOrg("driver", driver_id, orgId);
  await assertBelongsToOrg("vehicle", vehicle_id, orgId);
  await assertBelongsToOrg("zone", zone_id, orgId);

  const clientsDataJson = formData.get("clients_data_json") as string;
  let clientsData: any[] = [];
  if (clientsDataJson) {
      clientsData = JSON.parse(clientsDataJson);
  } else {
      // Legacy fallback
      clientsData = [{
          client_id: formData.get("client_id") as string,
          rate_card_id: formData.get("rate_card_id") as string || undefined,
          direct_parcels: Number(formData.get("direct_parcels") || 0),
          colis_collected: Number(formData.get("colis_collected") || 0),
          packages_delivered: Number(formData.get("packages_delivered") || 0),
          packages_returned: Number(formData.get("packages_returned") || 0),
          packages_relay: Number(formData.get("packages_relay") || 0),
          packages_advised_relay: Number(formData.get("packages_advised_relay") || 0),
      }];
  }

  if (clientsData.length === 0) {
      throw new Error("Veuillez spécifier au moins un client.");
  }

  const localDate = new Date(date_input);
  const utcDate = new Date(Date.UTC(localDate.getFullYear(), localDate.getMonth(), localDate.getDate()));

  // L'indicateur globaux de complétion
  const isGlobalCompleted = markCompleted || km_end > 0;
  
  let isFirstIteration = true;

  for (const clientRow of clientsData) {
      const client_id = clientRow.client_id;
      const rate_card_id = clientRow.rate_card_id || undefined;
      // fix P0-07 : valider l'appartenance org du client et de la grille tarifaire pour chaque ligne, quel que soit le statut.
      await assertBelongsToOrg("client", client_id, orgId);
      await assertBelongsToOrg("rateCard", rate_card_id, orgId);
      const direct_parcels = Number(clientRow.direct_parcels || 0);
      const colis_collected = Number(clientRow.colis_collected || 0);
      
      const packages_delivered = Number(clientRow.packages_delivered || 0);
      const packages_returned = Number(clientRow.packages_returned || 0);
      const packages_relay = Number(clientRow.packages_relay || 0);
      // Les relais ont leurs propres avises, comme les directs. Sans ce champ,
      // un colis confie a un point relais mais jamais retire etait facture.
      const packages_advised_relay = Number(clientRow.packages_advised_relay || 0);

      // Ligne par ligne : un formulaire multi-clients peut etre juste sur une
      // ligne et faux sur la suivante. Le controle doit donc porter sur chacune.
      //
      // Le plafond retenu est << charges + relais >>, et non les seuls charges.
      // Tant que la convention de la case << Livres >> de cet ecran n'est pas
      // tranchee sur les donnees (total relais compris, ou directs seuls), un
      // plafond plus serre refuserait une saisie parfaitement legitime. Un
      // garde-fou qui bloque a tort un exploitant a 20 h fait plus de degats
      // qu'une faute de frappe : il apprend a contourner l'outil.
      const colisBlocageCreation = blockingMessage({
        packages_loaded: direct_parcels + packages_relay,
        packages_delivered,
        packages_returned,
      });
      if (colisBlocageCreation) {
        throw new Error(`Client ${clientsData.indexOf(clientRow) + 1} : ${colisBlocageCreation}`);
      }

      const isCompleted = isGlobalCompleted || packages_delivered > 0;

      let revenue_calculated = 0;
      let stored_direct = 0;
      let cost_driver = 0;
      let cost_vehicle = 0;
      let cost_fuel = 0;
      let margin_net = 0;
      let km_diff = 0;

      if (isCompleted) {
        const driver = await prisma.driver.findFirst({ where: { id: driver_id, organization_id: orgId } });
        const vehicle = await prisma.vehicle.findFirst({ where: { id: vehicle_id, organization_id: orgId } });
        if (!driver || !vehicle) throw new Error("Chauffeur ou véhicule introuvable dans votre société.");
        
        let rateCard;
        if (rate_card_id) {
           rateCard = await prisma.rateCard.findFirst({ where: { id: rate_card_id, organization_id: orgId } });
        } else {
           const client = await prisma.client.findFirst({ where: { id: client_id, organization_id: orgId }, include: { rate_cards: true } });
           rateCard = client?.rate_cards?.[0];
        }

        const base_flat = Number(rateCard?.base_daily_flat || 0);
        const price_stop = Number(rateCard?.unit_price_stop || 0);
        const price_parcel = Number(rateCard?.unit_price_package || 0);
        const bonus_relay = Number(rateCard?.bonus_relay_point || 0);
        const price_km = Number((rateCard as { unit_price_km?: unknown } | null | undefined)?.unit_price_km || 0);

        // Les colis factures sont deduits du CHARGEMENT, comme sur les deux
        // autres ecrans de cloture, et non de la case << Livres >>.
        //
        // Pourquoi : la case << Livres >> est ambigue et le restera. Cet ecran
        // en retirait les relais (relais = min(livres, relais) ; directs =
        // livres - relais), ce qui n'est juste que si l'exploitant y tape le
        // TOTAL livre, relais compris. S'il y tape les directs seuls, la meme
        // ligne sous-facture 24 EUR par tournee. Le code ne tranche pas : le
        // commentaire d'origine affirmait le total, les libelles des cinq cases
        // disent les directs. Les donnees ne tranchent pas davantage, les deux
        // lectures produisant les memes valeurs stockees.
        //
        // La question disparait si l'on cesse de facturer sur cette case :
        //
        //     directs = charges - avises
        //     relais  = relais
        //
        // Sur la tournee du 21/12 (81 charges, 5 avises, 16 relais), les deux
        // lectures donnent le meme resultat : 81 - 5 = 76 directs, que la case
        // << Livres >> porte 76 ou 92. La colonne << Charges >>, elle, n'est
        // ambigue dans aucune des deux : les 1 158 tournees qui verifient
        // directs + avises + retours = charges etablissent qu'elle EXCLUT les
        // relais.
        //
        // La case << Livres >> devient un controle de coherence, affiche a cote
        // du calcul retenu, au lieu d'etre la base d'une facture.
        //
        // Note : dans ce formulaire, la case intitulee << Avises >> est
        // enregistree dans packages_returned. Le libelle a ete renomme
        // (89014a9), le champ ne l'a pas suivi.
        const derivation = deriveDeliveredPackages({
          loaded: direct_parcels,
          relayPlanned: packages_relay,
          advisedDirect: packages_returned,
          advisedRelay: packages_advised_relay,
        });
        // Sans chargement renseigne, il n'y a rien a deduire : on retient la
        // saisie telle quelle plutot que d'inventer un chiffre, et le controle
        // des donnees signalera la tournee.
        const direct_delivered = direct_parcels > 0
          ? derivation.directDelivered
          : Math.max(0, packages_delivered);
        const relay_delivered = derivation.relayDelivered;
        stored_direct = direct_delivered;

        // Kilometres factures. Certains donneurs d'ordre paient la distance : le
        // kilometrage ne doit alors etre compte QU'UNE FOIS, sur la tournee qui
        // le porte, sinon un meme trajet serait facture a chaque client de la
        // journee.
        const km_factures = isFirstIteration ? Math.max(0, km_end - km_start) : 0;
        revenue_calculated = computeRunRevenue({ rate_card: { base_daily_flat: base_flat, unit_price_stop: price_stop, unit_price_package: price_parcel, bonus_relay_point: bonus_relay, unit_price_km: price_km }, packages_delivered: direct_delivered, packages_relay: relay_delivered, packages_advised_relay: 0, stops_completed: colis_collected, km_total: km_factures });

        // Filter double counting
        const startOfDay = new Date(utcDate);
        startOfDay.setUTCHours(0, 0, 0, 0);
        const endOfDay = new Date(utcDate);
        endOfDay.setUTCHours(23, 59, 59, 999);

        // We only charge the driver/fleet/fuel on the FIRST iteration of a multi-client submission
        if (isFirstIteration) {
            const priorDriverRuns = await prisma.dailyRun.count({
              where: { organization_id: orgId, driver_id: driver_id, date: { gte: startOfDay, lte: endOfDay }, status: 'completed' }
            });
            const isWorkingDayRun = countWorkingDays(utcDate, utcDate) > 0;
            cost_driver = driverCostFor(driver, direct_delivered + relay_delivered, priorDriverRuns === 0, isWorkingDayRun);

            const priorVehicleRuns = await prisma.dailyRun.count({
              where: { organization_id: orgId, vehicle_id: vehicle_id, date: { gte: startOfDay, lte: endOfDay }, status: 'completed' }
            });
            const base_fleet_cost = (priorVehicleRuns > 0 || !isWorkingDayRun) ? 0 : (Number(vehicle?.fixed_monthly_cost || 0) + Number(vehicle?.rental_monthly_cost || 0) + Number(vehicle?.insurance_monthly_cost || 0)) / 25.33;
            km_diff = Math.max(0, km_end - km_start);
            const variable_fleet_cost = vehicle?.ownership_type === 'rented' ? 0 : km_diff * Number(vehicle?.internal_cost_per_km || 0);

            let penalty_cost = 0;
            if (vehicle?.ownership_type === 'rented' && vehicle?.monthly_km_limit && vehicle.monthly_km_limit > 0) {
                const nowForMonth = new Date(utcDate);
                const monthStart = new Date(nowForMonth.getFullYear(), nowForMonth.getMonth(), 1);
                const monthEnd = new Date(nowForMonth.getFullYear(), nowForMonth.getMonth() + 1, 0, 23, 59, 59, 999);
                
                const priorRunsThisMonth = await prisma.dailyRun.findMany({
                    where: {
                        organization_id: orgId,
                        vehicle_id: vehicle_id,
                        date: { gte: monthStart, lte: monthEnd },
                        status: 'completed'
                    },
                    select: { km_start: true, km_end: true }
                });
                const previousTotal = priorRunsThisMonth.reduce((sum: number, r: any) => sum + Math.max(0, (r.km_end || 0) - (r.km_start ?? r.km_end ?? 0)), 0);
                const limit = Number(vehicle.monthly_km_limit);
                const extraCost = Number(vehicle.extra_km_cost || 0.18);
                
                if (previousTotal >= limit) {
                    penalty_cost = km_diff * extraCost;
                } else if (previousTotal + km_diff > limit) {
                    penalty_cost = ((previousTotal + km_diff) - limit) * extraCost;
                }
            }

            cost_vehicle = base_fleet_cost + variable_fleet_cost + penalty_cost;
            
            // Carburant reparti au kilometre (voir fuel-allocation.ts) : le plein
            // paye reste la depense, la tournee porte sa part. Repli aux litres
            // si aucune reference fiable n'existe encore.
            const tauxCarb = await fuelRateFor(orgId, vehicle_id);
            const repartiCarb = allocateFuelCost(km_diff, tauxCarb);
            if (fuel_liters > 0) {
              const org = await prisma.organization.findUnique({ where: { id: orgId } });
              const actual_fuel_price = fuel_price ? fuel_price : (org?.settings_json ? ((org.settings_json as any).fuel_price_per_liter || 1.80) : 1.80);
              cost_fuel = fuel_liters * actual_fuel_price;
            }
            if (repartiCarb !== null) cost_fuel = repartiCarb;
        }
        
        margin_net = revenue_calculated - cost_driver - cost_vehicle - cost_fuel;
      }

      const newRun = await prisma.dailyRun.create({
        data: {
          organization_id: orgId,
          driver_id,
          vehicle_id,
          client_id,
          zone_id,
          rate_card_id: rate_card_id || null,
          date: utcDate,
          status: isCompleted ? 'completed' : 'planned',
          
          packages_loaded: direct_parcels,
          stops_planned: colis_collected,
          packages_delivered: isCompleted ? stored_direct : null,
          packages_returned: isCompleted ? packages_returned : null,
          packages_relay: isCompleted ? packages_relay : null,
          packages_advised_relay: isCompleted ? packages_advised_relay : null,
          stops_completed: isCompleted ? colis_collected : null,
          km_start: (isCompleted && isFirstIteration) ? km_start : null,
          km_end: (isCompleted && isFirstIteration) ? km_end : null,
          km_total: (isCompleted && isFirstIteration) ? km_diff : null,
          fuel_consumed_liters: (isCompleted && isFirstIteration) ? fuel_liters : null,
          return_time: isCompleted ? new Date() : null,
          
          revenue_calculated: isCompleted ? revenue_calculated : null,
          cost_driver: isCompleted ? cost_driver : null,
          cost_vehicle: isCompleted ? cost_vehicle : null,
          cost_fuel: isCompleted ? cost_fuel : null,
          margin_net: isCompleted ? margin_net : null
        }
      });

      if (isCompleted) {
          let receiptUrl = null;
          // Uniquement l'associer au premier (fuelLog ne sera cree qu'une fois)
          if (isFirstIteration && fuel_receipt && fuel_receipt.size > 0) {
             receiptUrl = `/uploads/${orgId}/${newRun.id}/${fuel_receipt.name.replace(/[^a-zA-Z0-9.-]/g, '_')}`;
          }

          if (isFirstIteration && fuel_liters > 0) {
             await prisma.fuelLog.create({
                data: {
                  organization_id: orgId,
                  vehicle_id,
                  run_id: newRun.id,
                  total_cost: cost_fuel,
                  liters: fuel_liters,
                  price_per_liter: cost_fuel / fuel_liters,
                  fueled_at: new Date(),
                  receipt_url: receiptUrl
                }
             });
          }

          const ledgerEntries: any[] = [
              {
                organization_id: orgId,
                vehicle_id: vehicle_id,
                driver_id: driver_id,
                client_id: client_id,
                run_id: newRun.id,
                entry_type: 'revenue',
                category: 'delivery_revenue',
                amount: revenue_calculated,
                entry_date: new Date(),
                description: `Chiffre d'Affaires - Tournée ${newRun.id}`
              }
          ];

          if (cost_driver > 0) {
             ledgerEntries.push({
                organization_id: orgId,
                vehicle_id, driver_id, run_id: newRun.id,
                entry_type: 'cost', category: 'driver_cost',
                amount: cost_driver, entry_date: new Date(),
                description: `Coût Chauffeur - Tournée ${newRun.id}`
             });
          }

          if (cost_vehicle > 0) {
             ledgerEntries.push({
                organization_id: orgId,
                vehicle_id, run_id: newRun.id,
                entry_type: 'cost', category: 'vehicle_wear_cost',
                amount: cost_vehicle, entry_date: new Date(),
                description: `Coût Véhicule (fixe + km) - Tournée ${newRun.id}`
             });
          }
    
          if (isFirstIteration && fuel_liters > 0) {
              ledgerEntries.push({
                organization_id: orgId,
                vehicle_id: vehicle_id,
                run_id: newRun.id,
                entry_type: 'cost',
                category: 'fuel_cost',
                amount: cost_fuel,
                entry_date: new Date(),
                description: `Fuel end of run ${newRun.id}`
              });
          }

          await prisma.financialEntry.createMany({
              data: ledgerEntries
          });
          
          await prisma.eventsLog.create({
            data: {
              organization_id: orgId,
              run_id: newRun.id,
              event_type: 'run_completed',
              metadata_json: { km_end: (isFirstIteration ? km_end : 0), stops_completed: colis_collected, revenue_calculated, cost_vehicle, cost_fuel, cost_driver, margin_net }
            }
          });
      }
      
      isFirstIteration = false;
  }

  revalidatePath("/dispatch/dashboard");
  revalidatePath("/dispatch/runs");
  return { success: true };
}

/**
 * Server Action: Generate AI Profitability Report
 */
export async function generateAiProfitabilityReport(runId: string) {
  const session = await getServerSession(authOptions);
  if (!session || !session.user || !session.user.organization_id) {
      throw new Error("Non autorisé.");
  }
  const orgId = session.user.organization_id;

  const run = await prisma.dailyRun.findUnique({
    where: { id: runId, organization_id: orgId },
    include: { driver: true, vehicle: true }
  });

  if (!run || run.status !== 'completed') {
    throw new Error("Run not found or not completed.");
  }

  // AI Simulation Logic
  const rev = Number(run.revenue_calculated || 0);
  const costs = Number(run.cost_driver || 0) + Number(run.cost_vehicle || 0);
  const margin = rev - costs;
  
  let score = 50;
  let summary = "";
  
  if (margin > 20) {
      score = 90;
      summary = "Excellente rentabilité. Les coûts du véhicule et du chauffeur sont largement couverts par le chiffre d'affaires. Continuez d'assigner ce duo sur ces zones très denses.";
  } else if (margin > 0) {
      score = 65;
      summary = "Rentabilité moyenne. La tournée est à l'équilibre, mais le ratio colis / km pourrait être optimisé pour augmenter la marge nette réelle.";
  } else {
      score = 30;
      summary = `⚠️ Alerte de rentabilité. Cette tournée génère une perte nette de ${Math.abs(margin).toFixed(2)}€. Cause probable: coût de flotte de ${run.cost_vehicle}€ trop élevé par rapport aux ${run.packages_loaded} colis facturables. Action recommandée: consolider les colis ou assigner un véhicule moins coûteux.`;
  }

  const existingReport = await prisma.aiReport.findFirst({
      where: { 
          organization_id: orgId,
          report_type: "run_profitability",
          structured_data_json: {
             path: ['run_id'],
             equals: runId
          }
      }
  });

  const contentPayload = {
      run_id: runId,
      summary,
      profitability_score: score,
      anomalies_detected: margin < 0 ? ["Déficit Opérationnel"] : [],
      recommendations: margin < 0 ? ["Assigner véhicule moins coûteux"] : ["Maintenir la configuration"],
  };

  if (existingReport) {
      // Update
      await prisma.aiReport.update({
          where: { id: existingReport.id },
          data: {
              structured_data_json: contentPayload as any,
              generated_text: summary,
          }
      });
  } else {
      // Create
      await prisma.aiReport.create({
          data: {
              organization_id: orgId,
              report_type: "run_profitability",
              structured_data_json: contentPayload as any,
              generated_text: summary,
          }
      });
  }

  revalidatePath(`/dispatch/runs/${runId}`);
  return { success: true, score, summary };
}

/**
 * Server Action: Add Maintenance Log
 */
export async function addMaintenanceLog(formData: FormData) {
  try {
    await requireRole(["dispatcher", "manager"]);
    const session = await getServerSession(authOptions);
    if (!session?.user?.organization_id) throw new Error("Non autorisé.");
    const orgId = session.user.organization_id;

    const vehicle_id = formData.get("vehicle_id") as string;
    const maintenance_type = formData.get("type") as string;
    const description = formData.get("description") as string;
    const cost = Number(formData.get("cost"));
    const km_at_service = Number(formData.get("km"));
    const vendor_name = formData.get("vendorName") as string;
    const date_input = formData.get("date") as string;
    const document_file = formData.get("document") as File | null;

    if (!vehicle_id || !maintenance_type || isNaN(cost) || cost < 0 || !date_input) {
      throw new Error("Veuillez remplir les champs obligatoires correctement.");
    }

    const serviceDate = new Date(date_input);
    
    // Le fichier n'est PAS conserve : aucun stockage n'est branche, et rien ne
    // sert /uploads. On enregistrait pourtant une URL de ce dossier, qui menait
    // donc vers le vide — un justificatif d'entretien qu'on croit archive et qui
    // n'existe pas est pire que pas de justificatif du tout. On garde le NOM du
    // fichier comme reference, en le nommant pour ce qu'il est.
    let documentUrl = null;
    if (document_file && document_file.size > 0) {
       documentUrl = `document non conserve : ${document_file.name.replace(/[^\w. -]/g, "_").slice(0, 120)}`;
    }

    // SECURITY CHECK: Verify Ownership of Vehicle
    const targetVehicle = await prisma.vehicle.findUnique({ where: { id: vehicle_id } });
    if (!targetVehicle || targetVehicle.organization_id !== orgId) {
      throw new Error("Opération non autorisée. Véhicule introuvable dans votre parc.");
    }

    await prisma.$transaction(async (tx) => {
      // 1. Create Maintenance Log
      await tx.maintenanceLog.create({
        data: {
          organization_id: orgId,
          vehicle_id,
          maintenance_type,
          description,
          cost,
          km_at_service,
          vendor_name,
          service_date: serviceDate,
          invoice_url: documentUrl,
        }
      });

      // 2. Create Financial Entry to affect global profitability
      await tx.financialEntry.create({
        data: {
          organization_id: orgId,
          vehicle_id,
          entry_type: 'cost',
          category: 'maintenance_cost',
          amount: cost,
          description: `Maintenance: ${maintenance_type} chez ${vendor_name || 'Inconnu'}`,
          entry_date: serviceDate
        }
      });
      
      // 3. Update vehicle status and km
      const vehicleUpdateData: any = {
        status: 'maintenance',
        last_maintenance_km: km_at_service > 0 ? km_at_service : undefined,
      };

      // Si le formulaire inclut un flag pour effacer le rdv courant
      if (formData.get("clear_appointment") === "true") {
        vehicleUpdateData.next_appointment_date = null;
        vehicleUpdateData.next_appointment_nature = null;
      }

      await tx.vehicle.update({
        where: { id: vehicle_id },
        data: vehicleUpdateData
      });
    });

    revalidatePath("/dispatch/vehicles");
    revalidatePath("/dispatch/runs");
    revalidatePath("/dispatch/dashboard");
    return { success: true };
  } catch (error: any) {
    console.error("Erreur addMaintenanceLog:", error);
    return { success: false, error: error.message || "Erreur lors de l'enregistrement de l'entretien." };
  }
}

/**
 * Server Action: Report Vehicle Damage (Fleet Management)
 */
export async function reportVehicleDamage(formData: FormData) {
  try {
    await requireRole(["dispatcher", "manager"]);
    const session = await getServerSession(authOptions);
    if (!session?.user?.organization_id) throw new Error("Non autorisé.");
    const orgId = session.user.organization_id;

    const vehicle_id = formData.get("vehicle_id") as string;
    const driver_id = formData.get("driver_id") as string;
    const run_id = formData.get("run_id") as string | null;
    const description = formData.get("description") as string;
    const cost = Number(formData.get("cost"));
    const date_input = formData.get("date") as string;
    const document_file = formData.get("document") as File | null;

    if (!vehicle_id || !driver_id || isNaN(cost) || cost < 0 || !date_input) {
      throw new Error("Veuillez remplir les champs obligatoires correctement.");
    }

    // fix P0-07 : valider l'appartenance org de tout id reçu du client avant écriture.
    await assertBelongsToOrg("vehicle", vehicle_id, orgId);
    await assertBelongsToOrg("driver", driver_id, orgId);
    if (run_id) {
      const ownedRun = await prisma.dailyRun.findFirst({ where: { id: run_id, organization_id: orgId }, select: { id: true } });
      if (!ownedRun) throw new Error("Tournée introuvable dans votre société.");
    }

    const incidentDate = new Date(date_input);

    // Meme remarque que pour l'entretien : le fichier n'est pas conserve. Sur une
    // casse vehicule, la photo est une piece dans un litige avec un chauffeur ou
    // un assureur. Laisser croire qu'elle est archivee est le plus grave des deux.
    let documentUrl = null;
    if (document_file && document_file.size > 0) {
       documentUrl = `document non conserve : ${document_file.name.replace(/[^\w. -]/g, "_").slice(0, 120)}`;
    }

    await prisma.$transaction(async (tx) => {
      // 1. Create Incident Log
      await tx.incident.create({
        data: {
          organization_id: orgId,
          vehicle_id,
          driver_id,
          run_id: run_id || null,
          incident_type: 'vehicle_damage',
          severity: 'medium',
          description,
          photo_evidence_url: documentUrl,
          resolution_status: 'validated', // auto validé depuis le backoffice
          penalty_exposure_amount: cost, // On stocke le coût de la casse ici pour pouvoir le relier
          created_at: incidentDate,
          updated_at: incidentDate,
        }
      });

      // 2. Create Financial Entry to affect global profitability AND driver specific stats
      await tx.financialEntry.create({
        data: {
          organization_id: orgId,
          vehicle_id,
          driver_id,
          run_id: run_id || null,
          entry_type: 'cost',
          category: 'damage_cost',
          amount: cost,
          description: `Casse véhicule: ${description || 'Non précisé'}`,
          entry_date: incidentDate
        }
      });
    });

    // fix P0-11 : la liste vehicules vit sous /dispatch/runs ; fleet/vehicles/direction n'existent pas.
    revalidatePath("/dispatch/runs");
    revalidatePath("/dispatch/dashboard");
    return { success: true };
  } catch (error: any) {
    console.error("Erreur reportVehicleDamage:", error);
    return { success: false, error: error.message || "Erreur lors de l'enregistrement du sinistre." };
  }
}

// DISPATCH/VEHICLES - Create a new vehicle
export async function addVehicle(formData: FormData) {
  try {
    await requireRole(["dispatcher", "manager"]); // fix EXPLOITATION : action de la page Exploitation & Flotte, ouverte au dispatcher/manager (Direction passe toujours)
    const session = await getServerSession(authOptions);
    if (!session?.user?.organization_id) throw new Error("Non autorisé.");
    const orgId = session.user.organization_id;

    // Quota de flotte : essai ET abonnement. Avant, seul l'essai etait plafonne,
    // si bien qu'un client payant pour deux vehicules pouvait en declarer dix.
    // On renvoie l'etat chiffre plutot qu'un simple refus : l'ecran s'en sert
    // pour proposer l'extension et le paiement dans la foulee.
    const quota = await etatQuotaVehicules(orgId);
    if (quota.bloque) {
      return {
        success: false,
        error: quota.message,
        quotaFlotte: { couverts: quota.couverts, actifs: quota.actifs, statut: quota.statut },
      };
    }

    const parseNumber = (val: any) => {
      if (!val) return 0;
      const cleanVal = String(val).replace(',', '.');
      const num = Number(cleanVal);
      return isNaN(num) ? 0 : num;
    };

    const plate_number = formData.get("plate_number") as string;
    const category = formData.get("category") as string;
    const current_km = Number(formData.get("current_km") || 0);
    const fixed_monthly_cost = parseNumber(formData.get("fixed_monthly_cost"));
    const rental_monthly_cost = parseNumber(formData.get("rental_monthly_cost"));
    const insurance_monthly_cost = parseNumber(formData.get("insurance_monthly_cost"));
    const internal_cost_per_km = parseNumber(formData.get("internal_cost_per_km"));
    const ownership_type = formData.get("ownership_type") as string;
    const lessor_name = formData.get("lessor_name") as string;
    const monthly_km_limit_input = formData.get("monthly_km_limit");
    const monthly_km_limit = monthly_km_limit_input ? parseInt(String(monthly_km_limit_input)) : null;
    const extra_km_cost = formData.get("extra_km_cost") ? parseNumber(formData.get("extra_km_cost")) : 0.18;

    if (!plate_number) throw new Error("La plaque d'immatriculation est requise.");

    await prisma.vehicle.create({
      data: {
        organization_id: orgId,
        plate_number,
        category,
        current_km,
        fixed_monthly_cost: ownership_type === 'owned' ? fixed_monthly_cost : 0,
        rental_monthly_cost: ownership_type === 'rented' ? rental_monthly_cost : 0,
        insurance_monthly_cost,
        internal_cost_per_km,
        ownership_type: ownership_type || 'owned',
        lessor_name: ownership_type === 'rented' ? lessor_name : null,
        monthly_km_limit: ownership_type === 'rented' ? monthly_km_limit : null,
        extra_km_cost: ownership_type === 'rented' ? extra_km_cost : 0.18,
        status: 'active'
      } as any // Prisma typed any because we might have generated schema locally but client doesn't see it
    });

    revalidatePath("/dispatch/vehicles");
    revalidatePath("/dispatch/runs");
    return { success: true };
  } catch (error: any) {
    console.error("Erreur addVehicle:", error);
    return { success: false, error: error.message || "Erreur lors de la création du véhicule." };
  }
}

// DIRECTION/SETTINGS - Update global fuel price
export async function updateFuelPrice(formData: FormData) {
  try {
    await requireDirection();
    const session = await getServerSession(authOptions);
    if (!session?.user?.organization_id) throw new Error("Non autorisé.");
    const orgId = session.user.organization_id;
    
    const price = Number(formData.get("fuel_price"));
    if (isNaN(price) || price <= 0) throw new Error("Prix invalide.");

    const org = await prisma.organization.findUnique({ where: { id: orgId } });
    const settings = org?.settings_json ? (org.settings_json as any) : {};
    
    await prisma.organization.update({
      where: { id: orgId },
      data: {
        settings_json: { ...settings, fuel_price_per_liter: price }
      }
    });

    revalidatePath("/dispatch/analytics");
    revalidatePath("/dispatch/dashboard");
    return { success: true };
  } catch (error: any) {
    console.error("Erreur updateFuelPrice:", error);
    return { success: false, error: error.message || "Impossible de mettre à jour le prix du carburant." };
  }
}

// DRIVER PORTAL - Self-serve run creation
export async function createDriverRun(formData: FormData) {
  let newRunId = null;
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.organization_id) throw new Error("Non autorisé");

    const driverId = formData.get("driverId") as string;
    if (!driverId) throw new Error("Manque l'ID chauffeur");

    const driver = await prisma.driver.findUnique({
      where: { id: driverId, organization_id: session.user.organization_id }
    });

    if (!driver) throw new Error("Chauffeur introuvable dans cette organisation");

    // Fetch first client and vehicle as fallbacks to satisfy DB schema 
    // (Driver will select the real vehicle in the next step anyway)
    const client = await prisma.client.findFirst({ where: { organization_id: session.user.organization_id } });
    const vehicle = await prisma.vehicle.findFirst({ where: { organization_id: session.user.organization_id } });

    if (!client || !vehicle) {
      throw new Error("Impossible de créer une tournée : Aucun client ou véhicule par défaut configuré dans l'organisation.");
    }

    const newRun = await prisma.dailyRun.create({
      data: {
        organization_id: session.user.organization_id,
        driver_id: driver.id,
        client_id: client.id,
        vehicle_id: vehicle.id,
        date: new Date(),
        status: 'planned',
      }
    });

    newRunId = newRun.id;
  } catch (error: any) {
    console.error("Erreur createDriverRun:", error);
    return { success: false, error: error.message };
  }

  // Redirect outside of try-catch block to avoid catching NEXT_REDIRECT error
  if (newRunId) {
    revalidatePath("/driver");
    revalidatePath("/dispatch/runs");
    redirect(`/driver/runs/${newRunId}/start`);
  }
}

// DRIVER PORTAL - Unified Form Submission
export async function saveUnifiedDelivery(formData: FormData) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.organization_id) throw new Error("Non autorisé");
    const orgId = session.user.organization_id;
    const role = session.user.role; // fix P0-05

    const formDriverId = formData.get("driverId") as string; // fix P0-05
    // fix P0-05 : pour un chauffeur, on IGNORE le driverId du FormData (falsifiable)
    // et on impose le chauffeur de la session. Direction/Exploitation gardent l'override.
    let driverId = formDriverId;
    const isOverrideRole = ["admin", "owner", "dispatcher", "manager"].includes(role as string);
    if (!isOverrideRole) {
      const sessionDriver = await resolveSessionDriver();
      if (!sessionDriver) throw new Error("Profil chauffeur introuvable. Contactez l'exploitation.");
      driverId = sessionDriver.id;
    }
    const vehicleId = formData.get("vehicle_id") as string;
    const runIdsStr = formData.get("runIds") as string | null;
    const runStatsStr = formData.get("runStats") as string | null;

    if (!runIdsStr || !runStatsStr) {
      throw new Error("Données de livraison invalides");
    }

    const kmStart = Number(formData.get("km_start")) || 0;
    const kmEnd = Number(formData.get("km_end")) || 0;
    const fuelLiters = Number(formData.get("fuel_liters")) || 0;
    const fuelPriceStr = formData.get("fuel_price");
    const fuelPriceInput = fuelPriceStr ? Number(fuelPriceStr) : null;
    const fuelReceiptFile = formData.get("fuel_receipt") as File | null;

    let receiptUrl: string | null = null;
    if (fuelReceiptFile && fuelReceiptFile.size > 0) {
       receiptUrl = `/uploads/${orgId}/fuel/${fuelReceiptFile.name.replace(/[^a-zA-Z0-9.-]/g, '_')}`;
    }

    const runIds: string[] = JSON.parse(runIdsStr);
    const runStats: Record<string, { loaded: string, returned: string, relay: string, collected: string }> = JSON.parse(runStatsStr);

    // fix P0-08 : la date saisie/planifiée (champ "date" du FormData) doit primer sur la date serveur.
    // On la normalise à minuit UTC du jour saisi (même logique que createRun) pour éviter le décalage TZ.
    // Repli : date existante du run planifié, puis aujourd'hui en dernier recours (calculé par run dans la boucle).
    const dateInput = formData.get("date") as string | null;
    let formRunDate: Date | null = null;
    if (dateInput) {
      const parsed = new Date(dateInput);
      if (!isNaN(parsed.getTime())) {
        formRunDate = new Date(Date.UTC(parsed.getFullYear(), parsed.getMonth(), parsed.getDate()));
      }
    }

    // Garde-fou de saisie. Ce chemin n'en avait aucun : ni kilometrage, ni colis.
    // Les deux fautes qui ont le plus coute a la base (un compteur saisi en
    // entier au lieu de la difference, un total de colis superieur au
    // chargement) entraient ici sans que rien ne les arrete.
    const kmBlocageUnified = blockingMessage({ km_start: kmStart, km_end: kmEnd });
    if (kmBlocageUnified) throw new Error(kmBlocageUnified);
    const kmAVerifierUnified = kmNonConfirmes(kmStart, kmEnd, formData.get("km_verifie"));
    if (kmAVerifierUnified) throw new Error(kmAVerifierUnified);

    let isFirstIteration = true;

    for (const id of runIds) {
      const stats = runStats[id] || { loaded: '0', returned: '0', relay: '0', collected: '0' };
      const loaded = Number(stats.loaded) || 0;
      const returned = Number(stats.returned) || 0;
      const relay = Number(stats.relay) || 0;
      const collected = Number(stats.collected) || 0;
      const delivered = Math.max(0, loaded - returned);

      const colisBlocageUnified = blockingMessage({
        packages_loaded: loaded,
        packages_delivered: delivered,
        packages_returned: returned,
      });
      if (colisBlocageUnified) throw new Error(colisBlocageUnified);

      const notes = `Détails saisis via UnifiedApp: ${loaded}C/${delivered}L/${returned}R - Relais:${relay} - Collectes:${collected}`;
      const routeNumber = formData.get("route_number") as string | null;

      const driver = await prisma.driver.findFirst({ where: { id: driverId, organization_id: orgId } });
      const vehicle = await prisma.vehicle.findFirst({ where: { id: vehicleId, organization_id: orgId } });
      if (!driver || !vehicle) throw new Error("Chauffeur ou véhicule introuvable dans votre société.");
      
      const existingRun = await prisma.dailyRun.findUnique({ where: { id } });
      // SECURITY CHECK: Verify Ownership of Run Entity to prevent Cross-Tenant IDOR bleeding
      if (!existingRun || existingRun.organization_id !== orgId) continue;
      // fix P0-05 : pour un chauffeur, le run doit lui appartenir (driverId déjà forcé à la session).
      if (!isOverrideRole && existingRun.driver_id !== driverId) continue;

      let client = await prisma.client.findUnique({ where: { id: existingRun.client_id }, include: { rate_cards: true }});
      if (!client) throw new Error("Client manquant pour la tournée.");

      let rateCardToUse = client?.rate_cards?.[0];
      if (existingRun && existingRun.rate_card_id) {
         rateCardToUse = await prisma.rateCard.findUnique({ where: { id: existingRun.rate_card_id } }) || rateCardToUse;
      }

      const base_flat = Number(rateCardToUse?.base_daily_flat || 0);
      const price_stop = Number(rateCardToUse?.unit_price_stop || 0);
      const price_parcel = Number(rateCardToUse?.unit_price_package || 0);
      const bonus_relay = Number(rateCardToUse?.bonus_relay_point || 0);
      const price_km = Number((rateCardToUse as { unit_price_km?: unknown } | null | undefined)?.unit_price_km || 0);
      
      // Meme derivation que la cloture dispatch, depuis finance.ts. Cet ecran
      // prelevait les relais sur le chargement : il SOUS-facturait de 20 % des
      // que des relais etaient saisis. Il n'a jamais servi (0 tournee sur 2 569),
      // mais le premier qui s'en serait servi ne l'aurait pas vu.
      const { directDelivered: direct_delivered, relayDelivered: relay_delivered } =
        deriveDeliveredPackages({ loaded, relayPlanned: relay, returned });
      // Kilometres factures. Certains donneurs d'ordre paient la distance : le
      // kilometrage ne doit alors etre compte QU'UNE FOIS, sur la tournee qui
      // le porte, sinon un meme trajet serait facture a chaque client de la
      // journee.
      const km_factures = isFirstIteration ? Math.max(0, kmEnd - kmStart) : 0;
      const revenue_calculated = computeRunRevenue({ rate_card: { base_daily_flat: base_flat, unit_price_stop: price_stop, unit_price_package: price_parcel, bonus_relay_point: bonus_relay, unit_price_km: price_km }, packages_delivered: direct_delivered, packages_relay: relay_delivered, packages_advised_relay: 0, stops_completed: collected, km_total: km_factures });

      // fix P0-08 / P0-09 : date métier effective de la tournée = date saisie (formRunDate),
      // sinon date du run déjà planifié (existingRun.date), sinon aujourd'hui en dernier recours.
      const effectiveRunDate = formRunDate ?? (existingRun.date ? new Date(existingRun.date) : new Date());

      // Driver & Fleet Avoid Double Counting
      // fix P0-09 : bornes du jour calculées sur la DATE MÉTIER de la tournée (pas la date serveur)
      // pour éviter de réimputer salaire journalier + part fixe véhicule lors d'une clôture après minuit.
      const startOfDay = new Date(effectiveRunDate);
      startOfDay.setUTCHours(0, 0, 0, 0);
      const endOfDay = new Date(effectiveRunDate);
      endOfDay.setUTCHours(23, 59, 59, 999);

      let cost_driver = 0;
      let cost_vehicle = 0;
      let cost_fuel = 0;
      let km_diff = 0;
      let actual_fuel_price = 1.80;

      if (isFirstIteration) {
        const priorDriverRuns = await prisma.dailyRun.count({
          where: { organization_id: orgId, driver_id: driverId, date: { gte: startOfDay, lte: endOfDay }, id: { not: id }, status: 'completed' }
        });
        const isWorkingDayRun = countWorkingDays(new Date(effectiveRunDate), new Date(effectiveRunDate)) > 0; // fix P0-09
        cost_driver = driverCostFor(driver, direct_delivered + relay_delivered, priorDriverRuns === 0, isWorkingDayRun);

        const priorVehicleRuns = await prisma.dailyRun.count({
          where: { organization_id: orgId, vehicle_id: vehicleId, date: { gte: startOfDay, lte: endOfDay }, id: { not: id }, status: 'completed' }
        });

        const base_fleet_cost = (priorVehicleRuns > 0 || !isWorkingDayRun) ? 0 : (Number(vehicle?.fixed_monthly_cost || 0) + Number(vehicle?.rental_monthly_cost || 0) + Number(vehicle?.insurance_monthly_cost || 0)) / 25.33;
        km_diff = Math.max(0, kmEnd - kmStart);
        const variable_fleet_cost = vehicle?.ownership_type === 'rented' ? 0 : km_diff * Number(vehicle?.internal_cost_per_km || 0);

        let penalty_cost = 0;
        if (vehicle?.ownership_type === 'rented' && vehicle?.monthly_km_limit && vehicle.monthly_km_limit > 0) {
            const nowForMonth = new Date(effectiveRunDate); // fix P0-09 : fenêtre mensuelle alignée sur la date métier (cf. createRun)
            const monthStart = new Date(nowForMonth.getFullYear(), nowForMonth.getMonth(), 1);
            const monthEnd = new Date(nowForMonth.getFullYear(), nowForMonth.getMonth() + 1, 0, 23, 59, 59, 999);
            
            const priorRunsThisMonth = await prisma.dailyRun.findMany({
                where: {
                    organization_id: orgId,
                    vehicle_id: vehicleId,
                    date: { gte: monthStart, lte: monthEnd },
                    id: { not: id },
                    status: 'completed'
                },
                select: { km_start: true, km_end: true }
            });
            const previousTotal = priorRunsThisMonth.reduce((sum: number, r: any) => sum + Math.max(0, (r.km_end || 0) - (r.km_start ?? r.km_end ?? 0)), 0);
            const limit = Number(vehicle.monthly_km_limit);
            const extraCost = Number(vehicle.extra_km_cost || 0.18);
            
            if (previousTotal >= limit) {
                penalty_cost = km_diff * extraCost;
            } else if (previousTotal + km_diff > limit) {
                penalty_cost = ((previousTotal + km_diff) - limit) * extraCost;
            }
        }

        cost_vehicle = base_fleet_cost + variable_fleet_cost + penalty_cost;
        
        if (fuelLiters > 0) {
          const org = await prisma.organization.findUnique({ where: { id: orgId } });
          actual_fuel_price = fuelPriceInput ? fuelPriceInput : (org?.settings_json ? ((org.settings_json as any).fuel_price_per_liter || 1.80) : 1.80);
          cost_fuel = fuelLiters * actual_fuel_price;
        }
        // Meme regle que partout : la tournee porte sa part au kilometre.
        const tauxCarbU = await fuelRateFor(orgId, vehicleId);
        const repartiCarbU = allocateFuelCost(km_diff, tauxCarbU);
        if (repartiCarbU !== null) cost_fuel = repartiCarbU;

        if (!receiptUrl) {
           const existingFuelLog = await prisma.fuelLog.findFirst({ where: { organization_id: orgId, run_id: id } });
           if (existingFuelLog) receiptUrl = existingFuelLog.receipt_url;
        }
      }
      
      const margin_net = revenue_calculated - cost_driver - cost_vehicle - cost_fuel;

      const runData = {
        organization_id: orgId,
        driver_id: driverId,
        vehicle_id: vehicleId,
        date: effectiveRunDate, // fix P0-08 : conserver la date saisie/planifiée, ne pas écraser par la date serveur
        status: 'completed',
        run_code: routeNumber && routeNumber.trim() !== '' ? routeNumber : (existingRun.run_code || null),
        km_start: kmStart,
        km_end: kmEnd,
        km_total: km_diff,
        fuel_consumed_liters: isFirstIteration ? fuelLiters : 0,
        packages_loaded: loaded,
        packages_returned: returned,
        packages_delivered: direct_delivered,
        packages_relay: relay_delivered,
        stops_completed: collected,
        notes: notes,
        return_time: new Date(),
        revenue_calculated,
        cost_driver,
        cost_vehicle,
        cost_fuel,
        margin_net,
        client_id: client.id
      };

      const savedRun = await prisma.dailyRun.update({
        where: { id },
        data: runData
      });

      const operations = [];

      operations.push(prisma.fuelLog.deleteMany({ where: { organization_id: orgId, run_id: savedRun.id } }));
      operations.push(prisma.financialEntry.deleteMany({ 
          where: { 
             organization_id: orgId,
             run_id: savedRun.id, 
             category: { in: ['fuel_cost', 'delivery_revenue', 'driver_cost', 'vehicle_wear_cost'] } 
          } 
      }));

      if (isFirstIteration && fuelLiters > 0) {
         operations.push(prisma.fuelLog.create({
            data: {
              organization_id: orgId,
              vehicle_id: vehicleId,
              run_id: savedRun.id,
              total_cost: cost_fuel,
              liters: fuelLiters,
              price_per_liter: actual_fuel_price,
              fueled_at: new Date(),
              receipt_url: receiptUrl,
            }
         }));
      }

      const ledgerEntries = [
          {
            organization_id: orgId,
            vehicle_id: vehicleId,
            driver_id: driverId,
            client_id: client.id,
            run_id: savedRun.id,
            entry_type: 'revenue',
            category: 'delivery_revenue',
            amount: revenue_calculated,
            entry_date: new Date(),
            description: `Chiffre d'Affaires - Tournée ${savedRun.run_code || savedRun.id}`
          }
      ];

      if (cost_driver > 0) {
          ledgerEntries.push({
            organization_id: orgId,
            vehicle_id: vehicleId,
            driver_id: driverId,
            client_id: client.id,
            run_id: savedRun.id,
            entry_type: 'cost',
            category: 'driver_cost',
            amount: cost_driver,
            entry_date: new Date(),
            description: `Coût Chauffeur - Tournée ${savedRun.run_code || savedRun.id}`
          });
      }

      if (cost_vehicle > 0) {
          ledgerEntries.push({
            organization_id: orgId,
            vehicle_id: vehicleId,
            driver_id: driverId,
            client_id: client.id,
            run_id: savedRun.id,
            entry_type: 'cost',
            category: 'vehicle_wear_cost',
            amount: cost_vehicle,
            entry_date: new Date(),
            description: `Coût Véhicule (fixe + km) - Tournée ${savedRun.run_code || savedRun.id}`
          });
      }

      if (cost_fuel > 0) {
          ledgerEntries.push({
            organization_id: orgId,
            vehicle_id: vehicleId,
            driver_id: driverId,
            client_id: client.id,
            run_id: savedRun.id,
            entry_type: 'cost',
            category: 'fuel_cost',
            amount: cost_fuel,
            entry_date: new Date(),
            description: `Fuel end of run ${savedRun.id}`
          });
      }

      operations.push(prisma.financialEntry.createMany({
          data: ledgerEntries
      }));

      operations.push(prisma.eventsLog.create({
          data: {
            organization_id: orgId,
            run_id: savedRun.id,
            event_type: 'run_completed',
            metadata_json: {
               km_end: kmEnd, 
               stops_completed: collected, 
               revenue_calculated, 
               cost_vehicle, 
               cost_fuel,
               cost_driver,
               margin_net
            }
          }
      }));

      if (isFirstIteration) {
          const old_km_diff_val = Number(existingRun.km_total || 0);
          const km_delta = km_diff - old_km_diff_val;
          if (km_delta !== 0) {
              operations.push(prisma.vehicle.update({
                  where: { id: vehicleId },
                  data: { current_km: Math.max(0, (vehicle?.current_km || 0) + km_delta) }
              }));
          }
      }

      await prisma.$transaction(operations);
      
      isFirstIteration = false;
    }

    revalidatePath("/driver");
    revalidatePath("/driver/deliveries");
    revalidatePath("/dispatch/dashboard");
    revalidatePath("/dispatch/runs");
    
    return { success: true };
  } catch (error: any) {
    console.error("Erreur saveUnifiedDelivery:", error);
    return { success: false, error: error.message || "Erreur lors de l'enregistrement de la livraison" };
  }
}

// HR DOCUMENTS - Upload Document (MVP Simulation)
export async function uploadHrDocument(formData: FormData) {
  try {
    await requireRole(["hr"]);
    const session = await getServerSession(authOptions);
    if (!session?.user?.organization_id) throw new Error("Non autorisé");
    const orgId = session.user.organization_id;

    const driverId = formData.get("driverId") as string;
    const documentType = formData.get("documentType") as string;
    const title = formData.get("title") as string;
    const file = formData.get("file") as File;

    if (!driverId || !documentType || !title || !file) {
      throw new Error("Veuillez fournir toutes les informations du document (fichier, titre, type).");
    }

    // Since we don't have a real file storage bucket for this MVP,
    // we simulate an upload by generating a fake URL or saving a base64 string if it's very small.
    // For large PDFs, we should just save the file name to simulate it.
    const fakeUrl = `/uploads/${orgId}/${driverId}/${file.name.replace(/[^a-zA-Z0-9.-]/g, '_')}`;

    await prisma.hrDocument.create({
      data: {
        organization_id: orgId,
        driver_id: driverId,
        document_type: documentType,
        title: title,
        file_url: fakeUrl,
      }
    });

    revalidatePath("/dispatch/hr");
    return { success: true };
  } catch (error: any) {
    console.error("Erreur uploadHrDocument:", error);
    return { success: false, error: error.message || "Erreur lors de l'upload du document RH." };
  }
}

// HR DOCUMENTS - Delete Document
export async function deleteHrDocument(documentId: string) {
  try {
    await requireRole(["hr"]);
    const session = await getServerSession(authOptions);
    if (!session?.user?.organization_id) throw new Error("Non autorisé");
    const orgId = session.user.organization_id;

    const doc = await prisma.hrDocument.findUnique({
      where: { id: documentId }
    });

    if (!doc || doc.organization_id !== orgId) {
      throw new Error("Document introuvable ou vous n'avez pas les droits.");
    }

    await prisma.hrDocument.delete({
      where: { id: documentId }
    });

    revalidatePath("/dispatch/hr");
    return { success: true };
  } catch (error: any) {
    console.error("Erreur deleteHrDocument:", error);
    return { success: false, error: error.message || "Erreur lors de la suppression du document." };
  }
}

// deleted old reportVehicleDamage

export async function setVehicleAppointment(vehicleId: string, date: string, nature: string) {
  await requireRole(["dispatcher", "manager"]);
  const session = await getServerSession(authOptions);
  if (!session?.user?.organization_id) {
    return { success: false, error: "Non autorisé" };
  }

  try {
    await prisma.vehicle.update({
      where: { id: vehicleId, organization_id: session.user.organization_id },
      data: {
        next_appointment_date: date ? new Date(date) : null,
        next_appointment_nature: nature || null,
      }
    });
    
    revalidatePath("/dispatch/runs");
    revalidatePath("/dispatch/dashboard");
    return { success: true };
  } catch (error: any) {
    console.error("Failed to set vehicle appointment:", error);
    return { success: false, error: error.message || "Erreur lors de la définition du RDV." };
  }
}

/**
 * Server Action: Enregistrer une pénalité financière pour un chauffeur (RH)
 */
export async function recordDriverPenalty(formData: FormData) {
  try {
    await requireRole(["hr"]);
    const session = await getServerSession(authOptions);
    if (!session?.user?.organization_id) throw new Error("Non autorisé");
    const orgId = session.user.organization_id;

    const driver_id = formData.get("driver_id") as string;
    const amount = Number(formData.get("amount"));
    const date_input = formData.get("date") as string;
    const description = formData.get("description") as string;

    if (!driver_id || isNaN(amount) || amount <= 0 || !date_input) {
      throw new Error("Veuillez remplir les informations de pénalité correctement.");
    }

    const ownedP = await prisma.driver.findFirst({ where: { id: driver_id, organization_id: orgId }, select: { id: true } });
    if (!ownedP) throw new Error("Chauffeur introuvable dans votre société.");

    const penaltyDate = new Date(date_input);

    await prisma.$transaction(async (tx) => {
      // 1. Create a Financial Entry to deduct from company profitability / calculate driver cost
      await tx.financialEntry.create({
        data: {
          organization_id: orgId,
          driver_id: driver_id,
          entry_type: 'cost',
          category: 'penalty',
          amount: amount,
          description: `Pénalité chauffeur: ${description || 'Non précisé'}`,
          entry_date: penaltyDate
        }
      });

      // 2. Create an HR Event to display in the HR dashboard
      await tx.hrEvent.create({
        data: {
          organization_id: orgId,
          driver_id: driver_id,
          event_type: 'sanction',
          start_date: penaltyDate,
          end_date: penaltyDate,
          notes: `Pénalité financière de ${amount}€: ${description || ''}`,
          status: 'active'
        }
      });
    });

    revalidatePath("/dispatch/hr");
    revalidatePath("/dispatch/dashboard"); // Because of direction graphs
    return { success: true };
  } catch (error: any) {
    console.error("Erreur recordDriverPenalty:", error);
    return { success: false, error: error.message || "Erreur lors de l'enregistrement de la pénalité." };
  }
}

export async function updateDriverPenalty(formData: FormData) {
  try {
    await requireRole(["hr"]);
    const session = await getServerSession(authOptions);
    if (!session?.user?.organization_id) throw new Error("Non autorisé");
    const orgId = session.user.organization_id;

    const event_id = formData.get("event_id") as string;
    const driver_id = formData.get("driver_id") as string;
    const amount = Number(formData.get("amount"));
    const date_input = formData.get("date") as string;
    const old_date_input = formData.get("old_date") as string;
    const description = formData.get("description") as string;

    if (!event_id || !driver_id || isNaN(amount) || amount <= 0 || !date_input || !old_date_input) {
      throw new Error("Veuillez remplir les informations de pénalité correctement.");
    }

    const newDate = new Date(date_input);
    const oldDateBoundStart = new Date(old_date_input);
    oldDateBoundStart.setHours(0,0,0,0);
    const oldDateBoundEnd = new Date(old_date_input);
    oldDateBoundEnd.setHours(23,59,59,999);

    await prisma.$transaction(async (tx) => {
      // Update HrEvent
      await tx.hrEvent.updateMany({
        where: { id: event_id, organization_id: orgId },
        data: {
          start_date: newDate,
          end_date: newDate,
          notes: `Pénalité financière de ${amount}€: ${description || ''}`
        }
      });
      // Try resolving related financial entry and update IT too
      await tx.financialEntry.updateMany({
        where: {
          organization_id: orgId,
          driver_id: driver_id,
          category: 'penalty',
          entry_type: 'cost',
          entry_date: {
             gte: oldDateBoundStart,
             lte: oldDateBoundEnd
          }
        },
        data: {
          amount: amount,
          entry_date: newDate,
          description: `Pénalité chauffeur: ${description || 'Non précisé'}`
        }
      });
    });

    revalidatePath("/dispatch/hr");
    revalidatePath("/dispatch/dashboard");
    return { success: true };
  } catch (error: any) {
    console.error("Erreur updateDriverPenalty:", error);
    return { success: false, error: error.message || "Erreur lors de la modification de la pénalité." };
  }
}

export async function deleteDriverPenalty(eventId: string) {
  try {
    await requireRole(["hr"]);
    const session = await getServerSession(authOptions);
    if (!session?.user?.organization_id) throw new Error("Non autorisé");
    const orgId = session.user.organization_id;

    if (!eventId) throw new Error("ID de l'événement manquant.");

    const event = await prisma.hrEvent.findFirst({
        where: { id: eventId, organization_id: orgId }
    });
    if (!event) throw new Error("Evénement non trouvé.");

    const dateBoundStart = new Date(event.start_date);
    dateBoundStart.setHours(0,0,0,0);
    const dateBoundEnd = new Date(event.start_date);
    dateBoundEnd.setHours(23,59,59,999);

    await prisma.$transaction(async (tx) => {
        await tx.hrEvent.deleteMany({
          where: { id: eventId }
        });
        await tx.financialEntry.deleteMany({
          where: {
            organization_id: orgId,
            driver_id: event.driver_id,
            category: 'penalty',
            entry_type: 'cost',
            entry_date: {
                gte: dateBoundStart,
                lte: dateBoundEnd
            }
          }
        });
    });

    revalidatePath("/dispatch/hr");
    revalidatePath("/dispatch/dashboard");
    return { success: true };
  } catch (error: any) {
    console.error("Erreur deleteDriverPenalty:", error);
    return { success: false, error: error.message || "Erreur lors de la suppression de la pénalité." };
  }
}

/**
 * Un chauffeur ne peut pas etre en conge et rouler le meme jour. Renvoie
 * l'avertissement a afficher, ou null. On previent sans interdire : une
 * tournee peut avoir ete saisie sur le mauvais chauffeur, et c'est alors
 * l'absence qui dit vrai.
 */
async function tourneesPendantAbsence(
  orgId: string,
  driverId: string,
  eventType: string,
  debut: Date,
  fin: Date
): Promise<string | null> {
  if (!estNonTravaille(eventType)) return null;
  const finDeJournee = new Date(fin);
  finDeJournee.setUTCHours(23, 59, 59, 999);
  const nb = await prisma.dailyRun.count({
    where: { organization_id: orgId, driver_id: driverId, date: { gte: debut, lte: finDeJournee } },
  });
  if (nb === 0) return null;
  return `Ce chauffeur a déjà ${nb} tournée${nb > 1 ? "s" : ""} sur cette période. Vérifiez les dates, ou enregistrez quand même.`;
}

/**
 * Server Action: Enregistrer une absence ou un congé pour un chauffeur (RH)
 */
export async function recordDriverAbsence(formData: FormData) {
  try {
    await requireRole(["hr", "dispatcher", "manager"]);
    const session = await getServerSession(authOptions);
    if (!session?.user?.organization_id) throw new Error("Non autorisé");
    const orgId = session.user.organization_id;

    const driver_id = formData.get("driver_id") as string;
    const event_type = formData.get("event_type") as string;
    const start_date = formData.get("start_date") as string;
    const raw_end_date = formData.get("end_date") as string;
    const end_date = raw_end_date?.trim() || "";
    const notes = formData.get("notes") as string;

    if (!driver_id || !start_date || !event_type) {
      throw new Error("Veuillez remplir les informations requises.");
    }

    // Garde-fou : une absence sans date de fin etait comptee chaque jour, sans
    // fin, dans les couts. Verifie ici, ou le navigateur ne peut pas le contourner.
    const periodeRefusee = periodeAbsenceRefusee(start_date, end_date);
    if (periodeRefusee) throw new Error(periodeRefusee);

    const newStart = new Date(start_date);
    const newEnd = new Date(end_date);

    const ownedA = await prisma.driver.findFirst({ where: { id: driver_id, organization_id: orgId }, select: { id: true } });
    if (!ownedA) throw new Error("Chauffeur introuvable dans votre société.");

    // Checking for collisions
    const overlap = await prisma.hrEvent.findFirst({
      where: {
        organization_id: orgId,
        driver_id: driver_id,
        event_type: { in: ['sick_leave', 'vacation', 'absence', 'presence'] },
        OR: [
          {
            start_date: { lte: newEnd },
            end_date: { not: null, gte: newStart }
          },
          {
            end_date: null,
            start_date: { gte: newStart, lte: newEnd }
          }
        ]
      }
    });

    if (overlap) {
      throw new Error("Un événement RH (absence, maladie, congé ou présence manuelle) existe déjà sur cette période pour ce chauffeur.");
    }

    const conflitTournees = await tourneesPendantAbsence(orgId, driver_id, event_type, newStart, newEnd);
    if (conflitTournees && formData.get("confirmer_tournees") !== "oui") {
      return { success: false, aConfirmer: true, error: conflitTournees };
    }

    await prisma.hrEvent.create({
      data: {
        organization_id: orgId,
        driver_id: driver_id,
        event_type: event_type,
        start_date: newStart,
        end_date: newEnd,
        notes: notes || null,
        status: 'active'
      }
    });

    revalidatePath("/dispatch/hr");
    revalidatePath("/dispatch/runs");
    revalidatePath("/dispatch/dashboard");
    return { success: true };
  } catch (error: any) {
    console.error("Erreur recordDriverAbsence:", error);
    return { success: false, error: error.message || "Erreur lors de l'enregistrement de l'absence." };
  }
}

/**
 * Garde-fou : régularise en UN clic le statut d'une journée pour un chauffeur SALARIÉ non affecté.
 * Statuts autorisés : 'vacation' (congé), 'sick_leave' (maladie), 'absence' (absence injustifiée = non payée).
 * Accessible Direction / RH / Exploitation. Refuse les indépendants (ils ne coûtent que lorsqu'ils roulent).
 */
export async function regularizeUnassignedDriver(formData: FormData) {
  try {
    const session = await requireRole(["hr", "dispatcher", "manager"]);
    const orgId = session.user.organization_id;

    const driver_id = formData.get("driver_id") as string;
    const event_type = formData.get("event_type") as string;
    const day = formData.get("day") as string; // YYYY-MM-DD

    if (!driver_id || !day || !["vacation", "sick_leave", "absence"].includes(event_type)) {
      return { success: false, error: "Paramètres invalides." };
    }

    const driver = await prisma.driver.findFirst({
      where: { id: driver_id, organization_id: orgId },
      select: { id: true, worker_type: true },
    });
    if (!driver) return { success: false, error: "Chauffeur introuvable dans votre société." };
    if ((driver as any).worker_type === "independant") {
      return { success: false, error: "Inutile pour un indépendant : il ne coûte que les jours où il roule." };
    }

    const dayStart = new Date(`${day}T00:00:00.000Z`);
    const dayEnd = new Date(`${day}T23:59:59.999Z`);

    // Collision : un statut RH couvre-t-il déjà ce jour ?
    const overlap = await prisma.hrEvent.findFirst({
      where: {
        driver_id,
        organization_id: orgId,
        event_type: { in: ["sick_leave", "vacation", "absence", "presence"] },
        status: "active",
        start_date: { lte: dayEnd },
        OR: [{ end_date: { gte: dayStart } }, { end_date: null, start_date: { gte: dayStart } }],
      },
    });
    if (overlap) return { success: false, error: "Un statut existe déjà pour ce chauffeur ce jour-là." };

    const created = await prisma.hrEvent.create({
      data: {
        organization_id: orgId,
        driver_id,
        event_type,
        start_date: dayStart,
        end_date: dayStart, // statut d'UNE seule journée
        status: "active",
        notes: "Régularisé via le garde-fou (salarié non affecté)",
      },
      select: { id: true },
    });

    revalidatePath("/dispatch/dashboard");
    revalidatePath("/dispatch/runs");
    revalidatePath("/dispatch/hr");
    return { success: true, eventId: created.id };
  } catch (error: any) {
    console.error("Erreur regularizeUnassignedDriver:", error);
    return { success: false, error: error.message || "Erreur lors de la régularisation." };
  }
}

/**
 * Server Action: Mettre à jour une absence existante (RH)
 */
export async function updateDriverAbsence(formData: FormData) {
  try {
    await requireRole(["hr", "dispatcher", "manager"]);
    const session = await getServerSession(authOptions);
    if (!session?.user?.organization_id) throw new Error("Non autorisé");
    const orgId = session.user.organization_id;

    const event_id = formData.get("event_id") as string;
    const driver_id = formData.get("driver_id") as string;
    const event_type = formData.get("event_type") as string;
    const start_date = formData.get("start_date") as string;
    const raw_end_date = formData.get("end_date") as string;
    const end_date = raw_end_date?.trim() || "";
    const notes = formData.get("notes") as string;

    if (!event_id || !driver_id || !start_date || !event_type) {
      throw new Error("Veuillez remplir les informations requises.");
    }

    // Garde-fou : une absence sans date de fin etait comptee chaque jour, sans
    // fin, dans les couts. Verifie ici, ou le navigateur ne peut pas le contourner.
    const periodeRefusee = periodeAbsenceRefusee(start_date, end_date);
    if (periodeRefusee) throw new Error(periodeRefusee);

    const newStart = new Date(start_date);
    const newEnd = new Date(end_date);

    const overlap = await prisma.hrEvent.findFirst({
      where: {
        organization_id: orgId,
        id: { not: event_id },
        driver_id: driver_id,
        event_type: { in: ['sick_leave', 'vacation', 'absence', 'presence'] },
        OR: [
          {
            start_date: { lte: newEnd },
            end_date: { not: null, gte: newStart }
          },
          {
            end_date: null,
            start_date: { gte: newStart, lte: newEnd }
          }
        ]
      }
    });

    if (overlap) {
      throw new Error("Un autre événement RH existe déjà sur cette période pour ce chauffeur.");
    }

    const conflitTournees = await tourneesPendantAbsence(orgId, driver_id, event_type, newStart, newEnd);
    if (conflitTournees && formData.get("confirmer_tournees") !== "oui") {
      return { success: false, aConfirmer: true, error: conflitTournees };
    }

    await prisma.hrEvent.updateMany({
      where: { id: event_id, organization_id: orgId },
      data: {
        event_type,
        start_date: newStart,
        end_date: newEnd,
        notes: notes || null
      }
    });

    revalidatePath("/dispatch/hr");
    revalidatePath("/dispatch/runs");
    revalidatePath("/dispatch/dashboard");
    return { success: true };
  } catch (error: any) {
    console.error("Erreur updateDriverAbsence:", error);
    return { success: false, error: error.message || "Erreur lors de la modification de l'absence." };
  }
}

/**
 * Server Action: Supprimer (Annuler) une absence existante (RH)
 */
export async function deleteDriverAbsence(eventId: string) {
  try {
    await requireRole(["hr", "dispatcher", "manager"]);
    const session = await getServerSession(authOptions);
    if (!session?.user?.organization_id) throw new Error("Non autorisé");
    const orgId = session.user.organization_id;

    if (!eventId) throw new Error("ID de l'événement manquant.");

    await prisma.hrEvent.deleteMany({
      where: {
        id: eventId,
        organization_id: orgId
      }
    });

    revalidatePath("/dispatch/hr");
    revalidatePath("/dispatch/runs");
    revalidatePath("/dispatch/dashboard");
    return { success: true };
  } catch (error: any) {
    console.error("Erreur deleteDriverAbsence:", error);
    return { success: false, error: error.message || "Erreur lors de la suppression de l'événement." };
  }
}

/**
 * Server Action: Obtenir l'historique financier et les totaux d'un chauffeur
 */
export async function getDriverFinancialHistory(driverId: string, filterStr?: string, fromStr?: string, toStr?: string) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.organization_id) throw new Error("Non autorisé");
    const orgId = session.user.organization_id;

    let startDate = new Date();
    startDate.setHours(0, 0, 0, 0);
    let endDate = new Date();
    endDate.setHours(23, 59, 59, 999);

    if (fromStr && toStr) {
       startDate = new Date(fromStr);
       endDate = new Date(toStr);
       endDate.setHours(23, 59, 59, 999);
    } else {
       const activeFilter = filterStr || 'daily';
       const today = new Date();
       today.setHours(0, 0, 0, 0);
       if (activeFilter === 'weekly') {
          startDate.setDate(today.getDate() - 6);
       } else if (activeFilter === 'monthly') {
          startDate.setDate(today.getDate() - 29);
       }
    }

    const dateDiffMs = endDate.getTime() - startDate.getTime();
    const dateDiffDays = Math.max(1, Math.ceil(dateDiffMs / (1000 * 60 * 60 * 24)));

    // 1. Get total Pay and Fleet costs from completed runs
    const runs = await prisma.dailyRun.findMany({
      where: { 
        organization_id: orgId, 
        driver_id: driverId, 
        status: 'completed',
        date: { gte: startDate, lte: endDate }
      },
      select: { id: true, date: true, cost_driver: true, cost_vehicle: true, cost_fuel: true, revenue_calculated: true }
    });
    
    const totalPay = runs.reduce((sum, run) => sum + Number(run.cost_driver || 0), 0);
    const totalFleetCost = runs.reduce((sum, run) => sum + Number(run.cost_vehicle || 0) + Number(run.cost_fuel || 0), 0);
    const totalRevenue = runs.reduce((sum, run) => sum + Number(run.revenue_calculated || 0), 0);

    // 2. Get Damages and Penalties from FinancialEntries
    const finances = await prisma.financialEntry.findMany({
      where: { 
        organization_id: orgId, 
        driver_id: driverId,
        entry_date: { gte: startDate, lte: endDate }
      },
      orderBy: { entry_date: 'desc' }
    });

    const totalDamages = finances
      .filter(f => f.category === 'damage_cost')
      .reduce((sum, f) => sum + Number(f.amount || 0), 0);
      
    const totalPenalties = finances
      .filter(f => f.category === 'penalty')
      .reduce((sum, f) => sum + Number(f.amount || 0), 0);

    const totalMaintenance = finances
      .filter(f => f.category === 'maintenance_cost')
      .reduce((sum, f) => sum + Number(f.amount || 0), 0);

    // 3. Get Absences from HrEvent
    const hrEvents = await prisma.hrEvent.findMany({
      where: {
        organization_id: orgId,
        driver_id: driverId,
        start_date: { lte: endDate },
        OR: [
          { end_date: { gte: startDate } },
          { end_date: null, start_date: { gte: startDate } }
        ],
        status: { in: ['active', 'granted'] }
      },
      include: { driver: true }
    });

    let totalAbsenceDays = 0;
    let totalAbsenceCost = 0;
    let unjustifiedAbsenceDays = 0;
    let sickLeaveDays = 0;
    let vacationDays = 0;
    let totalBonusCost = 0;

    hrEvents.forEach(evt => {
      // Les primes sont des montants ponctuels (stockés dans notes), pas des jours d'absence.
      if (evt.event_type === 'bonus') {
        totalBonusCost += Number(evt.notes || 0);
        return;
      }
      const evtStart = evt.start_date < startDate ? startDate : evt.start_date;
      const evtFin = finEffective(evt);
      const evtEnd = evtFin > endDate ? endDate : evtFin;
      const diffTime = evtEnd.getTime() - evtStart.getTime();
      let days = diffTime >= 0 ? Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1 : 0;
      days = Math.min(days, dateDiffDays);
      
      totalAbsenceDays += days;
      
      if (evt.event_type === 'absence') unjustifiedAbsenceDays += days;
      if (evt.event_type === 'sick_leave') sickLeaveDays += days;
      if (evt.event_type === 'vacation') vacationDays += days;

      // If it's sick_leave or vacation, we assume the company still bears the daily cost of the driver
      if (evt.event_type === 'sick_leave' || evt.event_type === 'vacation') {
         const driverDailyCost = Number(evt.driver?.daily_base_cost || 0);
         totalAbsenceCost += days * driverDailyCost;
      }
    });

    const totalCompanyCost = totalPay + totalFleetCost + totalDamages + totalPenalties + totalMaintenance + totalAbsenceCost + totalBonusCost;
    const finalNetMargin = totalRevenue - totalCompanyCost;
    
    // Unique days worked
    const presentDays = new Set(runs.map(r => r.date.toISOString().split('T')[0])).size;
    // Meme calcul que la page RH. Il valait << 25 - conges de la periode >> pour
    // tout le monde, sans tenir compte de la date d'entree.
    const [leaveOrg, leaveDriver] = await Promise.all([
      prisma.organization.findUnique({ where: { id: orgId }, select: { settings_json: true } }),
      prisma.driver.findFirst({ where: { id: driverId, organization_id: orgId } }),
    ]);
    const leaveSettings = hrSettingsFor(leaveOrg);
    const leaveEvents = await prisma.hrEvent.findMany({
      where: { organization_id: orgId, driver_id: driverId, ...leaveEventsFilter(leaveSettings) },
    });
    const vacationBalance = leaveDriver
      ? computeLeaveBalance({ ...leaveDriver, hr_events: leaveEvents }, leaveSettings).balance
      : 0;

    // Last 5 runs for the UI
    const recentRuns = await prisma.dailyRun.findMany({
      where: { 
        organization_id: orgId, 
        driver_id: driverId,
        date: { gte: startDate, lte: endDate }
      },
      orderBy: { date: 'desc' },
      take: 5,
      include: {
        vehicle: { select: { plate_number: true } },
        client: { select: { name: true } }
      }
    });

    return { 
      success: true, 
      data: {
        totalRevenue,
        finalNetMargin,
        totalPay,
        totalFleetCost,
        totalDamages,
        totalPenalties,
        totalAbsenceCost,
        totalBonusCost,
        totalAbsenceDays,
        unjustifiedAbsenceDays,
        sickLeaveDays,
        vacationDays,
        presentDays,
        vacationBalance,
        totalCompanyCost,
        recentRuns: recentRuns.map(r => ({
          ...r,
          revenue_calculated: Number(r.revenue_calculated || 0),
          cost_driver: Number(r.cost_driver || 0),
          cost_vehicle: Number(r.cost_vehicle || 0),
          cost_fuel: Number(r.cost_fuel || 0),
          cost_other: Number(r.cost_other || 0),
          total_cost: Number(r.total_cost || 0),
          margin_net: Number(r.margin_net || 0),
          fuel_consumed_liters: Number(r.fuel_consumed_liters || 0),
          productivity_index: r.productivity_index ? Number(r.productivity_index) : null,
          penalty_risk_score: r.penalty_risk_score ? Number(r.penalty_risk_score) : null,
          sst_score: r.sst_score ? Number(r.sst_score) : null,
        })),
        financialEntries: finances.slice(0, 10).map(f => ({
          ...f,
          amount: Number(f.amount || 0)
        })),
        hrEvents: hrEvents.map(e => ({
          ...e,
          driver: e.driver ? {
            ...e.driver,
            daily_base_cost: Number(e.driver.daily_base_cost || 0),
            hourly_cost: e.driver.hourly_cost ? Number(e.driver.hourly_cost) : null,
            quality_rating: Number(e.driver.quality_rating || 0),
            performance_score: Number(e.driver.performance_score || 0),
          } : null
        }))
      }
    };
  } catch (error: any) {
    console.error("Erreur getDriverFinancialHistory:", error);
    return { success: false, error: "Impossible de récupérer l'historique du chauffeur." };
  }
}

/**
 * Server Action: Update Global Settings
 */
export async function updateGlobalSettings(formData: FormData) {
  try {
    await requireDirection();
    const session = await getServerSession(authOptions);
    if (!session?.user?.organization_id) throw new Error("Non autorisé.");
    const orgId = session.user.organization_id;

    const org = await prisma.organization.findUnique({ where: { id: orgId } });
    if (!org) throw new Error("Organisation introuvable.");

    const currentSettings = (org.settings_json as any) || {};

    const parseFormNumber = (key: string, fallback: number) => {
      const val = formData.get(key);
      if (val === null || val === undefined || val === '') return fallback;
      const parsed = Number(String(val).replace(',', '.'));
      return isNaN(parsed) ? fallback : parsed;
    };

    const updatedSettings = {
      ...currentSettings,
      cost_rent: parseFormNumber("cost_rent", 0),
      cost_office_salaries: parseFormNumber("cost_office_salaries", 0),
      cost_admin_vehicles: parseFormNumber("cost_admin_vehicles", 0),
      cost_software: parseFormNumber("cost_software", 0),
      cost_insurances: parseFormNumber("cost_insurances", 0),
      cost_fees: parseFormNumber("cost_fees", 0),
      cost_others: parseFormNumber("cost_others", 0),
      fuel_price_per_km: parseFormNumber("fuel_price_per_km", 0.18),
      fuel_price_per_liter: parseFormNumber("fuel_price_per_liter", 1.80),
    };

    const monthly_total_fixed_costs = 
      updatedSettings.cost_rent + 
      updatedSettings.cost_office_salaries + 
      updatedSettings.cost_admin_vehicles + 
      updatedSettings.cost_software + 
      updatedSettings.cost_insurances + 
      updatedSettings.cost_fees + 
      updatedSettings.cost_others;

    updatedSettings.monthly_total_fixed_costs = monthly_total_fixed_costs;

    await prisma.organization.update({
      where: { id: orgId },
      data: { settings_json: updatedSettings }
    });

    revalidatePath("/dispatch/settings");
    revalidatePath("/dispatch/dashboard");
    revalidatePath("/dispatch/runs");
    revalidatePath("/dispatch/analytics");
    return { success: true };
  } catch (error: any) {
    console.error("Erreur updateGlobalSettings:", error);
    return { success: false, error: error.message || "Erreur lors de la mise à jour." };
  }
}

/**
 * Server Action: Update Tariffs
 */
export async function updateTariffs(formData: FormData) {
  try {
    await requireDirection();
    const session = await getServerSession(authOptions);
    if (!session?.user?.organization_id) throw new Error("Non autorisé.");
    const orgId = session.user.organization_id;

    const client = await prisma.client.findFirst({
      where: { organization_id: orgId },
      include: { rate_cards: true }
    });

    if (!client) throw new Error("Client introuvable.");

    const parseFormNumber = (key: string, fallback: number) => {
      const val = formData.get(key);
      if (val === null || val === undefined || val === '') return fallback;
      const parsed = Number(String(val).replace(',', '.'));
      return isNaN(parsed) ? fallback : parsed;
    };

    const unit_price_package = parseFormNumber("unit_price_package", 0);
    const bonus_relay_point = parseFormNumber("bonus_relay_point", 0);
    const unit_price_stop = parseFormNumber("unit_price_stop", 0);
    const base_daily_flat = parseFormNumber("base_daily_flat", 0);

    let targetRateCardId;
    if (client.rate_cards && client.rate_cards.length > 0) {
      targetRateCardId = client.rate_cards[0].id;
      await prisma.rateCard.update({
        where: { id: targetRateCardId },
        data: {
          unit_price_package,
          bonus_relay_point,
          unit_price_stop,
          base_daily_flat
        }
      });
    } else {
      await prisma.rateCard.create({
        data: {
          organization_id: orgId,
          client_id: client.id,
          name: "Tarif par défaut",
          unit_price_package,
          bonus_relay_point,
          unit_price_stop,
          base_daily_flat
        }
      });
    }

    revalidatePath("/dispatch/settings");
    revalidatePath("/dispatch/runs");
    revalidatePath("/driver");
    return { success: true };
  } catch (error: any) {
    console.error("Erreur updateTariffs:", error);
    return { success: false, error: error.message || "Erreur lors de la mise à jour." };
  }
}

export async function createClient(formData: FormData) {
  try {
    await requireDirection();
    const session = await getServerSession(authOptions);
    if (!session?.user?.organization_id) throw new Error("Non autorisé");
    const orgId = session.user.organization_id;

    const name = formData.get("name") as string;
    const client_code = formData.get("client_code") as string || null;
    const billing_contact_email = formData.get("billing_contact_email") as string || null;

    if (!name) throw new Error("Le nom du client est requis.");

    const newClient = await prisma.client.create({
      data: {
        organization_id: orgId,
        name,
        client_code,
        billing_contact_email,
        status: "active"
      }
    });

    await prisma.rateCard.create({
      data: {
        organization_id: orgId,
        client_id: newClient.id,
        name: "Tarif standard " + name,
        base_daily_flat: 0,
        unit_price_stop: 0,
        unit_price_package: 0,
        bonus_relay_point: 0
      }
    });

    revalidatePath("/dispatch/runs");
    revalidatePath("/dispatch/settings");
    return { success: true, clientId: newClient.id };
  } catch (error: any) {
    console.error("Erreur createClient:", error);
    return { success: false, error: error.message || "Erreur serveur" };
  }
}

export async function createZone(formData: FormData) {
  try {
    await requireRole(["dispatcher", "manager"]); // fix EXPLOITATION : action de la page Exploitation & Flotte, ouverte au dispatcher/manager (Direction passe toujours)
    const session = await getServerSession(authOptions);
    if (!session?.user?.organization_id) throw new Error("Non autorisé");
    const orgId = session.user.organization_id;

    const name = formData.get("name") as string;
    const code = formData.get("code") as string || null;
    const zone_type = formData.get("zone_type") as string || "urban";

    if (!name) throw new Error("Le nom de la zone est requis.");

    const newZone = await prisma.zone.create({
      data: {
        organization_id: orgId,
        name,
        code,
        zone_type,
        status: "active"
      }
    });

    revalidatePath("/dispatch/runs");
    return { success: true, zoneId: newZone.id };
  } catch (error: any) {
    console.error("Erreur createZone:", error);
    return { success: false, error: error.message || "Erreur serveur" };
  }
}

export async function deleteClient(formData: FormData) {
  try {
    await requireDirection();
    const session = await getServerSession(authOptions);
    if (!session?.user?.organization_id) throw new Error("Non autorisé");
    const orgId = session.user.organization_id;

    const client_id = formData.get("client_id") as string;
    if (!client_id) throw new Error("ID du client requis.");

    // Optionally check if runs exist
    const runsCount = await prisma.dailyRun.count({ where: { organization_id: orgId, client_id } });
    if (runsCount > 0) {
      throw new Error("Impossible de supprimer ce client car des tournées lui sont associées.");
    }

    await prisma.client.delete({
      where: { id: client_id, organization_id: orgId }
    });

    revalidatePath("/dispatch/settings");
    revalidatePath("/dispatch/runs");
    return { success: true };
  } catch (error: any) {
    console.error("Erreur deleteClient:", error);
    return { success: false, error: error.message || "Erreur serveur" };
  }
}

export async function toggleClientStatus(formData: FormData) {
  try {
    await requireDirection();
    const session = await getServerSession(authOptions);
    if (!session?.user?.organization_id) throw new Error("Non autorisé");
    const orgId = session.user.organization_id;

    const client_id = formData.get("client_id") as string;
    const new_status = formData.get("status") as string;
    if (!client_id || !new_status) throw new Error("ID du client et statut requis.");

    await prisma.client.update({
      where: { id: client_id, organization_id: orgId },
      data: { status: new_status }
    });

    revalidatePath("/dispatch/runs");
    revalidatePath("/dispatch/settings");
    return { success: true };
  } catch (error: any) {
    console.error("Erreur toggleClientStatus:", error);
    return { success: false, error: error.message || "Erreur serveur" };
  }
}

export async function deleteZone(formData: FormData) {
  try {
    await requireRole(["dispatcher", "manager"]); // fix EXPLOITATION : action de la page Exploitation & Flotte, ouverte au dispatcher/manager (Direction passe toujours)
    const session = await getServerSession(authOptions);
    if (!session?.user?.organization_id) throw new Error("Non autorisé");
    const orgId = session.user.organization_id;

    const zone_id = formData.get("zone_id") as string;
    if (!zone_id) throw new Error("ID de la zone requis.");

    const runsCount = await prisma.dailyRun.count({ where: { organization_id: orgId, zone_id } });
    if (runsCount > 0) {
      throw new Error("Impossible de supprimer cette zone car des tournées lui sont associées.");
    }

    await prisma.zone.delete({
      where: { id: zone_id, organization_id: orgId }
    });

    revalidatePath("/dispatch/runs");
    return { success: true };
  } catch (error: any) {
    console.error("Erreur deleteZone:", error);
    return { success: false, error: error.message || "Erreur serveur" };
  }
}

/**
 * Server Action: Update Daily Run (Mid-day metric updates & Admin Edition)
 */
export async function updateRun(formData: FormData) {
  try {
    await requireRole(["dispatcher", "manager"]);
    const session = await getServerSession(authOptions);
    if (!session || !session.user || !session.user.organization_id) throw new Error("Non autorisé.");
    const orgId = session.user.organization_id;

    const runId = formData.get("runId") as string;
    if (!runId) throw new Error("ID de tournée manquant.");

    const formDriverId = formData.get("driver_id") as string | undefined;
    const formVehicleId = formData.get("vehicle_id") as string | undefined;
    const formStatus = formData.get("status") as string | undefined;
    
    const run = await prisma.dailyRun.findUnique({
      where: { id: runId, organization_id: orgId },
      include: { 
         driver: true, 
         vehicle: true, 
         client: { include: { rate_cards: true } }
      }
    });

    if (!run) throw new Error("Tournée introuvable.");

    // fix P0-07 : valider l'appartenance org de tout id client AVANT écriture, quel que soit le statut du run.
    await assertBelongsToOrg("driver", formDriverId, orgId);
    await assertBelongsToOrg("vehicle", formVehicleId, orgId);

    const final_status = formStatus || run.status;
    const final_packages_loaded = formData.has("packages_loaded") ? Number(formData.get("packages_loaded")) : Number(run.packages_loaded || 0);
    const final_packages_delivered = formData.has("packages_delivered") ? Number(formData.get("packages_delivered")) : Number(run.packages_delivered || 0);
    const final_packages_returned = formData.has("packages_returned") ? Number(formData.get("packages_returned")) : Number(run.packages_returned || 0);
    const final_packages_relay = formData.has("packages_relay") ? Number(formData.get("packages_relay")) : Number(run.packages_relay || 0);
    const final_packages_advised_direct = formData.has("packages_advised_direct") ? Number(formData.get("packages_advised_direct")) : Number(run.packages_advised_direct || 0);
    const final_packages_advised_relay = formData.has("packages_advised_relay") ? Number(formData.get("packages_advised_relay")) : Number(run.packages_advised_relay || 0);
    const final_advised_total = final_packages_advised_direct + final_packages_advised_relay;
    const final_collected = formData.has("colis_collected") ? Number(formData.get("colis_collected")) : Number(run.stops_completed || 0);
    
    const final_km_start = formData.has("km_start") ? Number(formData.get("km_start")) : Number(run.km_start || 0);
    const final_km_end = formData.has("km_end") ? Number(formData.get("km_end")) : Number(run.km_end || 0);
    const km_diff = Math.max(0, final_km_end - final_km_start);

    // Meme garde-fou cote exploitation : la saisie corrective est le second
    // chemin par lequel un kilometrage impossible entre en base.
    const saisieBloquee = blockingMessage({
      km_start: final_km_start,
      km_end: final_km_end,
      packages_loaded: formData.has("packages_loaded") ? Number(formData.get("packages_loaded")) : Number(run.packages_loaded || 0),
      packages_delivered: final_packages_delivered,
      packages_advised: formData.has("packages_advised") ? Number(formData.get("packages_advised")) : Number(run.packages_advised || 0),
      packages_returned: formData.has("packages_returned") ? Number(formData.get("packages_returned")) : Number(run.packages_returned || 0),
    });
    if (saisieBloquee) return { success: false, error: saisieBloquee };
    // Corriger un nombre de colis ne doit pas redemander des compteurs deja enregistres.
    const kmChanges = final_km_start !== Number(run.km_start || 0) || final_km_end !== Number(run.km_end || 0);
    const kmAVerifierMaj = kmChanges ? kmNonConfirmes(final_km_start, final_km_end, formData.get("km_verifie")) : null;
    if (kmAVerifierMaj) return { success: false, error: kmAVerifierMaj };

    const dataToUpdate: any = {
       driver_id: formDriverId || undefined,
       vehicle_id: formVehicleId || undefined,
       status: formStatus || undefined,
       packages_loaded: final_packages_loaded,
       packages_delivered: final_packages_delivered,
       packages_returned: final_packages_returned,
       packages_relay: final_packages_relay,
       stops_completed: final_collected,
       packages_advised_direct: final_packages_advised_direct,
       packages_advised_relay: final_packages_advised_relay,
       packages_advised: final_advised_total,
       km_start: final_km_start,
       km_end: final_km_end,
       km_total: km_diff
    };

    let operations: any[] = [];
    // Declare hors du bloc : il est relu au moment du retour de l'action.
    let ecartSaisie = 0;

    if (final_status === 'completed') {
       // --- FINANCIAL RECALCULATION FOR ADMIN EDITS ---
       const rateCard = run.rate_card_id ? 
             await prisma.rateCard.findUnique({ where: { id: run.rate_card_id } }) : 
             run.client?.rate_cards?.[0];

       const base_flat = Number(rateCard?.base_daily_flat || 0);
       const price_stop = Number(rateCard?.unit_price_stop || 0);
       const price_parcel = Number(rateCard?.unit_price_package || 0);
       const bonus_relay = Number(rateCard?.bonus_relay_point || 0);
       const price_km = Number((rateCard as { unit_price_km?: unknown } | null | undefined)?.unit_price_km || 0);

       const activeDriverId = formDriverId || run.driver_id;
       const activeVehicleId = formVehicleId || run.vehicle_id;

       const activeDriver = formDriverId && formDriverId !== run.driver_id ? await prisma.driver.findFirst({ where: { id: formDriverId, organization_id: orgId } }) : run.driver;
       const activeVehicle = formVehicleId && formVehicleId !== run.vehicle_id ? await prisma.vehicle.findFirst({ where: { id: formVehicleId, organization_id: orgId } }) : run.vehicle;
       if ((formDriverId && !activeDriver) || (formVehicleId && !activeVehicle)) throw new Error("Chauffeur ou véhicule introuvable dans votre société.");

       // BUG CORRIGE : cette action recalculait le CA a partir de
       //   chargés - avisés_directs - retours
       // alors qu'elle ENREGISTRAIT packages_delivered = la valeur saisie par
       // l'utilisateur. Des que l'un bougeait sans l'autre, la ligne stockee et son CA
       // ne correspondaient plus. Le diagnostic du 20/12/2026 a retrouve 40 tournees
       // dans ce cas (avril 2026, -313,50 EUR de CA sous-estime).
       //
       // Le CA part desormais du MEME nombre que celui qui sera enregistre, et la
       // convention est celle de la cloture : packages_delivered = livres DIRECTS.
       const direct_delivered = Math.max(0, final_packages_delivered);
       const relay_delivered = Math.max(0, final_packages_relay - final_packages_advised_relay);

       // Garde-fou de coherence : sur les donnees reelles, livres + avises + retours = charges.
       // On ne bloque pas la saisie (un cas particulier est toujours possible), on la signale.
       ecartSaisie = final_packages_loaded > 0
         ? final_packages_loaded - (direct_delivered + final_packages_advised_direct + final_packages_returned)
         : 0;

       const revenue_calculated = computeRunRevenue({ rate_card: { base_daily_flat: base_flat, unit_price_stop: price_stop, unit_price_package: price_parcel, bonus_relay_point: bonus_relay, unit_price_km: price_km }, packages_delivered: direct_delivered, packages_relay: relay_delivered, packages_advised_relay: 0, stops_completed: final_collected, km_total: km_diff });

       const startOfDay = new Date(run.date);
       startOfDay.setUTCHours(0, 0, 0, 0);
       const endOfDay = new Date(run.date);
       endOfDay.setUTCHours(23, 59, 59, 999);

       const priorDriverRuns = await prisma.dailyRun.count({
          where: { organization_id: orgId, driver_id: activeDriverId, date: { gte: startOfDay, lte: endOfDay }, id: { not: runId }, status: 'completed' }
       });
       const isWorkingDayRun = countWorkingDays(new Date(run.date), new Date(run.date)) > 0;
       const cost_driver = driverCostFor(activeDriver, direct_delivered + relay_delivered, priorDriverRuns === 0, isWorkingDayRun);

       const priorVehicleRuns = await prisma.dailyRun.count({
          where: { organization_id: orgId, vehicle_id: activeVehicleId, date: { gte: startOfDay, lte: endOfDay }, id: { not: runId }, status: 'completed' }
       });
       const base_fleet_cost = (priorVehicleRuns > 0 || !isWorkingDayRun) ? 0 : (Number(activeVehicle?.fixed_monthly_cost || 0) + Number(activeVehicle?.rental_monthly_cost || 0) + Number(activeVehicle?.insurance_monthly_cost || 0)) / 25.33;
       const variable_fleet_cost = activeVehicle?.ownership_type === 'rented' ? 0 : km_diff * Number(activeVehicle?.internal_cost_per_km || 0);

       let penalty_cost = 0;
       if (activeVehicle?.ownership_type === 'rented' && activeVehicle?.monthly_km_limit && activeVehicle.monthly_km_limit > 0) {
           const nowForMonth = new Date(run.date || new Date());
           const monthStart = new Date(nowForMonth.getFullYear(), nowForMonth.getMonth(), 1);
           const monthEnd = new Date(nowForMonth.getFullYear(), nowForMonth.getMonth() + 1, 0, 23, 59, 59, 999);
           
           const priorRunsThisMonth = await prisma.dailyRun.findMany({
               where: {
                   organization_id: orgId,
                   vehicle_id: activeVehicleId,
                   date: { gte: monthStart, lte: monthEnd },
                   id: { not: runId }
               },
               select: { km_start: true, km_end: true }
           });
           const previousTotal = priorRunsThisMonth.reduce((sum: number, r: any) => sum + Math.max(0, (r.km_end || 0) - (r.km_start ?? r.km_end ?? 0)), 0);
           const limit = Number(activeVehicle.monthly_km_limit);
           const extraCost = Number(activeVehicle.extra_km_cost || 0.18);
           
           if (previousTotal >= limit) {
               penalty_cost = km_diff * extraCost;
           } else if (previousTotal + km_diff > limit) {
               penalty_cost = ((previousTotal + km_diff) - limit) * extraCost;
           }
       }

       const cost_vehicle = base_fleet_cost + variable_fleet_cost + penalty_cost;

       let cost_fuel = Number(run.cost_fuel || 0);
       let final_fuel_liters = Number(run.fuel_consumed_liters || 0);

       const formFuelLiters = formData.get("fuel_liters");
       const formFuelPrice = formData.get("fuel_price");
       const formFuelReceipt = formData.get("fuel_receipt") as File | null;
       
       let receiptUrl = null;
       if (formFuelReceipt && formFuelReceipt.size > 0) {
          receiptUrl = `/uploads/${orgId}/${runId}/${formFuelReceipt.name.replace(/[^a-zA-Z0-9.-]/g, '_')}`;
       }
       
       if (formFuelLiters !== null && formFuelLiters !== undefined && formFuelLiters !== "") {
          final_fuel_liters = Number(formFuelLiters);
          dataToUpdate.fuel_consumed_liters = final_fuel_liters;

          if (final_fuel_liters > 0) {
             const fuel_price_val = formFuelPrice ? Number(formFuelPrice) : null;
             const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { settings_json: true } });
             const actual_fuel_price = fuel_price_val ? fuel_price_val : (org?.settings_json ? ((org.settings_json as any).fuel_price_per_liter || 1.80) : 1.80);
             
             cost_fuel = final_fuel_liters * actual_fuel_price;
             // La tournee porte sa part au kilometre ; le plein paye reste la
             // depense, enregistree juste apres dans le journal.
             const tauxCarbM = await fuelRateFor(orgId, activeVehicleId);
             const repartiCarbM = allocateFuelCost(km_diff, tauxCarbM);
             if (repartiCarbM !== null) cost_fuel = repartiCarbM;
             dataToUpdate.cost_fuel = cost_fuel;

             const existingFuelLog = await prisma.fuelLog.findFirst({ where: { organization_id: orgId, run_id: runId } });
             
             const fuelLogData = {
               liters: final_fuel_liters, 
               total_cost: cost_fuel, 
               price_per_liter: actual_fuel_price,
               ...(receiptUrl ? { receipt_url: receiptUrl } : {})
             };

             if (existingFuelLog) {
                operations.push(prisma.fuelLog.update({
                   where: { id: existingFuelLog.id },
                   data: fuelLogData
                }));
             } else {
                operations.push(prisma.fuelLog.create({
                   data: {
                     organization_id: orgId,
                     vehicle_id: activeVehicleId,
                     run_id: runId,
                     total_cost: cost_fuel,
                     liters: final_fuel_liters,
                     price_per_liter: actual_fuel_price,
                     fueled_at: run.return_time || new Date(),
                     ...(receiptUrl ? { receipt_url: receiptUrl } : {})
                   }
                }));
             }
          } else {
             // If liters is explicitly set to 0, we can clear the fuel log and costs
             cost_fuel = 0;
             dataToUpdate.cost_fuel = 0;
             operations.push(prisma.fuelLog.deleteMany({ where: { organization_id: orgId, run_id: runId } }));
          }
       }

       const margin_net = revenue_calculated - cost_driver - cost_vehicle - cost_fuel;

       dataToUpdate.revenue_calculated = revenue_calculated;
       dataToUpdate.cost_driver = cost_driver;
       dataToUpdate.cost_vehicle = cost_vehicle;
       dataToUpdate.margin_net = margin_net;
       dataToUpdate.return_time = run.return_time || new Date();

       // Synchronize Ledger Entries
       operations.push(prisma.financialEntry.deleteMany({
          where: { 
             organization_id: orgId,
             run_id: runId, 
             category: { in: ['delivery_revenue', 'driver_cost', 'vehicle_wear_cost', 'fuel_cost'] } 
          }
       }));

       const ledgerData: any[] = [
            {
               organization_id: orgId,
               vehicle_id: activeVehicleId,
               driver_id: activeDriverId,
               client_id: run.client_id,
               run_id: runId,
               entry_type: 'revenue',
               category: 'delivery_revenue',
               amount: revenue_calculated,
               entry_date: run.return_time || new Date(),
               description: `CA Modifié - Tournée ${run.run_code || runId}`
            },
            {
               organization_id: orgId,
               vehicle_id: activeVehicleId,
               driver_id: activeDriverId,
               run_id: runId,
               entry_type: 'cost',
               category: 'driver_cost',
               amount: cost_driver,
               entry_date: run.return_time || new Date(),
               description: `Coût Modifié Chauffeur - Tournée ${run.run_code || runId}`
            },
            {
               organization_id: orgId,
               vehicle_id: activeVehicleId,
               run_id: runId,
               entry_type: 'cost',
               category: 'vehicle_wear_cost',
               amount: cost_vehicle,
               entry_date: run.return_time || new Date(),
               description: `Coût Véhicule (fixe+km) - Tournée ${run.run_code || runId}`
            }
       ];

       if (cost_fuel > 0) {
           ledgerData.push({
               organization_id: orgId,
               vehicle_id: activeVehicleId,
               run_id: runId,
               entry_type: 'cost',
               category: 'fuel_cost',
               amount: cost_fuel,
               entry_date: run.return_time || new Date(),
               description: `Coût Gasoil - Tournée ${run.run_code || runId}`
           });
       }

       operations.push(prisma.financialEntry.createMany({
          data: ledgerData
       }));

       const old_km_diff = Number(run.km_total || 0);
       const km_delta = km_diff - old_km_diff;

       if (km_delta !== 0) {
          operations.push(prisma.vehicle.update({
            where: { id: activeVehicleId! },
            data: { current_km: Math.max(0, (activeVehicle?.current_km || 0) + km_delta) }
          }));
       }
    }

    operations.push(prisma.dailyRun.update({
      where: { id: runId },
      data: dataToUpdate
    }));

    await prisma.$transaction(operations);

    revalidatePath("/dispatch/dashboard");
    revalidatePath("/dispatch/runs");
    revalidatePath("/dispatch/hr");

    // Signale, sans bloquer, une saisie qui ne respecte pas l'invariant constate sur
    // les donnees reelles : livres + avises + retours = charges.
    if (final_status === 'completed' && ecartSaisie !== 0) {
      return {
        success: true,
        warning: `Vérifiez la saisie : ${final_packages_loaded} colis chargés, mais ${final_packages_delivered} livrés + ${final_packages_advised_direct} avisés + ${final_packages_returned} retours = ${final_packages_delivered + final_packages_advised_direct + final_packages_returned}. Écart de ${Math.abs(ecartSaisie)} colis.`,
      };
    }

    return { success: true };
  } catch (error: any) {
    console.error("Erreur updateRun:", error);
    return { success: false, error: error.message || "Erreur serveur" };
  }
}

/**
 * Server Action: Update Vehicle
 */
export async function updateVehicle(formData: FormData) {
  try {
    await requireRole(["dispatcher", "manager"]); // fix EXPLOITATION : action de la page Exploitation & Flotte, ouverte au dispatcher/manager (Direction passe toujours)
    const session = await getServerSession(authOptions);
    if (!session?.user?.organization_id) throw new Error("Non autorisé.");
    const orgId = session.user.organization_id;

    const vehicleId = formData.get("vehicleId") as string;
    const plateNumber = formData.get("plate_number") as string;
    const category = formData.get("category") as string;
    const status = formData.get("status") as string;
    const currentKmInput = formData.get("current_km");
    const currentKm = currentKmInput ? Number(currentKmInput) : undefined;
    const ownershipType = formData.get("ownership_type") as string;
    const lessorName = formData.get("lessor_name") as string;
    const monthly_km_limit_input = formData.get("monthly_km_limit");
    const monthly_km_limit = monthly_km_limit_input ? parseInt(String(monthly_km_limit_input)) : null;
    
    // Convert costs correctly natively handling commas
    const parseNumber = (val: any) => {
      if (!val) return 0;
      const cleanVal = String(val).replace(',', '.');
      const num = Number(cleanVal);
      return isNaN(num) ? 0 : num;
    };
    
    const fixedCostInput = formData.get("fixed_monthly_cost");
    const rentalCostInput = formData.get("rental_monthly_cost");
    const insuranceCostInput = formData.get("insurance_monthly_cost");
    const internalCostPerKmInput = formData.get("internal_cost_per_km");
    const extraKmCostInput = formData.get("extra_km_cost");
    
    const fixedCost = parseNumber(fixedCostInput);
    const rentalCost = parseNumber(rentalCostInput);
    const insuranceCost = parseNumber(insuranceCostInput);
    const internalCostPerKm = parseNumber(internalCostPerKmInput);
    const extraKmCost = extraKmCostInput ? parseNumber(extraKmCostInput) : 0.18;

    if (!vehicleId || !plateNumber) {
      throw new Error("L'identifiant du véhicule et la plaque sont requis.");
    }

    await prisma.vehicle.update({
      where: { id: vehicleId, organization_id: orgId },
      data: {
        plate_number: plateNumber,
        category: category || null,
        status: status || undefined,
        current_km: currentKm,
        ownership_type: ownershipType || "owned",
        lessor_name: ownershipType === "rented" ? lessorName || null : null,
        monthly_km_limit: ownershipType === "rented" ? monthly_km_limit : null,
        extra_km_cost: ownershipType === "rented" ? extraKmCost : 0.18,
        fixed_monthly_cost: ownershipType === "owned" ? fixedCost : 0,
        rental_monthly_cost: ownershipType === "rented" ? rentalCost : 0,
        insurance_monthly_cost: insuranceCost,
        // Le champ n'est rendu que pour un vehicule en propriete. S'il est absent
        // du formulaire, on NE TOUCHE PAS a la valeur existante : l'ecraser a 0
        // faisait disparaitre le cout d'usure sans aucun message.
        ...(formData.has("internal_cost_per_km") ? { internal_cost_per_km: internalCostPerKm } : {}),
      } as any
    });

    revalidatePath("/dispatch/runs");
    revalidatePath("/dispatch/dashboard");
    return { success: true };
  } catch (error: any) {
    console.error("Erreur updateVehicle:", error);
    return { success: false, error: error.message || "Erreur lors de la mise à jour." };
  }
}

/**
 * Server Action: Archive Vehicle
 */
export async function archiveVehicle(vehicleId: string) {
  try {
    await requireRole(["dispatcher", "manager"]); // fix EXPLOITATION : action de la page Exploitation & Flotte, ouverte au dispatcher/manager (Direction passe toujours)
    const session = await getServerSession(authOptions);
    if (!session?.user?.organization_id) throw new Error("Non autorisé.");
    const orgId = session.user.organization_id;

    if (!vehicleId) throw new Error("ID du véhicule manquant.");

    await prisma.vehicle.update({
      where: { id: vehicleId, organization_id: orgId },
      data: { status: "archived" }
    });

    revalidatePath("/dispatch/runs");
    revalidatePath("/dispatch/dashboard");
    return { success: true };
  } catch (error: any) {
    console.error("Erreur archiveVehicle:", error);
    return { success: false, error: error.message || "Erreur lors de l'archivage." };
  }
}

/**
 * Server Action: Create Rate Card
 */
export async function createRateCard(formData: FormData) {
  try {
    await requireDirection();
    const session = await getServerSession(authOptions);
    if (!session?.user?.organization_id) throw new Error("Non autorisé");
    const orgId = session.user.organization_id;

    const client_id = formData.get("client_id") as string;
    const name = formData.get("name") as string;
    const unit_price_package = Number(formData.get("unit_price_package") || 0);
    const unit_price_stop = Number(formData.get("unit_price_stop") || 0);
    const base_daily_flat = Number(formData.get("base_daily_flat") || 0);
    const bonus_relay_point = Number(formData.get("bonus_relay_point") || 0);
    const unit_price_km = Number(formData.get("unit_price_km") || 0);

    if (!client_id || !name) throw new Error("Client et Nom requis.");

    await prisma.rateCard.create({
      data: {
        organization_id: orgId,
        client_id,
        name,
        unit_price_package,
        unit_price_stop,
        base_daily_flat,
        bonus_relay_point,
        unit_price_km,
        status: "active"
      }
    });

    revalidatePath("/dispatch/settings");
    revalidatePath("/dispatch/runs");
    revalidatePath("/driver");
    return { success: true };
  } catch (error: any) {
    console.error("Erreur createRateCard:", error);
    return { success: false, error: error.message || "Erreur serveur" };
  }
}

/**
 * Server Action: Delete Rate Card
 */
export async function deleteRateCard(formData: FormData) {
  try {
    await requireDirection();
    const session = await getServerSession(authOptions);
    if (!session?.user?.organization_id) throw new Error("Non autorisé");
    const orgId = session.user.organization_id;

    const id = formData.get("id") as string;
    if (!id) throw new Error("ID requis.");

    const runsCount = await prisma.dailyRun.count({ where: { organization_id: orgId, rate_card_id: id } });
    if (runsCount > 0) {
      throw new Error("Impossible de supprimer cette grille car des tournées l'utilisent.");
    }

    await prisma.rateCard.delete({
      where: { id, organization_id: orgId }
    });

    revalidatePath("/dispatch/settings");
    revalidatePath("/dispatch/runs");
    revalidatePath("/driver");
    return { success: true };
  } catch (error: any) {
    console.error("Erreur deleteRateCard:", error);
    return { success: false, error: error.message || "Erreur serveur" };
  }
}

/**
 * Server Action: Update Rate Card
 */
export async function updateRateCard(formData: FormData) {
  try {
    await requireDirection();
    const session = await getServerSession(authOptions);
    if (!session?.user?.organization_id) throw new Error("Non autorisé");
    const orgId = session.user.organization_id;

    const id = formData.get("id") as string;
    const name = formData.get("name") as string;
    const unit_price_package = Number(formData.get("unit_price_package") || 0);
    const unit_price_stop = Number(formData.get("unit_price_stop") || 0);
    const base_daily_flat = Number(formData.get("base_daily_flat") || 0);
    const bonus_relay_point = Number(formData.get("bonus_relay_point") || 0);
    const unit_price_km = Number(formData.get("unit_price_km") || 0);

    if (!id || !name) throw new Error("ID et Nom requis.");

    await prisma.rateCard.update({
      where: { id, organization_id: orgId },
      data: {
        name,
        unit_price_package,
        unit_price_stop,
        base_daily_flat,
        bonus_relay_point,
        unit_price_km,
      }
    });

    revalidatePath("/dispatch/settings");
    revalidatePath("/dispatch/runs");
    revalidatePath("/driver");
    return { success: true };
  } catch (error: any) {
    console.error("Erreur updateRateCard:", error);
    return { success: false, error: error.message || "Erreur serveur" };
  }
}

export async function updateUserPermissions(userId: string, permissions: any) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.organization_id || (session.user.role !== 'admin' && session.user.role !== 'owner')) {
      throw new Error("Non autorisé");
    }

    // Verify the target user belongs to the same org
    const targetUser = await prisma.user.findUnique({
      where: { id: userId, organization_id: session.user.organization_id }
    });

    if (!targetUser) {
      throw new Error("Utilisateur introuvable");
    }

    await prisma.user.update({
      where: { id: userId },
      data: {
        permissions: permissions
      }
    });

    revalidatePath("/dispatch/settings");
    return { success: true };
  } catch (error: any) {
    console.error("Erreur updateUserPermissions:", error);
    return { success: false, error: error.message || "Erreur serveur" };
  }
}

export async function updateRealRate(formData: FormData) {
  try {
    const session = await requireOwner();
    const orgId = session.user.organization_id;
    const clientId = formData.get("client_id") as string;
    if (!clientId) throw new Error("Client manquant.");
    const prices = {
      base_daily_flat: Number(formData.get("base_daily_flat") || 0),
      unit_price_stop: Number(formData.get("unit_price_stop") || 0),
      unit_price_package: Number(formData.get("unit_price_package") || 0),
      bonus_relay_point: Number(formData.get("bonus_relay_point") || 0),
      unit_price_km: Number(formData.get("unit_price_km") || 0),
    };
    const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { settings_json: true } });
    const settings: any = (org?.settings_json as any) || {};
    const realRates = settings.real_rates || {};
    realRates[clientId] = prices;
    await prisma.organization.update({ where: { id: orgId }, data: { settings_json: { ...settings, real_rates: realRates } } });
    revalidatePath("/dispatch/direction");
    return { success: true };
  } catch (error: any) {
    console.error("updateRealRate error:", error);
    return { success: false, error: error.message };
  }
}

export async function updateRealCosts(formData: FormData) {
  try {
    const session = await requireOwner();
    const orgId = session.user.organization_id;
    const fields = ["cost_rent","cost_office_salaries","cost_admin_vehicles","cost_software","cost_insurances","cost_fees","cost_others","fuel_price_per_km","fuel_price_per_liter"];
    const realCosts: any = {};
    for (const f of fields) realCosts[f] = Number(formData.get(f) || 0);
    const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { settings_json: true } });
    const settings: any = (org?.settings_json as any) || {};
    await prisma.organization.update({ where: { id: orgId }, data: { settings_json: { ...settings, real_costs: realCosts } } });
    revalidatePath("/dispatch/direction");
    return { success: true };
  } catch (error: any) {
    console.error("updateRealCosts error:", error);
    return { success: false, error: error.message };
  }
}


/**
 * Enveloppes pour l'attribut `action` d'un <form>.
 *
 * React n'accepte qu'une fonction renvoyant void. Les actions ci-dessus renvoient
 * { success, error } : branchees directement sur un formulaire, leur valeur etait
 * jetee, et un echec d'enregistrement ne laissait aucune trace a l'ecran. Ces
 * enveloppes transforment l'echec en exception, visible et journalisee.
 */
export async function updateRealCostsForm(formData: FormData): Promise<void> {
  const res = await updateRealCosts(formData);
  if (!res?.success) {
    throw new Error(res?.error || "Enregistrement des coûts réels impossible.");
  }
}

export async function updateRealRateForm(formData: FormData): Promise<void> {
  const res = await updateRealRate(formData);
  if (!res?.success) {
    throw new Error(res?.error || "Enregistrement des prix réels impossible.");
  }
}


// === Suivi Livraisons : marquer une alerte portail comme résolue ===
export async function resolvePortalAlert(id: string) {
  const session = await requireDirection();
  const orgId = session.user.organization_id;
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { settings_json: true } });
  const settings: any = (org?.settings_json as any) || {};
  const list: any[] = Array.isArray(settings.portal_alerts) ? settings.portal_alerts : [];
  settings.portal_alerts = list.map((a: any) => (a.id === id ? { ...a, status: "resolved" } : a));
  await prisma.organization.update({ where: { id: orgId }, data: { settings_json: settings } });
  revalidatePath("/dispatch/tracking");
}

/** Vide entièrement le fil d'alertes Suivi Livraisons (réservé à la société maître). */
export async function clearPortalAlerts() {
  const session = await requireDirection();
  const orgId = session.user.organization_id;
  const masterOrg = await prisma.organization.findFirst({ orderBy: { created_at: "asc" }, select: { id: true } });
  if (masterOrg?.id !== orgId) return;
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { settings_json: true } });
  const settings: any = (org?.settings_json as any) || {};
  settings.portal_alerts = [];
  await prisma.organization.update({ where: { id: orgId }, data: { settings_json: settings } });
  revalidatePath("/dispatch/tracking");
}


/** Met à jour le profil de l'organisation (nom, SIRET, adresse). Réservé à la Direction, isolé par société. */
export async function updateOrganizationProfile(formData: FormData) {
  try {
    await requireDirection();
    const session = await getServerSession(authOptions);
    if (!session?.user?.organization_id) throw new Error("Non autorisé.");
    const orgId = session.user.organization_id;
    const name = ((formData.get("companyName") as string) || "").trim();
    const taxId = ((formData.get("siret") as string) || "").trim() || null;
    const address = ((formData.get("address") as string) || "").trim() || null;
    if (!name) throw new Error("Le nom de l'entreprise est requis.");
    const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { settings_json: true } });
    const settings: any = (org?.settings_json as any) || {};
    settings.address = address;
    await prisma.organization.update({ where: { id: orgId }, data: { name, tax_id: taxId, settings_json: settings } });
    revalidatePath("/dispatch/settings");
    return { success: true };
  } catch (e: any) {
    return { success: false, error: e?.message || "Erreur serveur." };
  }
}

/**
 * Parametres sociaux de l'organisation (horaire de reference, methode de retenue,
 * periode de conges, fondement de la prime d'assiduite).
 *
 * Ces valeurs dependent de la convention collective et des accords d'entreprise : les
 * coder en dur imposerait un calcul faux a la majorite des clients. Elles sont stockees
 * dans settings_json.hr — aucune migration necessaire.
 */
export async function updateHrSettings(formData: FormData) {
  try {
    await requireDirection();
    const session = await getServerSession(authOptions);
    if (!session?.user?.organization_id) throw new Error("Non autorisé.");
    const orgId = session.user.organization_id;

    const num = (k: string, min: number, max: number, fallback: number) => {
      const v = Number(formData.get(k));
      if (!isFinite(v) || v < min || v > max) return fallback;
      return v;
    };
    const bool = (k: string) => formData.get(k) === "on" || formData.get(k) === "true";
    const str = (k: string) => ((formData.get(k) as string) || "").trim();

    const method = str("deductionMethod");
    const bonusEnabled = bool("bonusEnabled");
    const bonusLegalBasis = str("bonusLegalBasis");

    // Garde-fou de conformite : activer une prime d'assiduite sans declarer le contrat
    // ou l'accord qui la prevoit revient a instaurer une sanction pecuniaire deguisee,
    // interdite par l'article L1331-2 du Code du travail.
    if (bonusEnabled && !bonusLegalBasis) {
      throw new Error(
        "Indiquez le contrat ou l'accord qui prévoit la prime d'assiduité. Sans fondement écrit, sa suppression pour absence est une sanction pécuniaire, interdite (art. L1331-2 du Code du travail)."
      );
    }

    const leaveWorkingDays = [0, 1, 2, 3, 4, 5, 6].filter((j) => bool(`leaveDay${j}`));
    if (leaveWorkingDays.length === 0) {
      throw new Error("Cochez au moins un jour travaillé : sans lui, aucun congé ne serait décompté.");
    }

    const hr = {
      monthlyReferenceHours: num("monthlyReferenceHours", 1, 400, 151.67),
      dailyReferenceHours: num("dailyReferenceHours", 1, 24, 7),
      deductionMethod: ["heures", "jours_ouvres", "trentiemes"].includes(method) ? method : "heures",
      collectiveAgreement: str("collectiveAgreement"),

      leavePeriodStartMonth: num("leavePeriodStartMonth", 1, 12, 6),
      leavePeriodStartDay: num("leavePeriodStartDay", 1, 28, 1),
      leaveAccrualPerMonth: num("leaveAccrualPerMonth", 0, 5, 2.08),
      leaveUnit: str("leaveUnit") === "ouvrables" ? "ouvrables" : "ouvres",
      leaveWorkingDays,
      leaveAnnualCap: num("leaveAnnualCap", 0, 60, 25),
      leaveCarryOverAllowed: bool("leaveCarryOverAllowed"),
      leaveCarryOverCap: num("leaveCarryOverCap", 0, 60, 25),

      bonusEnabled,
      bonusLegalBasis,
      bonusLostOnSickLeave: bool("bonusLostOnSickLeave"),
      bonusLostOnUnjustifiedAbsence: bool("bonusLostOnUnjustifiedAbsence"),
      bonusMinPresenceDays: num("bonusMinPresenceDays", 0, 31, 10),
    };

    const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { settings_json: true } });
    const settings: any = (org?.settings_json as any) || {};
    settings.hr = hr;
    await prisma.organization.update({ where: { id: orgId }, data: { settings_json: settings } });
    revalidatePath("/dispatch/settings");
    revalidatePath("/dispatch/hr");
    return { success: true };
  } catch (e: any) {
    return { success: false, error: e?.message || "Erreur serveur." };
  }
}

/**
 * Synthèse exécutive IA (Direction) à la demande, par-dessus le moteur décisionnel.
 * Repli propre si la clé GEMINI_API_KEY n'est pas configurée.
 */
export async function generateDecisionNarrative(payload: string) {
  try {
    await requireRole(["owner", "admin", "manager"]);
    let data: any = {};
    try { data = JSON.parse(payload || "{}"); } catch { data = {}; }
    const { generateExecutiveSummary } = await import("@/lib/agents/technicalAgent");
    const text = await generateExecutiveSummary(data);
    if (text === "__NO_KEY__") return { success: false, error: "Synthèse IA non configurée : ajoute la clé GEMINI_API_KEY côté serveur (Vercel)." };
    if (text === "__ERROR__") return { success: false, error: "La génération de la synthèse IA a échoué. Réessaie." };
    return { success: true, text };
  } catch (error: any) {
    return { success: false, error: error.message || "Erreur lors de la génération." };
  }
}

/**
 * Stripe — Cree une session de paiement (abonnement), facturee AU VEHICULE.
 *
 * La quantite envoyee a Stripe est le nombre de vehicules ACTIFS de
 * l'organisation ; le price Stripe porte les memes tranches degressives que
 * lib/pricing.ts (29 / 22 / 16 EUR). Il n'y a plus de palier a choisir.
 * Reserve a la Direction.
 */
export async function createCheckoutSession(
  interval: string,
  /**
   * Nombre de vehicules a facturer, choisi par le client sur l'ecran
   * Abonnement. Omis : la flotte active. Il est borne plus bas.
   */
  vehiclesWanted?: number
): Promise<{ ok: boolean; url?: string; error?: string }> {
  try {
    const session = await requireDirection();
    const orgId = session.user.organization_id;
    const iv = interval === "annual" ? "annual" : "monthly";

    const { stripe, fleetPriceId, appBaseUrl, stripeKeyDebug, vatRateId } = await import("@/lib/stripe");
    if (!stripe) return { ok: false, error: "Stripe non configure (STRIPE_SECRET_KEY manquante)." };
    const _kd = stripeKeyDebug();
    const priceId = fleetPriceId(iv as "monthly" | "annual");
    if (!priceId) {
      return {
        ok: false,
        error: `Tarif introuvable : la variable STRIPE_PRICE_FLEET_${iv === "annual" ? "ANNUAL" : "MONTHLY"} n'est pas definie sur le serveur.`,
      };
    }

    const [org, vehicleCount] = await Promise.all([
      prisma.organization.findUnique({ where: { id: orgId }, select: { name: true, settings_json: true } }),
      prisma.vehicle.count({ where: { organization_id: orgId, status: "active" } }),
    ]);
    const { billedVehicles } = await import("@/lib/pricing");
    const plancher = billedVehicles(vehicleCount);
    // Borne serveur : jamais moins de vehicules qu'il n'en exploite. Un
    // bouton ne protege rien, et une quantite sous-declaree se corrigerait
    // toute seule a la premiere synchronisation, sans que le client comprenne.
    const demande = Number(vehiclesWanted);
    const quantity = Number.isFinite(demande) && demande > 0
      ? Math.min(500, Math.max(plancher, Math.floor(demande)))
      : plancher;

    const settings: any = (org?.settings_json as any) || {};
    let customerId: string | undefined = settings.stripe_customer_id;
    if (!customerId) {
      const customer = await stripe.customers.create({ name: org?.name || undefined, metadata: { orgId } });
      customerId = customer.id;
      settings.stripe_customer_id = customerId;
      await prisma.organization.update({ where: { id: orgId }, data: { settings_json: settings } });
    }

    const checkout = await stripe.checkout.sessions.create({
      mode: "subscription",
      customer: customerId,
      // Le prix est HT : la TVA s'ajoute ici, et reste attachee a l'abonnement.
      line_items: [{ price: priceId as string, quantity, tax_rates: [await vatRateId(stripe)] }],
      client_reference_id: orgId,
      metadata: { orgId, interval: iv, vehicles: String(quantity) },
      allow_promotion_codes: true,
      success_url: `${appBaseUrl()}/dispatch/settings/billing?stripe=success`,
      cancel_url: `${appBaseUrl()}/dispatch/settings/billing?stripe=cancel`,
    });
    if (!checkout.url) return { ok: false, error: "Stripe n'a pas renvoye d'URL de paiement." };
    return { ok: true, url: checkout.url };
  } catch (e: any) {
    console.error("createCheckoutSession error:", e, "type=", e?.type, "code=", e?.code, "detail=", e?.detail, "cause=", e?.cause);
    const detail = e?.detail?.message || e?.cause?.message || (e?.cause ? String(e.cause) : "") || e?.code || "";
    let dbg = "";
    try { const k = (await import("@/lib/stripe")).stripeKeyDebug(); dbg = ` — cle recue: ${k.len} car., ${k.prefix}…${k.suffix} (mode ${k.mode})`; } catch {}
    return { ok: false, error: (e?.message || "Erreur Stripe inconnue.") + (detail ? ` — detail: ${String(detail).slice(0, 160)}` : "") + dbg };
  }
}

/**
 * Stripe — Aligne la quantite facturee sur la flotte reelle.
 *
 * Avec une facturation au vehicule, l'abonnement doit suivre les entrees et
 * sorties de vehicules. Sans cela, un client qui double sa flotte continue de
 * payer l'ancien montant, et un client qui la reduit paie trop.
 * La difference est proratisee par Stripe sur la periode en cours.
 * Reserve a la Direction.
 */
/**
 * Etend l'abonnement a un nombre de vehicules CHOISI.
 *
 * syncSubscriptionQuantity() aligne la facturation sur la flotte deja declaree.
 * Celle-ci fait l'inverse, et c'est ce dont on a besoin quand le plafond
 * bloque : le client dit combien de vehicules il veut couvrir, on etend
 * l'abonnement existant, et il peut declarer ses vehicules dans la foulee.
 *
 * On MET A JOUR l'abonnement en cours, on n'en ouvre pas un second : un
 * nouveau Checkout creerait un deuxieme abonnement chez le meme client, qui
 * paierait deux fois. La difference est proratisee par Stripe et portee sur la
 * prochaine facture.
 *
 * Sans abonnement en cours (essai), il n'y a rien a etendre : l'appelant doit
 * passer par createCheckoutSession.
 */
export async function extendSubscription(
  vehiclesWanted: number
): Promise<{ ok: boolean; quantity?: number; error?: string; besoinCheckout?: boolean }> {
  try {
    const session = await requireDirection();
    const orgId = session.user.organization_id;
    const { stripe, vatRateId } = await import("@/lib/stripe");
    if (!stripe) return { ok: false, error: "Stripe non configure." };

    const [org, actifs] = await Promise.all([
      prisma.organization.findUnique({ where: { id: orgId }, select: { settings_json: true } }),
      prisma.vehicle.count({ where: { organization_id: orgId, status: "active" } }),
    ]);
    const settings: any = (org?.settings_json as any) || {};
    const customerId = settings.stripe_customer_id;
    if (!customerId) return { ok: false, besoinCheckout: true, error: "Aucun abonnement a etendre." };

    const subs = await stripe.subscriptions.list({ customer: customerId, status: "active", limit: 1 });
    const sub = subs.data[0];
    const item = sub?.items?.data?.[0];
    if (!sub || !item) return { ok: false, besoinCheckout: true, error: "Aucun abonnement actif a etendre." };

    // Jamais moins que la flotte reellement declaree, ni moins que ce qui est
    // deja facture : une extension ne doit pas servir a reduire en douce.
    const demande = Math.floor(Number(vehiclesWanted));
    if (!Number.isFinite(demande) || demande <= 0) return { ok: false, error: "Nombre de vehicules invalide." };
    const quantity = Math.min(500, Math.max(demande, actifs, Number(item.quantity) || 1));

    if (Number(item.quantity) === quantity) return { ok: true, quantity };

    await stripe.subscriptions.update(sub.id, {
      items: [{ id: item.id, quantity, tax_rates: [await vatRateId(stripe)] }],
      proration_behavior: "create_prorations",
    });

    settings.billed_vehicles = quantity;
    settings.billed_vehicles_at = new Date().toISOString();
    await prisma.organization.update({ where: { id: orgId }, data: { settings_json: settings } });

    revalidatePath("/dispatch/settings/billing");
    revalidatePath("/dispatch/runs");
    return { ok: true, quantity };
  } catch (e: any) {
    console.error("extendSubscription error:", e);
    return { ok: false, error: e?.message || "Erreur Stripe inconnue." };
  }
}

export async function syncSubscriptionQuantity(): Promise<{ ok: boolean; quantity?: number; error?: string }> {
  try {
    const session = await requireDirection();
    const orgId = session.user.organization_id;
    const { stripe, vatRateId } = await import("@/lib/stripe");
    if (!stripe) return { ok: false, error: "Stripe non configure." };

    const [org, vehicleCount] = await Promise.all([
      prisma.organization.findUnique({ where: { id: orgId }, select: { settings_json: true } }),
      prisma.vehicle.count({ where: { organization_id: orgId, status: "active" } }),
    ]);
    const settings: any = (org?.settings_json as any) || {};
    const customerId = settings.stripe_customer_id;
    if (!customerId) return { ok: false, error: "Aucun abonnement Stripe associe." };

    const { billedVehicles } = await import("@/lib/pricing");
    const quantity = billedVehicles(vehicleCount);

    const subs = await stripe.subscriptions.list({ customer: customerId, status: "active", limit: 1 });
    const sub = subs.data[0];
    if (!sub) return { ok: false, error: "Aucun abonnement actif a mettre a jour." };
    const item = sub.items.data[0];
    if (!item) return { ok: false, error: "Abonnement sans ligne de facturation." };
    if (item.quantity === quantity) return { ok: true, quantity };

    await stripe.subscriptions.update(sub.id, {
      items: [{ id: item.id, quantity, tax_rates: [await vatRateId(stripe)] }],
      proration_behavior: "create_prorations",
    });

    settings.billed_vehicles = quantity;
    settings.billed_vehicles_at = new Date().toISOString();
    await prisma.organization.update({ where: { id: orgId }, data: { settings_json: settings } });

    revalidatePath("/dispatch/settings/billing");
    return { ok: true, quantity };
  } catch (e: any) {
    console.error("syncSubscriptionQuantity error:", e);
    return { ok: false, error: e?.message || "Erreur Stripe inconnue." };
  }
}

/**
 * Stripe — Portail client (carte, factures, résiliation). Renvoie l'URL. Réservé à la Direction.
 */
export async function createPortalSession(): Promise<{ ok: boolean; url?: string; error?: string }> {
  try {
    const session = await requireDirection();
    const orgId = session.user.organization_id;
    const { stripe, appBaseUrl } = await import("@/lib/stripe");
    if (!stripe) return { ok: false, error: "Stripe non configuré." };
    const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { settings_json: true } });
    const settings: any = (org?.settings_json as any) || {};
    if (!settings.stripe_customer_id) return { ok: false, error: "Aucun abonnement Stripe associé (abonne-toi d'abord)." };
    const portal = await stripe.billingPortal.sessions.create({
      customer: settings.stripe_customer_id,
      return_url: `${appBaseUrl()}/dispatch/settings/billing`,
    });
    return { ok: true, url: portal.url };
  } catch (e: any) {
    console.error("createPortalSession error:", e, "detail=", e?.detail, "cause=", e?.cause);
    const detail = e?.detail?.message || e?.cause?.message || (e?.cause ? String(e.cause) : "") || e?.code || "";
    return { ok: false, error: (e?.message || "Erreur Stripe inconnue.") + (detail ? ` — détail: ${String(detail).slice(0, 160)}` : "") };
  }
}

/**
 * Changement de son PROPRE mot de passe.
 *
 * L'ecran Parametres > Securite affichait deux champs et un bouton relies a rien :
 * le formulaire n'avait aucune action, aucune verification, aucun enregistrement.
 * Resultat : personne ne pouvait appliquer la politique de mot de passe depuis
 * l'application — y compris les comptes crees avec un mot de passe trop court.
 *
 * Trois garde-fous ici :
 *  - le mot de passe ACTUEL est verifie (sinon une session volee suffirait a
 *    verrouiller definitivement le compte de son proprietaire) ;
 *  - le nouveau passe par la meme politique que partout ailleurs ;
 *  - les tentatives de connexion echouees sont purgees, pour ne pas laisser un
 *    compte bloque juste apres un changement legitime.
 */
export async function changeOwnPassword(formData: FormData) {
  try {
    const session = await requireSession();
    const userId = session.user.id;

    const currentPassword = (formData.get("currentPassword") as string) || "";
    const newPassword = (formData.get("newPassword") as string) || "";
    const confirmPassword = (formData.get("confirmPassword") as string) || "";

    if (!currentPassword || !newPassword) {
      throw new Error("Renseignez votre mot de passe actuel et le nouveau.");
    }
    if (newPassword !== confirmPassword) {
      throw new Error("Les deux nouveaux mots de passe ne correspondent pas.");
    }
    if (newPassword === currentPassword) {
      throw new Error("Le nouveau mot de passe doit être différent de l'actuel.");
    }

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new Error("Compte introuvable.");

    const ok = await bcrypt.compare(currentPassword, user.password_hash);
    if (!ok) throw new Error("Mot de passe actuel incorrect.");

    await assertStrongPassword(newPassword, {
      email: user.email,
      firstName: user.first_name,
      lastName: user.last_name,
    });

    const hashed = await bcrypt.hash(newPassword, 10);
    await prisma.user.update({ where: { id: userId }, data: { password_hash: hashed } });

    // Journalise le changement et libere le compteur de tentatives.
    await prisma.sessionLog.create({
      data: {
        user_id: user.id,
        organization_id: user.organization_id,
        action: "PASSWORD_CHANGED",
        created_at: new Date(),
      },
    }).catch(() => {});
    await clearFailedAttempts(user.id);

    return { success: true };
  } catch (e: any) {
    return { success: false, error: e?.message || "Erreur lors du changement de mot de passe." };
  }
}
