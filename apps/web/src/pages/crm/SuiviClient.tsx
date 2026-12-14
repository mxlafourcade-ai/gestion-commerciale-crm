import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { api, ErreurApi, messageErreur } from "../../api";
import type { Activite, Fiche360, TypePiece } from "../../types";
import { BadgeEtape, lienNouvelleActivite, ListeActivites, OngletsClient } from "../../composants/Crm";
import { BadgeStatut } from "../../composants/BadgeStatut";
import { usePeut } from "../../composants/Session";
import { euros } from "../../utils/prix";
import { estOuverte, etatGarantie } from "../../utils/crm";
import { CHEMIN_PIECE, dateCourte } from "../ListePieces";

const LIBELLE_PIECE: Record<TypePiece, string> = { DEVIS: "Devis", COMMANDE: "Commande", FACTURE: "Facture", AVOIR: "Avoir" };

function BadgeGarantie({ fin }: { fin: string | null }) {
  const g = etatGarantie(fin);
  if (!g) return <span className="discret">—</span>;
  return (
    <>
      {dateCourte(fin)}
      {g.etat === "expiree" && <span className="badge garantie-expiree-crm">Expirée</span>}
      {g.etat === "bientot" && <span className="badge garantie-bientot">Dans {g.jours} j</span>}
    </>
  );
}

/** Suivi commercial d'un client (vue 360°) : tout ce qu'il faut pour préparer un rendez-vous. */
export function SuiviClient() {
  const { id } = useParams();
  const peutVendre = usePeut("ventes");
  const [fiche, setFiche] = useState<Fiche360 | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    api
      .fiche360(id!, ctrl.signal)
      .then(setFiche)
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) setErreur(e instanceof ErreurApi && (e.statut === 404 || e.statut === 400) ? "Client introuvable." : messageErreur(e));
      });
    return () => ctrl.abort();
  }, [id]);

  async function marquer(a: Activite, faite: boolean) {
    try {
      await api.modifierActivite(a.id, { faite });
      setFiche((f) => (f ? { ...f, activites: f.activites.map((x) => (x.id === a.id ? { ...x, faite } : x)) } : f));
    } catch (e) {
      setErreur(messageErreur(e));
    }
  }

  if (erreur && !fiche)
    return (
      <section>
        <p className="alerte erreur" role="alert">{erreur}</p>
        <Link to="/clients">Retour aux clients</Link>
      </section>
    );
  if (!fiche) return <p className="discret">Chargement…</p>;

  const { client } = fiche;
  const aVenir = fiche.activites.filter((a) => !a.faite && a.type !== "NOTE").sort((a, b) => a.date.localeCompare(b.date));
  const historique = fiche.activites.filter((a) => !aVenir.includes(a));
  const ouvertes = fiche.opportunites.filter((o) => estOuverte(o.etape));
  const autres = fiche.opportunites.filter((o) => !estOuverte(o.etape));
  const retour = `/clients/${client.id}/suivi`;

  return (
    <section className="page-crm suivi-client">
      <p className="fil">
        <Link to="/clients">← Clients</Link>
      </p>
      <div className="titre-page">
        <h1>
          {client.raisonSociale} <span className="discret mono">{client.code}</span>
        </h1>
        {peutVendre && (
          <div className="actions">
            <Link to={`/crm/opportunites/nouvelle?client=${client.id}`} className="bouton">
              Nouvelle opportunité
            </Link>
            <Link to={lienNouvelleActivite({ type: "TACHE", tiersId: client.id, retour })} className="bouton">
              Nouvelle tâche
            </Link>
            <Link to={lienNouvelleActivite({ type: "RDV", tiersId: client.id, retour })} className="bouton principal">
              Nouveau RDV
            </Link>
          </div>
        )}
      </div>
      <OngletsClient id={client.id} />
      {erreur && <p className="alerte erreur" role="alert">{erreur}</p>}

      {fiche.garantiesAEcheance.length > 0 && (
        <section className="alerte avertissement garanties-alerte" aria-label="Garanties">
          <p>
            <strong>
              {fiche.garantiesAEcheance.length} garantie{fiche.garantiesAEcheance.length > 1 ? "s" : ""} expirée{fiche.garantiesAEcheance.length > 1 ? "s" : ""} ou
              arrivant à échéance sous 90 jours
            </strong>{" "}
            — l'occasion de proposer une extension ou un renouvellement.
          </p>
          <ul>
            {fiche.garantiesAEcheance.map((s) => (
              <li key={s.id}>
                {s.article.designation} <span className="mono">{s.numero}</span> : fin le {dateCourte(s.finGarantie)}
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="deux-colonnes">
        <section className="bloc">
          <h2>Contacts</h2>
          {client.contacts.length === 0 ? (
            <p className="discret">Aucun contact enregistré.</p>
          ) : (
            <ul className="contacts">
              {client.contacts.map((c) => (
                <li key={c.id}>
                  <strong>{c.nom}</strong>
                  {c.fonction && <span> — {c.fonction}</span>}
                  {c.email && (
                    <>
                      {" · "}
                      <a href={`mailto:${c.email}`}>{c.email}</a>
                    </>
                  )}
                  {c.telephone && (
                    <>
                      {" · "}
                      <a href={`tel:${c.telephone}`}>{c.telephone}</a>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
          {(client.telephone || client.ville) && (
            <p className="discret">
              {[client.telephone, [client.codePostal, client.ville].filter(Boolean).join(" ")].filter(Boolean).join(" · ")}
            </p>
          )}
        </section>

        <section className="bloc">
          <h2>Devis en cours</h2>
          {fiche.devisEnCours.length === 0 ? (
            <p className="discret">Aucun devis en brouillon ou envoyé.</p>
          ) : (
            <ul className="liste-simple">
              {fiche.devisEnCours.map((d) => (
                <li key={d.id}>
                  <Link to={`/devis/${d.id}`} className="mono">
                    {d.numero}
                  </Link>{" "}
                  <BadgeStatut piece={{ type: "DEVIS", statut: d.statut, dateValidite: null }} />
                  <span className="discret">
                    {" "}
                    {dateCourte(d.date)}
                    {d.objet ? ` · ${d.objet}` : ""}
                  </span>
                  <span className="nombre-droite">{euros(d.totalHT)} HT</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="bloc">
        <h2>Opportunités</h2>
        {fiche.opportunites.length === 0 ? (
          <p className="discret">Aucune opportunité pour ce client.</p>
        ) : (
          <ul className="liste-simple">
            {[...ouvertes, ...autres].map((o) => (
              <li key={o.id}>
                <Link to={`/crm/opportunites/${o.id}`}>{o.titre}</Link> <BadgeEtape etape={o.etape} />
                {o.motifPerte && <span className="discret"> · {o.motifPerte}</span>}
                <span className="nombre-droite">{euros(o.montantEstimeHT)} HT</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="deux-colonnes">
        <section className="bloc">
          <h2>À faire et à venir</h2>
          <ListeActivites activites={aVenir} onFait={peutVendre ? marquer : undefined} vide="Aucune activité prévue." />
        </section>
        <section className="bloc">
          <h2>Historique des échanges</h2>
          <ListeActivites activites={historique.slice(0, 30)} onFait={peutVendre ? marquer : undefined} vide="Aucun échange enregistré." />
        </section>
      </div>

      <section className="bloc">
        <h2>Parc installé</h2>
        {fiche.parc.length === 0 ? (
          <p className="discret">Aucun matériel suivi par numéro de série livré à ce client.</p>
        ) : (
          <div className="table-defilante">
            <table className="table">
              <thead>
                <tr>
                  <th>Article</th>
                  <th>N° de série</th>
                  <th>Livré le</th>
                  <th>Fin de garantie</th>
                </tr>
              </thead>
              <tbody>
                {fiche.parc.map((s) => (
                  <tr key={s.id}>
                    <td>
                      {s.article.designation} <span className="discret mono">{s.article.code}</span>
                    </td>
                    <td className="mono">{s.numero}</td>
                    <td>{dateCourte(s.dateSortie)}</td>
                    <td>
                      <BadgeGarantie fin={s.finGarantie} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="bloc">
        <h2>Historique des pièces</h2>
        {fiche.pieces.length === 0 ? (
          <p className="discret">Aucune pièce pour ce client.</p>
        ) : (
          <div className="table-defilante">
            <table className="table">
              <thead>
                <tr>
                  <th>Pièce</th>
                  <th>Date</th>
                  <th className="secondaire">Objet</th>
                  <th className="nombre">Total HT</th>
                  <th>Statut</th>
                </tr>
              </thead>
              <tbody>
                {fiche.pieces.map((p) => (
                  <tr key={p.id}>
                    <td>
                      {LIBELLE_PIECE[p.type]}{" "}
                      <Link to={`${CHEMIN_PIECE[p.type]}/${p.id}`} className="mono">
                        {p.numero}
                      </Link>
                    </td>
                    <td>{dateCourte(p.date)}</td>
                    <td className="secondaire">{p.objet ?? "—"}</td>
                    <td className="nombre">{euros(p.totalHT)}</td>
                    <td>
                      <BadgeStatut piece={{ type: p.type, statut: p.statut, dateValidite: null }} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </section>
  );
}
