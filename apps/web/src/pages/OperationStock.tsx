import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { api } from "../api";
import type { AnalyseBL, Article, Depot, FournisseurRapproche, FournisseurResume, LigneAnalyseBL, LigneOperationStock } from "../types";
import { AlerteErreur, versErreur, type ErreurAffichee } from "../composants/AlerteErreur";
import { Champ } from "../composants/Champ";
import { RechercheCatalogue } from "../composants/RechercheCatalogue";
import { SaisieSeries } from "../composants/SaisieSeries";
import { ImportBonLivraison } from "../composants/ImportBonLivraison";
import { lireNombre, versSaisie } from "../utils/prix";
import { erreursLigne, quantite, quantiteLigne } from "../utils/stock";
import { fusionnerLigneLue, LIBELLES_CONFIANCE_BL, LIBELLES_MOTIF_BL, libelleLigneLue, lienAssistantArticle } from "../utils/receptionBL";

export type TypeOperation = "reception" | "sortie" | "retour" | "transfert";

const TEXTES: Record<TypeOperation, { titre: string; intro: string; bouton: string; succes: string }> = {
  reception: {
    titre: "Réception fournisseur",
    intro: "Entrée en stock du matériel reçu. Pour un article suivi, scannez un numéro de série par unité.",
    bouton: "Enregistrer la réception",
    succes: "Réception enregistrée",
  },
  sortie: {
    titre: "Sortie de stock",
    intro: "Matériel cassé, perdu ou utilisé en interne. Pour une vente, passez par la préparation de la commande.",
    bouton: "Enregistrer la sortie",
    succes: "Sortie enregistrée",
  },
  retour: {
    titre: "Retour client",
    intro: "Remet en stock du matériel livré. Les numéros de série redeviennent « en stock ».",
    bouton: "Enregistrer le retour",
    succes: "Retour enregistré",
  },
  transfert: {
    titre: "Transfert entre dépôts",
    intro: "Déplace du matériel d'un dépôt à l'autre.",
    bouton: "Enregistrer le transfert",
    succes: "Transfert enregistré",
  },
};

interface LigneOp {
  cle: string;
  article: Article;
  quantite: string;
  prix: string;
  series: string[];
}

/** Ligne du bon de livraison que l'IA n'a pas rapprochée d'un article stocké : à choisir par l'utilisateur. */
interface LigneARapprocher {
  cle: string;
  lue: LigneAnalyseBL;
}

/** Ce que la lecture du bon a laissé à vérifier (hors lignes à rapprocher). */
interface RetourLecture {
  alertes: string[];
  fournisseurLu: string | null;
  candidatsFournisseur: FournisseurRapproche[];
}

let compteur = 0;
const ouNull = (s: string) => (s.trim() === "" ? null : s.trim());

/** Réception, sortie, retour client ou transfert : un seul formulaire, les champs varient selon l'opération. */
export function OperationStock({ type }: { type: TypeOperation }) {
  const t = TEXTES[type];
  const [depots, setDepots] = useState<Depot[]>([]);
  const [fournisseurs, setFournisseurs] = useState<FournisseurResume[]>([]);
  const [depotId, setDepotId] = useState("");
  const [depotDestinationId, setDepotDestinationId] = useState("");
  const [fournisseurId, setFournisseurId] = useState("");
  const [reference, setReference] = useState("");
  const [commentaire, setCommentaire] = useState("");
  const [lignes, setLignes] = useState<LigneOp[]>([]);
  // Par article : quantité du dépôt (sortie, transfert) et numéros proposés (en stock, ou livrés pour un retour).
  const [stocks, setStocks] = useState<Record<string, Record<string, number>>>({});
  const [proposes, setProposes] = useState<Record<string, string[]>>({});
  const [erreur, setErreur] = useState<ErreurAffichee | null>(null);
  const [succes, setSucces] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [lecture, setLecture] = useState<RetourLecture | null>(null);
  const [aRapprocher, setARapprocher] = useState<LigneARapprocher[]>([]);
  const rechercheRef = useRef<HTMLInputElement>(null);
  const champs = useRef(new Map<string, HTMLInputElement>());
  const [focusApres, setFocusApres] = useState<string | null>(null);
  const sortante = type === "sortie" || type === "transfert";

  useEffect(() => {
    const ctrl = new AbortController();
    api
      .listerDepots(ctrl.signal)
      .then((ds) => {
        const actifs = ds.filter((d) => d.actif);
        setDepots(actifs);
        const principal = actifs.find((d) => d.code === "PRINCIPAL") ?? actifs[0];
        if (principal) setDepotId(principal.id);
        if (type === "transfert") setDepotDestinationId(actifs.find((d) => d.id !== principal?.id)?.id ?? "");
      })
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) setErreur(versErreur(e));
      });
    if (type === "reception")
      api
        .listerFournisseurs(ctrl.signal)
        .then(setFournisseurs)
        .catch(() => undefined); // le fournisseur est facultatif
    return () => ctrl.abort();
  }, [type]);

  useEffect(() => {
    if (!focusApres) return;
    const el = champs.current.get(focusApres);
    el?.focus();
    el?.select();
    setFocusApres(null);
  }, [focusApres, lignes]);

  /** Stock par dépôt et numéros proposés pour un article (recharge si le dépôt change). */
  const chargerInfos = (a: Article) => {
    if (sortante)
      api
        .ficheStock(a.id)
        .then((f) => setStocks((s) => ({ ...s, [a.id]: Object.fromEntries(f.parDepot.map((d) => [d.depotId, d.quantite])) })))
        .catch(() => undefined);
    if (a.suiviSerie && type !== "reception")
      api
        .listerSeries({ articleId: a.id, statut: type === "retour" ? "LIVRE" : "EN_STOCK" })
        .then((ss) => setProposes((p) => ({ ...p, [a.id]: ss.map((s) => `${s.depotId ?? ""}|${s.numero}`) })))
        .catch(() => undefined);
  };

  const ajouterArticle = (a: Article, options: { quantite: number }) => {
    setSucces(null);
    if (a.type !== "STOCKE") {
      setErreur({ message: `${a.code} (${a.designation}) n'est pas un article stocké : il ne se gère pas en stock.`, details: [] });
      return;
    }
    setErreur(null);
    const existante = lignes.find((l) => l.article.id === a.id);
    if (existante) {
      if (!a.suiviSerie) {
        const q = lireNombre(existante.quantite, 3);
        const total = (typeof q === "number" ? q : 0) + options.quantite;
        setLignes((ls) => ls.map((l) => (l.cle === existante.cle ? { ...l, quantite: versSaisieQuantite(total) } : l)));
      }
      setFocusApres(`${existante.cle}:${a.suiviSerie ? "series" : "quantite"}`);
      return;
    }
    const l: LigneOp = {
      cle: `op${++compteur}`,
      article: a,
      quantite: a.suiviSerie ? "" : versSaisieQuantite(options.quantite),
      prix: versSaisie(a.prixAchatHT),
      series: [],
    };
    setLignes((ls) => [...ls, l]);
    chargerInfos(a);
    setFocusApres(`${l.cle}:${a.suiviSerie ? "series" : "quantite"}`);
  };

  const maj = (cle: string, modifs: Partial<LigneOp>) => {
    setLignes((ls) => ls.map((l) => (l.cle === cle ? { ...l, ...modifs } : l)));
    setSucces(null);
  };

  /** Ajoute au formulaire une ligne lue sur le bon de livraison (fusionnée avec la ligne du même article). */
  const ajouterLue = (a: Article, lue: { quantite: number | null; series: string[] }) => {
    const cle = `op${++compteur}`;
    setLignes((ls) => {
      const existante = ls.find((x) => x.article.id === a.id) ?? null;
      const f = fusionnerLigneLue(existante, lue, a.suiviSerie);
      if (existante) return ls.map((x) => (x.cle === existante.cle ? { ...x, ...f } : x));
      return [...ls, { cle, article: a, quantite: f.quantite, prix: versSaisie(a.prixAchatHT), series: f.series }];
    });
  };

  /** Pré-remplit le formulaire avec la lecture du bon de livraison. Rien n'est enregistré ici. */
  async function appliquerAnalyse(r: AnalyseBL) {
    setSucces(null);
    setErreur(null);
    if (r.fournisseur.propose) setFournisseurId(r.fournisseur.propose.id);
    if (r.numeroBL) setReference(r.numeroBL.slice(0, 80));
    if (r.commentaire) setCommentaire((c) => (c.trim() ? c : r.commentaire!.slice(0, 500)));
    const ids = [...new Set(r.lignes.map((l) => l.articleId).filter((id): id is string => !!id))];
    const articles = new Map<string, Article>();
    await Promise.all(ids.map((id) => api.lireArticle(id).then((a) => articles.set(id, a), () => undefined)));
    const alertes = [...r.alertes];
    const restantes: LigneARapprocher[] = [];
    for (const l of r.lignes) {
      const a = l.articleId ? articles.get(l.articleId) : undefined;
      if (!a || a.type !== "STOCKE") {
        restantes.push({ cle: `ar${++compteur}`, lue: l });
        continue;
      }
      ajouterLue(a, { quantite: l.quantite, series: l.series });
      if (a.suiviSerie && l.quantite == null) alertes.push(`${a.code} : quantité illisible, elle suit le nombre de numéros de série.`);
      if (l.confiance === "moyenne" && l.motif) alertes.push(`${a.code} reconnu par ${LIBELLES_MOTIF_BL[l.motif]} (${LIBELLES_CONFIANCE_BL.moyenne.toLowerCase()}) : vérifiez qu'il s'agit du bon article.`);
      if (!a.suiviSerie && l.quantite == null) alertes.push(`${a.code} : quantité illisible, saisissez-la.`);
      alertes.push(...l.alertes.filter((x) => !/^Quantité livrée illisible/.test(x)).map((x) => `${a.code} : ${x}`));
    }
    setARapprocher(restantes);
    setLecture({ alertes, fournisseurLu: r.fournisseur.propose ? null : r.fournisseur.lu.nom, candidatsFournisseur: r.fournisseur.propose ? [] : r.fournisseur.candidats });
  }

  /** Rapproche une ligne du bon d'un article choisi (candidat ou recherche dans le catalogue). */
  async function rapprocher(ligne: LigneARapprocher, articleOuId: Article | string) {
    try {
      const a = typeof articleOuId === "string" ? await api.lireArticle(articleOuId) : articleOuId;
      if (a.type !== "STOCKE") {
        setErreur({ message: `${a.code} (${a.designation}) n'est pas un article stocké : il ne se gère pas en stock.`, details: [] });
        return;
      }
      setErreur(null);
      ajouterLue(a, { quantite: ligne.lue.quantite, series: ligne.lue.series });
      setARapprocher((ls) => ls.filter((x) => x.cle !== ligne.cle));
    } catch (e) {
      setErreur(versErreur(e));
    }
  }

  const enStock = (articleId: string) => (sortante ? stocks[articleId]?.[depotId] : undefined);
  const numerosProposes = (articleId: string) => {
    const liste = proposes[articleId];
    if (!liste) return undefined;
    // Sortie, transfert : uniquement ceux du dépôt de départ. Retour : tous les livrés.
    return liste.filter((x) => type === "retour" || x.startsWith(`${depotId}|`)).map((x) => x.split("|")[1]!);
  };

  function verifier(): string[] {
    const e: string[] = [];
    if (!depotId) e.push(type === "transfert" ? "Choisissez le dépôt de départ." : "Choisissez le dépôt.");
    if (type === "transfert") {
      if (!depotDestinationId) e.push("Choisissez le dépôt d'arrivée.");
      else if (depotDestinationId === depotId) e.push("Choisissez deux dépôts différents.");
    }
    if (type === "sortie" && commentaire.trim().length < 3) e.push("Indiquez la raison de la sortie (casse, perte, usage interne…).");
    if (!lignes.length) e.push("Ajoutez au moins un article.");
    if (aRapprocher.length) e.push(`${aRapprocher.length} ligne(s) du bon de livraison restent à rapprocher : choisissez l'article ou ignorez la ligne.`);
    for (const l of lignes) {
      e.push(...erreursLigne({ code: l.article.code, suiviSerie: l.article.suiviSerie, quantite: l.quantite, series: l.series, enStock: enStock(l.article.id) }));
      if (type === "reception" && lireNombre(l.prix, 4) === "invalide") e.push(`${l.article.code} : prix d'achat invalide.`);
    }
    return e;
  }

  async function enregistrer(ev: FormEvent) {
    ev.preventDefault();
    setErreur(null);
    setSucces(null);
    const erreurs = verifier();
    if (erreurs.length) {
      setErreur({ message: "L'opération ne peut pas être enregistrée :", details: erreurs });
      return;
    }
    const corps: LigneOperationStock[] = lignes.map((l) => ({
      articleId: l.article.id,
      quantite: quantiteLigne({ code: l.article.code, suiviSerie: l.article.suiviSerie, quantite: l.quantite, series: l.series }) as number,
      ...(l.article.suiviSerie ? { numerosSerie: l.series } : {}),
      ...(type === "reception" ? { prixUnitaireHT: lireNombre(l.prix, 4) as number | null } : {}),
    }));
    setEnvoi(true);
    try {
      if (type === "reception") await api.receptionner({ depotId, fournisseurId: fournisseurId || null, reference: ouNull(reference), commentaire: ouNull(commentaire), lignes: corps });
      else if (type === "sortie") await api.sortirStock({ depotId, commentaire: commentaire.trim(), lignes: corps });
      else if (type === "retour") await api.retourClient({ depotId, reference: ouNull(reference), commentaire: ouNull(commentaire), lignes: corps });
      else await api.transferer({ depotSourceId: depotId, depotDestinationId, commentaire: ouNull(commentaire), lignes: corps });
      const unites = corps.reduce((s, l) => s + l.quantite, 0);
      setSucces(`${t.succes} : ${corps.length} ligne${corps.length > 1 ? "s" : ""}, ${quantite(unites)} unité${unites > 1 ? "s" : ""}.`);
      setLignes([]);
      setReference("");
      setCommentaire("");
      setStocks({});
      setProposes({});
      setLecture(null);
      setARapprocher([]);
      rechercheRef.current?.focus();
    } catch (e) {
      setErreur(versErreur(e));
    } finally {
      setEnvoi(false);
    }
  }

  const depot = depots.find((d) => d.id === depotId);
  const libelleDepot = (d: Depot) => `${d.code} — ${d.libelle}`;

  return (
    <section className="operation-stock">
      <p className="fil">
        <Link to="/stock">← Stock</Link>
      </p>
      <div className="titre-page">
        <h1>{t.titre}</h1>
      </div>
      <p className="discret">{t.intro}</p>

      {succes && (
        <p className="alerte succes" role="status">
          {succes} <Link to="/stock">Voir le stock</Link>
        </p>
      )}

      {type === "reception" && <ImportBonLivraison onAnalyse={appliquerAnalyse} desactive={envoi} />}

      <form className="formulaire" onSubmit={enregistrer}>
        <fieldset>
          <legend>Opération</legend>
          <div className="grille">
            <Champ libelle={type === "transfert" ? "Dépôt de départ" : type === "reception" || type === "retour" ? "Dépôt d'entrée" : "Dépôt"} requis>
              {(id) => (
                <select id={id} value={depotId} onChange={(e) => setDepotId(e.target.value)}>
                  {!depotId && <option value="">Choisir…</option>}
                  {depots.map((d) => (
                    <option key={d.id} value={d.id}>
                      {libelleDepot(d)}
                    </option>
                  ))}
                </select>
              )}
            </Champ>
            {type === "transfert" && (
              <Champ libelle="Dépôt d'arrivée" requis aide={depots.length < 2 ? "Un seul dépôt existe : ajoutez-en un depuis la page Stock." : null}>
                {(id, idAide) => (
                  <select id={id} value={depotDestinationId} aria-describedby={idAide} onChange={(e) => setDepotDestinationId(e.target.value)}>
                    <option value="">Choisir…</option>
                    {depots
                      .filter((d) => d.id !== depotId)
                      .map((d) => (
                        <option key={d.id} value={d.id}>
                          {libelleDepot(d)}
                        </option>
                      ))}
                  </select>
                )}
              </Champ>
            )}
            {type === "reception" && (
              <Champ libelle="Fournisseur">
                {(id) => (
                  <select id={id} value={fournisseurId} onChange={(e) => setFournisseurId(e.target.value)}>
                    <option value="">Non précisé</option>
                    {fournisseurs.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.raisonSociale}
                      </option>
                    ))}
                  </select>
                )}
              </Champ>
            )}
            {(type === "reception" || type === "retour") && (
              <Champ libelle={type === "reception" ? "N° de BL fournisseur" : "Référence (commande, avoir…)"}>
                {(id) => <input id={id} value={reference} maxLength={80} onChange={(e) => setReference(e.target.value)} />}
              </Champ>
            )}
            <Champ libelle={type === "sortie" ? "Raison de la sortie" : "Commentaire"} requis={type === "sortie"} large>
              {(id) => (
                <input
                  id={id}
                  value={commentaire}
                  maxLength={500}
                  placeholder={type === "sortie" ? "Ex. écran cassé au déballage, PC utilisé pour l'atelier…" : type === "retour" ? "Ex. retour sous garantie, erreur de commande…" : ""}
                  onChange={(e) => setCommentaire(e.target.value)}
                />
              )}
            </Champ>
          </div>
        </fieldset>

        {lecture && (lecture.alertes.length > 0 || lecture.candidatsFournisseur.length > 0) && (
          <div className="alerte avertissement lecture-bl" role="status">
            <p>
              <strong>À vérifier après la lecture du bon de livraison :</strong>
            </p>
            <ul>
              {lecture.alertes.map((a, i) => (
                <li key={i}>{a}</li>
              ))}
            </ul>
            {lecture.candidatsFournisseur.length > 0 && (
              <p className="choix-fournisseur-bl">
                Fournisseur lu{lecture.fournisseurLu ? ` « ${lecture.fournisseurLu} »` : ""}, s'agit-il de :{" "}
                {lecture.candidatsFournisseur.map((f) => (
                  <button key={f.id} type="button" className={`bouton petit${fournisseurId === f.id ? " principal" : ""}`} aria-pressed={fournisseurId === f.id} onClick={() => setFournisseurId(f.id)}>
                    {f.raisonSociale}
                  </button>
                ))}
              </p>
            )}
          </div>
        )}

        {aRapprocher.length > 0 && (
          <fieldset className="a-rapprocher">
            <legend>À rapprocher ({aRapprocher.length})</legend>
            <p className="aide">Lignes du bon de livraison sans article reconnu dans votre catalogue : choisissez l'article, cherchez-le, ou créez-le avec l'IA puis cherchez-le ici.</p>
            <ul className="liste-a-rapprocher">
              {aRapprocher.map((l) => (
                <LigneARapprocherVue key={l.cle} ligne={l} onArticle={(a) => void rapprocher(l, a)} onIgnorer={() => setARapprocher((ls) => ls.filter((x) => x.cle !== l.cle))} />
              ))}
            </ul>
          </fieldset>
        )}

        <fieldset className="lignes-stock">
          <legend>Articles</legend>
          <RechercheCatalogue champ={rechercheRef} stock libelle="Article" onArticle={ajouterArticle} />
          {lignes.length === 0 ? (
            <p className="vide lignes-vides">Aucun article. Scannez ou tapez une référence dans « Article » ci-dessus.</p>
          ) : (
            <div className="table-defilante">
              <table className="table lignes lignes-operation">
                <thead>
                  <tr>
                    <th className="col-code">Code</th>
                    <th>Désignation et numéros de série</th>
                    {sortante && <th className="nombre col-qte">En stock</th>}
                    <th className="nombre col-qte">Qté</th>
                    {type === "reception" && <th className="nombre col-prix">Prix d'achat HT</th>}
                    <th className="col-outils">
                      <span className="visuellement-cache">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {lignes.map((l, i) => {
                    const stock = enStock(l.article.id);
                    const q = quantiteLigne({ code: l.article.code, suiviSerie: l.article.suiviSerie, quantite: l.quantite, series: l.series });
                    const insuffisant = stock != null && typeof q === "number" && q > stock;
                    const n = i + 1;
                    return (
                      <tr key={l.cle}>
                        <td className="col-code mono">{l.article.code}</td>
                        <td>
                          <span>{l.article.designation}</span>
                          {l.article.suiviSerie && (
                            <SaisieSeries
                              libelle={`Numéros de série de la ligne ${n}`}
                              series={l.series}
                              onChange={(series) => maj(l.cle, { series })}
                              suggestions={numerosProposes(l.article.id)}
                              libelleSuggestions={type === "retour" ? "Livrés :" : "En stock :"}
                              options={sortante && numerosProposes(l.article.id) ? { disponibles: numerosProposes(l.article.id), ou: depot ? `le dépôt ${depot.code}` : undefined } : undefined}
                              enregistrerChamp={(el) => {
                                if (el) champs.current.set(`${l.cle}:series`, el);
                                else champs.current.delete(`${l.cle}:series`);
                              }}
                              onEchap={() => rechercheRef.current?.focus()}
                            />
                          )}
                        </td>
                        {sortante && <td className={`nombre col-qte${insuffisant ? " negatif fort" : ""}`}>{stock == null ? "…" : quantite(stock)}</td>}
                        <td className="nombre col-qte">
                          {l.article.suiviSerie ? (
                            <strong title="La quantité suit le nombre de numéros de série">{l.series.length}</strong>
                          ) : (
                            <input
                              ref={(el) => {
                                if (el) champs.current.set(`${l.cle}:quantite`, el);
                                else champs.current.delete(`${l.cle}:quantite`);
                              }}
                              inputMode="decimal"
                              aria-label={`Quantité de la ligne ${n}`}
                              aria-invalid={q === "invalide" || insuffisant || undefined}
                              value={l.quantite}
                              onChange={(e) => maj(l.cle, { quantite: e.target.value })}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  rechercheRef.current?.focus();
                                }
                              }}
                            />
                          )}
                        </td>
                        {type === "reception" && (
                          <td className="nombre col-prix">
                            <input
                              inputMode="decimal"
                              aria-label={`Prix d'achat HT de la ligne ${n}`}
                              aria-invalid={lireNombre(l.prix, 4) === "invalide" || undefined}
                              value={l.prix}
                              placeholder="0,00"
                              onChange={(e) => maj(l.cle, { prix: e.target.value })}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  rechercheRef.current?.focus();
                                }
                              }}
                            />
                          </td>
                        )}
                        <td className="col-outils">
                          <button type="button" className="bouton icone danger" title="Retirer" aria-label={`Retirer la ligne ${n}`} onClick={() => setLignes((ls) => ls.filter((x) => x.cle !== l.cle))}>
                            ✕
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {lignes.some((l) => l.article.suiviSerie) && <p className="aide">Douchette : scannez les numéros les uns après les autres. Échap revient à la recherche d'article.</p>}
        </fieldset>

        <AlerteErreur erreur={erreur} />

        <div className="actions pied">
          <button type="submit" className="bouton principal" disabled={envoi}>
            {envoi ? "Enregistrement…" : t.bouton}
          </button>
          <Link to="/stock" className="bouton">
            Retour au stock
          </Link>
        </div>
      </form>
    </section>
  );
}

const versSaisieQuantite = (v: number) => new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 3, useGrouping: false }).format(v);

/** Une ligne du bon non rapprochée : candidats, recherche dans le catalogue, création assistée ou abandon. */
function LigneARapprocherVue({ ligne, onArticle, onIgnorer }: { ligne: LigneARapprocher; onArticle: (a: Article | string) => void; onIgnorer: () => void }) {
  const champ = useRef<HTMLInputElement>(null);
  const l = ligne.lue;
  const detail = [
    l.quantite != null ? `Qté livrée : ${quantite(l.quantite)}` : "Qté illisible",
    l.series.length ? `${l.series.length} n° de série : ${l.series.slice(0, 5).join(", ")}${l.series.length > 5 ? "…" : ""}` : null,
    l.extrait.ean ? `EAN ${l.extrait.ean}` : null,
  ].filter(Boolean);
  return (
    <li className="ligne-a-rapprocher">
      <div className="titre-a-rapprocher">
        <strong>{libelleLigneLue(l.extrait)}</strong>
        <span className="discret"> — {detail.join(" · ")}</span>
      </div>
      {l.alertes.length > 0 && (
        <ul className="alertes-ligne">
          {l.alertes.map((a, i) => (
            <li key={i}>{a}</li>
          ))}
        </ul>
      )}
      {l.candidats.length > 0 && (
        <div className="candidats-bl">
          <span className="discret">Articles possibles :</span>
          {l.candidats.map((c) => (
            <button key={c.id} type="button" className="bouton petit" title={`${LIBELLES_MOTIF_BL[c.motif]} — ${LIBELLES_CONFIANCE_BL[c.confiance].toLowerCase()}`} onClick={() => onArticle(c.id)}>
              {c.code} — {c.designation}
              {c.type !== "STOCKE" && <span className="badge alerte-badge">Non stocké</span>}
            </button>
          ))}
        </div>
      )}
      <div className="recherche-a-rapprocher">
        <RechercheCatalogue champ={champ} stock choix libelle="Chercher l'article dans le catalogue" onArticle={(a) => onArticle(a)} />
      </div>
      <div className="actions">
        <a className="bouton petit" href={lienAssistantArticle(l.texteAssistant || libelleLigneLue(l.extrait))} target="_blank" rel="noopener">
          Créer l'article avec l'IA
        </a>
        <button type="button" className="bouton petit" onClick={onIgnorer}>
          Ignorer cette ligne
        </button>
      </div>
    </li>
  );
}
