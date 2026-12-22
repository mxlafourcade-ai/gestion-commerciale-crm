// Lecture en arrière-plan du site d'un fournisseur : elle dure plusieurs minutes, l'utilisateur peut quitter la page.
// L'avancement est en base ; après un redémarrage du serveur, reprendre() continue là où la lecture en était.
import type { PrismaClient } from "@prisma/client";
import { retenirArticles } from "./domain/catalogueFournisseur.js";
import { IAIndisponible, IANonConfiguree } from "./ia/propositionArticle.js";
import type { ExplorateurCatalogue } from "./ia/explorationCatalogue.js";

const GAMMES_EN_PARALLELE = 3;
/** Passages par gamme (40 articles chacun) : borne la dépense sur une gamme sans fin. */
const PASSAGES_MAX = 6;

export class LecteurCatalogue {
  private enCours = new Map<string, { arret: AbortController; fin: Promise<void> }>();

  constructor(
    private prisma: PrismaClient,
    private ia: ExplorateurCatalogue,
    private signaler: (e: unknown) => void,
  ) {}

  /** Lance le travail d'un import. S'il se termine tout juste, le nouveau travail part à sa suite. */
  lancer(importId: string): void {
    const precedent = this.enCours.get(importId);
    if (precedent) {
      void precedent.fin.then(() => {
        if (!precedent.arret.signal.aborted) this.lancer(importId);
      });
      return;
    }
    const arret = new AbortController();
    const fin = this.travailler(importId, arret.signal)
      .catch((e) => {
        if (!arret.signal.aborted) this.signaler(e);
      })
      .finally(() => this.enCours.delete(importId));
    this.enCours.set(importId, { arret, fin });
  }

  /** Interrompt les appels à l'IA et attend que plus rien ne s'écrive. */
  async arreter(importId: string): Promise<void> {
    const t = this.enCours.get(importId);
    t?.arret.abort();
    await t?.fin;
  }

  /** Attend la fin du travail en cours (tests). */
  async attendre(importId: string): Promise<void> {
    await this.enCours.get(importId)?.fin;
  }

  async fermer(): Promise<void> {
    await Promise.all([...this.enCours.keys()].map((id) => this.arreter(id)));
  }

  async reprendre(): Promise<void> {
    const imports = await this.prisma.importCatalogue.findMany({ where: { statut: { in: ["RECHERCHE_GAMMES", "LECTURE"] } }, select: { id: true } });
    for (const i of imports) {
      await this.prisma.gammeCatalogue.updateMany({ where: { importId: i.id, statut: "EN_COURS" }, data: { statut: "A_LIRE" } });
      this.lancer(i.id);
    }
  }

  private async travailler(importId: string, signal: AbortSignal): Promise<void> {
    const imp = await this.prisma.importCatalogue.findUniqueOrThrow({ where: { id: importId }, include: { fournisseur: { select: { raisonSociale: true } } } });
    const familles = await this.prisma.famille.findMany({ where: { societeId: imp.societeId, actif: true }, select: { code: true, libelle: true } });
    const base = { fournisseur: imp.fournisseur.raisonSociale, url: imp.url, domaine: imp.domaine, familles, signal };

    if (imp.statut === "RECHERCHE_GAMMES") {
      try {
        const { gammes, remarque } = await this.ia.listerGammes(base);
        signal.throwIfAborted();
        const vues = new Set<string>();
        const uniques = gammes.filter((g) => {
          const cle = g.libelle.trim().toLowerCase();
          return cle && !vues.has(cle) && vues.add(cle);
        });
        if (!uniques.length) throw new IAIndisponible("Aucune gamme trouvée sur ce site. Essayez l'adresse d'une page qui liste des produits.");
        await this.prisma.importCatalogue.update({
          where: { id: importId },
          data: {
            statut: "PRET",
            remarque,
            gammes: { create: uniques.slice(0, 60).map((g, ordre) => ({ ordre, libelle: g.libelle.trim().slice(0, 200), url: g.url, familleCode: familles.some((f) => f.code === g.familleCode) ? g.familleCode : null })) },
          },
        });
      } catch (e) {
        if (signal.aborted) return;
        await this.prisma.importCatalogue.update({ where: { id: importId }, data: { statut: "ECHEC", erreur: this.message(e) } });
      }
      return;
    }

    if (imp.statut !== "LECTURE") return;
    const aLire = await this.prisma.gammeCatalogue.findMany({ where: { importId, statut: "A_LIRE" }, orderBy: { ordre: "asc" } });
    const suivante = async () => {
      for (let g = aLire.shift(); g && !signal.aborted; g = aLire.shift()) await this.lireGamme(base, g);
    };
    await Promise.all(Array.from({ length: GAMMES_EN_PARALLELE }, suivante));
    if (!signal.aborted) await this.prisma.importCatalogue.update({ where: { id: importId }, data: { statut: "PRET" } });
  }

  private async lireGamme(base: Parameters<ExplorateurCatalogue["listerGammes"]>[0], g: { id: string; importId: string; libelle: string; url: string | null; familleCode: string | null }) {
    await this.prisma.gammeCatalogue.update({ where: { id: g.id }, data: { statut: "EN_COURS", erreur: null } });
    let complete = false;
    try {
      // Tout ce que l'IA a cité pour cette gamme, y compris ce qui est rangé dans une autre : elle ne le redonne pas.
      const citees = new Set((await this.prisma.ligneCatalogue.findMany({ where: { gammeId: g.id }, select: { referenceFabricant: true } })).map((l) => l.referenceFabricant));
      for (let passage = 0; passage < PASSAGES_MAX && !complete; passage++) {
        const lu = await this.ia.lireGamme({ ...base, gamme: g, dejaVues: [...citees] });
        const avant = citees.size;
        for (const a of lu.articles) citees.add(a.referenceFabricant);
        base.signal.throwIfAborted();
        const toutes = await this.prisma.ligneCatalogue.findMany({ where: { importId: g.importId }, select: { referenceNormalisee: true } });
        const lignes = retenirArticles(lu.articles, {
          domaine: base.domaine,
          sources: lu.sources,
          dejaVues: new Set(toutes.map((l) => l.referenceNormalisee)),
          familles: new Set(base.familles.map((f) => f.code)),
          familleGamme: g.familleCode,
        });
        // skipDuplicates : une gamme lue en parallèle a pu trouver le même article entre-temps.
        await this.prisma.ligneCatalogue.createMany({ data: lignes.map((l) => ({ ...l, importId: g.importId, gammeId: g.id })), skipDuplicates: true });
        complete = lu.complet;
        if (citees.size === avant) break; // plus rien de nouveau
      }
      await this.prisma.gammeCatalogue.update({ where: { id: g.id }, data: { statut: "LUE", complete } });
    } catch (e) {
      if (base.signal.aborted) return;
      await this.prisma.gammeCatalogue.update({ where: { id: g.id }, data: { statut: "ECHEC", erreur: this.message(e) } });
    }
  }

  private message(e: unknown): string {
    if (e instanceof IANonConfiguree || e instanceof IAIndisponible) return e.message;
    this.signaler(e);
    return "Erreur inattendue pendant la lecture du site.";
  }
}
