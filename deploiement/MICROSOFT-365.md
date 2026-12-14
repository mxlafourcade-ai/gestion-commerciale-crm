# Relier le logiciel à Microsoft 365 (agenda Outlook et transcriptions Teams)

Ce guide se fait **une seule fois**, par un administrateur Microsoft 365 du Groupe (ou avec lui). Il faut environ 15 minutes. Une fois fait, chaque utilisateur relie son propre compte en un clic dans le logiciel.

## Ce que cela permet

- Placer un rendez-vous du CRM dans l'agenda Outlook du commercial, avec une **réunion Teams** et l'invitation du client.
- Importer dans le CRM les rendez-vous déjà présents dans l'agenda Outlook.
- Après une réunion Teams, **récupérer automatiquement sa transcription** pour l'assistant de rendez-vous, sans télécharger de fichier.

## Comment c'est sécurisé

- Le logiciel agit **au nom de chaque utilisateur**, avec ses propres droits (« autorisations déléguées ») : il ne voit que l'agenda et les réunions de la personne qui a relié son compte, jamais ceux des autres.
- Il ne lit **aucun e-mail**, aucun fichier OneDrive ou SharePoint.
- Le jeton d'accès de chaque utilisateur est stocké **chiffré** dans la base du logiciel. Il est supprimé quand l'utilisateur clique sur « Délier ». L'administrateur peut aussi tout couper à tout moment depuis Entra (voir la fin).

---

## 1. Déclarer l'application dans Entra ID

1. Ouvrez **https://entra.microsoft.com** avec un compte administrateur du Groupe.
2. Menu **Identité → Applications → Inscriptions d'applications → Nouvelle inscription**.
3. Remplissez :
   - **Nom** : `Gestion commerciale` ;
   - **Types de comptes pris en charge** : *Comptes dans cet annuaire d'organisation uniquement* ;
   - **URI de redirection** : plateforme **Web**, adresse `https://gestion.mondomaine.fr/api/microsoft/retour` (remplacez par l'adresse réelle du logiciel ; elle doit être exactement identique à `URL_PUBLIQUE` + `/api/microsoft/retour`).
4. Cliquez sur **Inscrire**.
5. Sur la page de l'application, notez :
   - l'**ID d'application (client)** → ce sera `MICROSOFT_CLIENT_ID` ;
   - l'**ID de l'annuaire (locataire)** → ce sera `MICROSOFT_TENANT_ID`.

## 2. Créer le secret de l'application

1. **Certificats et secrets → Secrets client → Nouveau secret client**.
2. Description `serveur gestion`, expiration **24 mois**.
3. Copiez tout de suite la **Valeur** (pas l'« ID du secret ») : elle ne sera plus jamais affichée. C'est `MICROSOFT_CLIENT_SECRET`.
4. Notez la date d'expiration dans votre agenda, un mois avant : il faudra créer un nouveau secret et le remplacer dans `.env`. Sans cela, la liaison Microsoft s'arrêtera ce jour-là (le reste du logiciel continue de fonctionner).

## 3. Donner les autorisations

1. **Autorisations d'API → Ajouter une autorisation → Microsoft Graph → Autorisations déléguées**.
2. Cochez :
   - `openid`, `profile`, `email`, `offline_access` (connexion et maintien de la liaison) ;
   - `User.Read` (adresse e-mail de l'utilisateur) ;
   - `Calendars.ReadWrite` (lire et créer les rendez-vous de son agenda) ;
   - `OnlineMeetings.Read` (retrouver la réunion Teams à partir de son lien) ;
   - `OnlineMeetingTranscript.Read.All` (lire la transcription des réunions **auxquelles l'utilisateur participe**).
3. Cliquez sur **Ajouter des autorisations**.
4. Cliquez sur **Accorder un consentement d'administrateur pour …** puis **Oui**. Toutes les lignes doivent afficher « Accordé ». (`OnlineMeetingTranscript.Read.All` l'exige : sans ce consentement, les utilisateurs verront un message « l'administrateur doit d'abord accorder le consentement ».)

## 4. Vérifier que Teams produit des transcriptions

Dans le **Centre d'administration Teams** (https://admin.teams.microsoft.com) → **Réunions → Stratégies de réunion** → la stratégie qui s'applique aux commerciaux (souvent « Global ») → section **Enregistrement et transcription** :
- **Transcription** : **Activé**.

Si le Groupe a désactivé l'accès aux transcriptions par API ou l'attribution des interlocuteurs, le logiciel l'indiquera par un message clair (« accès aux transcriptions par API désactivé » ou « attribution des interlocuteurs interdite ») : il faudra alors demander à l'administrateur Teams de réactiver ces réglages de réunion.

Rappel d'usage : pendant la réunion, le commercial lance **la transcription** dans Teams (menu **… → Enregistrer et transcrire → Démarrer la transcription**), **après avoir recueilli l'accord du client**, tracé dans le logiciel.

## 5. Renseigner le serveur

Sur le serveur, dans `~/gestion-commerciale-crm/deploiement/.env` :
```
URL_PUBLIQUE=https://gestion.mondomaine.fr
MICROSOFT_TENANT_ID=<ID de l'annuaire (locataire)>
MICROSOFT_CLIENT_ID=<ID d'application (client)>
MICROSOFT_CLIENT_SECRET=<valeur du secret>
```
`CLE_CHIFFREMENT` doit aussi être rempli (le script `preparer-env.sh` l'a normalement déjà généré).

Puis redémarrez le logiciel :
```
cd ~/gestion-commerciale-crm/deploiement
docker compose up -d
```

## 6. Chaque utilisateur relie son compte

Dans le logiciel : **menu en haut à droite (votre nom) → Microsoft 365 → Relier mon compte Microsoft 365**. Microsoft demande de choisir le compte professionnel, puis revient au logiciel avec « Compte relié ».

Ensuite :
- **Fiche d'un RDV → Mettre dans mon agenda Outlook** (cocher « Réunion Teams » pour une visio) ;
- **CRM → Agenda Outlook** pour importer les rendez-vous existants ;
- **Rendez-vous assisté → Récupérer la transcription Teams** une fois la réunion terminée (la transcription peut mettre quelques minutes à être disponible).

---

## Couper l'accès

- Pour un utilisateur : bouton **Délier** dans le logiciel.
- Pour tout le monde, immédiatement : Entra → **Applications d'entreprise → Gestion commerciale → Propriétés → Activé pour la connexion des utilisateurs : Non**, ou supprimer le secret client.

## Essai en local (développement)

Pour essayer sur un PC de développement, ajoutez dans Entra une seconde URI de redirection **Web** : `http://localhost:5173/api/microsoft/retour`, et mettez `URL_PUBLIQUE=http://localhost:5173` dans `apps/api/.env`.
