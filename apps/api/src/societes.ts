// Multi-société : société active de la requête, référentiels empruntés (clients, catalogue, stock)
// et création d'une société avec ses paramètres par défaut.
import type { Prisma, PrismaClient } from "@prisma/client";
import { contexte } from "./auth/contexte.js";
import { erreur } from "./stockStore.js";
import { journaliser } from "./auditStore.js";

type Db = Prisma.TransactionClient | PrismaClient;

/** Ce qui décide des partages d'une société : null = la société a son propre référentiel. */
export interface ChoixPartage {
  clientsDeId: string | null;
  catalogueDeId: string | null;
  stockDeId: string | null;
}

export interface Sources {
  /** Société propriétaire des tiers (clients, prospects, fournisseurs) utilisés. */
  idClients: string;
  /** Société propriétaire des familles et articles utilisés. */
  idCatalogue: string;
  /** Société propriétaire des dépôts (donc du stock) utilisés. */
  idStock: string;
}

export interface SocieteActive extends Sources {
  id: string;
  code: string;
  raisonSociale: string;
  /** Sociétés qui sortent du même stock (la source et celles qui l'empruntent) : pour les quantités réservées. */
  societesDuStock: string[];
}

export const REFERENTIELS = {
  clientsDeId: "clients",
  catalogueDeId: "catalogue",
  stockDeId: "stock",
} as const satisfies Record<keyof ChoixPartage, string>;

/** Sources effectives d'une société : celle dont elle emprunte le référentiel, sinon elle-même. */
export function resoudreSources(s: { id: string } & ChoixPartage): Sources {
  return { idClients: s.clientsDeId ?? s.id, idCatalogue: s.catalogueDeId ?? s.id, idStock: s.stockDeId ?? s.id };
}

/**
 * Contrôle les choix de partage d'une nouvelle société. Une société source ne peut pas elle-même emprunter
 * ce référentiel (pas de chaîne). Renvoie le message d'erreur, ou null si les choix sont valables.
 */
export function problemePartage(choix: Partial<ChoixPartage>, societes: ({ id: string; code: string } & ChoixPartage)[]): string | null {
  for (const champ of Object.keys(REFERENTIELS) as (keyof ChoixPartage)[]) {
    const sourceId = choix[champ];
    if (!sourceId) continue;
    const source = societes.find((s) => s.id === sourceId);
    if (!source) return `Société introuvable pour le partage du référentiel ${REFERENTIELS[champ]}.`;
    if (source[champ]) return `La société ${source.code} emprunte déjà le référentiel ${REFERENTIELS[champ]} d'une autre société : elle ne peut pas le partager à son tour.`;
  }
  return null;
}

export async function chargerSocieteActive(db: Db, id: string): Promise<SocieteActive> {
  const s = await db.societe.findUniqueOrThrow({ where: { id } });
  const sources = resoudreSources(s);
  const duStock = await db.societe.findMany({ where: { OR: [{ id: sources.idStock }, { stockDeId: sources.idStock }] }, select: { id: true } });
  return { id: s.id, code: s.code, raisonSociale: s.raisonSociale, ...sources, societesDuStock: duStock.map((x) => x.id) };
}

/** Société active de la requête en cours (résolue par le contrôle d'accès). */
export function societeActive(): SocieteActive {
  const s = contexte.getStore()?.societe;
  if (!s) throw erreur(409, "Aucune société active : choisissez une société.");
  return s;
}

// Paramétrage comptable par défaut (plan comptable général) : à ajuster avec la comptabilité de la société.
export const PARAMETRES_COMPTABLES_DEFAUT = {
  comptesVente: { STOCKE: "707000", LICENCE: "707000", SERVICE: "706000", FORFAIT: "706000", GARANTIE: "706000", ABONNEMENT: "706000", LIBRE: "707000" },
  comptesTva: { "20": "445712", "10": "445711", "5.5": "445710", "2.1": "445713" },
  tresorerie: {
    VIREMENT: { journal: "BQ", libelleJournal: "Banque", compte: "512000" },
    PRELEVEMENT: { journal: "BQ", libelleJournal: "Banque", compte: "512000" },
    CARTE: { journal: "BQ", libelleJournal: "Banque", compte: "512000" },
    CHEQUE: { journal: "BQ", libelleJournal: "Banque", compte: "511200" },
    ESPECES: { journal: "CA", libelleJournal: "Caisse", compte: "530000" },
  },
};

// Familles de départ d'un catalogue propre, tirées des achats réels ; modifiables ensuite.
export const FAMILLES_DEFAUT: [string, string][] = [
  ["PC", "Ordinateurs portables et fixes"],
  ["ECR", "Écrans et moniteurs"],
  ["SRV", "Serveurs et composants serveur"],
  ["STO", "Stockage (SSD, disques, NAS)"],
  ["RES", "Réseau et Wi-Fi"],
  ["TEL", "Téléphonie (IP, DECT, mobiles)"],
  ["VIS", "Visioconférence et audio"],
  ["IMP", "Impression et étiquettes"],
  ["SCA", "Lecteurs code-barres et terminaux"],
  ["ACC", "Câbles, accessoires et protections"],
  ["LIC", "Licences logicielles"],
  ["GAR", "Garanties et support constructeur"],
  ["PRE", "Prestations et services"],
];

/** Paramètres comptables de la société, créés avec les valeurs par défaut s'ils manquent. */
export async function parametresSociete(tx: Db, societeId: string) {
  const p = await tx.parametresComptables.findUnique({ where: { societeId } });
  if (p) return p;
  return tx.parametresComptables.upsert({ where: { societeId }, create: { societeId, ...PARAMETRES_COMPTABLES_DEFAUT }, update: {} });
}

/** Prépare une société qui vient d'être créée : paramètres comptables, dépôt PRINCIPAL et familles si elle a les siens. */
export async function initialiserSociete(tx: Prisma.TransactionClient, s: { id: string } & ChoixPartage) {
  await parametresSociete(tx, s.id);
  if (!s.stockDeId) await tx.depot.create({ data: { societeId: s.id, code: "PRINCIPAL", libelle: "Dépôt principal" } });
  if (!s.catalogueDeId) await tx.famille.createMany({ data: FAMILLES_DEFAUT.map(([code, libelle]) => ({ societeId: s.id, code, libelle })) });
}

/**
 * Première société : la plus ancienne. S'il n'en existe aucune, elle est créée (« à renseigner »)
 * et tous les utilisateurs existants y ont accès.
 */
export async function premiereSociete(prisma: PrismaClient) {
  const s = await prisma.societe.findFirst({ orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  if (s) return s;
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(424246)`;
    const deja = await tx.societe.findFirst({ orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
    if (deja) return deja;
    const utilisateurs = await tx.utilisateur.findMany({ select: { id: true } });
    const cree = await tx.societe.create({ data: { code: "PRINCIPALE", raisonSociale: "Nouvelle société (à renseigner)", utilisateurs: { connect: utilisateurs } } });
    await initialiserSociete(tx, cree);
    await journaliser(tx, { utilisateur: "systeme", action: "creation", objet: "Societe", objetId: cree.id, apres: cree });
    return cree;
  });
}

/**
 * Société active d'un utilisateur : celle de sa session s'il y a toujours accès, sinon la première autorisée.
 * null si l'utilisateur n'a accès à aucune société.
 */
export async function resoudreSocieteActive(prisma: PrismaClient, utilisateurId: string, societeSession: string | null): Promise<SocieteActive | null> {
  let autorisees = await prisma.societe.findMany({ where: { utilisateurs: { some: { id: utilisateurId } } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true } });
  if (!autorisees.length && (await prisma.societe.count()) === 0) {
    await premiereSociete(prisma);
    autorisees = await prisma.societe.findMany({ where: { utilisateurs: { some: { id: utilisateurId } } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true } });
  }
  if (!autorisees.length) return null;
  const id = autorisees.some((s) => s.id === societeSession) ? societeSession! : autorisees[0]!.id;
  return chargerSocieteActive(prisma, id);
}
