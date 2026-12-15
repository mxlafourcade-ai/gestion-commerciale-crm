import { useEffect, useState, type FormEvent } from "react";
import { api } from "../api";
import type { SocieteAdmin } from "../types";
import { AlerteErreur, versErreur, type ErreurAffichee } from "../composants/AlerteErreur";
import { Champ } from "../composants/Champ";
import { useSession } from "../composants/Session";
import { aideSiren, normaliserSiren, sirenValide, tvaDepuisSiren } from "../utils/identifiants";
import { libellePartage, normaliserCodeSociete, REFERENTIELS, sourcesPossibles, type ChampPartage } from "../utils/societes";

type Mode = { type: "liste" } | { type: "creation" } | { type: "edition"; id: string };

interface Infos {
  code: string;
  raisonSociale: string;
  siren: string;
  tvaIntracom: string;
  adresse: string;
  codePostal: string;
  ville: string;
}

const INFOS_VIDES: Infos = { code: "", raisonSociale: "", siren: "", tvaIntracom: "", adresse: "", codePostal: "", ville: "" };
const ouNull = (s: string) => (s.trim() === "" ? null : s.trim());

const AIDE_PARTAGE =
  "Ce choix est définitif : il ne pourra plus être modifié après la création. Devis, commandes, factures, avoirs, numérotation, règlements et comptabilité restent toujours séparés entre les sociétés.";

/** Administration des sociétés : liste, création (avec le partage des clients, du catalogue et du stock) et modification. */
export function PageSocietes() {
  const { recharger } = useSession();
  const [societes, setSocietes] = useState<SocieteAdmin[] | null>(null);
  const [mode, setMode] = useState<Mode>({ type: "liste" });
  const [erreur, setErreur] = useState<ErreurAffichee | null>(null);
  const [succes, setSucces] = useState<string | null>(null);

  const charger = (signal?: AbortSignal) =>
    api
      .listerSocietesAdmin(signal)
      .then(setSocietes)
      .catch((e: unknown) => {
        if (!signal?.aborted) setErreur(versErreur(e));
      });

  useEffect(() => {
    const ctrl = new AbortController();
    void charger(ctrl.signal);
    return () => ctrl.abort();
  }, []);

  const fini = async (texte: string) => {
    setMode({ type: "liste" });
    setSucces(texte);
    await charger();
    await recharger(); // le sélecteur de société de la barre latérale suit
  };

  const enEdition = mode.type === "edition" ? societes?.find((s) => s.id === mode.id) : undefined;

  return (
    <section className="page-societes">
      <div className="titre-page">
        <h1>Sociétés</h1>
        {mode.type === "liste" && (
          <div className="actions">
            <button
              type="button"
              className="bouton principal"
              onClick={() => {
                setSucces(null);
                setMode({ type: "creation" });
              }}
            >
              Nouvelle société
            </button>
          </div>
        )}
      </div>
      <p className="discret">
        Chaque société a ses propres devis, commandes, factures, numérotation, règlements et comptabilité. À sa création, elle peut partager les clients, le catalogue
        ou le stock d'une autre société. Les droits d'accès se règlent par utilisateur, dans la page Utilisateurs.
      </p>

      {succes && (
        <p className="alerte succes" role="status">
          {succes}
        </p>
      )}
      <AlerteErreur erreur={erreur} />

      {mode.type === "creation" && societes && (
        <FormulaireSociete key="creation" societes={societes} onAnnuler={() => setMode({ type: "liste" })} onFini={fini} />
      )}
      {enEdition && societes && <FormulaireSociete key={enEdition.id} societe={enEdition} societes={societes} onAnnuler={() => setMode({ type: "liste" })} onFini={fini} />}

      {societes && (
        <div className="table-defilante">
          <table className="table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Raison sociale</th>
                <th>SIREN</th>
                <th>Partage des référentiels</th>
                <th className="nombre">Utilisateurs</th>
                <th>
                  <span className="visuellement-cache">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {societes.map((s) => (
                <tr key={s.id} className={mode.type === "edition" && mode.id === s.id ? "selection" : undefined}>
                  <td>
                    <strong className="mono">{s.code}</strong>
                  </td>
                  <td>
                    {s.raisonSociale}
                    {s.ville && <div className="discret">{s.ville}</div>}
                  </td>
                  <td className="mono">{s.siren ?? "—"}</td>
                  <td>
                    {REFERENTIELS.map((r) => (
                      <div key={r.champ} className={s[r.champ] ? "partage-emprunte" : "discret"}>
                        {libellePartage(s, r.champ, societes)}
                      </div>
                    ))}
                  </td>
                  <td className="nombre">{s._count.utilisateurs}</td>
                  <td>
                    <button
                      type="button"
                      className="bouton petit"
                      aria-label={`Modifier ${s.code}`}
                      onClick={() => {
                        setSucces(null);
                        setMode({ type: "edition", id: s.id });
                      }}
                    >
                      Modifier
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Création (partage au choix) ou modification (informations seulement, partage affiché en lecture seule). */
function FormulaireSociete(props: { societe?: SocieteAdmin; societes: SocieteAdmin[]; onAnnuler: () => void; onFini: (texte: string) => Promise<void> }) {
  const s = props.societe;
  const [infos, setInfos] = useState<Infos>(() =>
    s
      ? { code: s.code, raisonSociale: s.raisonSociale, siren: s.siren ?? "", tvaIntracom: s.tvaIntracom ?? "", adresse: s.adresse ?? "", codePostal: s.codePostal ?? "", ville: s.ville ?? "" }
      : INFOS_VIDES,
  );
  const [partage, setPartage] = useState<Record<ChampPartage, string>>({ clientsDeId: "", catalogueDeId: "", stockDeId: "" });
  const [erreur, setErreur] = useState<ErreurAffichee | null>(null);
  const [envoi, setEnvoi] = useState(false);

  const maj = (champ: keyof Infos, valeur: string) => setInfos((f) => ({ ...f, [champ]: valeur }));
  const indicationSiren = aideSiren(infos.siren);
  const siren = normaliserSiren(infos.siren);
  const tvaCalculee = siren && sirenValide(siren) ? tvaDepuisSiren(siren) : null;
  const tvaSaisie = infos.tvaIntracom.replace(/\s/g, "").toUpperCase();

  async function enregistrer(e: FormEvent) {
    e.preventDefault();
    setErreur(null);
    const code = normaliserCodeSociete(infos.code);
    const erreurs: string[] = [];
    if (!code) erreurs.push("Code : 1 à 12 lettres sans accent, chiffres ou tirets (ex. IT, GL).");
    if (!infos.raisonSociale.trim()) erreurs.push("Raison sociale : obligatoire.");
    if (indicationSiren) erreurs.push(`SIREN : ${indicationSiren}`);
    if (erreurs.length) return setErreur({ message: "La société ne peut pas être enregistrée :", details: erreurs });
    const champs = {
      code: code!,
      raisonSociale: infos.raisonSociale.trim(),
      siren,
      tvaIntracom: tvaSaisie || tvaCalculee || null,
      adresse: ouNull(infos.adresse),
      codePostal: ouNull(infos.codePostal),
      ville: ouNull(infos.ville),
    };
    setEnvoi(true);
    try {
      if (s) {
        await api.modifierSocieteAdmin(s.id, champs);
        await props.onFini(`Société ${champs.code} enregistrée.`);
      } else {
        await api.creerSocieteAdmin({
          ...champs,
          clientsDeId: partage.clientsDeId || null,
          catalogueDeId: partage.catalogueDeId || null,
          stockDeId: partage.stockDeId || null,
        });
        await props.onFini(`Société ${champs.code} créée : vous y avez accès. Ouvrez l'accès aux autres utilisateurs dans la page Utilisateurs.`);
      }
    } catch (err) {
      setErreur(versErreur(err));
      setEnvoi(false);
    }
  }

  return (
    <form className="formulaire bloc-edition" onSubmit={(e) => void enregistrer(e)}>
      <h2>{s ? `Société ${s.code}` : "Nouvelle société"}</h2>
      <fieldset>
        <legend>Identité</legend>
        <div className="grille">
          <Champ libelle="Code" requis aide="Code court affiché dans le sélecteur de société, ex. « IT » ou « GL ».">
            {(id, idAide) => <input id={id} value={infos.code} maxLength={12} autoFocus={!s} autoCapitalize="characters" spellCheck={false} aria-describedby={idAide} onChange={(e) => maj("code", e.target.value)} />}
          </Champ>
          <Champ libelle="Raison sociale" requis>
            {(id) => <input id={id} value={infos.raisonSociale} maxLength={200} onChange={(e) => maj("raisonSociale", e.target.value)} />}
          </Champ>
          <Champ libelle="SIREN" aide={indicationSiren} aideErreur>
            {(id, idAide) => <input id={id} value={infos.siren} inputMode="numeric" maxLength={11} placeholder="9 chiffres" aria-describedby={idAide} aria-invalid={indicationSiren ? true : undefined} onChange={(e) => maj("siren", e.target.value)} />}
          </Champ>
          <Champ libelle="N° TVA intracommunautaire" aide={!tvaSaisie && tvaCalculee ? `Laissé vide, il sera calculé : ${tvaCalculee}` : null}>
            {(id, idAide) => <input id={id} value={infos.tvaIntracom} maxLength={20} placeholder={tvaCalculee ?? "FR…"} aria-describedby={idAide} onChange={(e) => maj("tvaIntracom", e.target.value)} />}
          </Champ>
          <Champ libelle="Adresse" large>
            {(id) => <textarea id={id} rows={2} value={infos.adresse} maxLength={200} onChange={(e) => maj("adresse", e.target.value)} />}
          </Champ>
          <Champ libelle="Code postal">
            {(id) => <input id={id} value={infos.codePostal} maxLength={10} inputMode="numeric" onChange={(e) => maj("codePostal", e.target.value)} />}
          </Champ>
          <Champ libelle="Ville">
            {(id) => <input id={id} value={infos.ville} maxLength={100} onChange={(e) => maj("ville", e.target.value)} />}
          </Champ>
        </div>
      </fieldset>

      <fieldset>
        <legend>Partage avec une autre société</legend>
        {s ? (
          <>
            <ul className="choix-partage">
              {REFERENTIELS.map((r) => (
                <li key={r.champ}>{libellePartage(s, r.champ, props.societes)}</li>
              ))}
            </ul>
            <p className="discret">Le partage a été choisi à la création de la société et ne se modifie plus.</p>
          </>
        ) : (
          <>
            <p className="alerte avertissement">{AIDE_PARTAGE}</p>
            <div className="choix-partage">
              {REFERENTIELS.map((r) => (
                <Champ key={r.champ} libelle={r.nom}>
                  {(id) => (
                    <select id={id} value={partage[r.champ]} onChange={(e) => setPartage((p) => ({ ...p, [r.champ]: e.target.value }))}>
                      <option value="">{r.propres}</option>
                      {sourcesPossibles(props.societes, r.champ).map((x) => (
                        <option key={x.id} value={x.id}>
                          {r.partages} {x.code} — {x.raisonSociale}
                        </option>
                      ))}
                    </select>
                  )}
                </Champ>
              ))}
            </div>
          </>
        )}
      </fieldset>

      <AlerteErreur erreur={erreur} />
      <div className="actions pied">
        <button type="submit" className="bouton principal" disabled={envoi}>
          {envoi ? "Enregistrement…" : s ? "Enregistrer" : "Créer la société"}
        </button>
        <button type="button" className="bouton" onClick={props.onAnnuler}>
          Annuler
        </button>
      </div>
    </form>
  );
}
