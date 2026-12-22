import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { api, messageErreur } from "../api";
import type { Article, Famille } from "../types";
import { euros, pourcentage } from "../utils/prix";
import { useDebounce } from "../utils/useDebounce";
import { usePeut } from "../composants/Session";

export function ListeArticles() {
  const peutModifier = usePeut("catalogue");
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [saisie, setSaisie] = useState(params.get("q") ?? "");
  const q = useDebounce(saisie.trim(), 300);
  const familleId = params.get("famille") ?? "";
  const inactifs = params.get("inactifs") === "oui";
  const [familles, setFamilles] = useState<Famille[]>([]);
  const [articles, setArticles] = useState<Article[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [chargement, setChargement] = useState(true);

  // Garde les filtres dans l'URL (retour arrière depuis une fiche).
  const changerFiltres = (modifs: { q?: string; famille?: string; inactifs?: boolean }) => {
    const suivant = { q, famille: familleId, inactifs, ...modifs };
    const p: Record<string, string> = {};
    if (suivant.q) p.q = suivant.q;
    if (suivant.famille) p.famille = suivant.famille;
    if (suivant.inactifs) p.inactifs = "oui";
    setParams(p, { replace: true });
  };

  useEffect(() => {
    if ((params.get("q") ?? "") !== q) changerFiltres({ q });
    // Seule la recherche stabilisée déclenche la mise à jour de l'URL.
  }, [q]);

  useEffect(() => {
    const ctrl = new AbortController();
    api
      .listerFamilles(ctrl.signal)
      .then(setFamilles)
      .catch(() => undefined); // le filtre reste simplement vide
    return () => ctrl.abort();
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    setChargement(true);
    api
      .listerArticles({ q, familleId: familleId || undefined, inactifs }, ctrl.signal)
      .then((liste) => {
        setArticles(liste);
        setErreur(null);
      })
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) setErreur(messageErreur(e));
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setChargement(false);
      });
    return () => ctrl.abort();
  }, [q, familleId, inactifs]);

  const filtre = q || familleId || inactifs;

  return (
    <section>
      <div className="titre-page">
        <h1>Articles</h1>
        {peutModifier && (
          <div className="actions">
            <Link to="/articles/nouveau" className="bouton principal">
              Nouvel article
            </Link>
            <Link to="/articles/assistant" className="bouton">
              Créer avec l'IA
            </Link>
            <Link to="/articles/fournisseur" className="bouton">
              Depuis le site d'un fournisseur
            </Link>
          </div>
        )}
      </div>

      <div className="filtres">
        <input
          type="search"
          placeholder="Rechercher (désignation, code, marque, référence, code-barres)…"
          aria-label="Rechercher un article"
          value={saisie}
          onChange={(e) => setSaisie(e.target.value)}
        />
        <select aria-label="Filtrer par famille" value={familleId} onChange={(e) => changerFiltres({ famille: e.target.value })}>
          <option value="">Toutes les familles</option>
          {familles.map((f) => (
            <option key={f.id} value={f.id}>
              {f.code} — {f.libelle}
            </option>
          ))}
        </select>
        <label className="case-filtre">
          <input type="checkbox" checked={inactifs} onChange={(e) => changerFiltres({ inactifs: e.target.checked })} /> Afficher les inactifs
        </label>
      </div>

      {erreur && <p className="alerte erreur" role="alert">{erreur}</p>}

      {articles && (
        <>
          <p className="discret" aria-live="polite">
            {chargement
              ? "Recherche…"
              : `${articles.length} article${articles.length > 1 ? "s" : ""}${articles.length === 300 ? " (300 premiers résultats)" : ""}`}
          </p>
          {articles.length === 0 ? (
            <p className="vide">
              {filtre ? "Aucun article ne correspond à ces critères." : "Aucun article pour l'instant. Créez-en un, ou laissez l'IA préparer la fiche à partir d'une référence."}
            </p>
          ) : (
            <div className="table-defilante">
              <table className="table cliquable">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Désignation</th>
                    <th className="secondaire">Marque</th>
                    <th className="secondaire">Référence</th>
                    <th className="secondaire">Famille</th>
                    <th className="nombre secondaire">Achat HT</th>
                    <th className="nombre">Vente HT</th>
                    <th className="nombre secondaire">
                      <abbr title="Taux de marque : marge HT / prix de vente HT">Marge %</abbr>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {articles.map((a) => (
                    <tr
                      key={a.id}
                      tabIndex={0}
                      className={a.actif ? undefined : "inactif"}
                      onClick={() => navigate(`/articles/${a.id}`)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") navigate(`/articles/${a.id}`);
                      }}
                    >
                      <td className="mono">{a.code}</td>
                      <td>
                        <Link to={`/articles/${a.id}`} onClick={(e) => e.stopPropagation()}>
                          {a.designation}
                        </Link>
                        {a.origine === "IA" && (
                          <span className="badge ia" title="Fiche préparée avec l'assistant IA">
                            IA
                          </span>
                        )}
                        {!a.actif && <span className="badge neutre">Inactif</span>}
                        <span className="sous-ligne">{[a.marque, a.referenceFabricant, a.famille?.libelle].filter(Boolean).join(" · ")}</span>
                      </td>
                      <td className="secondaire">{a.marque ?? "—"}</td>
                      <td className="secondaire mono">{a.referenceFabricant ?? "—"}</td>
                      <td className="secondaire">{a.famille ? <span title={a.famille.libelle}>{a.famille.code}</span> : "—"}</td>
                      <td className="nombre secondaire">{euros(a.prixAchatHT, true)}</td>
                      <td className="nombre">{a.prixVenteHT == null ? <span className="badge alerte-badge">À fixer</span> : euros(a.prixVenteHT)}</td>
                      <td className={`nombre secondaire${a.calcul.marge != null && a.calcul.marge < 0 ? " negatif" : ""}`}>{pourcentage(a.calcul.tauxMarque)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
      {!articles && chargement && <p className="discret">Chargement…</p>}
    </section>
  );
}
