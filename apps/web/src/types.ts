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
  compteComptable: string | null;
  siteWeb: string | null;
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
  compteComptable: string | null;
  siteWeb: string | null;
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
  compteVente?: string | null;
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

// --- Catalogue d'un fournisseur lu sur son site ---

export interface GammeCatalogue {
  id: string;
  libelle: string;
  url: string | null;
  familleCode: string | null;
  statut: "NON_LUE" | "A_LIRE" | "EN_COURS" | "LUE" | "ECHEC";
  complete: boolean;
  erreur: string | null;
  nbLignes: number;
}

export interface ImportCatalogue {
  id: string;
  url: string;
  domaine: string;
  statut: "RECHERCHE_GAMMES" | "LECTURE" | "PRET" | "ECHEC";
  erreur: string | null;
  remarque: string | null;
  gammes: GammeCatalogue[];
}

export interface EtatCatalogueFournisseur {
  fournisseur: FournisseurResume & { siteWeb: string | null };
  import: ImportCatalogue | null;
}

export interface LigneCatalogue {
  id: string;
  gammeId: string;
  designation: string;
  referenceFabricant: string;
  familleCode: string | null;
  urlSource: string | null;
  fiable: boolean;
  statut: "PROPOSEE" | "CREEE" | "RATTACHEE";
  articleId: string | null;
  article: { id: string; code: string } | null;
}

export interface LienFournisseurSaisi {
  fournisseurId: string;
  referenceFournisseur: string | null;
  prixAchatHT: number | null;
  delaiJours: number | null;
  principal: boolean;
}

// --- Pièces de vente (devis, commandes, factures, avoirs) ---

export type TypePiece = "DEVIS" | "COMMANDE" | "FACTURE" | "AVOIR";
export type StatutPiece = "BROUILLON" | "ENVOYE" | "ACCEPTE" | "REFUSE" | "EN_COURS" | "PREPAREE" | "LIVREE" | "ANNULEE" | "VALIDEE";
/** État de paiement d'une facture ou d'un avoir validé (calculé par l'API). */
export type EtatPaiement = "NON_PAYEE" | "PARTIELLE" | "PAYEE";
export type CategorieOperation = "BIENS" | "SERVICES" | "MIXTE";

/** Ligne envoyée à l'API (POST / PUT /api/pieces). */
export interface LignePieceSaisie {
  type: "ARTICLE" | "TEXTE";
  articleId?: string | null;
  code?: string | null;
  designation: string;
  quantite: number;
  unite?: string | null;
  prixUnitaireHT: number;
  remisePct: number;
  tauxTva: number;
  ecoParticipationHT: number;
  prixAchatHT?: number | null;
}

export interface LignePiece extends LignePieceSaisie {
  id: string;
  ordre: number;
  montantHT: number;
}

export interface PieceResume {
  id: string;
  type: TypePiece;
  numero: string;
  statut: StatutPiece;
  date: string;
  dateValidite: string | null;
  clientId: string;
  clientNom: string;
  objet: string | null;
  totalHT: number;
  totalTTC: number;
  /** Factures et avoirs. */
  dateEcheance?: string | null;
  /** Factures et avoirs validés uniquement. */
  solde?: number;
  etatPaiement?: EtatPaiement;
}

export interface Emetteur {
  id: string;
  raisonSociale: string;
  siren: string | null;
  tvaIntracom: string | null;
  adresse: string | null;
  codePostal: string | null;
  ville: string | null;
}

export interface Piece extends PieceResume {
  clientAdresse: string | null;
  clientCodePostal: string | null;
  clientVille: string | null;
  clientSiren: string | null;
  clientTva: string | null;
  referenceClient: string | null;
  conditionsPaiement: string | null;
  notes: string | null;
  totalTVA: number;
  origineId: string | null;
  lignes: LignePiece[];
  client: { id: string; code: string; raisonSociale: string; emailFacturation: string | null };
  origine: { id: string; numero: string; type: TypePiece } | null;
  suites: { id: string; numero: string; type: TypePiece; statut: StatutPiece }[];
  ventilationTva: { taux: number; baseHT: number; montantTva: number }[];
  totalEco: number;
  marge: { montant: number; tauxMarque: number | null; lignesSansPrixAchat: number };
  emetteur?: Emetteur | null;
  // Factures et avoirs
  dateValidation?: string | null;
  categorieOperation?: CategorieOperation | null;
  adresseLivraison?: string | null;
  empreinte?: string | null;
  affectations?: AffectationPiece[];
}

export type SensReglement = "ENCAISSEMENT" | "REMBOURSEMENT" | "COMPENSATION";
export type ModeReglement = "VIREMENT" | "CHEQUE" | "CARTE" | "ESPECES" | "PRELEVEMENT" | "COMPENSATION";

/** Part d'un règlement affectée à une facture ou à un avoir (GET /api/pieces/:id). */
export interface AffectationPiece {
  id: string;
  reglementId: string;
  pieceId: string;
  montant: number;
  reglement: { id: string; date: string; sens: SensReglement; mode: ModeReglement; reference: string | null };
}

/** Règlement (GET /api/reglements). */
export interface Reglement {
  id: string;
  date: string;
  sens: SensReglement;
  mode: ModeReglement;
  montant: number;
  clientId: string;
  reference: string | null;
  commentaire: string | null;
  createdAt: string;
  client: { code: string; raisonSociale: string };
  affectations: { id: string; pieceId: string; montant: number; piece: { id: string; numero: string; type: TypePiece } }[];
}

export interface ReglementSaisi {
  sens: "ENCAISSEMENT" | "REMBOURSEMENT";
  mode: Exclude<ModeReglement, "COMPENSATION">;
  date: string;
  montant: number;
  clientId: string;
  reference?: string | null;
  commentaire?: string | null;
  affectations: { pieceId: string; montant: number }[];
}

export interface ControleFacturation {
  integre: boolean;
  pieces: number;
  premiereAnomalie?: string;
}

export interface SocieteSaisie {
  raisonSociale: string;
  siren: string | null;
  tvaIntracom: string | null;
  adresse: string | null;
  codePostal: string | null;
  ville: string | null;
}

/** En-tête accepté par POST /api/pieces (et partiellement par PUT). */
export interface PieceSaisie {
  type?: TypePiece;
  clientId: string;
  objet: string | null;
  referenceClient: string | null;
  dateValidite?: string | null;
  conditionsPaiement: string | null;
  notes: string | null;
  /** Factures et avoirs. */
  adresseLivraison?: string | null;
  lignes: LignePieceSaisie[];
}

// --- Stock et préparation ---

export interface Depot {
  id: string;
  code: string;
  libelle: string;
  actif: boolean;
  createdAt: string;
}

/** Ligne de l'état du stock (GET /api/stock). */
export interface LigneEtatStock {
  id: string;
  code: string;
  designation: string;
  marque: string | null;
  suiviSerie: boolean;
  actif: boolean;
  prixAchatHT: number | null;
  parDepot: Record<string, number>;
  enStock: number;
  reserve: number;
  disponible: number;
  coutMoyen: number | null;
  valeur: number | null;
}

export type MotifMouvement = "RECEPTION" | "PREPARATION" | "RETOUR" | "TRANSFERT" | "INVENTAIRE" | "CASSE";
export type StatutSerie = "EN_STOCK" | "LIVRE" | "HORS_STOCK";

export interface MouvementStock {
  id: string;
  date: string;
  motif: MotifMouvement;
  articleId: string;
  depotId: string;
  quantite: number;
  prixUnitaireHT: number | null;
  reference: string | null;
  fournisseurId: string | null;
  pieceId: string | null;
  preparationId: string | null;
  groupe: string | null;
  commentaire: string | null;
  utilisateur: string;
  depot: { code: string };
  numeroSerie: { numero: string } | null;
  article?: { code: string; designation: string };
}

export interface NumeroSerie {
  id: string;
  articleId: string;
  numero: string;
  statut: StatutSerie;
  depotId: string | null;
  dateEntree: string;
  dateSortie: string | null;
  clientId: string | null;
  pieceId: string | null;
  finGarantie: string | null;
  depot: { code: string } | null;
  article?: { id: string; code: string; designation: string };
  client?: { id: string; code: string; raisonSociale: string } | null;
  piece?: { id: string; numero: string } | null;
}

export interface FicheStock {
  article: { id: string; code: string; designation: string; suiviSerie: boolean; type: TypeArticle; garantieMois: number | null };
  parDepot: { depotId: string; code: string; libelle: string; quantite: number }[];
  reserve: number;
  mouvements: MouvementStock[];
  series: NumeroSerie[];
}

/** Ligne envoyée aux opérations de stock (réception, sortie, retour, transfert). */
export interface LigneOperationStock {
  articleId: string;
  quantite: number;
  prixUnitaireHT?: number | null;
  numerosSerie?: string[];
}

export type StatutPreparation = "A_PREPARER" | "VALIDEE" | "ANNULEE";

export interface PreparationResume {
  id: string;
  numero: string;
  statut: StatutPreparation;
  date: string;
  dateValidation: string | null;
  commandeId: string;
  depotId: string;
  commentaire: string | null;
  commande: { id: string; numero: string; clientNom: string };
  depot: { code: string };
  _count: { lignes: number };
}

export interface LignePreparation {
  id: string;
  preparationId: string;
  lignePieceId: string;
  articleId: string;
  article: { id: string; code: string; designation: string; suiviSerie: boolean; unite: string };
  lignePiece: { ordre: number; designation: string; quantite: number };
  quantiteDemandee: number;
  quantitePreparee: number;
  series: { numero: string; finGarantie: string | null }[];
  /** Présents sur GET /api/preparations/:id uniquement. */
  enStock?: number;
  seriesDisponibles?: string[];
}

export interface Preparation {
  id: string;
  numero: string;
  statut: StatutPreparation;
  date: string;
  dateValidation: string | null;
  commandeId: string;
  depotId: string;
  commentaire: string | null;
  commande: {
    id: string;
    numero: string;
    statut: StatutPiece;
    clientId: string;
    clientNom: string;
    clientAdresse: string | null;
    clientCodePostal: string | null;
    clientVille: string | null;
    referenceClient: string | null;
    objet: string | null;
  };
  depot: Depot;
  lignes: LignePreparation[];
}

// ---------- Utilisateurs et connexion ----------

export type RoleUtilisateur = "ADMINISTRATEUR" | "COMMERCIAL" | "LOGISTIQUE" | "COMPTABLE" | "LECTURE";

export interface Utilisateur {
  id: string;
  identifiant: string;
  nom: string;
  email: string | null;
  role: RoleUtilisateur;
  droits: string[];
  doitChangerMotDePasse: boolean;
  actif: boolean;
  echecsConnexion: number;
  verrouilleJusqua: string | null;
  verrouille: boolean;
  derniereConnexion: string | null;
  createdAt: string;
  updatedAt: string;
  /** Sociétés autorisées (renvoyées par la liste et la gestion des utilisateurs). */
  societes?: SocieteResume[];
  sessionsOuvertes?: number;
}

/** Société résumée (sélecteur de société, droits d'accès des utilisateurs). */
export interface SocieteResume {
  id: string;
  code: string;
  raisonSociale: string;
}

/** Société autorisée de l'utilisateur connecté (GET /api/societes, /api/auth/etat). */
export interface SocieteAutorisee extends SocieteResume {
  active: boolean;
}

/** Société vue par l'administration (GET /api/admin/societes) : informations et référentiels empruntés. */
export interface SocieteAdmin extends SocieteResume {
  siren: string | null;
  tvaIntracom: string | null;
  adresse: string | null;
  codePostal: string | null;
  ville: string | null;
  createdAt: string;
  clientsDeId: string | null;
  catalogueDeId: string | null;
  stockDeId: string | null;
  clientsDe: SocieteResume | null;
  catalogueDe: SocieteResume | null;
  stockDe: SocieteResume | null;
  _count: { utilisateurs: number };
}

/** Création d'une société : informations et partage des référentiels (null = propres à la société). */
export interface SocieteCreee extends SocieteSaisie {
  code: string;
  clientsDeId: string | null;
  catalogueDeId: string | null;
  stockDeId: string | null;
}

/** Modification d'une société : informations seulement (le partage ne change plus). */
export type SocieteModifiee = Partial<SocieteSaisie> & { code?: string };

export interface EtatAuth {
  initialise: boolean;
  utilisateur: Utilisateur | null;
  /** Société active de la session (null si non connecté ou sans société autorisée). */
  societe?: SocieteResume | null;
  /** Sociétés auxquelles l'utilisateur a accès. */
  societes?: SocieteAutorisee[];
  droits: Record<string, string>;
  roles: Record<string, { libelle: string; droits: string[] }>;
}

export interface UtilisateurSaisi {
  identifiant: string;
  nom: string;
  email: string | null;
  role: RoleUtilisateur;
  droits: string[];
  societeIds: string[];
  motDePasse: string;
}

export interface UtilisateurModifie {
  nom?: string;
  email?: string | null;
  role?: RoleUtilisateur;
  droits?: string[];
  actif?: boolean;
  debloquer?: true;
  societeIds?: string[];
}

// ---------- Comptabilité ----------

export type TypeCompteVente = "STOCKE" | "SERVICE" | "GARANTIE" | "LICENCE" | "ABONNEMENT" | "FORFAIT" | "LIBRE";
export type ModeTresorerie = "VIREMENT" | "CHEQUE" | "CARTE" | "ESPECES" | "PRELEVEMENT";

export interface ParametresComptables {
  journalVentes: string;
  libelleJournalVentes: string;
  compteCollectifClients: string;
  comptesVente: Record<TypeCompteVente, string>;
  compteEcoParticipation: string;
  comptesTva: Record<string, string>;
  tresorerie: Record<ModeTresorerie, { journal: string; libelleJournal: string; compte: string }>;
}

export interface EcritureComptable {
  journal: string;
  libelleJournal: string;
  numero: string;
  date: string;
  compte: string;
  libelleCompte: string;
  compteTiers: string | null;
  libelleTiers: string | null;
  piece: string;
  datePiece: string;
  libelle: string;
  echeance: string | null;
  debit: number;
  credit: number;
}

export interface ApercuComptable {
  nbPieces: number;
  nbReglements: number;
  totalDebit: number;
  anomalies: string[];
  ecritures: EcritureComptable[];
}

export interface LotExport {
  id: string;
  numero: string;
  du: string;
  au: string;
  utilisateur: string;
  nbEcritures: number;
  totalDebit: number;
  createdAt: string;
  _count?: { elements: number };
}

// ---------- CRM et rendez-vous assistés ----------

export type EtapeOpportunite = "DECOUVERTE" | "PROPOSITION" | "NEGOCIATION" | "GAGNEE" | "PERDUE";
export type TypeActivite = "RDV" | "APPEL" | "EMAIL" | "TACHE" | "NOTE";
export type ConsentementRdv = "ACCORD_ORAL" | "ACCORD_ECRIT" | "REFUS";
export type SourceRdv = "TRANSCRIPTION_TEAMS" | "TRANSCRIPTION_AUTRE" | "NOTES_COMMERCIAL";
export type StatutSessionRdv = "EN_COURS" | "ANALYSEE" | "VALIDEE";
export type StatutProposition = "PROPOSEE" | "ACCEPTEE" | "MODIFIEE" | "REJETEE";

export interface TiersResume {
  id: string;
  code: string;
  raisonSociale: string;
}

export interface Opportunite {
  id: string;
  tiersId: string;
  titre: string;
  etape: EtapeOpportunite;
  montantEstimeHT: number | null;
  dateCloturePrevue: string | null;
  commercialId: string | null;
  motifPerte: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  tiers?: TiersResume;
  commercial?: { id: string; nom: string } | null;
  _count?: { activites: number; devis: number };
}

export interface OpportuniteDetail extends Opportunite {
  activites: Activite[];
  devis: { id: string; numero: string; statut: StatutPiece; date: string; totalHT: number }[];
}

/** Corps accepté par POST /api/opportunites (et partiellement par PUT). */
export interface OpportuniteSaisie {
  tiersId: string;
  titre: string;
  etape: EtapeOpportunite;
  montantEstimeHT: number | null;
  dateCloturePrevue: string | null;
  commercialId: string | null;
  motifPerte: string | null;
  notes: string | null;
}

export interface Activite {
  id: string;
  type: TypeActivite;
  tiersId: string;
  opportuniteId: string | null;
  contactId: string | null;
  responsableId: string | null;
  objet: string;
  date: string;
  dureeMinutes: number | null;
  lieu: string | null;
  compteRendu: string | null;
  faite: boolean;
  createdAt: string;
  updatedAt: string;
  enRetard?: boolean;
  tiers?: TiersResume;
  opportunite?: { id: string; titre: string } | null;
  contact?: { id: string; nom: string } | null;
  responsable?: { id?: string; nom: string } | null;
  session?: { id: string; statut: StatutSessionRdv } | null;
  /** Événement de l'agenda Outlook du responsable (RDV placé ou importé). */
  outlookEventId?: string | null;
  /** Lien de la réunion Teams (sert à récupérer la transcription). */
  teamsJoinUrl?: string | null;
}

/** Corps accepté par POST /api/activites (et partiellement par PUT). */
export interface ActiviteSaisie {
  type: TypeActivite;
  tiersId: string;
  opportuniteId: string | null;
  contactId: string | null;
  responsableId: string | null;
  objet: string;
  date: string;
  dureeMinutes: number | null;
  lieu: string | null;
  compteRendu: string | null;
  faite: boolean;
  outlookEventId?: string | null;
  teamsJoinUrl?: string | null;
}

export interface EtapePipeline {
  etape: EtapeOpportunite;
  nombre: number;
  montantHT: number;
}

export interface IndicateursCrm {
  rdvAssistes: number;
  delaiMedianHeures: number | null;
  partLignesConservees: number | null;
  tauxTransformationDevis: number | null;
}

export interface Fiche360 {
  client: Tiers & { contacts: Contact[] };
  devisEnCours: PieceCrm[];
  pieces: PieceCrm[];
  opportunites: Opportunite[];
  activites: Activite[];
  parc: SerieInstallee[];
  garantiesAEcheance: SerieInstallee[];
}

export interface PieceCrm {
  id: string;
  type: TypePiece;
  numero: string;
  statut: StatutPiece;
  date: string;
  objet: string | null;
  totalHT: number;
  totalTTC: number;
}

export interface SerieInstallee {
  id: string;
  numero: string;
  dateSortie: string | null;
  finGarantie: string | null;
  pieceId: string | null;
  article: { code: string; designation: string };
}

export interface SyntheseRdv {
  contexte: string;
  besoins: string[];
  contraintes: { budget: string | null; delai: string | null; existant: string | null };
  decideurs: string[];
  objections: string[];
  prochainesEtapes: string[];
}

export interface Substitution {
  id: string;
  code: string;
  designation: string;
  disponible: number;
}

export interface PropositionRdv {
  id: string;
  sessionId: string;
  ordre: number;
  besoin: string;
  extrait: string;
  extraitTrouve: boolean;
  articleId: string | null;
  article: { id: string; code: string; designation: string; prixVenteHT: number | null; type: TypeArticle; unite: string } | null;
  quantite: number;
  disponible: number | null;
  substitutions: Substitution[] | null;
  remarque: string | null;
  statut: StatutProposition;
}

export interface SessionRdv {
  id: string;
  activiteId: string;
  consentement: ConsentementRdv;
  consentementPersonne: string;
  consentementLe: string;
  consentementSaisiPar: string;
  source: SourceRdv | null;
  transcription: string | null;
  transcriptionPurgeeLe: string | null;
  synthese: unknown;
  modeleIA: string | null;
  statut: StatutSessionRdv;
  devisId: string | null;
  devis: { id: string; numero: string; statut: StatutPiece } | null;
  activite: Activite;
  propositions: PropositionRdv[];
  mentionIA: string;
  /** Enregistrement audio déposé, en attente de transcription (supprimé à l'analyse, ou au bout de 72 h). */
  audioFichier?: string | null;
  audioDeposeLe?: string | null;
  audioPurgeLe?: string | null;
}

/** Liaison Microsoft 365 de l'utilisateur connecté. */
export interface EtatMicrosoft {
  configure: boolean;
  compte: { email: string; relieLe: string } | null;
}

/** Événement de l'agenda Outlook (GET /api/microsoft/agenda). */
export interface EvenementOutlook {
  id: string;
  objet: string | null;
  debut: string;
  fin: string;
  lieu: string | null;
  teamsJoinUrl: string | null;
  participants: { nom: string; email: string }[];
  lienOutlook: string | null;
  /** Activité déjà créée depuis cet événement. */
  activiteId: string | null;
}

// ---------- Réception assistée : lecture d'un bon de livraison par l'IA ----------

export type ConfianceLecture = "haute" | "moyenne" | "faible";
export type MotifRapprochement = "codeBarres" | "referenceFabricant" | "referenceFournisseur" | "code" | "designation";

export interface FournisseurRapproche {
  id: string;
  code: string;
  raisonSociale: string;
  motif: "siren" | "tva" | "nom";
  confiance: ConfianceLecture;
}

export interface CandidatArticleBL {
  id: string;
  code: string;
  designation: string;
  suiviSerie: boolean;
  type: string;
  motif: MotifRapprochement;
  confiance: ConfianceLecture;
}

export interface LigneLueBL {
  referenceFabricant: string | null;
  referenceFournisseur: string | null;
  designation: string | null;
  quantite: number | null;
  numerosSerie: string[];
  ean: string | null;
}

export interface LigneAnalyseBL {
  extrait: LigneLueBL;
  articleId: string | null;
  confiance: ConfianceLecture | null;
  motif: MotifRapprochement | null;
  candidats: CandidatArticleBL[];
  quantite: number | null;
  series: string[];
  alertes: string[];
  texteAssistant: string;
}

/** Réponse de POST /api/stock/reception/analyse-bl : rien n'est enregistré, l'écran est pré-rempli. */
export interface AnalyseBL {
  fournisseur: { lu: { nom: string | null; siren: string | null; tva: string | null }; propose: FournisseurRapproche | null; candidats: FournisseurRapproche[] };
  numeroBL: string | null;
  date: string | null;
  numeroCommandeClient: string | null;
  commentaire: string | null;
  lignes: LigneAnalyseBL[];
  alertes: string[];
}
