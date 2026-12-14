import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { api } from "../api";
import type { EtatMicrosoft } from "../types";
import { AlerteErreur, versErreur, type ErreurAffichee } from "../composants/AlerteErreur";
import { resultatLiaison } from "../utils/microsoft";

/**
 * Paramètres > Microsoft 365 : chaque utilisateur relie son propre compte (Outlook et Teams).
 * La liaison passe par la page de connexion de Microsoft : le logiciel ne voit jamais le mot de passe.
 */
export function ParametresMicrosoft() {
  const [params, setParams] = useSearchParams();
  const [etat, setEtat] = useState<EtatMicrosoft | null>(null);
  const [erreur, setErreur] = useState<ErreurAffichee | null>(null);
  const [retour] = useState(() => resultatLiaison(params.get("resultat")));
  const [envoi, setEnvoi] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  // Le résultat de la liaison n'est lu qu'une fois : on le retire de l'adresse (un rechargement ne le réaffiche pas).
  useEffect(() => {
    if (params.has("resultat")) setParams({}, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const charger = (signal?: AbortSignal) =>
    api
      .etatMicrosoft(signal)
      .then(setEtat)
      .catch((e: unknown) => {
        if (!signal?.aborted) setErreur(versErreur(e));
      });

  useEffect(() => {
    const ctrl = new AbortController();
    void charger(ctrl.signal);
    return () => ctrl.abort();
  }, []);

  function relier() {
    setEnvoi(true);
    // Navigation pleine page : l'API redirige vers la page de connexion Microsoft, qui revient ici.
    window.location.assign("/api/microsoft/connexion");
  }

  async function delier() {
    if (!window.confirm("Délier votre compte Microsoft 365 ? Le logiciel n'aura plus accès à votre agenda ni à vos transcriptions Teams.")) return;
    setErreur(null);
    setMessage(null);
    setEnvoi(true);
    try {
      await api.delierMicrosoft();
      setMessage("Votre compte Microsoft 365 est délié.");
      await charger();
    } catch (e) {
      setErreur(versErreur(e));
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <section className="page-parametres-microsoft">
      <h1>Microsoft 365</h1>
      {retour && (
        <p className={`alerte ${retour.succes ? "succes" : "erreur"}`} role={retour.succes ? "status" : "alert"}>
          {retour.succes ? retour.message : `La liaison n'a pas abouti : ${retour.message}`}
        </p>
      )}
      {message && (
        <p className="alerte succes" role="status">
          {message}
        </p>
      )}
      <AlerteErreur erreur={erreur} />

      {!etat && !erreur && <p className="discret">Chargement…</p>}

      {etat && !etat.configure && (
        <div className="bloc">
          <h2>Pas encore disponible</h2>
          <p className="alerte avertissement">Microsoft 365 n'est pas configuré sur le serveur.</p>
          <p>
            Un administrateur doit d'abord déclarer le logiciel dans Microsoft 365 (Microsoft Entra) puis renseigner les réglages <code>MICROSOFT_…</code> du serveur, en
            suivant le guide <code>deploiement/MICROSOFT-365.md</code>. Ensuite, chacun pourra relier son compte depuis cette page.
          </p>
        </div>
      )}

      {etat?.configure && (
        <div className="bloc">
          <h2>Votre compte</h2>
          {etat.compte ? (
            <>
              <p className="compte-relie">
                <span className="badge statut statut-accepte">Relié</span> <strong>{etat.compte.email}</strong>
                <span className="discret"> · depuis le {new Date(etat.compte.relieLe).toLocaleDateString("fr-FR")}</span>
              </p>
              <div className="actions">
                <button type="button" className="bouton" onClick={relier} disabled={envoi}>
                  Relier un autre compte
                </button>
                <button type="button" className="bouton danger" onClick={() => void delier()} disabled={envoi}>
                  Délier
                </button>
              </div>
            </>
          ) : (
            <>
              <p>Aucun compte relié pour l'instant.</p>
              <div className="actions">
                <button type="button" className="bouton principal" onClick={relier} disabled={envoi}>
                  {envoi ? "Ouverture de Microsoft…" : "Relier mon compte Microsoft 365"}
                </button>
              </div>
              <p className="aide">
                Vous allez être dirigé vers la page de connexion de Microsoft. Connectez-vous avec votre adresse professionnelle et acceptez les autorisations : vous
                reviendrez ensuite ici.
              </p>
            </>
          )}
        </div>
      )}

      {etat?.configure && (
        <div className="bloc">
          <h2>Ce que permet la liaison</h2>
          <ul className="liste-puces">
            <li>
              Mettre un rendez-vous ou un appel dans <strong>votre agenda Outlook</strong>, avec une réunion Teams et l'invitation du contact (depuis la fiche de l'activité).
            </li>
            <li>
              <strong>Importer vos rendez-vous</strong> depuis l'agenda Outlook dans le CRM (<Link to="/crm/agenda">CRM &gt; Agenda Outlook</Link>).
            </li>
            <li>
              <strong>Récupérer la transcription Teams</strong> d'une réunion dans le rendez-vous assisté, sans télécharger de fichier.
            </li>
          </ul>
          <p className="aide">
            Le logiciel n'agit que sur votre compte, avec vos droits, et ne voit jamais votre mot de passe. L'accès est conservé chiffré sur le serveur ; « Délier » le
            supprime. Vous pouvez aussi le retirer depuis votre compte Microsoft (Mes applications).
          </p>
        </div>
      )}
    </section>
  );
}
