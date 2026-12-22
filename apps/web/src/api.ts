import type {
  AnalyseBL,
  Activite,
  ActiviteSaisie,
  EtapeOpportunite,
  EtapePipeline,
  Fiche360,
  IndicateursCrm,
  Opportunite,
  OpportuniteDetail,
  OpportuniteSaisie,
  PropositionRdv,
  SessionRdv,
  SourceRdv,
  StatutProposition,
  ConsentementRdv,
  TypeActivite,
  ApercuComptable,
  Article,
  ArticleSaisi,
  ControleFacturation,
  Emetteur,
  EtatAuth,
  EtatMicrosoft,
  EvenementOutlook,
  ClientSaisi,
  Depot,
  EtatCatalogueFournisseur,
  Famille,
  FicheStock,
  FournisseurResume,
  LienFournisseur,
  LienFournisseurSaisi,
  LigneCatalogue,
  LigneEtatStock,
  LigneOperationStock,
  LotExport,
  NumeroSerie,
  ParametresComptables,
  Piece,
  PieceResume,
  PieceSaisie,
  Preparation,
  PreparationResume,
  PropositionArticle,
  Reglement,
  ReglementSaisi,
  ResultatImport,
  SocieteAdmin,
  SocieteAutorisee,
  SocieteCreee,
  SocieteModifiee,
  SocieteSaisie,
  StatutPiece,
  StatutPreparation,
  StatutSerie,
  Tiers,
  TypePiece,
  Utilisateur,
  UtilisateurModifie,
  UtilisateurSaisi,
} from "./types";
import { nomFichierTelecharge } from "./utils/comptabilite";
import { extensionAudio } from "./utils/audio";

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
  compteComptable: "Compte tiers comptable",
  siteWeb: "Site internet",
  site: "Site internet",
  gammeIds: "Gammes",
  ligneIds: "Articles",
  identifiant: "Identifiant",
  nom: "Nom",
  email: "E-mail",
  role: "Rôle",
  droits: "Droits",
  motDePasse: "Mot de passe",
  nouveau: "Nouveau mot de passe",
  actuel: "Mot de passe actuel",
  du: "Date de début",
  au: "Date de fin",
  journalVentes: "Journal des ventes",
  libelleJournalVentes: "Libellé du journal des ventes",
  compteCollectifClients: "Compte collectif clients",
  comptesVente: "Comptes de vente",
  compteEcoParticipation: "Compte éco-participation",
  comptesTva: "Comptes de TVA",
  tresorerie: "Trésorerie",
  compteVente: "Compte de vente",
  tiersId: "Client",
  titre: "Titre",
  etape: "Étape",
  montantEstimeHT: "Montant estimé HT",
  dateCloturePrevue: "Date de clôture prévue",
  commercialId: "Commercial",
  motifPerte: "Motif de perte",
  opportuniteId: "Opportunité",
  contactId: "Contact",
  responsableId: "Responsable",
  dureeMinutes: "Durée",
  lieu: "Lieu",
  compteRendu: "Compte rendu",
  faite: "Fait",
  consentement: "Consentement",
  consentementPersonne: "Nom de la personne",
  source: "Source",
  synthese: "Synthèse",
  taches: "Tâches",
  creerDevis: "Créer le devis",
  lienTeams: "Lien de la réunion Teams",
  outlookEventId: "Événement Outlook",
  teamsJoinUrl: "Lien Teams",
  societeIds: "Sociétés autorisées",
  societeId: "Société",
  clientsDeId: "Clients partagés avec",
  catalogueDeId: "Catalogue partagé avec",
  stockDeId: "Stock partagé avec",
};

/**
 * Session expirée ou absente (401) reçue sur n'importe quel appel : l'application revient à l'écran de connexion.
 * Les écrans de connexion s'abonnent à cet événement (voir composants/Session.tsx).
 */
export const evenementsSession = new EventTarget();
export const SESSION_EXPIREE = "session-expiree";
// Un 401 sur ces routes veut dire « identifiant ou mot de passe incorrect », pas « session expirée ».
const SANS_ALERTE_401 = ["/api/auth/connexion", "/api/auth/etat"];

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

function signalerSessionExpiree(url: string, statut: number) {
  if (statut === 401 && !SANS_ALERTE_401.some((u) => url.startsWith(u))) evenementsSession.dispatchEvent(new Event(SESSION_EXPIREE));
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
    signalerSessionExpiree(url, rep.status);
    const message = c.message ?? `Erreur ${rep.status}.`;
    const details = Array.isArray(c.details) ? c.details.map(decrireIssue) : [];
    throw new ErreurApi(message, rep.status, details);
  }
  return corps as T;
}

const JSON_HEADERS = { "Content-Type": "application/json" };

/** Télécharge un fichier renvoyé par l'API (nom tiré de Content-Disposition), en gardant les octets tels quels. */
async function telecharger(url: string, nomParDefaut: string): Promise<string> {
  let rep: Response;
  try {
    rep = await fetch(url);
  } catch {
    throw new ErreurApi("Serveur injoignable. Vérifiez votre connexion et réessayez.", 0);
  }
  if (!rep.ok) {
    signalerSessionExpiree(url, rep.status);
    let message = `Erreur ${rep.status}.`;
    try {
      message = ((await rep.json()) as { message?: string }).message ?? message;
    } catch {
      /* corps non JSON */
    }
    throw new ErreurApi(message, rep.status);
  }
  const nom = nomFichierTelecharge(rep.headers.get("Content-Disposition"), nomParDefaut);
  const lien = document.createElement("a");
  lien.href = URL.createObjectURL(await rep.blob());
  lien.download = nom;
  document.body.appendChild(lien);
  lien.click();
  lien.remove();
  setTimeout(() => URL.revokeObjectURL(lien.href), 10_000);
  return nom;
}

const enJson = (methode: string, data: unknown): RequestInit => ({ method: methode, headers: JSON_HEADERS, body: JSON.stringify(data) });

export const api = {
  // --- Connexion et utilisateurs ---

  etatConnexion: (signal?: AbortSignal) => requete<EtatAuth>("/api/auth/etat", { signal }),

  initialiser: (data: { identifiant: string; nom: string; email: string | null; motDePasse: string }) => requete<Utilisateur>("/api/auth/initialisation", enJson("POST", data)),

  connecter: (identifiant: string, motDePasse: string) => requete<Utilisateur>("/api/auth/connexion", enJson("POST", { identifiant, motDePasse })),

  deconnecter: () => requete<null>("/api/auth/deconnexion", { method: "POST" }),

  changerMonMotDePasse: (actuel: string, nouveau: string) => requete<null>("/api/auth/mot-de-passe", enJson("POST", { actuel, nouveau })),

  listerUtilisateurs: (signal?: AbortSignal) => requete<Utilisateur[]>("/api/utilisateurs", { signal }),
  listerEquipe: (signal?: AbortSignal) => requete<{ id: string; nom: string }[]>("/api/crm/equipe", { signal }),

  creerUtilisateur: (data: UtilisateurSaisi) => requete<Utilisateur>("/api/utilisateurs", enJson("POST", data)),

  modifierUtilisateur: (id: string, data: UtilisateurModifie) => requete<Utilisateur>(`/api/utilisateurs/${encodeURIComponent(id)}`, enJson("PUT", data)),

  reinitialiserMotDePasse: (id: string, motDePasse: string) => requete<null>(`/api/utilisateurs/${encodeURIComponent(id)}/mot-de-passe`, enJson("POST", { motDePasse })),

  fermerSessions: (id: string) => requete<null>(`/api/utilisateurs/${encodeURIComponent(id)}/deconnecter`, enJson("POST", {})),

  // --- Comptabilité ---

  lireParametresComptables: (signal?: AbortSignal) => requete<ParametresComptables>("/api/comptabilite/parametres", { signal }),

  modifierParametresComptables: (data: Partial<ParametresComptables>) => requete<ParametresComptables>("/api/comptabilite/parametres", enJson("PUT", data)),

  apercuComptable: (du: string, au: string, signal?: AbortSignal) =>
    requete<ApercuComptable>(`/api/comptabilite/apercu?du=${encodeURIComponent(du)}&au=${encodeURIComponent(au)}`, { signal }),

  creerExportComptable: (du: string, au: string) => requete<LotExport>("/api/comptabilite/exports", enJson("POST", { du, au })),

  listerExportsComptables: (signal?: AbortSignal) => requete<LotExport[]>("/api/comptabilite/exports", { signal }),

  telechargerExport: (lot: LotExport, format: "fec" | "sage") =>
    telecharger(`/api/comptabilite/exports/${encodeURIComponent(lot.id)}/fichier?format=${format}`, `${lot.numero}-${format}.txt`),

  modifierFamille: (id: string, data: { libelle?: string; actif?: boolean; compteVente?: string | null }) => requete<Famille>(`/api/familles/${encodeURIComponent(id)}`, enJson("PUT", data)),

  creerFamille: (data: { code: string; libelle: string }) => requete<Famille>("/api/familles", enJson("POST", data)),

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

  // --- Catalogue d'un fournisseur lu sur son site ---

  lireCatalogueFournisseur: (fournisseurId: string, signal?: AbortSignal) => requete<EtatCatalogueFournisseur>(`/api/fournisseurs/${encodeURIComponent(fournisseurId)}/catalogue`, { signal }),

  chercherGammes: (fournisseurId: string, site: string) => requete<{ id: string }>(`/api/fournisseurs/${encodeURIComponent(fournisseurId)}/catalogue`, enJson("POST", { site })),

  lireGammes: (importId: string, gammeIds: string[]) => requete<{ id: string }>(`/api/fournisseurs/catalogues/${encodeURIComponent(importId)}/lire`, enJson("POST", { gammeIds })),

  arreterCatalogue: (importId: string) => requete<{ ok: boolean }>(`/api/fournisseurs/catalogues/${encodeURIComponent(importId)}/arreter`, enJson("POST", {})),

  listerLignesCatalogue: (importId: string) => requete<LigneCatalogue[]>(`/api/fournisseurs/catalogues/${encodeURIComponent(importId)}/lignes`),

  creerArticlesCatalogue: (importId: string, ligneIds: string[]) =>
    requete<{ crees: number; rattaches: number }>(`/api/fournisseurs/catalogues/${encodeURIComponent(importId)}/creer`, enJson("POST", { ligneIds })),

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

  // --- Sociétés (multi-société) ---

  /** Sociétés auxquelles l'utilisateur connecté a accès, avec la société active. */
  listerMesSocietes: (signal?: AbortSignal) => requete<SocieteAutorisee[]>("/api/societes", { signal }),

  /** Change la société de travail de la session. */
  changerSociete: (societeId: string) => requete<SocieteAutorisee>("/api/session/societe", enJson("POST", { societeId })),

  listerSocietesAdmin: (signal?: AbortSignal) => requete<SocieteAdmin[]>("/api/admin/societes", { signal }),

  creerSocieteAdmin: (data: SocieteCreee) => requete<SocieteAdmin>("/api/admin/societes", enJson("POST", data)),

  modifierSocieteAdmin: (id: string, data: SocieteModifiee) => requete<SocieteAdmin>(`/api/admin/societes/${encodeURIComponent(id)}`, enJson("PUT", data)),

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

  /** Fait lire un bon de livraison (photo ou PDF) par l'IA. Rien n'est enregistré ; le fichier n'est pas conservé. */
  analyserBonLivraison: (fichier: Blob, nomFichier: string, signal?: AbortSignal) => {
    const form = new FormData();
    form.append("fichier", fichier, nomFichier);
    return requete<AnalyseBL>("/api/stock/reception/analyse-bl", { method: "POST", body: form, signal });
  },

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

  // --- CRM ---

  listerOpportunites: (filtres: { etape?: EtapeOpportunite; tiersId?: string; ouvertes?: boolean }, signal?: AbortSignal) => {
    const p = new URLSearchParams();
    if (filtres.etape) p.set("etape", filtres.etape);
    if (filtres.tiersId) p.set("tiersId", filtres.tiersId);
    if (filtres.ouvertes) p.set("ouvertes", "oui");
    const qs = p.toString();
    return requete<Opportunite[]>(`/api/opportunites${qs ? `?${qs}` : ""}`, { signal });
  },

  pipeline: (signal?: AbortSignal) => requete<EtapePipeline[]>("/api/opportunites/pipeline", { signal }),

  lireOpportunite: (id: string, signal?: AbortSignal) => requete<OpportuniteDetail>(`/api/opportunites/${encodeURIComponent(id)}`, { signal }),

  creerOpportunite: (data: Partial<OpportuniteSaisie> & { tiersId: string; titre: string }) => requete<Opportunite>("/api/opportunites", enJson("POST", data)),

  modifierOpportunite: (id: string, data: Partial<OpportuniteSaisie>) => requete<Opportunite>(`/api/opportunites/${encodeURIComponent(id)}`, enJson("PUT", data)),

  listerActivites: (
    filtres: { tiersId?: string; opportuniteId?: string; type?: TypeActivite; aFaire?: boolean; mesActivites?: boolean; du?: string; au?: string },
    signal?: AbortSignal,
  ) => {
    const p = new URLSearchParams();
    if (filtres.tiersId) p.set("tiersId", filtres.tiersId);
    if (filtres.opportuniteId) p.set("opportuniteId", filtres.opportuniteId);
    if (filtres.type) p.set("type", filtres.type);
    if (filtres.aFaire) p.set("aFaire", "oui");
    if (filtres.mesActivites) p.set("mesActivites", "oui");
    if (filtres.du) p.set("du", filtres.du);
    if (filtres.au) p.set("au", filtres.au);
    const qs = p.toString();
    return requete<Activite[]>(`/api/activites${qs ? `?${qs}` : ""}`, { signal });
  },

  creerActivite: (data: Partial<ActiviteSaisie> & { type: TypeActivite; tiersId: string; objet: string; date: string }) => requete<Activite>("/api/activites", enJson("POST", data)),

  modifierActivite: (id: string, data: Partial<ActiviteSaisie>) => requete<Activite>(`/api/activites/${encodeURIComponent(id)}`, enJson("PUT", data)),

  fiche360: (tiersId: string, signal?: AbortSignal) => requete<Fiche360>(`/api/crm/clients/${encodeURIComponent(tiersId)}`, { signal }),

  indicateursCrm: (signal?: AbortSignal) => requete<IndicateursCrm>("/api/crm/indicateurs", { signal }),

  // --- Rendez-vous assisté ---

  ouvrirRdv: (activiteId: string, data: { consentement: ConsentementRdv; consentementPersonne: string }) =>
    requete<SessionRdv>(`/api/activites/${encodeURIComponent(activiteId)}/rdv`, enJson("POST", data)),

  lireRdv: (id: string, signal?: AbortSignal) => requete<SessionRdv>(`/api/rdv/${encodeURIComponent(id)}`, { signal }),

  lireFichierTranscription: (fichier: File) => {
    const form = new FormData();
    form.append("fichier", fichier);
    return requete<{ texte: string }>("/api/rdv/lire-fichier", { method: "POST", body: form });
  },

  analyserRdv: (id: string, data: { source: SourceRdv; texte: string }) => requete<SessionRdv>(`/api/rdv/${encodeURIComponent(id)}/analyser`, enJson("POST", data)),

  modifierProposition: (id: string, pid: string, data: { statut?: StatutProposition; articleId?: string | null; quantite?: number }) =>
    requete<PropositionRdv>(`/api/rdv/${encodeURIComponent(id)}/propositions/${encodeURIComponent(pid)}`, enJson("PUT", data)),

  validerRdv: (id: string, data: { synthese?: unknown; creerDevis: boolean; taches: { objet: string; date: string }[] }) =>
    requete<SessionRdv>(`/api/rdv/${encodeURIComponent(id)}/valider`, enJson("POST", data)),

  /** Dépose l'enregistrement audio du rendez-vous (champ « audio »), avec la progression de l'envoi. */
  deposerAudioRdv: (id: string, audio: Blob, onProgression?: (fraction: number) => void) =>
    envoyerAvecProgression(`/api/rdv/${encodeURIComponent(id)}/audio`, "audio", audio, `rdv.${extensionAudio(audio.type)}`, onProgression),

  transcrireRdv: (id: string) => requete<{ texte: string; service: string }>(`/api/rdv/${encodeURIComponent(id)}/transcrire`, enJson("POST", {})),

  supprimerAudioRdv: (id: string) => requete<null>(`/api/rdv/${encodeURIComponent(id)}/audio`, { method: "DELETE" }),

  /** Transcription de la réunion Teams du RDV (lien enregistré sur l'activité, ou collé par l'utilisateur). */
  transcriptionTeams: (id: string, lienTeams?: string) =>
    requete<{ texte: string }>(`/api/rdv/${encodeURIComponent(id)}/transcription-teams`, enJson("POST", lienTeams ? { lienTeams } : {})),

  // --- Microsoft 365 ---

  etatMicrosoft: (signal?: AbortSignal) => requete<EtatMicrosoft>("/api/microsoft/etat", { signal }),

  delierMicrosoft: () => requete<null>("/api/microsoft/deconnexion", { method: "POST" }),

  agendaOutlook: (du: string, au: string, signal?: AbortSignal) =>
    requete<EvenementOutlook[]>(`/api/microsoft/agenda?du=${encodeURIComponent(du)}&au=${encodeURIComponent(au)}`, { signal }),

  mettreDansOutlook: (activiteId: string, data: { teams: boolean; inviterContact: boolean }) =>
    requete<Activite & { lienOutlook: string | null }>(`/api/activites/${encodeURIComponent(activiteId)}/outlook`, enJson("POST", data)),

  lireActivite: (id: string, signal?: AbortSignal) => requete<Activite>(`/api/activites/${encodeURIComponent(id)}`, { signal }),
};

/**
 * Envoi d'un fichier en multipart avec XMLHttpRequest (fetch ne donne pas la progression de l'envoi).
 * Rejette avec une ErreurApi de statut 0 si le réseau est absent.
 */
function envoyerAvecProgression(url: string, champ: string, contenu: Blob, nomFichier: string, onProgression?: (fraction: number) => void): Promise<void> {
  return new Promise((resoudre, rejeter) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total > 0) onProgression?.(e.loaded / e.total);
    };
    xhr.onerror = () => rejeter(new ErreurApi("Serveur injoignable. Vérifiez votre connexion et réessayez.", 0));
    xhr.ontimeout = xhr.onerror;
    xhr.onabort = () => rejeter(new ErreurApi("Envoi interrompu.", 0));
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgression?.(1);
        return resoudre();
      }
      let message = `Erreur ${xhr.status}.`;
      try {
        message = (JSON.parse(xhr.responseText) as { message?: string }).message ?? message;
      } catch {
        /* corps non JSON (proxy) */
      }
      if (xhr.status === 413) message = "Enregistrement trop volumineux pour le serveur.";
      signalerSessionExpiree(url, xhr.status);
      rejeter(new ErreurApi(message, xhr.status));
    };
    const form = new FormData();
    form.append(champ, contenu, nomFichier);
    xhr.send(form);
  });
}

export function messageErreur(e: unknown): string {
  if (e instanceof ErreurApi) return e.message;
  return "Une erreur inattendue est survenue.";
}
