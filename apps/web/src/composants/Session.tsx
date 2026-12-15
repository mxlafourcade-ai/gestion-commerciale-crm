import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { api, evenementsSession, SESSION_EXPIREE } from "../api";
import type { EtatAuth, SocieteAutorisee, SocieteResume, Utilisateur } from "../types";
import { aDroit, type Droit } from "../utils/droits";

interface ValeurSession {
  utilisateur: Utilisateur;
  /** Libellés des droits et rôles (fournis par l'API). */
  libellesDroits: Record<string, string>;
  roles: EtatAuth["roles"];
  peut: (droit: Droit) => boolean;
  deconnecter: () => Promise<void>;
  /** Relit l'utilisateur connecté (après un changement de mot de passe, par ex.). */
  recharger: () => Promise<void>;
  /** Société de travail active. */
  societe: SocieteResume | null;
  /** Sociétés auxquelles l'utilisateur a accès. */
  societes: SocieteAutorisee[];
  /** Change de société de travail : la session est relue et l'on repart du tableau de bord. */
  changerSociete: (societeId: string) => Promise<void>;
}

const ContexteSession = createContext<ValeurSession | null>(null);

/** Utilisateur connecté et ses droits. Ne s'utilise qu'à l'intérieur de l'application connectée. */
export function useSession(): ValeurSession {
  const s = useContext(ContexteSession);
  if (!s) throw new Error("useSession hors de la session");
  return s;
}

/** Raccourci : l'utilisateur connecté a-t-il ce droit ? */
export function usePeut(droit: Droit): boolean {
  return useSession().peut(droit);
}

type Phase =
  | { type: "chargement" }
  | { type: "injoignable"; message: string }
  | { type: "etat"; etat: EtatAuth; message: string | null };

/**
 * Charge l'état de connexion et choisit l'écran : premier administrateur, connexion,
 * mot de passe obligatoire, ou l'application. Revient à la connexion sur tout 401.
 */
export function FournisseurSession(props: {
  rendu: (p: {
    phase: Phase;
    recharger: () => Promise<void>;
    session: ValeurSession | null;
  }) => ReactNode;
}) {
  const [phase, setPhase] = useState<Phase>({ type: "chargement" });
  const navigate = useNavigate();

  const recharger = useCallback(async (message: string | null = null) => {
    try {
      const etat = await api.etatConnexion();
      setPhase({ type: "etat", etat, message });
    } catch (e) {
      setPhase({ type: "injoignable", message: e instanceof Error ? e.message : "Serveur injoignable." });
    }
  }, []);

  useEffect(() => {
    void recharger();
  }, [recharger]);

  // 401 reçu n'importe où : la session a expiré ou a été fermée par un administrateur.
  useEffect(() => {
    const surExpiration = () => {
      setPhase((p) =>
        p.type === "etat" && p.etat.utilisateur
          ? { type: "etat", etat: { ...p.etat, utilisateur: null }, message: "Votre session a expiré ou a été fermée : reconnectez-vous pour continuer." }
          : p,
      );
    };
    evenementsSession.addEventListener(SESSION_EXPIREE, surExpiration);
    return () => evenementsSession.removeEventListener(SESSION_EXPIREE, surExpiration);
  }, []);

  const utilisateur = phase.type === "etat" ? phase.etat.utilisateur : null;
  const etat = phase.type === "etat" ? phase.etat : null;

  const session = useMemo<ValeurSession | null>(() => {
    if (!utilisateur || !etat) return null;
    return {
      utilisateur,
      libellesDroits: etat.droits,
      roles: etat.roles,
      peut: (d) => aDroit(utilisateur, d),
      deconnecter: async () => {
        try {
          await api.deconnecter();
        } finally {
          // Le prochain utilisateur repart de l'accueil, pas de la page du précédent.
          navigate("/", { replace: true });
          await recharger("Vous êtes déconnecté.");
        }
      },
      recharger: () => recharger(),
      societe: etat.societe ?? null,
      societes: etat.societes ?? [],
      changerSociete: async (societeId) => {
        await api.changerSociete(societeId);
        await recharger();
        navigate("/crm");
      },
    };
  }, [utilisateur, etat, recharger, navigate]);

  return (
    <ContexteSession.Provider value={session}>
      {props.rendu({ phase, recharger: () => recharger(), session })}
    </ContexteSession.Provider>
  );
}

export type { Phase };
