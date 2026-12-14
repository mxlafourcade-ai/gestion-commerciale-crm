import { useState, type FormEvent } from "react";
import { Link } from "react-router";
import { api, ErreurApi, messageErreur } from "../api";
import type { Article, Famille, OrigineFiche, TypeArticle } from "../types";
import { champsModifies, controlerArticle, depuisArticle, LIBELLES_TYPE, TAUX_TVA, versApi, type ErreursArticle, type FormulaireArticle as Valeurs } from "../utils/articles";
import { calculerPrix, coefficient, euros, lireNombre, pourcentage, prixDepuisCoefficient, versSaisie } from "../utils/prix";
import { Champ } from "./Champ";
import { usePeut } from "./Session";

interface Props {
  /** Article modifié ; absent à la création. */
  id?: string;
  initial: Valeurs;
  familles: Famille[];
  origine?: OrigineFiche;
  /** Met en évidence le prix de vente à fixer (fiche proposée par l'IA). */
  venteAFixer?: boolean;
  libelleEnvoi?: string;
  onEnregistre: (a: Article) => void;
}

const nombreOuNull = (s: string, decimales: number) => {
  const v = lireNombre(s, decimales);
  return v === "invalide" ? null : v;
};

/** Formulaire de fiche article, partagé par la création manuelle, la modification et l'assistant IA. */
export function FormulaireArticle({ id, initial, familles, origine = "MANUELLE", venteAFixer, libelleEnvoi, onEnregistre }: Props) {
  const creation = !id;
  const peutModifier = usePeut("catalogue");
  const [reference, setReference] = useState(initial);
  const [form, setForm] = useState(initial);
  const [erreursChamps, setErreursChamps] = useState<ErreursArticle>({});
  const [erreur, setErreur] = useState<{ message: string; details: string[] } | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [coef, setCoef] = useState("");

  const maj = <K extends keyof Valeurs>(champ: K, valeur: Valeurs[K]) => {
    setForm((f) => ({ ...f, [champ]: valeur }));
    setErreursChamps((e) => (e[champ] ? { ...e, [champ]: undefined } : e));
    setInfo(null);
  };

  const achat = nombreOuNull(form.prixAchatHT, 4);
  const vente = nombreOuNull(form.prixVenteHT, 2);
  const eco = nombreOuNull(form.ecoParticipationHT, 2);
  const calcul = calculerPrix({ prixAchatHT: achat, prixVenteHT: vente, tauxTva: form.tauxTva, ecoParticipationHT: eco });
  const coefSaisi = nombreOuNull(coef, 3);
  const venteManquante = venteAFixer && vente == null;

  function appliquerCoefficient() {
    if (achat == null || coefSaisi == null || coefSaisi <= 0) return;
    maj("prixVenteHT", versSaisie(prixDepuisCoefficient(achat, coefSaisi)));
  }

  async function enregistrer(e: FormEvent) {
    e.preventDefault();
    setErreur(null);
    setInfo(null);
    const controles = controlerArticle(form, creation);
    if (venteAFixer && !controles.prixVenteHT && vente == null) controles.prixVenteHT = "Fixez le prix de vente avant d'enregistrer.";
    setErreursChamps(controles);
    if (Object.keys(controles).length) {
      setErreur({ message: "Corrigez les champs signalés.", details: [] });
      return;
    }
    setEnvoi(true);
    try {
      if (creation) {
        onEnregistre(await api.creerArticle({ ...versApi(form), origine }));
      } else {
        const modifs = champsModifies(reference, form);
        if (!Object.keys(modifs).length) {
          setInfo("Aucune modification à enregistrer.");
          return;
        }
        const a = await api.modifierArticle(id, modifs);
        const relu = depuisArticle(a);
        setReference(relu);
        setForm(relu);
        setInfo("Modifications enregistrées.");
        onEnregistre(a);
      }
    } catch (err) {
      setErreur({ message: messageErreur(err), details: err instanceof ErreurApi ? err.details : [] });
    } finally {
      setEnvoi(false);
    }
  }

  const texte = (champ: keyof Valeurs, props: { maxLength?: number; placeholder?: string; inputMode?: "decimal" | "numeric" } = {}) =>
    function Saisie(idc: string, idAide: string | undefined) {
      return (
        <input
          id={idc}
          value={form[champ] as string}
          onChange={(e) => maj(champ, e.target.value)}
          aria-invalid={erreursChamps[champ] ? true : undefined}
          aria-describedby={idAide}
          autoComplete="off"
          {...props}
        />
      );
    };

  const aide = (champ: keyof Valeurs, defaut?: string | null) => erreursChamps[champ] ?? defaut ?? null;
  const familleInactive = form.familleId && !familles.some((f) => f.id === form.familleId);

  return (
    <form onSubmit={enregistrer} className="formulaire" noValidate>
      {!peutModifier && <p className="alerte avertissement">Consultation seule : vous n'avez pas le droit de modifier le catalogue.</p>}
      <fieldset className="enveloppe" disabled={!peutModifier}>
        <fieldset>
          <legend>Identification</legend>
          <div className="grille">
            <Champ
              libelle="Code"
              requis={!creation}
              aide={aide("code", creation ? "Laissé vide, il est attribué selon la famille (ex. ECR-0001)." : null)}
              aideErreur={!!erreursChamps.code}
            >
              {texte("code", { maxLength: 30, placeholder: creation ? "Automatique" : undefined })}
            </Champ>
            <Champ libelle="Unité" requis aide={aide("unite", "U, H (heure), MOIS, AN…")} aideErreur={!!erreursChamps.unite}>
              {texte("unite", { maxLength: 10 })}
            </Champ>
            <Champ libelle="Désignation" requis large aide={aide("designation")} aideErreur>
              {texte("designation", { maxLength: 200 })}
            </Champ>
            <Champ libelle="Marque">{texte("marque", { maxLength: 80 })}</Champ>
            <Champ libelle="Référence fabricant">{texte("referenceFabricant", { maxLength: 80, placeholder: "ex. P2726HE" })}</Champ>
            <Champ libelle="Code-barres (EAN)" aide={aide("codeBarres")} aideErreur>
              {texte("codeBarres", { maxLength: 14, inputMode: "numeric" })}
            </Champ>
            <Champ libelle="Description" large>
              {(idc) => <textarea id={idc} rows={4} value={form.description} onChange={(e) => maj("description", e.target.value)} maxLength={4000} />}
            </Champ>
          </div>
        </fieldset>

        <fieldset>
          <legend>Classement</legend>
          <div className="grille">
            <Champ libelle="Famille">
              {(idc) => (
                <select id={idc} value={form.familleId} onChange={(e) => maj("familleId", e.target.value)}>
                  <option value="">— Sans famille —</option>
                  {familleInactive && <option value={form.familleId}>(famille actuelle)</option>}
                  {familles.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.code} — {f.libelle}
                    </option>
                  ))}
                </select>
              )}
            </Champ>
            <Champ libelle="Type">
              {(idc) => (
                <select id={idc} value={form.type} onChange={(e) => maj("type", e.target.value as TypeArticle)}>
                  {(Object.keys(LIBELLES_TYPE) as TypeArticle[]).map((t) => (
                    <option key={t} value={t}>
                      {LIBELLES_TYPE[t]}
                    </option>
                  ))}
                </select>
              )}
            </Champ>
          </div>
        </fieldset>

        <fieldset>
          <legend>Prix</legend>
          <div className="grille">
            <Champ libelle="Prix d'achat HT (€)" aide={aide("prixAchatHT")} aideErreur>
              {texte("prixAchatHT", { inputMode: "decimal", placeholder: "0,00" })}
            </Champ>
            <Champ
              libelle="Prix de vente HT (€)"
              requis={venteAFixer}
              classe={venteManquante ? "a-fixer" : undefined}
              aide={aide("prixVenteHT", venteManquante ? "À fixer : l'IA ne propose jamais de prix de vente." : null)}
              aideErreur={!!erreursChamps.prixVenteHT}
            >
              {texte("prixVenteHT", { inputMode: "decimal", placeholder: "0,00" })}
            </Champ>
            <Champ libelle="Taux de TVA">
              {(idc) => (
                <select id={idc} value={form.tauxTva} onChange={(e) => maj("tauxTva", e.target.value)}>
                  {TAUX_TVA.map((t) => (
                    <option key={t} value={String(t)}>
                      {String(t).replace(".", ",")} %
                    </option>
                  ))}
                </select>
              )}
            </Champ>
            <Champ libelle="Éco-participation HT (€)" aide={aide("ecoParticipationHT", "Facturée en plus du prix, soumise à TVA, hors marge.")} aideErreur={!!erreursChamps.ecoParticipationHT}>
              {texte("ecoParticipationHT", { inputMode: "decimal", placeholder: "0,00" })}
            </Champ>
            <div className="champ large">
              <span className="libelle-champ">Prix de vente par coefficient</span>
              <div className="ligne-coef">
                <input
                  aria-label="Coefficient à appliquer au prix d'achat"
                  value={coef}
                  onChange={(e) => setCoef(e.target.value)}
                  inputMode="decimal"
                  placeholder="ex. 1,30"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      appliquerCoefficient();
                    }
                  }}
                />
                <button type="button" className="bouton" onClick={appliquerCoefficient} disabled={achat == null || coefSaisi == null || coefSaisi <= 0}>
                  Calculer le prix de vente
                </button>
              </div>
              <small className="aide">Prix de vente HT = prix d'achat HT × coefficient, arrondi au centime.</small>
            </div>
          </div>
          <dl className="apercu-prix" aria-live="polite">
            <div>
              <dt>Prix de vente TTC</dt>
              <dd>{euros(calcul.prixVenteTTC)}</dd>
            </div>
            <div>
              <dt>dont éco-participation TTC</dt>
              <dd>{euros(calcul.ecoParticipationTTC)}</dd>
            </div>
            <div>
              <dt>Marge HT</dt>
              <dd className={calcul.marge != null && calcul.marge < 0 ? "negatif" : undefined}>{euros(calcul.marge)}</dd>
            </div>
            <div>
              <dt>Taux de marque</dt>
              <dd>{pourcentage(calcul.tauxMarque)}</dd>
            </div>
            <div>
              <dt>Taux de marge</dt>
              <dd>{pourcentage(calcul.tauxMarge)}</dd>
            </div>
            <div>
              <dt>Coefficient</dt>
              <dd>{coefficient(calcul.coefficient)}</dd>
            </div>
          </dl>
        </fieldset>

        <fieldset>
          <legend>Suivi</legend>
          <div className="grille">
            <div className="champ large case">
              <label>
                <input type="checkbox" checked={form.suiviSerie} onChange={(e) => maj("suiviSerie", e.target.checked)} /> Suivi par numéro de série
              </label>
            </div>
            <Champ libelle="Garantie constructeur (mois)" aide={aide("garantieMois")} aideErreur>
              {texte("garantieMois", { inputMode: "numeric" })}
            </Champ>
            <Champ libelle="Durée vendue (mois)" aide={aide("dureeMois", "Garantie, licence ou abonnement.")} aideErreur={!!erreursChamps.dureeMois}>
              {texte("dureeMois", { inputMode: "numeric" })}
            </Champ>
            <div className="champ large case">
              <label>
                <input type="checkbox" checked={form.actif} onChange={(e) => maj("actif", e.target.checked)} /> Article actif (proposé dans les devis et
                factures)
              </label>
            </div>
            <Champ libelle="Notes internes" large>
              {(idc) => <textarea id={idc} rows={3} value={form.notes} onChange={(e) => maj("notes", e.target.value)} maxLength={4000} />}
            </Champ>
          </div>
        </fieldset>
      </fieldset>

      {erreur && (
        <div className="alerte erreur" role="alert">
          <p>{erreur.message}</p>
          {erreur.details.length > 0 && (
            <ul>
              {erreur.details.map((d, i) => (
                <li key={i}>{d}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      {info && (
        <p className="alerte succes" role="status">
          {info}
        </p>
      )}

      <div className="actions pied">
        {peutModifier && (
          <button type="submit" className="bouton principal" disabled={envoi}>
            {envoi ? "Enregistrement…" : (libelleEnvoi ?? (creation ? "Créer l'article" : "Enregistrer"))}
          </button>
        )}
        <Link to="/articles" className="bouton">
          {creation ? "Annuler" : "Retour à la liste"}
        </Link>
      </div>
    </form>
  );
}
