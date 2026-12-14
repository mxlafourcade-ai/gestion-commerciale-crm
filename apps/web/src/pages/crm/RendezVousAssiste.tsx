import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { api, ErreurApi } from "../../api";
import type { Activite, Article, ConsentementRdv, PropositionRdv, SessionRdv, SourceRdv } from "../../types";
import { AlerteErreur, versErreur, type ErreurAffichee } from "../../composants/AlerteErreur";
import { Champ } from "../../composants/Champ";
import { RechercheCatalogue } from "../../composants/RechercheCatalogue";
import { dateHeureCourte, lienActivite } from "../../composants/Crm";
import { usePeut } from "../../composants/Session";
import { fileAudio } from "../../composants/EnvoiAudio";
import { EnregistrementRdv } from "./EnregistrementRdv";
import { RecuperationTeams } from "./TranscriptionTeams";
import { euros } from "../../utils/prix";
import {
  editionVersSynthese,
  enRupture,
  etapeRdv,
  formatDuree,
  jourLocal,
  ajouterJoursOuvres,
  LIBELLES_CONSENTEMENT,
  LIBELLES_SOURCE,
  LIBELLES_STATUT_PROPOSITION,
  normaliserSynthese,
  resumePropositions,
  sourceDepuisFichier,
  substitutionsUtiles,
  syntheseVersEdition,
  tachesAEnvoyer,
  tachesDepuisEtapes,
  texteVersListe,
  type SyntheseEditee,
  type TacheProposee,
} from "../../utils/crm";

type Vue = "consentement" | "texte" | "relecture" | "validation" | "validee";

const ETAPES_AFFICHEES: { vue: Vue; libelle: string }[] = [
  { vue: "consentement", libelle: "Consentement" },
  { vue: "texte", libelle: "Texte du rendez-vous" },
  { vue: "relecture", libelle: "Relecture" },
  { vue: "validation", libelle: "Validation" },
];

/**
 * Rendez-vous assisté : consentement tracé, texte (transcription Teams ou notes), analyse par l'IA,
 * relecture ligne par ligne par le commercial, puis validation (devis brouillon, tâches, purge de la transcription).
 */
export function RendezVousAssiste() {
  const { id: activiteId } = useParams();
  const [params] = useSearchParams();
  const tiersId = params.get("client");
  const peutVendre = usePeut("ventes");
  const [activite, setActivite] = useState<Activite | null>(null);
  const [session, setSession] = useState<SessionRdv | null>(null);
  const [societe, setSociete] = useState<string | null>(null);
  const [vue, setVue] = useState<Vue>("consentement");
  const [edition, setEdition] = useState<SyntheseEditee | null>(null);
  const [resultatValidation, setResultatValidation] = useState<{ taches: number } | null>(null);
  const [chargement, setChargement] = useState(true);
  const [erreurChargement, setErreurChargement] = useState<string | null>(null);

  /** Nouvelle session reçue (consentement, analyse, validation) : la synthèse à relire repart de celle de l'IA. */
  const appliquerSession = (s: SessionRdv) => {
    setSession(s);
    if (s.synthese) setEdition(syntheseVersEdition(normaliserSynthese(s.synthese)));
    setVue(etapeRdv(s));
  };

  useEffect(() => {
    const ctrl = new AbortController();
    const charger = async () => {
      if (!tiersId) throw new Error("Rendez-vous introuvable.");
      const a = (await api.listerActivites({ tiersId, type: "RDV" }, ctrl.signal)).find((x) => x.id === activiteId);
      if (!a) throw new Error("Rendez-vous introuvable.");
      setActivite(a);
      api
        .lireSociete(ctrl.signal)
        .then((s) => setSociete(s?.raisonSociale ?? null))
        .catch(() => undefined);
      if (a.session) appliquerSession(await api.lireRdv(a.session.id, ctrl.signal));
    };
    charger()
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) setErreurChargement(e instanceof ErreurApi ? e.message : e instanceof Error ? e.message : "Rendez-vous introuvable.");
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setChargement(false);
      });
    return () => ctrl.abort();
  }, [activiteId, tiersId]);

  if (chargement) return <p className="discret">Chargement…</p>;
  if (erreurChargement || !activite)
    return (
      <section>
        <p className="alerte erreur" role="alert">{erreurChargement}</p>
        <Link to="/crm">Retour au CRM</Link>
      </section>
    );

  const indexVue = vue === "validee" ? 4 : ETAPES_AFFICHEES.findIndex((e) => e.vue === vue);

  return (
    <section className="page-crm rdv-assiste">
      <p className="fil">
        <Link to={activite.opportunite ? `/crm/opportunites/${activite.opportunite.id}` : `/clients/${activite.tiersId}/suivi`}>← Retour</Link>
      </p>
      <div className="titre-page">
        <h1>Rendez-vous assisté</h1>
        <div className="actions">
          <Link to={`/clients/${activite.tiersId}/suivi`} className="bouton">
            Fiche du client (préparer le RDV)
          </Link>
        </div>
      </div>
      <dl className="lecture bloc entete-rdv">
        <div>
          <dt>Client</dt>
          <dd>
            <Link to={`/clients/${activite.tiersId}/suivi`}>{activite.tiers?.raisonSociale}</Link>
          </dd>
        </div>
        <div>
          <dt>Rendez-vous</dt>
          <dd>
            <Link to={lienActivite(activite)}>{activite.objet}</Link>
          </dd>
        </div>
        <div>
          <dt>Date</dt>
          <dd>
            {dateHeureCourte(activite.date)}
            {activite.dureeMinutes ? ` · ${formatDuree(activite.dureeMinutes)}` : ""}
          </dd>
        </div>
        <div>
          <dt>Lieu</dt>
          <dd>{activite.lieu ?? "—"}</dd>
        </div>
        {activite.opportunite && (
          <div>
            <dt>Opportunité</dt>
            <dd>
              <Link to={`/crm/opportunites/${activite.opportunite.id}`}>{activite.opportunite.titre}</Link>
            </dd>
          </div>
        )}
        {activite.contact && (
          <div>
            <dt>Interlocuteur</dt>
            <dd>{activite.contact.nom}</dd>
          </div>
        )}
      </dl>

      {vue !== "validee" && (
        <ol className="etapes-rdv" aria-label="Étapes">
          {ETAPES_AFFICHEES.map((e, i) => (
            <li key={e.vue} className={i < indexVue ? "faite" : i === indexVue ? "courante" : undefined} aria-current={i === indexVue ? "step" : undefined}>
              <span className="numero-etape">{i + 1}</span> {e.libelle}
            </li>
          ))}
        </ol>
      )}

      {!peutVendre && vue !== "validee" && (
        <p className="alerte avertissement">Consultation seule : il faut le droit « Ventes » pour mener un rendez-vous assisté.</p>
      )}

      {vue === "consentement" && peutVendre && <EtapeConsentement activite={activite} societe={societe} onEnregistre={(s) => appliquerSession(s)} />}
      {vue === "texte" && session && peutVendre && (
        <EtapeTexte session={session} onAnalyse={(s) => appliquerSession(s)} onAnnuler={session.statut === "ANALYSEE" ? () => setVue("relecture") : undefined} />
      )}
      {vue === "relecture" && session && edition && (
        <EtapeRelecture
          session={session}
          edition={edition}
          setEdition={setEdition}
          modifiable={peutVendre}
          onSession={(s) => setSession(s)}
          onSuivant={() => setVue("validation")}
          onReanalyser={() => setVue("texte")}
        />
      )}
      {vue === "validation" && session && edition && peutVendre && (
        <EtapeValidation
          session={session}
          edition={edition}
          onRetour={() => setVue("relecture")}
          onValide={(s, taches) => {
            setResultatValidation({ taches });
            appliquerSession(s);
          }}
        />
      )}
      {vue === "validee" && session && <VueValidee session={session} resultat={resultatValidation} />}
    </section>
  );
}

// ---------- 1. Consentement ----------

function EtapeConsentement(props: { activite: Activite; societe: string | null; onEnregistre: (s: SessionRdv) => void }) {
  const [choix, setChoix] = useState<ConsentementRdv | "">("");
  const [personne, setPersonne] = useState(props.activite.contact?.nom ?? "");
  const [erreur, setErreur] = useState<ErreurAffichee | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const entreprise = props.societe ?? "notre entreprise";

  async function enregistrer(e: FormEvent) {
    e.preventDefault();
    setErreur(null);
    if (!choix) return setErreur({ message: "Choisissez la réponse du client : accord oral, accord écrit ou refus.", details: [] });
    if (personne.trim().length < 2) return setErreur({ message: "Indiquez le nom de la personne qui a répondu.", details: [] });
    setEnvoi(true);
    try {
      props.onEnregistre(await api.ouvrirRdv(props.activite.id, { consentement: choix, consentementPersonne: personne.trim() }));
    } catch (err) {
      setErreur(versErreur(err));
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <form className="bloc etape-consentement" onSubmit={enregistrer}>
      <h2>1. Consentement du client</h2>
      <p>Avant de commencer (ou avant d'utiliser la transcription), lisez ce texte à votre interlocuteur :</p>
      <blockquote className="texte-a-lire">
        <p>
          « Avec votre accord, j'aimerais utiliser la transcription de notre échange (ou, à défaut, mes notes) pour préparer votre devis plus rapidement et sans rien
          oublier.
        </p>
        <ul>
          <li>
            <strong>Objectif :</strong> uniquement préparer une proposition commerciale adaptée à vos besoins. Un assistant d'intelligence artificielle m'aide à en tirer
            une synthèse et des propositions d'articles, que je vérifie moi-même avant tout envoi.
          </li>
          <li>
            <strong>Destinataires :</strong> ces informations restent chez {entreprise} (votre commercial et l'équipe qui prépare votre devis). Le texte est transmis à
            notre prestataire d'intelligence artificielle seulement le temps de cette analyse.
          </li>
          <li>
            <strong>Conservation :</strong> la transcription complète est supprimée dès que le devis est préparé ; seuls la synthèse et quelques extraits utiles restent
            dans votre dossier.
          </li>
          <li>
            <strong>Vous pouvez refuser</strong>, sans aucune conséquence : je prendrai simplement des notes moi-même.
          </li>
          <li>
            <strong>Vos droits :</strong> vous pouvez à tout moment demander à accéder à ces informations, les faire corriger ou supprimer, ou vous opposer à leur
            utilisation, en nous contactant.
          </li>
        </ul>
        <p>Êtes-vous d'accord ? »</p>
      </blockquote>

      <fieldset className="choix-consentement">
        <legend>Réponse du client</legend>
        {(["ACCORD_ORAL", "ACCORD_ECRIT", "REFUS"] as ConsentementRdv[]).map((c) => (
          <label key={c} className={`choix-carte${choix === c ? " choisi" : ""}${c === "REFUS" ? " refus" : ""}`}>
            <input type="radio" name="consentement" value={c} checked={choix === c} onChange={() => setChoix(c)} />
            <span>
              <strong>{LIBELLES_CONSENTEMENT[c]}</strong>
              <small className="discret">
                {c === "ACCORD_ORAL" && "Le client a dit oui pendant le rendez-vous."}
                {c === "ACCORD_ECRIT" && "Le client a donné son accord par écrit (e-mail, signature)."}
                {c === "REFUS" && "Seules vos notes pourront être analysées."}
              </small>
            </span>
          </label>
        ))}
      </fieldset>
      <div className="grille">
        <Champ libelle="Nom de la personne qui a répondu" requis>
          {(idc) => <input id={idc} value={personne} onChange={(e) => setPersonne(e.target.value)} maxLength={200} autoComplete="off" placeholder="ex. Claire Dubois" />}
        </Champ>
      </div>
      <p className="aide">La réponse, le nom, la date et votre identifiant sont enregistrés au journal ; elle ne pourra plus être modifiée pour ce rendez-vous.</p>
      <AlerteErreur erreur={erreur} />
      <div className="actions pied">
        <button type="submit" className="bouton principal" disabled={envoi}>
          {envoi ? "Enregistrement…" : "Enregistrer la réponse et continuer"}
        </button>
      </div>
    </form>
  );
}

// ---------- 2. Texte ----------

type Mode = "fichier" | "enregistrement" | "coller" | "notes";

function EtapeTexte(props: { session: SessionRdv; onAnalyse: (s: SessionRdv) => void; onAnnuler?: () => void }) {
  const refus = props.session.consentement === "REFUS";
  const sourcePrecedente = props.session.source;
  const [mode, setMode] = useState<Mode>(
    refus || sourcePrecedente === "NOTES_COMMERCIAL"
      ? "notes"
      : props.session.audioFichier
        ? "enregistrement"
        : sourcePrecedente === "TRANSCRIPTION_AUTRE"
          ? "coller"
          : "fichier",
  );
  const [texte, setTexte] = useState(props.session.transcription ?? "");
  const [fichier, setFichier] = useState<{ nom: string; source: SourceRdv } | null>(
    sourcePrecedente === "TRANSCRIPTION_TEAMS" && props.session.transcription ? { nom: "transcription déjà importée", source: "TRANSCRIPTION_TEAMS" } : null,
  );
  const [lecture, setLecture] = useState(false);
  const [analyse, setAnalyse] = useState(false);
  const [secondes, setSecondes] = useState(0);
  const [erreur, setErreur] = useState<ErreurAffichee | null>(null);
  const [erreurIA, setErreurIA] = useState<{ statut: number; message: string } | null>(null);
  /** Enregistrement, envoi, transcription ou récupération Teams en cours : on ne change pas de mode et on n'analyse pas. */
  const [occupe, setOccupe] = useState(false);

  // Un enregistrement resté sur cet appareil (envoi en attente) : on ouvre directement l'enregistrement.
  useEffect(() => {
    if (refus || props.session.transcription) return;
    fileAudio()
      .infos(props.session.id)
      .then((i) => {
        if (i) setMode("enregistrement");
      })
      .catch(() => undefined);
  }, [props.session.id, props.session.transcription, refus]);

  useEffect(() => {
    if (!analyse) return;
    setSecondes(0);
    const t = setInterval(() => setSecondes((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [analyse]);

  const source: SourceRdv =
    mode === "notes" ? "NOTES_COMMERCIAL" : mode === "coller" || mode === "enregistrement" ? "TRANSCRIPTION_AUTRE" : (fichier?.source ?? "TRANSCRIPTION_TEAMS");

  async function lireFichier(f: File | undefined) {
    if (!f) return;
    setErreur(null);
    setLecture(true);
    try {
      const r = await api.lireFichierTranscription(f);
      setTexte(r.texte);
      setFichier({ nom: f.name, source: sourceDepuisFichier(f.name) });
    } catch (e) {
      setErreur(versErreur(e));
    } finally {
      setLecture(false);
    }
  }

  async function analyser() {
    setErreur(null);
    setErreurIA(null);
    if (texte.trim().length < 20) return setErreur({ message: "Texte trop court pour une analyse : quelques phrases au moins.", details: [] });
    setAnalyse(true);
    try {
      props.onAnalyse(await api.analyserRdv(props.session.id, { source, texte }));
    } catch (e) {
      if (e instanceof ErreurApi && (e.statut === 503 || e.statut === 502)) setErreurIA({ statut: e.statut, message: e.message });
      else setErreur(versErreur(e));
    } finally {
      setAnalyse(false);
    }
  }

  const changerMode = (m: Mode) => {
    setMode(m);
    setErreur(null);
  };

  return (
    <section className="bloc etape-texte">
      <h2>2. Texte du rendez-vous</h2>
      {refus ? (
        <p className="alerte avertissement">
          {props.session.consentementPersonne} a refusé l'utilisation de la transcription ({new Date(props.session.consentementLe).toLocaleDateString("fr-FR")}). Seules vos
          propres notes peuvent être analysées : ne collez pas de transcription.
        </p>
      ) : (
        <>
          <p className="discret">
            Consentement : {LIBELLES_CONSENTEMENT[props.session.consentement]} de {props.session.consentementPersonne}. Choisissez d'où vient le texte :
          </p>
          <div className="choix-mode" role="radiogroup" aria-label="Origine du texte">
            {(
              [
                ["fichier", "Transcription Teams", "Réunion Teams transcrite"],
                ["enregistrement", "Enregistrer sur place", "Le micro de ce téléphone ou de cet ordinateur"],
                ["coller", "Coller un texte", null],
                ["notes", "Saisir mes notes", null],
              ] as [Mode, string, string | null][]
            ).map(([m, libelle, aide]) => (
              <label key={m} className={`choix-carte${mode === m ? " choisi" : ""}${occupe && mode !== m ? " inactif" : ""}`}>
                <input type="radio" name="mode" checked={mode === m} onChange={() => changerMode(m)} disabled={occupe && mode !== m} />
                <span>
                  <strong>{libelle}</strong>
                  {aide && <small className="discret">{aide}</small>}
                </span>
              </label>
            ))}
          </div>
        </>
      )}

      {mode === "fichier" && !refus && (
        <RecuperationTeams
          session={props.session}
          desactive={analyse || lecture}
          onOccupe={setOccupe}
          onTexte={(t) => {
            setErreur(null);
            setTexte(t);
            setFichier({ nom: "Transcription récupérée dans Teams", source: "TRANSCRIPTION_TEAMS" });
          }}
        />
      )}

      {mode === "enregistrement" && !refus && (
        <EnregistrementRdv
          session={props.session}
          desactive={analyse}
          onOccupe={setOccupe}
          onTexte={(t) => {
            setErreur(null);
            setTexte(t);
          }}
        />
      )}

      {mode === "fichier" && !refus && (
        <div className="import-vtt">
          <p className="aide-teams">
            <strong>Ou importez le fichier :</strong> dans Teams, ouvrez la réunion &gt; <em>Transcription</em> &gt; <em>Télécharger</em> &gt; <em>.vtt</em>.
          </p>
          <label className="bouton fichier">
            {lecture ? "Lecture du fichier…" : "Choisir le fichier .vtt"}
            <input
              type="file"
              accept=".vtt,.txt,text/vtt,text/plain"
              aria-label="Fichier de transcription (.vtt ou .txt)"
              disabled={lecture || analyse || occupe}
              onChange={(e) => {
                void lireFichier(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
          {fichier && <span className="nom-fichier">{fichier.nom}</span>}
        </div>
      )}

      {(mode === "coller" || mode === "notes" || texte || refus) && (
        <Champ
          libelle={
            mode === "notes"
              ? "Vos notes du rendez-vous"
              : mode === "fichier"
                ? "Transcription (vous pouvez la corriger)"
                : mode === "enregistrement"
                  ? "Transcription de l'enregistrement (relisez et corrigez)"
                  : "Texte de la transcription"
          }
          large
          aide={
            mode === "notes"
              ? "Besoins, quantités, matériel en place, budget, délais, décideurs, prochaines étapes… Des phrases simples suffisent."
              : "Relisez et retirez si besoin ce qui ne concerne pas le devis (propos personnels, etc.)."
          }
        >
          {(idc, idAide) => (
            <textarea
              id={idc}
              className="zone-transcription"
              rows={mode === "notes" ? 10 : 14}
              value={texte}
              onChange={(e) => setTexte(e.target.value)}
              aria-describedby={idAide}
              disabled={analyse}
              placeholder={mode === "notes" ? "ex. 5 postes à remplacer à la compta, écrans 27 pouces, budget 6 000 € HT, installation avant fin janvier…" : undefined}
            />
          )}
        </Champ>
      )}
      {texte && <p className="discret">{texte.length.toLocaleString("fr-FR")} caractères · source : {LIBELLES_SOURCE[source]}</p>}

      <AlerteErreur erreur={erreur} />
      {erreurIA?.statut === 503 && (
        <div className="alerte erreur" role="alert">
          <p>
            <strong>L'assistant IA n'est pas configuré sur le serveur.</strong> Un administrateur doit ajouter la clé <code>ANTHROPIC_API_KEY</code> dans le fichier{" "}
            <code>apps/api/.env</code>, puis redémarrer l'API.
          </p>
          <p>En attendant, notez le compte rendu dans le rendez-vous et préparez le devis à la main. Votre texte reste affiché ici.</p>
          <p className="discret">Détail : {erreurIA.message}</p>
        </div>
      )}
      {erreurIA?.statut === 502 && (
        <div className="alerte erreur" role="alert">
          <p>
            <strong>L'assistant IA n'a pas pu analyser le rendez-vous.</strong> {erreurIA.message}
          </p>
          <p>Votre texte est conservé : réessayez dans un moment.</p>
        </div>
      )}

      {analyse && (
        <div className="attente attente-ia" role="status" aria-live="polite">
          <span className="roue" aria-hidden="true" />
          <span>
            Analyse en cours… {Math.floor(secondes / 60)}:{String(secondes % 60).padStart(2, "0")}
            <br />
            <small>Cela prend généralement de 30 secondes à 2 minutes. Gardez cette page ouverte.</small>
          </span>
        </div>
      )}

      <div className="actions pied">
        <button type="button" className="bouton principal" onClick={() => void analyser()} disabled={analyse || lecture || occupe || !texte.trim()}>
          {analyse ? "Analyse en cours…" : "Analyser avec l'IA"}
        </button>
        {props.onAnnuler && (
          <button type="button" className="bouton" onClick={props.onAnnuler} disabled={analyse}>
            Revenir à la relecture sans réanalyser
          </button>
        )}
      </div>
      {props.onAnnuler && <p className="aide">Une nouvelle analyse remplace la synthèse et les lignes proposées (vos choix sur les lignes seront perdus).</p>}
    </section>
  );
}

// ---------- 3. Relecture ----------

function EditeurSynthese(props: { edition: SyntheseEditee; onChange: (e: SyntheseEditee) => void; modifiable: boolean }) {
  const e = props.edition;
  const maj = (k: keyof SyntheseEditee, v: string) => props.onChange({ ...e, [k]: v });
  const lignes = (t: string) => Math.min(Math.max(texteVersListe(t).length + 1, 2), 8);
  return (
    <fieldset className="synthese-rdv" disabled={!props.modifiable}>
      <legend>Synthèse</legend>
      <div className="grille">
        <Champ libelle="Contexte" large>
          {(idc) => <textarea id={idc} rows={3} value={e.contexte} onChange={(x) => maj("contexte", x.target.value)} />}
        </Champ>
        <Champ libelle="Besoins (un par ligne)" large>
          {(idc) => <textarea id={idc} rows={lignes(e.besoins)} value={e.besoins} onChange={(x) => maj("besoins", x.target.value)} />}
        </Champ>
        <Champ libelle="Budget">
          {(idc) => <input id={idc} value={e.budget} onChange={(x) => maj("budget", x.target.value)} placeholder="Non évoqué" />}
        </Champ>
        <Champ libelle="Délai">
          {(idc) => <input id={idc} value={e.delai} onChange={(x) => maj("delai", x.target.value)} placeholder="Non évoqué" />}
        </Champ>
        <Champ libelle="Existant (matériel, logiciels, contrats)" large>
          {(idc) => <input id={idc} value={e.existant} onChange={(x) => maj("existant", x.target.value)} placeholder="Non évoqué" />}
        </Champ>
        <Champ libelle="Décideurs (un par ligne)">
          {(idc) => <textarea id={idc} rows={lignes(e.decideurs)} value={e.decideurs} onChange={(x) => maj("decideurs", x.target.value)} />}
        </Champ>
        <Champ libelle="Objections (une par ligne)">
          {(idc) => <textarea id={idc} rows={lignes(e.objections)} value={e.objections} onChange={(x) => maj("objections", x.target.value)} />}
        </Champ>
        <Champ libelle="Prochaines étapes (une par ligne)" large aide="Elles vous seront proposées comme tâches de suivi à la validation.">
          {(idc, idAide) => <textarea id={idc} rows={lignes(e.prochainesEtapes)} value={e.prochainesEtapes} onChange={(x) => maj("prochainesEtapes", x.target.value)} aria-describedby={idAide} />}
        </Champ>
      </div>
    </fieldset>
  );
}

function EtapeRelecture(props: {
  session: SessionRdv;
  edition: SyntheseEditee;
  setEdition: (e: SyntheseEditee) => void;
  modifiable: boolean;
  onSession: (s: SessionRdv) => void;
  onSuivant: () => void;
  onReanalyser: () => void;
}) {
  const [erreur, setErreur] = useState<ErreurAffichee | null>(null);
  const [enCours, setEnCours] = useState<string | null>(null);
  const resume = resumePropositions(props.session.propositions);

  async function modifier(p: PropositionRdv, data: Parameters<typeof api.modifierProposition>[2]) {
    setErreur(null);
    setEnCours(p.id);
    try {
      await api.modifierProposition(props.session.id, p.id, data);
      props.onSession(await api.lireRdv(props.session.id));
    } catch (e) {
      setErreur(versErreur(e));
    } finally {
      setEnCours(null);
    }
  }

  return (
    <section className="etape-relecture">
      <p className="bandeau-ia" role="note">
        <strong>Synthèse et propositions générées par une IA, à vérifier.</strong> Relisez chaque point : vous seul décidez de ce qui part chez le client.
        {props.session.source && <span className="discret"> Source analysée : {LIBELLES_SOURCE[props.session.source]}.</span>}
      </p>

      <div className="bloc formulaire">
        <h2>3. Relecture</h2>
        <EditeurSynthese edition={props.edition} onChange={props.setEdition} modifiable={props.modifiable} />
        <p className="aide">Vos corrections de la synthèse sont enregistrées à la validation du rendez-vous.</p>
      </div>

      <div className="bloc">
        <div className="titre-bloc">
          <h2>Lignes proposées</h2>
          <span className="discret">
            {resume.total} ligne{resume.total > 1 ? "s" : ""} · {resume.retenues} retenue{resume.retenues > 1 ? "s" : ""} · {resume.rejetees} rejetée
            {resume.rejetees > 1 ? "s" : ""} · <strong>{resume.aDecider} à décider</strong>
          </span>
        </div>
        <p className="aide">Articles choisis par l'IA dans votre catalogue uniquement, aux prix du catalogue. Acceptez, modifiez ou rejetez chaque ligne.</p>
        <AlerteErreur erreur={erreur} />
        {props.session.propositions.length === 0 && <p className="vide">L'IA n'a proposé aucune ligne. Vous pourrez préparer le devis à la main.</p>}
        <ol className="propositions">
          {props.session.propositions.map((p) => (
            <LigneProposee key={p.id} p={p} modifiable={props.modifiable} occupe={enCours === p.id} onModifier={(d) => void modifier(p, d)} />
          ))}
        </ol>
      </div>

      {props.modifiable && (
        <div className="actions pied barre-suivante">
          <button type="button" className="bouton principal" onClick={props.onSuivant} disabled={resume.aDecider > 0}>
            Continuer vers la validation
          </button>
          <button type="button" className="bouton" onClick={props.onReanalyser}>
            Modifier le texte et relancer l'analyse
          </button>
          {resume.aDecider > 0 && (
            <span className="aide">
              Décidez d'abord des {resume.aDecider} ligne{resume.aDecider > 1 ? "s" : ""} restante{resume.aDecider > 1 ? "s" : ""} (accepter ou rejeter).
            </span>
          )}
        </div>
      )}
    </section>
  );
}

function LigneProposee(props: { p: PropositionRdv; modifiable: boolean; occupe: boolean; onModifier: (d: { statut?: PropositionRdv["statut"]; articleId?: string | null; quantite?: number }) => void }) {
  const { p } = props;
  const [quantite, setQuantite] = useState(String(p.quantite).replace(".", ","));
  const [choixArticle, setChoixArticle] = useState(false);
  const recherche = useRef<HTMLInputElement>(null);
  useEffect(() => setQuantite(String(p.quantite).replace(".", ",")), [p.quantite]);
  useEffect(() => {
    if (choixArticle) recherche.current?.focus();
  }, [choixArticle]);

  const rupture = enRupture(p);
  const subs = substitutionsUtiles(p);
  const rejetee = p.statut === "REJETEE";
  const retenue = p.statut === "ACCEPTEE" || p.statut === "MODIFIEE";

  const validerQuantite = () => {
    const q = Number(quantite.replace(/\s/g, "").replace(",", "."));
    if (!Number.isFinite(q) || q <= 0) return setQuantite(String(p.quantite).replace(".", ","));
    if (q !== p.quantite) props.onModifier({ quantite: q });
  };

  return (
    <li className={`proposition-ligne statut-prop-${p.statut.toLowerCase()}`} aria-busy={props.occupe}>
      <div className="proposition-entete">
        <h3>
          <span className="discret">{p.ordre}.</span> {p.besoin}
        </h3>
        <span className={`badge statut prop-${p.statut.toLowerCase()}`}>{LIBELLES_STATUT_PROPOSITION[p.statut]}</span>
      </div>
      <blockquote className="extrait">« {p.extrait} »</blockquote>
      {!p.extraitTrouve && (
        <p className="alerte avertissement petit-alerte">Cet extrait ne figure pas mot pour mot dans le texte : vérifiez que le besoin a bien été exprimé.</p>
      )}
      {!rejetee && (
        <div className="proposition-article">
          <div>
            <span className="libelle-champ">Article</span>
            {p.article ? (
              <p className="article-choisi">
                <span className="mono">{p.article.code}</span> {p.article.designation}
                <span className="discret"> · {p.article.prixVenteHT == null ? "prix à fixer" : `${euros(p.article.prixVenteHT)} HT`}</span>
              </p>
            ) : (
              <p className="alerte avertissement petit-alerte">Aucun article du catalogue choisi : choisissez-en un, ou rejetez la ligne.</p>
            )}
          </div>
          <div className="champ champ-quantite-rdv">
            <label htmlFor={`q-${p.id}`}>Quantité</label>
            <input
              id={`q-${p.id}`}
              inputMode="decimal"
              value={quantite}
              disabled={!props.modifiable || props.occupe}
              onChange={(e) => setQuantite(e.target.value)}
              onBlur={validerQuantite}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  validerQuantite();
                }
              }}
            />
          </div>
          <div className="stock-rdv">
            <span className="libelle-champ">Disponible en stock</span>
            <p>
              {p.disponible == null ? (
                <span className="discret">{p.article ? "Non stocké (service)" : "—"}</span>
              ) : rupture ? (
                <span className="badge alerte-badge rupture">Rupture : {p.disponible.toLocaleString("fr-FR")} disponible{p.disponible > 1 ? "s" : ""}</span>
              ) : (
                <span className="badge statut statut-accepte">{p.disponible.toLocaleString("fr-FR")} disponible{p.disponible > 1 ? "s" : ""}</span>
              )}
            </p>
          </div>
        </div>
      )}
      {!rejetee && rupture && subs.length > 0 && props.modifiable && (
        <div className="substitutions">
          <span>Remplacer par un article disponible :</span>
          {subs.map((s) => (
            <button key={s.id} type="button" className="bouton petit" disabled={props.occupe} onClick={() => props.onModifier({ articleId: s.id })}>
              <span className="mono">{s.code}</span>&nbsp;{s.designation} ({s.disponible} dispo)
            </button>
          ))}
        </div>
      )}
      {p.remarque && <p className="remarque-ia">Remarque : {p.remarque}</p>}
      {choixArticle && props.modifiable && (
        <div className="choix-article">
          <RechercheCatalogue
            champ={recherche}
            choix
            libelle="Remplacer par"
            onArticle={(a: Article) => {
              setChoixArticle(false);
              props.onModifier({ articleId: a.id });
            }}
          />
        </div>
      )}
      {props.modifiable && (
        <div className="actions">
          {rejetee ? (
            <button type="button" className="bouton petit" disabled={props.occupe} onClick={() => props.onModifier({ statut: "PROPOSEE" })}>
              Annuler le rejet
            </button>
          ) : (
            <>
              <button
                type="button"
                className="bouton petit principal"
                disabled={props.occupe || !p.articleId || retenue}
                onClick={() => props.onModifier({ statut: "ACCEPTEE" })}
              >
                {retenue ? "Retenue ✓" : "Accepter"}
              </button>
              <button type="button" className="bouton petit" disabled={props.occupe} onClick={() => setChoixArticle((c) => !c)}>
                {choixArticle ? "Fermer la recherche" : "Changer d'article"}
              </button>
              <button type="button" className="bouton petit danger" disabled={props.occupe} onClick={() => props.onModifier({ statut: "REJETEE" })}>
                Rejeter
              </button>
            </>
          )}
        </div>
      )}
    </li>
  );
}

// ---------- 4. Validation ----------

function EtapeValidation(props: { session: SessionRdv; edition: SyntheseEditee; onRetour: () => void; onValide: (s: SessionRdv, taches: number) => void }) {
  const resume = resumePropositions(props.session.propositions);
  const [taches, setTaches] = useState<TacheProposee[]>(() => tachesDepuisEtapes(texteVersListe(props.edition.prochainesEtapes)));
  const [creerDevis, setCreerDevis] = useState(resume.retenues > 0);
  const [erreur, setErreur] = useState<ErreurAffichee | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const retenues = props.session.propositions.filter((p) => (p.statut === "ACCEPTEE" || p.statut === "MODIFIEE") && p.article);
  const totalHT = retenues.reduce((s, p) => s + (p.article?.prixVenteHT ?? 0) * p.quantite, 0);

  const majTache = (cle: string, modif: Partial<TacheProposee>) => setTaches((l) => l.map((t) => (t.cle === cle ? { ...t, ...modif } : t)));

  async function valider() {
    setErreur(null);
    setEnvoi(true);
    try {
      const envoyees = tachesAEnvoyer(taches);
      const s = await api.validerRdv(props.session.id, { synthese: editionVersSynthese(props.edition), creerDevis, taches: envoyees });
      props.onValide(s, envoyees.length);
    } catch (e) {
      setErreur(versErreur(e));
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <section className="bloc etape-validation">
      <h2>4. Validation</h2>

      <h3>Devis</h3>
      <label className="case-filtre">
        <input type="checkbox" checked={creerDevis} disabled={!resume.retenues} onChange={(e) => setCreerDevis(e.target.checked)} />
        Créer le devis en brouillon avec les {resume.retenues} ligne{resume.retenues > 1 ? "s" : ""} retenue{resume.retenues > 1 ? "s" : ""}
      </label>
      {resume.retenues > 0 ? (
        <ul className="recap-lignes">
          {retenues.map((p) => (
            <li key={p.id}>
              {p.quantite.toLocaleString("fr-FR")} × <span className="mono">{p.article!.code}</span> {p.article!.designation}
              {p.article!.prixVenteHT == null && <span className="badge alerte-badge">Prix à fixer</span>}
            </li>
          ))}
          <li className="discret">Environ {euros(totalHT)} HT aux prix du catalogue (hors remises et éco-participation), modifiable ensuite dans le devis.</li>
        </ul>
      ) : (
        <p className="discret">Aucune ligne retenue : pas de devis à créer.</p>
      )}
      {resume.sansArticle > 0 && <p className="alerte avertissement">{resume.sansArticle} ligne(s) acceptée(s) sans article ne seront pas reprises dans le devis.</p>}

      <h3>Tâches de suivi</h3>
      <p className="aide">Pré-remplies depuis les prochaines étapes de la synthèse. Décochez celles à ne pas créer ; elles vous seront attribuées.</p>
      {taches.length === 0 && <p className="discret">Aucune tâche proposée.</p>}
      <ul className="taches-suivi">
        {taches.map((t) => (
          <li key={t.cle}>
            <input type="checkbox" checked={t.choisie} onChange={(e) => majTache(t.cle, { choisie: e.target.checked })} aria-label={`Créer la tâche : ${t.objet || "sans titre"}`} />
            <input value={t.objet} onChange={(e) => majTache(t.cle, { objet: e.target.value })} maxLength={200} aria-label="Objet de la tâche" disabled={!t.choisie} />
            <input type="date" value={t.jour} onChange={(e) => majTache(t.cle, { jour: e.target.value })} aria-label="Échéance" disabled={!t.choisie} />
          </li>
        ))}
      </ul>
      <button
        type="button"
        className="bouton petit"
        onClick={() => setTaches((l) => [...l, { cle: `ajout-${Date.now()}`, objet: "", jour: jourLocal(ajouterJoursOuvres(new Date(), 7)), choisie: true }])}
      >
        Ajouter une tâche
      </button>

      <p className="alerte avertissement">
        À la validation, <strong>la transcription complète est supprimée définitivement</strong> : seuls la synthèse et les extraits cités sont conservés. Le rendez-vous
        est marqué comme fait.
      </p>
      <AlerteErreur erreur={erreur} />
      <div className="actions pied">
        <button type="button" className="bouton principal" onClick={() => void valider()} disabled={envoi}>
          {envoi ? "Validation…" : "Valider le rendez-vous"}
        </button>
        <button type="button" className="bouton" onClick={props.onRetour} disabled={envoi}>
          Retour à la relecture
        </button>
      </div>
    </section>
  );
}

// ---------- Rendez-vous validé (lecture seule) ----------

function ListeLecture({ titre, elements }: { titre: string; elements: string[] }) {
  return (
    <div>
      <dt>{titre}</dt>
      <dd>
        {elements.length ? (
          <ul>
            {elements.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ul>
        ) : (
          <span className="discret">—</span>
        )}
      </dd>
    </div>
  );
}

function VueValidee({ session, resultat }: { session: SessionRdv; resultat: { taches: number } | null }) {
  const s = normaliserSynthese(session.synthese);
  return (
    <section className="rdv-valide">
      {resultat ? (
        <div className="alerte succes" role="status">
          <p>
            <strong>Rendez-vous validé.</strong>{" "}
            {session.devis ? (
              <>Devis brouillon {session.devis.numero} créé : ouvrez-le ci-dessous pour le relire, ajuster les prix et l'envoyer.</>
            ) : (
              "Aucun devis créé."
            )}{" "}
            {resultat.taches > 0 && `${resultat.taches} tâche${resultat.taches > 1 ? "s" : ""} de suivi créée${resultat.taches > 1 ? "s" : ""}.`}
          </p>
          <p>La transcription a été supprimée : seuls la synthèse et les extraits cités sont conservés.</p>
        </div>
      ) : (
        <p className="alerte succes">
          Rendez-vous validé
          {session.transcriptionPurgeeLe ? ` le ${new Date(session.transcriptionPurgeeLe).toLocaleDateString("fr-FR")}` : ""}. Transcription supprimée.
          {session.devis && (
            <>
              {" "}
              Devis : <Link to={`/devis/${session.devis.id}`}>{session.devis.numero}</Link>
            </>
          )}
        </p>
      )}
      {session.devis && (
        <p>
          <Link to={`/devis/${session.devis.id}`} className="bouton principal">
            Ouvrir le devis {session.devis.numero}
          </Link>
        </p>
      )}

      <section className="bloc">
        <h2>Synthèse</h2>
        <p className="discret">
          Consentement : {LIBELLES_CONSENTEMENT[session.consentement]} de {session.consentementPersonne}, le {new Date(session.consentementLe).toLocaleString("fr-FR")}.
          {session.source && ` Source : ${LIBELLES_SOURCE[session.source]}.`} Synthèse générée par une IA puis relue par le commercial.
        </p>
        <dl className="lecture synthese-lecture">
          <div className="large">
            <dt>Contexte</dt>
            <dd className="texte-multiligne">{s.contexte || "—"}</dd>
          </div>
          <ListeLecture titre="Besoins" elements={s.besoins} />
          <div>
            <dt>Contraintes</dt>
            <dd>
              Budget : {s.contraintes.budget ?? "—"}
              <br />
              Délai : {s.contraintes.delai ?? "—"}
              <br />
              Existant : {s.contraintes.existant ?? "—"}
            </dd>
          </div>
          <ListeLecture titre="Décideurs" elements={s.decideurs} />
          <ListeLecture titre="Objections" elements={s.objections} />
          <ListeLecture titre="Prochaines étapes" elements={s.prochainesEtapes} />
        </dl>
      </section>

      <section className="bloc">
        <h2>Lignes proposées et décisions</h2>
        {session.propositions.length === 0 ? (
          <p className="discret">Aucune ligne proposée.</p>
        ) : (
          <div className="table-defilante">
            <table className="table">
              <thead>
                <tr>
                  <th>Besoin et extrait</th>
                  <th>Article</th>
                  <th className="nombre">Qté</th>
                  <th>Décision</th>
                </tr>
              </thead>
              <tbody>
                {session.propositions.map((p) => (
                  <tr key={p.id} className={p.statut === "REJETEE" ? "inactif" : undefined}>
                    <td>
                      {p.besoin}
                      <blockquote className="extrait petit-extrait">« {p.extrait} »</blockquote>
                    </td>
                    <td>{p.article ? <><span className="mono">{p.article.code}</span> {p.article.designation}</> : "—"}</td>
                    <td className="nombre">{p.quantite.toLocaleString("fr-FR")}</td>
                    <td>
                      <span className={`badge statut prop-${p.statut.toLowerCase()}`}>{LIBELLES_STATUT_PROPOSITION[p.statut]}</span>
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
