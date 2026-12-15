import { useEffect, useRef } from "react";
import { Link, useLocation } from "react-router";
import { useSession } from "./Session";

/** Nom de l'utilisateur connecté dans l'en-tête : administration (si droit), Microsoft 365, « Changer mon mot de passe » et « Déconnexion ». */
export function MenuUtilisateur() {
  const { utilisateur, roles, deconnecter, peut } = useSession();
  const menu = useRef<HTMLDetailsElement>(null);
  const { pathname } = useLocation();

  // Referme le menu après navigation ou clic ailleurs.
  useEffect(() => {
    if (menu.current) menu.current.open = false;
  }, [pathname]);
  useEffect(() => {
    const clic = (e: MouseEvent) => {
      if (menu.current?.open && !menu.current.contains(e.target as Node)) menu.current.open = false;
    };
    document.addEventListener("click", clic);
    return () => document.removeEventListener("click", clic);
  }, []);

  return (
    <details className="menu-utilisateur" ref={menu}>
      <summary title="Votre compte">
        <span className="pastille" aria-hidden="true">
          {utilisateur.nom.trim().charAt(0).toUpperCase()}
        </span>
        <span className="nom-compte">{utilisateur.nom}</span>
      </summary>
      <div className="menu-deroulant">
        <p className="discret">
          {utilisateur.identifiant} · {roles[utilisateur.role]?.libelle ?? utilisateur.role}
        </p>
        {peut("administration") && (
          <>
            <Link to="/utilisateurs">Utilisateurs</Link>
            <Link to="/parametres/societes">Sociétés</Link>
            <Link to="/parametres/societe">Votre société</Link>
            <hr />
          </>
        )}
        <Link to="/parametres/microsoft">Microsoft 365 (Outlook, Teams)</Link>
        <Link to="/mon-mot-de-passe">Changer mon mot de passe</Link>
        <button type="button" className="lien" onClick={() => void deconnecter()}>
          Déconnexion
        </button>
      </div>
    </details>
  );
}
