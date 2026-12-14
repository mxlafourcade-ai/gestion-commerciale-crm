import { ErreurApi, messageErreur } from "../api";

/** Erreur à afficher : le message de l'API et, s'il y en a, le détail champ par champ. */
export type ErreurAffichee = { message: string; details: string[] };

export const versErreur = (e: unknown): ErreurAffichee => ({ message: messageErreur(e), details: e instanceof ErreurApi ? e.details : [] });

export function AlerteErreur({ erreur }: { erreur: ErreurAffichee | null }) {
  if (!erreur) return null;
  return (
    <div className="alerte erreur" role="alert">
      <p>{erreur.message}</p>
      {erreur.details.length > 0 && (
        <ul>
          {erreur.details.map((d) => (
            <li key={d}>{d}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
