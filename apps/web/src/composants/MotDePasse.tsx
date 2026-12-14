import { useState } from "react";
import { genererMotDePasse, problemeMotDePasse, REGLES_MOT_DE_PASSE } from "../utils/motDePasse";

/** Rappel des règles, avec l'éventuel problème du mot de passe saisi. */
export function ReglesMotDePasse({ motDePasse, identifiant, id }: { motDePasse: string; identifiant: string; id?: string }) {
  const probleme = motDePasse ? problemeMotDePasse(motDePasse, identifiant) : null;
  return (
    <div id={id} className="regles-mdp" aria-live="polite">
      <span>Le mot de passe doit comporter :</span>
      <ul>
        {REGLES_MOT_DE_PASSE.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>
      {motDePasse && (probleme ? <p className="aide erreur">{probleme}</p> : <p className="aide ok">Mot de passe conforme.</p>)}
    </div>
  );
}

/**
 * Mot de passe provisoire choisi par l'administrateur : saisie libre ou générée, bouton « Copier »
 * pour le transmettre à l'utilisateur (qui le changera à sa première connexion).
 */
export function SaisieMotDePasseProvisoire(props: { id: string; idAide?: string; valeur: string; identifiant: string; onChange: (v: string) => void }) {
  const [copie, setCopie] = useState<string | null>(null);

  async function copier() {
    try {
      await navigator.clipboard.writeText(props.valeur);
      setCopie("Copié dans le presse-papiers.");
    } catch {
      setCopie("Copie impossible : sélectionnez le texte et copiez-le à la main.");
    }
  }

  return (
    <div className="saisie-mdp">
      <div className="ligne-champ">
        <input
          id={props.id}
          className="mono"
          value={props.valeur}
          autoComplete="new-password"
          spellCheck={false}
          aria-describedby={props.idAide}
          onChange={(e) => {
            setCopie(null);
            props.onChange(e.target.value);
          }}
        />
        <button
          type="button"
          className="bouton"
          onClick={() => {
            setCopie(null);
            props.onChange(genererMotDePasse(props.identifiant));
          }}
        >
          Générer
        </button>
        <button type="button" className="bouton" disabled={!props.valeur} onClick={() => void copier()}>
          Copier
        </button>
      </div>
      {copie && (
        <small className="aide" role="status">
          {copie}
        </small>
      )}
    </div>
  );
}
