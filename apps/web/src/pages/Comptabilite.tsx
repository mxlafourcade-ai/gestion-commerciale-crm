import { Fragment, useEffect, useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { api } from "../api";
import type { ApercuComptable, LotExport } from "../types";
import { AlerteErreur, versErreur, type ErreurAffichee } from "../composants/AlerteErreur";
import { Champ } from "../composants/Champ";
import { euros } from "../utils/prix";
import { dateFr, grouperParPiece, moisPrecedent, problemePeriode, totauxEcritures } from "../utils/comptabilite";

const dateHeure = (iso: string) => new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
const montant = (v: number) => (v ? euros(v, true) : "");

/** Export comptable vers Sage 100 : aperçu des écritures non transmises, création d'un lot, fichiers FEC et Sage. */
export function PageComptabilite() {
  const [periode, setPeriode] = useState(() => moisPrecedent());
  const [apercu, setApercu] = useState<{ du: string; au: string; donnees: ApercuComptable } | null>(null);
  const [lots, setLots] = useState<LotExport[] | null>(null);
  const [erreur, setErreur] = useState<ErreurAffichee | null>(null);
  const [succes, setSucces] = useState<string | null>(null);
  const [chargement, setChargement] = useState(false);
  const [confirmation, setConfirmation] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [telechargement, setTelechargement] = useState<string | null>(null);

  const chargerLots = (signal?: AbortSignal) =>
    api
      .listerExportsComptables(signal)
      .then(setLots)
      .catch((e: unknown) => {
        if (!signal?.aborted) setErreur(versErreur(e));
      });

  async function afficherApercu(du = periode.du, au = periode.au) {
    setErreur(null);
    setConfirmation(false);
    const probleme = problemePeriode(du, au);
    if (probleme) return setErreur({ message: probleme, details: [] });
    setChargement(true);
    try {
      setApercu({ du, au, donnees: await api.apercuComptable(du, au) });
    } catch (e) {
      setApercu(null);
      setErreur(versErreur(e));
    } finally {
      setChargement(false);
    }
  }

  useEffect(() => {
    const ctrl = new AbortController();
    void chargerLots(ctrl.signal);
    void afficherApercu();
    return () => ctrl.abort();
  }, []);

  async function creerExport(e: FormEvent) {
    e.preventDefault();
    if (!apercu) return;
    setErreur(null);
    setEnvoi(true);
    try {
      const lot = await api.creerExportComptable(apercu.du, apercu.au);
      setConfirmation(false);
      setSucces(`Export ${lot.numero} créé (${lot.nbEcritures} écritures, ${euros(lot.totalDebit, true)}). Téléchargez maintenant le fichier pour votre comptable ci-dessous.`);
      await Promise.all([chargerLots(), afficherApercu(apercu.du, apercu.au)]);
    } catch (err) {
      setErreur(versErreur(err));
    } finally {
      setEnvoi(false);
    }
  }

  async function telecharger(lot: LotExport, format: "fec" | "sage") {
    setErreur(null);
    setTelechargement(`${lot.id}-${format}`);
    try {
      await api.telechargerExport(lot, format);
    } catch (e) {
      setErreur(versErreur(e));
    } finally {
      setTelechargement(null);
    }
  }

  const groupes = useMemo(() => (apercu ? grouperParPiece(apercu.donnees.ecritures) : []), [apercu]);
  const totaux = useMemo(() => totauxEcritures(apercu?.donnees.ecritures ?? []), [apercu]);
  const d = apercu?.donnees;
  const rien = d && d.nbPieces === 0 && d.nbReglements === 0;
  const periodeAffichee = apercu ? `du ${dateFr(apercu.du)} au ${dateFr(apercu.au)}` : "";
  const periodeModifiee = apercu && (apercu.du !== periode.du || apercu.au !== periode.au);

  return (
    <section className="page-comptabilite">
      <div className="titre-page">
        <h1>Comptabilité</h1>
        <div className="actions">
          <Link to="/comptabilite/parametres" className="bouton">
            Paramétrage comptable
          </Link>
        </div>
      </div>
      <p className="discret">
        Transmettez à votre comptable les factures, avoirs et règlements de la période. Chaque pièce n'est exportée qu'une fois : une fois l'export créé, elle n'est plus
        proposée.
      </p>

      <form
        className="bloc periode-export"
        onSubmit={(e) => {
          e.preventDefault();
          void afficherApercu();
        }}
      >
        <Champ libelle="Du">
          {(id) => <input id={id} type="date" value={periode.du} onChange={(e) => setPeriode((p) => ({ ...p, du: e.target.value }))} />}
        </Champ>
        <Champ libelle="Au">
          {(id) => <input id={id} type="date" value={periode.au} onChange={(e) => setPeriode((p) => ({ ...p, au: e.target.value }))} />}
        </Champ>
        <button type="submit" className="bouton" disabled={chargement}>
          {chargement ? "Calcul…" : "Afficher l'aperçu"}
        </button>
        <button
          type="button"
          className="bouton lien"
          onClick={() => {
            const p = moisPrecedent();
            setPeriode(p);
            void afficherApercu(p.du, p.au);
          }}
        >
          Mois précédent
        </button>
      </form>

      {succes && (
        <p className="alerte succes" role="status">
          {succes}
        </p>
      )}
      <AlerteErreur erreur={erreur} />

      {d && (
        <section className="apercu-export" aria-busy={chargement}>
          <div className="titre-bloc">
            <h2>À transmettre {periodeAffichee}</h2>
            {!rien && !confirmation && (
              <button
                type="button"
                className="bouton principal"
                disabled={d.anomalies.length > 0 || !!periodeModifiee || envoi}
                title={d.anomalies.length ? "Corrigez d'abord les anomalies" : periodeModifiee ? "Réaffichez l'aperçu de la nouvelle période" : undefined}
                onClick={() => {
                  setSucces(null);
                  setConfirmation(true);
                }}
              >
                Créer l'export…
              </button>
            )}
          </div>
          {periodeModifiee && <p className="alerte avertissement">La période a changé : cliquez sur « Afficher l'aperçu » pour mettre à jour.</p>}

          {d.anomalies.length > 0 && (
            <div className="alerte erreur" role="alert">
              <p>
                <strong>
                  {d.anomalies.length} anomalie{d.anomalies.length > 1 ? "s" : ""} : l'export est impossible tant qu'elle{d.anomalies.length > 1 ? "s ne sont pas corrigées" : " n'est pas corrigée"}.
                </strong>{" "}
                Complétez le <Link to="/comptabilite/parametres">paramétrage comptable</Link>.
              </p>
              <ul>
                {d.anomalies.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            </div>
          )}

          {rien ? (
            <p className="vide">Rien à transmettre sur cette période : aucune facture, aucun avoir ni règlement validé qui n'ait déjà été exporté.</p>
          ) : (
            <>
              <div className="compteurs compteurs-export">
                <div className="compteur">
                  <span className="discret">Factures et avoirs</span>
                  <span className="valeur">{d.nbPieces}</span>
                </div>
                <div className="compteur">
                  <span className="discret">Règlements</span>
                  <span className="valeur">{d.nbReglements}</span>
                </div>
                <div className="compteur">
                  <span className="discret">Écritures</span>
                  <span className="valeur">{d.ecritures.length}</span>
                </div>
                <div className={`compteur${totaux.equilibre ? "" : " rouge"}`}>
                  <span className="discret">Total débit = crédit</span>
                  <span className="valeur">{euros(totaux.debit, true)}</span>
                </div>
              </div>

              {confirmation && (
                <form className="bloc confirmation-validation" onSubmit={(e) => void creerExport(e)}>
                  <h3>Créer l'export {periodeAffichee}</h3>
                  <p className="alerte avertissement">
                    Contenu : {d.nbPieces} facture{d.nbPieces > 1 ? "s" : ""} ou avoir{d.nbPieces > 1 ? "s" : ""}, {d.nbReglements} règlement{d.nbReglements > 1 ? "s" : ""},{" "}
                    {euros(totaux.debit, true)} au débit et au crédit.{" "}
                    <strong>Ils seront marqués comme transmis à la comptabilité : ces pièces ne seront plus proposées dans les prochains exports.</strong>{" "}
                    Les fichiers resteront téléchargeables à tout moment dans l'historique.
                  </p>
                  <div className="actions">
                    <button type="submit" className="bouton principal" autoFocus disabled={envoi}>
                      {envoi ? "Création…" : "Créer l'export"}
                    </button>
                    <button type="button" className="bouton" onClick={() => setConfirmation(false)}>
                      Annuler
                    </button>
                  </div>
                </form>
              )}

              <div className="table-defilante">
                <table className="table table-ecritures">
                  <thead>
                    <tr>
                      <th>Jnl</th>
                      <th>Date</th>
                      <th>Compte</th>
                      <th>Tiers</th>
                      <th>Libellé</th>
                      <th>Échéance</th>
                      <th className="nombre">Débit</th>
                      <th className="nombre">Crédit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {groupes.map((g) => (
                      <Fragment key={g.cle}>
                        <tr className="entete-piece">
                          <th colSpan={6} scope="rowgroup">
                            {g.numero} <span className="discret">· {g.ecritures[0].libelleJournal} · {dateFr(g.date)}</span>
                            {!g.equilibre && <span className="badge alerte-badge">Déséquilibrée</span>}
                          </th>
                          <td className="nombre discret">{euros(g.debit, true)}</td>
                          <td className="nombre discret">{euros(g.credit, true)}</td>
                        </tr>
                        {g.ecritures.map((e, i) => (
                          <tr key={i}>
                            <td className="mono">{e.journal}</td>
                            <td>{dateFr(e.date)}</td>
                            <td className="mono" title={e.libelleCompte}>
                              {e.compte}
                            </td>
                            <td className="mono" title={e.libelleTiers ?? undefined}>
                              {e.compteTiers ?? ""}
                            </td>
                            <td>{e.libelle}</td>
                            <td>{e.echeance ? dateFr(e.echeance) : ""}</td>
                            <td className="nombre">{montant(e.debit)}</td>
                            <td className="nombre">{montant(e.credit)}</td>
                          </tr>
                        ))}
                      </Fragment>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <th colSpan={6} className="total-libelle">
                        Totaux {totaux.equilibre ? "(équilibrés)" : "(DÉSÉQUILIBRÉS)"}
                      </th>
                      <td className="nombre fort">{euros(totaux.debit, true)}</td>
                      <td className="nombre fort">{euros(totaux.credit, true)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </>
          )}
        </section>
      )}

      <section className="historique-exports">
        <h2>Exports déjà créés</h2>
        {lots && lots.length === 0 && <p className="vide">Aucun export pour l'instant.</p>}
        {lots && lots.length > 0 && (
          <div className="table-defilante">
            <table className="table">
              <thead>
                <tr>
                  <th>N°</th>
                  <th>Période</th>
                  <th>Créé le</th>
                  <th>Par</th>
                  <th className="nombre">Écritures</th>
                  <th className="nombre">Total débit</th>
                  <th>Fichiers</th>
                </tr>
              </thead>
              <tbody>
                {lots.map((l) => (
                  <tr key={l.id}>
                    <td className="mono">{l.numero}</td>
                    <td>
                      {dateFr(l.du)} → {dateFr(l.au)}
                    </td>
                    <td>{dateHeure(l.createdAt)}</td>
                    <td>{l.utilisateur}</td>
                    <td className="nombre">{l.nbEcritures}</td>
                    <td className="nombre">{euros(l.totalDebit, true)}</td>
                    <td>
                      <div className="actions">
                        <button type="button" className="bouton petit" disabled={telechargement === `${l.id}-sage`} onClick={() => void telecharger(l, "sage")}>
                          Fichier Sage
                        </button>
                        <button type="button" className="bouton petit" disabled={telechargement === `${l.id}-fec`} onClick={() => void telecharger(l, "fec")}>
                          FEC
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <AideImportSage />
    </section>
  );
}

/** Mode d'emploi pour la comptable (formulé prudemment : le format se règle une fois avec elle). */
function AideImportSage() {
  return (
    <details className="bloc aide-import" open>
      <summary>
        <strong>Comment importer dans Sage 100 ?</strong>
      </summary>
      <p>Deux fichiers sont proposés pour chaque export ; votre comptable n'en utilise qu'un.</p>
      <ol>
        <li>
          <strong>FEC</strong> (Fichier des Écritures Comptables, format officiel) : dans Sage 100 Comptabilité, utilisez l'import au format FEC (menu Fichier &gt; Import, selon
          votre version). C'est la solution la plus simple si elle est disponible.
        </li>
        <li>
          <strong>Fichier Sage</strong> : à importer avec un <em>format d'import paramétrable</em>, à créer une seule fois avec votre comptable. Caractéristiques du fichier :
          texte (Windows / ISO-8859-1), séparateur point-virgule, première ligne = titres des colonnes, puis dans cet ordre :{" "}
          <span className="colonnes-sage">
            Journal ; Date (JJMMAAAA) ; N° pièce ; Référence ; Compte général ; Compte tiers ; Libellé ; Date d'échéance ; Débit ; Crédit
          </span>
          . Les montants utilisent la virgule décimale.
        </li>
      </ol>
      <p className="discret">
        Avant le premier import réel, faites un essai sur une société de test ou une copie du dossier, et vérifiez que les comptes (clients, ventes, TVA, banque) existent dans
        Sage ou qu'ils correspondent au <Link to="/comptabilite/parametres">paramétrage comptable</Link>.
      </p>
    </details>
  );
}
