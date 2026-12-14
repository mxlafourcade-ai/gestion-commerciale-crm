import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { api, messageErreur } from "../api";
import type { PieceResume, TypePiece } from "../types";
import { BadgeStatut } from "../composants/BadgeStatut";
import { euros } from "../utils/prix";
import { LIBELLES_STATUT, STATUTS_PAR_TYPE } from "../utils/pieces";
import { useDebounce } from "../utils/useDebounce";
import { usePeut } from "../composants/Session";

export const CHEMIN_PIECE: Record<TypePiece, string> = { DEVIS: "/devis", COMMANDE: "/commandes", FACTURE: "/factures", AVOIR: "/avoirs" };
export const dateCourte = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString("fr-FR") : "—");

/** Liste des devis ou des commandes, avec recherche et filtre de statut gardés dans l'URL. */
export function ListePieces({ type }: { type: TypePiece }) {
  const peutVendre = usePeut("ventes");
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [saisie, setSaisie] = useState(params.get("q") ?? "");
  const q = useDebounce(saisie.trim(), 300);
  const statut = params.get("statut") ?? "";
  const [pieces, setPieces] = useState<PieceResume[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [chargement, setChargement] = useState(true);
  const devis = type === "DEVIS";
  const base = CHEMIN_PIECE[type];

  const changerFiltres = (modifs: { q?: string; statut?: string }) => {
    const suivant = { q, statut, ...modifs };
    const p: Record<string, string> = {};
    if (suivant.q) p.q = suivant.q;
    if (suivant.statut) p.statut = suivant.statut;
    setParams(p, { replace: true });
  };

  useEffect(() => {
    if ((params.get("q") ?? "") !== q) changerFiltres({ q });
  }, [q]);

  useEffect(() => {
    const ctrl = new AbortController();
    setChargement(true);
    api
      .listerPieces({ type, q, statut: statut || undefined }, ctrl.signal)
      .then((liste) => {
        setPieces(liste);
        setErreur(null);
      })
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) setErreur(messageErreur(e));
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setChargement(false);
      });
    return () => ctrl.abort();
  }, [type, q, statut]);

  const filtre = q || statut;
  const nom = devis ? "devis" : "commande";

  return (
    <section>
      <div className="titre-page">
        <h1>{devis ? "Devis" : "Commandes"}</h1>
        {devis && peutVendre && (
          <div className="actions">
            <Link to="/devis/nouveau" className="bouton principal">
              Nouveau devis
            </Link>
          </div>
        )}
      </div>

      <div className="filtres filtres-pieces">
        <input
          type="search"
          placeholder="Rechercher (numéro, client, objet, référence client)…"
          aria-label={`Rechercher un${devis ? "" : "e"} ${nom}`}
          value={saisie}
          onChange={(e) => setSaisie(e.target.value)}
        />
        <select aria-label="Filtrer par statut" value={statut} onChange={(e) => changerFiltres({ statut: e.target.value })}>
          <option value="">Tous les statuts</option>
          {STATUTS_PAR_TYPE[type].map((s) => (
            <option key={s} value={s}>
              {LIBELLES_STATUT[s]}
            </option>
          ))}
        </select>
      </div>

      {erreur && <p className="alerte erreur" role="alert">{erreur}</p>}

      {pieces && (
        <>
          <p className="discret" aria-live="polite">
            {chargement ? "Recherche…" : `${pieces.length} ${nom}${pieces.length > 1 && !devis ? "s" : ""}${pieces.length === 300 ? " (300 plus récents)" : ""}`}
          </p>
          {pieces.length === 0 ? (
            <p className="vide">
              {filtre
                ? `Aucun${devis ? "" : "e"} ${nom} ne correspond à ces critères.`
                : devis
                  ? "Aucun devis pour l'instant. Cliquez sur « Nouveau devis » pour commencer."
                  : "Aucune commande pour l'instant. Une commande se crée en transformant un devis accepté."}
            </p>
          ) : (
            <div className="table-defilante">
              <table className="table cliquable">
                <thead>
                  <tr>
                    <th>Numéro</th>
                    <th>Date</th>
                    <th>Client</th>
                    <th className="secondaire">Objet</th>
                    <th className="nombre secondaire">Total HT</th>
                    <th className="nombre">Total TTC</th>
                    <th>Statut</th>
                  </tr>
                </thead>
                <tbody>
                  {pieces.map((p) => (
                    <tr
                      key={p.id}
                      tabIndex={0}
                      onClick={() => navigate(`${base}/${p.id}`)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") navigate(`${base}/${p.id}`);
                      }}
                    >
                      <td className="mono">
                        <Link to={`${base}/${p.id}`} onClick={(e) => e.stopPropagation()}>
                          {p.numero}
                        </Link>
                      </td>
                      <td>{dateCourte(p.date)}</td>
                      <td>
                        {p.clientNom}
                        {p.objet && <span className="sous-ligne">{p.objet}</span>}
                      </td>
                      <td className="secondaire">{p.objet ?? "—"}</td>
                      <td className="nombre secondaire">{euros(p.totalHT)}</td>
                      <td className="nombre">{euros(p.totalTTC)}</td>
                      <td>
                        <BadgeStatut piece={p} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
      {!pieces && chargement && <p className="discret">Chargement…</p>}
    </section>
  );
}
