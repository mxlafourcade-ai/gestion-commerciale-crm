import { useEffect, useState } from "react";
import { Link, NavLink } from "react-router";
import { api } from "../api";
import type { Activite, EtapeOpportunite } from "../types";
import { estEnRetard, formatDuree, LIBELLES_ETAPE, LIBELLES_STATUT_RDV, LIBELLES_TYPE_ACTIVITE } from "../utils/crm";
import { useSession } from "./Session";

/** Adresse de la fiche d'une activité (le client sert à la retrouver). */
export const lienActivite = (a: Pick<Activite, "id" | "tiersId">) => `/crm/activites/${a.id}?client=${encodeURIComponent(a.tiersId)}`;
/** Adresse du rendez-vous assisté d'une activité RDV. */
export const lienRdv = (a: Pick<Activite, "id" | "tiersId">) => `/crm/rdv/${a.id}?client=${encodeURIComponent(a.tiersId)}`;

/** Création d'une activité pré-remplie (client, opportunité, type, retour). */
export function lienNouvelleActivite(p: { type?: string; tiersId?: string; opportuniteId?: string; retour?: string }) {
  const q = new URLSearchParams();
  if (p.type) q.set("type", p.type);
  if (p.tiersId) q.set("client", p.tiersId);
  if (p.opportuniteId) q.set("opportunite", p.opportuniteId);
  if (p.retour) q.set("retour", p.retour);
  return `/crm/activites/nouvelle?${q.toString()}`;
}

export const dateHeureCourte = (iso: string) =>
  new Date(iso).toLocaleString("fr-FR", { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

export function BadgeEtape({ etape }: { etape: EtapeOpportunite }) {
  return <span className={`badge statut etape-${etape.toLowerCase()}`}>{LIBELLES_ETAPE[etape]}</span>;
}

/** Sous-navigation du CRM. */
export function OngletsCrm() {
  return (
    <nav className="onglets" aria-label="CRM">
      <NavLink to="/crm" end>
        Tableau de bord
      </NavLink>
      <NavLink to="/crm/opportunites">Opportunités</NavLink>
    </nav>
  );
}

/** Onglets d'une fiche client : la fiche elle-même et son suivi commercial (vue 360°). */
export function OngletsClient({ id }: { id: string }) {
  return (
    <nav className="onglets" aria-label="Fiche client">
      <NavLink to={`/clients/${id}`} end>
        Fiche
      </NavLink>
      <NavLink to={`/clients/${id}/suivi`}>Suivi commercial</NavLink>
    </nav>
  );
}

/**
 * Personnes à qui confier une activité ou une opportunité. La liste complète des comptes est réservée aux administrateurs :
 * les autres utilisateurs ne voient qu'eux-mêmes (et la personne déjà choisie).
 */
export function useCollegues(dejaChoisi?: { id: string; nom: string } | null) {
  const { utilisateur, peut } = useSession();
  const admin = peut("administration");
  const [liste, setListe] = useState<{ id: string; nom: string }[]>([{ id: utilisateur.id, nom: utilisateur.nom }]);
  useEffect(() => {
    if (!admin) return;
    const ctrl = new AbortController();
    api
      .listerUtilisateurs(ctrl.signal)
      .then((l) => setListe(l.filter((u) => u.actif).map((u) => ({ id: u.id, nom: u.nom }))))
      .catch(() => undefined);
    return () => ctrl.abort();
  }, [admin]);
  if (dejaChoisi && !liste.some((u) => u.id === dejaChoisi.id)) return [...liste, dejaChoisi];
  return liste;
}

/** Liste d'activités : date, type, objet, client ; case « fait » pour les tâches à faire ; accès au rendez-vous assisté. */
export function ListeActivites(props: {
  activites: Activite[];
  afficherClient?: boolean;
  onFait?: (a: Activite, faite: boolean) => void;
  vide: string;
}) {
  const maintenant = new Date();
  if (!props.activites.length) return <p className="vide">{props.vide}</p>;
  return (
    <ul className="liste-activites">
      {props.activites.map((a) => {
        const retard = estEnRetard(a, maintenant);
        return (
          <li key={a.id} className={`${retard ? "retard" : ""}${a.faite ? " faite" : ""}`}>
            {props.onFait && a.type !== "NOTE" && (
              <label className="case-fait" title={a.faite ? "Marquer comme à faire" : "Marquer comme fait"}>
                <input type="checkbox" checked={a.faite} onChange={(e) => props.onFait!(a, e.target.checked)} aria-label={`Fait : ${a.objet}`} />
              </label>
            )}
            <div className="activite-corps">
              <div className="activite-titre">
                <span className={`badge type-activite type-${a.type.toLowerCase()}`}>{LIBELLES_TYPE_ACTIVITE[a.type]}</span>
                <Link to={lienActivite(a)}>{a.objet}</Link>
                {retard && <span className="badge retard-badge">En retard</span>}
                {a.session && <span className="badge ia">RDV assisté · {LIBELLES_STATUT_RDV[a.session.statut]}</span>}
              </div>
              <div className="discret">
                {dateHeureCourte(a.date)}
                {a.dureeMinutes ? ` · ${formatDuree(a.dureeMinutes)}` : ""}
                {a.lieu ? ` · ${a.lieu}` : ""}
                {props.afficherClient && a.tiers && (
                  <>
                    {" · "}
                    <Link to={`/clients/${a.tiers.id}/suivi`}>{a.tiers.raisonSociale}</Link>
                  </>
                )}
                {a.opportunite && (
                  <>
                    {" · "}
                    <Link to={`/crm/opportunites/${a.opportunite.id}`}>{a.opportunite.titre}</Link>
                  </>
                )}
                {a.contact && ` · ${a.contact.nom}`}
                {a.responsable && ` · ${a.responsable.nom}`}
              </div>
            </div>
            {a.type === "RDV" && (
              <Link to={lienRdv(a)} className="bouton petit">
                {a.session?.statut === "VALIDEE" ? "Voir le RDV assisté" : "Rendez-vous assisté"}
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}
