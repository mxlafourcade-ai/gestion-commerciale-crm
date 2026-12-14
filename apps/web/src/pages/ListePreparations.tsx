import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { api, messageErreur } from "../api";
import type { PreparationResume, StatutPreparation } from "../types";
import { LIBELLES_STATUT_PREPARATION } from "../utils/stock";
import { dateCourte } from "./ListePieces";

export function BadgePreparation({ statut }: { statut: StatutPreparation }) {
  return <span className={`badge statut prep-${statut.toLowerCase()}`}>{LIBELLES_STATUT_PREPARATION[statut]}</span>;
}

/** Ordres de préparation ; par défaut ceux à préparer, le travail du jour pour le dépôt. */
export function ListePreparations() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const statut = (params.get("statut") ?? "A_PREPARER") as StatutPreparation | "TOUS";
  const [liste, setListe] = useState<PreparationResume[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [chargement, setChargement] = useState(true);

  useEffect(() => {
    const ctrl = new AbortController();
    setChargement(true);
    api
      .listerPreparations({ statut: statut === "TOUS" ? undefined : statut }, ctrl.signal)
      .then((l) => {
        setListe(l);
        setErreur(null);
      })
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) setErreur(messageErreur(e));
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setChargement(false);
      });
    return () => ctrl.abort();
  }, [statut]);

  return (
    <section>
      <div className="titre-page">
        <h1>Préparations</h1>
      </div>
      <div className="filtres filtres-pieces">
        <p className="discret">Un ordre de préparation se crée depuis une commande en cours, avec le bouton « Préparer ».</p>
        <select aria-label="Filtrer par statut" value={statut} onChange={(e) => setParams(e.target.value === "A_PREPARER" ? {} : { statut: e.target.value }, { replace: true })}>
          {(Object.keys(LIBELLES_STATUT_PREPARATION) as StatutPreparation[]).map((s) => (
            <option key={s} value={s}>
              {LIBELLES_STATUT_PREPARATION[s]}
            </option>
          ))}
          <option value="TOUS">Tous les statuts</option>
        </select>
      </div>
      {erreur && <p className="alerte erreur" role="alert">{erreur}</p>}
      {liste && (
        <>
          <p className="discret" aria-live="polite">
            {chargement ? "Recherche…" : `${liste.length} ordre${liste.length > 1 ? "s" : ""}`}
          </p>
          {liste.length === 0 ? (
            <p className="vide">{statut === "A_PREPARER" ? "Rien à préparer pour l'instant." : "Aucun ordre de préparation avec ce statut."}</p>
          ) : (
            <div className="table-defilante">
              <table className="table cliquable">
                <thead>
                  <tr>
                    <th>Numéro</th>
                    <th>Date</th>
                    <th>Commande</th>
                    <th>Client</th>
                    <th>Dépôt</th>
                    <th className="nombre secondaire">Lignes</th>
                    <th>Statut</th>
                  </tr>
                </thead>
                <tbody>
                  {liste.map((p) => (
                    <tr
                      key={p.id}
                      tabIndex={0}
                      onClick={() => navigate(`/preparations/${p.id}`)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") navigate(`/preparations/${p.id}`);
                      }}
                    >
                      <td className="mono">
                        <Link to={`/preparations/${p.id}`} onClick={(e) => e.stopPropagation()}>
                          {p.numero}
                        </Link>
                      </td>
                      <td>{dateCourte(p.date)}</td>
                      <td className="mono">{p.commande.numero}</td>
                      <td>{p.commande.clientNom}</td>
                      <td className="mono">{p.depot.code}</td>
                      <td className="nombre secondaire">{p._count.lignes}</td>
                      <td>
                        <BadgePreparation statut={p.statut} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
      {!liste && chargement && <p className="discret">Chargement…</p>}
    </section>
  );
}
