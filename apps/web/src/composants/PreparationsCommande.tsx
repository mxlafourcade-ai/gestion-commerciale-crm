import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import { api, ErreurApi } from "../api";
import type { Depot, Piece, PreparationResume } from "../types";
import { BadgePreparation } from "../pages/ListePreparations";
import { dateCourte } from "../pages/ListePieces";
import { AlerteErreur, versErreur, type ErreurAffichee } from "./AlerteErreur";
import { usePeut } from "./Session";

/**
 * Sur une commande : bouton « Préparer » (ordre de préparation pour ce qui reste à sortir du stock)
 * et liste des ordres de préparation déjà créés.
 */
export function PreparationsCommande({ piece, avantAction }: { piece: Piece; avantAction: () => Promise<boolean> }) {
  const peutStock = usePeut("stock");
  const navigate = useNavigate();
  const [liste, setListe] = useState<PreparationResume[]>([]);
  const [depots, setDepots] = useState<Depot[]>([]);
  const [depotId, setDepotId] = useState("");
  const [erreur, setErreur] = useState<ErreurAffichee | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const enCours = piece.statut === "EN_COURS";

  useEffect(() => {
    const ctrl = new AbortController();
    api
      .listerPreparations({ commandeId: piece.id }, ctrl.signal)
      .then(setListe)
      .catch(() => undefined); // la liste est un complément : la commande reste utilisable
    if (enCours)
      api
        .listerDepots(ctrl.signal)
        .then((ds) => setDepots(ds.filter((d) => d.actif)))
        .catch(() => undefined);
    return () => ctrl.abort();
  }, [piece.id, piece.statut]);

  async function preparer() {
    setErreur(null);
    if (!(await avantAction())) return;
    setEnvoi(true);
    try {
      const p = await api.creerPreparation(piece.id, depotId ? { depotId } : {});
      navigate(`/preparations/${p.id}`, { state: { succes: `Ordre de préparation ${p.numero} créé pour la commande ${piece.numero}.` } });
    } catch (e) {
      // Un ordre est déjà ouvert : on y va directement.
      if (e instanceof ErreurApi && e.statut === 409) {
        const ouverts = await api.listerPreparations({ commandeId: piece.id, statut: "A_PREPARER" }).catch(() => []);
        if (ouverts[0]) {
          navigate(`/preparations/${ouverts[0].id}`, { state: { succes: `Un ordre de préparation était déjà en cours pour cette commande : ${ouverts[0].numero}.` } });
          return;
        }
      }
      setErreur(versErreur(e));
      setEnvoi(false);
    }
  }

  if (!enCours && liste.length === 0) return null;
  const ouvert = liste.find((p) => p.statut === "A_PREPARER");

  return (
    <section className="bloc preparations-commande" aria-label="Préparation de la commande">
      <div className="titre-bloc">
        <h2>Préparation</h2>
        {enCours && peutStock && (
          <div className="actions">
            {depots.length > 1 && !ouvert && (
              <select aria-label="Dépôt de préparation" className="choix-depot" value={depotId} onChange={(e) => setDepotId(e.target.value)}>
                <option value="">Dépôt principal</option>
                {depots.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code} — {d.libelle}
                  </option>
                ))}
              </select>
            )}
            <button type="button" className="bouton principal" disabled={envoi} onClick={() => void preparer()}>
              {ouvert ? "Continuer la préparation" : "Préparer"}
            </button>
          </div>
        )}
      </div>
      {ouvert && <p className="discret">Un ordre de préparation est en cours : la commande ne se modifie plus tant qu'il n'est pas validé ou annulé.</p>}
      {piece.statut === "PREPAREE" && <p className="discret">Tout est préparé : la commande peut être marquée livrée.</p>}
      <AlerteErreur erreur={erreur} />
      {liste.length > 0 && (
        <ul className="liste-preparations">
          {liste.map((p) => (
            <li key={p.id}>
              <Link to={`/preparations/${p.id}`} className="mono">
                {p.numero}
              </Link>
              <span className="discret">
                {dateCourte(p.date)} · dépôt {p.depot.code}
              </span>
              <BadgePreparation statut={p.statut} />
              {p.statut === "VALIDEE" && (
                <Link to={`/preparations/${p.id}/bon-de-livraison`} className="petit-lien">
                  Bon de livraison
                </Link>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
