import { useEffect, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router";
import { useSession } from "./Session";
import { MenuUtilisateur } from "./MenuUtilisateur";

/** Petites icônes au trait (24×24), décoratives : le libellé du lien porte le sens. */
const TRACES: Record<string, ReactNode> = {
  tableau: (
    <>
      <rect x="3" y="3" width="7" height="9" rx="1" />
      <rect x="14" y="3" width="7" height="5" rx="1" />
      <rect x="14" y="12" width="7" height="9" rx="1" />
      <rect x="3" y="16" width="7" height="5" rx="1" />
    </>
  ),
  clients: (
    <>
      <circle cx="9" cy="8" r="4" />
      <path d="M2 21c0-4 3-6 7-6s7 2 7 6" />
      <path d="M17 4a4 4 0 0 1 0 8M22 21c0-3-1.5-5-4-5.7" />
    </>
  ),
  import: <path d="M12 3v12m0 0-4-4m4 4 4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />,
  devis: (
    <>
      <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" />
      <path d="M14 3v6h6M8 13h8M8 17h5" />
    </>
  ),
  commandes: (
    <>
      <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
      <path d="M3 6h18M16 10a4 4 0 0 1-8 0" />
    </>
  ),
  factures: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M3 10h18M7 15h4" />
    </>
  ),
  reglements: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M15 9.5c-.5-1-1.6-1.5-3-1.5-1.7 0-3 .9-3 2s1.3 1.7 3 2 3 .9 3 2-1.3 2-3 2c-1.4 0-2.5-.5-3-1.5M12 6v2m0 8v2" />
    </>
  ),
  catalogue: (
    <>
      <path d="M21 8 12 3 3 8v8l9 5 9-5z" />
      <path d="M3 8l9 5 9-5M12 13v8" />
    </>
  ),
  stock: (
    <>
      <path d="M3 21V9l9-6 9 6v12" />
      <path d="M7 21v-8h10v8M7 17h10" />
    </>
  ),
  preparations: (
    <>
      <path d="M9 11l3 3 8-8" />
      <path d="M20 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
    </>
  ),
  comptabilite: <path d="M4 19V5M10 19V9M16 19v-6M22 19H2" />,
  menu: <path d="M4 6h16M4 12h16M4 18h16" />,
};

export function Icone({ nom, taille = 18 }: { nom: keyof typeof TRACES; taille?: number }) {
  return (
    <svg aria-hidden="true" width={taille} height={taille} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      {TRACES[nom]}
    </svg>
  );
}

function Lien({ vers, icone, children, fin, actif }: { vers: string; icone: string; children: ReactNode; fin?: boolean; actif?: boolean }) {
  return (
    <NavLink to={vers} end={fin} className={actif === undefined ? undefined : () => (actif ? "active" : undefined)}>
      <Icone nom={icone} />
      {children}
    </NavLink>
  );
}

function Marque() {
  return (
    <Link to="/crm" className="marque">
      <span className="marque-logo" aria-hidden="true">
        GC
      </span>
      <span className="marque-texte">
        <span className="marque-nom">Gestion commerciale</span>
        <span className="marque-sous">Ventes, stock et CRM</span>
      </span>
    </Link>
  );
}

/**
 * Société de travail, sous la marque. Avec plusieurs sociétés autorisées, une liste permet d'en changer :
 * la session est relue et toutes les pages repartent dans la nouvelle société.
 */
function SelecteurSociete() {
  const { societe, societes, changerSociete } = useSession();
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  if (!societe) return <p className="societe-active societe-absente">Aucune société autorisée</p>;
  if (societes.length < 2)
    return (
      <div className="societe-active" title={`Société de travail : ${societe.raisonSociale}`}>
        <span className="societe-code">{societe.code}</span>
        <span className="societe-nom">{societe.raisonSociale}</span>
      </div>
    );
  return (
    <div className="selecteur-societe">
      <label htmlFor="choix-societe" className="selecteur-societe-titre">
        Société de travail
      </label>
      <select
        id="choix-societe"
        value={societe.id}
        disabled={enCours}
        onChange={async (e) => {
          setEnCours(true);
          setErreur(null);
          try {
            await changerSociete(e.target.value);
          } catch (err) {
            setErreur(err instanceof Error ? err.message : "Changement de société impossible.");
          } finally {
            setEnCours(false);
          }
        }}
      >
        {societes.map((s) => (
          <option key={s.id} value={s.id}>
            {s.code} — {s.raisonSociale}
          </option>
        ))}
      </select>
      {erreur && (
        <p className="selecteur-societe-erreur" role="alert">
          {erreur}
        </p>
      )}
    </div>
  );
}

/** Menu principal à gauche, rangé par métier ; sur petit écran il se replie derrière un bouton « Menu ». */
export function BarreLaterale() {
  const { pathname } = useLocation();
  const { peut } = useSession();
  const [ouverte, setOuverte] = useState(false);
  useEffect(() => setOuverte(false), [pathname]);
  useEffect(() => {
    if (!ouverte) return;
    const touche = (e: KeyboardEvent) => e.key === "Escape" && setOuverte(false);
    document.addEventListener("keydown", touche);
    return () => document.removeEventListener("keydown", touche);
  }, [ouverte]);

  const crmActif = pathname === "/crm" || (pathname.startsWith("/crm/") && !pathname.startsWith("/crm/opportunites"));
  const facturesActif = pathname.startsWith("/factures") || pathname.startsWith("/avoirs");

  return (
    <>
      <div className="barre-mobile">
        <Marque />
        <button type="button" className="bouton-menu" aria-label="Ouvrir le menu" aria-expanded={ouverte} aria-controls="barre-laterale" onClick={() => setOuverte(true)}>
          <Icone nom="menu" taille={20} />
        </button>
      </div>
      <button type="button" className={`voile-menu${ouverte ? " visible" : ""}`} aria-label="Fermer le menu" tabIndex={-1} onClick={() => setOuverte(false)} />
      <aside id="barre-laterale" className={`barre-laterale${ouverte ? " ouverte" : ""}`}>
        <div className="entete-barre">
          <Marque />
          <SelecteurSociete />
        </div>
        <nav className="menu-principal" aria-label="Menu principal">
          <div className="groupe-menu">
            <span className="groupe-menu-titre">Ventes</span>
            <Lien vers="/crm" icone="tableau" actif={crmActif}>
              Tableau de bord
            </Lien>
            <Lien vers="/crm/opportunites" icone="commandes">
              Opportunités
            </Lien>
            <Lien vers="/devis" icone="devis">
              Devis
            </Lien>
            <Lien vers="/commandes" icone="commandes">
              Commandes
            </Lien>
            <Lien vers="/clients" icone="clients" fin>
              Clients
            </Lien>
            {peut("clients") && (
              <Lien vers="/clients/import" icone="import">
                Import de clients
              </Lien>
            )}
          </div>
          <div className="groupe-menu">
            <span className="groupe-menu-titre">Logistique</span>
            <Lien vers="/articles" icone="catalogue">
              Catalogue
            </Lien>
            <Lien vers="/stock" icone="stock">
              Stock
            </Lien>
            <Lien vers="/preparations" icone="preparations">
              Préparations
            </Lien>
          </div>
          <div className="groupe-menu">
            <span className="groupe-menu-titre">Gestion</span>
            <Lien vers="/factures" icone="factures" actif={facturesActif}>
              Factures et avoirs
            </Lien>
            <Lien vers="/reglements" icone="reglements">
              Règlements
            </Lien>
            {peut("comptabilite") && (
              <Lien vers="/comptabilite" icone="comptabilite">
                Comptabilité
              </Lien>
            )}
          </div>
        </nav>
        <div className="pied-barre">
          <MenuUtilisateur />
        </div>
      </aside>
    </>
  );
}
