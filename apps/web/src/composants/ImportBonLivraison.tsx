import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { api, ErreurApi, messageErreur } from "../api";
import type { AnalyseBL } from "../types";
import { fichierAccepte, preparerFichierBL } from "../utils/receptionBL";

type Erreur = { message: string; statut: number };

/**
 * Import du bon de livraison fournisseur (photo ou PDF) : l'IA le lit et l'écran de réception est pré-rempli.
 * Rien n'est enregistré : l'utilisateur relit, corrige et enregistre la réception.
 */
export function ImportBonLivraison({ onAnalyse, desactive }: { onAnalyse: (a: AnalyseBL) => Promise<void> | void; desactive?: boolean }) {
  const fichierRef = useRef<HTMLInputElement>(null);
  const photoRef = useRef<HTMLInputElement>(null);
  const ctrl = useRef<AbortController | null>(null);
  const [attente, setAttente] = useState(false);
  const [secondes, setSecondes] = useState(0);
  const [nom, setNom] = useState<string | null>(null);
  const [erreur, setErreur] = useState<Erreur | null>(null);

  useEffect(() => () => ctrl.current?.abort(), []);
  useEffect(() => {
    if (!attente) return;
    setSecondes(0);
    const t = setInterval(() => setSecondes((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [attente]);

  async function analyser(fichier: File | undefined) {
    if (!fichier) return;
    if (!fichierAccepte(fichier.type, fichier.name)) {
      setErreur({ message: "Choisissez une photo (JPEG, PNG, WebP) ou un PDF du bon de livraison.", statut: 415 });
      return;
    }
    ctrl.current?.abort();
    const c = new AbortController();
    ctrl.current = c;
    setErreur(null);
    setNom(fichier.name);
    setAttente(true);
    try {
      const { contenu, nom: nomEnvoye } = await preparerFichierBL(fichier);
      const analyse = await api.analyserBonLivraison(contenu, nomEnvoye, c.signal);
      if (c.signal.aborted) return;
      await onAnalyse(analyse);
    } catch (e) {
      if (c.signal.aborted) return;
      setErreur({ message: messageErreur(e), statut: e instanceof ErreurApi ? e.statut : 0 });
    } finally {
      if (!c.signal.aborted) setAttente(false);
    }
  }

  function annuler() {
    ctrl.current?.abort();
    setAttente(false);
  }

  const choisi = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = ""; // permet de renvoyer le même fichier
    void analyser(f);
  };

  return (
    <section className="bloc import-bl" aria-labelledby="titre-import-bl">
      <h2 id="titre-import-bl">
        Importer le bon de livraison <span className="badge ia">IA</span>
      </h2>
      <p className="discret">
        Photographiez ou déposez le bon de livraison du fournisseur (photo ou PDF) : l'IA le lit et pré-remplit le fournisseur, le n° de BL, les
        articles, les quantités et les numéros de série. Rien n'est enregistré avant que vous ayez vérifié et cliqué sur « Enregistrer la réception ». Le
        document n'est pas conservé.
      </p>
      <div className="actions">
        <button type="button" className="bouton principal" disabled={attente || desactive} onClick={() => photoRef.current?.click()}>
          Prendre une photo
        </button>
        <button type="button" className="bouton" disabled={attente || desactive} onClick={() => fichierRef.current?.click()}>
          Choisir une photo ou un PDF
        </button>
        {attente && (
          <button type="button" className="bouton" onClick={annuler}>
            Annuler
          </button>
        )}
      </div>
      <input ref={photoRef} type="file" accept="image/*" capture="environment" className="visuellement-cache" tabIndex={-1} aria-hidden="true" onChange={choisi} />
      <input ref={fichierRef} type="file" accept="image/*,application/pdf,.heic,.heif" className="visuellement-cache" tabIndex={-1} aria-hidden="true" onChange={choisi} />
      {attente && (
        <p className="attente" role="status">
          <span className="roue" aria-hidden="true" /> Lecture de {nom ?? "du document"} par l'IA… cela prend en général 15 à 60 secondes ({secondes} s).
        </p>
      )}
      {erreur?.statut === 503 ? (
        <div className="alerte avertissement" role="alert">
          <p>
            <strong>L'assistant IA n'est pas configuré.</strong> Ajoutez la clé <code>ANTHROPIC_API_KEY</code> dans <code>apps/api/.env</code> sur le serveur,
            puis redémarrez l'API. La saisie manuelle de la réception ci-dessous fonctionne normalement.
          </p>
        </div>
      ) : (
        erreur && (
          <div className="alerte erreur" role="alert">
            <p>{erreur.message}</p>
            {erreur.statut === 502 && <p>Vous pouvez réessayer, ou saisir la réception manuellement ci-dessous.</p>}
          </div>
        )
      )}
    </section>
  );
}
