// Création du premier administrateur en ligne de commande, sur le serveur.
// En ligne, l'écran « premier lancement » est fermé par Caddy : sinon, n'importe qui découvrant le site
// avant vous pourrait créer ce compte. À lancer une seule fois, juste après la mise en route :
//   docker compose exec app node dist/outils/premierAdmin.js <identifiant> "<Prénom Nom>"
//   (en local : pnpm --filter api premier-admin <identifiant> "<Prénom Nom>")
// Donne un mot de passe provisoire, à remplacer à la première connexion.
import { randomBytes } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hacherMotDePasse } from "../auth/motDePasse.js";
import { journaliser } from "../auditStore.js";
import { LISTE_DROITS } from "../domain/droits.js";
import { premiereSociete } from "../societes.js";

try { process.loadEnvFile(".env"); } catch { /* variables déjà définies */ }
const identifiant = (process.argv[2] ?? "").trim().toLowerCase();
const nom = (process.argv[3] ?? "").trim();
if (!/^[a-z0-9._-]{2,40}$/.test(identifiant) || !nom || nom.length > 100) {
  console.error('Usage : premierAdmin <identifiant> "<Prénom Nom>"  (identifiant : 2 à 40 lettres sans accent, chiffres, points ou tirets)');
  process.exit(1);
}
const prisma = new PrismaClient();
const provisoire = `Provisoire-${randomBytes(6).toString("base64url")}-1`;
const motDePasse = await hacherMotDePasse(provisoire);
try {
  await premiereSociete(prisma); // crée la première société si aucune n'existe
  await prisma.$transaction(async (tx) => {
    // Même verrou que l'écran de premier lancement : jamais deux premiers administrateurs.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(424245)`;
    if ((await tx.utilisateur.count()) > 0) throw new Error("Le logiciel est déjà initialisé : un compte existe. En cas de perte d'accès, utilisez secoursAdmin.");
    const toutes = await tx.societe.findMany({ select: { id: true } }); // accès à toutes les sociétés existantes
    const u = await tx.utilisateur.create({ data: { identifiant, nom, motDePasse, role: "ADMINISTRATEUR", droits: [...LISTE_DROITS], doitChangerMotDePasse: true, societes: { connect: toutes } } });
    const { motDePasse: _m, ...apres } = u;
    await journaliser(tx, { utilisateur: "premier-lancement-serveur", action: "creation", objet: "Utilisateur", objetId: u.id, apres });
  });
  console.log(`Administrateur « ${identifiant} » créé.\nMot de passe provisoire : ${provisoire}\nIl devra être changé à la première connexion.`);
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e));
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
