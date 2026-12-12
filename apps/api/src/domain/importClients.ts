import ExcelJS from "exceljs";
import { normaliserSiren, sirenValide, tvaCoherente, tvaDepuisSiren } from "./identifiants.js";

/** Colonnes attendues dans le modèle Excel (en-tête de la première ligne). */
export const COLONNES = {
  code: "Code client",
  raisonSociale: "Raison sociale",
  siren: "SIREN",
  tvaIntracom: "N° TVA intracom",
  type: "Type (client/prospect)",
  intraGroupe: "Intra-groupe (oui/non)",
  adresse: "Adresse",
  codePostal: "Code postal",
  ville: "Ville",
  pays: "Pays",
  telephone: "Téléphone",
  emailFacturation: "E-mail facturation",
  contactNom: "Contact principal",
  contactFonction: "Fonction contact",
  contactEmail: "E-mail contact",
  conditionsPaiement: "Conditions de paiement",
  grilleTarifaire: "Grille tarifaire",
  source: "Source",
} as const;

type Champ = keyof typeof COLONNES;

export interface ClientImporte {
  ligne: number;
  code: string;
  type: "CLIENT" | "PROSPECT";
  raisonSociale: string;
  siren: string | null;
  tvaIntracom: string | null;
  intraGroupe: boolean;
  adresse: string | null;
  codePostal: string | null;
  ville: string | null;
  pays: string;
  telephone: string | null;
  emailFacturation: string | null;
  conditionsPaiement: string | null;
  grilleTarifaire: string | null;
  source: string | null;
  contact: { nom: string; fonction: string | null; email: string | null } | null;
}

export interface Anomalie {
  ligne: number;
  gravite: "erreur" | "avertissement";
  message: string;
}

export interface ResultatAnalyse {
  clients: ClientImporte[];
  anomalies: Anomalie[];
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function texte(v: ExcelJS.CellValue): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "object") {
    if ("text" in v && typeof v.text === "string") return v.text.trim() || null;
    if ("result" in v && v.result !== undefined) return String(v.result).trim() || null;
    if ("richText" in v) return v.richText.map((r) => r.text).join("").trim() || null;
  }
  const s = String(v).trim();
  return s === "" ? null : s;
}

/** Lit le classeur et renvoie les clients valides et les anomalies, sans rien écrire en base. */
export async function analyserClasseur(contenu: ArrayBuffer | Buffer): Promise<ResultatAnalyse> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(contenu as ArrayBuffer);
  const ws = wb.worksheets[0];
  const anomalies: Anomalie[] = [];
  if (!ws) return { clients: [], anomalies: [{ ligne: 0, gravite: "erreur", message: "Le classeur ne contient aucune feuille." }] };

  const index = new Map<Champ, number>();
  ws.getRow(1).eachCell((cell, col) => {
    const nom = texte(cell.value);
    for (const [champ, libelle] of Object.entries(COLONNES) as [Champ, string][]) {
      if (nom && nom.toLowerCase() === libelle.toLowerCase()) index.set(champ, col);
    }
  });
  for (const requis of ["raisonSociale"] as Champ[]) {
    if (!index.has(requis)) anomalies.push({ ligne: 1, gravite: "erreur", message: `Colonne obligatoire absente : « ${COLONNES[requis]} ».` });
  }
  if (anomalies.length) return { clients: [], anomalies };

  const clients: ClientImporte[] = [];
  const sirensVus = new Map<string, number>();
  const codesVus = new Map<string, number>();
  let compteur = 0;

  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const lire = (c: Champ) => (index.has(c) ? texte(row.getCell(index.get(c)!).value) : null);
    const raisonSociale = lire("raisonSociale");
    if (!raisonSociale && !lire("siren")) continue; // ligne vide
    compteur++;
    let valide = true;
    const err = (message: string) => { anomalies.push({ ligne: r, gravite: "erreur", message }); valide = false; };
    const avert = (message: string) => anomalies.push({ ligne: r, gravite: "avertissement", message });

    if (!raisonSociale) err("Raison sociale manquante.");

    const siren = normaliserSiren(lire("siren"));
    let tva = lire("tvaIntracom")?.replace(/\s/g, "").toUpperCase() ?? null;
    if (siren) {
      if (!sirenValide(siren)) err(`SIREN invalide : ${siren}.`);
      else {
        if (sirensVus.has(siren)) err(`SIREN en double avec la ligne ${sirensVus.get(siren)}.`);
        sirensVus.set(siren, r);
        if (tva && !tvaCoherente(tva, siren)) avert(`N° de TVA ${tva} incohérent avec le SIREN (attendu ${tvaDepuisSiren(siren)}).`);
        if (!tva) tva = tvaDepuisSiren(siren);
      }
    } else {
      avert("SIREN absent : obligatoire sur les factures aux professionnels.");
    }

    const code = lire("code") ?? `CLI-${String(compteur).padStart(4, "0")}`;
    if (codesVus.has(code)) err(`Code client en double avec la ligne ${codesVus.get(code)}.`);
    codesVus.set(code, r);

    const typeBrut = (lire("type") ?? "client").toLowerCase();
    if (!["client", "prospect"].includes(typeBrut)) err(`Type inconnu : « ${typeBrut} » (client ou prospect).`);

    const intraBrut = (lire("intraGroupe") ?? "non").toLowerCase();
    if (!["oui", "non"].includes(intraBrut)) err(`Intra-groupe doit valoir oui ou non (reçu « ${intraBrut} »).`);

    const codePostal = lire("codePostal");
    const pays = lire("pays") ?? "France";
    if (codePostal && pays.toLowerCase() === "france" && !/^\d{5}$/.test(codePostal)) avert(`Code postal inhabituel : ${codePostal}.`);

    for (const champ of ["emailFacturation", "contactEmail"] as Champ[]) {
      const e = lire(champ);
      if (e && !EMAIL.test(e)) err(`Adresse e-mail invalide (${COLONNES[champ]}) : ${e}.`);
    }

    const contactNom = lire("contactNom");
    if (valide && raisonSociale) {
      clients.push({
        ligne: r,
        code,
        type: typeBrut === "prospect" ? "PROSPECT" : "CLIENT",
        raisonSociale,
        siren,
        tvaIntracom: tva,
        intraGroupe: intraBrut === "oui",
        adresse: lire("adresse"),
        codePostal,
        ville: lire("ville"),
        pays,
        telephone: lire("telephone"),
        emailFacturation: lire("emailFacturation"),
        conditionsPaiement: lire("conditionsPaiement"),
        grilleTarifaire: lire("grilleTarifaire"),
        source: lire("source"),
        contact: contactNom ? { nom: contactNom, fonction: lire("contactFonction"), email: lire("contactEmail") } : null,
      });
    }
  }
  return { clients, anomalies };
}
