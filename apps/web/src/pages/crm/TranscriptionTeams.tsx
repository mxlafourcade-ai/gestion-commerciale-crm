import { useState } from "react";
import { Link } from "react-router";
import { api, ErreurApi, messageErreur } from "../../api";
import type { SessionRdv } from "../../types";
import { diagnosticMicrosoft, normaliserLienTeams, type DiagnosticMicrosoft } from "../../utils/microsoft";

/** Bloc d'erreur Microsoft 365, avec le lien vers Paramètres > Microsoft 365 quand il faut relier son compte. */
export function AlerteMicrosoft({ diagnostic }: { diagnostic: DiagnosticMicrosoft | null }) {
  if (!diagnostic) return null;
  return (
    <div className="alerte erreur" role="alert">
      <p>
        <strong>{diagnostic.titre}</strong> {diagnostic.detail}
      </p>
      {diagnostic.versParametres && (
        <p>
          <Link to="/parametres/microsoft">Ouvrir Paramètres &gt; Microsoft 365</Link>
        </p>
      )}
    </div>
  );
}

/**
 * Récupération de la transcription Teams par Microsoft 365 : avec le lien de la réunion enregistré sur le RDV,
 * ou collé par l'utilisateur. Le texte est renvoyé pour relecture.
 */
export function RecuperationTeams(props: { session: SessionRdv; desactive: boolean; onTexte: (texte: string) => void; onOccupe: (occupe: boolean) => void }) {
  const lienEnregistre = props.session.activite.teamsJoinUrl ?? null;
  const [lien, setLien] = useState("");
  const [enCours, setEnCours] = useState(false);
  const [diagnostic, setDiagnostic] = useState<DiagnosticMicrosoft | null>(null);
  const [lienInvalide, setLienInvalide] = useState(false);

  async function recuperer() {
    setDiagnostic(null);
    setLienInvalide(false);
    let lienTeams: string | undefined;
    if (!lienEnregistre) {
      const l = normaliserLienTeams(lien);
      if (!l) return setLienInvalide(true);
      lienTeams = l;
    }
    setEnCours(true);
    props.onOccupe(true);
    try {
      const r = await api.transcriptionTeams(props.session.id, lienTeams);
      props.onTexte(r.texte);
    } catch (e) {
      setDiagnostic(diagnosticMicrosoft(e instanceof ErreurApi ? e.statut : -1, messageErreur(e), "teams"));
    } finally {
      setEnCours(false);
      props.onOccupe(false);
    }
  }

  return (
    <div className="recuperation-teams">
      {lienEnregistre ? (
        <p className="discret">Ce rendez-vous est une réunion Teams : la transcription peut être récupérée directement depuis Microsoft 365.</p>
      ) : (
        <div className="champ">
          <label htmlFor="lien-teams">Lien de la réunion Teams</label>
          <input
            id="lien-teams"
            type="url"
            inputMode="url"
            value={lien}
            onChange={(e) => {
              setLien(e.target.value);
              setLienInvalide(false);
            }}
            placeholder="https://teams.microsoft.com/l/meetup-join/…"
            aria-invalid={lienInvalide}
            aria-describedby="lien-teams-aide"
            disabled={enCours || props.desactive}
          />
          <small id="lien-teams-aide" className={lienInvalide ? "aide erreur" : "aide"}>
            {lienInvalide
              ? "Ce n'est pas un lien de réunion Teams : copiez le lien « Rejoindre la réunion » de l'invitation."
              : "Dans Outlook ou Teams, clic droit sur « Rejoindre la réunion » > Copier le lien, puis collez-le ici."}
          </small>
        </div>
      )}
      <div className="actions">
        <button type="button" className="bouton principal" onClick={() => void recuperer()} disabled={enCours || props.desactive || (!lienEnregistre && !lien.trim())}>
          {enCours ? "Récupération…" : "Récupérer la transcription Teams"}
        </button>
      </div>
      {enCours && (
        <p className="attente" role="status">
          <span className="roue" aria-hidden="true" /> Lecture de la transcription dans Microsoft 365…
        </p>
      )}
      <AlerteMicrosoft diagnostic={diagnostic} />
    </div>
  );
}
