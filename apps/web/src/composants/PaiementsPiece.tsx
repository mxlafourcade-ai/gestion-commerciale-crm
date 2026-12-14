import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { api } from "../api";
import type { Piece, PieceResume } from "../types";
import { AlerteErreur, versErreur, type ErreurAffichee } from "./AlerteErreur";
import { Champ } from "./Champ";
import { BadgeFacturation } from "./BadgeFacturation";
import { euros } from "../utils/prix";
import { dateLocale } from "../utils/pieces";
import { lireNombre } from "../utils/prix";
import {
  demandeAvoir,
  depuisCentimes,
  LIBELLES_MODE,
  LIBELLES_SENS,
  lignesCreditables,
  MODES_SAISIE,
  montantImputation,
  plusAnciennesDabord,
  saisieMontant,
  selectionInitiale,
  versCentimes,
  type SelectionLigneAvoir,
} from "../utils/facturation";
import { dateCourte } from "../pages/ListePieces";
import { usePeut } from "./Session";

type Formulaire = "reglement" | "avoir" | "imputer" | null;
const fmtQuantite = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 3 });

/**
 * Sur une facture ou un avoir validé : paiements reçus (ou remboursements), reste dû,
 * et actions « Enregistrer un règlement », « Faire un avoir », « Imputer sur une facture », « Rembourser ».
 */
export function PaiementsPiece({ piece, onMaj }: { piece: Piece; onMaj: (p: Piece) => void }) {
  const peutFacturer = usePeut("facturation");
  const [ouvert, setOuvert] = useState<Formulaire>(null);
  const [succes, setSucces] = useState<string | null>(null);
  const facture = piece.type === "FACTURE";
  const solde = piece.solde ?? piece.totalTTC;
  const regle = depuisCentimes(versCentimes(piece.totalTTC) - versCentimes(solde));
  const affectations = [...(piece.affectations ?? [])].sort((a, b) => a.reglement.date.localeCompare(b.reglement.date));
  const avoirsFaits = piece.suites.filter((s) => s.type === "AVOIR" && s.statut !== "ANNULEE");

  const apres = async (message: string) => {
    setOuvert(null);
    setSucces(message);
    onMaj(await api.lirePiece(piece.id));
  };

  return (
    <section className="bloc paiements" aria-label={facture ? "Paiements de la facture" : "Utilisation de l'avoir"}>
      <div className="titre-bloc">
        <h2>
          {facture ? "Paiements" : "Remboursement / imputation"} <BadgeFacturation piece={piece} />
        </h2>
        {peutFacturer && (
          <div className="actions">
            {solde > 0 && facture && (
              <button type="button" className="bouton principal" onClick={() => setOuvert(ouvert === "reglement" ? null : "reglement")}>
                Enregistrer un règlement
              </button>
            )}
            {facture && (
              <button type="button" className="bouton" onClick={() => setOuvert(ouvert === "avoir" ? null : "avoir")}>
                Faire un avoir
              </button>
            )}
            {!facture && solde > 0 && (
              <>
                <button type="button" className="bouton principal" onClick={() => setOuvert(ouvert === "imputer" ? null : "imputer")}>
                  Imputer sur une facture
                </button>
                <button type="button" className="bouton" onClick={() => setOuvert(ouvert === "reglement" ? null : "reglement")}>
                  Rembourser
                </button>
              </>
            )}
          </div>
        )}
      </div>

      <dl className="lecture resume-paiement">
        <div>
          <dt>Total TTC</dt>
          <dd>{euros(piece.totalTTC)}</dd>
        </div>
        <div>
          <dt>{facture ? "Déjà réglé" : "Déjà utilisé"}</dt>
          <dd>{euros(regle)}</dd>
        </div>
        <div>
          <dt>{facture ? "Reste dû" : "Reste à rembourser"}</dt>
          <dd>
            <strong className={solde > 0 ? "reste-du" : undefined}>{euros(solde)}</strong>
          </dd>
        </div>
        {facture && (
          <div>
            <dt>Échéance</dt>
            <dd>{dateCourte(piece.dateEcheance)}</dd>
          </div>
        )}
      </dl>

      {succes && <p className="alerte succes" role="status">{succes}</p>}

      {affectations.length > 0 ? (
        <div className="table-defilante">
          <table className="table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Opération</th>
                <th>Référence</th>
                <th className="nombre">Montant</th>
              </tr>
            </thead>
            <tbody>
              {affectations.map((a) => (
                <tr key={a.id}>
                  <td>{dateCourte(a.reglement.date)}</td>
                  <td>
                    {LIBELLES_SENS[a.reglement.sens]}
                    {a.reglement.mode !== "COMPENSATION" && <span className="discret"> — {LIBELLES_MODE[a.reglement.mode]}</span>}
                  </td>
                  <td>{a.reglement.reference ?? "—"}</td>
                  <td className="nombre">{euros(a.montant)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="discret">{facture ? "Aucun règlement enregistré pour cette facture." : "Cet avoir n'a encore été ni remboursé ni imputé sur une facture."}</p>
      )}
      <p className="petit-lien">
        <Link to="/reglements">Tous les règlements</Link>
      </p>

      {ouvert === "reglement" && <FormulaireReglement piece={piece} solde={solde} onFini={apres} onAnnuler={() => setOuvert(null)} />}
      {ouvert === "avoir" && <FormulaireAvoir piece={piece} avoirsFaits={avoirsFaits} onAnnuler={() => setOuvert(null)} />}
      {ouvert === "imputer" && <FormulaireImputation piece={piece} solde={solde} onFini={apres} onAnnuler={() => setOuvert(null)} />}
    </section>
  );
}

/** Règlement d'une seule pièce : encaissement d'une facture ou remboursement d'un avoir. */
function FormulaireReglement({ piece, solde, onFini, onAnnuler }: { piece: Piece; solde: number; onFini: (m: string) => Promise<void>; onAnnuler: () => void }) {
  const facture = piece.type === "FACTURE";
  const [date, setDate] = useState(dateLocale(new Date()));
  const [mode, setMode] = useState<(typeof MODES_SAISIE)[number]>("VIREMENT");
  const [montant, setMontant] = useState(saisieMontant(solde));
  const [reference, setReference] = useState("");
  const [commentaire, setCommentaire] = useState("");
  const [erreur, setErreur] = useState<ErreurAffichee | null>(null);
  const [envoi, setEnvoi] = useState(false);

  async function envoyer(e: FormEvent) {
    e.preventDefault();
    setErreur(null);
    const m = lireNombre(montant, 2);
    if (m === null || m === "invalide" || m <= 0) return setErreur({ message: "Montant invalide (nombre positif, deux décimales au plus).", details: [] });
    if (versCentimes(m) > versCentimes(solde)) return setErreur({ message: `Le montant dépasse le reste ${facture ? "dû" : "à rembourser"} (${euros(solde)}).`, details: [] });
    if (!date) return setErreur({ message: "Indiquez la date.", details: [] });
    setEnvoi(true);
    try {
      await api.creerReglement({
        sens: facture ? "ENCAISSEMENT" : "REMBOURSEMENT",
        mode,
        date,
        montant: m,
        clientId: piece.clientId,
        reference: reference.trim() || null,
        commentaire: commentaire.trim() || null,
        affectations: [{ pieceId: piece.id, montant: m }],
      });
      await onFini(`${facture ? "Règlement" : "Remboursement"} de ${euros(m)} enregistré.`);
    } catch (err) {
      setErreur(versErreur(err));
      setEnvoi(false);
    }
  }

  return (
    <form className="bloc sous-formulaire" onSubmit={(e) => void envoyer(e)}>
      <h3>{facture ? "Enregistrer un règlement" : "Rembourser le client"}</h3>
      <div className="grille grille-3">
        <Champ libelle="Date" requis>
          {(id) => <input id={id} type="date" value={date} onChange={(e) => setDate(e.target.value)} />}
        </Champ>
        <Champ libelle="Mode" requis>
          {(id) => (
            <select id={id} value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>
              {MODES_SAISIE.map((m) => (
                <option key={m} value={m}>
                  {LIBELLES_MODE[m]}
                </option>
              ))}
            </select>
          )}
        </Champ>
        <Champ libelle="Montant (€)" requis aide={`Reste ${facture ? "dû" : "à rembourser"} : ${euros(solde)}`}>
          {(id, idAide) => <input id={id} inputMode="decimal" value={montant} aria-describedby={idAide} autoFocus onChange={(e) => setMontant(e.target.value)} />}
        </Champ>
        <Champ libelle="Référence" aide="N° de chèque, libellé du virement…">
          {(id, idAide) => <input id={id} value={reference} maxLength={80} aria-describedby={idAide} onChange={(e) => setReference(e.target.value)} />}
        </Champ>
        <Champ libelle="Commentaire" classe="large-2">
          {(id) => <input id={id} value={commentaire} maxLength={500} onChange={(e) => setCommentaire(e.target.value)} />}
        </Champ>
      </div>
      <AlerteErreur erreur={erreur} />
      <div className="actions pied">
        <button type="submit" className="bouton principal" disabled={envoi}>
          {envoi ? "Enregistrement…" : "Enregistrer"}
        </button>
        <button type="button" className="bouton" onClick={onAnnuler}>
          Annuler
        </button>
      </div>
    </form>
  );
}

/** Avoir sur la facture : toutes les lignes, ou certaines lignes avec la quantité à créditer. */
function FormulaireAvoir({ piece, avoirsFaits, onAnnuler }: { piece: Piece; avoirsFaits: Piece["suites"]; onAnnuler: () => void }) {
  const navigate = useNavigate();
  const [tout, setTout] = useState(true);
  const [selection, setSelection] = useState<SelectionLigneAvoir[]>(() => selectionInitiale(piece.lignes));
  const [motif, setMotif] = useState("");
  const [erreur, setErreur] = useState<ErreurAffichee | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const demande = demandeAvoir(piece.lignes, selection, tout);
  const lignes = lignesCreditables(piece.lignes);
  const maj = (ligneId: string, modifs: Partial<SelectionLigneAvoir>) => setSelection((s) => s.map((x) => (x.ligneId === ligneId ? { ...x, ...modifs } : x)));

  async function envoyer(e: FormEvent) {
    e.preventDefault();
    setErreur(null);
    if (demande.erreurs.length) return setErreur({ message: "L'avoir ne peut pas être préparé :", details: demande.erreurs });
    setEnvoi(true);
    try {
      const a = await api.creerAvoir(piece.id, { motif: motif.trim() || null, ...(tout ? {} : { lignes: demande.lignes }) });
      navigate(`/avoirs/${a.id}`, { state: { succes: `Brouillon d'avoir créé sur la facture ${piece.numero}. Vérifiez-le, puis cliquez sur « Valider l'avoir ».` } });
    } catch (err) {
      setErreur(versErreur(err));
      setEnvoi(false);
    }
  }

  return (
    <form className="bloc sous-formulaire" onSubmit={(e) => void envoyer(e)}>
      <h3>Faire un avoir sur la facture {piece.numero}</h3>
      <p className="discret">
        L'avoir est d'abord créé en brouillon : vous pourrez le vérifier avant de le valider. La facture, elle, ne change pas.
        {avoirsFaits.length > 0 && <> Avoir(s) déjà fait(s) : {avoirsFaits.map((a) => a.numero).join(", ")}.</>}
      </p>
      <div className="choix-avoir" role="radiogroup" aria-label="Lignes à créditer">
        <label>
          <input type="radio" name="tout" checked={tout} onChange={() => setTout(true)} /> Toute la facture
        </label>
        <label>
          <input type="radio" name="tout" checked={!tout} onChange={() => setTout(false)} /> Certaines lignes seulement
        </label>
      </div>
      {!tout && (
        <div className="table-defilante">
          <table className="table lignes-avoir">
            <thead>
              <tr>
                <th>
                  <span className="visuellement-cache">Créditer</span>
                </th>
                <th>Désignation</th>
                <th className="nombre">Facturé</th>
                <th className="nombre">À créditer</th>
                <th className="nombre">PU HT</th>
              </tr>
            </thead>
            <tbody>
              {lignes.map((l) => {
                const s = selection.find((x) => x.ligneId === l.id)!;
                const nom = l.designation.split("\n")[0];
                return (
                  <tr key={l.id} className={s.choisie ? undefined : "inactif"}>
                    <td>
                      <input type="checkbox" aria-label={`Créditer « ${nom} »`} checked={s.choisie} onChange={(e) => maj(l.id, { choisie: e.target.checked })} />
                    </td>
                    <td>
                      {l.code && <span className="mono">{l.code} </span>}
                      {nom}
                    </td>
                    <td className="nombre">{fmtQuantite.format(l.quantite)}</td>
                    <td className="nombre">
                      <input className="champ-quantite" inputMode="decimal" aria-label={`Quantité à créditer pour « ${nom} »`} disabled={!s.choisie} value={s.quantite} onChange={(e) => maj(l.id, { quantite: e.target.value })} />
                    </td>
                    <td className="nombre">{euros(l.prixUnitaireHT, true)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <div className="grille">
        <Champ libelle="Motif (imprimé sur l'avoir)" large>
          {(id) => <input id={id} value={motif} maxLength={500} placeholder="Ex. Écran retourné sous 14 jours" onChange={(e) => setMotif(e.target.value)} />}
        </Champ>
      </div>
      <p>
        Montant de l'avoir : <strong>{demande.erreurs.length && !tout ? "—" : euros(demande.totalTTC)}</strong> TTC
      </p>
      <AlerteErreur erreur={erreur} />
      <div className="actions pied">
        <button type="submit" className="bouton principal" disabled={envoi}>
          {envoi ? "Création…" : "Créer le brouillon d'avoir"}
        </button>
        <button type="button" className="bouton" onClick={onAnnuler}>
          Annuler
        </button>
      </div>
    </form>
  );
}

/** Imputation d'un avoir sur une facture impayée du même client (compensation, sans mouvement d'argent). */
function FormulaireImputation({ piece, solde, onFini, onAnnuler }: { piece: Piece; solde: number; onFini: (m: string) => Promise<void>; onAnnuler: () => void }) {
  const [factures, setFactures] = useState<PieceResume[] | null>(null);
  const [factureId, setFactureId] = useState("");
  const [montant, setMontant] = useState("");
  const [erreur, setErreur] = useState<ErreurAffichee | null>(null);
  const [envoi, setEnvoi] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    api
      .listerPieces({ type: "FACTURE", clientId: piece.clientId, impayees: true }, ctrl.signal)
      .then((liste) => {
        const triees = plusAnciennesDabord(liste.map((f) => ({ ...f, solde: f.solde ?? 0 })));
        setFactures(triees);
        if (triees[0]) choisir(triees[0]);
      })
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) setErreur(versErreur(e));
      });
    return () => ctrl.abort();
  }, [piece.clientId]);

  function choisir(f: PieceResume) {
    setFactureId(f.id);
    setMontant(saisieMontant(montantImputation(solde, f.solde ?? 0)));
  }

  async function envoyer(e: FormEvent) {
    e.preventDefault();
    setErreur(null);
    const f = factures?.find((x) => x.id === factureId);
    if (!f) return setErreur({ message: "Choisissez la facture.", details: [] });
    const m = lireNombre(montant, 2);
    if (m === null || m === "invalide" || m <= 0) return setErreur({ message: "Montant invalide (nombre positif, deux décimales au plus).", details: [] });
    if (versCentimes(m) > versCentimes(montantImputation(solde, f.solde ?? 0)))
      return setErreur({ message: `Au plus ${euros(montantImputation(solde, f.solde ?? 0))} : ni plus que le reste de l'avoir, ni plus que le reste dû de la facture.`, details: [] });
    setEnvoi(true);
    try {
      await api.imputerAvoir(piece.id, { factureId: f.id, montant: m });
      await onFini(`${euros(m)} imputés sur la facture ${f.numero}.`);
    } catch (err) {
      setErreur(versErreur(err));
      setEnvoi(false);
    }
  }

  return (
    <form className="bloc sous-formulaire" onSubmit={(e) => void envoyer(e)}>
      <h3>Imputer l'avoir sur une facture de {piece.clientNom}</h3>
      {factures === null && !erreur && <p className="discret">Recherche des factures impayées…</p>}
      {factures && factures.length === 0 && <p className="vide">Ce client n'a aucune facture validée restant à payer. Vous pouvez rembourser l'avoir.</p>}
      {factures && factures.length > 0 && (
        <>
          <div className="table-defilante">
            <table className="table cliquable">
              <thead>
                <tr>
                  <th>
                    <span className="visuellement-cache">Choix</span>
                  </th>
                  <th>Facture</th>
                  <th>Date</th>
                  <th>Échéance</th>
                  <th className="nombre">Reste dû</th>
                </tr>
              </thead>
              <tbody>
                {factures.map((f) => (
                  <tr key={f.id} onClick={() => choisir(f)}>
                    <td>
                      <input type="radio" name="facture" aria-label={`Facture ${f.numero}`} checked={factureId === f.id} onChange={() => choisir(f)} />
                    </td>
                    <td className="mono">{f.numero}</td>
                    <td>{dateCourte(f.date)}</td>
                    <td>{dateCourte(f.dateEcheance)}</td>
                    <td className="nombre">{euros(f.solde)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="grille grille-3">
            <Champ libelle="Montant à imputer (€)" requis aide={`Reste de l'avoir : ${euros(solde)}`}>
              {(id, idAide) => <input id={id} inputMode="decimal" value={montant} aria-describedby={idAide} onChange={(e) => setMontant(e.target.value)} />}
            </Champ>
          </div>
        </>
      )}
      <AlerteErreur erreur={erreur} />
      <div className="actions pied">
        {factures && factures.length > 0 && (
          <button type="submit" className="bouton principal" disabled={envoi}>
            {envoi ? "Imputation…" : "Imputer"}
          </button>
        )}
        <button type="button" className="bouton" onClick={onAnnuler}>
          Annuler
        </button>
      </div>
    </form>
  );
}
