import type { Prisma } from "@prisma/client";
import { empreinte, type EntreeAudit } from "./audit.js";
import { contexte, utilisateurCourant } from "./auth/contexte.js";

/** Ajoute une entrée au journal d'audit dans la transaction en cours (verrou pour garder la chaîne linéaire). */
export async function journaliser(tx: Prisma.TransactionClient, saisie: Omit<EntreeAudit, "horodatage">) {
  // L'auteur est l'utilisateur connecté ; à défaut (script, tests), celui indiqué par l'appelant.
  const e = { ...saisie, utilisateur: utilisateurCourant()?.identifiant ?? saisie.utilisateur };
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(424242)`;
  const derniere = await tx.journalAudit.findFirst({ orderBy: { id: "desc" }, select: { empreinte: true } });
  const precedente = derniere?.empreinte ?? null;
  const horodatage = new Date();
  // Valeurs ramenées à du JSON pur (dates en texte) : ce qui est haché est exactement ce qui est stocké.
  const json = (v: unknown) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  const entree: EntreeAudit = { ...e, avant: json(e.avant), apres: json(e.apres), horodatage: horodatage.toISOString() };
  await tx.journalAudit.create({
    data: {
      horodatage,
      utilisateur: e.utilisateur,
      action: e.action,
      objet: e.objet,
      objetId: e.objetId,
      avant: (entree.avant ?? undefined) as Prisma.InputJsonValue | undefined,
      apres: (entree.apres ?? undefined) as Prisma.InputJsonValue | undefined,
      empreinte: empreinte(entree, precedente),
      precedente,
      // Société active de l'action (hors empreinte : la chaîne reste unique et globale).
      societeId: contexte.getStore()?.societe?.id ?? null,
    },
  });
}
