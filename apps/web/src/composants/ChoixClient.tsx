import { useEffect, useId, useRef, useState } from "react";
import { api, messageErreur } from "../api";
import type { Tiers } from "../types";
import { useDebounce } from "../utils/useDebounce";

export interface ClientChoisi {
  id: string;
  code: string;
  raisonSociale: string;
  ville?: string | null;
}

/** Choix du client par recherche (nom, code, SIREN, ville) ; flèches haut/bas puis Entrée pour valider. */
export function ChoixClient(props: { valeur: ClientChoisi | null; onChange: (c: Tiers) => void; autoFocus?: boolean; invalide?: boolean }) {
  const id = useId();
  const [edition, setEdition] = useState(!props.valeur);
  const [saisie, setSaisie] = useState("");
  const q = useDebounce(saisie.trim(), 250);
  const [resultats, setResultats] = useState<Tiers[]>([]);
  const [resultatsPour, setResultatsPour] = useState("");
  const [actif, setActif] = useState(0);
  const [ouvert, setOuvert] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const champ = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!edition || !q) {
      setResultats([]);
      return;
    }
    const ctrl = new AbortController();
    api
      .listerClients(q, ctrl.signal)
      .then((liste) => {
        setResultats(liste.filter((t) => t.type !== "FOURNISSEUR").slice(0, 8));
        setResultatsPour(q);
        setActif(0);
        setErreur(null);
      })
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) setErreur(messageErreur(e));
      });
    return () => ctrl.abort();
  }, [q, edition]);

  const choisir = (t: Tiers) => {
    props.onChange(t);
    setEdition(false);
    setSaisie("");
    setOuvert(false);
  };

  if (!edition && props.valeur)
    return (
      <div className="client-choisi">
        <span>
          <strong>{props.valeur.raisonSociale}</strong> <span className="discret mono">{props.valeur.code}</span>
          {props.valeur.ville && <span className="discret"> · {props.valeur.ville}</span>}
        </span>
        <button
          type="button"
          className="bouton petit"
          onClick={() => {
            setEdition(true);
            setTimeout(() => champ.current?.focus(), 0);
          }}
        >
          Changer
        </button>
      </div>
    );

  const listeVisible = ouvert && q !== "" && resultats.length > 0;
  return (
    <div className="combo">
      <input
        ref={champ}
        id={id}
        type="search"
        role="combobox"
        aria-label="Rechercher un client"
        aria-expanded={listeVisible}
        aria-controls={`${id}-liste`}
        aria-activedescendant={listeVisible ? `${id}-${actif}` : undefined}
        aria-invalid={props.invalide || undefined}
        autoComplete="off"
        autoFocus={props.autoFocus}
        placeholder="Nom, code, SIREN ou ville du client…"
        value={saisie}
        onChange={(e) => {
          setSaisie(e.target.value);
          setOuvert(true);
        }}
        onFocus={() => setOuvert(true)}
        onBlur={() => setTimeout(() => setOuvert(false), 150)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActif((a) => Math.min(a + 1, resultats.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActif((a) => Math.max(a - 1, 0));
          } else if (e.key === "Enter") {
            e.preventDefault();
            const t = resultats[actif];
            if (t && resultatsPour === saisie.trim()) choisir(t);
          } else if (e.key === "Escape" && props.valeur) {
            setEdition(false);
            setSaisie("");
          }
        }}
      />
      {listeVisible && (
        <ul className="combo-liste" role="listbox" id={`${id}-liste`}>
          {resultats.map((t, i) => (
            <li
              key={t.id}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === actif}
              className={i === actif ? "actif" : undefined}
              onMouseDown={(e) => {
                e.preventDefault();
                choisir(t);
              }}
              onMouseEnter={() => setActif(i)}
            >
              <strong>{t.raisonSociale}</strong> <span className="discret mono">{t.code}</span>
              {t.ville && <span className="discret"> · {t.codePostal} {t.ville}</span>}
              {t.type === "PROSPECT" && <span className="badge neutre">Prospect</span>}
            </li>
          ))}
        </ul>
      )}
      {ouvert && q !== "" && resultatsPour === saisie.trim() && resultats.length === 0 && !erreur && <p className="aide">Aucun client trouvé.</p>}
      {erreur && <p className="aide erreur">{erreur}</p>}
    </div>
  );
}
