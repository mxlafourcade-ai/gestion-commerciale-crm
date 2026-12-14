import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { api, ErreurApi, messageErreur } from "../api";
import { FormulaireArticle } from "../composants/FormulaireArticle";
import type { Famille, PropositionArticle } from "../types";
import { depuisProposition } from "../utils/articles";

const EXEMPLE = `Dell P2726HE
ou une ligne copiée, par exemple :
210-BRQX  Dell Pro 27 Plus Hub USB-C Monitor - P2726HE  1  190,40 €  Éco-part. 2,13 €`;

const LIBELLES_CONFIANCE = { haute: "Confiance haute", moyenne: "Confiance moyenne", faible: "Confiance faible" } as const;

const MOTIFS = { reference: "même référence fabricant", codeBarres: "même code-barres", designation: "désignation proche" } as const;

type Erreur = { message: string; statut: number };

export function AssistantArticle() {
  const navigate = useNavigate();
  // Texte pré-rempli depuis la saisie d'un devis (« Créer cet article avec l'IA »).
  const [texte, setTexte] = useState(() => new URLSearchParams(window.location.search).get("texte") ?? "");
  const [familles, setFamilles] = useState<Famille[]>([]);
  const [proposition, setProposition] = useState<PropositionArticle | null>(null);
  const [numero, setNumero] = useState(0); // remet le formulaire à neuf à chaque proposition
  const [attente, setAttente] = useState(false);
  const [secondes, setSecondes] = useState(0);
  const [erreur, setErreur] = useState<Erreur | null>(null);
  const ctrl = useRef<AbortController | null>(null);

  useEffect(() => {
    const c = new AbortController();
    api.listerFamilles(c.signal).then(setFamilles, () => undefined);
    return () => {
      c.abort();
      ctrl.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!attente) return;
    setSecondes(0);
    const t = setInterval(() => setSecondes((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [attente]);

  async function proposer(e: FormEvent) {
    e.preventDefault();
    if (texte.trim().length < 2) {
      setErreur({ message: "Saisissez une référence ou collez une ligne de document.", statut: 400 });
      return;
    }
    ctrl.current?.abort();
    const c = new AbortController();
    ctrl.current = c;
    setAttente(true);
    setErreur(null);
    setProposition(null);
    try {
      const p = await api.proposerArticle(texte.trim(), c.signal);
      setProposition(p);
      setNumero((n) => n + 1);
    } catch (err) {
      if (c.signal.aborted) return;
      setErreur({ message: messageErreur(err), statut: err instanceof ErreurApi ? err.statut : 0 });
    } finally {
      if (!c.signal.aborted) setAttente(false);
    }
  }

  function annuler() {
    ctrl.current?.abort();
    setAttente(false);
  }

  const doublonsForts = proposition?.doublons.filter((d) => d.motif !== "designation") ?? [];
  const doublonsProches = proposition?.doublons.filter((d) => d.motif === "designation") ?? [];

  return (
    <section>
      <p className="fil">
        <Link to="/articles">← Articles</Link>
      </p>
      <div className="titre-page">
        <h1>Créer un article avec l'IA</h1>
        <div className="actions">
          <Link to="/articles/nouveau" className="bouton">
            Saisie manuelle
          </Link>
        </div>
      </div>
      <p className="discret">
        L'assistant reconnaît le produit et prépare la fiche. Rien n'est enregistré tant que vous n'avez pas vérifié et validé. Seul le texte saisi
        ci-dessous est envoyé à l'IA.
      </p>

      <form onSubmit={proposer} className="formulaire">
        <fieldset>
          <legend>Produit à reconnaître</legend>
          <div className="champ">
            <label htmlFor="texte-assistant">Référence ou ligne de devis / facture / bon de livraison</label>
            <textarea
              id="texte-assistant"
              rows={4}
              value={texte}
              onChange={(e) => setTexte(e.target.value)}
              placeholder={EXEMPLE}
              maxLength={4000}
              disabled={attente}
            />
          </div>
          <div className="actions pied">
            <button type="submit" className="bouton principal" disabled={attente}>
              {attente ? "Recherche en cours…" : "Proposer une fiche"}
            </button>
            {attente && (
              <button type="button" className="bouton" onClick={annuler}>
                Annuler
              </button>
            )}
          </div>
          {attente && (
            <p className="attente" role="status">
              <span className="roue" aria-hidden="true" /> L'assistant recherche le produit… cela prend en général 10 à 30 secondes ({secondes} s).
            </p>
          )}
        </fieldset>
      </form>

      {erreur?.statut === 503 ? (
        <div className="alerte avertissement" role="alert">
          <p>
            <strong>L'assistant IA n'est pas configuré.</strong> Ajoutez la clé <code>ANTHROPIC_API_KEY</code> dans le fichier <code>apps/api/.env</code>,
            puis redémarrez l'API.
          </p>
          <p>
            En attendant, la <Link to="/articles/nouveau">création manuelle d'un article</Link> fonctionne normalement.
          </p>
        </div>
      ) : (
        erreur && (
          <div className="alerte erreur" role="alert">
            <p>{erreur.message}</p>
            {erreur.statut === 502 && <p>Vous pouvez réessayer, ou <Link to="/articles/nouveau">créer l'article manuellement</Link>.</p>}
          </div>
        )
      )}

      {proposition && (
        <>
          <section className="bloc proposition">
            <h2>
              Fiche proposée <span className={`badge confiance-${proposition.confiance}`}>{LIBELLES_CONFIANCE[proposition.confiance]}</span>
            </h2>
            {proposition.confiance === "faible" && (
              <p className="alerte erreur">L'assistant n'a pas reconnu le produit avec certitude : vérifiez chaque champ avant d'enregistrer.</p>
            )}

            {doublonsForts.length > 0 && (
              <div className="alerte erreur" role="alert">
                <p>
                  <strong>Cet article existe probablement déjà.</strong> N'en créez pas un second : ouvrez la fiche existante.
                </p>
                <ul>
                  {doublonsForts.map((d) => (
                    <li key={d.id}>
                      <Link to={`/articles/${d.id}`}>
                        {d.code} — {d.designation}
                      </Link>{" "}
                      ({MOTIFS[d.motif]})
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {doublonsProches.length > 0 && (
              <div className="alerte avertissement">
                <p>Articles ressemblants déjà au catalogue :</p>
                <ul>
                  {doublonsProches.map((d) => (
                    <li key={d.id}>
                      <Link to={`/articles/${d.id}`}>
                        {d.code} — {d.designation}
                      </Link>{" "}
                      ({MOTIFS[d.motif]})
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {proposition.aVerifier.length > 0 && (
              <div className="alerte avertissement">
                <p>À vérifier avant d'enregistrer :</p>
                <ul>
                  {proposition.aVerifier.map((v, i) => (
                    <li key={i}>{v}</li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          <FormulaireArticle
            key={numero}
            initial={depuisProposition(proposition.fiche)}
            familles={familles}
            origine="IA"
            venteAFixer
            libelleEnvoi="Enregistrer l'article"
            onEnregistre={(a) => navigate(`/articles/${a.id}`, { state: { succes: `Article ${a.code} créé avec l'assistant IA.` } })}
          />
        </>
      )}
    </section>
  );
}
