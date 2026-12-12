export type TypeTiers = "CLIENT" | "PROSPECT" | "FOURNISSEUR";

export interface Contact {
  id: string;
  nom: string;
  fonction: string | null;
  email: string | null;
  telephone: string | null;
}

export interface Tiers {
  id: string;
  code: string;
  type: TypeTiers;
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
  createdAt: string;
  updatedAt: string;
  contacts?: Contact[];
}

/** Corps accepté par POST /api/clients (et partiellement par PUT). */
export interface ClientSaisi {
  code: string;
  type: TypeTiers;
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
}

export interface Anomalie {
  ligne: number;
  gravite: "erreur" | "avertissement";
  message: string;
}

export interface ClientImporte {
  ligne: number;
  code: string;
  type: "CLIENT" | "PROSPECT";
  raisonSociale: string;
  siren: string | null;
  tvaIntracom: string | null;
  intraGroupe: boolean;
  codePostal: string | null;
  ville: string | null;
  pays: string;
  emailFacturation: string | null;
  contact: { nom: string; fonction: string | null; email: string | null } | null;
}

export interface ResultatAnalyseImport {
  mode: "analyse";
  aCreer: number;
  anomalies: Anomalie[];
  apercu: ClientImporte[];
}

export interface ResultatValidationImport {
  mode: "valider";
  crees: number;
  anomalies: Anomalie[];
}

export type ResultatImport = ResultatAnalyseImport | ResultatValidationImport;
