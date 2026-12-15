import { useEffect, useState } from "react";
import { Link } from "react-router";
import { api } from "../../api";
import type { Activite, EtapePipeline, IndicateursCrm } from "../../types";
import { AlerteErreur, versErreur, type ErreurAffichee } from "../../composants/AlerteErreur";
import { lienNouvelleActivite, ListeActivites, OngletsCrm } from "../../composants/Crm";
import { usePeut } from "../../composants/Session";
import { euros } from "../../utils/prix";
import { formatDelai, formatPourcentage, LIBELLES_ETAPE } from "../../utils/crm";

/** Tableau de bord du CRM : pipeline, mes tâches et relances, prochains rendez-vous, indicateurs des RDV assistés. */
export function TableauBordCrm() {
  const peutVendre = usePeut("ventes");
  const [pipeline, setPipeline] = useState<EtapePipeline[] | null>(null);
  const [taches, setTaches] = useState<Activite[] | null>(null);
  const [rdv, setRdv] = useState<Activite[] | null>(null);
  const [indicateurs, setIndicateurs] = useState<IndicateursCrm | null>(null);
  const [erreur, setErreur] = useState<ErreurAffichee | null>(null);

  const chargerTaches = (signal?: AbortSignal) =>
    api.listerActivites({ aFaire: true, mesActivites: true }, signal).then((l) => setTaches(l.filter((a) => a.type !== "RDV" || a.enRetard))); // RDV passés non clos : compte rendu à faire

  useEffect(() => {
    const ctrl = new AbortController();
    const debutJour = new Date();
    debutJour.setHours(0, 0, 0, 0);
    Promise.all([
      api.pipeline(ctrl.signal).then(setPipeline),
      chargerTaches(ctrl.signal),
      api.listerActivites({ type: "RDV", aFaire: true, du: debutJour.toISOString() }, ctrl.signal).then((l) => setRdv(l.slice(0, 10))),
      api.indicateursCrm(ctrl.signal).then(setIndicateurs),
    ]).catch((e: unknown) => {
      if (!ctrl.signal.aborted) setErreur(versErreur(e));
    });
    return () => ctrl.abort();
  }, []);

  async function marquer(a: Activite, faite: boolean) {
    setErreur(null);
    setTaches((l) => l?.map((x) => (x.id === a.id ? { ...x, faite } : x)) ?? null);
    try {
      await api.modifierActivite(a.id, { faite });
    } catch (e) {
      setErreur(versErreur(e));
      setTaches((l) => l?.map((x) => (x.id === a.id ? { ...x, faite: !faite } : x)) ?? null);
    }
  }

  const enRetard = taches?.filter((t) => !t.faite && t.enRetard).length ?? 0;

  return (
    <section className="page-crm">
      <div className="titre-page">
        <h1>Tableau de bord</h1>
        {peutVendre && (
          <div className="actions">
            <Link to={lienNouvelleActivite({ type: "TACHE", retour: "/crm" })} className="bouton">
              Nouvelle tâche
            </Link>
            <Link to={lienNouvelleActivite({ type: "RDV", retour: "/crm" })} className="bouton">
              Nouveau RDV
            </Link>
            <Link to="/crm/opportunites/nouvelle" className="bouton principal">
              Nouvelle opportunité
            </Link>
          </div>
        )}
      </div>
      <OngletsCrm />
      <AlerteErreur erreur={erreur} />

      <section className="bloc">
        <div className="titre-bloc">
          <h2>Pipeline</h2>
          <Link to="/crm/opportunites" className="petit-lien">
            Toutes les opportunités
          </Link>
        </div>
        {!pipeline ? (
          <p className="discret">Chargement…</p>
        ) : (
          <ol className="pipeline">
            {pipeline.map((p) => (
              <li key={p.etape} className={`etape-${p.etape.toLowerCase()}`}>
                <Link to={`/crm/opportunites?etape=${p.etape}`}>
                  <span className="pipeline-etape">{LIBELLES_ETAPE[p.etape]}</span>
                  <span className="pipeline-nombre">
                    {p.nombre} opportunité{p.nombre > 1 ? "s" : ""}
                  </span>
                  <span className="pipeline-montant">{euros(p.montantHT)} HT</span>
                </Link>
              </li>
            ))}
          </ol>
        )}
        <p className="aide">Opportunités en cours, et celles gagnées ou perdues cette année. Montants estimés.</p>
      </section>

      <div className="deux-colonnes">
        <section className="bloc">
          <div className="titre-bloc">
            <h2>
              Mes tâches et relances
              {enRetard > 0 && <span className="badge retard-badge">{enRetard} en retard</span>}
            </h2>
          </div>
          {!taches ? (
            <p className="discret">Chargement…</p>
          ) : (
            <ListeActivites activites={taches} afficherClient onFait={peutVendre ? marquer : undefined} vide="Rien à faire pour l'instant." />
          )}
        </section>

        <section className="bloc">
          <div className="titre-bloc">
            <h2>Prochains rendez-vous</h2>
          </div>
          {!rdv ? <p className="discret">Chargement…</p> : <ListeActivites activites={rdv} afficherClient vide="Aucun rendez-vous à venir." />}
        </section>
      </div>

      <section className="bloc">
        <h2>Rendez-vous assistés</h2>
        {!indicateurs ? (
          <p className="discret">Chargement…</p>
        ) : (
          <div className="compteurs compteurs-crm">
            <div className="compteur">
              <span className="valeur">{indicateurs.rdvAssistes}</span>
              <span>RDV assistés validés</span>
            </div>
            <div className="compteur">
              <span className="valeur">{formatDelai(indicateurs.delaiMedianHeures)}</span>
              <span>Délai médian RDV → devis</span>
            </div>
            <div className="compteur">
              <span className="valeur">{formatPourcentage(indicateurs.partLignesConservees)}</span>
              <span>Lignes proposées par l'IA conservées</span>
            </div>
            <div className="compteur">
              <span className="valeur">{formatPourcentage(indicateurs.tauxTransformationDevis)}</span>
              <span>Devis acceptés (sur acceptés + refusés)</span>
            </div>
          </div>
        )}
      </section>
    </section>
  );
}
