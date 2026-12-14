import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { api, ErreurApi, messageErreur } from "../../api";
import type { Activite, Contact, EvenementOutlook, Tiers } from "../../types";
import { AlerteErreur, versErreur, type ErreurAffichee } from "../../composants/AlerteErreur";
import { ChoixClient, type ClientChoisi } from "../../composants/ChoixClient";
import { lienActivite, lienRdv, OngletsCrm } from "../../composants/Crm";
import { usePeut, useSession } from "../../composants/Session";
import { formatDuree } from "../../utils/crm";
import {
  activiteDepuisEvenement,
  diagnosticMicrosoft,
  domaineEmail,
  dureeMinutesEvenement,
  grouperParJour,
  periodeAgenda,
  rapprocherParticipants,
  type DiagnosticMicrosoft,
  type Rapprochement,
} from "../../utils/microsoft";
import { AlerteMicrosoft } from "./TranscriptionTeams";

const heure = (iso: string) => new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
const jourLong = (jour: string) => {
  const [a, m, j] = jour.split("-").map(Number);
  return new Date(a, m - 1, j).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
};

/** CRM > Agenda Outlook : les événements des 7 derniers et 14 prochains jours, à importer comme RDV en un clic. */
export function AgendaOutlook() {
  const peutVendre = usePeut("ventes");
  const { utilisateur } = useSession();
  const [evenements, setEvenements] = useState<EvenementOutlook[] | null>(null);
  const [importes, setImportes] = useState<Record<string, Activite>>({});
  const [clients, setClients] = useState<Tiers[]>([]);
  const [domainesInternes, setDomainesInternes] = useState<string[]>([]);
  const [diagnostic, setDiagnostic] = useState<DiagnosticMicrosoft | null>(null);
  const [chargement, setChargement] = useState(true);
  const [ouvert, setOuvert] = useState<string | null>(null);
  const [passes, setPasses] = useState(false);
  const periode = useMemo(() => periodeAgenda(new Date()), []);

  useEffect(() => {
    const ctrl = new AbortController();
    const charger = async () => {
      const etat = await api.etatMicrosoft(ctrl.signal);
      const internes = [domaineEmail(etat.compte?.email), domaineEmail(utilisateur.email)].filter((d): d is string => !!d);
      setDomainesInternes(internes);
      if (!etat.configure) throw new ErreurApi("Microsoft 365 n'est pas configuré.", 503);
      if (!etat.compte) throw new ErreurApi("Compte non relié.", 409);
      const liste = await api.agendaOutlook(periode.du.toISOString(), periode.au.toISOString(), ctrl.signal);
      setEvenements(liste);
      // Les clients (et leurs contacts) servent à proposer le bon client pour chaque événement.
      api
        .listerClients("", ctrl.signal)
        .then((l) => setClients(l.filter((t) => t.type !== "FOURNISSEUR")))
        .catch(() => undefined);
      // RDV déjà importés : on retrouve leur client pour ouvrir la fiche.
      const deja = liste.filter((e) => e.activiteId);
      const activites = await Promise.all(deja.map((e) => api.lireActivite(e.activiteId!, ctrl.signal).catch(() => null)));
      setImportes(Object.fromEntries(activites.filter((a): a is Activite => !!a).map((a) => [a.id, a])));
    };
    charger()
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) setDiagnostic(diagnosticMicrosoft(e instanceof ErreurApi ? e.statut : -1, messageErreur(e), "agenda"));
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setChargement(false);
      });
    return () => ctrl.abort();
  }, [periode, utilisateur.email]);

  const maintenant = Date.now();
  const visibles = (evenements ?? []).filter((e) => passes || new Date(e.fin).getTime() >= maintenant - 12 * 3600_000);
  const nbPasses = (evenements?.length ?? 0) - visibles.length;
  const groupes = grouperParJour(visibles);

  return (
    <section className="page-crm agenda-outlook">
      <div className="titre-page">
        <h1>Agenda Outlook</h1>
        <div className="actions">
          <Link to="/parametres/microsoft" className="bouton">
            Paramètres Microsoft 365
          </Link>
        </div>
      </div>
      <OngletsCrm />
      <p className="discret">
        Votre agenda Outlook du {periode.du.toLocaleDateString("fr-FR")} au {periode.au.toLocaleDateString("fr-FR")}. Importez un rendez-vous pour en faire un RDV du CRM
        (rendez-vous assisté, transcription Teams, suivi du client).
      </p>

      {chargement && <p className="discret">Lecture de l'agenda Outlook…</p>}
      <AlerteMicrosoft diagnostic={diagnostic} />

      {evenements && !evenements.length && <p className="vide">Aucun événement dans votre agenda sur cette période.</p>}
      {nbPasses > 0 && (
        <p>
          <button type="button" className="lien" onClick={() => setPasses(true)}>
            Afficher les {nbPasses} événement{nbPasses > 1 ? "s" : ""} des jours passés
          </button>
        </p>
      )}

      {groupes.map((g) => (
        <div key={g.jour} className="jour-agenda">
          <h2>{jourLong(g.jour)}</h2>
          <ul className="evenements-agenda">
            {g.evenements.map((e) => (
              <EvenementAgenda
                key={e.id}
                evenement={e}
                activite={e.activiteId ? (importes[e.activiteId] ?? null) : null}
                clients={clients}
                domainesInternes={domainesInternes}
                peutVendre={peutVendre}
                ouvert={ouvert === e.id}
                onOuvrir={(o) => setOuvert(o ? e.id : null)}
                onImporte={(a) => {
                  setEvenements((l) => l?.map((x) => (x.id === e.id ? { ...x, activiteId: a.id } : x)) ?? null);
                  setImportes((m) => ({ ...m, [a.id]: a }));
                  setOuvert(null);
                }}
              />
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

function EvenementAgenda(props: {
  evenement: EvenementOutlook;
  activite: Activite | null;
  clients: Tiers[];
  domainesInternes: string[];
  peutVendre: boolean;
  ouvert: boolean;
  onOuvrir: (o: boolean) => void;
  onImporte: (a: Activite) => void;
}) {
  const e = props.evenement;
  const duree = dureeMinutesEvenement(e.debut, e.fin);
  const externes = e.participants.filter((p) => {
    const d = domaineEmail(p.email);
    return !d || !props.domainesInternes.includes(d);
  });
  return (
    <li className={`evenement-agenda${e.activiteId ? " importe" : ""}`}>
      <div className="evenement-entete">
        <div className="evenement-heure">
          <strong>{heure(e.debut)}</strong>
          <span className="discret">{duree ? formatDuree(duree) : ""}</span>
        </div>
        <div className="evenement-corps">
          <div className="activite-titre">
            <strong>{e.objet?.trim() || "(sans objet)"}</strong>
            {e.teamsJoinUrl && <span className="badge type-activite type-rdv">Teams</span>}
          </div>
          <div className="discret">
            {e.teamsJoinUrl ? "Réunion Teams" : (e.lieu ?? "Lieu non précisé")}
            {externes.length > 0 && ` · ${externes.map((p) => p.nom || p.email).join(", ")}`}
          </div>
        </div>
        <div className="evenement-actions">
          {e.activiteId ? (
            props.activite ? (
              <>
                <Link to={lienActivite(props.activite)} className="bouton petit">
                  RDV importé{props.activite.tiers ? ` · ${props.activite.tiers.raisonSociale}` : ""}
                </Link>
                <Link to={lienRdv(props.activite)} className="bouton petit">
                  Rendez-vous assisté
                </Link>
              </>
            ) : (
              <span className="badge statut statut-accepte">Déjà importé</span>
            )
          ) : (
            props.peutVendre &&
            !props.ouvert && (
              <button type="button" className="bouton petit principal" onClick={() => props.onOuvrir(true)}>
                Créer le RDV
              </button>
            )
          )}
          {e.lienOutlook && (
            <a href={e.lienOutlook} target="_blank" rel="noreferrer" className="lien-outlook">
              Ouvrir dans Outlook
            </a>
          )}
        </div>
      </div>
      {props.ouvert && !e.activiteId && (
        <ImportEvenement evenement={e} clients={props.clients} domainesInternes={props.domainesInternes} onAnnuler={() => props.onOuvrir(false)} onImporte={props.onImporte} />
      )}
    </li>
  );
}

/** Choix du client (proposé d'après les participants), puis création du RDV lié à l'événement Outlook. */
function ImportEvenement(props: { evenement: EvenementOutlook; clients: Tiers[]; domainesInternes: string[]; onAnnuler: () => void; onImporte: (a: Activite) => void }) {
  const e = props.evenement;
  const proposition: Rapprochement | null = useMemo(
    () => rapprocherParticipants(e.participants, props.clients, props.domainesInternes),
    [e.participants, props.clients, props.domainesInternes],
  );
  const [client, setClient] = useState<ClientChoisi | null>(null);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [contactId, setContactId] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<ErreurAffichee | null>(null);

  // Contacts du client choisi ; celui dont l'adresse figure parmi les participants est présélectionné.
  useEffect(() => {
    if (!client) return setContacts([]);
    const ctrl = new AbortController();
    api
      .lireClient(client.id, ctrl.signal)
      .then((t) => {
        const liste = t.contacts ?? [];
        setContacts(liste);
        const adresses = e.participants.map((p) => p.email.toLowerCase());
        setContactId(liste.find((c) => c.email && adresses.includes(c.email.toLowerCase()))?.id ?? "");
      })
      .catch(() => undefined);
    return () => ctrl.abort();
  }, [client, e.participants]);

  function choisirProposition(p: Rapprochement) {
    const t = props.clients.find((c) => c.id === p.tiersId);
    if (t) setClient(t);
  }

  async function creer() {
    if (!client) return setErreur({ message: "Choisissez le client.", details: [] });
    setErreur(null);
    setEnvoi(true);
    try {
      const a = await api.creerActivite(activiteDepuisEvenement(e, client.id, contactId || null));
      props.onImporte({ ...a, tiers: { id: client.id, code: client.code, raisonSociale: client.raisonSociale } });
    } catch (err) {
      setErreur(versErreur(err));
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <div className="import-evenement">
      {proposition && !client && (
        <p className="proposition-client">
          <span>
            Client probable : <strong>{proposition.raisonSociale}</strong>{" "}
            <span className="discret">
              ({proposition.motif === "contact" ? `${proposition.contactNom}, ${proposition.email}` : `même domaine que ${proposition.email}`})
            </span>
          </span>
          <button type="button" className="bouton petit principal" onClick={() => choisirProposition(proposition)}>
            Choisir {proposition.raisonSociale}
          </button>
        </p>
      )}
      <div className="grille">
        <div className="champ large">
          <span className="libelle-champ">
            Client <span className="requis">*</span>
          </span>
          <ChoixClient key={client?.id ?? "aucun"} valeur={client} autoFocus={!proposition && !client} onChange={(t) => setClient(t)} />
        </div>
        {client && (
          <div className="champ">
            <label htmlFor={`contact-${e.id}`}>Contact</label>
            <select id={`contact-${e.id}`} value={contactId} onChange={(x) => setContactId(x.target.value)}>
              <option value="">— Aucun —</option>
              {contacts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nom}
                  {c.email ? ` (${c.email})` : ""}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
      <p className="aide">
        Le RDV reprend l'objet, la date, la durée et le lieu de l'événement{e.teamsJoinUrl ? ", ainsi que le lien Teams (pour récupérer la transcription)" : ""}.
      </p>
      <AlerteErreur erreur={erreur} />
      <div className="actions">
        <button type="button" className="bouton principal" onClick={() => void creer()} disabled={envoi || !client}>
          {envoi ? "Création…" : "Créer le RDV"}
        </button>
        <button type="button" className="bouton" onClick={props.onAnnuler} disabled={envoi}>
          Annuler
        </button>
      </div>
    </div>
  );
}
