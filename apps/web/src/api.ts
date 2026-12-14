import type {
  Article,
  ArticleSaisi,
  ControleFacturation,
  Emetteur,
  ClientSaisi,
  Depot,
  Famille,
  FicheStock,
  FournisseurResume,
  LienFournisseur,
  LienFournisseurSaisi,
  LigneEtatStock,
  LigneOperationStock,
  NumeroSerie,
  Piece,
  PieceResume,
  PieceSaisie,
  Preparation,
  PreparationResume,
  PropositionArticle,
  Reglement,
  ReglementSaisi,
  ResultatImport,
  SocieteSaisie,
  StatutPiece,
  StatutPreparation,
  StatutSerie,
  Tiers,
  TypePiece,
} from "./types";

/** Erreur renvoyée par l'API, avec le message destiné à l'utilisateur. */
export class ErreurApi extends Error {
  constructor(
    message: string,
    readonly statut: number,
    readonly details: string[] = [],
  ) {
    super(message);
  }
}

const LIBELLES: Record<string, string> = {
  code: "Code",
  type: "Type",
  raisonSociale: "Raison sociale",
  siren: "SIREN",
  tvaIntracom: "N° TVA intracom",
  intraGroupe: "Intra-groupe",
  adresse: "Adresse",
  codePostal: "Code postal",
  ville: "Ville",
  pays: "Pays",
  telephone: "Téléphone",
  emailFacturation: "E-mail de facturation",
  conditionsPaiement: "Conditions de paiement",
  grilleTarifaire: "Grille tarifaire",
  designation: "Désignation",
  description: "Description",
  familleId: "Famille",
  marque: "Marque",
  referenceFabricant: "Référence fabricant",
  codeBarres: "Code-barres",
  unite: "Unité",
  prixAchatHT: "Prix d'achat HT",
  prixVenteHT: "Prix de vente HT",
  tauxTva: "Taux de TVA",
  ecoParticipationHT: "Éco-participation HT",
  suiviSerie: "Suivi par numéro de série",
  garantieMois: "Garantie (mois)",
  dureeMois: "Durée (mois)",
  actif: "Actif",
  notes: "Notes",
  origine: "Origine",
  fournisseurId: "Fournisseur",
  referenceFournisseur: "Référence fournisseur",
  delaiJours: "Délai (jours)",
  texte: "Texte",
  clientId: "Client",
  objet: "Objet",
  referenceClient: "Référence client",
  dateValidite: "Date de validité",
  lignes: "Lignes",
  quantite: "Quantité",
  prixUnitaireHT: "Prix unitaire HT",
  remisePct: "Remise",
  statut: "Statut",
  depotId: "Dépôt",
  depotSourceId: "Dépôt de départ",
  depotDestinationId: "Dépôt d'arrivée",
  reference: "Référence",
  commentaire: "Commentaire",
  numerosSerie: "Numéros de série",
  quantiteComptee: "Quantité comptée",
  quantitePreparee: "Quantité préparée",
  articleId: "Article",
  libelle: "Libellé",
  adresseLivraison: "Adresse de livraison",
  montant: "Montant",
  date: "Date",
  mode: "Mode de règlement",
  sens: "Sens",
  affectations: "Affectations",
  factureId: "Facture",
  motif: "Motif",
};

interface IssueZod {
  path?: (string | number)[];
  message?: string;
  code?: string;
  format?: string;
  origin?: string;
}

function decrireIssue(i: IssueZod): string {
  let champ = i.path?.length ? (LIBELLES[String(i.path[0])] ?? String(i.path[0])) : "Requête";
  // Erreur dans une ligne de pièce : « Ligne 3 — Quantité ».
  if (i.path?.[0] === "lignes" && typeof i.path[1] === "number") {
    const sous = i.path[2] == null ? null : (LIBELLES[String(i.path[2])] ?? String(i.path[2]));
    champ = `Ligne ${i.path[1] + 1}${sous ? ` — ${sous}` : ""}`;
  }
  let detail = "valeur invalide";
  if (i.format === "email") detail = "adresse e-mail invalide";
  else if (i.code === "too_small") detail = i.origin === "number" ? "valeur trop petite" : "obligatoire";
  else if (i.code === "too_big") detail = i.origin === "number" ? "valeur trop grande" : "trop long";
  else if (i.code === "custom" && i.message) detail = i.message;
  return `${champ} : ${detail}.`;
}

async function requete<T>(url: string, init?: RequestInit): Promise<T> {
  let rep: Response;
  try {
    rep = await fetch(url, init);
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw new ErreurApi("Serveur injoignable. Vérifiez votre connexion et réessayez.", 0);
  }
  const texte = await rep.text();
  let corps: unknown = null;
  try {
    corps = texte ? JSON.parse(texte) : null;
  } catch {
    corps = null;
  }
  if (!rep.ok) {
    const c = (corps ?? {}) as { message?: string; details?: IssueZod[] };
    const message = c.message ?? `Erreur ${rep.status}.`;
    const details = Array.isArray(c.details) ? c.details.map(decrireIssue) : [];
    throw new ErreurApi(message, rep.status, details);
  }
  return corps as T;
}

const JSON_HEADERS = { "Content-Type": "application/json" };

export const api = {
  listerClients: (q: string, signal?: AbortSignal) =>
    requete<Tiers[]>(`/api/clients${q ? `?q=${encodeURIComponent(q)}` : ""}`, { signal }),

  lireClient: (id: string, signal?: AbortSignal) => requete<Tiers>(`/api/clients/${encodeURIComponent(id)}`, { signal }),

  creerClient: (data: ClientSaisi) =>
    requete<Tiers>("/api/clients", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(data) }),

  modifierClient: (id: string, data: Partial<ClientSaisi>) =>
    requete<Tiers>(`/api/clients/${encodeURIComponent(id)}`, { method: "PUT", headers: JSON_HEADERS, body: JSON.stringify(data) }),

  importerClients: (fichier: File, mode: "analyse" | "valider") => {
    const form = new FormData();
    form.append("fichier", fichier);
    return requete<ResultatImport>(`/api/clients/import?mode=${mode}`, { method: "POST", body: form });
  },

  listerFamilles: (signal?: AbortSignal) => requete<Famille[]>("/api/familles", { signal }),

  listerFournisseurs: (signal?: AbortSignal) => requete<FournisseurResume[]>("/api/fournisseurs", { signal }),

  listerArticles: (filtres: { q?: string; familleId?: string; inactifs?: boolean }, signal?: AbortSignal) => {
    const p = new URLSearchParams();
    if (filtres.q) p.set("q", filtres.q);
    if (filtres.familleId) p.set("familleId", filtres.familleId);
    if (filtres.inactifs) p.set("inactifs", "oui");
    const qs = p.toString();
    return requete<Article[]>(`/api/articles${qs ? `?${qs}` : ""}`, { signal });
  },

  lireArticle: (id: string, signal?: AbortSignal) => requete<Article>(`/api/articles/${encodeURIComponent(id)}`, { signal }),

  creerArticle: (data: ArticleSaisi) =>
    requete<Article>("/api/articles", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(data) }),

  modifierArticle: (id: string, data: Partial<ArticleSaisi>) =>
    requete<Article>(`/api/articles/${encodeURIComponent(id)}`, { method: "PUT", headers: JSON_HEADERS, body: JSON.stringify(data) }),

  lierFournisseur: (id: string, data: LienFournisseurSaisi) =>
    requete<LienFournisseur>(`/api/articles/${encodeURIComponent(id)}/fournisseurs`, { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(data) }),

  proposerArticle: (texte: string, signal?: AbortSignal) =>
    requete<PropositionArticle>("/api/articles/proposition", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ texte }), signal }),

  listerPieces: (filtres: { type: TypePiece; statut?: string; q?: string; clientId?: string; impayees?: boolean }, signal?: AbortSignal) => {
    const p = new URLSearchParams({ type: filtres.type });
    if (filtres.statut) p.set("statut", filtres.statut);
    if (filtres.q) p.set("q", filtres.q);
    if (filtres.clientId) p.set("clientId", filtres.clientId);
    if (filtres.impayees) p.set("impayees", "oui");
    return requete<PieceResume[]>(`/api/pieces?${p.toString()}`, { signal });
  },

  lirePiece: (id: string, signal?: AbortSignal) => requete<Piece>(`/api/pieces/${encodeURIComponent(id)}`, { signal }),

  creerPiece: (data: PieceSaisie & { type: TypePiece }) =>
    requete<Piece>("/api/pieces", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(data) }),

  modifierPiece: (id: string, data: Partial<PieceSaisie>) =>
    requete<Piece>(`/api/pieces/${encodeURIComponent(id)}`, { method: "PUT", headers: JSON_HEADERS, body: JSON.stringify(data) }),

  changerStatutPiece: (id: string, statut: StatutPiece) =>
    requete<Piece>(`/api/pieces/${encodeURIComponent(id)}/statut`, { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ statut }) }),

  transformerDevis: (id: string, referenceClient: string | null) =>
    requete<Piece>(`/api/pieces/${encodeURIComponent(id)}/transformer`, { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ referenceClient }) }),

  // --- Facturation ---

  facturerCommande: (id: string) => requete<Piece>(`/api/pieces/${encodeURIComponent(id)}/facturer`, { method: "POST", headers: JSON_HEADERS, body: "{}" }),

  validerPiece: (id: string) => requete<Piece>(`/api/pieces/${encodeURIComponent(id)}/valider`, { method: "POST", headers: JSON_HEADERS, body: "{}" }),

  creerAvoir: (factureId: string, data: { motif?: string | null; lignes?: { ligneId: string; quantite: number }[] }) =>
    requete<Piece>(`/api/pieces/${encodeURIComponent(factureId)}/avoir`, { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(data) }),

  imputerAvoir: (avoirId: string, data: { factureId: string; montant: number }) =>
    requete<Reglement>(`/api/pieces/${encodeURIComponent(avoirId)}/imputer`, { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(data) }),

  listerReglements: (filtres: { clientId?: string }, signal?: AbortSignal) =>
    requete<Reglement[]>(`/api/reglements${filtres.clientId ? `?clientId=${encodeURIComponent(filtres.clientId)}` : ""}`, { signal }),

  creerReglement: (data: ReglementSaisi) => requete<Reglement>("/api/reglements", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(data) }),

  supprimerReglement: (id: string) => requete<null>(`/api/reglements/${encodeURIComponent(id)}`, { method: "DELETE" }),

  controlerFacturation: () => requete<ControleFacturation>("/api/facturation/controle"),

  lireSociete: (signal?: AbortSignal) => requete<Emetteur | null>("/api/societe", { signal }),

  modifierSociete: (data: SocieteSaisie) => requete<Emetteur>("/api/societe", { method: "PUT", headers: JSON_HEADERS, body: JSON.stringify(data) }),

  // --- Stock ---

  listerDepots: (signal?: AbortSignal) => requete<Depot[]>("/api/depots", { signal }),

  creerDepot: (data: { code: string; libelle: string }) =>
    requete<Depot>("/api/depots", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(data) }),

  etatStock: (filtres: { q?: string; depotId?: string; alertes?: boolean }, signal?: AbortSignal) => {
    const p = new URLSearchParams();
    if (filtres.q) p.set("q", filtres.q);
    if (filtres.depotId) p.set("depotId", filtres.depotId);
    if (filtres.alertes) p.set("alertes", "oui");
    const qs = p.toString();
    return requete<LigneEtatStock[]>(`/api/stock${qs ? `?${qs}` : ""}`, { signal });
  },

  ficheStock: (articleId: string, signal?: AbortSignal) => requete<FicheStock>(`/api/stock/articles/${encodeURIComponent(articleId)}`, { signal }),

  receptionner: (data: { depotId: string; fournisseurId?: string | null; reference?: string | null; commentaire?: string | null; lignes: LigneOperationStock[] }) =>
    requete<{ groupe: string }>("/api/stock/receptions", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(data) }),

  sortirStock: (data: { depotId: string; commentaire: string; lignes: LigneOperationStock[] }) =>
    requete<{ groupe: string }>("/api/stock/sorties", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(data) }),

  retourClient: (data: { depotId: string; reference?: string | null; commentaire?: string | null; lignes: LigneOperationStock[] }) =>
    requete<{ groupe: string }>("/api/stock/retours", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(data) }),

  transferer: (data: { depotSourceId: string; depotDestinationId: string; commentaire?: string | null; lignes: LigneOperationStock[] }) =>
    requete<{ groupe: string }>("/api/stock/transferts", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(data) }),

  inventorier: (data: { depotId: string; articleId: string; quantiteComptee: number; commentaire?: string | null }) =>
    requete<{ ecart: number }>("/api/stock/inventaire", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(data) }),

  listerSeries: (filtres: { q?: string; articleId?: string; statut?: StatutSerie; depotId?: string }, signal?: AbortSignal) => {
    const p = new URLSearchParams();
    if (filtres.q) p.set("q", filtres.q);
    if (filtres.articleId) p.set("articleId", filtres.articleId);
    if (filtres.statut) p.set("statut", filtres.statut);
    if (filtres.depotId) p.set("depotId", filtres.depotId);
    const qs = p.toString();
    return requete<NumeroSerie[]>(`/api/series${qs ? `?${qs}` : ""}`, { signal });
  },

  // --- Préparation des commandes ---

  listerPreparations: (filtres: { statut?: StatutPreparation; commandeId?: string }, signal?: AbortSignal) => {
    const p = new URLSearchParams();
    if (filtres.statut) p.set("statut", filtres.statut);
    if (filtres.commandeId) p.set("commandeId", filtres.commandeId);
    const qs = p.toString();
    return requete<PreparationResume[]>(`/api/preparations${qs ? `?${qs}` : ""}`, { signal });
  },

  lirePreparation: (id: string, signal?: AbortSignal) => requete<Preparation>(`/api/preparations/${encodeURIComponent(id)}`, { signal }),

  creerPreparation: (commandeId: string, data: { depotId?: string; commentaire?: string | null } = {}) =>
    requete<Preparation>(`/api/pieces/${encodeURIComponent(commandeId)}/preparations`, { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(data) }),

  validerPreparation: (id: string, lignes: { id: string; quantitePreparee: number; numerosSerie?: string[] }[]) =>
    requete<Preparation>(`/api/preparations/${encodeURIComponent(id)}/valider`, { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ lignes }) }),

  annulerPreparation: (id: string) => requete<Preparation>(`/api/preparations/${encodeURIComponent(id)}/annuler`, { method: "POST", headers: JSON_HEADERS, body: "{}" }),
};

export function messageErreur(e: unknown): string {
  if (e instanceof ErreurApi) return e.message;
  return "Une erreur inattendue est survenue.";
}
