import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { api, ErreurApi } from "../../api";
import type { EtapeOpportunite, OpportuniteDetail, OpportuniteSaisie } from "../../types";
import { AlerteErreur, versErreur, type ErreurAffichee } from "../../composants/AlerteErreur";
import { Champ } from "../../composants/Champ";
import { ChoixClient, type ClientChoisi } from "../../composants/ChoixClient";
import { BadgeEtape, lienNouvelleActivite, ListeActivites, useCollegues } from "../../composants/Crm";
import { BadgeStatut } from "../../composants/BadgeStatut";
import { usePeut, useSession } from "../../composants/Session";
import { euros } from "../../utils/prix";
import { champsModifies, ETAPES, LIBELLES_ETAPE, problemeOpportunite } from "../../utils/crm";
import { dateCourte } from "../ListePieces";

interface Formulaire {
  tiersId: string;
  titre: string;
  etape: EtapeOpportunite;
  montantEstimeHT: string;
  dateCloturePrevue: string;
  commercialId: string;
  motifPerte: string;
  notes: string;
}

const depuisOpportunite = (o: OpportuniteDetail): Formulaire => ({
  tiersId: o.tiersId,
  titre: o.titre,
  etape: o.etape,
  montantEstimeHT: o.montantEstimeHT == null ? "" : String(o.montantEstimeHT).replace(".", ","),
  dateCloturePrevue: o.dateCloturePrevue ? o.dateCloturePrevue.slice(0, 10) : "",
  commercialId: o.commercialId ?? "",
  motifPerte: o.motifPerte ?? "",
  notes: o.notes ?? "",
});

const ouNull = (s: string) => (s.trim() ? s.trim() : null);

function versApi(f: Formulaire): OpportuniteSaisie {
  const montant = f.montantEstimeHT.trim() ? Number(f.montantEstimeHT.replace(/\s/g, "").replace(",", ".")) : null;
  return {
    tiersId: f.tiersId,
    titre: f.titre.trim(),
    etape: f.etape,
    montantEstimeHT: montant,
    dateCloturePrevue: f.dateCloturePrevue ? `${f.dateCloturePrevue}T12:00:00.000Z` : null,
    commercialId: f.commercialId || null,
    motifPerte: ouNull(f.motifPerte),
    notes: ouNull(f.notes),
  };
}

export function FicheOpportunite() {
  const { id } = useParams();
  return <EditeurOpportunite key={id ?? "nouvelle"} id={id} />;
}

/** Fiche opportunité : édition partielle (motif obligatoire si perdue), activités et devis liés. */
function EditeurOpportunite({ id }: { id?: string }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const { utilisateur } = useSession();
  const peutVendre = usePeut("ventes");
  const creation = !id;
  const [opp, setOpp] = useState<OpportuniteDetail | null>(null);
  const [client, setClient] = useState<ClientChoisi | null>(null);
  const [form, setForm] = useState<Formulaire>({
    tiersId: "",
    titre: "",
    etape: "DECOUVERTE",
    montantEstimeHT: "",
    dateCloturePrevue: "",
    commercialId: utilisateur.id,
    motifPerte: "",
    notes: "",
  });
  const [chargement, setChargement] = useState(true);
  const [erreurChargement, setErreurChargement] = useState<string | null>(null);
  const [erreur, setErreur] = useState<ErreurAffichee | null>(null);
  const [succes, setSucces] = useState<string | null>((location.state as { succes?: string } | null)?.succes ?? null);
  const [envoi, setEnvoi] = useState(false);
  const collegues = useCollegues(opp?.commercial ?? null);

  useEffect(() => {
    const ctrl = new AbortController();
    const clientParam = params.get("client");
    const charger = async () => {
      if (id) {
        const o = await api.lireOpportunite(id, ctrl.signal);
        setOpp(o);
        setForm(depuisOpportunite(o));
        if (o.tiers) setClient(o.tiers);
      } else if (clientParam) {
        const t = await api.lireClient(clientParam, ctrl.signal);
        setClient(t);
        setForm((f) => ({ ...f, tiersId: t.id }));
      }
    };
    charger()
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) setErreurChargement(e instanceof ErreurApi && e.statut === 404 ? "Opportunité introuvable." : versErreur(e).message);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setChargement(false);
      });
    return () => ctrl.abort();
  }, [id]);

  const maj = <K extends keyof Formulaire>(k: K, v: Formulaire[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setSucces(null);
  };

  async function enregistrer(e: FormEvent) {
    e.preventDefault();
    setErreur(null);
    setSucces(null);
    const probleme = problemeOpportunite({ ...form, motifPerte: form.motifPerte });
    if (probleme) return setErreur({ message: probleme, details: [] });
    const donnees = versApi(form);
    if (donnees.montantEstimeHT != null && !Number.isFinite(donnees.montantEstimeHT)) return setErreur({ message: "Montant estimé : nombre attendu (ex. 1 500 ou 1500,50).", details: [] });
    setEnvoi(true);
    try {
      if (creation) {
        const o = await api.creerOpportunite(donnees);
        navigate(`/crm/opportunites/${o.id}`, { replace: true, state: { succes: "Opportunité créée." } });
      } else {
        const diff = champsModifies(versApi(depuisOpportunite(opp!)) as unknown as Record<string, unknown>, donnees as unknown as Record<string, unknown>);
        if (!Object.keys(diff).length) {
          setSucces("Aucune modification à enregistrer.");
        } else {
          await api.modifierOpportunite(id, diff);
          const o = await api.lireOpportunite(id);
          setOpp(o);
          setForm(depuisOpportunite(o));
          setSucces("Modifications enregistrées.");
        }
      }
    } catch (err) {
      setErreur(versErreur(err));
    } finally {
      setEnvoi(false);
    }
  }

  async function marquer(a: OpportuniteDetail["activites"][number], faite: boolean) {
    try {
      await api.modifierActivite(a.id, { faite });
      setOpp((o) => (o ? { ...o, activites: o.activites.map((x) => (x.id === a.id ? { ...x, faite } : x)) } : o));
    } catch (e) {
      setErreur(versErreur(e));
    }
  }

  if (chargement) return <p className="discret">Chargement…</p>;
  if (erreurChargement)
    return (
      <section>
        <p className="alerte erreur" role="alert">{erreurChargement}</p>
        <Link to="/crm/opportunites">Retour aux opportunités</Link>
      </section>
    );

  const retour = id ? `/crm/opportunites/${id}` : undefined;

  return (
    <section className="page-crm">
      <p className="fil">
        <Link to="/crm/opportunites">← Opportunités</Link>
      </p>
      <div className="titre-page">
        <h1>
          {creation ? "Nouvelle opportunité" : opp!.titre}
          {opp && <BadgeEtape etape={opp.etape} />}
        </h1>
        {!creation && peutVendre && (
          <div className="actions">
            <Link to={lienNouvelleActivite({ type: "TACHE", tiersId: opp!.tiersId, opportuniteId: id, retour })} className="bouton">
              Nouvelle tâche
            </Link>
            <Link to={lienNouvelleActivite({ type: "RDV", tiersId: opp!.tiersId, opportuniteId: id, retour })} className="bouton principal">
              Nouveau RDV
            </Link>
          </div>
        )}
      </div>
      {opp?.tiers && (
        <p className="liens-pieces">
          Client : <Link to={`/clients/${opp.tiers.id}/suivi`}>{opp.tiers.raisonSociale}</Link> <span className="discret mono">{opp.tiers.code}</span>
        </p>
      )}

      <form className="formulaire" onSubmit={enregistrer}>
        {!peutVendre && <p className="alerte avertissement">Consultation seule : vous n'avez pas le droit « Ventes ».</p>}
        <fieldset className="enveloppe" disabled={!peutVendre}>
          <fieldset>
            <legend>Opportunité</legend>
            <div className="grille">
              {creation && (
                <div className="champ large">
                  <span className="libelle-champ">
                    Client <span className="requis">*</span>
                  </span>
                  <ChoixClient
                    valeur={client}
                    autoFocus={!client}
                    onChange={(t) => {
                      setClient(t);
                      maj("tiersId", t.id);
                    }}
                  />
                </div>
              )}
              <Champ libelle="Titre" requis large>
                {(idc) => <input id={idc} value={form.titre} onChange={(e) => maj("titre", e.target.value)} maxLength={200} required placeholder="ex. Renouvellement des postes de la comptabilité" />}
              </Champ>
              <Champ libelle="Étape">
                {(idc) => (
                  <select id={idc} value={form.etape} onChange={(e) => maj("etape", e.target.value as EtapeOpportunite)}>
                    {ETAPES.map((x) => (
                      <option key={x} value={x}>
                        {LIBELLES_ETAPE[x]}
                      </option>
                    ))}
                  </select>
                )}
              </Champ>
              <Champ libelle="Montant estimé HT (€)">
                {(idc) => <input id={idc} inputMode="decimal" value={form.montantEstimeHT} onChange={(e) => maj("montantEstimeHT", e.target.value)} placeholder="ex. 4 500" />}
              </Champ>
              <Champ libelle="Date de clôture prévue">
                {(idc) => <input id={idc} type="date" value={form.dateCloturePrevue} onChange={(e) => maj("dateCloturePrevue", e.target.value)} />}
              </Champ>
              <Champ libelle="Commercial">
                {(idc) => (
                  <select id={idc} value={form.commercialId} onChange={(e) => maj("commercialId", e.target.value)}>
                    <option value="">— Personne —</option>
                    {collegues.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.nom}
                      </option>
                    ))}
                  </select>
                )}
              </Champ>
              {form.etape === "PERDUE" && (
                <Champ libelle="Motif de la perte" requis large aide="Obligatoire : prix, délai, concurrent, projet abandonné…" aideErreur={!form.motifPerte.trim()}>
                  {(idc, idAide) => (
                    <input id={idc} value={form.motifPerte} onChange={(e) => maj("motifPerte", e.target.value)} maxLength={500} aria-describedby={idAide} aria-invalid={!form.motifPerte.trim() || undefined} />
                  )}
                </Champ>
              )}
              <Champ libelle="Notes" large>
                {(idc) => <textarea id={idc} rows={3} value={form.notes} onChange={(e) => maj("notes", e.target.value)} maxLength={4000} />}
              </Champ>
            </div>
          </fieldset>
        </fieldset>
        <AlerteErreur erreur={erreur} />
        {succes && (
          <p className="alerte succes" role="status">
            {succes}
          </p>
        )}
        <div className="actions pied">
          {peutVendre && (
            <button type="submit" className="bouton principal" disabled={envoi}>
              {envoi ? "Enregistrement…" : creation ? "Créer l'opportunité" : "Enregistrer"}
            </button>
          )}
          <Link to="/crm/opportunites" className="bouton">
            {creation ? "Annuler" : "Retour à la liste"}
          </Link>
        </div>
      </form>

      {opp && (
        <>
          <section className="bloc">
            <div className="titre-bloc">
              <h2>Activités</h2>
            </div>
            <ListeActivites activites={opp.activites} onFait={peutVendre ? marquer : undefined} vide="Aucune activité liée. Planifiez un rendez-vous ou une tâche." />
          </section>
          <section className="bloc">
            <h2>Devis liés</h2>
            {opp.devis.length === 0 ? (
              <p className="discret">Aucun devis lié. Un devis créé depuis un rendez-vous assisté de cette opportunité y est rattaché automatiquement.</p>
            ) : (
              <div className="table-defilante">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Numéro</th>
                      <th>Date</th>
                      <th className="nombre">Total HT</th>
                      <th>Statut</th>
                    </tr>
                  </thead>
                  <tbody>
                    {opp.devis.map((d) => (
                      <tr key={d.id}>
                        <td className="mono">
                          <Link to={`/devis/${d.id}`}>{d.numero}</Link>
                        </td>
                        <td>{dateCourte(d.date)}</td>
                        <td className="nombre">{euros(d.totalHT)}</td>
                        <td>
                          <BadgeStatut piece={{ type: "DEVIS", statut: d.statut, dateValidite: null }} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </section>
  );
}
