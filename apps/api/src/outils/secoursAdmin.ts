// Secours : si plus aucun administrateur ne peut se connecter, à lancer sur le serveur :
//   pnpm --filter api secours-admin <identifiant>
// Donne un mot de passe provisoire, débloque et réactive le compte, rend les droits d'administration et l'accès à toutes les sociétés.
import { randomBytes } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hacherMotDePasse } from "../auth/motDePasse.js";
import { journaliser } from "../auditStore.js";
import { LISTE_DROITS } from "../domain/droits.js";
import { premiereSociete } from "../societes.js";

try { process.loadEnvFile(".env"); } catch { /* variables déjà définies */ }
const identifiant = (process.argv[2] ?? "").trim().toLowerCase();
if (!identifiant) {
  console.error("Indiquez l'identifiant : pnpm --filter api secours-admin thibaud");
  process.exit(1);
}
const prisma = new PrismaClient();
const provisoire = `Secours-${randomBytes(6).toString("base64url")}-1`;
const motDePasse = await hacherMotDePasse(provisoire);
await premiereSociete(prisma); // au moins une société pour pouvoir travailler
await prisma.$transaction(async (tx) => {
  const u = await tx.utilisateur.findUnique({ where: { identifiant } });
  if (!u) throw new Error(`Aucun utilisateur « ${identifiant} ».`);
  await tx.utilisateur.update({ where: { id: u.id }, data: { motDePasse, doitChangerMotDePasse: true, actif: true, echecsConnexion: 0, verrouilleJusqua: null, role: "ADMINISTRATEUR", droits: [...LISTE_DROITS], societes: { connect: await tx.societe.findMany({ select: { id: true } }) } } }); // accès à toutes les sociétés
  await tx.session.deleteMany({ where: { utilisateurId: u.id } });
  await journaliser(tx, { utilisateur: "secours-serveur", action: "secours_administrateur", objet: "Utilisateur", objetId: u.id });
});
console.log(`Mot de passe provisoire de ${identifiant} : ${provisoire}\nIl devra être changé à la connexion.`);
await prisma.$disconnect();
