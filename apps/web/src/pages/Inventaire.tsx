import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { api } from "../api";
import type { Article, Depot } from "../types";
import { AlerteErreur, versErreur, type ErreurAffichee } from "../composants/AlerteErreur";
import { Champ } from "../composants/Champ";
import { RechercheCatalogue } from "../composants/RechercheCatalogue";
import { ecartInventaire, lireQuantite, quantite, quantiteSignee } from "../utils/stock";

interface Compte {
  code: string;
  designation: string;
  depot: string;
  theorique: number;
  comptee: number;
  ecart: number;
}

/** Inventaire article par article : on compte, l'écart avec le stock théorique est enregistré comme mouvement. */
export function Inventaire() {
  const [depots, setDepots] = useState<Depot[]>([]);
  const [depotId, setDepotId] = useState("");
  const [article, setArticle] = useState<Article | null>(null);
  const [theoriques, setTheoriques] = useState<Record<string, number> | null>(null);
  const [saisie, setSaisie] = useState("");
  const [commentaire, setCommentaire] = useState("");
  const [comptes, setComptes] = useState<Compte[]>([]);
  const [erreur, setErreur] = useState<ErreurAffichee | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const rechercheRef = useRef<HTMLInputElement>(null);
  const compteRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    api
      .listerDepots(ctrl.signal)
      .then((ds) => {
        const actifs = ds.filter((d) => d.actif);
        setDepots(actifs);
        setDepotId((actifs.find((d) => d.code === "PRINCIPAL") ?? actifs[0])?.id ?? "");
      })
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) setErreur(versErreur(e));
      });
    return () => ctrl.abort();
  }, []);

  const choisir = async (a: Article) => {
    setErreur(null);
    setArticle(null);
    setTheoriques(null);
    setSaisie("");
    if (a.type !== "STOCKE") {
      setErreur({ message: `${a.code} (${a.designation}) n'est pas un article stocké.`, details: [] });
      return;
    }
    if (a.suiviSerie) {
      setErreur({
        message: `${a.code} est suivi par numéro de série : l'inventaire se fait par une réception, une sortie ou un retour avec les numéros concernés.`,
        details: [],
      });
      return;
    }
    setArticle(a);
    try {
      const f = await api.ficheStock(a.id);
      setTheoriques(Object.fromEntries(f.parDepot.map((d) => [d.depotId, d.quantite])));
      setTimeout(() => compteRef.current?.focus(), 0);
    } catch (e) {
      setErreur(versErreur(e));
    }
  };

  const depot = depots.find((d) => d.id === depotId);
  const theorique = theoriques ? (theoriques[depotId] ?? 0) : null;
  const comptee = lireQuantite(saisie);
  const ecart = theorique != null && typeof comptee === "number" ? ecartInventaire(comptee, theorique) : null;

  async function enregistrer(e: FormEvent) {
    e.preventDefault();
    if (!article || theorique == null || !depot) return;
    if (comptee === null || comptee === "invalide") {
      setErreur({ message: "Indiquez la quantité comptée (nombre positif, 0 si l'article est absent).", details: [] });
      return;
    }
    setEnvoi(true);
    setErreur(null);
    try {
      const r = await api.inventorier({ depotId, articleId: article.id, quantiteComptee: comptee, commentaire: commentaire.trim() || null });
      setComptes((c) => [{ code: article.code, designation: article.designation, depot: depot.code, theorique, comptee, ecart: r.ecart }, ...c]);
      setArticle(null);
      setTheoriques(null);
      setSaisie("");
      setCommentaire("");
      rechercheRef.current?.focus();
    } catch (err) {
      setErreur(versErreur(err));
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <section className="operation-stock">
      <p className="fil">
        <Link to="/stock">← Stock</Link>
      </p>
      <div className="titre-page">
        <h1>Inventaire</h1>
      </div>
      <p className="discret">
        Comptez un article, saisissez la quantité trouvée : l'écart avec le stock théorique est enregistré. Les articles suivis par numéro de série se corrigent par
        réception, sortie ou retour.
      </p>

      <form className="formulaire" onSubmit={enregistrer}>
        <fieldset>
          <legend>Comptage</legend>
          <div className="grille">
            <Champ libelle="Dépôt" requis>
              {(id) => (
                <select id={id} value={depotId} onChange={(e) => setDepotId(e.target.value)}>
                  {depots.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code} — {d.libelle}
                    </option>
                  ))}
                </select>
              )}
            </Champ>
          </div>
          <div className="inventaire-recherche">
            <RechercheCatalogue champ={rechercheRef} stock libelle="Article compté" onArticle={(a) => void choisir(a)} />
          </div>

          {article && (
            <div className="inventaire-article">
              <p>
                <span className="mono">{article.code}</span> <strong>{article.designation}</strong>
              </p>
              <div className="grille">
                <Champ libelle="Quantité comptée" requis aide={comptee === "invalide" ? "Nombre positif, 3 décimales au plus." : null} aideErreur>
                  {(id, idAide) => (
                    <input
                      id={id}
                      ref={compteRef}
                      inputMode="decimal"
                      value={saisie}
                      aria-invalid={comptee === "invalide" || undefined}
                      aria-describedby={idAide}
                      onChange={(e) => setSaisie(e.target.value)}
                    />
                  )}
                </Champ>
                <Champ libelle="Commentaire">
                  {(id) => <input id={id} value={commentaire} maxLength={500} placeholder="Facultatif" onChange={(e) => setCommentaire(e.target.value)} />}
                </Champ>
              </div>
              <dl className="apercu-prix apercu-inventaire" aria-live="polite">
                <div>
                  <dt>Théorique ({depot?.code})</dt>
                  <dd>{theorique == null ? "…" : quantite(theorique)}</dd>
                </div>
                <div>
                  <dt>Compté</dt>
                  <dd>{typeof comptee === "number" ? quantite(comptee) : "—"}</dd>
                </div>
                <div className={ecart ? (ecart < 0 ? "ecart-negatif" : "ecart-positif") : undefined}>
                  <dt>Écart</dt>
                  <dd>{ecart == null ? "—" : quantiteSignee(ecart)}</dd>
                </div>
              </dl>
              <div className="actions pied">
                <button type="submit" className="bouton principal" disabled={envoi || ecart == null}>
                  {envoi ? "Enregistrement…" : ecart == null ? "Saisissez la quantité comptée" : ecart === 0 ? "Confirmer (aucun écart)" : `Enregistrer l'écart (${quantiteSignee(ecart)})`}
                </button>
                <button
                  type="button"
                  className="bouton"
                  onClick={() => {
                    setArticle(null);
                    rechercheRef.current?.focus();
                  }}
                >
                  Annuler
                </button>
              </div>
            </div>
          )}
        </fieldset>
      </form>

      <AlerteErreur erreur={erreur} />

      {comptes.length > 0 && (
        <section>
          <h2>Comptés pendant cette session</h2>
          <div className="table-defilante">
            <table className="table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Désignation</th>
                  <th>Dépôt</th>
                  <th className="nombre">Théorique</th>
                  <th className="nombre">Compté</th>
                  <th className="nombre">Écart</th>
                </tr>
              </thead>
              <tbody>
                {comptes.map((c, i) => (
                  <tr key={i}>
                    <td className="mono">{c.code}</td>
                    <td>{c.designation}</td>
                    <td className="mono">{c.depot}</td>
                    <td className="nombre">{quantite(c.theorique)}</td>
                    <td className="nombre">{quantite(c.comptee)}</td>
                    <td className={`nombre${c.ecart < 0 ? " negatif" : ""}`}>{c.ecart === 0 ? "Aucun" : quantiteSignee(c.ecart)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </section>
  );
}
