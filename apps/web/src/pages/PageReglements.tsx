import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { api } from "../api";
import type { ControleFacturation, PieceResume, Reglement } from "../types";
import { AlerteErreur, versErreur, type ErreurAffichee } from "../composants/AlerteErreur";
import { Champ } from "../composants/Champ";
import { ChoixClient, type ClientChoisi } from "../composants/ChoixClient";
import { BadgeFacturation } from "../composants/BadgeFacturation";
import { euros, lireNombre } from "../utils/prix";
import { dateLocale } from "../utils/pieces";
import {
  controlerRepartition,
  depuisCentimes,
  formatCentimes,
  LIBELLES_MODE,
  LIBELLES_SENS,
  MODES_SAISIE,
  plusAnciennesDabord,
  repartirMontant,
  saisieMontant,
  totalRestant,
  versCentimes,
} from "../utils/facturation";
import { CHEMIN_PIECE, dateCourte } from "./ListePieces";
import { usePeut } from "../composants/Session";

/** Règlements : liste, nouvel encaissement réparti sur les factures du client, suppression, contrôle d'intégrité. */
export function PageReglements() {
  const peutFacturer = usePeut("facturation");
  const [reglements, setReglements] = useState<Reglement[] | null>(null);
  const [erreur, setErreur] = useState<ErreurAffichee | null>(null);
  const [succes, setSucces] = useState<string | null>(null);
  const [formulaire, setFormulaire] = useState(false);
  const [controle, setControle] = useState<ControleFacturation | null>(null);
  const [enControle, setEnControle] = useState(false);

  const charger = (signal?: AbortSignal) =>
    api
      .listerReglements({}, signal)
      .then((r) => {
        setReglements(r);
      })
      .catch((e: unknown) => {
        if (!signal?.aborted) setErreur(versErreur(e));
      });

  useEffect(() => {
    const ctrl = new AbortController();
    void charger(ctrl.signal);
    return () => ctrl.abort();
  }, []);

  async function supprimer(r: Reglement) {
    const pieces = r.affectations.map((a) => a.piece.numero).join(", ");
    if (!window.confirm(`Supprimer ce règlement de ${euros(r.montant)} (${r.client.raisonSociale}) ?\n\nÀ faire seulement s'il a été saisi par erreur : ${pieces} redeviendr${r.affectations.length > 1 ? "ont" : "a"} dû${r.affectations.length > 1 ? "s" : ""}. La suppression reste tracée dans le journal.`)) return;
    setErreur(null);
    setSucces(null);
    try {
      await api.supprimerReglement(r.id);
      setSucces(`Règlement de ${euros(r.montant)} supprimé.`);
      await charger();
    } catch (e) {
      setErreur(versErreur(e));
    }
  }

  async function controler() {
    setEnControle(true);
    setControle(null);
    setErreur(null);
    try {
      setControle(await api.controlerFacturation());
    } catch (e) {
      setErreur(versErreur(e));
    } finally {
      setEnControle(false);
    }
  }

  return (
    <section className="page-reglements">
      <div className="titre-page">
        <h1>Règlements</h1>
        <div className="actions">
          <button type="button" className="bouton" disabled={enControle} onClick={() => void controler()}>
            {enControle ? "Contrôle…" : "Contrôler l'intégrité des factures"}
          </button>
          {!formulaire && peutFacturer && (
            <button
              type="button"
              className="bouton principal"
              onClick={() => {
                setSucces(null);
                setFormulaire(true);
              }}
            >
              Nouvel encaissement
            </button>
          )}
        </div>
      </div>

      {controle &&
        (controle.integre ? (
          <p className="alerte succes" role="status">
            Intégrité vérifiée : {controle.pieces} facture{controle.pieces > 1 ? "s" : ""} et avoir{controle.pieces > 1 ? "s" : ""} validé{controle.pieces > 1 ? "s" : ""}, aucune modification détectée depuis leur validation.
          </p>
        ) : (
          <p className="alerte erreur" role="alert">
            Anomalie détectée : la pièce {controle.premiereAnomalie} ne correspond plus à ce qui a été validé (ou la chaîne est rompue à cet endroit). Contactez votre
            prestataire : les factures validées ne doivent jamais être modifiées.
          </p>
        ))}

      {succes && <p className="alerte succes" role="status">{succes}</p>}
      <AlerteErreur erreur={erreur} />

      {formulaire && (
        <NouvelEncaissement
          onFini={async (message) => {
            setFormulaire(false);
            setSucces(message);
            await charger();
          }}
          onAnnuler={() => setFormulaire(false)}
        />
      )}

      {reglements && reglements.length === 0 && <p className="vide">Aucun règlement enregistré. Cliquez sur « Nouvel encaissement » quand un client vous paie.</p>}
      {reglements && reglements.length > 0 && (
        <div className="table-defilante">
          <table className="table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Client</th>
                <th>Opération</th>
                <th>Référence</th>
                <th className="nombre">Montant</th>
                <th>Pièces</th>
                <th>
                  <span className="visuellement-cache">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {reglements.map((r) => (
                <tr key={r.id}>
                  <td>{dateCourte(r.date)}</td>
                  <td>
                    <Link to={`/clients/${r.clientId}`}>{r.client.raisonSociale}</Link>
                  </td>
                  <td>
                    {LIBELLES_SENS[r.sens]}
                    {r.mode !== "COMPENSATION" && <span className="discret"> — {LIBELLES_MODE[r.mode]}</span>}
                  </td>
                  <td>{r.reference ?? "—"}</td>
                  <td className="nombre">{euros(r.montant)}</td>
                  <td>
                    {r.affectations.map((a, i) => (
                      <span key={a.id}>
                        {i > 0 && ", "}
                        <Link to={`${CHEMIN_PIECE[a.piece.type]}/${a.piece.id}`} className="mono">
                          {a.piece.numero}
                        </Link>
                        {r.affectations.length > 1 && <span className="discret"> ({euros(a.montant)})</span>}
                      </span>
                    ))}
                  </td>
                  <td>
                    {peutFacturer && (
                      <button type="button" className="bouton petit danger" onClick={() => void supprimer(r)}>
                        Supprimer
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!reglements && !erreur && <p className="discret">Chargement…</p>}
    </section>
  );
}

type FactureARegler = PieceResume & { solde: number };

/** Encaissement d'un client réparti sur ses factures impayées, les plus anciennes d'abord (modifiable facture par facture). */
function NouvelEncaissement({ onFini, onAnnuler }: { onFini: (message: string) => Promise<void>; onAnnuler: () => void }) {
  const [client, setClient] = useState<ClientChoisi | null>(null);
  const [factures, setFactures] = useState<FactureARegler[] | null>(null);
  const [date, setDate] = useState(dateLocale(new Date()));
  const [mode, setMode] = useState<(typeof MODES_SAISIE)[number]>("VIREMENT");
  const [montant, setMontant] = useState("");
  const [parts, setParts] = useState<Record<string, string>>({});
  const [reference, setReference] = useState("");
  const [commentaire, setCommentaire] = useState("");
  const [erreur, setErreur] = useState<ErreurAffichee | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [tente, setTente] = useState(false);

  useEffect(() => {
    if (!client) return;
    const ctrl = new AbortController();
    setFactures(null);
    api
      .listerPieces({ type: "FACTURE", clientId: client.id, impayees: true }, ctrl.signal)
      .then((liste) => {
        setFactures(plusAnciennesDabord(liste.map((f) => ({ ...f, solde: f.solde ?? 0 }))));
        setParts({});
        setMontant("");
      })
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) setErreur(versErreur(e));
      });
    return () => ctrl.abort();
  }, [client?.id]);

  /** Répartit le montant reçu sur les factures, les plus anciennes d'abord. */
  function repartir(saisie: string, liste = factures ?? []) {
    const m = lireNombre(saisie, 2);
    const centimes = m === null || m === "invalide" ? 0 : versCentimes(m);
    const { affectations } = repartirMontant(centimes, liste);
    setParts(Object.fromEntries(liste.map((f) => [f.id, affectations[f.id] ? saisieMontant(depuisCentimes(affectations[f.id]!)) : ""])));
  }

  const lignes = factures ?? [];
  const verif = useMemo(() => controlerRepartition(montant, lignes.map((f) => ({ numero: f.numero, solde: f.solde, saisie: parts[f.id] ?? "" }))), [montant, parts, factures]);
  const du = totalRestant(lignes);

  async function envoyer(e: FormEvent) {
    e.preventDefault();
    setTente(true);
    setErreur(null);
    if (!client) return setErreur({ message: "Choisissez le client.", details: [] });
    if (verif.erreurs.length) return setErreur({ message: "Le règlement ne peut pas être enregistré :", details: verif.erreurs });
    const affectations = lignes
      .map((f) => {
        const v = lireNombre(parts[f.id] ?? "", 2);
        return { pieceId: f.id, montant: typeof v === "number" ? v : 0 };
      })
      .filter((a) => a.montant > 0);
    setEnvoi(true);
    try {
      await api.creerReglement({
        sens: "ENCAISSEMENT",
        mode,
        date,
        montant: depuisCentimes(verif.montant!),
        clientId: client.id,
        reference: reference.trim() || null,
        commentaire: commentaire.trim() || null,
        affectations,
      });
      await onFini(`Encaissement de ${formatCentimes(verif.montant!)} enregistré pour ${client.raisonSociale} (${affectations.length} facture${affectations.length > 1 ? "s" : ""}).`);
    } catch (err) {
      setErreur(versErreur(err));
      setEnvoi(false);
    }
  }

  return (
    <form className="bloc sous-formulaire nouvel-encaissement" onSubmit={(e) => void envoyer(e)}>
      <h2>Nouvel encaissement</h2>
      <div className="grille">
        <div className="champ large">
          <span className="libelle-champ">
            Client<span className="requis"> *</span>
          </span>
          <ChoixClient valeur={client} autoFocus invalide={tente && !client} onChange={(t) => setClient({ id: t.id, code: t.code, raisonSociale: t.raisonSociale, ville: t.ville })} />
        </div>
      </div>

      {client && factures === null && !erreur && <p className="discret">Recherche des factures à payer…</p>}
      {client && factures && factures.length === 0 && <p className="vide">{client.raisonSociale} n'a aucune facture validée restant à payer.</p>}

      {client && factures && factures.length > 0 && (
        <>
          <div className="grille grille-3">
            <Champ libelle="Montant reçu (€)" requis aide={`Total dû par ce client : ${euros(du)}`}>
              {(id, idAide) => (
                <div className="ligne-champ">
                  <input
                    id={id}
                    inputMode="decimal"
                    autoFocus
                    value={montant}
                    aria-describedby={idAide}
                    aria-invalid={lireNombre(montant, 2) === "invalide" || undefined}
                    onChange={(e) => {
                      setMontant(e.target.value);
                      repartir(e.target.value);
                    }}
                  />
                  <button
                    type="button"
                    className="bouton petit"
                    onClick={() => {
                      const s = saisieMontant(du);
                      setMontant(s);
                      repartir(s);
                    }}
                  >
                    Tout
                  </button>
                </div>
              )}
            </Champ>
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
            <Champ libelle="Référence" aide="N° de chèque, libellé du virement…">
              {(id, idAide) => <input id={id} value={reference} maxLength={80} aria-describedby={idAide} onChange={(e) => setReference(e.target.value)} />}
            </Champ>
            <Champ libelle="Commentaire" classe="large-2">
              {(id) => <input id={id} value={commentaire} maxLength={500} onChange={(e) => setCommentaire(e.target.value)} />}
            </Champ>
          </div>

          <h3>Factures à payer (les plus anciennes d'abord)</h3>
          <div className="table-defilante">
            <table className="table repartition">
              <thead>
                <tr>
                  <th>Facture</th>
                  <th>Date</th>
                  <th>Échéance</th>
                  <th>État</th>
                  <th className="nombre">Reste dû</th>
                  <th className="nombre">Affecté (€)</th>
                </tr>
              </thead>
              <tbody>
                {lignes.map((f) => {
                  const v = lireNombre(parts[f.id] ?? "", 2);
                  const invalide = v === "invalide" || (typeof v === "number" && versCentimes(v) > versCentimes(f.solde));
                  return (
                    <tr key={f.id}>
                      <td className="mono">
                        <Link to={`/factures/${f.id}`} target="_blank">
                          {f.numero}
                        </Link>
                      </td>
                      <td>{dateCourte(f.date)}</td>
                      <td>{dateCourte(f.dateEcheance)}</td>
                      <td>
                        <BadgeFacturation piece={f} />
                      </td>
                      <td className="nombre">{euros(f.solde)}</td>
                      <td className="nombre">
                        <input
                          className="champ-montant"
                          inputMode="decimal"
                          aria-label={`Montant affecté à la facture ${f.numero}`}
                          aria-invalid={invalide || undefined}
                          value={parts[f.id] ?? ""}
                          placeholder="0,00"
                          onChange={(e) => setParts((p) => ({ ...p, [f.id]: e.target.value }))}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row" colSpan={5} className="total-libelle">
                    Total affecté
                  </th>
                  <td className="nombre fort">{formatCentimes(verif.affecte)}</td>
                </tr>
                <tr>
                  <th scope="row" colSpan={5} className="total-libelle">
                    Reste à affecter
                  </th>
                  <td className={`nombre fort${verif.reste !== 0 ? " negatif" : ""}`} aria-live="polite">
                    {formatCentimes(verif.reste)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
          {verif.montant !== null && verif.reste > 0 && verif.affecte === versCentimes(du) && (
            <p className="alerte avertissement">Le montant reçu dépasse le total dû par ce client ({euros(du)}) : un trop-perçu ne peut pas être enregistré ici.</p>
          )}
        </>
      )}

      <AlerteErreur erreur={erreur} />
      <div className="actions pied">
        <button type="submit" className="bouton principal" disabled={envoi || !client || !factures?.length || verif.erreurs.length > 0}>
          {envoi ? "Enregistrement…" : "Enregistrer l'encaissement"}
        </button>
        <button type="button" className="bouton" onClick={onAnnuler}>
          Annuler
        </button>
        {client && factures && factures.length > 0 && verif.erreurs.length > 0 && verif.montant !== null && <span className="discret">{verif.erreurs[0]}</span>}
      </div>
    </form>
  );
}
