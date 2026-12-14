import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { api, messageErreur } from "../api";
import type { Article } from "../types";
import { euros } from "../utils/prix";
import { classerResultats, lireRechercheRapide } from "../utils/pieces";
import { useDebounce } from "../utils/useDebounce";

const CLE_DESCRIPTION = "devis.ajouterDescription";
const MAX_RESULTATS = 8;

/**
 * Ajout rapide d'une ligne depuis le catalogue : on tape une référence ou un mot, Entrée ajoute l'article surligné,
 * les flèches changent d'article, et le curseur revient ici pour la ligne suivante.
 * « 3*p2726he » ajoute directement 3 unités.
 */
export function RechercheCatalogue(props: {
  champ: RefObject<HTMLInputElement | null>;
  onArticle: (a: Article, options: { quantite: number; avecDescription: boolean }) => void;
  /** Absent : pas de ligne libre (écrans de stock, où seuls les articles du catalogue ont un sens). */
  onLigneLibre?: (designation: string, quantite: number) => void;
  /** Mode stock : libellé et aide adaptés, pas d'option « description », articles non stockés signalés. */
  stock?: boolean;
  /** Choix d'un article de remplacement (rendez-vous assisté) : ni option « description » ni saisie « 3*code ». */
  choix?: boolean;
  libelle?: string;
}) {
  const id = useId();
  const [saisie, setSaisie] = useState("");
  const { quantite, recherche } = lireRechercheRapide(saisie);
  const rechercheStable = useDebounce(recherche, 200);
  const [resultats, setResultats] = useState<Article[]>([]);
  const [resultatsPour, setResultatsPour] = useState<string | null>(null);
  const [actif, setActif] = useState(0);
  const [erreur, setErreur] = useState<string | null>(null);
  const [avecDescription, setAvecDescription] = useState(() => localStorage.getItem(CLE_DESCRIPTION) === "oui");
  const ajoutEnCours = useRef(false);

  const chercher = async (q: string, signal?: AbortSignal) => {
    const liste = await api.listerArticles({ q }, signal);
    return classerResultats(liste, q).slice(0, MAX_RESULTATS);
  };

  useEffect(() => {
    if (!rechercheStable) {
      setResultats([]);
      setResultatsPour(null);
      return;
    }
    const ctrl = new AbortController();
    chercher(rechercheStable, ctrl.signal)
      .then((liste) => {
        setResultats(liste);
        setResultatsPour(rechercheStable);
        setActif(0);
        setErreur(null);
      })
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) setErreur(messageErreur(e));
      });
    return () => ctrl.abort();
  }, [rechercheStable]);

  const reinitialiser = () => {
    setSaisie("");
    setResultats([]);
    setResultatsPour(null);
    setActif(0);
    props.champ.current?.focus();
  };

  const ajouterArticle = (a: Article) => {
    props.onArticle(a, { quantite, avecDescription });
    reinitialiser();
  };

  const ajouterLibre = () => {
    if (!props.onLigneLibre) return;
    props.onLigneLibre(recherche, quantite);
    setSaisie("");
    setResultats([]);
    setResultatsPour(null);
  };

  /** Entrée : si les résultats affichés ne correspondent pas encore à la saisie (frappe rapide), on cherche tout de suite. */
  const valider = async () => {
    if (!recherche || ajoutEnCours.current) return;
    if (resultatsPour === recherche) {
      const a = resultats[actif];
      if (a) ajouterArticle(a);
      else ajouterLibre();
      return;
    }
    ajoutEnCours.current = true;
    try {
      const liste = await chercher(recherche);
      if (liste[0]) ajouterArticle(liste[0]);
      else {
        setResultats([]);
        setResultatsPour(recherche);
      }
    } catch (e) {
      setErreur(messageErreur(e));
    } finally {
      ajoutEnCours.current = false;
    }
  };

  const aucunResultat = resultatsPour !== null && resultatsPour === recherche && resultats.length === 0;
  const listeVisible = resultatsPour !== null && resultatsPour === recherche && resultats.length > 0;

  return (
    <div className="catalogue">
      <div className="catalogue-saisie">
        <label htmlFor={id} className="libelle-champ">
          {props.libelle ?? "Ajouter un article"}
        </label>
        <div className="combo">
          <input
            ref={props.champ}
            id={id}
            type="search"
            role="combobox"
            aria-expanded={listeVisible}
            aria-controls={`${id}-liste`}
            aria-activedescendant={listeVisible ? `${id}-${actif}` : undefined}
            aria-describedby={`${id}-aide`}
            autoComplete="off"
            spellCheck={false}
            placeholder="Référence, code, code-barres ou mot (ex. p2726he, écran 27)…"
            value={saisie}
            onChange={(e) => setSaisie(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActif((a) => Math.min(a + 1, Math.max(resultats.length - 1, 0)));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActif((a) => Math.max(a - 1, 0));
              } else if (e.key === "Enter") {
                e.preventDefault();
                void valider();
              } else if (e.key === "Escape") {
                setSaisie("");
              }
            }}
          />
          {listeVisible && (
            <ul className="combo-liste resultats-catalogue" role="listbox" id={`${id}-liste`} aria-label="Articles trouvés">
              {resultats.map((a, i) => (
                <li
                  key={a.id}
                  id={`${id}-${i}`}
                  role="option"
                  aria-selected={i === actif}
                  className={i === actif ? "actif" : undefined}
                  onMouseDown={(e) => {
                    e.preventDefault(); // garde le curseur dans la recherche
                    ajouterArticle(a);
                  }}
                  onMouseEnter={() => setActif(i)}
                >
                  <span className="mono">{a.code}</span>
                  <span className="resultat-designation">
                    {a.designation}
                    <small className="discret">{[a.marque, a.referenceFabricant].filter(Boolean).join(" · ")}</small>
                  </span>
                  <span className="nombre">
                    {props.stock ? (
                      a.type === "STOCKE" ? (
                        a.suiviSerie && <span className="badge neutre">N° de série</span>
                      ) : (
                        <span className="badge alerte-badge">Non stocké</span>
                      )
                    ) : a.prixVenteHT == null ? (
                      <span className="badge alerte-badge">Prix à fixer</span>
                    ) : (
                      `${euros(a.prixVenteHT)} HT`
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
        {!props.stock && !props.choix && (
        <label className="case-filtre">
          <input
            type="checkbox"
            checked={avecDescription}
            onChange={(e) => {
              setAvecDescription(e.target.checked);
              localStorage.setItem(CLE_DESCRIPTION, e.target.checked ? "oui" : "non");
            }}
          />
          Ajouter la description
        </label>
        )}
      </div>
      <p id={`${id}-aide`} className="aide">
        {props.stock || props.choix
          ? "Entrée choisit l'article surligné (flèches ↑ ↓ pour choisir). Le code-barres de l'article fonctionne aussi."
          : "Entrée ajoute l'article surligné (flèches ↑ ↓ pour choisir). Astuce : « 3*p2726he » ajoute 3 unités."}
      </p>
      {aucunResultat && (
        <div className="catalogue-vide" role="status">
          <span>Aucun article trouvé pour « {recherche} ».</span>
          {props.onLigneLibre && (
            <button type="button" className="bouton petit" onClick={ajouterLibre}>
              Ligne libre (Entrée)
            </button>
          )}
          <a className="bouton petit" href={`/articles/assistant?texte=${encodeURIComponent(recherche)}`} target="_blank" rel="noopener">
            Créer cet article avec l'IA ↗
          </a>
        </div>
      )}
      {erreur && <p className="aide erreur">{erreur}</p>}
    </div>
  );
}
