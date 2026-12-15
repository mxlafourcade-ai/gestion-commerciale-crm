import { useEffect, useState, type FormEvent } from "react";
import { api } from "../api";
import type { RoleUtilisateur, SocieteResume, Utilisateur } from "../types";
import { AlerteErreur, versErreur, type ErreurAffichee } from "../composants/AlerteErreur";
import { Champ } from "../composants/Champ";
import { ReglesMotDePasse, SaisieMotDePasseProvisoire } from "../composants/MotDePasse";
import { useSession } from "../composants/Session";
import { basculerDroit, droitsConformesAuRole, droitsDuRole, NOMS_DROITS, ORDRE_DROITS, resumeDroits } from "../utils/droits";
import { genererMotDePasse, problemeMotDePasse } from "../utils/motDePasse";
import { basculerSociete, memesSocietes } from "../utils/societes";

const dateHeure = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "Jamais";

type Mode = { type: "liste" } | { type: "creation" } | { type: "edition"; id: string };

/** Gestionnaire des utilisateurs : comptes, rôles, droits, mots de passe et sessions. */
export function PageUtilisateurs() {
  const { utilisateur: moi, roles, recharger } = useSession();
  const [utilisateurs, setUtilisateurs] = useState<Utilisateur[] | null>(null);
  const [societes, setSocietes] = useState<SocieteResume[]>([]);
  const [mode, setMode] = useState<Mode>({ type: "liste" });
  const [erreur, setErreur] = useState<ErreurAffichee | null>(null);
  const [succes, setSucces] = useState<{ texte: string; motDePasse?: string } | null>(null);

  const charger = (signal?: AbortSignal) =>
    api
      .listerUtilisateurs(signal)
      .then(setUtilisateurs)
      .catch((e: unknown) => {
        if (!signal?.aborted) setErreur(versErreur(e));
      });

  useEffect(() => {
    const ctrl = new AbortController();
    void charger(ctrl.signal);
    // Toutes les sociétés, pour les cases « Sociétés autorisées ».
    api
      .listerSocietesAdmin(ctrl.signal)
      .then(setSocietes)
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) setErreur(versErreur(e));
      });
    return () => ctrl.abort();
  }, []);

  const enEdition = mode.type === "edition" ? utilisateurs?.find((u) => u.id === mode.id) : undefined;
  const fini = async (texte: string, motDePasse?: string) => {
    setSucces({ texte, motDePasse });
    await charger();
    await recharger(); // ses propres sociétés autorisées ont pu changer (sélecteur de la barre latérale)
  };

  return (
    <section className="page-utilisateurs">
      <div className="titre-page">
        <h1>Utilisateurs</h1>
        {mode.type === "liste" && (
          <div className="actions">
            <button
              type="button"
              className="bouton principal"
              onClick={() => {
                setSucces(null);
                setMode({ type: "creation" });
              }}
            >
              Nouvel utilisateur
            </button>
          </div>
        )}
      </div>
      <p className="discret">
        Chaque personne a son propre compte. Le rôle pré-coche des droits, que vous pouvez ajuster. Tout le monde peut consulter les clients, articles, pièces et le
        stock ; la comptabilité et l'administration ne sont visibles qu'avec le droit correspondant.
      </p>

      {succes && <MessageSucces texte={succes.texte} motDePasse={succes.motDePasse} />}
      <AlerteErreur erreur={erreur} />

      {mode.type === "creation" && (
        <FormulaireCreation
          roles={roles}
          societes={societes}
          onAnnuler={() => setMode({ type: "liste" })}
          onCree={async (u, mdp) => {
            setMode({ type: "liste" });
            await fini(`Compte « ${u.identifiant} » créé. Transmettez-lui son identifiant et ce mot de passe provisoire : il devra en choisir un nouveau à sa première connexion.`, mdp);
          }}
        />
      )}

      {enEdition && (
        <FicheUtilisateur
          key={enEdition.id}
          u={enEdition}
          moi={moi.id === enEdition.id}
          roles={roles}
          societes={societes}
          onFermer={() => setMode({ type: "liste" })}
          onFini={fini}
        />
      )}

      {utilisateurs && (
        <div className="table-defilante">
          <table className="table table-utilisateurs">
            <thead>
              <tr>
                <th>Nom</th>
                <th>Rôle et droits</th>
                <th>Sociétés</th>
                <th>État</th>
                <th>Dernière connexion</th>
                <th className="nombre">Sessions</th>
                <th>
                  <span className="visuellement-cache">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {utilisateurs.map((u) => (
                <tr key={u.id} className={u.actif ? (mode.type === "edition" && mode.id === u.id ? "selection" : undefined) : "inactif"}>
                  <td>
                    <strong>{u.nom}</strong>
                    {u.id === moi.id && <span className="badge neutre">Vous</span>}
                    <div className="discret mono">{u.identifiant}</div>
                  </td>
                  <td>
                    {roles[u.role]?.libelle ?? u.role}
                    {!droitsConformesAuRole(roles, u.role, u.droits) && <span className="badge neutre" title="Droits ajustés à la main">personnalisés</span>}
                    <div className="discret">{resumeDroits(u.droits)}</div>
                  </td>
                  <td>
                    {u.societes?.length ? (
                      <span title={u.societes.map((x) => `${x.code} — ${x.raisonSociale}`).join("\n")}>{u.societes.map((x) => x.code).join(", ")}</span>
                    ) : (
                      <span className="badge etat-bloque">Aucune</span>
                    )}
                  </td>
                  <td>
                    <EtatCompte u={u} />
                  </td>
                  <td>{dateHeure(u.derniereConnexion)}</td>
                  <td className="nombre">{u.sessionsOuvertes ?? 0}</td>
                  <td>
                    <button
                      type="button"
                      className="bouton petit"
                      aria-label={`Modifier ${u.nom}`}
                      onClick={() => {
                        setSucces(null);
                        setMode({ type: "edition", id: u.id });
                      }}
                    >
                      Modifier
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function EtatCompte({ u }: { u: Utilisateur }) {
  const badges: { texte: string; classe: string; titre?: string }[] = [];
  if (!u.actif) badges.push({ texte: "Désactivé", classe: "etat-desactive" });
  else if (u.verrouille) badges.push({ texte: "Bloqué", classe: "etat-bloque", titre: `Trop d'essais de mot de passe, jusqu'à ${dateHeure(u.verrouilleJusqua)}` });
  else badges.push({ texte: "Actif", classe: "etat-actif" });
  if (u.actif && u.doitChangerMotDePasse) badges.push({ texte: "Mot de passe provisoire", classe: "etat-provisoire", titre: "Il devra choisir son mot de passe à la prochaine connexion" });
  return (
    <span className="etats">
      {badges.map((b) => (
        <span key={b.texte} className={`badge ${b.classe}`} title={b.titre}>
          {b.texte}
        </span>
      ))}
    </span>
  );
}

function MessageSucces({ texte, motDePasse }: { texte: string; motDePasse?: string }) {
  const [copie, setCopie] = useState(false);
  return (
    <div className="alerte succes" role="status">
      <p>{texte}</p>
      {motDePasse && (
        <p className="mdp-transmis">
          Mot de passe provisoire : <code>{motDePasse}</code>{" "}
          <button
            type="button"
            className="bouton petit"
            onClick={() =>
              void navigator.clipboard.writeText(motDePasse).then(
                () => setCopie(true),
                () => setCopie(false),
              )
            }
          >
            {copie ? "Copié" : "Copier"}
          </button>
        </p>
      )}
    </div>
  );
}

/** Cases à cocher des droits, avec le libellé fourni par l'API. */
function CasesDroits(props: { droits: string[]; onChange: (d: string[]) => void; bloque?: string[]; raisonBloque?: string }) {
  const { libellesDroits } = useSession();
  return (
    <fieldset className="cases-droits">
      <legend>Droits</legend>
      <ul>
        {ORDRE_DROITS.map((d) => {
          const bloque = props.bloque?.includes(d);
          return (
            <li key={d}>
              <label title={bloque ? props.raisonBloque : undefined}>
                <input type="checkbox" checked={props.droits.includes(d)} disabled={bloque} onChange={(e) => props.onChange(basculerDroit(props.droits, d, e.target.checked))} />
                <span>
                  <strong>{NOMS_DROITS[d]}</strong>
                  <small className="discret"> — {libellesDroits[d] ?? d}</small>
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}

/** Cases à cocher des sociétés auxquelles l'utilisateur a accès (au moins une). */
function CasesSocietes(props: { societes: SocieteResume[]; ids: string[]; onChange: (ids: string[]) => void }) {
  const ordre = props.societes.map((s) => s.id);
  return (
    <fieldset className="cases-droits">
      <legend>Sociétés autorisées</legend>
      <p className="discret">L'utilisateur choisit sa société de travail parmi celles-ci, dans la barre latérale.</p>
      <ul>
        {props.societes.map((s) => (
          <li key={s.id}>
            <label>
              <input type="checkbox" checked={props.ids.includes(s.id)} onChange={(e) => props.onChange(basculerSociete(props.ids, s.id, e.target.checked, ordre))} />
              <span>
                <strong>{s.code}</strong>
                <small className="discret"> — {s.raisonSociale}</small>
              </span>
            </label>
          </li>
        ))}
      </ul>
    </fieldset>
  );
}

function ChoixRole({ id, role, roles, onChange }: { id: string; role: string; roles: Record<string, { libelle: string }>; onChange: (r: RoleUtilisateur) => void }) {
  return (
    <select id={id} value={role} onChange={(e) => onChange(e.target.value as RoleUtilisateur)}>
      {Object.entries(roles).map(([code, r]) => (
        <option key={code} value={code}>
          {r.libelle}
        </option>
      ))}
    </select>
  );
}

function FormulaireCreation(props: { roles: Record<string, { libelle: string; droits: string[] }>; societes: SocieteResume[]; onAnnuler: () => void; onCree: (u: Utilisateur, motDePasse: string) => Promise<void> }) {
  const [identifiant, setIdentifiant] = useState("");
  const [nom, setNom] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<RoleUtilisateur>("COMMERCIAL");
  const [droits, setDroits] = useState<string[]>(() => droitsDuRole(props.roles, "COMMERCIAL"));
  const [motDePasse, setMotDePasse] = useState(() => genererMotDePasse());
  const { societe } = useSession();
  // Par défaut : la société de travail de l'administrateur.
  const [societeIds, setSocieteIds] = useState<string[]>(() => (societe ? [societe.id] : []));
  const [erreur, setErreur] = useState<ErreurAffichee | null>(null);
  const [envoi, setEnvoi] = useState(false);

  async function creer(e: FormEvent) {
    e.preventDefault();
    setErreur(null);
    const ident = identifiant.trim().toLowerCase();
    const erreurs: string[] = [];
    if (!/^[a-z0-9._-]{2,40}$/.test(ident)) erreurs.push("Identifiant : 2 à 40 lettres sans accent, chiffres, points ou tirets.");
    if (!nom.trim()) erreurs.push("Nom : obligatoire.");
    const probleme = problemeMotDePasse(motDePasse, ident);
    if (probleme) erreurs.push(`Mot de passe provisoire : ${probleme}`);
    if (!societeIds.length) erreurs.push("Sociétés autorisées : cochez au moins une société.");
    if (erreurs.length) return setErreur({ message: "Le compte ne peut pas être créé :", details: erreurs });
    setEnvoi(true);
    try {
      const u = await api.creerUtilisateur({ identifiant: ident, nom: nom.trim(), email: email.trim() || null, role, droits, societeIds, motDePasse });
      await props.onCree(u, motDePasse);
    } catch (err) {
      setErreur(versErreur(err));
      setEnvoi(false);
    }
  }

  return (
    <form className="formulaire bloc-edition" onSubmit={(e) => void creer(e)}>
      <h2>Nouvel utilisateur</h2>
      <fieldset>
        <legend>Compte</legend>
        <div className="grille">
          <Champ libelle="Identifiant" requis aide="Pour se connecter : minuscules sans accent, ex. « marie » ou « m.durand ».">
            {(id, idAide) => <input id={id} value={identifiant} autoFocus autoCapitalize="none" spellCheck={false} maxLength={40} aria-describedby={idAide} onChange={(e) => setIdentifiant(e.target.value)} />}
          </Champ>
          <Champ libelle="Nom affiché" requis>
            {(id) => <input id={id} value={nom} maxLength={100} onChange={(e) => setNom(e.target.value)} />}
          </Champ>
          <Champ libelle="E-mail">
            {(id) => <input id={id} type="email" value={email} onChange={(e) => setEmail(e.target.value)} />}
          </Champ>
          <Champ libelle="Rôle" aide="Choisir un rôle coche ses droits habituels.">
            {(id) => (
              <ChoixRole
                id={id}
                role={role}
                roles={props.roles}
                onChange={(r) => {
                  setRole(r);
                  setDroits(droitsDuRole(props.roles, r));
                }}
              />
            )}
          </Champ>
          <Champ libelle="Mot de passe provisoire" requis large>
            {(id) => (
              <>
                <SaisieMotDePasseProvisoire id={id} valeur={motDePasse} identifiant={identifiant} onChange={setMotDePasse} />
                <ReglesMotDePasse motDePasse={motDePasse} identifiant={identifiant} />
                <small className="aide">L'utilisateur devra le remplacer par un mot de passe personnel à sa première connexion.</small>
              </>
            )}
          </Champ>
        </div>
      </fieldset>
      <CasesDroits droits={droits} onChange={setDroits} />
      <CasesSocietes societes={props.societes} ids={societeIds} onChange={setSocieteIds} />
      <AlerteErreur erreur={erreur} />
      <div className="actions pied">
        <button type="submit" className="bouton principal" disabled={envoi}>
          {envoi ? "Création…" : "Créer le compte"}
        </button>
        <button type="button" className="bouton" onClick={props.onAnnuler}>
          Annuler
        </button>
      </div>
    </form>
  );
}

function FicheUtilisateur(props: {
  u: Utilisateur;
  moi: boolean;
  roles: Record<string, { libelle: string; droits: string[] }>;
  societes: SocieteResume[];
  onFermer: () => void;
  onFini: (texte: string, motDePasse?: string) => Promise<void>;
}) {
  const { u } = props;
  const [nom, setNom] = useState(u.nom);
  const [email, setEmail] = useState(u.email ?? "");
  const [role, setRole] = useState<RoleUtilisateur>(u.role);
  const [droits, setDroits] = useState<string[]>(u.droits);
  const societesAvant = (u.societes ?? []).map((s) => s.id);
  const [societeIds, setSocieteIds] = useState<string[]>(societesAvant);
  const [reinit, setReinit] = useState<string | null>(null);
  const [erreur, setErreur] = useState<ErreurAffichee | null>(null);
  const [envoi, setEnvoi] = useState(false);

  const modifie =
    nom !== u.nom || email !== (u.email ?? "") || role !== u.role || droits.join() !== ORDRE_DROITS.filter((d) => u.droits.includes(d)).join() || !memesSocietes(societeIds, societesAvant);

  async function agir(action: () => Promise<unknown>, texte: string, motDePasse?: string) {
    setErreur(null);
    setEnvoi(true);
    try {
      await action();
      await props.onFini(texte, motDePasse);
    } catch (err) {
      setErreur(versErreur(err));
    } finally {
      setEnvoi(false);
    }
  }

  function enregistrer(e: FormEvent) {
    e.preventDefault();
    if (!nom.trim()) return setErreur({ message: "Nom : obligatoire.", details: [] });
    if (!societeIds.length) return setErreur({ message: "Sociétés autorisées : cochez au moins une société.", details: [] });
    // Modification partielle : on n'envoie que ce qui a changé.
    const data: Parameters<typeof api.modifierUtilisateur>[1] = {};
    if (nom.trim() !== u.nom) data.nom = nom.trim();
    if (email.trim() !== (u.email ?? "")) data.email = email.trim() || null;
    if (role !== u.role) data.role = role;
    if (role !== u.role || droits.join() !== ORDRE_DROITS.filter((d) => u.droits.includes(d)).join()) data.droits = droits;
    if (!memesSocietes(societeIds, societesAvant)) data.societeIds = societeIds;
    void agir(() => api.modifierUtilisateur(u.id, data), `Compte « ${u.identifiant} » enregistré. Les nouveaux droits s'appliquent immédiatement.`);
  }

  function basculerActif() {
    const message = u.actif
      ? `Désactiver le compte de ${u.nom} ?\n\nIl ne pourra plus se connecter et ses sessions ouvertes seront fermées immédiatement. Son historique est conservé ; vous pourrez le réactiver.`
      : `Réactiver le compte de ${u.nom} ?`;
    if (!window.confirm(message)) return;
    void agir(() => api.modifierUtilisateur(u.id, { actif: !u.actif }), u.actif ? `Compte « ${u.identifiant} » désactivé.` : `Compte « ${u.identifiant} » réactivé.`);
  }

  function reinitialiser(e: FormEvent) {
    e.preventDefault();
    if (reinit == null) return;
    const probleme = problemeMotDePasse(reinit, u.identifiant);
    if (probleme) return setErreur({ message: probleme, details: [] });
    const mdp = reinit;
    void agir(
      async () => {
        await api.reinitialiserMotDePasse(u.id, mdp);
        setReinit(null);
      },
      `Mot de passe de « ${u.identifiant} » réinitialisé et sessions fermées. Transmettez-lui ce mot de passe provisoire : il devra le changer à sa prochaine connexion.`,
      mdp,
    );
  }

  return (
    <div className="bloc bloc-edition">
      <div className="titre-bloc">
        <h2>
          {u.nom} <span className="discret mono">{u.identifiant}</span>
        </h2>
        <button type="button" className="bouton petit" onClick={props.onFermer}>
          Fermer
        </button>
      </div>
      <form className="formulaire" onSubmit={enregistrer}>
        <fieldset>
          <legend>Compte</legend>
          <div className="grille">
            <Champ libelle="Nom affiché" requis>
              {(id) => <input id={id} value={nom} maxLength={100} onChange={(e) => setNom(e.target.value)} />}
            </Champ>
            <Champ libelle="E-mail">
              {(id) => <input id={id} type="email" value={email} onChange={(e) => setEmail(e.target.value)} />}
            </Champ>
            <Champ libelle="Rôle" aide="Changer de rôle coche ses droits habituels.">
              {(id) => (
                <ChoixRole
                  id={id}
                  role={role}
                  roles={props.roles}
                  onChange={(r) => {
                    setRole(r);
                    setDroits(droitsDuRole(props.roles, r));
                  }}
                />
              )}
            </Champ>
          </div>
        </fieldset>
        <CasesDroits droits={droits} onChange={setDroits} bloque={props.moi ? ["administration"] : undefined} raisonBloque="Vous ne pouvez pas retirer vos propres droits d'administration." />
        <CasesSocietes societes={props.societes} ids={societeIds} onChange={setSocieteIds} />
        <div className="actions">
          <button type="submit" className="bouton principal" disabled={envoi || !modifie}>
            {envoi ? "Enregistrement…" : "Enregistrer"}
          </button>
        </div>
      </form>

      <h3>Accès et sécurité</h3>
      <AlerteErreur erreur={erreur} />
      <div className="actions">
        {u.verrouille && (
          <button type="button" className="bouton" disabled={envoi} onClick={() => void agir(() => api.modifierUtilisateur(u.id, { debloquer: true }), `Compte « ${u.identifiant} » débloqué.`)}>
            Débloquer le compte
          </button>
        )}
        <button type="button" className="bouton" disabled={envoi || reinit != null} onClick={() => setReinit(genererMotDePasse(u.identifiant))}>
          Réinitialiser le mot de passe
        </button>
        <button
          type="button"
          className="bouton"
          disabled={envoi || !u.sessionsOuvertes}
          title={u.sessionsOuvertes ? "Déconnecte cet utilisateur sur tous ses postes" : "Aucune session ouverte"}
          onClick={() => {
            if (props.moi && !window.confirm("Fermer toutes vos sessions, y compris celle-ci ? Vous devrez vous reconnecter.")) return;
            void agir(() => api.fermerSessions(u.id), `Sessions de « ${u.identifiant} » fermées : il devra se reconnecter.`);
          }}
        >
          Fermer les sessions ({u.sessionsOuvertes ?? 0})
        </button>
        <button type="button" className={`bouton${u.actif ? " danger" : ""}`} disabled={envoi || props.moi} title={props.moi ? "Vous ne pouvez pas désactiver votre propre compte." : undefined} onClick={basculerActif}>
          {u.actif ? "Désactiver le compte" : "Réactiver le compte"}
        </button>
      </div>

      {reinit != null && (
        <form className="bloc sous-formulaire" onSubmit={reinitialiser}>
          <h3>Nouveau mot de passe provisoire</h3>
          <Champ libelle="Mot de passe provisoire" large>
            {(id) => <SaisieMotDePasseProvisoire id={id} valeur={reinit} identifiant={u.identifiant} onChange={setReinit} />}
          </Champ>
          <ReglesMotDePasse motDePasse={reinit} identifiant={u.identifiant} />
          <p className="discret">Ses sessions ouvertes seront fermées et il devra choisir un nouveau mot de passe à la connexion.</p>
          <div className="actions">
            <button type="submit" className="bouton principal" disabled={envoi}>
              Réinitialiser
            </button>
            <button type="button" className="bouton" onClick={() => setReinit(null)}>
              Annuler
            </button>
          </div>
        </form>
      )}
      <p className="discret">
        Compte créé le {dateHeure(u.createdAt)}. Dernière connexion : {dateHeure(u.derniereConnexion).toLowerCase()}.
      </p>
    </div>
  );
}
