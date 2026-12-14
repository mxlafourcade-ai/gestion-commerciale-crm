import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { api } from "../api";
import type { Famille, ModeTresorerie, ParametresComptables, TypeCompteVente } from "../types";
import { AlerteErreur, versErreur, type ErreurAffichee } from "../composants/AlerteErreur";
import { Champ } from "../composants/Champ";
import { usePeut } from "../composants/Session";
import { compteValide, journalValide } from "../utils/comptabilite";

const TYPES_VENTE: { code: TypeCompteVente; libelle: string }[] = [
  { code: "STOCKE", libelle: "Matériel stocké" },
  { code: "SERVICE", libelle: "Prestations" },
  { code: "GARANTIE", libelle: "Garanties / support" },
  { code: "LICENCE", libelle: "Licences" },
  { code: "ABONNEMENT", libelle: "Abonnements" },
  { code: "FORFAIT", libelle: "Forfaits" },
  { code: "LIBRE", libelle: "Lignes libres (sans article)" },
];

const MODES: { code: ModeTresorerie; libelle: string }[] = [
  { code: "VIREMENT", libelle: "Virement" },
  { code: "CHEQUE", libelle: "Chèque" },
  { code: "CARTE", libelle: "Carte bancaire" },
  { code: "ESPECES", libelle: "Espèces" },
  { code: "PRELEVEMENT", libelle: "Prélèvement" },
];

const majuscules = (s: string) => s.toUpperCase().replace(/\s/g, "");
const tauxAffiche = (t: string) => `${t.replace(".", ",")} %`;

/** Erreurs de saisie, en français, avant l'envoi à l'API. */
function controler(p: ParametresComptables): string[] {
  const e: string[] = [];
  if (!journalValide(p.journalVentes)) e.push("Journal des ventes : 1 à 6 chiffres ou lettres majuscules.");
  if (!p.libelleJournalVentes.trim()) e.push("Libellé du journal des ventes : obligatoire.");
  if (!compteValide(p.compteCollectifClients)) e.push("Compte collectif clients : 3 à 13 chiffres ou lettres majuscules.");
  if (!compteValide(p.compteEcoParticipation)) e.push("Compte éco-participation : 3 à 13 chiffres ou lettres majuscules.");
  for (const t of TYPES_VENTE) if (!compteValide(p.comptesVente[t.code] ?? "")) e.push(`Compte de vente « ${t.libelle} » : 3 à 13 chiffres ou lettres majuscules.`);
  for (const [taux, c] of Object.entries(p.comptesTva)) if (!compteValide(c)) e.push(`TVA ${tauxAffiche(taux)} : 3 à 13 chiffres ou lettres majuscules.`);
  for (const m of MODES) {
    const t = p.tresorerie[m.code];
    if (!t || !journalValide(t.journal)) e.push(`${m.libelle} : code journal de 1 à 6 chiffres ou lettres majuscules.`);
    if (!t || !t.libelleJournal.trim()) e.push(`${m.libelle} : libellé du journal obligatoire.`);
    if (!t || !compteValide(t.compte)) e.push(`${m.libelle} : compte de 3 à 13 chiffres ou lettres majuscules.`);
  }
  return e;
}

/** Comptes et journaux utilisés par l'export vers Sage 100, et compte de vente propre à chaque famille d'articles. */
export function PageParametrageComptable() {
  const [p, setP] = useState<ParametresComptables | null>(null);
  const [erreur, setErreur] = useState<ErreurAffichee | null>(null);
  const [succes, setSucces] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    api
      .lireParametresComptables(ctrl.signal)
      .then(setP)
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) setErreur(versErreur(e));
      });
    return () => ctrl.abort();
  }, []);

  const maj = (f: (x: ParametresComptables) => ParametresComptables) => {
    setP((x) => (x ? f(x) : x));
    setSucces(null);
  };

  async function enregistrer(e: FormEvent) {
    e.preventDefault();
    if (!p) return;
    setErreur(null);
    setSucces(null);
    const erreurs = controler(p);
    if (erreurs.length) return setErreur({ message: "Le paramétrage ne peut pas être enregistré :", details: erreurs });
    setEnvoi(true);
    try {
      const r = await api.modifierParametresComptables({
        journalVentes: p.journalVentes.trim(),
        libelleJournalVentes: p.libelleJournalVentes.trim(),
        compteCollectifClients: p.compteCollectifClients.trim(),
        compteEcoParticipation: p.compteEcoParticipation.trim(),
        comptesVente: p.comptesVente,
        comptesTva: p.comptesTva,
        tresorerie: p.tresorerie,
      });
      setP(r);
      setSucces("Paramétrage enregistré : il s'applique aux prochains aperçus et exports.");
    } catch (err) {
      setErreur(versErreur(err));
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <section className="page-parametrage-comptable">
      <p className="fil">
        <Link to="/comptabilite">← Comptabilité</Link>
      </p>
      <div className="titre-page">
        <h1>Paramétrage comptable</h1>
      </div>
      <p className="discret">
        Comptes et journaux de votre plan comptable Sage 100 utilisés pour l'export. À vérifier une fois avec votre comptable. Un export déjà créé n'est pas modifié par un
        changement ici.
      </p>
      {succes && (
        <p className="alerte succes" role="status">
          {succes}
        </p>
      )}
      <AlerteErreur erreur={erreur} />

      {p && (
        <form className="formulaire" onSubmit={(e) => void enregistrer(e)}>
          <fieldset>
            <legend>Ventes</legend>
            <div className="grille grille-3">
              <Champ libelle="Code journal des ventes" requis>
                {(id) => <input id={id} className="mono" value={p.journalVentes} maxLength={6} onChange={(e) => maj((x) => ({ ...x, journalVentes: majuscules(e.target.value) }))} />}
              </Champ>
              <Champ libelle="Libellé du journal" requis>
                {(id) => <input id={id} value={p.libelleJournalVentes} maxLength={35} onChange={(e) => maj((x) => ({ ...x, libelleJournalVentes: e.target.value }))} />}
              </Champ>
              <Champ libelle="Compte collectif clients" requis aide="Le compte tiers de chaque client est son « compte tiers comptable » (fiche client), sinon son code.">
                {(id, idAide) => <input id={id} className="mono" value={p.compteCollectifClients} maxLength={13} aria-describedby={idAide} onChange={(e) => maj((x) => ({ ...x, compteCollectifClients: majuscules(e.target.value) }))} />}
              </Champ>
              <Champ libelle="Compte éco-participation" requis>
                {(id) => <input id={id} className="mono" value={p.compteEcoParticipation} maxLength={13} onChange={(e) => maj((x) => ({ ...x, compteEcoParticipation: majuscules(e.target.value) }))} />}
              </Champ>
            </div>
          </fieldset>

          <fieldset>
            <legend>Comptes de vente par type d'article</legend>
            <p className="discret">Utilisés quand la famille de l'article n'a pas de compte de vente propre (voir plus bas).</p>
            <div className="grille grille-3">
              {TYPES_VENTE.map((t) => (
                <Champ key={t.code} libelle={t.libelle} requis>
                  {(id) => (
                    <input id={id} className="mono" value={p.comptesVente[t.code] ?? ""} maxLength={13} onChange={(e) => maj((x) => ({ ...x, comptesVente: { ...x.comptesVente, [t.code]: majuscules(e.target.value) } }))} />
                  )}
                </Champ>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend>TVA collectée</legend>
            <div className="grille grille-3">
              {Object.keys(p.comptesTva)
                .sort((a, b) => Number(b) - Number(a))
                .map((taux) => (
                  <Champ key={taux} libelle={`TVA ${tauxAffiche(taux)}`} requis>
                    {(id) => <input id={id} className="mono" value={p.comptesTva[taux]} maxLength={13} onChange={(e) => maj((x) => ({ ...x, comptesTva: { ...x.comptesTva, [taux]: majuscules(e.target.value) } }))} />}
                  </Champ>
                ))}
            </div>
          </fieldset>

          <fieldset>
            <legend>Règlements (trésorerie)</legend>
            <div className="table-defilante">
              <table className="table table-tresorerie">
                <thead>
                  <tr>
                    <th>Mode de règlement</th>
                    <th>Code journal</th>
                    <th>Libellé du journal</th>
                    <th>Compte de trésorerie</th>
                  </tr>
                </thead>
                <tbody>
                  {MODES.map((m) => {
                    const t = p.tresorerie[m.code] ?? { journal: "", libelleJournal: "", compte: "" };
                    const majT = (champ: keyof typeof t, v: string) => maj((x) => ({ ...x, tresorerie: { ...x.tresorerie, [m.code]: { ...t, [champ]: v } } }));
                    return (
                      <tr key={m.code}>
                        <th scope="row">{m.libelle}</th>
                        <td>
                          <input className="mono" aria-label={`${m.libelle} : code journal`} value={t.journal} maxLength={6} onChange={(e) => majT("journal", majuscules(e.target.value))} />
                        </td>
                        <td>
                          <input aria-label={`${m.libelle} : libellé du journal`} value={t.libelleJournal} maxLength={35} onChange={(e) => majT("libelleJournal", e.target.value)} />
                        </td>
                        <td>
                          <input className="mono" aria-label={`${m.libelle} : compte`} value={t.compte} maxLength={13} onChange={(e) => majT("compte", majuscules(e.target.value))} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="discret">Les chèques passent souvent par un compte « chèques à encaisser » (5112) avant la remise en banque.</p>
          </fieldset>

          <div className="actions">
            <button type="submit" className="bouton principal" disabled={envoi}>
              {envoi ? "Enregistrement…" : "Enregistrer le paramétrage"}
            </button>
          </div>
        </form>
      )}

      <ComptesFamilles />
    </section>
  );
}

/** Tableau « Compte de vente par famille » : vide = compte du type d'article. */
function ComptesFamilles() {
  const peutCatalogue = usePeut("catalogue");
  const [familles, setFamilles] = useState<Famille[] | null>(null);
  const [saisies, setSaisies] = useState<Record<string, string>>({});
  const [erreur, setErreur] = useState<ErreurAffichee | null>(null);
  const [succes, setSucces] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [nouvelle, setNouvelle] = useState<{ code: string; libelle: string } | null>(null);

  const charger = (signal?: AbortSignal) =>
    api
      .listerFamilles(signal)
      .then((f) => {
        setFamilles(f);
        setSaisies(Object.fromEntries(f.map((x) => [x.id, x.compteVente ?? ""])));
      })
      .catch((e: unknown) => {
        if (!signal?.aborted) setErreur(versErreur(e));
      });

  useEffect(() => {
    const ctrl = new AbortController();
    void charger(ctrl.signal);
    return () => ctrl.abort();
  }, []);

  const modifiees = (familles ?? []).filter((f) => (saisies[f.id] ?? "") !== (f.compteVente ?? ""));

  async function enregistrer(e: FormEvent) {
    e.preventDefault();
    setErreur(null);
    setSucces(null);
    const invalides = modifiees.filter((f) => saisies[f.id] && !compteValide(saisies[f.id]));
    if (invalides.length) return setErreur({ message: "Comptes invalides (3 à 13 chiffres ou lettres majuscules, ou vide) :", details: invalides.map((f) => f.libelle) });
    setEnvoi(true);
    try {
      for (const f of modifiees) await api.modifierFamille(f.id, { compteVente: saisies[f.id] || null });
      setSucces(`${modifiees.length} famille${modifiees.length > 1 ? "s" : ""} mise${modifiees.length > 1 ? "s" : ""} à jour.`);
      await charger();
    } catch (err) {
      setErreur(versErreur(err));
    } finally {
      setEnvoi(false);
    }
  }

  async function creer(e: FormEvent) {
    e.preventDefault();
    if (!nouvelle) return;
    setErreur(null);
    setSucces(null);
    if (!nouvelle.code.trim() || !nouvelle.libelle.trim()) return setErreur({ message: "Code et libellé de la famille : obligatoires.", details: [] });
    setEnvoi(true);
    try {
      const f = await api.creerFamille({ code: nouvelle.code.trim(), libelle: nouvelle.libelle.trim() });
      setNouvelle(null);
      setSucces(`Famille « ${f.libelle} » créée.`);
      await charger();
    } catch (err) {
      setErreur(versErreur(err));
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <section className="comptes-familles">
      <div className="titre-bloc">
        <h2>Compte de vente par famille</h2>
        {peutCatalogue && !nouvelle && (
          <button type="button" className="bouton petit" onClick={() => setNouvelle({ code: "", libelle: "" })}>
            Nouvelle famille
          </button>
        )}
      </div>
      <p className="discret">
        Facultatif : une famille peut avoir son propre compte de produits (ex. 707100 pour le matériel réseau). Laissé vide, c'est le compte du type d'article qui s'applique.
        {!peutCatalogue && " Modification réservée aux utilisateurs ayant le droit « Catalogue »."}
      </p>
      {succes && (
        <p className="alerte succes" role="status">
          {succes}
        </p>
      )}
      <AlerteErreur erreur={erreur} />
      {nouvelle && (
        <form className="bloc form-depot" onSubmit={(e) => void creer(e)}>
          <Champ libelle="Code">
            {(id) => <input id={id} className="mono" value={nouvelle.code} maxLength={10} autoFocus onChange={(e) => setNouvelle({ ...nouvelle, code: e.target.value.toUpperCase() })} />}
          </Champ>
          <Champ libelle="Libellé">
            {(id) => <input id={id} value={nouvelle.libelle} maxLength={100} onChange={(e) => setNouvelle({ ...nouvelle, libelle: e.target.value })} />}
          </Champ>
          <div className="actions">
            <button type="submit" className="bouton principal" disabled={envoi}>
              Créer
            </button>
            <button type="button" className="bouton" onClick={() => setNouvelle(null)}>
              Annuler
            </button>
          </div>
        </form>
      )}
      {familles && familles.length === 0 && <p className="vide">Aucune famille d'articles.</p>}
      {familles && familles.length > 0 && (
        <form onSubmit={(e) => void enregistrer(e)}>
          <div className="table-defilante">
            <table className="table table-familles">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Famille</th>
                  <th className="nombre">Articles</th>
                  <th>Compte de vente</th>
                </tr>
              </thead>
              <tbody>
                {familles.map((f) => (
                  <tr key={f.id} className={f.actif ? undefined : "inactif"}>
                    <td className="mono">{f.code}</td>
                    <td>
                      {f.libelle}
                      {!f.actif && <span className="badge neutre">Inactive</span>}
                    </td>
                    <td className="nombre">{f._count?.articles ?? ""}</td>
                    <td>
                      <input
                        className="mono champ-compte"
                        aria-label={`Compte de vente de la famille ${f.libelle}`}
                        placeholder="type d'article"
                        value={saisies[f.id] ?? ""}
                        maxLength={13}
                        disabled={!peutCatalogue}
                        aria-invalid={saisies[f.id] && !compteValide(saisies[f.id]) ? true : undefined}
                        onChange={(e) => {
                          setSucces(null);
                          setSaisies((s) => ({ ...s, [f.id]: majuscules(e.target.value) }));
                        }}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {peutCatalogue && (
            <div className="actions pied">
              <button type="submit" className="bouton principal" disabled={envoi || modifiees.length === 0}>
                {envoi ? "Enregistrement…" : `Enregistrer les comptes des familles${modifiees.length ? ` (${modifiees.length})` : ""}`}
              </button>
            </div>
          )}
        </form>
      )}
    </section>
  );
}
