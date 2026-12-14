import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { api, ErreurApi, messageErreur } from "../api";
import type { LignePreparation, Preparation } from "../types";
import { AlerteErreur, versErreur, type ErreurAffichee } from "../composants/AlerteErreur";
import { SaisieSeries } from "../composants/SaisieSeries";
import { LIBELLES_STATUT } from "../utils/pieces";
import { erreursPreparation, preparationPartielle, quantite, quantiteLigne, quantiteProposee, type LigneSaisieStock } from "../utils/stock";
import { BadgePreparation } from "./ListePreparations";
import { dateCourte } from "./ListePieces";
import { usePeut } from "../composants/Session";

interface Saisie {
  quantite: string;
  series: string[];
}

const versSaisieQuantite = (v: number) => new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 3, useGrouping: false }).format(v);

export function PagePreparation() {
  const { id } = useParams();
  return <DetailPreparation key={id} id={id!} />;
}

/**
 * Ordre de préparation : le magasinier sort les articles, scanne les numéros de série, puis valide.
 * La validation sort le stock ; une préparation partielle laisse le reste à préparer sur la commande.
 */
function DetailPreparation({ id }: { id: string }) {
  const peutStock = usePeut("stock");
  const navigate = useNavigate();
  const location = useLocation();
  const [prep, setPrep] = useState<Preparation | null>(null);
  const [saisies, setSaisies] = useState<Record<string, Saisie>>({});
  const [erreurChargement, setErreurChargement] = useState<string | null>(null);
  const [erreur, setErreur] = useState<ErreurAffichee | null>(null);
  const [succes, setSucces] = useState<string | null>((location.state as { succes?: string } | null)?.succes ?? null);
  const [recap, setRecap] = useState(false);
  const [envoi, setEnvoi] = useState(false);

  const charger = (p: Preparation) => {
    setPrep(p);
    setSaisies(
      Object.fromEntries(
        p.lignes.map((l) => [l.id, { quantite: l.article.suiviSerie ? "" : versSaisieQuantite(quantiteProposee(l.quantiteDemandee, l.enStock)), series: [] }]),
      ),
    );
  };

  useEffect(() => {
    const ctrl = new AbortController();
    api
      .lirePreparation(id, ctrl.signal)
      .then(charger)
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) setErreurChargement(e instanceof ErreurApi && (e.statut === 404 || e.statut === 400) ? "Ordre de préparation introuvable." : messageErreur(e));
      });
    return () => ctrl.abort();
  }, [id]);

  if (erreurChargement)
    return (
      <section>
        <p className="alerte erreur" role="alert">{erreurChargement}</p>
        <Link to="/preparations">Retour aux préparations</Link>
      </section>
    );
  if (!prep) return <p className="discret">Chargement…</p>;

  const aPreparer = prep.statut === "A_PREPARER";
  const c = prep.commande;
  const lignesSaisie = (): (LigneSaisieStock & { ligne: LignePreparation })[] =>
    prep.lignes.map((l) => ({
      ligne: l,
      code: l.article.code,
      suiviSerie: l.article.suiviSerie,
      quantite: saisies[l.id]?.quantite ?? "",
      series: saisies[l.id]?.series ?? [],
      demandee: l.quantiteDemandee,
      enStock: l.enStock,
    }));
  const maj = (ligneId: string, modifs: Partial<Saisie>) => {
    setSaisies((s) => ({ ...s, [ligneId]: { ...s[ligneId]!, ...modifs } }));
    setRecap(false);
    setSucces(null);
  };

  const demanderValidation = () => {
    setErreur(null);
    const erreurs = erreursPreparation(lignesSaisie());
    if (erreurs.length) {
      setErreur({ message: "La préparation ne peut pas être validée :", details: erreurs });
      setRecap(false);
      return;
    }
    setRecap(true);
  };

  async function valider() {
    if (!prep) return;
    setEnvoi(true);
    setErreur(null);
    try {
      const corps = lignesSaisie().map((l) => ({
        id: l.ligne.id,
        quantitePreparee: quantiteLigne(l) as number,
        ...(l.suiviSerie ? { numerosSerie: l.series } : {}),
      }));
      const p = await api.validerPreparation(prep.id, corps);
      setPrep(p);
      setRecap(false);
      setSucces(
        p.commande.statut === "PREPAREE"
          ? `Préparation validée, le stock est mis à jour. La commande ${p.commande.numero} est maintenant entièrement préparée : elle peut être livrée.`
          : `Préparation validée, le stock est mis à jour. Il reste des articles à préparer sur la commande ${p.commande.numero}.`,
      );
      window.scrollTo({ top: 0 });
    } catch (e) {
      setErreur(versErreur(e));
    } finally {
      setEnvoi(false);
    }
  }

  async function annuler() {
    if (!prep || !window.confirm(`Annuler l'ordre ${prep.numero} ? Rien ne sort du stock ; la commande pourra être préparée à nouveau.`)) return;
    setEnvoi(true);
    setErreur(null);
    try {
      const p = await api.annulerPreparation(prep.id);
      setPrep(p);
      setRecap(false);
      setSucces(`Ordre ${p.numero} annulé.`);
    } catch (e) {
      setErreur(versErreur(e));
    } finally {
      setEnvoi(false);
    }
  }

  async function preparerReste() {
    if (!prep) return;
    setEnvoi(true);
    setErreur(null);
    try {
      const p = await api.creerPreparation(prep.commandeId, { depotId: prep.depotId });
      navigate(`/preparations/${p.id}`, { state: { succes: `Ordre ${p.numero} créé pour le reste de la commande ${p.commande.numero}.` } });
    } catch (e) {
      setErreur(versErreur(e));
      setEnvoi(false);
    }
  }

  const resteSurCommande = prep.statut === "VALIDEE" && c.statut === "EN_COURS";
  const recapLignes = lignesSaisie().filter((l) => quantiteLigne(l) !== 0);
  const partielle = preparationPartielle(lignesSaisie());

  return (
    <section className="preparation">
      <p className="fil">
        <Link to="/preparations">← Préparations</Link>
      </p>
      <div className="titre-page">
        <h1>
          Préparation {prep.numero}
          <BadgePreparation statut={prep.statut} />
        </h1>
        <div className="actions">
          {aPreparer && (
            <>
              <Link to={`/preparations/${prep.id}/bon-de-preparation`} className="bouton">
                Bon de préparation
              </Link>
              {peutStock && (
                <button type="button" className="bouton danger" disabled={envoi} onClick={() => void annuler()}>
                  Annuler l'ordre
                </button>
              )}
            </>
          )}
          {prep.statut === "VALIDEE" && (
            <Link to={`/preparations/${prep.id}/bon-de-livraison`} className="bouton principal">
              Bon de livraison
            </Link>
          )}
          {resteSurCommande && peutStock && (
            <button type="button" className="bouton" disabled={envoi} onClick={() => void preparerReste()}>
              Préparer le reste
            </button>
          )}
        </div>
      </div>

      {succes && <p className="alerte succes" role="status">{succes}</p>}

      <dl className="lecture bloc entete-preparation">
        <div>
          <dt>Commande</dt>
          <dd>
            <Link to={`/commandes/${c.id}`}>{c.numero}</Link> <span className="discret">({LIBELLES_STATUT[c.statut].toLowerCase()})</span>
          </dd>
        </div>
        <div>
          <dt>Client</dt>
          <dd>
            <Link to={`/clients/${c.clientId}`}>{c.clientNom}</Link>
          </dd>
        </div>
        <div>
          <dt>Adresse de livraison</dt>
          <dd>
            {c.clientAdresse || c.clientCodePostal || c.clientVille ? (
              <>
                {c.clientAdresse && <span className="texte-multiligne">{c.clientAdresse}</span>}
                {c.clientAdresse && <br />}
                {[c.clientCodePostal, c.clientVille].filter(Boolean).join(" ")}
              </>
            ) : (
              <span className="discret">Non renseignée</span>
            )}
          </dd>
        </div>
        <div>
          <dt>Dépôt</dt>
          <dd>
            <span className="mono">{prep.depot.code}</span> {prep.depot.libelle}
          </dd>
        </div>
        <div>
          <dt>Créé le</dt>
          <dd>{dateCourte(prep.date)}</dd>
        </div>
        {prep.dateValidation && (
          <div>
            <dt>Validé le</dt>
            <dd>{dateCourte(prep.dateValidation)}</dd>
          </div>
        )}
        {c.referenceClient && (
          <div>
            <dt>Référence client</dt>
            <dd>{c.referenceClient}</dd>
          </div>
        )}
        {prep.commentaire && (
          <div>
            <dt>Commentaire</dt>
            <dd>{prep.commentaire}</dd>
          </div>
        )}
      </dl>

      {prep.statut === "ANNULEE" && <p className="alerte avertissement">Cet ordre est annulé : rien n'est sorti du stock.</p>}

      <div className="table-defilante">
        <table className="table lignes lignes-preparation">
          <thead>
            <tr>
              <th className="col-code">Code</th>
              <th>Désignation{prep.lignes.some((l) => l.article.suiviSerie) ? " et numéros de série" : ""}</th>
              <th className="nombre col-qte">Demandé</th>
              {aPreparer && <th className="nombre col-qte">En stock</th>}
              <th className="nombre col-qte">Préparé</th>
            </tr>
          </thead>
          <tbody>
            {prep.lignes.map((l, i) => {
              const s = saisies[l.id] ?? { quantite: "", series: [] };
              const n = i + 1;
              const manque = aPreparer && l.enStock != null && l.enStock < l.quantiteDemandee;
              const q = quantiteLigne({ code: l.article.code, suiviSerie: l.article.suiviSerie, quantite: s.quantite, series: s.series });
              const trop = typeof q === "number" && (q > l.quantiteDemandee || (l.enStock != null && q > l.enStock));
              return (
                <tr key={l.id} className={!aPreparer && l.quantitePreparee < l.quantiteDemandee && prep.statut === "VALIDEE" ? "ligne-incomplete" : undefined}>
                  <td className="col-code mono">{l.article.code}</td>
                  <td>
                    <span>{l.article.designation}</span>
                    {aPreparer && l.article.suiviSerie && (
                      <SaisieSeries
                        libelle={`Numéros de série de la ligne ${n}`}
                        series={s.series}
                        onChange={(series) => maj(l.id, { series })}
                        autoFocus={i === prep.lignes.findIndex((x) => x.article.suiviSerie)}
                        suggestions={l.seriesDisponibles}
                        options={{ max: l.quantiteDemandee, disponibles: l.seriesDisponibles, ou: `le dépôt ${prep.depot.code}` }}
                      />
                    )}
                    {!aPreparer && l.series.length > 0 && (
                      <ul className="puces-series" aria-label={`Numéros de série livrés, ligne ${n}`}>
                        {l.series.map((x) => (
                          <li key={x.numero} className="puce">
                            <span className="mono">{x.numero}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                  <td className="nombre col-qte">
                    {quantite(l.quantiteDemandee)} <span className="discret">{l.article.unite && l.article.unite.toUpperCase() !== "U" ? l.article.unite : ""}</span>
                  </td>
                  {aPreparer && (
                    <td className={`nombre col-qte${manque ? " negatif fort" : ""}`}>
                      {quantite(l.enStock)}
                      {manque && <span className="badge alerte-badge bloc-badge">Stock insuffisant</span>}
                    </td>
                  )}
                  <td className="nombre col-qte">
                    {!aPreparer ? (
                      <strong>{quantite(l.quantitePreparee)}</strong>
                    ) : l.article.suiviSerie ? (
                      <strong title="La quantité suit le nombre de numéros de série scannés" className={trop ? "negatif" : undefined}>
                        {s.series.length}
                      </strong>
                    ) : (
                      <input
                        inputMode="decimal"
                        aria-label={`Quantité préparée de la ligne ${n}`}
                        aria-invalid={q === "invalide" || trop || undefined}
                        value={s.quantite}
                        onChange={(e) => maj(l.id, { quantite: e.target.value })}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") e.preventDefault();
                        }}
                      />
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <AlerteErreur erreur={erreur} />

      {aPreparer && !recap && peutStock && (
        <div className="actions pied">
          <button type="button" className="bouton principal" disabled={envoi} onClick={demanderValidation}>
            Valider la préparation
          </button>
          <span className="discret">Une ligne laissée à 0 reste à préparer sur la commande.</span>
        </div>
      )}

      {aPreparer && recap && (
        <div className="bloc recap-preparation" role="region" aria-label="Récapitulatif avant validation">
          <h2>Confirmer la sortie de stock</h2>
          <p>Les articles suivants vont sortir du dépôt {prep.depot.code} et être affectés au client {c.clientNom} :</p>
          <ul>
            {recapLignes.map((l) => (
              <li key={l.ligne.id}>
                <strong>{quantite(quantiteLigne(l) as number)}</strong> × <span className="mono">{l.code}</span> {l.ligne.article.designation}
                {l.series.length > 0 && <span className="mono discret"> — {l.series.join(", ")}</span>}
              </li>
            ))}
          </ul>
          {partielle ? (
            <p className="alerte avertissement">
              Préparation partielle : ce qui n'est pas préparé reste à préparer sur la commande (un nouvel ordre pourra être créé ensuite).
            </p>
          ) : (
            <p>Tout ce qui était demandé est préparé.</p>
          )}
          <div className="actions">
            <button type="button" className="bouton principal" autoFocus disabled={envoi} onClick={() => void valider()}>
              {envoi ? "Validation…" : "Confirmer la validation"}
            </button>
            <button type="button" className="bouton" disabled={envoi} onClick={() => setRecap(false)}>
              Revenir à la saisie
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
