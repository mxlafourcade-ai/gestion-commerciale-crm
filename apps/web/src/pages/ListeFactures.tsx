import { useEffect, useState } from "react";
import { Link, NavLink, useNavigate, useSearchParams } from "react-router";
import { api, messageErreur } from "../api";
import type { PieceResume } from "../types";
import { BadgeFacturation } from "../composants/BadgeFacturation";
import { euros } from "../utils/prix";
import { factureEnRetard, totalRestant } from "../utils/facturation";
import { useDebounce } from "../utils/useDebounce";
import { CHEMIN_PIECE, dateCourte } from "./ListePieces";
import { usePeut } from "../composants/Session";

const STATUTS = [
  { valeur: "", libelle: "Brouillons et validé(e)s" },
  { valeur: "BROUILLON", libelle: "Brouillons" },
  { valeur: "VALIDEE", libelle: "Validé(e)s" },
  { valeur: "ANNULEE", libelle: "Brouillons abandonnés" },
];

/** Liste des factures ou des avoirs (onglets), avec état de paiement, reste dû et filtre « Impayées ». */
export function ListeFactures({ type }: { type: "FACTURE" | "AVOIR" }) {
  const peutVendre = usePeut("ventes");
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [saisie, setSaisie] = useState(params.get("q") ?? "");
  const q = useDebounce(saisie.trim(), 300);
  const statut = params.get("statut") ?? "";
  const impayees = params.get("impayees") === "oui";
  const [pieces, setPieces] = useState<PieceResume[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [chargement, setChargement] = useState(true);
  const facture = type === "FACTURE";
  const base = CHEMIN_PIECE[type];

  const changerFiltres = (modifs: { q?: string; statut?: string; impayees?: boolean }) => {
    const suivant = { q, statut, impayees, ...modifs };
    const p: Record<string, string> = {};
    if (suivant.q) p.q = suivant.q;
    if (suivant.statut) p.statut = suivant.statut;
    if (suivant.impayees) p.impayees = "oui";
    setParams(p, { replace: true });
  };

  useEffect(() => {
    if ((params.get("q") ?? "") !== q) changerFiltres({ q });
  }, [q]);

  useEffect(() => {
    const ctrl = new AbortController();
    setChargement(true);
    api
      .listerPieces({ type, q, statut: statut || undefined, impayees }, ctrl.signal)
      // Les brouillons abandonnés n'encombrent la liste que si on les demande.
      .then((liste) => {
        setPieces(statut === "ANNULEE" ? liste : liste.filter((p) => p.statut !== "ANNULEE"));
        setErreur(null);
      })
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) setErreur(messageErreur(e));
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setChargement(false);
      });
    return () => ctrl.abort();
  }, [type, q, statut, impayees]);

  const filtre = q || statut || impayees;
  const nom = facture ? "facture" : "avoir";
  const reste = pieces ? totalRestant(pieces) : 0;
  const enRetard = pieces ? pieces.filter((p) => factureEnRetard(p)) : [];

  return (
    <section>
      <div className="titre-page">
        <h1>{facture ? "Factures" : "Avoirs"}</h1>
        {peutVendre && (
          <div className="actions">
            <Link to="/factures/nouvelle" className="bouton principal">
              Nouvelle facture
            </Link>
          </div>
        )}
      </div>

      <nav className="onglets" aria-label="Factures et avoirs">
        <NavLink to="/factures" end>
          Factures
        </NavLink>
        <NavLink to="/avoirs" end>
          Avoirs
        </NavLink>
      </nav>

      <div className="filtres filtres-factures">
        <input type="search" placeholder="Rechercher (numéro, client, objet, référence client)…" aria-label={`Rechercher un${facture ? "e" : ""} ${nom}`} value={saisie} onChange={(e) => setSaisie(e.target.value)} />
        <select aria-label="Filtrer par statut" value={statut} onChange={(e) => changerFiltres({ statut: e.target.value })}>
          {STATUTS.map((s) => (
            <option key={s.valeur} value={s.valeur}>
              {s.libelle}
            </option>
          ))}
        </select>
        <label className="case-filtre">
          <input type="checkbox" checked={impayees} onChange={(e) => changerFiltres({ impayees: e.target.checked })} />
          {facture ? "Impayées" : "À rembourser"}
        </label>
      </div>

      {erreur && <p className="alerte erreur" role="alert">{erreur}</p>}

      {pieces && (
        <>
          <p className="discret" aria-live="polite">
            {chargement ? "Recherche…" : `${pieces.length} ${nom}${pieces.length > 1 ? "s" : ""}${pieces.length === 300 ? " (300 plus récents)" : ""}`}
            {!chargement && enRetard.length > 0 && (
              <>
                {" · "}
                <strong className="negatif">
                  {enRetard.length} en retard ({euros(totalRestant(enRetard))})
                </strong>
              </>
            )}
          </p>
          {pieces.length === 0 ? (
            <p className="vide">
              {filtre
                ? `Aucun${facture ? "e" : ""} ${nom} ne correspond à ces critères.`
                : facture
                  ? "Aucune facture pour l'instant. Facturez une commande (bouton « Facturer ») ou cliquez sur « Nouvelle facture »."
                  : "Aucun avoir pour l'instant. Un avoir se fait depuis une facture validée (bouton « Faire un avoir »)."}
            </p>
          ) : (
            <div className="table-defilante">
              <table className="table cliquable table-factures">
                <thead>
                  <tr>
                    <th>Numéro</th>
                    <th>Date</th>
                    <th>Client</th>
                    <th className="nombre">Total TTC</th>
                    {facture && <th>Échéance</th>}
                    <th>État</th>
                    <th className="nombre">{facture ? "Reste dû" : "Reste à rembourser"}</th>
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
                        {p.statut === "BROUILLON" && <span className="sous-ligne-visible discret">numéro provisoire</span>}
                      </td>
                      <td>{dateCourte(p.date)}</td>
                      <td>
                        {p.clientNom}
                        {p.objet && <span className="sous-ligne-visible discret">{p.objet}</span>}
                      </td>
                      <td className="nombre">{euros(p.totalTTC)}</td>
                      {facture && <td className={factureEnRetard(p) ? "negatif" : undefined}>{p.statut === "VALIDEE" ? dateCourte(p.dateEcheance) : "—"}</td>}
                      <td>
                        <BadgeFacturation piece={p} />
                      </td>
                      <td className="nombre">{p.solde !== undefined ? euros(p.solde) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <th scope="row" colSpan={facture ? 6 : 5} className="total-libelle">
                      {facture ? "Total restant dû" : "Total restant à rembourser"}
                    </th>
                    <td className="nombre fort">{euros(reste)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </>
      )}
      {!pieces && chargement && <p className="discret">Chargement…</p>}
    </section>
  );
}
