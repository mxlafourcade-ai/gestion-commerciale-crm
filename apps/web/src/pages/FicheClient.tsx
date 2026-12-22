import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { api, ErreurApi, messageErreur } from "../api";
import type { ClientSaisi, Contact, Tiers, TypeTiers } from "../types";
import { Champ } from "../composants/Champ";
import { aideSiren, normaliserSiren, sirenValide, tvaDepuisSiren } from "../utils/identifiants";
import { compteTiersValide } from "../utils/comptabilite";
import { usePeut } from "../composants/Session";
import { OngletsClient } from "../composants/Crm";

interface Formulaire {
  code: string;
  type: TypeTiers;
  raisonSociale: string;
  siren: string;
  tvaIntracom: string;
  intraGroupe: boolean;
  adresse: string;
  codePostal: string;
  ville: string;
  pays: string;
  telephone: string;
  emailFacturation: string;
  conditionsPaiement: string;
  grilleTarifaire: string;
  compteComptable: string;
  siteWeb: string;
}

const VIDE: Formulaire = {
  code: "",
  type: "CLIENT",
  raisonSociale: "",
  siren: "",
  tvaIntracom: "",
  intraGroupe: false,
  adresse: "",
  codePostal: "",
  ville: "",
  pays: "France",
  telephone: "",
  emailFacturation: "",
  conditionsPaiement: "",
  grilleTarifaire: "",
  compteComptable: "",
  siteWeb: "",
};

function depuisTiers(t: Tiers): Formulaire {
  return {
    code: t.code,
    type: t.type,
    raisonSociale: t.raisonSociale,
    siren: t.siren ?? "",
    tvaIntracom: t.tvaIntracom ?? "",
    intraGroupe: t.intraGroupe,
    adresse: t.adresse ?? "",
    codePostal: t.codePostal ?? "",
    ville: t.ville ?? "",
    pays: t.pays,
    telephone: t.telephone ?? "",
    emailFacturation: t.emailFacturation ?? "",
    conditionsPaiement: t.conditionsPaiement ?? "",
    grilleTarifaire: t.grilleTarifaire ?? "",
    compteComptable: t.compteComptable ?? "",
    siteWeb: t.siteWeb ?? "",
  };
}

const ouNull = (s: string) => (s.trim() === "" ? null : s.trim());

function versApi(f: Formulaire): ClientSaisi {
  return {
    code: f.code.trim(),
    type: f.type,
    raisonSociale: f.raisonSociale.trim(),
    siren: ouNull(f.siren),
    tvaIntracom: ouNull(f.tvaIntracom.replace(/\s/g, "").toUpperCase()),
    intraGroupe: f.intraGroupe,
    adresse: ouNull(f.adresse),
    codePostal: ouNull(f.codePostal),
    ville: ouNull(f.ville),
    pays: f.pays.trim() || "France",
    telephone: ouNull(f.telephone),
    emailFacturation: ouNull(f.emailFacturation),
    conditionsPaiement: ouNull(f.conditionsPaiement),
    grilleTarifaire: ouNull(f.grilleTarifaire),
    compteComptable: ouNull(f.compteComptable.replace(/\s/g, "").toUpperCase()),
    siteWeb: ouNull(f.siteWeb),
  };
}

/** La clé force un formulaire neuf quand on passe d'une fiche à une autre. */
export function FicheClient() {
  const { id } = useParams();
  return <FormulaireClient key={id ?? "nouveau"} id={id} />;
}

function FormulaireClient({ id }: { id?: string }) {
  const navigate = useNavigate();
  const location = useLocation();
  const creation = !id;
  const peutModifier = usePeut("clients");
  const peutCatalogue = usePeut("catalogue");
  const [form, setForm] = useState<Formulaire>(VIDE);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [chargement, setChargement] = useState(!creation);
  const [erreurChargement, setErreurChargement] = useState<string | null>(null);
  const [erreur, setErreur] = useState<{ message: string; details: string[] } | null>(null);
  const [succes, setSucces] = useState<string | null>((location.state as { succes?: string } | null)?.succes ?? null);
  const [envoi, setEnvoi] = useState(false);

  useEffect(() => {
    if (!id) return;
    const ctrl = new AbortController();
    api
      .lireClient(id, ctrl.signal)
      .then((t) => {
        setForm(depuisTiers(t));
        setContacts(t.contacts ?? []);
      })
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) setErreurChargement(e instanceof ErreurApi && e.statut === 400 ? "Client introuvable." : messageErreur(e));
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setChargement(false);
      });
    return () => ctrl.abort();
  }, [id]);

  const maj = <K extends keyof Formulaire>(champ: K, valeur: Formulaire[K]) => {
    setForm((f) => ({ ...f, [champ]: valeur }));
    setSucces(null);
  };

  async function enregistrer(e: FormEvent) {
    e.preventDefault();
    setEnvoi(true);
    setErreur(null);
    setSucces(null);
    try {
      if (creation) {
        const cree = await api.creerClient(versApi(form));
        navigate(`/clients/${cree.id}`, { replace: true, state: { succes: form.type === "FOURNISSEUR" ? "Fournisseur créé. Vous pouvez maintenant créer ses articles depuis son site." : "Client créé." } });
      } else {
        const t = await api.modifierClient(id, versApi(form));
        setForm(depuisTiers(t));
        setSucces("Modifications enregistrées.");
      }
    } catch (err) {
      setErreur({ message: messageErreur(err), details: err instanceof ErreurApi ? err.details : [] });
    } finally {
      setEnvoi(false);
    }
  }

  if (chargement) return <p className="discret">Chargement…</p>;
  if (erreurChargement)
    return (
      <section>
        <p className="alerte erreur" role="alert">{erreurChargement}</p>
        <Link to="/clients">Retour à la liste</Link>
      </section>
    );

  const indicationSiren = aideSiren(form.siren);
  const sirenNormalise = normaliserSiren(form.siren);
  const tvaCalculee = sirenNormalise && sirenValide(sirenNormalise) ? tvaDepuisSiren(sirenNormalise) : null;

  return (
    <section>
      <p className="fil">
        <Link to="/clients">← Clients</Link>
      </p>
      <div className="titre-page">
        <h1>
          {creation ? "Nouveau client" : form.raisonSociale || "Client"}
          {!creation && form.intraGroupe && <span className="badge">Groupe</span>}
        </h1>
        {!creation && form.type === "FOURNISSEUR" && peutCatalogue && (
          <div className="actions">
            <Link to={`/articles/fournisseur/${id}`} className="bouton principal">
              Créer ses articles depuis son site
            </Link>
          </div>
        )}
      </div>
      {!creation && <OngletsClient id={id} />}

      <form onSubmit={enregistrer} className="formulaire">
        {!peutModifier && <p className="alerte avertissement">Consultation seule : vous n'avez pas le droit de modifier les clients.</p>}
        <fieldset className="enveloppe" disabled={!peutModifier}>
          <fieldset>
            <legend>Identification</legend>
            <div className="grille">
              <Champ libelle="Code" requis>
                {(idc) => <input id={idc} value={form.code} onChange={(e) => maj("code", e.target.value)} required maxLength={30} autoComplete="off" />}
              </Champ>
              <Champ libelle="Type">
                {(idc) => (
                  <select id={idc} value={form.type} onChange={(e) => maj("type", e.target.value as TypeTiers)}>
                    <option value="CLIENT">Client</option>
                    <option value="PROSPECT">Prospect</option>
                    <option value="FOURNISSEUR">Fournisseur</option>
                  </select>
                )}
              </Champ>
              <Champ libelle="Raison sociale" requis large>
                {(idc) => <input id={idc} value={form.raisonSociale} onChange={(e) => maj("raisonSociale", e.target.value)} required maxLength={200} />}
              </Champ>
              <Champ libelle="SIREN" aide={indicationSiren} aideErreur>
                {(idc, idAide) => (
                  <input
                    id={idc}
                    value={form.siren}
                    onChange={(e) => maj("siren", e.target.value)}
                    inputMode="numeric"
                    placeholder="9 chiffres"
                    aria-invalid={indicationSiren ? true : undefined}
                    aria-describedby={idAide}
                    autoComplete="off"
                  />
                )}
              </Champ>
              <Champ
                libelle="N° TVA intracom"
                aide={creation && !form.tvaIntracom && tvaCalculee ? `Laissé vide, il sera calculé : ${tvaCalculee}` : null}
              >
                {(idc, idAide) => (
                  <input
                    id={idc}
                    value={form.tvaIntracom}
                    onChange={(e) => maj("tvaIntracom", e.target.value)}
                    placeholder={tvaCalculee ?? "FR…"}
                    aria-describedby={idAide}
                    autoComplete="off"
                  />
                )}
              </Champ>
              <div className="champ large case">
                <label>
                  <input type="checkbox" checked={form.intraGroupe} onChange={(e) => maj("intraGroupe", e.target.checked)} /> Société du groupe
                  (intra-groupe)
                </label>
              </div>
            </div>
          </fieldset>

          <fieldset>
            <legend>Coordonnées</legend>
            <div className="grille">
              <Champ libelle="Adresse" large>
                {(idc) => <input id={idc} value={form.adresse} onChange={(e) => maj("adresse", e.target.value)} autoComplete="street-address" />}
              </Champ>
              <Champ libelle="Code postal">
                {(idc) => <input id={idc} value={form.codePostal} onChange={(e) => maj("codePostal", e.target.value)} inputMode="numeric" autoComplete="postal-code" />}
              </Champ>
              <Champ libelle="Ville">
                {(idc) => <input id={idc} value={form.ville} onChange={(e) => maj("ville", e.target.value)} autoComplete="address-level2" />}
              </Champ>
              <Champ libelle="Pays">
                {(idc) => <input id={idc} value={form.pays} onChange={(e) => maj("pays", e.target.value)} autoComplete="country-name" />}
              </Champ>
              <Champ libelle="Téléphone">
                {(idc) => <input id={idc} type="tel" value={form.telephone} onChange={(e) => maj("telephone", e.target.value)} autoComplete="tel" />}
              </Champ>
              <Champ libelle="E-mail de facturation" large>
                {(idc) => <input id={idc} type="email" value={form.emailFacturation} onChange={(e) => maj("emailFacturation", e.target.value)} autoComplete="email" />}
              </Champ>
              <Champ libelle="Site internet" large>
                {(idc) => <input id={idc} value={form.siteWeb} onChange={(e) => maj("siteWeb", e.target.value)} inputMode="url" maxLength={500} placeholder="ex. www.dell.com/fr-fr" autoComplete="url" />}
              </Champ>
            </div>
          </fieldset>

          <fieldset>
            <legend>Conditions commerciales</legend>
            <div className="grille">
              <Champ libelle="Conditions de paiement">
                {(idc) => <input id={idc} value={form.conditionsPaiement} onChange={(e) => maj("conditionsPaiement", e.target.value)} placeholder="ex. 30 jours fin de mois" />}
              </Champ>
              <Champ libelle="Grille tarifaire">
                {(idc) => <input id={idc} value={form.grilleTarifaire} onChange={(e) => maj("grilleTarifaire", e.target.value)} />}
              </Champ>
            </div>
          </fieldset>

          <fieldset>
            <legend>Comptabilité</legend>
            <div className="grille">
              <Champ
                libelle="Compte tiers comptable"
                aide={compteTiersValide(form.compteComptable) ? `Compte du client dans Sage 100. Laissé vide, le code client est utilisé${form.code.trim() ? ` (${form.code.trim()})` : ""}.` : "Chiffres et lettres majuscules, 17 caractères au plus."}
                aideErreur={!compteTiersValide(form.compteComptable)}
              >
                {(idc, idAide) => (
                  <input
                    id={idc}
                    className="mono"
                    value={form.compteComptable}
                    maxLength={17}
                    placeholder={form.code.trim() || "ex. CDUPONT"}
                    aria-describedby={idAide}
                    aria-invalid={!compteTiersValide(form.compteComptable) || undefined}
                    onChange={(e) => maj("compteComptable", e.target.value.toUpperCase())}
                  />
                )}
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
        {succes && (
          <p className="alerte succes" role="status">
            {succes}
          </p>
        )}

        <div className="actions pied">
          {peutModifier && (
            <button type="submit" className="bouton principal" disabled={envoi}>
              {envoi ? "Enregistrement…" : creation ? "Créer le client" : "Enregistrer"}
            </button>
          )}
          <Link to="/clients" className="bouton">
            {creation ? "Annuler" : "Retour à la liste"}
          </Link>
        </div>
      </form>

      {!creation && (
        <section className="bloc">
          <h2>Contacts</h2>
          {contacts.length === 0 ? (
            <p className="discret">Aucun contact enregistré.</p>
          ) : (
            <ul className="contacts">
              {contacts.map((c) => (
                <li key={c.id}>
                  <strong>{c.nom}</strong>
                  {c.fonction && <span> — {c.fonction}</span>}
                  {c.email && (
                    <>
                      {" "}
                      · <a href={`mailto:${c.email}`}>{c.email}</a>
                    </>
                  )}
                  {c.telephone && (
                    <>
                      {" "}
                      · <a href={`tel:${c.telephone}`}>{c.telephone}</a>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </section>
  );
}
