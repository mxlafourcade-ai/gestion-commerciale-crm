// Contrôle d'une base (en général une sauvegarde restaurée dans une base temporaire) :
// nombre de clients, de pièces et de factures, et intégrité de la chaîne du journal d'audit.
//   DATABASE_URL=postgresql://…/base_a_verifier node dist/outils/verifierBase.js
// Code de sortie 0 si tout est cohérent, 1 si la chaîne d'audit est rompue ou la base illisible.
// Lecture seule : rien n'est écrit dans la base contrôlée.
import { PrismaClient, type JournalAudit } from "@prisma/client";
import { empreinte } from "../audit.js";

try { process.loadEnvFile(".env"); } catch { /* variables déjà définies (ne remplace pas DATABASE_URL s'il est fourni) */ }

const prisma = new PrismaClient();
const PAQUET = 5000;

try {
  const [clients, pieces, factures, facturesValidees, avoirs] = await Promise.all([
    prisma.tiers.count(),
    prisma.pieceVente.count(),
    prisma.pieceVente.count({ where: { type: "FACTURE" } }),
    prisma.pieceVente.count({ where: { type: "FACTURE", statut: "VALIDEE" } }),
    prisma.pieceVente.count({ where: { type: "AVOIR" } }),
  ]);
  console.log(`Tiers (clients et fournisseurs) : ${clients}`);
  console.log(`Pièces de vente : ${pieces}`);
  console.log(`Factures : ${factures} (dont ${facturesValidees} validées)`);
  console.log(`Avoirs : ${avoirs}`);

  // Journal d'audit relu par paquets, dans l'ordre : chaque entrée doit être chaînée à la précédente
  // (même calcul que verifierChaine, sans charger tout le journal en mémoire).
  let total = 0;
  let precedente: string | null = null;
  let dernierId: bigint | null = null;
  let rupture: bigint | null = null;
  lecture: for (;;) {
    const lot: JournalAudit[] = await prisma.journalAudit.findMany({ orderBy: { id: "asc" }, take: PAQUET, ...(dernierId === null ? {} : { cursor: { id: dernierId }, skip: 1 }) });
    if (lot.length === 0) break;
    for (const j of lot) {
      const entree = { ...j, horodatage: j.horodatage.toISOString(), avant: j.avant ?? undefined, apres: j.apres ?? undefined };
      if (j.precedente !== precedente || empreinte(entree, precedente) !== j.empreinte) {
        rupture = j.id;
        break lecture;
      }
      precedente = j.empreinte;
      dernierId = j.id;
      total++;
    }
  }
  if (rupture !== null) {
    console.error(`ÉCHEC : la chaîne du journal d'audit est rompue à l'entrée n° ${rupture} (${total} entrées intactes avant elle).`);
    process.exitCode = 1;
  } else {
    console.log(`Journal d'audit : ${total} entrées, chaîne intacte.`);
  }
} catch (e) {
  console.error(`ÉCHEC : base illisible (${e instanceof Error ? e.message : String(e)}).`);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
