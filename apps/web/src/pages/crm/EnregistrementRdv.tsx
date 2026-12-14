import { useEffect, useRef, useState } from "react";
import { api, ErreurApi, messageErreur } from "../../api";
import type { SessionRdv } from "../../types";
import { fileAudio, stockageLocalDisponible } from "../../composants/EnvoiAudio";
import { LIBELLES_CONSENTEMENT } from "../../utils/crm";
import {
  choisirTypeMime,
  chronoArrete,
  DEBIT_AUDIO,
  demarrerChrono,
  dureeChrono,
  formatChrono,
  formatTaille,
  messageErreurMicro,
  messageErreurTranscription,
  niveauSonore,
  pauseChrono,
  problemeCompatibilite,
  reprendreChrono,
  type Chrono,
} from "../../utils/audio";
import { estHorsLigne, type InfosEnAttente, type ResultatEnvoi } from "../../utils/fileAudio";

type Etat =
  | { type: "verification" }
  | { type: "pret" }
  | { type: "demarrage" }
  | { type: "enregistrement" }
  | { type: "pause" }
  | { type: "finalisation" }
  | { type: "depot"; progression: number }
  | { type: "attente"; infos: InfosEnAttente | null; horsLigne: boolean; erreur: string | null }
  | { type: "depose"; le: string | null; precedent: boolean; transcrit: boolean }
  | { type: "transcription"; le: string | null; precedent: boolean };

/** Ressources du navigateur à libérer à l'arrêt (micro, analyse du niveau, écran maintenu allumé). */
interface Materiel {
  flux: MediaStream;
  enregistreur: MediaRecorder;
  contexte: AudioContext | null;
  analyseur: AnalyserNode | null;
  verrouEcran: WakeLockSentinel | null;
  morceaux: Blob[];
}

const dateHeure = (iso: string | number) => new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

/**
 * Enregistrement du rendez-vous sur place (accord du client obligatoire) : micro, dépôt chiffré sur le serveur,
 * transcription, puis texte à relire. Sans réseau, l'enregistrement est gardé chiffré sur l'appareil et renvoyé au retour de la connexion.
 */
export function EnregistrementRdv(props: { session: SessionRdv; onTexte: (texte: string) => void; onOccupe: (occupe: boolean) => void; desactive: boolean }) {
  const sid = props.session.id;
  const [etat, setEtat] = useState<Etat>({ type: "verification" });
  const [erreur, setErreur] = useState<string | null>(null);
  const [erreurTranscription, setErreurTranscription] = useState<{ titre: string; detail: string } | null>(null);
  const [maintenant, setMaintenant] = useState(() => Date.now());
  const [niveau, setNiveau] = useState(0);
  const [silence, setSilence] = useState(false);
  const [secondesTranscription, setSecondesTranscription] = useState(0);
  const chrono = useRef<Chrono>(chronoArrete());
  const materiel = useRef<Materiel | null>(null);
  const dernierSon = useRef(0);
  const secours = useRef<{ audio: Blob; dureeMs: number } | null>(null); // si le stockage local est impossible
  const monte = useRef(true);
  const onOccupe = useRef(props.onOccupe);
  onOccupe.current = props.onOccupe;

  const enregistre = etat.type === "enregistrement" || etat.type === "pause";
  const occupe = enregistre || ["demarrage", "finalisation", "depot", "transcription"].includes(etat.type);

  useEffect(() => onOccupe.current(occupe), [occupe]);

  // État au chargement : enregistrement resté sur l'appareil, ou déjà déposé sur le serveur.
  useEffect(() => {
    monte.current = true;
    fileAudio()
      .infos(sid)
      .catch(() => null)
      .then((infos) => {
        if (!monte.current) return;
        if (infos) {
          setEtat({ type: "attente", infos, horsLigne: navigator.onLine === false, erreur: null });
          if (navigator.onLine !== false) void envoyer();
        } else if (props.session.audioFichier) setEtat({ type: "depose", le: props.session.audioDeposeLe ?? null, precedent: true, transcrit: false });
        else setEtat({ type: "pret" });
      });
    return () => {
      monte.current = false;
      liberer();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sid]);

  // Chronomètre et niveau sonore pendant l'enregistrement.
  useEffect(() => {
    if (!enregistre) return;
    const t = setInterval(() => {
      const n = Date.now();
      setMaintenant(n);
      const m = materiel.current;
      if (m?.analyseur && etat.type === "enregistrement") {
        const donnees = new Uint8Array(m.analyseur.fftSize);
        m.analyseur.getByteTimeDomainData(donnees);
        const v = niveauSonore(donnees);
        setNiveau(v);
        if (v > 0.03) dernierSon.current = n;
        setSilence(n - dernierSon.current > 8000);
      } else setNiveau(0);
    }, 150);
    return () => clearInterval(t);
  }, [enregistre, etat.type]);

  // Retour du réseau : l'enregistrement en attente part tout seul.
  useEffect(() => {
    if (etat.type !== "attente") return;
    const auRetour = () => void envoyer();
    window.addEventListener("online", auRetour);
    return () => window.removeEventListener("online", auRetour);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [etat.type]);

  // Ne pas perdre un enregistrement en cours en fermant la page par erreur.
  useEffect(() => {
    if (!occupe && !(etat.type === "attente" && secours.current)) return;
    const avertir = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", avertir);
    return () => window.removeEventListener("beforeunload", avertir);
  }, [occupe, etat.type]);

  // Durée de la transcription, affichée pendant l'attente.
  useEffect(() => {
    if (etat.type !== "transcription") return;
    setSecondesTranscription(0);
    const t = setInterval(() => setSecondesTranscription((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [etat.type]);

  function liberer() {
    const m = materiel.current;
    if (!m) return;
    materiel.current = null;
    if (m.enregistreur.state !== "inactive") {
      m.enregistreur.onstop = null;
      m.enregistreur.stop();
    }
    m.flux.getTracks().forEach((t) => t.stop());
    void m.contexte?.close().catch(() => undefined);
    void m.verrouEcran?.release().catch(() => undefined);
  }

  async function demarrer() {
    setErreur(null);
    setErreurTranscription(null);
    const probleme = problemeCompatibilite({
      contexteSecurise: window.isSecureContext,
      getUserMedia: !!navigator.mediaDevices?.getUserMedia,
      mediaRecorder: typeof MediaRecorder !== "undefined",
    });
    if (probleme) return setErreur(probleme);
    setEtat({ type: "demarrage" });
    let flux: MediaStream;
    try {
      flux = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (e) {
      setErreur(messageErreurMicro(e));
      return setEtat({ type: "pret" });
    }
    const typeMime = choisirTypeMime(typeof MediaRecorder.isTypeSupported === "function" ? (t) => MediaRecorder.isTypeSupported(t) : undefined);
    let enregistreur: MediaRecorder;
    try {
      enregistreur = new MediaRecorder(flux, { ...(typeMime ? { mimeType: typeMime } : {}), audioBitsPerSecond: DEBIT_AUDIO });
    } catch {
      try {
        enregistreur = new MediaRecorder(flux);
      } catch (e) {
        flux.getTracks().forEach((t) => t.stop());
        setErreur(messageErreurMicro(e));
        return setEtat({ type: "pret" });
      }
    }
    let contexte: AudioContext | null = null;
    let analyseur: AnalyserNode | null = null;
    try {
      contexte = new AudioContext();
      analyseur = contexte.createAnalyser();
      analyseur.fftSize = 1024;
      contexte.createMediaStreamSource(flux).connect(analyseur);
      void contexte.resume().catch(() => undefined);
    } catch {
      contexte = null; // la jauge est un confort : l'enregistrement fonctionne sans
    }
    let verrouEcran: WakeLockSentinel | null = null;
    try {
      verrouEcran = (await navigator.wakeLock?.request("screen")) ?? null; // le téléphone ne se met pas en veille pendant l'enregistrement
    } catch {
      verrouEcran = null;
    }
    const m: Materiel = { flux, enregistreur, contexte, analyseur, verrouEcran, morceaux: [] };
    materiel.current = m;
    enregistreur.ondataavailable = (e) => {
      if (e.data.size) m.morceaux.push(e.data);
    };
    enregistreur.onstop = () => void terminer(m, enregistreur.mimeType || typeMime || "audio/webm");
    enregistreur.onerror = () => {
      setErreur("L'enregistrement s'est interrompu (micro débranché ?). Ce qui a été enregistré jusque-là est conservé.");
      if (enregistreur.state !== "inactive") enregistreur.stop();
    };
    // Le micro coupé par le système (appel entrant, autre application) arrête proprement l'enregistrement.
    flux.getAudioTracks()[0]?.addEventListener("ended", () => {
      if (enregistreur.state !== "inactive") {
        setErreur("Le micro a été coupé par le système. Ce qui a été enregistré jusque-là est conservé.");
        enregistreur.stop();
      }
    });
    enregistreur.start(1000); // un morceau par seconde : rien n'est perdu si le navigateur s'arrête net
    const n = Date.now();
    chrono.current = demarrerChrono(n);
    dernierSon.current = n;
    setMaintenant(n);
    setSilence(false);
    setEtat({ type: "enregistrement" });
  }

  function pause() {
    const m = materiel.current;
    if (!m || m.enregistreur.state !== "recording") return;
    m.enregistreur.pause();
    chrono.current = pauseChrono(chrono.current, Date.now());
    setEtat({ type: "pause" });
  }

  function reprendre() {
    const m = materiel.current;
    if (!m || m.enregistreur.state !== "paused") return;
    m.enregistreur.resume();
    const n = Date.now();
    chrono.current = reprendreChrono(chrono.current, n);
    dernierSon.current = n;
    setEtat({ type: "enregistrement" });
  }

  function arreter() {
    const m = materiel.current;
    if (!m || m.enregistreur.state === "inactive") return;
    chrono.current = pauseChrono(chrono.current, Date.now());
    setEtat({ type: "finalisation" });
    m.enregistreur.stop(); // le dernier morceau arrive, puis onstop
  }

  async function terminer(m: Materiel, typeMime: string) {
    const dureeMs = dureeChrono(chrono.current, Date.now());
    const audio = new Blob(m.morceaux, { type: typeMime });
    m.enregistreur.onstop = null;
    liberer();
    if (!monte.current) return;
    if (audio.size < 1000) {
      setErreur("Enregistrement vide ou trop court : vérifiez le micro et recommencez.");
      return setEtat({ type: "pret" });
    }
    // Copie chiffrée sur l'appareil d'abord : rien n'est perdu si l'envoi échoue ou si la page se ferme.
    try {
      await fileAudio().garder(sid, audio, dureeMs);
      secours.current = null;
    } catch {
      secours.current = { audio, dureeMs };
    }
    await envoyer();
  }

  async function envoyer() {
    if (!monte.current) return;
    setErreur(null);
    setEtat({ type: "depot", progression: 0 });
    const progression = (p: number) => {
      if (monte.current) setEtat({ type: "depot", progression: p });
    };
    let r: ResultatEnvoi;
    const s = secours.current;
    if (s) {
      r = await api.deposerAudioRdv(sid, s.audio, progression).then(
        (): ResultatEnvoi => ({ ok: true }),
        (erreur: unknown): ResultatEnvoi => ({ ok: false, horsLigne: estHorsLigne(erreur), erreur }),
      );
    } else r = await fileAudio().envoyer(sid, progression);
    if (!monte.current) return;
    if (r.ok) {
      secours.current = null;
      return setEtat({ type: "depose", le: new Date().toISOString(), precedent: false, transcrit: false });
    }
    if ("absent" in r) {
      // Déjà parti (envoyé depuis un autre écran au retour du réseau) ou supprimé : on relit le serveur.
      const session = await api.lireRdv(sid).catch(() => null);
      if (!monte.current) return;
      return setEtat(session?.audioFichier ? { type: "depose", le: session.audioDeposeLe ?? null, precedent: false, transcrit: false } : { type: "pret" });
    }
    const infos = s ? { sessionId: sid, typeMime: s.audio.type, dureeMs: s.dureeMs, octets: s.audio.size, creeLe: Date.now() } : await fileAudio().infos(sid).catch(() => null);
    setEtat({ type: "attente", infos, horsLigne: r.horsLigne, erreur: r.horsLigne ? null : messageErreur(r.erreur) });
  }

  async function transcrire(depot: { le: string | null; precedent: boolean }) {
    setErreur(null);
    setErreurTranscription(null);
    setEtat({ type: "transcription", ...depot });
    try {
      const r = await api.transcrireRdv(sid);
      if (!monte.current) return;
      props.onTexte(r.texte);
      setEtat({ type: "depose", ...depot, transcrit: true });
    } catch (e) {
      if (!monte.current) return;
      const statut = e instanceof ErreurApi ? e.statut : -1;
      setErreurTranscription(messageErreurTranscription(statut, messageErreur(e)));
      setEtat(statut === 409 ? { type: "pret" } : { type: "depose", ...depot, transcrit: false });
    }
  }

  async function supprimer() {
    if (!window.confirm("Supprimer définitivement l'enregistrement de ce rendez-vous ?")) return;
    setErreur(null);
    setErreurTranscription(null);
    try {
      secours.current = null;
      await fileAudio().supprimer(sid).catch(() => undefined);
      if (etat.type === "depose" || navigator.onLine !== false) await api.supprimerAudioRdv(sid);
      setEtat({ type: "pret" });
    } catch (e) {
      // Copie locale effacée, mais le serveur n'a pas pu être joint.
      setErreur(estHorsLigne(e) ? "La copie sur cet appareil est effacée. Le serveur est injoignable : l'enregistrement déjà déposé y sera supprimé au plus tard 72 h après le dépôt." : messageErreur(e));
      setEtat({ type: "pret" });
    }
  }

  const accord = props.session;
  const duree = dureeChrono(chrono.current, maintenant);

  return (
    <div className="enregistrement-rdv">
      <p className="rappel-accord">
        <span aria-hidden="true">✔</span> Le client a donné son accord le {dateHeure(accord.consentementLe)} ({LIBELLES_CONSENTEMENT[accord.consentement].toLowerCase()}, {accord.consentementPersonne}).
      </p>

      {etat.type === "verification" && <p className="discret">Vérification…</p>}

      {(etat.type === "pret" || etat.type === "demarrage") && (
        <div className="commandes-enregistrement">
          <button type="button" className="bouton principal grand" onClick={() => void demarrer()} disabled={props.desactive || etat.type === "demarrage"}>
            <span className="pastille-rec" aria-hidden="true" /> {etat.type === "demarrage" ? "Ouverture du micro…" : "Enregistrer"}
          </button>
          <p className="aide">Posez le téléphone ou l'ordinateur entre vous et le client. Gardez cette page ouverte et l'écran allumé pendant l'enregistrement.</p>
        </div>
      )}

      {(enregistre || etat.type === "finalisation") && (
        <div className={`enregistreur${etat.type === "pause" ? " en-pause" : ""}`}>
          <div className="enregistreur-etat" role="status" aria-live="polite">
            <span className={`voyant${etat.type === "enregistrement" ? " actif" : ""}`} aria-hidden="true" />
            <strong>{etat.type === "pause" ? "En pause" : etat.type === "finalisation" ? "Arrêt…" : "Enregistrement en cours"}</strong>
            <span className="chrono" aria-label="Durée enregistrée">
              {formatChrono(duree)}
            </span>
          </div>
          <div className="vumetre" role="meter" aria-label="Niveau sonore" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(niveau * 100)}>
            <span style={{ width: `${Math.round(niveau * 100)}%` }} />
          </div>
          {silence && etat.type === "enregistrement" && <p className="alerte avertissement petit-alerte">Le micro ne capte aucun son : vérifiez qu'il n'est pas coupé ou trop loin.</p>}
          <div className="commandes-enregistrement">
            {etat.type === "pause" ? (
              <button type="button" className="bouton grand" onClick={reprendre}>
                Reprendre
              </button>
            ) : (
              <button type="button" className="bouton grand" onClick={pause} disabled={etat.type !== "enregistrement"}>
                Pause
              </button>
            )}
            <button type="button" className="bouton principal grand" onClick={arreter} disabled={etat.type === "finalisation"}>
              Arrêter
            </button>
          </div>
        </div>
      )}

      {etat.type === "depot" && (
        <div className="depot-audio" role="status" aria-live="polite">
          <span>Envoi de l'enregistrement… {Math.round(etat.progression * 100)} %</span>
          <progress max={1} value={etat.progression} aria-label="Envoi de l'enregistrement" />
        </div>
      )}

      {etat.type === "attente" && (
        <div className="alerte avertissement en-attente" role="status">
          <p>
            <strong>Enregistrement en attente d'envoi</strong>
            {etat.infos && (
              <>
                {" "}
                ({formatChrono(etat.infos.dureeMs)}, {formatTaille(etat.infos.octets)}, enregistré le {dateHeure(etat.infos.creeLe)})
              </>
            )}
            .
          </p>
          {etat.horsLigne ? (
            <p>
              {secours.current
                ? "Pas de réseau. Ce navigateur ne permet pas de le garder sur l'appareil : ne fermez pas cette page avant l'envoi."
                : "Pas de réseau : il est gardé chiffré sur cet appareil et sera envoyé automatiquement dès le retour de la connexion (même si vous changez de page). Il est effacé de l'appareil après l'envoi, ou au bout de 72 h."}
            </p>
          ) : (
            <p>L'envoi a échoué : {etat.erreur}</p>
          )}
          <div className="commandes-enregistrement">
            <button type="button" className="bouton principal grand" onClick={() => void envoyer()}>
              Envoyer maintenant
            </button>
            <button type="button" className="bouton danger grand" onClick={() => void supprimer()}>
              Supprimer l'enregistrement
            </button>
          </div>
        </div>
      )}

      {(etat.type === "depose" || etat.type === "transcription") && (
        <div className="audio-depose">
          <p className="alerte succes" role="status">
            Enregistrement déposé sur le serveur{etat.le ? ` le ${dateHeure(etat.le)}` : ""}, chiffré.
            {etat.type === "depose" && etat.transcrit && " Texte obtenu : relisez-le et corrigez-le ci-dessous, puis lancez l'analyse."}
          </p>
          {etat.type === "transcription" ? (
            <div className="attente attente-ia" role="status" aria-live="polite">
              <span className="roue" aria-hidden="true" />
              <span>
                Transcription en cours… {formatChrono(secondesTranscription * 1000)}
                <br />
                <small>Comptez environ une minute pour une heure d'enregistrement. Gardez cette page ouverte.</small>
              </span>
            </div>
          ) : (
            <div className="commandes-enregistrement">
              <button type="button" className={`bouton grand${etat.transcrit ? "" : " principal"}`} onClick={() => void transcrire(etat)} disabled={props.desactive}>
                {etat.transcrit ? "Transcrire à nouveau" : etat.precedent ? "Transcrire l'enregistrement déposé" : "Transcrire"}
              </button>
              <button type="button" className="bouton danger grand" onClick={() => void supprimer()} disabled={props.desactive}>
                Supprimer l'enregistrement
              </button>
            </div>
          )}
        </div>
      )}

      {erreur && (
        <p className="alerte erreur" role="alert">
          {erreur}
        </p>
      )}
      {erreurTranscription && (
        <div className="alerte erreur" role="alert">
          <p>
            <strong>{erreurTranscription.titre}</strong> {erreurTranscription.detail}
          </p>
        </div>
      )}

      <p className="aide">
        L'audio est chiffré et ne sert qu'à produire le texte : il est supprimé du serveur dès l'analyse du texte, et au plus tard 72 h après le dépôt.
        {!stockageLocalDisponible() && " Attention : ce navigateur ne permet pas de garder un enregistrement sur l'appareil en l'absence de réseau."}
      </p>
    </div>
  );
}
