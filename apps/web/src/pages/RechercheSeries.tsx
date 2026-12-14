import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { api, messageErreur } from "../api";
import type { NumeroSerie, StatutSerie } from "../types";
import { LIBELLES_STATUT_SERIE } from "../utils/stock";
import { useDebounce } from "../utils/useDebounce";
import { TableSeriesLivrees } from "./StockArticle";

/** Retrouver un numéro de série : où il est, à quel client il a été livré, jusqu'à quand il est garanti. */
export function RechercheSeries() {
  const [params, setParams] = useSearchParams();
  const [saisie, setSaisie] = useState(params.get("q") ?? "");
  const q = useDebounce(saisie.trim(), 300);
  const statut = (params.get("statut") ?? "") as StatutSerie | "";
  const [series, setSeries] = useState<NumeroSerie[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [chargement, setChargement] = useState(false);

  useEffect(() => {
    const p: Record<string, string> = {};
    if (q) p.q = q;
    if (statut) p.statut = statut;
    setParams(p, { replace: true });
    if (!q && !statut) {
      setSeries(null);
      return;
    }
    const ctrl = new AbortController();
    setChargement(true);
    api
      .listerSeries({ q, statut: statut || undefined }, ctrl.signal)
      .then((s) => {
        setSeries(s);
        setErreur(null);
      })
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) setErreur(messageErreur(e));
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setChargement(false);
      });
    return () => ctrl.abort();
  }, [q, statut]);

  return (
    <section>
      <p className="fil">
        <Link to="/stock">← Stock</Link>
      </p>
      <div className="titre-page">
        <h1>Numéros de série</h1>
      </div>
      <div className="filtres filtres-pieces">
        <input
          type="search"
          autoFocus
          className="mono"
          placeholder="Scannez ou tapez un numéro de série (ou une partie)…"
          aria-label="Rechercher un numéro de série"
          value={saisie}
          onChange={(e) => setSaisie(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.select(); // la douchette envoie Entrée : on sélectionne pour le scan suivant
          }}
        />
        <select aria-label="Filtrer par statut" value={statut} onChange={(e) => setParams(e.target.value ? { ...(q ? { q } : {}), statut: e.target.value } : q ? { q } : {}, { replace: true })}>
          <option value="">Tous les statuts</option>
          {(Object.keys(LIBELLES_STATUT_SERIE) as StatutSerie[]).map((s) => (
            <option key={s} value={s}>
              {LIBELLES_STATUT_SERIE[s]}
            </option>
          ))}
        </select>
      </div>
      {erreur && <p className="alerte erreur" role="alert">{erreur}</p>}
      {!series && !chargement && <p className="vide">Scannez un numéro de série pour savoir où il est, à qui il a été livré et jusqu'à quand il est garanti.</p>}
      {series && (
        <>
          <p className="discret" aria-live="polite">
            {chargement ? "Recherche…" : `${series.length} numéro${series.length > 1 ? "s" : ""}${series.length === 300 ? " (300 premiers)" : ""}`}
          </p>
          {series.length === 0 ? <p className="vide">Aucun numéro de série ne correspond.</p> : <TableSeriesLivrees series={series} avecArticle />}
        </>
      )}
    </section>
  );
}
