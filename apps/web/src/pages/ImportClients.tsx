import { useRef, useState, type ChangeEvent } from "react";
import { Link } from "react-router";
import { api, messageErreur } from "../api";
import type { Anomalie, ResultatAnalyseImport, ResultatValidationImport } from "../types";

const COLONNES_ATTENDUES = [
  "Code client",
  "Raison sociale",
  "SIREN",
  "N° TVA intracom",
  "Type (client/prospect)",
  "Intra-groupe (oui/non)",
  "Adresse",
  "Code postal",
  "Ville",
  "Pays",
  "Téléphone",
  "E-mail facturation",
  "Contact principal",
  "Fonction contact",
  "E-mail contact",
  "Conditions de paiement",
  "Grille tarifaire",
  "Source",
];

type Etape =
  | { nom: "choix" }
  | { nom: "analyse" }
  | { nom: "apercu"; resultat: ResultatAnalyseImport; avertissement?: string }
  | { nom: "validation"; resultat: ResultatAnalyseImport }
  | { nom: "termine"; resultat: ResultatValidationImport };

export function ImportClients() {
  const [fichier, setFichier] = useState<File | null>(null);
  const [etape, setEtape] = useState<Etape>({ nom: "choix" });
  const [erreur, setErreur] = useState<string | null>(null);
  const champFichier = useRef<HTMLInputElement>(null);

  async function choisir(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0] ?? null;
    setFichier(f);
    setErreur(null);
    if (!f) {
      setEtape({ nom: "choix" });
      return;
    }
    if (!f.name.toLowerCase().endsWith(".xlsx")) {
      setErreur("Choisissez un classeur Excel au format .xlsx.");
      setEtape({ nom: "choix" });
      return;
    }
    setEtape({ nom: "analyse" });
    try {
      const r = await api.importerClients(f, "analyse");
      if (r.mode !== "analyse") throw new Error("Réponse inattendue.");
      setEtape({ nom: "apercu", resultat: r });
    } catch (err) {
      setErreur(messageErreur(err));
      setEtape({ nom: "choix" });
    }
  }

  async function valider() {
    if (!fichier || etape.nom !== "apercu") return;
    const analyse = etape.resultat;
    setErreur(null);
    setEtape({ nom: "validation", resultat: analyse });
    try {
      const r = await api.importerClients(fichier, "valider");
      if (r.mode === "valider") setEtape({ nom: "termine", resultat: r });
      else
        setEtape({
          nom: "apercu",
          resultat: r,
          avertissement: "Les données ont changé depuis l'analyse : rien n'a été importé. Vérifiez le nouvel aperçu.",
        });
    } catch (err) {
      setErreur(messageErreur(err));
      setEtape({ nom: "apercu", resultat: analyse });
    }
  }

  function recommencer() {
    setFichier(null);
    setErreur(null);
    setEtape({ nom: "choix" });
    if (champFichier.current) champFichier.current.value = "";
  }

  const enCours = etape.nom === "analyse" || etape.nom === "validation";

  return (
    <section>
      <p className="fil">
        <Link to="/clients">← Clients</Link>
      </p>
      <h1>Importer des clients depuis Excel</h1>

      {etape.nom !== "termine" && (
        <div className="bloc">
          <p>
            Choisissez un classeur <strong>.xlsx</strong>. Le fichier est d'abord analysé : <strong>rien n'est enregistré</strong> tant que vous
            n'avez pas cliqué sur « Valider l'import ».
          </p>
          <label className="bouton fichier">
            {fichier ? "Choisir un autre fichier" : "Choisir un fichier"}
            <input
              ref={champFichier}
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={choisir}
              disabled={enCours}
            />
          </label>
          {fichier && <span className="nom-fichier">{fichier.name}</span>}
          <details className="colonnes">
            <summary>Colonnes reconnues (première ligne du classeur)</summary>
            <p>
              Seule « Raison sociale » est obligatoire. {COLONNES_ATTENDUES.join(" · ")}
            </p>
          </details>
        </div>
      )}

      {erreur && <p className="alerte erreur" role="alert">{erreur}</p>}
      {etape.nom === "analyse" && <p className="discret" role="status">Analyse du fichier en cours…</p>}

      {(etape.nom === "apercu" || etape.nom === "validation") && (
        <Apercu
          resultat={etape.resultat}
          avertissement={etape.nom === "apercu" ? etape.avertissement : undefined}
          enCours={etape.nom === "validation"}
          onValider={valider}
          onAnnuler={recommencer}
        />
      )}

      {etape.nom === "termine" && (
        <div className="bloc">
          <p className="alerte succes" role="status">
            Import terminé : {etape.resultat.crees} client{etape.resultat.crees > 1 ? "s" : ""} créé{etape.resultat.crees > 1 ? "s" : ""}.
          </p>
          {etape.resultat.anomalies.length > 0 && <TableAnomalies titre="Avertissements" anomalies={etape.resultat.anomalies} classe="avertissement" />}
          <div className="actions">
            <Link to="/clients" className="bouton principal">
              Voir la liste des clients
            </Link>
            <button type="button" className="bouton" onClick={recommencer}>
              Importer un autre fichier
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

function Apercu(props: {
  resultat: ResultatAnalyseImport;
  avertissement?: string;
  enCours: boolean;
  onValider: () => void;
  onAnnuler: () => void;
}) {
  const { resultat } = props;
  const erreurs = resultat.anomalies.filter((a) => a.gravite === "erreur");
  const avertissements = resultat.anomalies.filter((a) => a.gravite === "avertissement");
  const bloque = erreurs.length > 0;
  const possible = !bloque && resultat.aCreer > 0;

  return (
    <div className="bloc">
      <h2>Résultat de l'analyse</h2>
      {props.avertissement && <p className="alerte avertissement">{props.avertissement}</p>}
      <div className="compteurs">
        <div className="compteur">
          <span className="valeur">{resultat.aCreer}</span>
          <span>à créer</span>
        </div>
        <div className={`compteur${bloque ? " rouge" : ""}`}>
          <span className="valeur">{erreurs.length}</span>
          <span>erreur{erreurs.length > 1 ? "s" : ""}</span>
        </div>
        <div className={`compteur${avertissements.length ? " orange" : ""}`}>
          <span className="valeur">{avertissements.length}</span>
          <span>avertissement{avertissements.length > 1 ? "s" : ""}</span>
        </div>
      </div>

      {bloque && (
        <p className="alerte erreur" role="alert">
          Le fichier contient des erreurs : l'import est bloqué. Corrigez les lignes signalées dans Excel puis choisissez de nouveau le fichier.
        </p>
      )}
      {erreurs.length > 0 && <TableAnomalies titre="Erreurs (bloquantes)" anomalies={erreurs} classe="erreur" />}
      {avertissements.length > 0 && <TableAnomalies titre="Avertissements (non bloquants)" anomalies={avertissements} classe="avertissement" />}

      {resultat.apercu.length > 0 && (
        <>
          <h3>
            Aperçu des clients à créer
            {resultat.aCreer > resultat.apercu.length && (
              <span className="discret">
                {" "}
                ({resultat.apercu.length} premiers sur {resultat.aCreer})
              </span>
            )}
          </h3>
          <div className="table-defilante">
            <table className="table">
              <thead>
                <tr>
                  <th>Ligne</th>
                  <th>Code</th>
                  <th>Raison sociale</th>
                  <th>SIREN</th>
                  <th className="secondaire">N° TVA</th>
                  <th className="secondaire">Ville</th>
                  <th className="secondaire">Type</th>
                  <th className="secondaire">Contact</th>
                </tr>
              </thead>
              <tbody>
                {resultat.apercu.map((c) => (
                  <tr key={c.ligne}>
                    <td>{c.ligne}</td>
                    <td className="mono">{c.code}</td>
                    <td>
                      {c.raisonSociale}
                      {c.intraGroupe && <span className="badge">Groupe</span>}
                    </td>
                    <td className="mono">{c.siren ?? "—"}</td>
                    <td className="secondaire mono">{c.tvaIntracom ?? "—"}</td>
                    <td className="secondaire">{[c.codePostal, c.ville].filter(Boolean).join(" ") || "—"}</td>
                    <td className="secondaire">{c.type === "PROSPECT" ? "Prospect" : "Client"}</td>
                    <td className="secondaire">{c.contact ? c.contact.nom : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {resultat.aCreer === 0 && !bloque && <p className="vide">Aucun nouveau client à créer dans ce fichier.</p>}

      <div className="actions pied">
        <button type="button" className="bouton principal" onClick={props.onValider} disabled={!possible || props.enCours}>
          {props.enCours ? "Import en cours…" : `Valider l'import${possible ? ` (${resultat.aCreer})` : ""}`}
        </button>
        <button type="button" className="bouton" onClick={props.onAnnuler} disabled={props.enCours}>
          Annuler
        </button>
      </div>
    </div>
  );
}

function TableAnomalies(props: { titre: string; anomalies: Anomalie[]; classe: "erreur" | "avertissement" }) {
  return (
    <div className={`anomalies ${props.classe}`}>
      <h3>
        {props.titre} ({props.anomalies.length})
      </h3>
      <div className="table-defilante">
        <table className="table">
          <thead>
            <tr>
              <th>Ligne</th>
              <th>Message</th>
            </tr>
          </thead>
          <tbody>
            {props.anomalies.map((a, i) => (
              <tr key={i}>
                <td>{a.ligne}</td>
                <td>{a.message}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
