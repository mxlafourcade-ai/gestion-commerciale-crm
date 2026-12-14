import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { api, ErreurApi, messageErreur } from "../api";
import type { FicheStock, NumeroSerie } from "../types";
import { garantieExpiree, LIBELLES_MOTIF, quantite, quantiteSignee } from "../utils/stock";
import { dateCourte } from "./ListePieces";

const dateHeure = (iso: string) => new Date(iso).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });

/** Fin de garantie, avec la mention « Garantie expirée » quand elle est passée. */
export function FinGarantie({ date }: { date: string | null }) {
  if (!date) return <span className="discret">—</span>;
  return (
    <>
      {dateCourte(date)}
      {garantieExpiree(date) && <span className="badge alerte-badge garantie-expiree">Garantie expirée</span>}
    </>
  );
}

/** Stock d'un article : quantités par dépôt, numéros de série, historique des mouvements. */
export function StockArticle() {
  const { id } = useParams();
  const [fiche, setFiche] = useState<FicheStock | null>(null);
  const [series, setSeries] = useState<NumeroSerie[]>([]);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    const ctrl = new AbortController();
    Promise.all([api.ficheStock(id, ctrl.signal), api.listerSeries({ articleId: id }, ctrl.signal)])
      .then(([f, s]) => {
        setFiche(f);
        setSeries(s);
      })
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) setErreur(e instanceof ErreurApi && (e.statut === 404 || e.statut === 400) ? "Article introuvable." : messageErreur(e));
      });
    return () => ctrl.abort();
  }, [id]);

  if (erreur)
    return (
      <section>
        <p className="alerte erreur" role="alert">{erreur}</p>
        <Link to="/stock">Retour au stock</Link>
      </section>
    );
  if (!fiche) return <p className="discret">Chargement…</p>;

  const a = fiche.article;
  const total = fiche.parDepot.reduce((s, d) => s + d.quantite, 0);
  const disponible = Math.round((total - fiche.reserve) * 1000) / 1000;
  const enStock = series.filter((s) => s.statut === "EN_STOCK");
  const livres = series.filter((s) => s.statut === "LIVRE");
  const horsStock = series.filter((s) => s.statut === "HORS_STOCK");

  return (
    <section>
      <p className="fil">
        <Link to="/stock">← Stock</Link>
      </p>
      <div className="titre-page">
        <h1>
          <span className="mono">{a.code}</span> {a.designation}
          {a.suiviSerie && <span className="badge neutre">Suivi par n° de série</span>}
        </h1>
        <div className="actions">
          <Link to={`/articles/${a.id}`} className="bouton">
            Fiche article
          </Link>
        </div>
      </div>
      {a.type !== "STOCKE" && <p className="alerte avertissement">Cet article n'est pas de type « Stocké » : il ne se gère pas en stock.</p>}

      <div className="compteurs compteurs-stock">
        {fiche.parDepot.map((d) => (
          <div key={d.depotId} className="compteur" title={d.libelle}>
            <span className="discret">{d.code}</span>
            <span className="valeur">{quantite(d.quantite)}</span>
          </div>
        ))}
        <div className="compteur">
          <span className="discret">Réservé (commandes en cours)</span>
          <span className="valeur">{quantite(fiche.reserve)}</span>
        </div>
        <div className={`compteur${disponible < 0 ? " rouge" : ""}`}>
          <span className="discret">Disponible{disponible < 0 ? " — à commander" : ""}</span>
          <span className="valeur">{quantite(disponible)}</span>
        </div>
      </div>

      {a.suiviSerie && (
        <>
          <h2 className="titre-section">Numéros de série en stock ({enStock.length})</h2>
          {enStock.length === 0 ? (
            <p className="vide">Aucun numéro en stock.</p>
          ) : (
            <div className="table-defilante">
              <table className="table">
                <thead>
                  <tr>
                    <th>Numéro</th>
                    <th>Dépôt</th>
                    <th>Entré le</th>
                  </tr>
                </thead>
                <tbody>
                  {enStock.map((s) => (
                    <tr key={s.id}>
                      <td className="mono">{s.numero}</td>
                      <td className="mono">{s.depot?.code ?? "—"}</td>
                      <td>{dateCourte(s.dateEntree)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <h2 className="titre-section">Numéros de série livrés ({livres.length})</h2>
          {livres.length === 0 ? (
            <p className="vide">Aucun numéro livré.</p>
          ) : (
            <TableSeriesLivrees series={livres} />
          )}

          {horsStock.length > 0 && (
            <>
              <h2 className="titre-section">Hors stock — cassés, perdus, usage interne ({horsStock.length})</h2>
              <div className="table-defilante">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Numéro</th>
                      <th>Sorti le</th>
                    </tr>
                  </thead>
                  <tbody>
                    {horsStock.map((s) => (
                      <tr key={s.id}>
                        <td className="mono">{s.numero}</td>
                        <td>{dateCourte(s.dateSortie)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}

      <h2 className="titre-section">Mouvements{fiche.mouvements.length === 300 ? " (300 derniers)" : ""}</h2>
      {fiche.mouvements.length === 0 ? (
        <p className="vide">Aucun mouvement pour cet article.</p>
      ) : (
        <div className="table-defilante">
          <table className="table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Opération</th>
                <th>Dépôt</th>
                <th className="nombre">Quantité</th>
                {a.suiviSerie && <th>N° de série</th>}
                <th>Référence</th>
                <th className="secondaire">Commentaire</th>
              </tr>
            </thead>
            <tbody>
              {fiche.mouvements.map((m) => (
                <tr key={m.id}>
                  <td>{dateHeure(m.date)}</td>
                  <td>
                    <span className={`badge motif motif-${m.motif.toLowerCase()}`}>{LIBELLES_MOTIF[m.motif]}</span>
                  </td>
                  <td className="mono">{m.depot.code}</td>
                  <td className={`nombre${m.quantite < 0 ? " negatif" : ""}`}>{quantiteSignee(m.quantite)}</td>
                  {a.suiviSerie && <td className="mono">{m.numeroSerie?.numero ?? "—"}</td>}
                  <td>
                    {m.motif === "PREPARATION" && m.preparationId ? (
                      <Link to={`/preparations/${m.preparationId}`}>{m.reference ?? "Préparation"}</Link>
                    ) : (
                      (m.reference ?? <span className="discret">—</span>)
                    )}
                  </td>
                  <td className="secondaire">{m.commentaire ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Numéros livrés : client, commande, date de livraison et fin de garantie. */
export function TableSeriesLivrees({ series, avecArticle = false }: { series: NumeroSerie[]; avecArticle?: boolean }) {
  return (
    <div className="table-defilante">
      <table className="table">
        <thead>
          <tr>
            <th>Numéro</th>
            {avecArticle && <th>Article</th>}
            <th>Statut</th>
            <th>Client</th>
            <th>Commande</th>
            <th>Sorti le</th>
            <th>Fin de garantie</th>
          </tr>
        </thead>
        <tbody>
          {series.map((s) => (
            <tr key={s.id}>
              <td className="mono">{s.numero}</td>
              {avecArticle && (
                <td>
                  {s.article ? (
                    <Link to={`/stock/articles/${s.article.id}`}>
                      <span className="mono">{s.article.code}</span> {s.article.designation}
                    </Link>
                  ) : (
                    "—"
                  )}
                </td>
              )}
              <td>
                <span className={`badge serie-${s.statut.toLowerCase()}`}>{s.statut === "EN_STOCK" ? `En stock${s.depot ? ` (${s.depot.code})` : ""}` : s.statut === "LIVRE" ? "Livré" : "Hors stock"}</span>
              </td>
              <td>{s.client ? <Link to={`/clients/${s.client.id}`}>{s.client.raisonSociale}</Link> : <span className="discret">—</span>}</td>
              <td>{s.piece ? <Link to={`/commandes/${s.piece.id}`}>{s.piece.numero}</Link> : <span className="discret">—</span>}</td>
              <td>{s.dateSortie ? dateCourte(s.dateSortie) : <span className="discret">—</span>}</td>
              <td>
                <FinGarantie date={s.finGarantie} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
