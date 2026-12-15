import { useEffect, useState, type FormEvent } from "react";
import { api } from "../api";
import { AlerteErreur, versErreur, type ErreurAffichee } from "../composants/AlerteErreur";
import { Champ } from "../composants/Champ";
import { useSession } from "../composants/Session";
import { aideSiren, normaliserSiren, sirenValide, tvaDepuisSiren } from "../utils/identifiants";

interface Formulaire {
  raisonSociale: string;
  siren: string;
  tvaIntracom: string;
  adresse: string;
  codePostal: string;
  ville: string;
}

const VIDE: Formulaire = { raisonSociale: "", siren: "", tvaIntracom: "", adresse: "", codePostal: "", ville: "" };
const ouNull = (s: string) => (s.trim() === "" ? null : s.trim());

/** Coordonnées de votre société, imprimées en haut des devis, commandes, factures et avoirs. */
export function ParametresSociete() {
  const { societe, recharger } = useSession();
  const [form, setForm] = useState<Formulaire>(VIDE);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState<ErreurAffichee | null>(null);
  const [succes, setSucces] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    api
      .lireSociete(ctrl.signal)
      .then((s) => {
        if (s)
          setForm({
            raisonSociale: /à renseigner/i.test(s.raisonSociale) ? "" : s.raisonSociale,
            siren: s.siren ?? "",
            tvaIntracom: s.tvaIntracom ?? "",
            adresse: s.adresse ?? "",
            codePostal: s.codePostal ?? "",
            ville: s.ville ?? "",
          });
      })
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) setErreur(versErreur(e));
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setChargement(false);
      });
    return () => ctrl.abort();
  }, []);

  const maj = (champ: keyof Formulaire, valeur: string) => {
    setForm((f) => ({ ...f, [champ]: valeur }));
    setSucces(null);
  };

  const indicationSiren = aideSiren(form.siren);
  const siren = normaliserSiren(form.siren);
  const tvaCalculee = siren && sirenValide(siren) ? tvaDepuisSiren(siren) : null;
  const tvaSaisie = form.tvaIntracom.replace(/\s/g, "").toUpperCase();
  const tvaIncoherente = tvaCalculee && tvaSaisie && tvaSaisie.startsWith("FR") && tvaSaisie !== tvaCalculee;

  async function enregistrer(e: FormEvent) {
    e.preventDefault();
    setErreur(null);
    setSucces(null);
    const erreurs: string[] = [];
    if (!form.raisonSociale.trim()) erreurs.push("Raison sociale : obligatoire.");
    if (indicationSiren) erreurs.push(`SIREN : ${indicationSiren}`);
    if (erreurs.length) return setErreur({ message: "La fiche ne peut pas être enregistrée :", details: erreurs });
    setEnvoi(true);
    try {
      const s = await api.modifierSociete({
        raisonSociale: form.raisonSociale.trim(),
        siren,
        // Laissé vide avec un SIREN valide : le n° de TVA français est calculé.
        tvaIntracom: tvaSaisie || tvaCalculee || null,
        adresse: ouNull(form.adresse),
        codePostal: ouNull(form.codePostal),
        ville: ouNull(form.ville),
      });
      setForm((f) => ({ ...f, tvaIntracom: s.tvaIntracom ?? "" }));
      setSucces("Coordonnées enregistrées : elles apparaîtront sur vos prochaines impressions.");
      await recharger(); // la raison sociale affichée dans la barre latérale suit
    } catch (err) {
      setErreur(versErreur(err));
    } finally {
      setEnvoi(false);
    }
  }

  if (chargement) return <p className="discret">Chargement…</p>;

  return (
    <section className="page-societe">
      <div className="titre-page">
        <h1>Votre société{societe ? ` (${societe.code})` : ""}</h1>
      </div>
      <p className="discret">Société de travail active. Ces informations sont imprimées en haut de vos devis, commandes, factures et avoirs. Elles sont obligatoires sur une facture.</p>
      {succes && <p className="alerte succes" role="status">{succes}</p>}
      <AlerteErreur erreur={erreur} />
      <form className="formulaire" onSubmit={(e) => void enregistrer(e)}>
        <fieldset>
          <legend>Identité</legend>
          <div className="grille">
            <Champ libelle="Raison sociale" requis large>
              {(id) => <input id={id} value={form.raisonSociale} maxLength={200} autoFocus aria-invalid={(!!erreur && !form.raisonSociale.trim()) || undefined} onChange={(e) => maj("raisonSociale", e.target.value)} />}
            </Champ>
            <Champ libelle="SIREN" aide={indicationSiren} aideErreur>
              {(id, idAide) => <input id={id} value={form.siren} inputMode="numeric" maxLength={11} placeholder="9 chiffres" aria-describedby={idAide} aria-invalid={indicationSiren ? true : undefined} onChange={(e) => maj("siren", e.target.value)} />}
            </Champ>
            <Champ
              libelle="N° TVA intracommunautaire"
              aide={tvaIncoherente ? `Ne correspond pas au SIREN (attendu : ${tvaCalculee}).` : !tvaSaisie && tvaCalculee ? `Laissé vide, il sera calculé : ${tvaCalculee}` : null}
              aideErreur={!!tvaIncoherente}
            >
              {(id, idAide) => <input id={id} value={form.tvaIntracom} maxLength={20} placeholder={tvaCalculee ?? "FR…"} aria-describedby={idAide} onChange={(e) => maj("tvaIntracom", e.target.value)} />}
            </Champ>
          </div>
        </fieldset>
        <fieldset>
          <legend>Adresse</legend>
          <div className="grille">
            <Champ libelle="Adresse" large>
              {(id) => <textarea id={id} rows={2} value={form.adresse} maxLength={200} onChange={(e) => maj("adresse", e.target.value)} />}
            </Champ>
            <Champ libelle="Code postal">
              {(id) => <input id={id} value={form.codePostal} maxLength={10} inputMode="numeric" onChange={(e) => maj("codePostal", e.target.value)} />}
            </Champ>
            <Champ libelle="Ville">
              {(id) => <input id={id} value={form.ville} maxLength={100} onChange={(e) => maj("ville", e.target.value)} />}
            </Champ>
          </div>
        </fieldset>
        <div className="actions pied">
          <button type="submit" className="bouton principal" disabled={envoi}>
            {envoi ? "Enregistrement…" : "Enregistrer"}
          </button>
        </div>
      </form>
    </section>
  );
}
