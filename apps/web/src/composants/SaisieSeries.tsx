import { useId, useRef, useState } from "react";
import { ajouterSeries, type OptionsSeries } from "../utils/stock";

/**
 * Saisie de numéros de série pensée pour la douchette : la douchette « tape » le numéro puis Entrée,
 * le numéro rejoint la liste et le curseur reste dans le champ pour le suivant.
 * Un collage de plusieurs numéros (un par ligne ou séparés par des espaces) les ajoute tous.
 */
export function SaisieSeries(props: {
  series: string[];
  onChange: (series: string[]) => void;
  libelle: string;
  options?: OptionsSeries;
  /** Numéros proposés en un clic (ex. en stock dans le dépôt). */
  suggestions?: string[];
  libelleSuggestions?: string;
  /** Reçoit le champ de saisie, pour y placer le curseur depuis la page. */
  enregistrerChamp?: (el: HTMLInputElement | null) => void;
  /** Échap dans le champ (ex. retour à la recherche d'article). */
  onEchap?: () => void;
  autoFocus?: boolean;
  desactive?: boolean;
}) {
  const id = useId();
  const [saisie, setSaisie] = useState("");
  const [erreurs, setErreurs] = useState<string[]>([]);
  const [dernier, setDernier] = useState<string | null>(null);
  const champ = useRef<HTMLInputElement>(null);

  const ajouter = (texte: string) => {
    if (!texte.trim()) return;
    const r = ajouterSeries(props.series, texte, props.options);
    setErreurs(r.erreurs);
    setDernier(r.ajoutees.length ? r.ajoutees[r.ajoutees.length - 1]! : null);
    if (r.ajoutees.length) props.onChange(r.series);
    setSaisie("");
  };

  const retirer = (n: string) => {
    props.onChange(props.series.filter((s) => s !== n));
    setErreurs([]);
    champ.current?.focus();
  };

  const suggestions = (props.suggestions ?? []).filter((s) => !props.series.includes(s));
  const complet = props.options?.max != null && props.series.length >= props.options.max;

  return (
    <div className="saisie-series">
      <div className="saisie-series-champ">
        <label htmlFor={id} className="visuellement-cache">
          {props.libelle}
        </label>
        <input
          ref={(el) => {
            champ.current = el;
            props.enregistrerChamp?.(el);
          }}
          id={id}
          className="mono"
          autoComplete="off"
          spellCheck={false}
          autoFocus={props.autoFocus}
          disabled={props.desactive}
          placeholder={complet ? "Quantité atteinte" : "Scannez ou tapez un n° de série puis Entrée"}
          value={saisie}
          aria-describedby={`${id}-etat`}
          aria-invalid={erreurs.length > 0 || undefined}
          onChange={(e) => setSaisie(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault(); // la douchette envoie Entrée : on ajoute, on ne soumet pas le formulaire
              ajouter(saisie);
            } else if (e.key === "Escape" && props.onEchap) {
              e.preventDefault();
              props.onEchap();
            }
          }}
          onPaste={(e) => {
            const texte = e.clipboardData.getData("text");
            if (/[\s,;]/.test(texte.trim())) {
              e.preventDefault();
              ajouter(texte);
            }
          }}
        />
        <span className="compte-series" aria-hidden="true">
          {props.series.length}
          {props.options?.max != null ? ` / ${props.options.max}` : ""}
        </span>
      </div>
      <div id={`${id}-etat`} aria-live="polite">
        {erreurs.map((e) => (
          <small key={e} className="aide erreur bloc-aide">
            {e}
          </small>
        ))}
        {!erreurs.length && dernier && <small className="visuellement-cache">{dernier} ajouté.</small>}
      </div>
      {props.series.length > 0 && (
        <ul className="puces-series" aria-label={`${props.libelle} saisis`}>
          {props.series.map((n) => (
            <li key={n} className={n === dernier ? "puce recente" : "puce"}>
              <span className="mono">{n}</span>
              {!props.desactive && (
                <button type="button" className="retirer" aria-label={`Retirer ${n}`} title="Retirer" onClick={() => retirer(n)}>
                  ✕
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!props.desactive && !complet && suggestions.length > 0 && (
        <div className="suggestions-series">
          <span className="discret">{props.libelleSuggestions ?? "En stock :"}</span>
          {suggestions.slice(0, 30).map((n) => (
            <button key={n} type="button" className="puce suggestion mono" aria-label={`Ajouter ${n}`} onClick={() => {
              ajouter(n);
              champ.current?.focus();
            }}>
              + {n}
            </button>
          ))}
          {suggestions.length > 30 && <span className="discret">… et {suggestions.length - 30} autres</span>}
        </div>
      )}
    </div>
  );
}
