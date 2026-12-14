# Gestion commerciale et CRM

Logiciel interne de gestion commerciale (devis, commandes, préparation, stock, factures, avoirs) et de CRM de vente, développé pour la nouvelle société informatique filiale de la Holding Thibaud Lafourcade.

Le cahier des charges de référence : https://claude.ai/artifact/6MkfAD8QsTgSsoxhJSXjgC

## Contenu

| Dossier | Rôle |
| --- | --- |
| `apps/api` | API métier (Fastify, Prisma, PostgreSQL) : règles, données, journal d'audit chaîné |
| `apps/web` | Application web (React, Vite), utilisable sur ordinateur et téléphone |

## État d'avancement

- Fiches clients (création, recherche, modification), contrôle du SIREN et calcul du numéro de TVA.
- Import des clients depuis un fichier Excel en deux temps : aperçu des anomalies, puis validation.
- Journal d'audit non modifiable : chaque action est chaînée à la précédente par empreinte SHA-256.

## Lancer en local

Prérequis : Node 22, pnpm 10, PostgreSQL 16.

```bash
pnpm install
cp apps/api/.env.example apps/api/.env   # adapter DATABASE_URL
cd apps/api && npx prisma migrate dev && cd ../..
pnpm dev:api    # API sur http://localhost:3000
pnpm dev:web    # Application sur http://localhost:5173
```

## Mise en ligne

Installation sur un serveur Linux (Docker, HTTPS automatique, sauvegardes chiffrées hors du serveur) : voir [`deploiement/README.md`](deploiement/README.md), guide pas à pas.

## Tests

```bash
cd apps/api && npx tsc --noEmit && pnpm test   # nécessite la base PostgreSQL
pnpm --filter web build && pnpm --filter web test
```

Les tests tournent aussi à chaque envoi sur GitHub (GitHub Actions).

## Catalogue articles et assistant IA

- Écrans : Articles (liste, fiche, « Créer avec l'IA »). Familles de départ créées par la migration (écrans, PC, serveurs, réseau, téléphonie, licences, garanties…).
- L'assistant reçoit une référence (« Dell P2726HE ») ou une ligne collée d'un devis, d'une facture ou d'un bon de livraison, et propose une fiche. Il ne propose jamais de prix de vente ; le prix d'achat et l'éco-participation ne sont repris que s'ils figurent dans le texte. Rien n'est enregistré avant validation.
- Pour l'activer : renseigner `ANTHROPIC_API_KEY` dans `apps/api/.env` puis relancer l'API. Sans clé, la création manuelle fonctionne normalement.
