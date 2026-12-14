import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Link, Navigate, useLocation, useNavigate, useParams } from "react-router";
import { api, ErreurApi, messageErreur } from "../api";
import type { Article, Piece, PieceSaisie, TypePiece } from "../types";
import { Champ } from "../composants/Champ";
import { ChoixClient, type ClientChoisi } from "../composants/ChoixClient";
import { RechercheCatalogue } from "../composants/RechercheCatalogue";
import { BadgeStatut } from "../composants/BadgeStatut";
import { PreparationsCommande } from "../composants/PreparationsCommande";
import { BadgeFacturation } from "../composants/BadgeFacturation";
import { PaiementsPiece } from "../composants/PaiementsPiece";
import { TAUX_TVA } from "../utils/articles";
import { euros, pourcentage } from "../utils/prix";
import {
  actionsDisponibles,
  champsInvalides,
  commandeFacturable,
  dateLocale,
  erreursLignes,
  ligneDepuisApi,
  ligneDepuisArticle,
  ligneVersApi,
  ligneVide,
  LIBELLES_STATUT,
  pieceModifiable,
  saisieQuantite,
  totauxSaisie,
  type ActionPiece,
  type LigneEdition,
} from "../utils/pieces";
import { calculerEcheance, LIBELLES_CATEGORIE, libelleOrigine, libelleSuite } from "../utils/facturation";
import { CHEMIN_PIECE, dateCourte } from "./ListePieces";
import { usePeut } from "../composants/Session";

interface Entete {
  objet: string;
  referenceClient: string;
  dateValidite: string;
  conditionsPaiement: string;
  notes: string;
  adresseLivraison: string;
}

const ENTETE_VIDE: Entete = { objet: "", referenceClient: "", dateValidite: "", conditionsPaiement: "", notes: "", adresseLivraison: "" };
const NOM_PIECE: Record<TypePiece, string> = { DEVIS: "Devis", COMMANDE: "Commande", FACTURE: "Facture", AVOIR: "Avoir" };
const NOM_LISTE: Record<TypePiece, string> = { DEVIS: "Devis", COMMANDE: "Commandes", FACTURE: "Factures", AVOIR: "Avoirs" };
const ouNull = (s: string) => (s.trim() === "" ? null : s.trim());
const dansTrenteJours = () => dateLocale(new Date(Date.now() + 30 * 86400_000));
const fmtTaux = (t: number) => `${String(t).replace(".", ",")} %`;

type Erreur = { message: string; details: string[] };
const versErreur = (e: unknown): Erreur => ({ message: messageErreur(e), details: e instanceof ErreurApi ? e.details : [] });

/**
 * Devis, commande, facture ou avoir : création, modification, ou lecture seule quand la pièce n'est plus modifiable.
 * Une facture ou un avoir se modifie tant qu'il est en brouillon ; une fois validé, il est en lecture seule
 * et affiche ses paiements.
 */
export function PagePiece({ type }: { type: TypePiece }) {
  const { id } = useParams();
  return <EditeurPiece key={id ?? "nouveau"} id={id} type={type} />;
}

function EditeurPiece({ id, type }: { id?: string; type: TypePiece }) {
  const navigate = useNavigate();
  const location = useLocation();
  const creation = !id;
  const [piece, setPiece] = useState<Piece | null>(null);
  const [client, setClient] = useState<ClientChoisi | null>(null);
  const [entete, setEntete] = useState<Entete>(creation ? { ...ENTETE_VIDE, dateValidite: dansTrenteJours() } : ENTETE_VIDE);
  const [lignes, setLignes] = useState<LigneEdition[]>([]);
  const [modifie, setModifie] = useState(false);
  const [chargement, setChargement] = useState(!creation);
  const [erreurChargement, setErreurChargement] = useState<string | null>(null);
  const [erreur, setErreur] = useState<Erreur | null>(null);
  const [succes, setSucces] = useState<string | null>((location.state as { succes?: string } | null)?.succes ?? null);
  const [envoi, setEnvoi] = useState(false);
  const [transformation, setTransformation] = useState<string | null>(null); // référence client saisie, null = fermé
  const [confirmationValidation, setConfirmationValidation] = useState(false);
  const [focusApres, setFocusApres] = useState<{ cle: string; champ: "prix" | "designation" } | null>(null);
  const rechercheRef = useRef<HTMLInputElement>(null);
  const champsLignes = useRef(new Map<string, HTMLElement>());

  const charger = (p: Piece) => {
    setPiece(p);
    setClient({ id: p.client.id, code: p.client.code, raisonSociale: p.clientNom, ville: p.clientVille });
    setEntete({
      objet: p.objet ?? "",
      referenceClient: p.referenceClient ?? "",
      dateValidite: p.dateValidite ? dateLocale(p.dateValidite) : "",
      conditionsPaiement: p.conditionsPaiement ?? "",
      notes: p.notes ?? "",
      adresseLivraison: p.adresseLivraison ?? "",
    });
    setLignes(p.lignes.map(ligneDepuisApi));
    setModifie(false);
  };

  useEffect(() => {
    if (!id) return;
    const ctrl = new AbortController();
    api
      .lirePiece(id, ctrl.signal)
      .then(charger)
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) setErreurChargement(e instanceof ErreurApi && (e.statut === 404 || e.statut === 400) ? "Pièce introuvable." : messageErreur(e));
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setChargement(false);
      });
    return () => ctrl.abort();
  }, [id]);

  // Prévient avant de quitter la page avec des modifications non enregistrées.
  useEffect(() => {
    if (!modifie) return;
    const avertir = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", avertir);
    return () => window.removeEventListener("beforeunload", avertir);
  }, [modifie]);

  // Place le curseur dans la ligne qui vient d'être ajoutée (prix d'une ligne libre, texte d'une ligne de commentaire).
  useEffect(() => {
    if (!focusApres) return;
    const el = champsLignes.current.get(`${focusApres.cle}:${focusApres.champ}`);
    el?.focus();
    if (el instanceof HTMLInputElement) el.select();
    setFocusApres(null);
  }, [focusApres, lignes]);

  const totaux = useMemo(() => totauxSaisie(lignes), [lignes]);
  const peutVendre = usePeut("ventes");
  const peutFacturer = usePeut("facturation");
  const modifiableStatut = creation || (piece ? pieceModifiable(piece.statut) : false);
  // Sans le droit « ventes », la pièce s'affiche en consultation seule.
  const modifiable = modifiableStatut && peutVendre;
  const devis = type === "DEVIS";
  const facturation = type === "FACTURE" || type === "AVOIR";
  const feminin = type === "COMMANDE" || type === "FACTURE";

  const toucher = () => {
    setModifie(true);
    setSucces(null);
  };
  const majEntete = <K extends keyof Entete>(champ: K, valeur: Entete[K]) => {
    setEntete((f) => ({ ...f, [champ]: valeur }));
    toucher();
  };
  const majLignes = (f: (l: LigneEdition[]) => LigneEdition[]) => {
    setLignes(f);
    toucher();
  };

  const ajouterArticle = (a: Article, options: { quantite: number; avecDescription: boolean }) => {
    const l = ligneDepuisArticle(a, options);
    majLignes((ls) => [...ls, l]);
    if (a.prixVenteHT == null) setFocusApres({ cle: l.cle, champ: "prix" }); // prix à fixer : on le saisit tout de suite
  };
  const ajouterLibre = (designation: string, quantite: number) => {
    const l = { ...ligneVide("ARTICLE", designation), quantite: saisieQuantite(quantite) };
    majLignes((ls) => [...ls, l]);
    setFocusApres({ cle: l.cle, champ: designation ? "prix" : "designation" });
  };
  const ajouterTexte = () => {
    const l = ligneVide("TEXTE");
    majLignes((ls) => [...ls, l]);
    setFocusApres({ cle: l.cle, champ: "designation" });
  };

  /** Enregistre (création ou modification). Renvoie la pièce enregistrée, ou null en cas d'erreur. */
  async function enregistrer(): Promise<Piece | null> {
    setErreur(null);
    setSucces(null);
    const erreurs = [...(client ? [] : ["Client : obligatoire."]), ...erreursLignes(lignes)];
    if (erreurs.length) {
      setErreur({ message: "La pièce ne peut pas être enregistrée :", details: erreurs });
      return null;
    }
    const corps: PieceSaisie = {
      clientId: client!.id,
      objet: ouNull(entete.objet),
      referenceClient: ouNull(entete.referenceClient),
      conditionsPaiement: ouNull(entete.conditionsPaiement),
      notes: ouNull(entete.notes),
      lignes: lignes.map(ligneVersApi),
      ...(devis ? { dateValidite: entete.dateValidite || null } : {}),
      // Laissée vide à la création, l'API reprend l'adresse du client.
      ...(facturation ? { adresseLivraison: ouNull(entete.adresseLivraison) } : {}),
    };
    setEnvoi(true);
    try {
      if (creation) {
        const p = await api.creerPiece({ ...corps, type });
        setModifie(false);
        const message = facturation ? `Brouillon de ${type === "FACTURE" ? "facture" : "avoir"} créé (numéro provisoire ${p.numero}).` : `${NOM_PIECE[type]} ${p.numero} créé${feminin ? "e" : ""}.`;
        navigate(`${CHEMIN_PIECE[type]}/${p.id}`, { replace: true, state: { succes: message } });
        return p;
      }
      const p = await api.modifierPiece(id, corps);
      charger(p);
      setSucces("Modifications enregistrées.");
      return p;
    } catch (e) {
      setErreur(versErreur(e));
      return null;
    } finally {
      setEnvoi(false);
    }
  }

  async function soumettre(e: FormEvent) {
    e.preventDefault();
    await enregistrer();
  }

  /** Les actions enregistrent d'abord les modifications en cours, pour ne rien perdre. */
  async function avantAction(): Promise<boolean> {
    if (!modifie || !modifiable) return true;
    return (await enregistrer()) !== null;
  }

  async function executer(action: ActionPiece) {
    if (!piece) return;
    if (action.code === "transformer") {
      setTransformation(piece.referenceClient ?? entete.referenceClient ?? "");
      return;
    }
    if (action.code === "valider") {
      setErreur(null);
      setConfirmationValidation(true);
      return;
    }
    if (action.confirmation && !window.confirm(action.confirmation)) return;
    if (!(await avantAction())) return;
    setEnvoi(true);
    setErreur(null);
    try {
      const p = await api.changerStatutPiece(piece.id, action.statut);
      charger(p);
      setSucces(`Statut : ${LIBELLES_STATUT[p.statut].toLowerCase()}.`);
    } catch (e) {
      setErreur(versErreur(e));
    } finally {
      setEnvoi(false);
    }
  }

  async function transformer() {
    if (!piece || transformation === null) return;
    if (!(await avantAction())) return;
    setEnvoi(true);
    setErreur(null);
    try {
      const cmd = await api.transformerDevis(piece.id, ouNull(transformation));
      navigate(`/commandes/${cmd.id}`, { state: { succes: `Commande ${cmd.numero} créée à partir du devis ${piece.numero}.` } });
    } catch (e) {
      setErreur(versErreur(e));
      setEnvoi(false);
    }
  }

  /** Valide la facture ou l'avoir : numéro définitif, puis plus aucune modification possible. */
  async function valider() {
    if (!piece) return;
    if (!(await avantAction())) return;
    setEnvoi(true);
    setErreur(null);
    try {
      const p = await api.validerPiece(piece.id);
      charger(p);
      setConfirmationValidation(false);
      setSucces(
        p.type === "FACTURE"
          ? `Facture ${p.numero} validée${p.dateEcheance ? `, échéance le ${dateCourte(p.dateEcheance)}` : ""}. Elle ne peut plus être modifiée.`
          : `Avoir ${p.numero} validé. Il ne peut plus être modifié.`,
      );
    } catch (e) {
      setErreur(versErreur(e));
    } finally {
      setEnvoi(false);
    }
  }

  /** Commande → brouillon de facture reprenant toutes ses lignes. */
  async function facturer() {
    if (!piece) return;
    if (!(await avantAction())) return;
    setEnvoi(true);
    setErreur(null);
    try {
      const f = await api.facturerCommande(piece.id);
      navigate(`/factures/${f.id}`, { state: { succes: `Brouillon de facture créé à partir de la commande ${piece.numero}. Vérifiez-le, puis cliquez sur « Valider la facture ».` } });
    } catch (e) {
      setErreur(versErreur(e));
      setEnvoi(false);
    }
  }

  async function imprimer() {
    if (!piece || !(await avantAction())) return;
    navigate(`/pieces/${piece.id}/impression`);
  }

  // Ctrl+S (ou Cmd+S) enregistre, comme dans les logiciels de bureau.
  const raccourcis = (e: KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      if (modifiable && !envoi) void enregistrer();
    }
  };

  if (chargement) return <p className="discret">Chargement…</p>;
  if (erreurChargement)
    return (
      <section>
        <p className="alerte erreur" role="alert">{erreurChargement}</p>
        <Link to={CHEMIN_PIECE[type]}>Retour à la liste</Link>
      </section>
    );
  if (piece && piece.type !== type) return <Navigate to={`${CHEMIN_PIECE[piece.type]}/${piece.id}`} replace />;

  const actions = (piece ? actionsDisponibles(piece.type, piece.statut) : []).filter((a) => (a.code === "valider" ? peutFacturer : peutVendre));
  const titre = creation ? (type === "FACTURE" ? "Nouvelle facture" : "Nouveau devis") : `${NOM_PIECE[type]} ${piece!.numero}`;
  const facturable = peutVendre && piece?.type === "COMMANDE" && commandeFacturable(piece.statut, piece.suites);
  const echeancePrevue = facturation && type === "FACTURE" && (creation || piece?.statut === "BROUILLON") ? calculerEcheance(new Date(), entete.conditionsPaiement) : null;

  return (
    <section className="editeur-piece" onKeyDown={raccourcis}>
      <p className="fil">
        <Link to={CHEMIN_PIECE[type]}>← {NOM_LISTE[type]}</Link>
      </p>
      <div className="titre-page">
        <h1>
          {titre}
          {piece && (facturation ? <BadgeFacturation piece={piece} /> : <BadgeStatut piece={piece} />)}
          {modifie && <span className="badge neutre">Non enregistré</span>}
        </h1>
        {(piece || modifiable) && (
          <div className="actions">
            {modifiable && (
              <button type="button" className="bouton principal" disabled={envoi} onClick={() => void enregistrer()}>
                Enregistrer
              </button>
            )}
            {actions.map((a) => (
              <button key={a.libelle} type="button" className={`bouton${(a.code === "transformer" || a.code === "valider") && !modifie ? " principal" : ""}${a.code === "statut" && a.statut === "ANNULEE" ? " danger" : ""}`} disabled={envoi} onClick={() => void executer(a)}>
                {a.libelle}
              </button>
            ))}
            {facturable && (
              <button type="button" className="bouton" disabled={envoi} onClick={() => void facturer()}>
                Facturer
              </button>
            )}
            {piece && (
              <button type="button" className="bouton" disabled={envoi} onClick={() => void imprimer()}>
                {devis || facturation ? "Imprimer / PDF" : "Imprimer"}
              </button>
            )}
          </div>
        )}
      </div>

      {piece && (piece.origine || piece.suites.length > 0) && (
        <p className="liens-pieces">
          {piece.origine && (
            <>
              {libelleOrigine(piece.type, piece.origine.type)} <Link to={`${CHEMIN_PIECE[piece.origine.type]}/${piece.origine.id}`}>{piece.origine.numero}</Link>.{" "}
            </>
          )}
          {piece.suites.map((s) => (
            <span key={s.id}>
              {libelleSuite(piece.type, s.type)} <Link to={`${CHEMIN_PIECE[s.type]}/${s.id}`}>{s.numero}</Link> ({LIBELLES_STATUT[s.statut].toLowerCase()}).{" "}
            </span>
          ))}
        </p>
      )}

      {piece && piece.type === "COMMANDE" && <PreparationsCommande piece={piece} avantAction={avantAction} />}

      {confirmationValidation && piece && (
        <form
          className="bloc confirmation-validation"
          onSubmit={(e) => {
            e.preventDefault();
            void valider();
          }}
        >
          <h2>{type === "FACTURE" ? "Valider la facture" : "Valider l'avoir"}</h2>
          <p className="alerte avertissement">
            <strong>
              {type === "FACTURE"
                ? "Une fois validée, la facture ne pourra plus être modifiée ni supprimée. Numéro définitif attribué."
                : "Une fois validé, l'avoir ne pourra plus être modifié ni supprimé. Numéro définitif attribué."}
            </strong>{" "}
            {type === "FACTURE" ? "Une erreur se corrigera ensuite par un avoir." : ""}
          </p>
          <dl className="lecture">
            <div>
              <dt>Client</dt>
              <dd>{client?.raisonSociale ?? piece.clientNom}</dd>
            </div>
            <div>
              <dt>Total TTC</dt>
              <dd>
                <strong>{euros(totaux.totalTTC)}</strong>
              </dd>
            </div>
            {echeancePrevue && (
              <div>
                <dt>Échéance</dt>
                <dd>
                  {dateCourte(echeancePrevue.toISOString())} <span className="discret">({entete.conditionsPaiement || "30 jours par défaut"})</span>
                </dd>
              </div>
            )}
          </dl>
          {modifie && <p className="discret">Vos modifications en cours seront enregistrées avant la validation.</p>}
          <div className="actions pied">
            <button type="submit" className="bouton principal" disabled={envoi} autoFocus>
              {envoi ? "Validation…" : "Valider définitivement"}
            </button>
            <button type="button" className="bouton" onClick={() => setConfirmationValidation(false)}>
              Annuler
            </button>
          </div>
        </form>
      )}

      {transformation !== null && (
        <form
          className="bloc transformation"
          onSubmit={(e) => {
            e.preventDefault();
            void transformer();
          }}
        >
          <h2>Transformer en commande</h2>
          <p>Le devis passera en « accepté » et ne pourra plus être modifié. La commande reprend toutes les lignes.</p>
          <Champ libelle="Référence de commande du client (facultatif)" aide="N° de bon de commande ou référence donnée par le client.">
            {(idc, idAide) => <input id={idc} autoFocus value={transformation} maxLength={80} aria-describedby={idAide} onChange={(e) => setTransformation(e.target.value)} />}
          </Champ>
          <div className="actions pied">
            <button type="submit" className="bouton principal" disabled={envoi}>
              {envoi ? "Création…" : "Créer la commande"}
            </button>
            <button type="button" className="bouton" onClick={() => setTransformation(null)}>
              Annuler
            </button>
          </div>
        </form>
      )}

      {succes && <p className="alerte succes" role="status">{succes}</p>}
      {erreur && (
        <div className="alerte erreur" role="alert">
          <p>{erreur.message}</p>
          {erreur.details.length > 0 && (
            <ul>
              {erreur.details.map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      {piece && modifiableStatut && !peutVendre && <p className="alerte avertissement">Consultation seule : vous n'avez pas le droit de modifier les devis, commandes et factures.</p>}
      {piece && !modifiableStatut && (
        <p className="alerte avertissement">
          {piece.statut === "ACCEPTE"
            ? "Ce devis a été accepté et transformé en commande : il ne se modifie plus."
            : piece.statut === "VALIDEE"
              ? piece.type === "FACTURE"
                ? "Facture validée : elle ne se modifie plus et ne se supprime pas. Pour la corriger, faites un avoir."
                : "Avoir validé : il ne se modifie plus et ne se supprime pas."
              : facturation && piece.statut === "ANNULEE"
                ? "Ce brouillon a été abandonné : il ne sera jamais validé."
                : `Cette pièce est ${LIBELLES_STATUT[piece.statut].toLowerCase()} : elle ne se modifie plus.`}
        </p>
      )}

      {piece && facturation && piece.statut === "VALIDEE" && <PaiementsPiece piece={piece} onMaj={charger} />}

      <form onSubmit={soumettre} className="formulaire">
        <fieldset disabled={!modifiable}>
          <legend>En-tête</legend>
          {modifiable ? (
            <div className="grille">
              <div className="champ large">
                <span className="libelle-champ">
                  Client<span className="requis"> *</span>
                </span>
                <ChoixClient
                  valeur={client}
                  autoFocus={creation}
                  invalide={!!erreur && !client}
                  onChange={(t) => {
                    setClient({ id: t.id, code: t.code, raisonSociale: t.raisonSociale, ville: t.ville });
                    if (!entete.conditionsPaiement && t.conditionsPaiement) setEntete((f) => ({ ...f, conditionsPaiement: t.conditionsPaiement ?? "" }));
                    toucher();
                    setTimeout(() => rechercheRef.current?.focus(), 0);
                  }}
                />
              </div>
              <Champ libelle="Objet" large>
                {(idc) => <input id={idc} value={entete.objet} maxLength={200} placeholder="Ex. Renouvellement du parc d'écrans" onChange={(e) => majEntete("objet", e.target.value)} />}
              </Champ>
              <Champ libelle="Référence client">
                {(idc) => <input id={idc} value={entete.referenceClient} maxLength={80} placeholder="N° de commande, affaire…" onChange={(e) => majEntete("referenceClient", e.target.value)} />}
              </Champ>
              {devis && (
                <Champ libelle="Date de validité">
                  {(idc) => <input id={idc} type="date" value={entete.dateValidite} onChange={(e) => majEntete("dateValidite", e.target.value)} />}
                </Champ>
              )}
              <Champ
                libelle="Conditions de paiement"
                large={!devis}
                aide={echeancePrevue ? `Échéance si la facture est validée aujourd'hui : ${dateCourte(echeancePrevue.toISOString())}${entete.conditionsPaiement.trim() ? "" : " (30 jours par défaut)"}.` : null}
              >
                {(idc, idAide) => <input id={idc} value={entete.conditionsPaiement} maxLength={200} placeholder="Ex. 30 jours fin de mois" aria-describedby={idAide} onChange={(e) => majEntete("conditionsPaiement", e.target.value)} />}
              </Champ>
              {facturation && (
                <Champ libelle="Adresse de livraison" large aide={creation ? "Laissée vide : l'adresse du client sera reprise." : "Imprimée sur la facture (laisser vide si aucune livraison)."}>
                  {(idc, idAide) => <textarea id={idc} rows={2} value={entete.adresseLivraison} maxLength={400} aria-describedby={idAide} onChange={(e) => majEntete("adresseLivraison", e.target.value)} />}
                </Champ>
              )}
            </div>
          ) : (
            <dl className="lecture">
              <div>
                <dt>Client</dt>
                <dd>
                  <Link to={`/clients/${piece!.clientId}`}>{piece!.clientNom}</Link>
                </dd>
              </div>
              <div>
                <dt>Date</dt>
                <dd>{dateCourte(piece!.date)}</dd>
              </div>
              {facturation && piece!.statut === "VALIDEE" && type === "FACTURE" && (
                <div>
                  <dt>Échéance</dt>
                  <dd>{dateCourte(piece!.dateEcheance)}</dd>
                </div>
              )}
              {facturation && piece!.categorieOperation && (
                <div>
                  <dt>Catégorie d'opération</dt>
                  <dd>{LIBELLES_CATEGORIE[piece!.categorieOperation]}</dd>
                </div>
              )}
              {devis && (
                <div>
                  <dt>Validité</dt>
                  <dd>{dateCourte(piece!.dateValidite)}</dd>
                </div>
              )}
              <div>
                <dt>Objet</dt>
                <dd>{piece!.objet ?? "—"}</dd>
              </div>
              <div>
                <dt>Référence client</dt>
                <dd>{piece!.referenceClient ?? "—"}</dd>
              </div>
              <div>
                <dt>Conditions de paiement</dt>
                <dd>{piece!.conditionsPaiement ?? "—"}</dd>
              </div>
              {facturation && (
                <div>
                  <dt>Adresse de livraison</dt>
                  <dd className="texte-multiligne">{piece!.adresseLivraison ?? "—"}</dd>
                </div>
              )}
            </dl>
          )}
        </fieldset>

        <fieldset className="lignes-piece" disabled={!modifiable}>
          <legend>Lignes</legend>
          {modifiable && <RechercheCatalogue champ={rechercheRef} onArticle={ajouterArticle} onLigneLibre={ajouterLibre} />}
          <TableLignes
            lignes={lignes}
            montants={totaux.lignes}
            modifiable={modifiable}
            enregistrerChamp={(cle, el) => {
              if (el) champsLignes.current.set(cle, el);
              else champsLignes.current.delete(cle);
            }}
            onChange={majLignes}
            retourRecherche={() => rechercheRef.current?.focus()}
          />
          {modifiable && (
            <div className="actions">
              <button type="button" className="bouton petit" onClick={ajouterTexte}>
                Ajouter une ligne de texte
              </button>
              <button type="button" className="bouton petit" onClick={() => ajouterLibre("", 1)}>
                Ajouter une ligne libre
              </button>
            </div>
          )}

          <div className="bas-piece">
            <div className="bas-gauche">
              {modifiable ? (
                <Champ libelle="Notes (imprimées en bas de la pièce)" large>
                  {(idc) => <textarea id={idc} rows={3} value={entete.notes} maxLength={4000} onChange={(e) => majEntete("notes", e.target.value)} />}
                </Champ>
              ) : (
                piece?.notes && (
                  <div>
                    <span className="libelle-champ">Notes</span>
                    <p className="texte-multiligne">{piece.notes}</p>
                  </div>
                )
              )}
              <div className="marge-interne" aria-label="Marge, information interne">
                <span className="badge neutre">Interne — non imprimé</span>
                <span>
                  Marge : <strong className={totaux.marge.montant < 0 ? "negatif" : undefined}>{euros(totaux.marge.montant)}</strong>
                  {" · "}
                  <abbr title="Taux de marque : marge HT / prix de vente HT (hors éco-participation)">taux de marque</abbr> {pourcentage(totaux.marge.tauxMarque)}
                </span>
                {totaux.marge.lignesSansPrixAchat > 0 && (
                  <small className="aide">
                    {totaux.marge.lignesSansPrixAchat} ligne{totaux.marge.lignesSansPrixAchat > 1 ? "s" : ""} sans prix d'achat, non comptée{totaux.marge.lignesSansPrixAchat > 1 ? "s" : ""} dans la marge.
                  </small>
                )}
              </div>
            </div>
            <BlocTotaux totaux={totaux} />
          </div>
        </fieldset>

        {modifiable && (
          <div className="actions pied barre-enregistrer">
            <button type="submit" className="bouton principal" disabled={envoi}>
              {envoi ? "Enregistrement…" : creation ? (facturation ? "Enregistrer le brouillon" : "Enregistrer le devis") : "Enregistrer"}
            </button>
            <span className="discret">Ctrl+S pour enregistrer</span>
          </div>
        )}
      </form>
    </section>
  );
}

export function BlocTotaux({ totaux }: { totaux: { totalHT: number; totalEco: number; ventilationTva: { taux: number; baseHT: number; montantTva: number }[]; totalTTC: number } }) {
  return (
    <table className="totaux" aria-label="Totaux">
      <tbody>
        <tr>
          <th scope="row">Total HT</th>
          <td>{euros(totaux.totalHT)}</td>
        </tr>
        {totaux.totalEco > 0 && (
          <tr className="detail">
            <th scope="row">dont éco-participation</th>
            <td>{euros(totaux.totalEco)}</td>
          </tr>
        )}
        {totaux.ventilationTva.map((v) => (
          <tr key={v.taux}>
            <th scope="row">
              TVA {fmtTaux(v.taux)} <span className="discret">sur {euros(v.baseHT)}</span>
            </th>
            <td>{euros(v.montantTva)}</td>
          </tr>
        ))}
        <tr className="total">
          <th scope="row">Total TTC</th>
          <td>{euros(totaux.totalTTC)}</td>
        </tr>
      </tbody>
    </table>
  );
}

function TableLignes(props: {
  lignes: LigneEdition[];
  montants: number[];
  modifiable: boolean;
  enregistrerChamp: (cle: string, el: HTMLElement | null) => void;
  onChange: (f: (l: LigneEdition[]) => LigneEdition[]) => void;
  retourRecherche: () => void;
}) {
  const { lignes, montants, modifiable } = props;
  if (lignes.length === 0)
    return <p className="vide lignes-vides">{modifiable ? "Aucune ligne. Tapez une référence ou un mot dans « Ajouter un article » ci-dessus." : "Aucune ligne."}</p>;

  const maj = (cle: string, modifs: Partial<LigneEdition>) => props.onChange((ls) => ls.map((l) => (l.cle === cle ? { ...l, ...modifs } : l)));
  const deplacer = (i: number, sens: -1 | 1) =>
    props.onChange((ls) => {
      const j = i + sens;
      if (j < 0 || j >= ls.length) return ls;
      const copie = [...ls];
      [copie[i], copie[j]] = [copie[j]!, copie[i]!];
      return copie;
    });
  const supprimer = (cle: string) => props.onChange((ls) => ls.filter((l) => l.cle !== cle));
  // Entrée dans un champ de ligne : retour à la recherche d'article pour la ligne suivante.
  const entree = (e: KeyboardEvent<HTMLInputElement | HTMLSelectElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      props.retourRecherche();
    }
  };

  return (
    <div className="table-defilante">
      <table className="table lignes">
        <thead>
          <tr>
            <th className="col-code">Code</th>
            <th>Désignation</th>
            <th className="nombre col-qte">Qté</th>
            <th className="col-unite">Unité</th>
            <th className="nombre col-prix">PU HT</th>
            <th className="nombre col-remise">Remise %</th>
            <th className="col-tva">TVA</th>
            <th className="nombre col-eco">
              <abbr title="Éco-participation HT par unité">Éco-part.</abbr>
            </th>
            <th className="nombre col-montant">Montant HT</th>
            {modifiable && <th className="col-outils"><span className="visuellement-cache">Actions</span></th>}
          </tr>
        </thead>
        <tbody>
          {lignes.map((l, i) => {
            const invalides = new Set(champsInvalides(l));
            const n = i + 1;
            const outils = modifiable && (
              <td className="col-outils">
                <div className="outils-ligne">
                  <button type="button" className="bouton icone" title="Monter" aria-label={`Monter la ligne ${n}`} disabled={i === 0} onClick={() => deplacer(i, -1)}>
                    ↑
                  </button>
                  <button type="button" className="bouton icone" title="Descendre" aria-label={`Descendre la ligne ${n}`} disabled={i === lignes.length - 1} onClick={() => deplacer(i, 1)}>
                    ↓
                  </button>
                  <button type="button" className="bouton icone danger" title="Supprimer" aria-label={`Supprimer la ligne ${n}`} onClick={() => supprimer(l.cle)}>
                    ✕
                  </button>
                </div>
              </td>
            );
            const designation = modifiable ? (
              <textarea
                ref={(el) => props.enregistrerChamp(`${l.cle}:designation`, el)}
                aria-label={`Désignation de la ligne ${n}`}
                aria-invalid={!l.designation.trim() || undefined}
                rows={Math.min(Math.max(l.designation.split("\n").length, 1), 8)}
                maxLength={2000}
                value={l.designation}
                placeholder={l.type === "TEXTE" ? "Texte libre (commentaire, titre de section…)" : "Désignation"}
                onChange={(e) => maj(l.cle, { designation: e.target.value })}
              />
            ) : (
              <span className="texte-multiligne">{l.designation}</span>
            );

            if (l.type === "TEXTE")
              return (
                <tr key={l.cle} className="ligne-texte">
                  <td className="col-code discret">Texte</td>
                  <td colSpan={8}>{designation}</td>
                  {outils}
                </tr>
              );

            const nombre = (champ: "quantite" | "prixUnitaireHT" | "remisePct" | "ecoParticipationHT", libelle: string, placeholder?: string) =>
              modifiable ? (
                <input
                  ref={champ === "prixUnitaireHT" ? (el) => props.enregistrerChamp(`${l.cle}:prix`, el) : undefined}
                  inputMode="decimal"
                  aria-label={`${libelle} de la ligne ${n}`}
                  aria-invalid={invalides.has(champ) || undefined}
                  value={l[champ]}
                  placeholder={placeholder}
                  onChange={(e) => maj(l.cle, { [champ]: e.target.value })}
                  onKeyDown={entree}
                />
              ) : (
                l[champ] || "—"
              );

            return (
              <tr key={l.cle}>
                <td className="col-code">
                  {modifiable ? (
                    <input aria-label={`Code de la ligne ${n}`} className="mono" value={l.code} maxLength={30} onChange={(e) => maj(l.cle, { code: e.target.value })} onKeyDown={entree} />
                  ) : (
                    <span className="mono">{l.code || "—"}</span>
                  )}
                </td>
                <td>{designation}</td>
                <td className="nombre col-qte">{nombre("quantite", "Quantité")}</td>
                <td className="col-unite">
                  {modifiable ? <input aria-label={`Unité de la ligne ${n}`} value={l.unite} maxLength={10} onChange={(e) => maj(l.cle, { unite: e.target.value })} onKeyDown={entree} /> : l.unite || "—"}
                </td>
                <td className="nombre col-prix">{nombre("prixUnitaireHT", "Prix unitaire HT", "0,00")}</td>
                <td className="nombre col-remise">{nombre("remisePct", "Remise", "0")}</td>
                <td className="col-tva">
                  {modifiable ? (
                    <select aria-label={`TVA de la ligne ${n}`} value={l.tauxTva} onChange={(e) => maj(l.cle, { tauxTva: Number(e.target.value) })} onKeyDown={entree}>
                      {TAUX_TVA.map((t) => (
                        <option key={t} value={t}>
                          {fmtTaux(t)}
                        </option>
                      ))}
                    </select>
                  ) : (
                    fmtTaux(l.tauxTva)
                  )}
                </td>
                <td className="nombre col-eco">{nombre("ecoParticipationHT", "Éco-participation", "0,00")}</td>
                <td className="nombre col-montant">{invalides.size ? "—" : euros(montants[i])}</td>
                {outils}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
