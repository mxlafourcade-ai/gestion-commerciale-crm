import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { api, ErreurApi, messageErreur } from "../api";
import { Champ } from "../composants/Champ";
import { FormulaireArticle } from "../composants/FormulaireArticle";
import type { Article, Famille, FournisseurResume } from "../types";
import { ARTICLE_VIDE, depuisArticle, LIBELLES_TYPE } from "../utils/articles";
import { euros, lireNombre } from "../utils/prix";
import { usePeut } from "../composants/Session";

/** La clé force un formulaire neuf quand on passe d'une fiche à une autre. */
export function FicheArticle() {
  const { id } = useParams();
  return <PageArticle key={id ?? "nouveau"} id={id} />;
}

function PageArticle({ id }: { id?: string }) {
  const navigate = useNavigate();
  const location = useLocation();
  const creation = !id;
  const [familles, setFamilles] = useState<Famille[] | null>(null);
  const [article, setArticle] = useState<Article | null>(null);
  const [erreurChargement, setErreurChargement] = useState<string | null>(null);
  const [succes, setSucces] = useState<string | null>((location.state as { succes?: string } | null)?.succes ?? null);

  useEffect(() => {
    const ctrl = new AbortController();
    Promise.all([api.listerFamilles(ctrl.signal), id ? api.lireArticle(id, ctrl.signal) : Promise.resolve(null)])
      .then(([f, a]) => {
        setFamilles(f);
        setArticle(a);
      })
      .catch((e: unknown) => {
        if (ctrl.signal.aborted) return;
        setErreurChargement(e instanceof ErreurApi && (e.statut === 400 || e.statut === 404) ? "Article introuvable." : messageErreur(e));
      });
    return () => ctrl.abort();
  }, [id]);

  const recharger = () => {
    if (id) api.lireArticle(id).then(setArticle, () => undefined);
  };

  if (erreurChargement)
    return (
      <section>
        <p className="alerte erreur" role="alert">
          {erreurChargement}
        </p>
        <Link to="/articles">Retour à la liste</Link>
      </section>
    );
  if (!familles || (!creation && !article)) return <p className="discret">Chargement…</p>;

  return (
    <section>
      <p className="fil">
        <Link to="/articles">← Articles</Link>
      </p>
      <div className="titre-page">
        <h1>
          {creation ? "Nouvel article" : article!.designation}
          {article && <span className="discret mono">{article.code}</span>}
          {article?.origine === "IA" && (
            <span className="badge ia" title="Fiche préparée avec l'assistant IA">
              IA
            </span>
          )}
          {article && !article.actif && <span className="badge neutre">Inactif</span>}
        </h1>
        {creation && (
          <div className="actions">
            <Link to="/articles/assistant" className="bouton">
              Créer avec l'IA
            </Link>
          </div>
        )}
      </div>
      {article && <p className="discret">{LIBELLES_TYPE[article.type]}{article.famille ? ` · ${article.famille.libelle}` : ""}</p>}
      {succes && (
        <p className="alerte succes" role="status">
          {succes}
        </p>
      )}

      <FormulaireArticle
        id={id}
        initial={article ? depuisArticle(article) : ARTICLE_VIDE}
        familles={familles}
        onEnregistre={(a) => {
          setSucces(null);
          if (creation) navigate(`/articles/${a.id}`, { replace: true, state: { succes: `Article ${a.code} créé.` } });
          else setArticle((avant) => ({ ...a, famille: familles.find((f) => f.id === a.familleId) ?? null, fournisseurs: avant?.fournisseurs }));
        }}
      />

      {article && <Fournisseurs article={article} onLie={recharger} />}
    </section>
  );
}

function Fournisseurs({ article, onLie }: { article: Article; onLie: () => void }) {
  const peutModifier = usePeut("catalogue");
  const liens = article.fournisseurs ?? [];
  const [fournisseurs, setFournisseurs] = useState<FournisseurResume[] | null>(null);
  const [erreurListe, setErreurListe] = useState<string | null>(null);
  const [fournisseurId, setFournisseurId] = useState("");
  const [reference, setReference] = useState("");
  const [prix, setPrix] = useState("");
  const [delai, setDelai] = useState("");
  const [principal, setPrincipal] = useState(liens.length === 0);
  const [erreur, setErreur] = useState<{ message: string; details: string[] } | null>(null);
  const [envoi, setEnvoi] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    api
      .listerFournisseurs(ctrl.signal)
      .then(setFournisseurs)
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) setErreurListe(messageErreur(e));
      });
    return () => ctrl.abort();
  }, []);

  const disponibles = (fournisseurs ?? []).filter((f) => !liens.some((l) => l.fournisseurId === f.id));

  async function lier(e: FormEvent) {
    e.preventDefault();
    setErreur(null);
    const prixAchat = lireNombre(prix, 4);
    const delaiJours = delai.trim() === "" ? null : /^\d+$/.test(delai.trim()) ? Number(delai.trim()) : NaN;
    if (!fournisseurId) return setErreur({ message: "Choisissez un fournisseur.", details: [] });
    if (prixAchat === "invalide") return setErreur({ message: "Prix d'achat invalide (4 décimales au plus).", details: [] });
    if (Number.isNaN(delaiJours) || (delaiJours ?? 0) > 365) return setErreur({ message: "Délai invalide : nombre de jours entre 0 et 365.", details: [] });
    setEnvoi(true);
    try {
      await api.lierFournisseur(article.id, { fournisseurId, referenceFournisseur: reference.trim() || null, prixAchatHT: prixAchat, delaiJours, principal });
      setFournisseurId("");
      setReference("");
      setPrix("");
      setDelai("");
      setPrincipal(false);
      onLie();
    } catch (err) {
      const message = err instanceof ErreurApi && err.statut === 409 ? "Ce fournisseur est déjà lié à cet article." : messageErreur(err);
      setErreur({ message, details: err instanceof ErreurApi ? err.details : [] });
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <section className="bloc">
      <h2>Fournisseurs</h2>
      {liens.length === 0 ? (
        <p className="discret">Aucun fournisseur lié à cet article.</p>
      ) : (
        <div className="table-defilante">
          <table className="table">
            <thead>
              <tr>
                <th>Fournisseur</th>
                <th>Référence fournisseur</th>
                <th className="nombre">Prix d'achat HT</th>
                <th className="nombre">Délai</th>
              </tr>
            </thead>
            <tbody>
              {liens.map((l) => (
                <tr key={l.id}>
                  <td>
                    {l.fournisseur ? <Link to={`/clients/${l.fournisseur.id}`}>{l.fournisseur.raisonSociale}</Link> : "—"}
                    {l.principal && <span className="badge">Principal</span>}
                  </td>
                  <td className="mono">{l.referenceFournisseur ?? "—"}</td>
                  <td className="nombre">{euros(l.prixAchatHT, true)}</td>
                  <td className="nombre">{l.delaiJours == null ? "—" : `${l.delaiJours} j`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h3>Lier un fournisseur</h3>
      {erreurListe && (
        <p className="alerte erreur" role="alert">
          {erreurListe}
        </p>
      )}
      {!peutModifier ? null : fournisseurs && fournisseurs.length === 0 ? (
        <p className="discret">
          Aucun fournisseur enregistré. Les fournisseurs se créent dans <Link to="/clients/nouveau">Clients</Link>, avec le type « Fournisseur ».
        </p>
      ) : fournisseurs && disponibles.length === 0 ? (
        <p className="discret">Tous les fournisseurs enregistrés sont déjà liés à cet article.</p>
      ) : (
        fournisseurs && (
          <form onSubmit={lier} className="formulaire" noValidate>
            <div className="grille">
              <Champ libelle="Fournisseur" requis>
                {(idc) => (
                  <select id={idc} value={fournisseurId} onChange={(e) => setFournisseurId(e.target.value)}>
                    <option value="">— Choisir —</option>
                    {disponibles.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.raisonSociale} ({f.code})
                      </option>
                    ))}
                  </select>
                )}
              </Champ>
              <Champ libelle="Référence fournisseur">{(idc) => <input id={idc} value={reference} onChange={(e) => setReference(e.target.value)} maxLength={80} autoComplete="off" />}</Champ>
              <Champ libelle="Prix d'achat HT (€)">
                {(idc) => <input id={idc} value={prix} onChange={(e) => setPrix(e.target.value)} inputMode="decimal" placeholder="0,00" autoComplete="off" />}
              </Champ>
              <Champ libelle="Délai de livraison (jours)">
                {(idc) => <input id={idc} value={delai} onChange={(e) => setDelai(e.target.value)} inputMode="numeric" autoComplete="off" />}
              </Champ>
              <div className="champ large case">
                <label>
                  <input type="checkbox" checked={principal} onChange={(e) => setPrincipal(e.target.checked)} /> Fournisseur principal
                </label>
              </div>
            </div>
            {erreur && (
              <div className="alerte erreur" role="alert">
                <p>{erreur.message}</p>
                {erreur.details.length > 0 && (
                  <ul>
                    {erreur.details.map((d, i) => (
                      <li key={i}>{d}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            <div className="actions pied">
              <button type="submit" className="bouton" disabled={envoi}>
                {envoi ? "Enregistrement…" : "Lier ce fournisseur"}
              </button>
            </div>
          </form>
        )
      )}
    </section>
  );
}
