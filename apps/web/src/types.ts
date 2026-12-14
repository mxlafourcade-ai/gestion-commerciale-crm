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

// --- Catalogue d'articles ---

export type TypeArticle = "STOCKE" | "SERVICE" | "GARANTIE" | "LICENCE" | "ABONNEMENT" | "FORFAIT";
export type OrigineFiche = "MANUELLE" | "IA";

export interface Famille {
  id: string;
  code: string;
  libelle: string;
  actif: boolean;
  _count?: { articles: number };
}

export interface FournisseurResume {
  id: string;
  code: string;
  raisonSociale: string;
}

export interface LienFournisseur {
  id: string;
  fournisseurId: string;
  referenceFournisseur: string | null;
  prixAchatHT: number | null;
  delaiJours: number | null;
  principal: boolean;
  fournisseur?: FournisseurResume;
}

export interface CalculPrixArticle {
  prixVenteTTC: number | null;
  ecoParticipationTTC: number;
  marge: number | null;
  tauxMarque: number | null;
  tauxMarge: number | null;
  coefficient: number | null;
}

export interface Article {
  id: string;
  code: string;
  designation: string;
  description: string | null;
  familleId: string | null;
  famille?: { id?: string; code: string; libelle: string } | null;
  type: TypeArticle;
  marque: string | null;
  referenceFabricant: string | null;
  codeBarres: string | null;
  unite: string;
  prixAchatHT: number | null;
  prixVenteHT: number | null;
  tauxTva: number;
  ecoParticipationHT: number;
  suiviSerie: boolean;
  garantieMois: number | null;
  dureeMois: number | null;
  actif: boolean;
  notes: string | null;
  origine: OrigineFiche;
  createdAt: string;
  updatedAt: string;
  fournisseurs?: LienFournisseur[];
  calcul: CalculPrixArticle;
}

/** Corps accepté par POST /api/articles (et partiellement par PUT). */
export interface ArticleSaisi {
  code?: string;
  designation: string;
  description: string | null;
  familleId: string | null;
  type: TypeArticle;
  marque: string | null;
  referenceFabricant: string | null;
  codeBarres: string | null;
  unite: string;
  prixAchatHT: number | null;
  prixVenteHT: number | null;
  tauxTva: number;
  ecoParticipationHT: number;
  suiviSerie: boolean;
  garantieMois: number | null;
  dureeMois: number | null;
  actif: boolean;
  notes: string | null;
  origine?: OrigineFiche;
}

export interface Doublon {
  id: string;
  code: string;
  designation: string;
  motif: "reference" | "codeBarres" | "designation";
}

/** Fiche pré-remplie renvoyée par l'assistant IA (rien n'est enregistré). */
export interface FicheProposee {
  designation: string;
  description: string | null;
  marque: string | null;
  referenceFabricant: string | null;
  codeBarres: string | null;
  familleId: string | null;
  type: TypeArticle;
  unite: string;
  suiviSerie: boolean;
  garantieMois: number | null;
  dureeMois: number | null;
  prixAchatHT: number | null;
  prixVenteHT: null;
  tauxTva: number;
  ecoParticipationHT: number;
  origine: "IA";
}

export interface PropositionArticle {
  fiche: FicheProposee;
  confiance: "haute" | "moyenne" | "faible";
  aVerifier: string[];
  doublons: Doublon[];
}

export interface LienFournisseurSaisi {
  fournisseurId: string;
  referenceFournisseur: string | null;
  prixAchatHT: number | null;
  delaiJours: number | null;
  principal: boolean;
}
