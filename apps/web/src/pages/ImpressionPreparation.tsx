import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { api, ErreurApi, messageErreur } from "../api";
import type { Emetteur, Piece, Preparation } from "../types";
import { quantite } from "../utils/stock";
import { emetteurARenseigner } from "./ImpressionPiece";
import { dateCourte } from "./ListePieces";

export type DocumentPreparation = "preparation" | "livraison";

const MAX_CASES = 60; // au-delà, une liste libre suffit

/**
 * Bon de préparation (liste de prélèvement, avant validation : cases vides pour noter les numéros de série)
 * ou bon de livraison (après validation : quantités livrées, numéros de série, zone de signature).
 */
export function ImpressionPreparation({ doc }: { doc: DocumentPreparation }) {
  const { id } = useParams();
  const [prep, setPrep] = useState<Preparation | null>(null);
  const [piece, setPiece] = useState<Piece | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const livraison = doc === "livraison";
  const titre = livraison ? "Bon de livraison" : "Bon de préparation";

  useEffect(() => {
    if (!id) return;
    const ctrl = new AbortController();
    api
      .lirePreparation(id, ctrl.signal)
      .then(async (p) => {
        setPrep(p);
        document.title = `${titre} ${p.numero} — ${p.commande.clientNom}`; // nom proposé pour le PDF
        setPiece(await api.lirePiece(p.commandeId, ctrl.signal));
      })
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) setErreur(e instanceof ErreurApi && e.statut === 404 ? "Ordre de préparation introuvable." : messageErreur(e));
      });
    return () => {
      ctrl.abort();
      document.title = "Gestion commerciale";
    };
  }, [id, titre]);

  if (erreur) return <p className="alerte erreur" role="alert">{erreur}</p>;
  if (!prep || !piece) return <p className="discret">Chargement…</p>;

  const c = prep.commande;
  const e: Emetteur | null | undefined = piece.emetteur;
  const lignes = livraison ? prep.lignes.filter((l) => l.quantitePreparee > 0) : prep.lignes;
  const partielle = livraison && prep.lignes.some((l) => l.quantitePreparee < l.quantiteDemandee);
  const avertissement =
    livraison && prep.statut !== "VALIDEE"
      ? "Cet ordre n'est pas encore validé : le bon de livraison sera complet après la validation de la préparation."
      : !livraison && prep.statut !== "A_PREPARER"
        ? `Cet ordre est déjà ${prep.statut === "VALIDEE" ? "validé" : "annulé"}.`
        : null;

  return (
    <div className="impression">
      <div className="barre-impression ecran-seulement">
        <Link to={`/preparations/${prep.id}`}>← Retour à la préparation</Link>
        <button type="button" className="bouton principal" onClick={() => window.print()}>
          Imprimer
        </button>
        <span className="discret">Pour un PDF, choisissez « Enregistrer au format PDF » comme imprimante.</span>
      </div>
      {avertissement && <p className="alerte avertissement ecran-seulement">{avertissement}</p>}
      {livraison && emetteurARenseigner(e) && (
        <p className="alerte avertissement ecran-seulement">Les coordonnées de votre société ne sont pas encore renseignées : elles n'apparaissent pas en haut du bon. Ce message n'est pas imprimé.</p>
      )}

      <article className="feuille">
        <header className="feuille-entete">
          <div className="emetteur">
            {e && !/à renseigner/i.test(e.raisonSociale) && (
              <>
                <strong className="emetteur-nom">{e.raisonSociale}</strong>
                {e.adresse && <span className="texte-multiligne">{e.adresse}</span>}
                {(e.codePostal || e.ville) && <span>{[e.codePostal, e.ville].filter(Boolean).join(" ")}</span>}
                {livraison && e.siren && <span>SIREN {e.siren}</span>}
              </>
            )}
          </div>
          <div className="titre-piece">
            <h1>{titre}</h1>
            <dl>
              <div>
                <dt>N°</dt>
                <dd>{prep.numero}</dd>
              </div>
              <div>
                <dt>Date</dt>
                <dd>{dateCourte(livraison ? (prep.dateValidation ?? prep.date) : prep.date)}</dd>
              </div>
              <div>
                <dt>Commande</dt>
                <dd>{c.numero}</dd>
              </div>
              {c.referenceClient && (
                <div>
                  <dt>Votre référence</dt>
                  <dd>{c.referenceClient}</dd>
                </div>
              )}
              {!livraison && (
                <div>
                  <dt>Dépôt</dt>
                  <dd>
                    {prep.depot.code} — {prep.depot.libelle}
                  </dd>
                </div>
              )}
            </dl>
          </div>
        </header>

        <section className="destinataire">
          {livraison && <span className="petit discret">Livré à</span>}
          <strong>{c.clientNom}</strong>
          {c.clientAdresse && <span className="texte-multiligne">{c.clientAdresse}</span>}
          {(c.clientCodePostal || c.clientVille) && <span>{[c.clientCodePostal, c.clientVille].filter(Boolean).join(" ")}</span>}
          <span className="petit discret">Code client {piece.client.code}</span>
        </section>

        {c.objet && (
          <p className="objet">
            <strong>Objet :</strong> {c.objet}
          </p>
        )}

        <table className="lignes-impression">
          <thead>
            <tr>
              <th>Code</th>
              <th>Désignation</th>
              <th className="nombre">{livraison ? "Qté livrée" : "Qté à préparer"}</th>
              {livraison ? <th>Numéros de série</th> : <th className="col-coche">Préparé</th>}
            </tr>
          </thead>
          <tbody>
            {lignes.map((l) => (
              <tr key={l.id}>
                <td className="mono">{l.article.code}</td>
                <td>
                  <span className="texte-multiligne">{livraison ? l.lignePiece.designation : l.article.designation}</span>
                  {!livraison && l.article.suiviSerie && (
                    <div className="cases-series" aria-label="Cases pour noter les numéros de série">
                      <small>N° de série :</small>
                      {Array.from({ length: Math.min(Math.ceil(l.quantiteDemandee), MAX_CASES) }, (_, i) => (
                        <span key={i} className="case-serie" />
                      ))}
                    </div>
                  )}
                </td>
                <td className="nombre">
                  {quantite(livraison ? l.quantitePreparee : l.quantiteDemandee)}
                  {l.article.unite && l.article.unite.toUpperCase() !== "U" ? ` ${l.article.unite}` : ""}
                  {livraison && l.quantitePreparee < l.quantiteDemandee && <small className="eco">sur {quantite(l.quantiteDemandee)}</small>}
                </td>
                {livraison ? (
                  <td className="mono series-impression">{l.series.map((s) => s.numero).join(", ")}</td>
                ) : (
                  <td className="col-coche">
                    <span className="case-coche" />
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>

        {partielle && <p className="petit">Livraison partielle : les quantités restantes feront l'objet d'une livraison ultérieure.</p>}

        {livraison ? (
          <section className="accord reception">
            <p>
              <strong>Reçu le</strong> ……………………………… <strong>par</strong> ………………………………………………
            </p>
            <p>Signature et cachet :</p>
            <p className="petit discret">Merci de vérifier le matériel à la réception et de noter toute réserve sur ce bon.</p>
          </section>
        ) : (
          <section className="accord reception">
            <p>
              <strong>Préparé le</strong> ……………………… <strong>par</strong> ………………………………
            </p>
            <p>Contrôlé par :</p>
          </section>
        )}
      </article>
    </div>
  );
}
