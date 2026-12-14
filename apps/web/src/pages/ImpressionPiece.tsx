import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { api, ErreurApi, messageErreur } from "../api";
import type { Emetteur, Piece } from "../types";
import { euros } from "../utils/prix";
import { BlocTotaux } from "./EditeurPiece";
import { CHEMIN_PIECE, dateCourte } from "./ListePieces";

const fmtQuantite = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 3 });
const fmtRemise = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 });
const fmtPrix = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", minimumFractionDigits: 2, maximumFractionDigits: 4 });

/** La fiche société n'est pas encore remplie (créée automatiquement au premier client). */
export function emetteurARenseigner(e: Emetteur | null | undefined): boolean {
  return !e || /à renseigner/i.test(e.raisonSociale) || !e.adresse;
}

/** Mise en page A4 d'un devis ou d'une commande, prête pour « Imprimer » ou « Enregistrer au format PDF ». */
export function ImpressionPiece() {
  const { id } = useParams();
  const [piece, setPiece] = useState<Piece | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    const ctrl = new AbortController();
    api
      .lirePiece(id, ctrl.signal)
      .then((p) => {
        setPiece(p);
        document.title = `${p.type === "DEVIS" ? "Devis" : "Commande"} ${p.numero} — ${p.clientNom}`; // nom proposé pour le PDF
      })
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) setErreur(e instanceof ErreurApi && e.statut === 404 ? "Pièce introuvable." : messageErreur(e));
      });
    return () => {
      ctrl.abort();
      document.title = "Gestion commerciale";
    };
  }, [id]);

  if (erreur) return <p className="alerte erreur" role="alert">{erreur}</p>;
  if (!piece) return <p className="discret">Chargement…</p>;

  const devis = piece.type === "DEVIS";
  const e = piece.emetteur;
  const aRenseigner = emetteurARenseigner(e);
  const avecRemise = piece.lignes.some((l) => l.type === "ARTICLE" && l.remisePct > 0);
  const colonnes = avecRemise ? 7 : 6;

  return (
    <div className="impression">
      <div className="barre-impression ecran-seulement">
        <Link to={`${CHEMIN_PIECE[piece.type]}/${piece.id}`}>← Retour {devis ? "au devis" : "à la commande"}</Link>
        <button type="button" className="bouton principal" onClick={() => window.print()}>
          Imprimer
        </button>
        <span className="discret">Pour un PDF, choisissez « Enregistrer au format PDF » comme imprimante.</span>
      </div>
      {aRenseigner && (
        <p className="alerte avertissement ecran-seulement">
          Les coordonnées de votre société (raison sociale, adresse, SIREN, n° de TVA) ne sont pas encore renseignées : elles devront être complétées pour
          qu'elles apparaissent en haut de vos pièces. Ce message n'est pas imprimé.
        </p>
      )}

      <article className="feuille">
        <header className="feuille-entete">
          <div className="emetteur">
            {e && !/à renseigner/i.test(e.raisonSociale) && (
              <>
                <strong className="emetteur-nom">{e.raisonSociale}</strong>
                {e.adresse && <span className="texte-multiligne">{e.adresse}</span>}
                {(e.codePostal || e.ville) && <span>{[e.codePostal, e.ville].filter(Boolean).join(" ")}</span>}
                {e.siren && <span>SIREN {e.siren}</span>}
                {e.tvaIntracom && <span>TVA {e.tvaIntracom}</span>}
              </>
            )}
          </div>
          <div className="titre-piece">
            <h1>{devis ? "Devis" : "Commande"}</h1>
            <dl>
              <div>
                <dt>N°</dt>
                <dd>{piece.numero}</dd>
              </div>
              <div>
                <dt>Date</dt>
                <dd>{dateCourte(piece.date)}</dd>
              </div>
              {devis && piece.dateValidite && (
                <div>
                  <dt>Valable jusqu'au</dt>
                  <dd>{dateCourte(piece.dateValidite)}</dd>
                </div>
              )}
              {piece.referenceClient && (
                <div>
                  <dt>Votre référence</dt>
                  <dd>{piece.referenceClient}</dd>
                </div>
              )}
              {piece.origine && (
                <div>
                  <dt>Devis</dt>
                  <dd>{piece.origine.numero}</dd>
                </div>
              )}
            </dl>
          </div>
        </header>

        <section className="destinataire">
          <strong>{piece.clientNom}</strong>
          {piece.clientAdresse && <span className="texte-multiligne">{piece.clientAdresse}</span>}
          {(piece.clientCodePostal || piece.clientVille) && <span>{[piece.clientCodePostal, piece.clientVille].filter(Boolean).join(" ")}</span>}
          {piece.clientSiren && <span className="petit">SIREN {piece.clientSiren}</span>}
          {piece.clientTva && <span className="petit">TVA {piece.clientTva}</span>}
          <span className="petit discret">Code client {piece.client.code}</span>
        </section>

        {piece.objet && (
          <p className="objet">
            <strong>Objet :</strong> {piece.objet}
          </p>
        )}

        <table className="lignes-impression">
          <thead>
            <tr>
              <th>Code</th>
              <th>Désignation</th>
              <th className="nombre">Qté</th>
              <th className="nombre">PU HT</th>
              {avecRemise && <th className="nombre">Remise</th>}
              <th className="nombre">TVA</th>
              <th className="nombre">Montant HT</th>
            </tr>
          </thead>
          <tbody>
            {piece.lignes.map((l) =>
              l.type === "TEXTE" ? (
                <tr key={l.id} className="ligne-texte">
                  <td />
                  <td colSpan={colonnes - 1} className="texte-multiligne">
                    {l.designation}
                  </td>
                </tr>
              ) : (
                <tr key={l.id}>
                  <td className="mono">{l.code}</td>
                  <td>
                    <span className="texte-multiligne">{l.designation}</span>
                    {l.ecoParticipationHT > 0 && <small className="eco">dont éco-participation : {euros(l.ecoParticipationHT)} HT par {l.unite?.toLowerCase() === "u" || !l.unite ? "unité" : l.unite}</small>}
                  </td>
                  <td className="nombre">
                    {fmtQuantite.format(l.quantite)}
                    {l.unite && l.unite.toUpperCase() !== "U" ? ` ${l.unite}` : ""}
                  </td>
                  <td className="nombre">{fmtPrix.format(l.prixUnitaireHT)}</td>
                  {avecRemise && <td className="nombre">{l.remisePct > 0 ? `${fmtRemise.format(l.remisePct)} %` : ""}</td>}
                  <td className="nombre">{String(l.tauxTva).replace(".", ",")} %</td>
                  <td className="nombre">{euros(l.montantHT)}</td>
                </tr>
              ),
            )}
          </tbody>
        </table>

        <div className="pied-feuille">
          <div className="mentions">
            {piece.conditionsPaiement && (
              <p>
                <strong>Conditions de paiement :</strong> {piece.conditionsPaiement}
              </p>
            )}
            {piece.notes && <p className="texte-multiligne">{piece.notes}</p>}
          </div>
          <BlocTotaux totaux={piece} />
        </div>

        {devis && (
          <section className="accord">
            <p>
              <strong>Bon pour accord</strong>, date et signature :
            </p>
            <p className="petit discret">Précédé de la mention « Bon pour accord » et du cachet de l'entreprise.</p>
          </section>
        )}
      </article>
    </div>
  );
}
