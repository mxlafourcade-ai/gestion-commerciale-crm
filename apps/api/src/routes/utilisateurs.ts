// Connexion, sessions et gestionnaire des utilisateurs (comptes, rôles, droits).
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Prisma, PrismaClient, Utilisateur } from "@prisma/client";
import { z } from "zod";
import { journaliser } from "../auditStore.js";
import { erreur } from "../stockStore.js";
import { contexte, utilisateurCourant, type UtilisateurConnecte } from "../auth/contexte.js";
import { empreinteJeton, hacherMotDePasse, nouveauJeton, verifierMotDePasse } from "../auth/motDePasse.js";
import { chargerSocieteActive, premiereSociete, resoudreSocieteActive } from "../societes.js";
import { DROITS, DUREE_SESSION_MS, DUREE_VERROU_MS, ECHECS_MAX, LISTE_DROITS, ROLES, droitRequis, problemeMotDePasse, type Role } from "../domain/droits.js";

export const COOKIE = "session";
const ROUTES_PUBLIQUES = new Set(["/api/sante", "/api/auth/etat", "/api/auth/connexion", "/api/auth/initialisation", "/api/microsoft/retour"]);
// Empreinte factice : même durée de calcul quand l'identifiant n'existe pas (on ne révèle pas quels comptes existent).
const EMPREINTE_FACTICE = hacherMotDePasse("mot de passe factice 0");

const identifiant = z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{2,40}$/, "Identifiant : 2 à 40 lettres sans accent, chiffres, points ou tirets.");
const droits = z.array(z.enum(LISTE_DROITS as [string, ...string[]])).max(LISTE_DROITS.length);
const role = z.enum(Object.keys(ROLES) as [Role, ...Role[]]);
const societeIds = z.array(z.string().uuid()).min(1, "Cochez au moins une société autorisée.").max(200);
const choixSociete = { select: { id: true, code: true, raisonSociale: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] } satisfies Prisma.Utilisateur$societesArgs;

/** Ce que l'on renvoie d'un utilisateur (avec ses sociétés autorisées si chargées) : jamais l'empreinte du mot de passe. */
export function presenterUtilisateur(u: Utilisateur & { societes?: { id: string; code: string; raisonSociale: string }[] }) {
  const { motDePasse: _m, ...reste } = u;
  return { ...reste, verrouille: !!u.verrouilleJusqua && u.verrouilleJusqua > new Date() };
}
const pourJournal = (u: Utilisateur) => presenterUtilisateur(u);

function connecte(u: Utilisateur): UtilisateurConnecte {
  return { id: u.id, identifiant: u.identifiant, nom: u.nom, role: u.role, droits: u.droits };
}

/** Contrôle d'accès sur toutes les routes /api : session valide, mot de passe à jour, droit exigé par la route. */
export function controleAcces(app: FastifyInstance, prisma: PrismaClient, actif: boolean) {
  app.addHook("onRequest", (_req, _reply, done) => contexte.run({ utilisateur: null, societe: null }, done));
  if (!actif) {
    // Sans authentification (tests métier) : on travaille dans la première société.
    app.addHook("onRequest", async (req: FastifyRequest) => {
      const chemin = req.url.split("?")[0];
      if (!chemin.startsWith("/api/") || ROUTES_PUBLIQUES.has(chemin)) return;
      contexte.getStore()!.societe = await chargerSocieteActive(prisma, (await premiereSociete(prisma)).id);
    });
    return;
  }
  app.addHook("onRequest", async (req: FastifyRequest, reply: FastifyReply) => {
    const chemin = req.url.split("?")[0];
    if (!chemin.startsWith("/api/") || ROUTES_PUBLIQUES.has(chemin)) return;
    const jeton = req.cookies[COOKIE];
    const session = jeton ? await prisma.session.findUnique({ where: { id: empreinteJeton(jeton) }, include: { utilisateur: true } }) : null;
    if (!session || session.expire < new Date() || !session.utilisateur.actif) {
      return reply.code(401).send({ message: "Session expirée : reconnectez-vous." });
    }
    const u = session.utilisateur;
    contexte.getStore()!.utilisateur = connecte(u);
    // Société active : celle de la session si l'utilisateur y a toujours accès, sinon la première autorisée.
    const societe = await resoudreSocieteActive(prisma, u.id, session.societeId);
    contexte.getStore()!.societe = societe;
    // Prolonge la session tant que l'utilisateur travaille (au plus une écriture par quart d'heure).
    const nouvelleExpiration = Date.now() + DUREE_SESSION_MS;
    if (nouvelleExpiration - session.expire.getTime() > 15 * 60_000) {
      await prisma.session.update({ where: { id: session.id }, data: { expire: new Date(nouvelleExpiration) } });
      poserCookie(reply, jeton!, new Date(nouvelleExpiration));
    }
    if (chemin.startsWith("/api/auth/")) return;
    if (u.doitChangerMotDePasse) return reply.code(403).send({ message: "Choisissez d'abord votre mot de passe personnel." });
    if (!societe && !chemin.startsWith("/api/utilisateurs") && !chemin.startsWith("/api/admin/")) {
      return reply.code(403).send({ message: "Vous n'avez accès à aucune société : demandez à un administrateur de vous en ouvrir une." });
    }
    const droit = droitRequis(req.method, chemin);
    if (droit && !u.droits.includes(droit)) {
      return reply.code(403).send({ message: `Vous n'avez pas le droit « ${DROITS[droit]} ». Demandez-le à un administrateur.` });
    }
  });
}

function poserCookie(reply: FastifyReply, jeton: string, expire: Date) {
  reply.setCookie(COOKIE, jeton, {
    path: "/api",
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.COOKIE_SECURISE === "oui" || process.env.NODE_ENV === "production",
    expires: expire,
  });
}

async function ouvrirSession(prisma: PrismaClient, req: FastifyRequest, reply: FastifyReply, u: Utilisateur) {
  const { jeton, id } = nouveauJeton();
  const expire = new Date(Date.now() + DUREE_SESSION_MS);
  await prisma.session.create({ data: { id, utilisateurId: u.id, expire, ip: req.ip, navigateur: req.headers["user-agent"]?.slice(0, 200) } });
  await prisma.session.deleteMany({ where: { expire: { lt: new Date() } } }); // ménage
  poserCookie(reply, jeton, expire);
}

/** Sociétés autorisées choisies pour un utilisateur : toutes doivent exister, au moins une. */
async function verifierSocietes(tx: Prisma.TransactionClient, ids: string[]) {
  const uniques = [...new Set(ids)];
  if (!uniques.length) throw erreur(400, "Cochez au moins une société autorisée.");
  const trouvees = await tx.societe.count({ where: { id: { in: uniques } } });
  if (trouvees !== uniques.length) throw erreur(400, "Société introuvable parmi les sociétés autorisées.");
  return uniques;
}

/** Vérifie qu'il reste au moins un administrateur actif après la modification envisagée. */
async function garderUnAdministrateur(tx: Prisma.TransactionClient, sauf: string) {
  const autres = await tx.utilisateur.count({ where: { id: { not: sauf }, actif: true, droits: { has: "administration" } } });
  if (autres === 0) throw erreur(409, "Il doit rester au moins un administrateur actif.");
}

export function routesUtilisateurs(app: FastifyInstance, prisma: PrismaClient) {
  // ---------- Connexion ----------

  app.get("/api/auth/etat", async (req) => {
    const initialise = (await prisma.utilisateur.count()) > 0;
    const jeton = req.cookies[COOKIE];
    const session = jeton ? await prisma.session.findUnique({ where: { id: empreinteJeton(jeton) }, include: { utilisateur: true } }) : null;
    const valide = session && session.expire > new Date() && session.utilisateur.actif;
    if (!valide) return { initialise, utilisateur: null, societe: null, societes: [], droits: DROITS, roles: ROLES };
    // Société active et sociétés autorisées : le sélecteur de société de la barre latérale.
    const active = await resoudreSocieteActive(prisma, session.utilisateurId, session.societeId);
    const societes = await prisma.societe.findMany({ where: { utilisateurs: { some: { id: session.utilisateurId } } }, ...choixSociete });
    return {
      initialise,
      utilisateur: presenterUtilisateur(session.utilisateur),
      societe: active ? { id: active.id, code: active.code, raisonSociale: active.raisonSociale } : null,
      societes: societes.map((s) => ({ ...s, active: s.id === active?.id })),
      droits: DROITS,
      roles: ROLES,
    };
  });

  /** Premier lancement : crée le compte administrateur (possible uniquement s'il n'existe aucun compte). */
  app.post("/api/auth/initialisation", async (req, reply) => {
    const data = z.object({ identifiant, nom: z.string().trim().min(1).max(100), email: z.string().email().nullish(), motDePasse: z.string() }).parse(req.body);
    const probleme = problemeMotDePasse(data.motDePasse, data.identifiant);
    if (probleme) throw erreur(400, probleme);
    const motDePasse = await hacherMotDePasse(data.motDePasse);
    await premiereSociete(prisma); // le premier administrateur a accès à toutes les sociétés (la première est créée si besoin)
    const u = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(424245)`;
      if ((await tx.utilisateur.count()) > 0) throw erreur(409, "Le logiciel est déjà initialisé : connectez-vous.");
      const toutes = await tx.societe.findMany({ select: { id: true } });
      const u = await tx.utilisateur.create({ data: { ...data, motDePasse, role: "ADMINISTRATEUR", droits: [...LISTE_DROITS], doitChangerMotDePasse: false, derniereConnexion: new Date(), societes: { connect: toutes } } });
      await journaliser(tx, { utilisateur: u.identifiant, action: "creation", objet: "Utilisateur", objetId: u.id, apres: pourJournal(u) });
      return u;
    });
    await ouvrirSession(prisma, req, reply, u);
    return reply.code(201).send(presenterUtilisateur(u));
  });

  app.post("/api/auth/connexion", async (req, reply) => {
    const { identifiant: ident, motDePasse } = z.object({ identifiant: z.string().trim().toLowerCase().max(40), motDePasse: z.string().max(200) }).parse(req.body);
    const u = await prisma.utilisateur.findUnique({ where: { identifiant: ident } });
    const bon = await verifierMotDePasse(motDePasse, u?.motDePasse ?? (await EMPREINTE_FACTICE));
    const refus = "Identifiant ou mot de passe incorrect.";
    if (!u || !u.actif) throw erreur(401, refus);
    if (u.verrouilleJusqua && u.verrouilleJusqua > new Date()) {
      throw erreur(423, `Compte bloqué après ${ECHECS_MAX} essais : réessayez après ${u.verrouilleJusqua.toLocaleTimeString("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" })} ou demandez à un administrateur.`);
    }
    if (!bon) {
      const echecs = u.echecsConnexion + 1;
      const verrou = echecs >= ECHECS_MAX ? new Date(Date.now() + DUREE_VERROU_MS) : null;
      await prisma.$transaction(async (tx) => {
        await tx.utilisateur.update({ where: { id: u.id }, data: { echecsConnexion: verrou ? 0 : echecs, verrouilleJusqua: verrou } });
        if (verrou) await journaliser(tx, { utilisateur: u.identifiant, action: "verrouillage", objet: "Utilisateur", objetId: u.id, apres: { echecs, verrouilleJusqua: verrou } });
      });
      throw erreur(401, refus);
    }
    const maj = await prisma.utilisateur.update({ where: { id: u.id }, data: { echecsConnexion: 0, verrouilleJusqua: null, derniereConnexion: new Date() } });
    await ouvrirSession(prisma, req, reply, maj);
    return presenterUtilisateur(maj);
  });

  app.post("/api/auth/deconnexion", async (req, reply) => {
    const jeton = req.cookies[COOKIE];
    if (jeton) await prisma.session.deleteMany({ where: { id: empreinteJeton(jeton) } });
    reply.clearCookie(COOKIE, { path: "/api" });
    return reply.code(204).send();
  });

  /** Changement de son propre mot de passe (obligatoire à la première connexion). Ferme les autres sessions. */
  app.post("/api/auth/mot-de-passe", async (req, reply) => {
    const moi = utilisateurCourant();
    if (!moi) throw erreur(401, "Session expirée : reconnectez-vous.");
    const { actuel, nouveau } = z.object({ actuel: z.string().max(200), nouveau: z.string() }).parse(req.body);
    const u = await prisma.utilisateur.findUniqueOrThrow({ where: { id: moi.id } });
    if (!(await verifierMotDePasse(actuel, u.motDePasse))) throw erreur(400, "Le mot de passe actuel est incorrect.");
    const probleme = problemeMotDePasse(nouveau, u.identifiant);
    if (probleme) throw erreur(400, probleme);
    if (nouveau === actuel) throw erreur(400, "Le nouveau mot de passe doit être différent de l'actuel.");
    const motDePasse = await hacherMotDePasse(nouveau);
    const jeton = req.cookies[COOKIE];
    await prisma.$transaction(async (tx) => {
      await tx.utilisateur.update({ where: { id: u.id }, data: { motDePasse, doitChangerMotDePasse: false } });
      await tx.session.deleteMany({ where: { utilisateurId: u.id, id: { not: jeton ? empreinteJeton(jeton) : "" } } });
      await journaliser(tx, { utilisateur: u.identifiant, action: "changement_mot_de_passe", objet: "Utilisateur", objetId: u.id });
    });
    return reply.code(204).send();
  });

  // ---------- Gestion des comptes (droit « administration ») ----------

  app.get("/api/utilisateurs", async () => {
    const liste = await prisma.utilisateur.findMany({ orderBy: [{ actif: "desc" }, { nom: "asc" }], include: { sessions: { where: { expire: { gt: new Date() } }, select: { id: true } }, societes: choixSociete } });
    return liste.map(({ sessions, ...u }) => ({ ...presenterUtilisateur(u), sessionsOuvertes: sessions.length }));
  });

  app.post("/api/utilisateurs", async (req, reply) => {
    const data = z.object({
      identifiant,
      nom: z.string().trim().min(1).max(100),
      email: z.string().email().nullish(),
      role,
      droits: droits.optional(),
      societeIds: societeIds.optional(), // sans précision : la société active de l'administrateur
      motDePasse: z.string(), // provisoire : l'utilisateur le changera à sa première connexion
    }).parse(req.body);
    const probleme = problemeMotDePasse(data.motDePasse, data.identifiant);
    if (probleme) throw erreur(400, probleme);
    const motDePasse = await hacherMotDePasse(data.motDePasse);
    const u = await prisma.$transaction(async (tx) => {
      if (await tx.utilisateur.findUnique({ where: { identifiant: data.identifiant } })) throw erreur(409, `L'identifiant « ${data.identifiant} » est déjà pris.`);
      const { societeIds: choisies, ...champs } = data;
      const active = contexte.getStore()?.societe?.id;
      const ids = await verifierSocietes(tx, choisies ?? (active ? [active] : []));
      const u = await tx.utilisateur.create({ data: { ...champs, droits: data.droits ?? [...ROLES[data.role].droits], motDePasse, doitChangerMotDePasse: true, societes: { connect: ids.map((id) => ({ id })) } }, include: { societes: choixSociete } });
      await journaliser(tx, { utilisateur: "systeme", action: "creation", objet: "Utilisateur", objetId: u.id, apres: pourJournal(u) });
      return u;
    });
    return reply.code(201).send(presenterUtilisateur(u));
  });

  /** Modification partielle : aucun champ par défaut. Changer le rôle sans droits applique les droits du rôle. */
  app.put("/api/utilisateurs/:id", async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const data = z.object({
      nom: z.string().trim().min(1).max(100).optional(),
      email: z.string().email().nullable().optional(),
      role: role.optional(),
      droits: droits.optional(),
      actif: z.boolean().optional(),
      debloquer: z.literal(true).optional(),
      societeIds: societeIds.optional(),
    }).parse(req.body);
    const moi = utilisateurCourant();
    const u = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(424245)`;
      const avant = await tx.utilisateur.findUnique({ where: { id }, include: { societes: choixSociete } });
      if (!avant) throw erreur(404, "Utilisateur introuvable.");
      const { debloquer, societeIds: choisies, ...champs } = data;
      const maj: Prisma.UtilisateurUpdateInput = { ...champs };
      if (choisies) maj.societes = { set: (await verifierSocietes(tx, choisies)).map((x) => ({ id: x })) };
      if (data.role && !data.droits) maj.droits = [...ROLES[data.role].droits];
      if (debloquer) Object.assign(maj, { echecsConnexion: 0, verrouilleJusqua: null });
      const droitsApres = (maj.droits as string[] | undefined) ?? avant.droits;
      const actifApres = data.actif ?? avant.actif;
      if (moi?.id === id && (!actifApres || !droitsApres.includes("administration"))) {
        throw erreur(409, "Vous ne pouvez pas retirer vos propres droits d'administration ni désactiver votre compte.");
      }
      if (avant.actif && avant.droits.includes("administration") && (!actifApres || !droitsApres.includes("administration"))) {
        await garderUnAdministrateur(tx, id);
      }
      const u = await tx.utilisateur.update({ where: { id }, data: maj, include: { societes: choixSociete } });
      if (!actifApres) await tx.session.deleteMany({ where: { utilisateurId: id } }); // déconnexion immédiate
      await journaliser(tx, { utilisateur: "systeme", action: "modification", objet: "Utilisateur", objetId: id, avant: pourJournal(avant), apres: pourJournal(u) });
      return u;
    });
    return presenterUtilisateur(u);
  });

  /** Réinitialise le mot de passe (provisoire, à changer à la connexion suivante) et ferme les sessions ouvertes. */
  app.post("/api/utilisateurs/:id/mot-de-passe", async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const { motDePasse: mdp } = z.object({ motDePasse: z.string() }).parse(req.body);
    const avant = await prisma.utilisateur.findUnique({ where: { id } });
    if (!avant) throw erreur(404, "Utilisateur introuvable.");
    const probleme = problemeMotDePasse(mdp, avant.identifiant);
    if (probleme) throw erreur(400, probleme);
    const motDePasse = await hacherMotDePasse(mdp);
    await prisma.$transaction(async (tx) => {
      await tx.utilisateur.update({ where: { id }, data: { motDePasse, doitChangerMotDePasse: true, echecsConnexion: 0, verrouilleJusqua: null } });
      await tx.session.deleteMany({ where: { utilisateurId: id } });
      await journaliser(tx, { utilisateur: "systeme", action: "reinitialisation_mot_de_passe", objet: "Utilisateur", objetId: id });
    });
    return reply.code(204).send();
  });

  /** Ferme toutes les sessions d'un utilisateur (poste perdu, départ…). */
  app.post("/api/utilisateurs/:id/deconnecter", async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    await prisma.$transaction(async (tx) => {
      const n = await tx.session.deleteMany({ where: { utilisateurId: id } });
      await journaliser(tx, { utilisateur: "systeme", action: "deconnexion_forcee", objet: "Utilisateur", objetId: id, apres: { sessionsFermees: n.count } });
    });
    return reply.code(204).send();
  });
}
