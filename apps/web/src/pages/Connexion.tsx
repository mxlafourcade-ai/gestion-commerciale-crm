import { useId, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router";
import { api } from "../api";
import { AlerteErreur, versErreur, type ErreurAffichee } from "../composants/AlerteErreur";
import { Champ } from "../composants/Champ";
import { ReglesMotDePasse } from "../composants/MotDePasse";
import { problemeMotDePasse } from "../utils/motDePasse";

/** Cadre commun des écrans hors application (connexion, premier compte, mot de passe obligatoire). */
function CadreAccueil({ titre, children }: { titre: string; children: ReactNode }) {
  return (
    <main className="ecran-accueil">
      <div className="carte-accueil">
        <p className="marque-accueil">Gestion commerciale</p>
        <h1>{titre}</h1>
        {children}
      </div>
    </main>
  );
}

/** Mot de passe avec case « Afficher » (utile pour vérifier ce qu'on tape). */
function ChampSecret(props: { libelle: string; valeur: string; onChange: (v: string) => void; autoComplete: string; autoFocus?: boolean; aide?: ReactNode; requis?: boolean }) {
  const [visible, setVisible] = useState(false);
  const idCase = useId();
  return (
    <Champ libelle={props.libelle} requis={props.requis} large>
      {(id) => (
        <>
          <input id={id} type={visible ? "text" : "password"} value={props.valeur} autoComplete={props.autoComplete} autoFocus={props.autoFocus} maxLength={200} onChange={(e) => props.onChange(e.target.value)} />
          <label className="afficher-mdp" htmlFor={idCase}>
            <input id={idCase} type="checkbox" checked={visible} onChange={(e) => setVisible(e.target.checked)} />
            Afficher
          </label>
          {props.aide}
        </>
      )}
    </Champ>
  );
}

export function EcranConnexion({ message, onConnecte }: { message: string | null; onConnecte: () => Promise<void> }) {
  const [identifiant, setIdentifiant] = useState("");
  const [motDePasse, setMotDePasse] = useState("");
  const [erreur, setErreur] = useState<ErreurAffichee | null>(null);
  const [envoi, setEnvoi] = useState(false);

  async function connecter(e: FormEvent) {
    e.preventDefault();
    setErreur(null);
    if (!identifiant.trim() || !motDePasse) return setErreur({ message: "Saisissez votre identifiant et votre mot de passe.", details: [] });
    setEnvoi(true);
    try {
      await api.connecter(identifiant.trim(), motDePasse);
      await onConnecte();
    } catch (err) {
      setErreur(versErreur(err));
      setMotDePasse("");
      setEnvoi(false);
    }
  }

  return (
    <CadreAccueil titre="Connexion">
      {message && !erreur && (
        <p className="alerte avertissement" role="status">
          {message}
        </p>
      )}
      <AlerteErreur erreur={erreur} />
      <form className="formulaire-accueil" onSubmit={(e) => void connecter(e)}>
        <Champ libelle="Identifiant" large>
          {(id) => <input id={id} value={identifiant} autoComplete="username" autoCapitalize="none" spellCheck={false} autoFocus maxLength={40} onChange={(e) => setIdentifiant(e.target.value)} />}
        </Champ>
        <ChampSecret libelle="Mot de passe" valeur={motDePasse} onChange={setMotDePasse} autoComplete="current-password" />
        <button type="submit" className="bouton principal large" disabled={envoi}>
          {envoi ? "Connexion…" : "Se connecter"}
        </button>
      </form>
      <p className="discret">Mot de passe oublié ou compte bloqué ? Demandez à un administrateur de le réinitialiser.</p>
    </CadreAccueil>
  );
}

/** Premier lancement : aucun compte n'existe encore, on crée l'administrateur. */
export function EcranInitialisation({ onCree }: { onCree: () => Promise<void> }) {
  const [identifiant, setIdentifiant] = useState("");
  const [nom, setNom] = useState("");
  const [email, setEmail] = useState("");
  const [motDePasse, setMotDePasse] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [erreur, setErreur] = useState<ErreurAffichee | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const idRegles = useId();

  async function creer(e: FormEvent) {
    e.preventDefault();
    setErreur(null);
    const erreurs: string[] = [];
    const ident = identifiant.trim().toLowerCase();
    if (!/^[a-z0-9._-]{2,40}$/.test(ident)) erreurs.push("Identifiant : 2 à 40 lettres sans accent, chiffres, points ou tirets.");
    if (!nom.trim()) erreurs.push("Nom : obligatoire.");
    const probleme = problemeMotDePasse(motDePasse, ident);
    if (probleme) erreurs.push(probleme);
    else if (motDePasse !== confirmation) erreurs.push("Les deux mots de passe saisis sont différents.");
    if (erreurs.length) return setErreur({ message: "Le compte ne peut pas être créé :", details: erreurs });
    setEnvoi(true);
    try {
      await api.initialiser({ identifiant: ident, nom: nom.trim(), email: email.trim() || null, motDePasse });
      await onCree();
    } catch (err) {
      setErreur(versErreur(err));
      setEnvoi(false);
    }
  }

  return (
    <CadreAccueil titre="Créer le compte administrateur">
      <p>Premier lancement : aucun compte n'existe encore. Créez le vôtre ; vous pourrez ensuite créer les comptes de vos collègues dans « Utilisateurs ».</p>
      <AlerteErreur erreur={erreur} />
      <form className="formulaire-accueil" onSubmit={(e) => void creer(e)}>
        <Champ libelle="Identifiant" requis large aide="Pour se connecter, ex. « thibaud » ou « t.martin » (minuscules, sans accent).">
          {(id, idAide) => <input id={id} value={identifiant} autoComplete="username" autoCapitalize="none" spellCheck={false} autoFocus maxLength={40} aria-describedby={idAide} onChange={(e) => setIdentifiant(e.target.value)} />}
        </Champ>
        <Champ libelle="Nom affiché" requis large>
          {(id) => <input id={id} value={nom} autoComplete="name" maxLength={100} onChange={(e) => setNom(e.target.value)} />}
        </Champ>
        <Champ libelle="E-mail" large>
          {(id) => <input id={id} type="email" value={email} autoComplete="email" onChange={(e) => setEmail(e.target.value)} />}
        </Champ>
        <ChampSecret libelle="Mot de passe" requis valeur={motDePasse} onChange={setMotDePasse} autoComplete="new-password" aide={<ReglesMotDePasse id={idRegles} motDePasse={motDePasse} identifiant={identifiant} />} />
        <ChampSecret libelle="Confirmez le mot de passe" requis valeur={confirmation} onChange={setConfirmation} autoComplete="new-password" />
        <button type="submit" className="bouton principal large" disabled={envoi}>
          {envoi ? "Création…" : "Créer le compte et se connecter"}
        </button>
      </form>
    </CadreAccueil>
  );
}

/** Formulaire de changement de son propre mot de passe. */
function FormulaireMotDePasse({ identifiant, libelleEnvoi, onChange }: { identifiant: string; libelleEnvoi: string; onChange: () => Promise<void> | void }) {
  const [actuel, setActuel] = useState("");
  const [nouveau, setNouveau] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [erreur, setErreur] = useState<ErreurAffichee | null>(null);
  const [envoi, setEnvoi] = useState(false);

  async function changer(e: FormEvent) {
    e.preventDefault();
    setErreur(null);
    const erreurs: string[] = [];
    if (!actuel) erreurs.push("Mot de passe actuel : obligatoire.");
    const probleme = problemeMotDePasse(nouveau, identifiant);
    if (probleme) erreurs.push(probleme);
    else if (nouveau !== confirmation) erreurs.push("Les deux nouveaux mots de passe saisis sont différents.");
    else if (nouveau === actuel) erreurs.push("Le nouveau mot de passe doit être différent de l'actuel.");
    if (erreurs.length) return setErreur({ message: "Le mot de passe n'a pas été changé :", details: erreurs });
    setEnvoi(true);
    try {
      await api.changerMonMotDePasse(actuel, nouveau);
      setActuel("");
      setNouveau("");
      setConfirmation("");
      await onChange();
    } catch (err) {
      setErreur(versErreur(err));
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <>
      <AlerteErreur erreur={erreur} />
      <form className="formulaire-accueil" onSubmit={(e) => void changer(e)}>
        <ChampSecret libelle="Mot de passe actuel" requis valeur={actuel} onChange={setActuel} autoComplete="current-password" autoFocus />
        <ChampSecret libelle="Nouveau mot de passe" requis valeur={nouveau} onChange={setNouveau} autoComplete="new-password" aide={<ReglesMotDePasse motDePasse={nouveau} identifiant={identifiant} />} />
        <ChampSecret libelle="Confirmez le nouveau mot de passe" requis valeur={confirmation} onChange={setConfirmation} autoComplete="new-password" />
        <button type="submit" className="bouton principal large" disabled={envoi}>
          {envoi ? "Enregistrement…" : libelleEnvoi}
        </button>
      </form>
    </>
  );
}

/** Mot de passe provisoire : l'utilisateur doit choisir le sien avant d'accéder au logiciel. */
export function EcranMotDePasseObligatoire({ nom, identifiant, onChange, onDeconnexion }: { nom: string; identifiant: string; onChange: () => Promise<void>; onDeconnexion: () => void }) {
  return (
    <CadreAccueil titre="Choisissez votre mot de passe">
      <p>
        Bonjour {nom}. Vous utilisez un mot de passe provisoire donné par l'administrateur : choisissez maintenant un mot de passe personnel, connu de vous seul.
      </p>
      <FormulaireMotDePasse identifiant={identifiant} libelleEnvoi="Enregistrer et continuer" onChange={onChange} />
      <p className="discret">
        <button type="button" className="lien" onClick={onDeconnexion}>
          Se déconnecter
        </button>
      </p>
    </CadreAccueil>
  );
}

/** Changement volontaire, depuis le menu de l'utilisateur. */
export function PageMonMotDePasse({ identifiant }: { identifiant: string }) {
  const [succes, setSucces] = useState(false);
  return (
    <section className="page-mot-de-passe">
      <div className="titre-page">
        <h1>Changer mon mot de passe</h1>
      </div>
      {succes && (
        <p className="alerte succes" role="status">
          Mot de passe changé. Vos sessions ouvertes sur d'autres postes ont été fermées. <Link to="/">Retour à l'accueil</Link>
        </p>
      )}
      <div className="bloc">
        <FormulaireMotDePasse identifiant={identifiant} libelleEnvoi="Changer le mot de passe" onChange={() => setSucces(true)} />
      </div>
    </section>
  );
}
