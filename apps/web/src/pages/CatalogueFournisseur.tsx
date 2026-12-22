import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { api, messageErreur } from "../api";
import { Champ } from "../composants/Champ";
import { usePeut } from "../composants/Session";
import type { EtatCatalogueFournisseur, FournisseurResume, GammeCatalogue, ImportCatalogue, LigneCatalogue } from "../types";
import { avancement, bilanCreation, codeFournisseur, enCours, gammesParDefaut, lignesParDefaut } from "../utils/catalogueFournisseur";

/** Choix du fournisseur, ou ajout d'un nouveau : première étape avant de lire son site. */
export function ChoixFournisseurCatalogue() {
  const navigate = useNavigate();
  const peutCreerFournisseur = usePeut("clients");
  const [fournisseurs, setFournisseurs] = useState<FournisseurResume[] | null>(null);
  const [nom, setNom] = useState("");
  const [site, setSite] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    const c = new AbortController();
    api.listerFournisseurs(c.signal).then(setFournisseurs, (e: unknown) => !c.signal.aborted && setErreur(messageErreur(e)));
    return () => c.abort();
  }, []);

  async function ajouter(e: FormEvent) {
    e.preventDefault();
    setEnvoi(true);
    setErreur(null);
    try {
      const f = await api.creerClient({
        code: codeFournisseur(nom, fournisseurs?.map((x) => x.code)), type: "FOURNISSEUR", raisonSociale: nom.trim(), siteWeb: site.trim(),
        siren: null, tvaIntracom: null, intraGroupe: false, adresse: null, codePostal: null, ville: null, pays: "France", telephone: null,
        emailFacturation: null, conditionsPaiement: null, grilleTarifaire: null, compteComptable: null,
      });
      try {
        await api.chercherGammes(f.id, site.trim());
      } catch {
        // Le fournisseur est créé : sa page affiche l'état et permet de relancer la recherche.
      }
      navigate(`/articles/fournisseur/${f.id}`);
    } catch (err) {
      setErreur(messageErreur(err));
      setEnvoi(false);
    }
  }

  return (
    <section>
      <p className="fil">
        <Link to="/articles">← Articles</Link>
      </p>
      <div className="titre-page">
        <h1>Créer les articles d'un fournisseur</h1>
      </div>
      <p className="discret">L'assistant lit le site du fournisseur, vous montre ses gammes puis ses articles, et vous créez en une fois ceux que vous voulez.</p>
      {erreur && <p className="alerte erreur" role="alert">{erreur}</p>}

      {peutCreerFournisseur && (
        <form onSubmit={ajouter} className="formulaire">
          <fieldset>
            <legend>Nouveau fournisseur</legend>
            <div className="grille">
              <Champ libelle="Nom" requis>
                {(id) => <input id={id} value={nom} onChange={(e) => setNom(e.target.value)} required maxLength={200} placeholder="ex. Dell" autoComplete="off" />}
              </Champ>
              <Champ libelle="Site internet" requis aide="Donnez la version française du site si elle existe.">
                {(id, aide) => <input id={id} value={site} onChange={(e) => setSite(e.target.value)} required maxLength={500} placeholder="ex. www.dell.com/fr-fr" inputMode="url" aria-describedby={aide} autoComplete="off" />}
              </Champ>
            </div>
            <div className="actions pied">
              <button type="submit" className="bouton principal" disabled={envoi || !fournisseurs}>
                {envoi ? "Ajout…" : "Ajouter et lire son site"}
              </button>
            </div>
          </fieldset>
        </form>
      )}

      <section className="bloc">
        <h2>Fournisseurs déjà enregistrés</h2>
        {!fournisseurs ? (
          <p className="discret">Chargement…</p>
        ) : fournisseurs.length === 0 ? (
          <p className="discret">Aucun fournisseur pour l'instant.</p>
        ) : (
          <ul className="liste-fournisseurs">
            {fournisseurs.map((f) => (
              <li key={f.id}>
                <Link to={`/articles/fournisseur/${f.id}`}>{f.raisonSociale}</Link> <span className="discret mono">{f.code}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </section>
  );
}

export function PageCatalogueFournisseur() {
  const { id = "" } = useParams();
  return <CatalogueFournisseur key={id} id={id} />;
}

function CatalogueFournisseur({ id }: { id: string }) {
  const [etat, setEtat] = useState<EtatCatalogueFournisseur | null>(null);
  const [site, setSite] = useState<string | null>(null); // null : pas encore modifié, on montre celui de la fiche
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);

  const charger = useCallback(
    async (signal?: AbortSignal) => {
      try {
        setEtat(await api.lireCatalogueFournisseur(id, signal));
      } catch (e) {
        if (!signal?.aborted) setErreur(messageErreur(e));
      }
    },
    [id],
  );

  useEffect(() => {
    const c = new AbortController();
    void charger(c.signal);
    return () => c.abort();
  }, [charger]);

  const imp = etat?.import ?? null;
  const actif = enCours(imp);
  useEffect(() => {
    if (!actif) return;
    const c = new AbortController();
    const t = setInterval(() => void charger(c.signal), 3000);
    return () => {
      clearInterval(t);
      c.abort();
    };
  }, [actif, charger]);

  async function agir(action: () => Promise<unknown>) {
    setEnvoi(true);
    setErreur(null);
    try {
      await action();
      await charger();
    } catch (e) {
      setErreur(messageErreur(e));
    } finally {
      setEnvoi(false);
    }
  }

  if (!etat) return erreur ? <p className="alerte erreur" role="alert">{erreur}</p> : <p className="discret">Chargement…</p>;
  const adresse = site ?? etat.fournisseur.siteWeb ?? "";

  return (
    <section>
      <p className="fil">
        <Link to="/articles/fournisseur">← Fournisseurs</Link>
      </p>
      <div className="titre-page">
        <h1>Articles de {etat.fournisseur.raisonSociale}</h1>
        <div className="actions">
          <Link to={`/clients/${etat.fournisseur.id}`} className="bouton">Fiche du fournisseur</Link>
        </div>
      </div>
      {erreur && <p className="alerte erreur" role="alert">{erreur}</p>}

      {!actif && (
        <form
          className="formulaire"
          onSubmit={(e) => {
            e.preventDefault();
            void agir(() => api.chercherGammes(id, adresse));
          }}
        >
          <fieldset>
            <legend>Site du fournisseur</legend>
            <Champ libelle="Adresse" requis aide={imp?.gammes.length ? "Relancer la recherche repart d'une liste neuve. Les articles déjà créés ne changent pas." : "Donnez la version française du site si elle existe."}>
              {(idc, aide) => <input id={idc} value={adresse} onChange={(e) => setSite(e.target.value)} required maxLength={500} placeholder="ex. www.dell.com/fr-fr" inputMode="url" aria-describedby={aide} />}
            </Champ>
            <div className="actions pied">
              <button type="submit" className={`bouton${imp?.gammes.length ? "" : " principal"}`} disabled={envoi}>
                {imp ? "Relancer la recherche des gammes" : "Chercher les gammes"}
              </button>
            </div>
          </fieldset>
        </form>
      )}

      {imp?.statut === "ECHEC" && <p className="alerte erreur" role="alert">{imp.erreur}</p>}

      {imp && actif && (
        <div className="bloc" role="status">
          <p className="attente">
            <span className="roue" aria-hidden="true" />
            {imp.statut === "RECHERCHE_GAMMES" ? `L'assistant parcourt ${imp.domaine} pour trouver les gammes…` : `Lecture en cours : ${avancement(imp.gammes)}.`}
          </p>
          <p className="discret">Cela prend plusieurs minutes. Vous pouvez quitter cette page : la lecture continue sur le serveur.</p>
          <div className="actions">
            <button type="button" className="bouton" disabled={envoi} onClick={() => void agir(() => api.arreterCatalogue(imp.id))}>
              Arrêter
            </button>
          </div>
        </div>
      )}

      {imp && imp.gammes.length > 0 && <Gammes key={`${imp.id}-${imp.statut}`} imp={imp} envoi={envoi} onLire={(ids) => void agir(() => api.lireGammes(imp.id, ids))} />}
      {imp && <Lignes key={imp.id} imp={imp} />}
    </section>
  );
}

const STATUTS_GAMME: Record<GammeCatalogue["statut"], string> = { NON_LUE: "Pas encore lue", A_LIRE: "En attente", EN_COURS: "Lecture…", LUE: "Lue", ECHEC: "Échec" };

function Gammes({ imp, envoi, onLire }: { imp: ImportCatalogue; envoi: boolean; onLire: (ids: string[]) => void }) {
  const [choix, setChoix] = useState(() => new Set(gammesParDefaut(imp.gammes)));
  const actif = enCours(imp);
  const toutes = choix.size === imp.gammes.length;
  return (
    <section className="bloc">
      <h2>Gammes du site</h2>
      {imp.remarque && <p className="alerte avertissement">{imp.remarque}</p>}
      <div className="table-defilante">
        <table className="table">
          <thead>
            <tr>
              <th>
                <input type="checkbox" aria-label="Toutes les gammes" checked={toutes} disabled={actif} onChange={() => setChoix(toutes ? new Set() : new Set(imp.gammes.map((g) => g.id)))} />
              </th>
              <th>Gamme</th>
              <th>Famille</th>
              <th>État</th>
              <th className="nombre">Articles</th>
            </tr>
          </thead>
          <tbody>
            {imp.gammes.map((g) => (
              <tr key={g.id}>
                <td>
                  <input type="checkbox" aria-label={g.libelle} checked={choix.has(g.id)} disabled={actif} onChange={() => setChoix(basculer(choix, g.id))} />
                </td>
                <td>{g.libelle}</td>
                <td>{g.familleCode ?? "—"}</td>
                <td>
                  {STATUTS_GAMME[g.statut]}
                  {g.statut === "LUE" && !g.complete && <span className="discret"> (peut-être incomplète, à relire)</span>}
                  {g.erreur && <span className="discret"> : {g.erreur}</span>}
                </td>
                <td className="nombre">{g.nbLignes || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!actif && (
        <>
          <div className="actions pied">
            <button type="button" className="bouton principal" disabled={envoi || !choix.size} onClick={() => onLire([...choix])}>
              Lire {choix.size > 1 ? `les ${choix.size} gammes cochées` : "la gamme cochée"}
            </button>
          </div>
          <p className="discret">Chaque gamme lue consomme du crédit de l'assistant IA. Décochez celles que vous ne vendez pas.</p>
        </>
      )}
    </section>
  );
}

function basculer(choix: Set<string>, id: string): Set<string> {
  const s = new Set(choix);
  if (!s.delete(id)) s.add(id);
  return s;
}

function Lignes({ imp }: { imp: ImportCatalogue }) {
  const [lignes, setLignes] = useState<LigneCatalogue[]>([]);
  const [choix, setChoix] = useState(new Set<string>());
  const [filtre, setFiltre] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const connues = useRef(new Set<string>());
  const total = imp.gammes.reduce((s, g) => s + g.nbLignes, 0);

  const charger = useCallback(async () => {
    const recues = await api.listerLignesCatalogue(imp.id);
    // Les nouvelles lignes sont cochées d'office ; les choix déjà faits sont gardés.
    const nouvelles = lignesParDefaut(recues.filter((l) => !connues.current.has(l.id)));
    connues.current = new Set(recues.map((l) => l.id));
    const creables = new Set(recues.filter((l) => l.statut === "PROPOSEE").map((l) => l.id));
    setLignes(recues);
    setChoix((c) => new Set([...c, ...nouvelles].filter((x) => creables.has(x))));
  }, [imp.id]);

  useEffect(() => {
    if (total) charger().catch((e: unknown) => setErreur(messageErreur(e)));
  }, [total, charger]);

  const visibles = useMemo(() => {
    const f = filtre.trim().toLowerCase();
    return f ? lignes.filter((l) => `${l.designation} ${l.referenceFabricant} ${l.familleCode ?? ""}`.toLowerCase().includes(f)) : lignes;
  }, [lignes, filtre]);
  const cochables = visibles.filter((l) => l.statut === "PROPOSEE");
  const tousCoches = cochables.length > 0 && cochables.every((l) => choix.has(l.id));
  const douteuses = lignes.filter((l) => l.statut === "PROPOSEE" && !l.fiable).length;
  if (!lignes.length) return erreur ? <p className="alerte erreur" role="alert">{erreur}</p> : null;

  async function creer() {
    setEnvoi(true);
    setErreur(null);
    setMessage(null);
    try {
      setMessage(bilanCreation(await api.creerArticlesCatalogue(imp.id, [...choix])));
    } catch (e) {
      setErreur(messageErreur(e));
    }
    // Relu aussi après une erreur : une partie des articles a pu être créée.
    await charger().catch((e: unknown) => setErreur(messageErreur(e)));
    setEnvoi(false);
  }

  return (
    <section className="bloc">
      <h2>Articles trouvés</h2>
      <p className="discret">
        Les prix ne sont pas repris du site : le prix d'achat et le prix de vente restent à fixer sur chaque fiche.
        {douteuses > 0 && ` ${douteuses} article${douteuses > 1 ? "s ont" : " a"} une référence non retrouvée mot pour mot sur le site : à vérifier avant de cocher.`}
      </p>
      <div className="filtres">
        <input type="search" placeholder="Filtrer (désignation, référence, famille)…" aria-label="Filtrer les articles trouvés" value={filtre} onChange={(e) => setFiltre(e.target.value)} />
      </div>
      <div className="table-defilante table-haute">
        <table className="table">
          <thead>
            <tr>
              <th>
                <input
                  type="checkbox"
                  aria-label="Tous les articles affichés"
                  checked={tousCoches}
                  disabled={!cochables.length}
                  onChange={() => {
                    const s = new Set(choix);
                    for (const l of cochables) if (tousCoches) s.delete(l.id); else s.add(l.id);
                    setChoix(s);
                  }}
                />
              </th>
              <th>Désignation</th>
              <th>Référence</th>
              <th>Famille</th>
              <th>État</th>
            </tr>
          </thead>
          <tbody>
            {visibles.map((l) => (
              <tr key={l.id}>
                <td>
                  <input type="checkbox" aria-label={l.designation} checked={choix.has(l.id)} disabled={l.statut !== "PROPOSEE"} onChange={() => setChoix(basculer(choix, l.id))} />
                </td>
                <td>
                  {l.designation}
                  {l.urlSource && (
                    <>
                      {" "}
                      <a href={l.urlSource} target="_blank" rel="noopener noreferrer" className="discret" aria-label={`Voir ${l.designation} sur le site`}>
                        voir
                      </a>
                    </>
                  )}
                </td>
                <td className="mono">{l.referenceFabricant}</td>
                <td>{l.familleCode ?? "—"}</td>
                <td>
                  {l.statut !== "PROPOSEE" ? (
                    <Link to={`/articles/${l.articleId}`}>{l.statut === "CREEE" ? "Créé" : "Rattaché"}{l.article && ` (${l.article.code})`}</Link>
                  ) : l.article ? (
                    <Link to={`/articles/${l.article.id}`}>Déjà au catalogue ({l.article.code})</Link>
                  ) : l.fiable ? (
                    "À créer"
                  ) : (
                    <span className="badge confiance-faible">Référence à vérifier</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {erreur && <p className="alerte erreur" role="alert">{erreur}</p>}
      {message && (
        <p className="alerte succes" role="status">
          {message} <Link to="/articles">Voir le catalogue</Link>
        </p>
      )}
      <div className="actions pied">
        <button type="button" className="bouton principal" disabled={envoi || !choix.size} onClick={() => void creer()}>
          {envoi ? "Création…" : `Créer ${choix.size > 1 ? `les ${choix.size} articles cochés` : "l'article coché"}`}
        </button>
      </div>
    </section>
  );
}
