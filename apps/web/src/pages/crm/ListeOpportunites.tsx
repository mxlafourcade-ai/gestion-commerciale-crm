import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { api, messageErreur } from "../../api";
import type { EtapeOpportunite, Opportunite } from "../../types";
import { BadgeEtape, OngletsCrm } from "../../composants/Crm";
import { usePeut } from "../../composants/Session";
import { euros } from "../../utils/prix";
import { ETAPES, grouperParEtape, LIBELLES_ETAPE } from "../../utils/crm";
import { dateCourte } from "../ListePieces";

/** Liste des opportunités, filtrées par étape (ou ouvertes seulement), en liste ou en colonnes par étape. */
export function ListeOpportunites() {
  const peutVendre = usePeut("ventes");
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const etape = (params.get("etape") ?? "") as EtapeOpportunite | "" | "OUVERTES";
  const filtreEtape = params.has("etape") ? etape : "OUVERTES";
  const vue = params.get("vue") === "colonnes" ? "colonnes" : "liste";
  const [recherche, setRecherche] = useState("");
  const [liste, setListe] = useState<Opportunite[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  const changer = (modifs: { etape?: string; vue?: string }) => {
    const p: Record<string, string> = {};
    const e = modifs.etape ?? filtreEtape;
    const v = modifs.vue ?? vue;
    p.etape = e;
    if (v === "colonnes") p.vue = v;
    setParams(p, { replace: true });
  };

  useEffect(() => {
    const ctrl = new AbortController();
    setListe(null);
    const filtres = vue === "colonnes" || filtreEtape === "" ? {} : filtreEtape === "OUVERTES" ? { ouvertes: true } : { etape: filtreEtape };
    api
      .listerOpportunites(filtres, ctrl.signal)
      .then((l) => {
        setListe(l);
        setErreur(null);
      })
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) setErreur(messageErreur(e));
      });
    return () => ctrl.abort();
  }, [filtreEtape, vue]);

  const visibles = useMemo(() => {
    const q = recherche.trim().toLowerCase();
    if (!liste || !q) return liste;
    return liste.filter((o) => `${o.titre} ${o.tiers?.raisonSociale ?? ""} ${o.tiers?.code ?? ""}`.toLowerCase().includes(q));
  }, [liste, recherche]);

  const ouvrir = (o: Opportunite) => navigate(`/crm/opportunites/${o.id}`);
  const total = visibles?.reduce((s, o) => s + (o.montantEstimeHT ?? 0), 0) ?? 0;

  return (
    <section className="page-crm">
      <div className="titre-page">
        <h1>Opportunités</h1>
        {peutVendre && (
          <div className="actions">
            <Link to="/crm/opportunites/nouvelle" className="bouton principal">
              Nouvelle opportunité
            </Link>
          </div>
        )}
      </div>
      <OngletsCrm />

      <div className="filtres filtres-opportunites">
        <input type="search" placeholder="Rechercher (titre, client)…" aria-label="Rechercher une opportunité" value={recherche} onChange={(e) => setRecherche(e.target.value)} />
        {vue === "liste" && (
          <select aria-label="Filtrer par étape" value={filtreEtape} onChange={(e) => changer({ etape: e.target.value })}>
            <option value="OUVERTES">En cours (non gagnées ni perdues)</option>
            <option value="">Toutes les étapes</option>
            {ETAPES.map((e) => (
              <option key={e} value={e}>
                {LIBELLES_ETAPE[e]}
              </option>
            ))}
          </select>
        )}
        <div className="bascule-vue" role="group" aria-label="Affichage">
          <button type="button" className={`bouton petit${vue === "liste" ? " actif" : ""}`} aria-pressed={vue === "liste"} onClick={() => changer({ vue: "liste" })}>
            Liste
          </button>
          <button type="button" className={`bouton petit${vue === "colonnes" ? " actif" : ""}`} aria-pressed={vue === "colonnes"} onClick={() => changer({ vue: "colonnes" })}>
            Colonnes par étape
          </button>
        </div>
      </div>

      {erreur && <p className="alerte erreur" role="alert">{erreur}</p>}
      {!visibles && !erreur && <p className="discret">Chargement…</p>}

      {visibles && vue === "liste" && (
        <>
          <p className="discret" aria-live="polite">
            {visibles.length} opportunité{visibles.length > 1 ? "s" : ""} · {euros(total)} HT estimés
          </p>
          {visibles.length === 0 ? (
            <p className="vide">{peutVendre ? "Aucune opportunité ici. Cliquez sur « Nouvelle opportunité » pour en créer une." : "Aucune opportunité ici."}</p>
          ) : (
            <div className="table-defilante">
              <table className="table cliquable">
                <thead>
                  <tr>
                    <th>Opportunité</th>
                    <th>Client</th>
                    <th>Étape</th>
                    <th className="nombre">Montant estimé HT</th>
                    <th className="secondaire">Clôture prévue</th>
                    <th className="secondaire">Commercial</th>
                  </tr>
                </thead>
                <tbody>
                  {visibles.map((o) => (
                    <tr key={o.id} tabIndex={0} onClick={() => ouvrir(o)} onKeyDown={(e) => e.key === "Enter" && ouvrir(o)}>
                      <td>
                        <Link to={`/crm/opportunites/${o.id}`} onClick={(e) => e.stopPropagation()}>
                          {o.titre}
                        </Link>
                        {o._count && (
                          <span className="sous-ligne-visible discret">
                            {o._count.activites} activité{o._count.activites > 1 ? "s" : ""} · {o._count.devis} devis
                          </span>
                        )}
                      </td>
                      <td>{o.tiers?.raisonSociale}</td>
                      <td>
                        <BadgeEtape etape={o.etape} />
                      </td>
                      <td className="nombre">{euros(o.montantEstimeHT)}</td>
                      <td className="secondaire">{dateCourte(o.dateCloturePrevue)}</td>
                      <td className="secondaire">{o.commercial?.nom ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {visibles && vue === "colonnes" && (
        <div className="kanban">
          {grouperParEtape(visibles).map((g) => (
            <section key={g.etape} className={`kanban-colonne etape-${g.etape.toLowerCase()}`} aria-label={LIBELLES_ETAPE[g.etape]}>
              <h2>
                {LIBELLES_ETAPE[g.etape]} <span className="discret">({g.items.length})</span>
              </h2>
              <p className="discret kanban-total">{euros(g.montantHT)} HT</p>
              {g.items.map((o) => (
                <Link key={o.id} to={`/crm/opportunites/${o.id}`} className="kanban-carte">
                  <strong>{o.titre}</strong>
                  <span>{o.tiers?.raisonSociale}</span>
                  <span className="discret">
                    {euros(o.montantEstimeHT)}
                    {o.dateCloturePrevue ? ` · ${dateCourte(o.dateCloturePrevue)}` : ""}
                  </span>
                </Link>
              ))}
            </section>
          ))}
        </div>
      )}
    </section>
  );
}
