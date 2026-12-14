import { useState } from "react";
import { api, ErreurApi, messageErreur } from "../../api";
import type { Activite, Contact } from "../../types";
import { diagnosticMicrosoft, type DiagnosticMicrosoft } from "../../utils/microsoft";
import { AlerteMicrosoft } from "./TranscriptionTeams";

/** Bouton « copier » avec confirmation (presse-papiers indisponible : le lien reste sélectionnable). */
export function BoutonCopier({ texte, libelle = "Copier" }: { texte: string; libelle?: string }) {
  const [copie, setCopie] = useState<boolean | null>(null);
  return (
    <button
      type="button"
      className="bouton petit"
      onClick={() => {
        if (!navigator.clipboard) return setCopie(false);
        navigator.clipboard.writeText(texte).then(
          () => setCopie(true),
          () => setCopie(false),
        );
      }}
    >
      {copie === true ? "Copié ✔" : copie === false ? "Copie impossible : sélectionnez le lien" : libelle}
    </button>
  );
}

/**
 * Place le RDV ou l'appel dans l'agenda Outlook de l'utilisateur (ou le met à jour), avec une réunion Teams
 * et l'invitation du contact si demandé.
 */
export function OutlookActivite(props: { activite: Activite; contacts: Contact[]; modificationsEnCours: boolean; onMaj: (a: Activite) => void }) {
  const a = props.activite;
  const contact = props.contacts.find((c) => c.id === a.contactId) ?? null;
  const [teams, setTeams] = useState(!!a.teamsJoinUrl || a.lieu?.trim().toLowerCase() === "teams");
  const [inviter, setInviter] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [diagnostic, setDiagnostic] = useState<DiagnosticMicrosoft | null>(null);
  const [lienOutlook, setLienOutlook] = useState<string | null>(null);
  const [succes, setSucces] = useState<string | null>(null);
  const dejaPlace = !!a.outlookEventId;

  async function envoyer() {
    setDiagnostic(null);
    setSucces(null);
    setEnvoi(true);
    try {
      const r = await api.mettreDansOutlook(a.id, { teams, inviterContact: inviter && !!contact?.email });
      const { lienOutlook: lien, ...maj } = r;
      setLienOutlook(lien);
      const invite = inviter && contact?.email ? ` ${contact.nom} reçoit une invitation à ${contact.email}.` : "";
      setSucces(`${dejaPlace ? "Rendez-vous mis à jour dans votre agenda Outlook." : "Rendez-vous ajouté à votre agenda Outlook."}${invite}`);
      props.onMaj({ ...a, ...maj });
    } catch (e) {
      setDiagnostic(diagnosticMicrosoft(e instanceof ErreurApi ? e.statut : -1, messageErreur(e), "outlook"));
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <section className="bloc bloc-outlook" aria-labelledby="titre-outlook">
      <h2 id="titre-outlook">Agenda Outlook</h2>
      {dejaPlace ? (
        <p className="discret">Ce rendez-vous est dans votre agenda Outlook. Après une modification (date, durée, lieu…), mettez-le à jour.</p>
      ) : (
        <p className="discret">Ajoutez ce rendez-vous à votre agenda Outlook, avec une réunion Teams si besoin.</p>
      )}
      <div className="cases-outlook">
        <label>
          <input type="checkbox" checked={teams} onChange={(e) => setTeams(e.target.checked)} disabled={envoi} /> Réunion Teams
        </label>
        <label className={contact?.email ? undefined : "inactif"}>
          <input type="checkbox" checked={inviter && !!contact?.email} onChange={(e) => setInviter(e.target.checked)} disabled={envoi || !contact?.email} /> Inviter le contact
          {contact?.email ? <span className="discret"> ({contact.nom}, {contact.email})</span> : <span className="discret"> ({contact ? `${contact.nom} n'a pas d'adresse e-mail` : "aucun contact choisi"})</span>}
        </label>
      </div>
      {props.modificationsEnCours && <p className="alerte avertissement petit-alerte">Enregistrez d'abord vos modifications : c'est la version enregistrée qui part dans Outlook.</p>}
      <div className="actions">
        <button type="button" className="bouton principal" onClick={() => void envoyer()} disabled={envoi || props.modificationsEnCours}>
          {envoi ? "Envoi vers Outlook…" : dejaPlace ? "Mettre à jour dans Outlook" : "Mettre dans mon agenda Outlook"}
        </button>
      </div>
      {succes && (
        <p className="alerte succes" role="status">
          {succes}
        </p>
      )}
      <AlerteMicrosoft diagnostic={diagnostic} />
      {(a.teamsJoinUrl || lienOutlook) && (
        <dl className="liens-outlook">
          {a.teamsJoinUrl && (
            <div>
              <dt>Lien de la réunion Teams</dt>
              <dd>
                <a href={a.teamsJoinUrl} target="_blank" rel="noreferrer" className="lien-long">
                  {a.teamsJoinUrl}
                </a>
                <BoutonCopier texte={a.teamsJoinUrl} libelle="Copier le lien Teams" />
              </dd>
            </div>
          )}
          {lienOutlook && (
            <div>
              <dt>Dans Outlook</dt>
              <dd>
                <a href={lienOutlook} target="_blank" rel="noreferrer">
                  Ouvrir l'événement dans Outlook
                </a>
              </dd>
            </div>
          )}
        </dl>
      )}
    </section>
  );
}
