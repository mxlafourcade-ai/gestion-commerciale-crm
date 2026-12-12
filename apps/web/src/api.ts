import type { ClientSaisi, ResultatImport, Tiers } from "./types";

/** Erreur renvoyée par l'API, avec le message destiné à l'utilisateur. */
export class ErreurApi extends Error {
  constructor(
    message: string,
    readonly statut: number,
    readonly details: string[] = [],
  ) {
    super(message);
  }
}

const LIBELLES: Record<string, string> = {
  code: "Code",
  type: "Type",
  raisonSociale: "Raison sociale",
  siren: "SIREN",
  tvaIntracom: "N° TVA intracom",
  intraGroupe: "Intra-groupe",
  adresse: "Adresse",
  codePostal: "Code postal",
  ville: "Ville",
  pays: "Pays",
  telephone: "Téléphone",
  emailFacturation: "E-mail de facturation",
  conditionsPaiement: "Conditions de paiement",
  grilleTarifaire: "Grille tarifaire",
};

interface IssueZod {
  path?: (string | number)[];
  message?: string;
  code?: string;
  format?: string;
}

function decrireIssue(i: IssueZod): string {
  const champ = i.path?.length ? (LIBELLES[String(i.path[0])] ?? String(i.path[0])) : "Requête";
  let detail = "valeur invalide";
  if (i.format === "email") detail = "adresse e-mail invalide";
  else if (i.code === "too_small") detail = "obligatoire";
  else if (i.code === "too_big") detail = "trop long";
  return `${champ} : ${detail}.`;
}

async function requete<T>(url: string, init?: RequestInit): Promise<T> {
  let rep: Response;
  try {
    rep = await fetch(url, init);
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw new ErreurApi("Serveur injoignable. Vérifiez votre connexion et réessayez.", 0);
  }
  const texte = await rep.text();
  let corps: unknown = null;
  try {
    corps = texte ? JSON.parse(texte) : null;
  } catch {
    corps = null;
  }
  if (!rep.ok) {
    const c = (corps ?? {}) as { message?: string; details?: IssueZod[] };
    const message = c.message ?? `Erreur ${rep.status}.`;
    const details = Array.isArray(c.details) ? c.details.map(decrireIssue) : [];
    throw new ErreurApi(message, rep.status, details);
  }
  return corps as T;
}

const JSON_HEADERS = { "Content-Type": "application/json" };

export const api = {
  listerClients: (q: string, signal?: AbortSignal) =>
    requete<Tiers[]>(`/api/clients${q ? `?q=${encodeURIComponent(q)}` : ""}`, { signal }),

  lireClient: (id: string, signal?: AbortSignal) => requete<Tiers>(`/api/clients/${encodeURIComponent(id)}`, { signal }),

  creerClient: (data: ClientSaisi) =>
    requete<Tiers>("/api/clients", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(data) }),

  modifierClient: (id: string, data: Partial<ClientSaisi>) =>
    requete<Tiers>(`/api/clients/${encodeURIComponent(id)}`, { method: "PUT", headers: JSON_HEADERS, body: JSON.stringify(data) }),

  importerClients: (fichier: File, mode: "analyse" | "valider") => {
    const form = new FormData();
    form.append("fichier", fichier);
    return requete<ResultatImport>(`/api/clients/import?mode=${mode}`, { method: "POST", body: form });
  },
};

export function messageErreur(e: unknown): string {
  if (e instanceof ErreurApi) return e.message;
  return "Une erreur inattendue est survenue.";
}
