import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { api, messageErreur } from "../api";
import type { Tiers } from "../types";
import { useDebounce } from "../utils/useDebounce";
import { usePeut } from "../composants/Session";

export function ListeClients() {
  const peutModifier = usePeut("clients");
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [saisie, setSaisie] = useState(params.get("q") ?? "");
  const q = useDebounce(saisie.trim(), 300);
  const [clients, setClients] = useState<Tiers[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [chargement, setChargement] = useState(true);

  // Garde la recherche dans l'URL (retour arrière depuis une fiche).
  useEffect(() => {
    if ((params.get("q") ?? "") !== q) setParams(q ? { q } : {}, { replace: true });
  }, [q, params, setParams]);

  useEffect(() => {
    const ctrl = new AbortController();
    setChargement(true);
    api
      .listerClients(q, ctrl.signal)
      .then((liste) => {
        setClients(liste);
        setErreur(null);
      })
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) setErreur(messageErreur(e));
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setChargement(false);
      });
    return () => ctrl.abort();
  }, [q]);

  return (
    <section>
      <div className="titre-page">
        <h1>Clients</h1>
        {peutModifier && (
          <div className="actions">
            <Link to="/clients/nouveau" className="bouton principal">
              Nouveau client
            </Link>
            <Link to="/clients/import" className="bouton">
              Importer depuis Excel
            </Link>
          </div>
        )}
      </div>

      <input
        type="search"
        className="recherche"
        placeholder="Rechercher (raison sociale, code, SIREN, ville)…"
        aria-label="Rechercher un client"
        value={saisie}
        onChange={(e) => setSaisie(e.target.value)}
      />

      {erreur && <p className="alerte erreur" role="alert">{erreur}</p>}

      {clients && (
        <>
          <p className="discret" aria-live="polite">
            {chargement ? "Recherche…" : `${clients.length} client${clients.length > 1 ? "s" : ""}${clients.length === 200 ? " (200 premiers résultats)" : ""}`}
          </p>
          {clients.length === 0 ? (
            <p className="vide">{q ? "Aucun client ne correspond à cette recherche." : "Aucun client pour l'instant."}</p>
          ) : (
            <div className="table-defilante">
              <table className="table cliquable">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Raison sociale</th>
                    <th className="secondaire">SIREN</th>
                    <th className="secondaire">Ville</th>
                  </tr>
                </thead>
                <tbody>
                  {clients.map((c) => (
                    <tr
                      key={c.id}
                      tabIndex={0}
                      onClick={() => navigate(`/clients/${c.id}`)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") navigate(`/clients/${c.id}`);
                      }}
                    >
                      <td className="mono">{c.code}</td>
                      <td>
                        <Link to={`/clients/${c.id}`} onClick={(e) => e.stopPropagation()}>
                          {c.raisonSociale}
                        </Link>
                        {c.intraGroupe && <span className="badge">Groupe</span>}
                        {c.type !== "CLIENT" && <span className="badge neutre">{c.type === "PROSPECT" ? "Prospect" : "Fournisseur"}</span>}
                        <span className="sous-ligne">{[c.siren, c.ville].filter(Boolean).join(" · ")}</span>
                      </td>
                      <td className="secondaire mono">{c.siren ?? "—"}</td>
                      <td className="secondaire">{c.ville ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
      {!clients && chargement && <p className="discret">Chargement…</p>}
    </section>
  );
}
