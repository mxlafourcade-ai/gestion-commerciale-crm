# Règles du dépôt

- Langue : interface, messages d'erreur, noms métier et commentaires en français.
- Monorepo pnpm : `apps/api` (Fastify + Prisma 6 + PostgreSQL) et `apps/web` (React + Vite). Ne pas passer à Prisma 7/8 sans migration planifiée.
- Toute écriture métier passe par l'API, dans une transaction, avec une entrée `journaliser(...)` au journal d'audit chaîné.
- Une facture validée ne se modifie ni ne se supprime ; le stock n'est jamais saisi directement, il découle des mouvements.
- Pas de valeurs par défaut zod dans les schémas de modification partielle (PUT) : elles écraseraient des champs non envoyés.
- Tout calcul de prix, TVA, numérotation ou stock a des tests automatiques. Lancer `npx tsc --noEmit && pnpm test` (api) et `pnpm --filter web build && pnpm --filter web test` avant chaque commit.
- Les tests de l'API vident les tables : ils tournent sur la base `<nom>_test` (créée et migrée automatiquement par `test/baseDeTest.ts`), jamais sur la base de travail.
