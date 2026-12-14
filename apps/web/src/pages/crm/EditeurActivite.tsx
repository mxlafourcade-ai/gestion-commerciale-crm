import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { api } from "../../api";
import type { Activite, ActiviteSaisie, Contact, Opportunite, TypeActivite } from "../../types";
import { AlerteErreur, versErreur, type ErreurAffichee } from "../../composants/AlerteErreur";
import { Champ } from "../../composants/Champ";
import { ChoixClient, type ClientChoisi } from "../../composants/ChoixClient";
import { lienActivite, lienRdv, useCollegues } from "../../composants/Crm";
import { usePeut, useSession } from "../../composants/Session";
import { OutlookActivite } from "./OutlookActivite";
import { champsModifies, depuisSaisieDateHeure, LIBELLES_ETAPE, LIBELLES_TYPE_ACTIVITE, prochaineHeurePleine, TYPES_ACTIVITE, versSaisieDateHeure } from "../../utils/crm";

interface Formulaire {
  type: TypeActivite;
  tiersId: string;
  opportuniteId: string;
  contactId: string;
  responsableId: string;
  objet: string;
  date: string; // datetime-local
  dureeMinutes: string;
  lieu: string;
  compteRendu: string;
  faite: boolean;
}

const DUREES = [15, 30, 45, 60, 90, 120, 180, 240];

const depuisActivite = (a: Activite): Formulaire => ({
  type: a.type,
  tiersId: a.tiersId,
  opportuniteId: a.opportuniteId ?? "",
  contactId: a.contactId ?? "",
  responsableId: a.responsableId ?? "",
  objet: a.objet,
  date: versSaisieDateHeure(a.date),
  dureeMinutes: a.dureeMinutes == null ? "" : String(a.dureeMinutes),
  lieu: a.lieu ?? "",
  compteRendu: a.compteRendu ?? "",
  faite: a.faite,
});

const ouNull = (s: string) => (s.trim() ? s.trim() : null);

const versApi = (f: Formulaire): ActiviteSaisie => ({
  type: f.type,
  tiersId: f.tiersId,
  opportuniteId: f.opportuniteId || null,
  contactId: f.contactId || null,
  responsableId: f.responsableId || null,
  objet: f.objet.trim(),
  date: depuisSaisieDateHeure(f.date) ?? "",
  dureeMinutes: f.dureeMinutes ? Number(f.dureeMinutes) : null,
  lieu: ouNull(f.lieu),
  compteRendu: ouNull(f.compteRendu),
  faite: f.faite,
});

const OBJETS_PAR_DEFAUT: Record<TypeActivite, string> = { RDV: "Rendez-vous", APPEL: "Appel", EMAIL: "E-mail", TACHE: "", NOTE: "Note" };

export function EditeurActivite() {
  const { id } = useParams();
  return <FormulaireActivite key={id ?? "nouvelle"} id={id} />;
}

/** Création ou modification d'une activité : RDV, appel, e-mail, tâche ou note, liée à un client (et à une opportunité). */
function FormulaireActivite({ id }: { id?: string }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const { utilisateur } = useSession();
  const peutVendre = usePeut("ventes");
  const creation = !id;
  const typeInitial = (TYPES_ACTIVITE as string[]).includes(params.get("type") ?? "") ? (params.get("type") as TypeActivite) : "RDV";
  const [activite, setActivite] = useState<Activite | null>(null);
  const [client, setClient] = useState<ClientChoisi | null>(null);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [opportunites, setOpportunites] = useState<Opportunite[]>([]);
  const [form, setForm] = useState<Formulaire>({
    type: typeInitial,
    tiersId: "",
    opportuniteId: params.get("opportunite") ?? "",
    contactId: "",
    responsableId: utilisateur.id,
    objet: OBJETS_PAR_DEFAUT[typeInitial],
    date: versSaisieDateHeure(prochaineHeurePleine()),
    dureeMinutes: typeInitial === "RDV" ? "60" : "",
    lieu: "",
    compteRendu: "",
    faite: false,
  });
  const [chargement, setChargement] = useState(true);
  const [erreurChargement, setErreurChargement] = useState<string | null>(null);
  const [erreur, setErreur] = useState<ErreurAffichee | null>(null);
  const [succes, setSucces] = useState<string | null>((location.state as { succes?: string } | null)?.succes ?? null);
  const [envoi, setEnvoi] = useState(false);
  const collegues = useCollegues(activite?.responsable && activite.responsableId ? { id: activite.responsableId, nom: activite.responsable.nom } : null);
  const retour = params.get("retour");

  // Chargement : l'activité (retrouvée parmi celles du client) ou le client pré-choisi.
  useEffect(() => {
    const ctrl = new AbortController();
    const tiersId = params.get("client");
    const charger = async () => {
      if (id) {
        if (!tiersId) throw new Error("Activité introuvable.");
        const a = (await api.listerActivites({ tiersId }, ctrl.signal)).find((x) => x.id === id);
        if (!a) throw new Error("Activité introuvable.");
        setActivite(a);
        setForm(depuisActivite(a));
        if (a.tiers) setClient(a.tiers);
      } else if (tiersId) {
        const t = await api.lireClient(tiersId, ctrl.signal);
        setClient(t);
        setForm((f) => ({ ...f, tiersId: t.id }));
      }
    };
    charger()
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) setErreurChargement(e instanceof Error ? e.message : "Activité introuvable.");
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setChargement(false);
      });
    return () => ctrl.abort();
  }, [id]);

  // Contacts et opportunités du client choisi.
  useEffect(() => {
    if (!form.tiersId) {
      setContacts([]);
      setOpportunites([]);
      return;
    }
    const ctrl = new AbortController();
    Promise.all([api.lireClient(form.tiersId, ctrl.signal), api.listerOpportunites({ tiersId: form.tiersId }, ctrl.signal)])
      .then(([t, o]) => {
        setContacts(t.contacts ?? []);
        setOpportunites(o);
      })
      .catch(() => undefined);
    return () => ctrl.abort();
  }, [form.tiersId]);

  const maj = <K extends keyof Formulaire>(k: K, v: Formulaire[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setSucces(null);
  };

  function changerType(type: TypeActivite) {
    setForm((f) => ({
      ...f,
      type,
      objet: !f.objet || Object.values(OBJETS_PAR_DEFAUT).includes(f.objet) ? OBJETS_PAR_DEFAUT[type] : f.objet,
      dureeMinutes: type === "RDV" && !f.dureeMinutes ? "60" : f.dureeMinutes,
    }));
  }

  async function enregistrer(e: FormEvent) {
    e.preventDefault();
    setErreur(null);
    setSucces(null);
    if (!form.tiersId) return setErreur({ message: "Choisissez le client.", details: [] });
    const donnees = versApi(form);
    if (!donnees.date) return setErreur({ message: "Indiquez la date et l'heure.", details: [] });
    setEnvoi(true);
    try {
      if (creation) {
        const a = await api.creerActivite(donnees);
        if (a.type === "RDV") navigate(lienActivite(a), { replace: true, state: { succes: "Rendez-vous enregistré. Le jour J, ouvrez le « Rendez-vous assisté »." } });
        else navigate(retour ?? lienActivite(a), { replace: true, state: { succes: `${LIBELLES_TYPE_ACTIVITE[a.type]} enregistré${a.type === "TACHE" || a.type === "NOTE" ? "e" : ""}.` } });
      } else {
        const diff = champsModifies(versApi(depuisActivite(activite!)) as unknown as Record<string, unknown>, donnees as unknown as Record<string, unknown>);
        if (!Object.keys(diff).length) setSucces("Aucune modification à enregistrer.");
        else {
          await api.modifierActivite(id, diff);
          const a = (await api.listerActivites({ tiersId: form.tiersId })).find((x) => x.id === id);
          if (a) {
            setActivite(a);
            setForm(depuisActivite(a));
          }
          setSucces("Modifications enregistrées.");
        }
      }
    } catch (err) {
      setErreur(versErreur(err));
    } finally {
      setEnvoi(false);
    }
  }

  if (chargement) return <p className="discret">Chargement…</p>;
  if (erreurChargement)
    return (
      <section>
        <p className="alerte erreur" role="alert">{erreurChargement}</p>
        <Link to="/crm">Retour au CRM</Link>
      </section>
    );

  const modificationsEnCours = !!activite && Object.keys(champsModifies(versApi(depuisActivite(activite)) as unknown as Record<string, unknown>, versApi(form) as unknown as Record<string, unknown>)).length > 0;
  const lienRetour = retour ?? (form.opportuniteId ? `/crm/opportunites/${form.opportuniteId}` : form.tiersId ? `/clients/${form.tiersId}/suivi` : "/crm");
  const rdv = form.type === "RDV";

  return (
    <section className="page-crm">
      <p className="fil">
        <Link to={lienRetour}>← Retour</Link>
      </p>
      <div className="titre-page">
        <h1>{creation ? `Nouvelle activité` : activite!.objet}</h1>
        {activite?.type === "RDV" && (
          <div className="actions">
            <Link to={lienRdv(activite)} className="bouton principal">
              {activite.session?.statut === "VALIDEE" ? "Voir le rendez-vous assisté" : "Rendez-vous assisté"}
            </Link>
          </div>
        )}
      </div>
      {succes && (
        <p className="alerte succes" role="status">
          {succes}
        </p>
      )}

      <form className="formulaire" onSubmit={enregistrer}>
        {!peutVendre && <p className="alerte avertissement">Consultation seule : vous n'avez pas le droit « Ventes ».</p>}
        <fieldset className="enveloppe" disabled={!peutVendre}>
          <fieldset>
            <legend>Activité</legend>
            <div className="grille">
              <Champ libelle="Type">
                {(idc) => (
                  <select id={idc} value={form.type} onChange={(e) => changerType(e.target.value as TypeActivite)} disabled={!!activite?.session}>
                    {TYPES_ACTIVITE.map((t) => (
                      <option key={t} value={t}>
                        {LIBELLES_TYPE_ACTIVITE[t]}
                      </option>
                    ))}
                  </select>
                )}
              </Champ>
              <Champ libelle={rdv ? "Date et heure" : form.type === "TACHE" ? "Échéance" : "Date"} requis>
                {(idc) => <input id={idc} type="datetime-local" value={form.date} onChange={(e) => maj("date", e.target.value)} required />}
              </Champ>
              <div className="champ large">
                <span className="libelle-champ">
                  Client <span className="requis">*</span>
                </span>
                <ChoixClient
                  valeur={client}
                  autoFocus={creation && !client}
                  onChange={(t) => {
                    setClient(t);
                    setForm((f) => ({ ...f, tiersId: t.id, opportuniteId: "", contactId: "" }));
                  }}
                />
              </div>
              <Champ libelle="Objet" requis large>
                {(idc) => (
                  <input id={idc} value={form.objet} onChange={(e) => maj("objet", e.target.value)} maxLength={200} required placeholder={form.type === "TACHE" ? "ex. Relancer pour le devis" : undefined} />
                )}
              </Champ>
              <Champ libelle="Opportunité" aide={form.tiersId && !opportunites.length ? "Ce client n'a pas d'opportunité." : null}>
                {(idc, idAide) => (
                  <select id={idc} value={form.opportuniteId} onChange={(e) => maj("opportuniteId", e.target.value)} disabled={!form.tiersId} aria-describedby={idAide}>
                    <option value="">— Aucune —</option>
                    {opportunites.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.titre} ({LIBELLES_ETAPE[o.etape]})
                      </option>
                    ))}
                  </select>
                )}
              </Champ>
              <Champ libelle="Contact" aide={form.tiersId && !contacts.length ? "Aucun contact enregistré pour ce client." : null}>
                {(idc, idAide) => (
                  <select id={idc} value={form.contactId} onChange={(e) => maj("contactId", e.target.value)} disabled={!form.tiersId} aria-describedby={idAide}>
                    <option value="">— Aucun —</option>
                    {contacts.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nom}
                        {c.fonction ? ` — ${c.fonction}` : ""}
                      </option>
                    ))}
                  </select>
                )}
              </Champ>
              <Champ libelle="Responsable">
                {(idc) => (
                  <select id={idc} value={form.responsableId} onChange={(e) => maj("responsableId", e.target.value)}>
                    <option value="">— Personne —</option>
                    {collegues.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.nom}
                      </option>
                    ))}
                  </select>
                )}
              </Champ>
              {(rdv || form.type === "APPEL") && (
                <Champ libelle="Durée">
                  {(idc) => (
                    <select id={idc} value={form.dureeMinutes} onChange={(e) => maj("dureeMinutes", e.target.value)}>
                      <option value="">—</option>
                      {(DUREES.includes(Number(form.dureeMinutes)) || !form.dureeMinutes ? DUREES : [...DUREES, Number(form.dureeMinutes)]).map((d) => (
                        <option key={d} value={d}>
                          {d < 60 ? `${d} min` : `${Math.floor(d / 60)} h${d % 60 ? ` ${d % 60}` : ""}`}
                        </option>
                      ))}
                    </select>
                  )}
                </Champ>
              )}
              {rdv && (
                <Champ libelle="Lieu" large aide="Adresse du client, ou « Teams » pour une visio.">
                  {(idc, idAide) => (
                    <div className="ligne-champ">
                      <input id={idc} value={form.lieu} onChange={(e) => maj("lieu", e.target.value)} maxLength={200} aria-describedby={idAide} placeholder="Adresse ou Teams" />
                      <button type="button" className="bouton petit" onClick={() => maj("lieu", "Teams")}>
                        Teams
                      </button>
                    </div>
                  )}
                </Champ>
              )}
              <Champ libelle={rdv || form.type === "APPEL" ? "Compte rendu" : "Détails"} large>
                {(idc) => <textarea id={idc} rows={5} value={form.compteRendu} onChange={(e) => maj("compteRendu", e.target.value)} maxLength={20000} />}
              </Champ>
              {!creation && form.type !== "NOTE" && (
                <div className="champ large case">
                  <label>
                    <input type="checkbox" checked={form.faite} onChange={(e) => maj("faite", e.target.checked)} /> Fait
                  </label>
                </div>
              )}
            </div>
          </fieldset>
        </fieldset>
        <AlerteErreur erreur={erreur} />
        <div className="actions pied">
          {peutVendre && (
            <button type="submit" className="bouton principal" disabled={envoi}>
              {envoi ? "Enregistrement…" : creation ? "Enregistrer" : "Enregistrer les modifications"}
            </button>
          )}
          <Link to={lienRetour} className="bouton">
            {creation ? "Annuler" : "Retour"}
          </Link>
        </div>
      </form>

      {activite && peutVendre && (activite.type === "RDV" || activite.type === "APPEL") && (
        <OutlookActivite
          key={activite.id}
          activite={activite}
          contacts={contacts}
          modificationsEnCours={modificationsEnCours}
          onMaj={(a) => {
            setActivite(a);
            setForm(depuisActivite(a));
          }}
        />
      )}
    </section>
  );
}
