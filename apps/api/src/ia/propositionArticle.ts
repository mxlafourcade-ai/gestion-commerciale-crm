// Création assistée d'une fiche article : l'IA propose, l'utilisateur vérifie et valide.
// Seule la référence (ou la ligne de document collée) est envoyée à l'IA : aucune donnée client.
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";

export const TYPES_ARTICLE = ["STOCKE", "SERVICE", "GARANTIE", "LICENCE", "ABONNEMENT", "FORFAIT"] as const;

export const schemaProposition = z.object({
  designation: z.string().describe("Désignation commerciale courte en français, 80 caractères maximum"),
  description: z.string().nullable().describe("Caractéristiques principales en français, une par ligne"),
  marque: z.string().nullable(),
  referenceFabricant: z.string().nullable().describe("Référence ou modèle du fabricant, ex. P2726HE"),
  codeBarres: z.string().nullable().describe("EAN seulement s'il figure dans le texte fourni"),
  familleCode: z.string().nullable().describe("Code d'une des familles proposées"),
  type: z.enum(TYPES_ARTICLE),
  unite: z.string().describe("U pour une unité, H pour une heure, MOIS, AN…"),
  suiviSerie: z.boolean().describe("Vrai si chaque exemplaire a un numéro de série (PC, écran, téléphone, serveur…)"),
  garantieMois: z.number().int().nullable().describe("Garantie constructeur standard en mois, si connue"),
  dureeMois: z.number().int().nullable().describe("Durée d'une garantie, licence ou d'un abonnement vendu"),
  prixAchatHT: z.number().nullable().describe("Prix d'achat HT unitaire UNIQUEMENT s'il figure dans le texte fourni"),
  ecoParticipationHT: z.number().nullable().describe("Éco-participation HT unitaire UNIQUEMENT si elle figure dans le texte fourni"),
  confiance: z.enum(["haute", "moyenne", "faible"]).describe("Faible si le produit n'est pas reconnu avec certitude"),
  aVerifier: z.array(z.string()).describe("Points que l'utilisateur doit contrôler avant d'enregistrer"),
});

export type PropositionArticle = z.infer<typeof schemaProposition>;

export interface DemandeProposition {
  texte: string; // référence (« Dell P2726HE ») ou ligne copiée d'un devis, d'une facture ou d'un bon de livraison
  familles: { code: string; libelle: string }[];
}

export interface FournisseurIA {
  proposer(demande: DemandeProposition): Promise<PropositionArticle>;
}

export class IANonConfiguree extends Error {
  constructor(message = "L'assistant IA n'est pas configuré : renseignez ANTHROPIC_API_KEY dans apps/api/.env.") {
    super(message);
  }
}

export class IAIndisponible extends Error {}

const CONSIGNES = `Tu aides une entreprise de services informatiques française à créer les fiches de son catalogue d'articles (matériel, licences, garanties, prestations).
On te donne une référence de produit, ou une ligne copiée d'un devis, d'une facture ou d'un bon de livraison fournisseur (Dell, LDLC, Amazon…).
Règles :
- Rédige en français. Désignation courte et claire, sans le prix.
- N'invente jamais un prix, une éco-participation ou un code-barres : remplis-les seulement s'ils figurent dans le texte fourni, sinon null.
- Si tu n'es pas certain du produit exact, mets confiance à « faible » et dis ce qu'il faut vérifier.
- Un écran, un PC, un serveur, un téléphone, un point d'accès ou une imprimante se suit au numéro de série.
- Une extension de garantie ou un support (ex. ProSupport 5 ans) est de type GARANTIE avec dureeMois ; une licence est de type LICENCE.
- Choisis familleCode parmi les familles proposées uniquement.`;

/** Assistant fondé sur Claude, avec recherche web pour reconnaître les références récentes. */
export class FournisseurClaude implements FournisseurIA {
  private client: Anthropic;
  constructor(
    private modele = process.env.IA_MODELE ?? "claude-opus-5-5",
    private rechercheWeb = process.env.IA_RECHERCHE_WEB !== "non",
  ) {
    this.client = new Anthropic();
  }

  async proposer(d: DemandeProposition): Promise<PropositionArticle> {
    const familles = d.familles.map((f) => `${f.code} : ${f.libelle}`).join("\n");
    const contenu = `Familles proposées :\n${familles}\n\nTexte fourni :\n"""\n${d.texte.slice(0, 4000)}\n"""`;
    const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: contenu }];
    try {
      // La recherche web peut demander plusieurs tours (pause_turn) : on relance jusqu'à la réponse finale.
      for (let tour = 0; tour < 4; tour++) {
        const r = await this.client.beta.messages.parse({
          model: this.modele,
          max_tokens: 16000,
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          system: CONSIGNES,
          messages,
          tools: this.rechercheWeb ? [{ type: "web_search_20260318", name: "web_search", max_uses: 3 }] : undefined,
          output_config: { effort: "medium", format: betaZodOutputFormat(schemaProposition) },
        });
        if (r.stop_reason === "pause_turn") {
          messages.push({ role: "assistant", content: r.content });
          continue;
        }
        if (r.stop_reason === "refusal") throw new IAIndisponible("L'assistant IA a refusé de traiter ce texte.");
        if (!r.parsed_output) throw new IAIndisponible("L'assistant IA n'a pas renvoyé de fiche exploitable.");
        return r.parsed_output;
      }
      throw new IAIndisponible("L'assistant IA n'a pas terminé sa recherche, réessayez.");
    } catch (e) {
      if (e instanceof IAIndisponible) throw e;
      if (e instanceof Anthropic.AuthenticationError) throw new IANonConfiguree("Clé API Claude refusée : vérifiez la valeur de ANTHROPIC_API_KEY dans apps/api/.env (copiée en entier, sans espace).");
      if (e instanceof Anthropic.PermissionDeniedError) throw new IAIndisponible("Compte Claude sans crédit ou sans accès : vérifiez la facturation sur console.anthropic.com.");
      if (e instanceof Anthropic.RateLimitError) throw new IAIndisponible("L'assistant IA est saturé, réessayez dans une minute.");
      if (e instanceof Anthropic.APIConnectionError) throw new IAIndisponible("Impossible de joindre l'assistant IA (connexion).");
      if (e instanceof Anthropic.APIError) throw new IAIndisponible(`Erreur de l'assistant IA : ${e.message}`);
      throw e;
    }
  }
}

/** Fournisseur par défaut : Claude si une clé est configurée, sinon une erreur explicite. */
export function fournisseurParDefaut(): FournisseurIA {
  if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) {
    return { proposer: async () => { throw new IANonConfiguree(); } };
  }
  return new FournisseurClaude();
}
