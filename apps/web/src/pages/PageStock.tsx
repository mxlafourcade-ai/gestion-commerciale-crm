import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import { api, ErreurApi, messageErreur } from "../api";
import type { Depot, LigneEtatStock } from "../types";
import { AlerteErreur, versErreur, type ErreurAffichee } from "../composants/AlerteErreur";
import { Champ } from "../composants/Champ";
import { euros } from "../utils/prix";
import { quantite } from "../utils/stock";
import { useDebounce } from "../utils/useDebounce";
import { usePeut } from "../composants/Session";

/** État du stock : quantités par dépôt, réservé sur les commandes en cours, disponible, valeur au coût moyen. */
export function PageStock() {
  const peutStock = usePeut("stock");
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const [saisie, setSaisie] = useState(params.get("q") ?? "");
  const q = useDebounce(saisie.trim(), 300);
  const depotId = params.get("depot") ?? "";
  const alertes = params.get("alertes") === "oui";
  const [depots, setDepots] = useState<Depot[]>([]);
  const [lignes, setLignes] = useState<LigneEtatStock[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [chargement, setChargement] = useState(true);
  const [rechargement, setRechargement] = useState(0);
  const succes = (location.state as { succes?: string } | null)?.succes ?? null;

  const changerFiltres = (modifs: { q?: string; depot?: string; alertes?: boolean }) => {
    const s = { q, depot: depotId, alertes, ...modifs };
    const p: Record<string, string> = {};
    if (s.q) p.q = s.q;
    if (s.depot) p.depot = s.depot;
    if (s.alertes) p.alertes = "oui";
    setParams(p, { replace: true, state: location.state });
  };

  useEffect(() => {
    if ((params.get("q") ?? "") !== q) changerFiltres({ q });
  }, [q]);

  useEffect(() => {
    const ctrl = new AbortController();
    api
      .listerDepots(ctrl.signal)
      .then(setDepots)
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) setErreur(messageErreur(e));
      });
    return () => ctrl.abort();
  }, [rechargement]);

  useEffect(() => {
    const ctrl = new AbortController();
    setChargement(true);
    api
      .etatStock({ q, depotId: depotId || undefined, alertes }, ctrl.signal)
      .then((l) => {
        setLignes(l);
        setErreur(null);
      })
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) setErreur(messageErreur(e));
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setChargement(false);
      });
    return () => ctrl.abort();
  }, [q, depotId, alertes, rechargement]);

  const colonnesDepots = depotId ? depots.filter((d) => d.id === depotId) : depots;
  const valeurTotale = (lignes ?? []).reduce((s, l) => s + (l.valeur ?? 0), 0);
  const sansValeur = (lignes ?? []).filter((l) => l.valeur == null && l.enStock !== 0).length;
  const ouvrir = (id: string) => navigate(`/stock/articles/${id}`);

  return (
    <section>
      <div className="titre-page">
        <h1>Stock</h1>
        <div className="actions">
          {peutStock && (
            <>
              <Link to="/stock/reception" className="bouton principal">
                Réception
              </Link>
              <Link to="/stock/sortie" className="bouton">
                Sortie
              </Link>
              <Link to="/stock/retour" className="bouton">
                Retour client
              </Link>
              <Link to="/stock/transfert" className="bouton">
                Transfert
              </Link>
              <Link to="/stock/inventaire" className="bouton">
                Inventaire
              </Link>
            </>
          )}
          <Link to="/stock/series" className="bouton">
            Numéros de série
          </Link>
        </div>
      </div>

      {succes && <p className="alerte succes" role="status">{succes}</p>}

      <div className="filtres filtres-stock">
        <input type="search" placeholder="Rechercher (code, désignation, référence fabricant)…" aria-label="Rechercher un article en stock" value={saisie} onChange={(e) => setSaisie(e.target.value)} />
        <select aria-label="Filtrer par dépôt" value={depotId} onChange={(e) => changerFiltres({ depot: e.target.value })}>
          <option value="">Tous les dépôts</option>
          {depots.map((d) => (
            <option key={d.id} value={d.id}>
              {d.code} — {d.libelle}
            </option>
          ))}
        </select>
        <label className="case-filtre" title="Articles dont le disponible est négatif : il faut en commander chez le fournisseur.">
          <input type="checkbox" checked={alertes} onChange={(e) => changerFiltres({ alertes: e.target.checked })} />À commander
        </label>
      </div>

      {erreur && <p className="alerte erreur" role="alert">{erreur}</p>}

      {lignes && (
        <>
          <p className="discret" aria-live="polite">
            {chargement ? "Recherche…" : `${lignes.length} article${lignes.length > 1 ? "s" : ""} stocké${lignes.length > 1 ? "s" : ""}${lignes.length === 500 ? " (500 premiers)" : ""}`}
            {depotId && " · quantités du dépôt choisi, réservé toutes commandes confondues"}
          </p>
          {lignes.length === 0 ? (
            <p className="vide">
              {alertes
                ? "Rien à commander : aucun article n'a un disponible négatif."
                : q
                  ? "Aucun article stocké ne correspond à cette recherche."
                  : "Aucun article stocké. Les articles de type « Stocké » du catalogue apparaissent ici ; commencez par une réception."}
            </p>
          ) : (
            <div className="table-defilante">
              <table className="table cliquable table-stock">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Désignation</th>
                    {colonnesDepots.map((d) => (
                      <th key={d.id} className="nombre secondaire" title={d.libelle}>
                        {d.code}
                      </th>
                    ))}
                    <th className="nombre">En stock</th>
                    <th className="nombre">
                      <abbr title="Reste à préparer sur les commandes en cours">Réservé</abbr>
                    </th>
                    <th className="nombre">
                      <abbr title="En stock − réservé. Négatif : à commander.">Disponible</abbr>
                    </th>
                    <th className="nombre secondaire">
                      <abbr title="Coût d'achat moyen pondéré des réceptions">Coût moyen</abbr>
                    </th>
                    <th className="nombre">Valeur</th>
                  </tr>
                </thead>
                <tbody>
                  {lignes.map((l) => (
                    <tr
                      key={l.id}
                      tabIndex={0}
                      className={l.actif ? undefined : "inactif"}
                      onClick={() => ouvrir(l.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") ouvrir(l.id);
                      }}
                    >
                      <td className="mono">
                        <Link to={`/stock/articles/${l.id}`} onClick={(e) => e.stopPropagation()}>
                          {l.code}
                        </Link>
                      </td>
                      <td>
                        {l.designation}
                        {l.suiviSerie && <span className="badge neutre" title="Suivi par numéro de série">N° série</span>}
                        {!l.actif && <span className="badge neutre">Inactif</span>}
                      </td>
                      {colonnesDepots.map((d) => (
                        <td key={d.id} className="nombre secondaire">
                          {l.parDepot[d.code] ? quantite(l.parDepot[d.code]) : <span className="discret">0</span>}
                        </td>
                      ))}
                      <td className="nombre">
                        <strong>{quantite(l.enStock)}</strong>
                      </td>
                      <td className="nombre">{l.reserve ? quantite(l.reserve) : <span className="discret">0</span>}</td>
                      <td className={`nombre${l.disponible < 0 ? " negatif fort" : ""}`}>
                        {quantite(l.disponible)}
                        {l.disponible < 0 && <span className="visuellement-cache"> (à commander)</span>}
                      </td>
                      <td className="nombre secondaire">{euros(l.coutMoyen, true)}</td>
                      <td className="nombre">{euros(l.valeur)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <th scope="row" colSpan={2 + colonnesDepots.length + 4} className="total-libelle">
                      Valeur du stock{depotId ? " (dépôt choisi)" : ""}
                      {sansValeur > 0 && (
                        <span className="discret">
                          {" "}
                          · {sansValeur} article{sansValeur > 1 ? "s" : ""} sans coût d'achat, non valorisé{sansValeur > 1 ? "s" : ""}
                        </span>
                      )}
                    </th>
                    <td className="nombre">
                      <strong>{euros(valeurTotale)}</strong>
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </>
      )}
      {!lignes && chargement && <p className="discret">Chargement…</p>}

      <BlocDepots depots={depots} onCree={() => setRechargement((n) => n + 1)} />
    </section>
  );
}

/** Liste des dépôts et ajout d'un nouveau site. */
function BlocDepots({ depots, onCree }: { depots: Depot[]; onCree: () => void }) {
  const peutStock = usePeut("stock");
  const [ouvert, setOuvert] = useState(false);
  const [code, setCode] = useState("");
  const [libelle, setLibelle] = useState("");
  const [erreur, setErreur] = useState<ErreurAffichee | null>(null);
  const [succes, setSucces] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);

  async function creer(e: FormEvent) {
    e.preventDefault();
    setErreur(null);
    setSucces(null);
    if (!code.trim() || !libelle.trim()) {
      setErreur({ message: "Indiquez le code et le libellé du dépôt.", details: [] });
      return;
    }
    setEnvoi(true);
    try {
      const d = await api.creerDepot({ code: code.trim(), libelle: libelle.trim() });
      setSucces(`Dépôt ${d.code} créé.`);
      setCode("");
      setLibelle("");
      onCree();
    } catch (err) {
      const doublon = err instanceof ErreurApi && err.statut === 409;
      setErreur(doublon ? { message: "Un dépôt avec ce code existe déjà.", details: [] } : versErreur(err));
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <section className="bloc bloc-depots">
      <div className="titre-bloc">
        <h2>Dépôts</h2>
        {!ouvert && peutStock && (
          <button type="button" className="bouton petit" onClick={() => setOuvert(true)}>
            Ajouter un dépôt
          </button>
        )}
      </div>
      <ul className="liste-depots">
        {depots.map((d) => (
          <li key={d.id}>
            <span className="mono">{d.code}</span> {d.libelle}
            {!d.actif && <span className="badge neutre">Inactif</span>}
          </li>
        ))}
      </ul>
      {succes && <p className="alerte succes" role="status">{succes}</p>}
      {ouvert && (
        <form className="form-depot" onSubmit={creer}>
          <Champ libelle="Code" requis aide="Court, ex. NIORT">
            {(id, idAide) => <input id={id} autoFocus value={code} maxLength={20} aria-describedby={idAide} onChange={(e) => setCode(e.target.value.toUpperCase())} />}
          </Champ>
          <Champ libelle="Libellé" requis>
            {(id) => <input id={id} value={libelle} maxLength={100} placeholder="Ex. Dépôt de Niort" onChange={(e) => setLibelle(e.target.value)} />}
          </Champ>
          <div className="actions">
            <button type="submit" className="bouton principal" disabled={envoi}>
              {envoi ? "Création…" : "Créer le dépôt"}
            </button>
            <button type="button" className="bouton" onClick={() => setOuvert(false)}>
              Fermer
            </button>
          </div>
          <AlerteErreur erreur={erreur} />
        </form>
      )}
    </section>
  );
}
