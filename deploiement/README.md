# Mise en ligne de la gestion commerciale

Ce guide décrit pas à pas l'installation du logiciel sur un serveur Linux (machine virtuelle sur l'Azure du Groupe, choix retenu, ou serveur loué), sa mise à jour, ses sauvegardes et la restauration d'une sauvegarde. Il ne demande aucune compétence de développeur : il suffit de recopier les commandes, une par une.

Toutes les commandes du type `ssh …` se tapent dans **PowerShell** sous Windows (menu Démarrer, tapez « PowerShell »). Les autres se tapent **sur le serveur**, une fois connecté avec `ssh`.

Dans les exemples, remplacez :
- `51.38.12.34` par l'adresse IP de votre serveur ;
- `gestion.mondomaine.fr` par le nom de domaine choisi pour le logiciel.

## Ce qui tourne sur le serveur

| Service | Rôle |
| --- | --- |
| `caddy` | La porte d'entrée : HTTPS avec un certificat Let's Encrypt gratuit, renouvelé automatiquement. Seuls les ports 80 et 443 sont ouverts. |
| `app` | Le logiciel : l'API et les écrans. Il applique tout seul les évolutions de la base à chaque démarrage. |
| `postgres` | La base de données PostgreSQL 16. Elle n'est pas joignable depuis Internet. |
| `sauvegarde` | Il sauvegarde la base chaque nuit (2 h 30), garde 14 jours de sauvegardes sur le serveur et envoie une copie chiffrée hors du serveur. |

Le logiciel ne dépend d'aucun hébergeur : le même dossier fonctionne chez OVHcloud, Scaleway ou ailleurs, sur n'importe quel serveur Ubuntu 24.04.

Les fichiers audio temporaires (enregistrements de rendez-vous) sont dans un espace à part (`audio`). Ils ne sont **jamais** sauvegardés.

---

## 1. Sur l'Azure du Groupe (choix retenu)

Le logiciel s'installe sur une **machine virtuelle Linux** dans l'abonnement Azure du Groupe. Tout le reste du guide (étapes 2 à 9) est identique. Il faut un compte qui a le droit de créer des ressources dans un groupe de ressources : à demander à l'informatique du Groupe si ce n'est pas le cas.

### a) Créer la machine virtuelle

Portail Azure (portal.azure.com) → **Machines virtuelles** → **Créer** → **Machine virtuelle Azure** :
- **Groupe de ressources** : en créer un, par exemple `rg-gestion-commerciale` (tout ce qui concerne le logiciel y sera rangé) ;
- **Région** : **France Central** (Paris) ;
- **Image** : **Ubuntu Server 24.04 LTS** ;
- **Taille** : 2 vCPU et 4 Go de mémoire, par exemple **B2s** ou **B2as_v2** (série B, économique) ;
- **Authentification** : **Clé publique SSH**, nom d'utilisateur `gestion`, source « Utiliser une clé existante », et collez le contenu de votre fichier `.pub` (étape 2) ;
- **Ports d'entrée publics** : autoriser **SSH (22), HTTP (80) et HTTPS (443)** ;
- **Disques** : disque du système **SSD Standard** ou **SSD Premium**, 64 Go ;
- **Réseau** : adresse IP publique **statique** (dans l'onglet Réseau, cliquez sur l'IP publique proposée puis choisissez « Statique ») : elle ne changera plus, ce qui est indispensable pour le nom de domaine.

Conseil de sécurité : une fois l'installation terminée, dans **Réseau → Règles de port d'entrée**, limitez la règle SSH (22) à l'adresse IP du bureau.

### b) Créer le stockage des sauvegardes

Portail Azure → **Comptes de stockage** → **Créer** :
- même groupe de ressources, **région France South** (Marseille) de préférence, pour que les sauvegardes ne soient pas au même endroit que le serveur ;
- **Performance** : Standard ; **Redondance** : LRS suffit (ZRS ou GRS si le Groupe le souhaite) ;
- une fois créé : **Conteneurs** → **+ Conteneur** → nom `sauvegardes-gestion`, accès **privé** ;
- **Clés d'accès** → notez le **nom du compte de stockage** et la **key1**.

Dans le fichier `.env` (étape 5c), remplissez :
```
RESTIC_REPOSITORY=azure:sauvegardes-gestion:/
AZURE_COMPTE_STOCKAGE=<nom du compte de stockage>
AZURE_CLE_STOCKAGE=<key1>
```
Les champs `S3_…` restent vides.

### c) Coût

Avec une machine de la série B à 2 vCPU / 4 Go, un disque de 64 Go et quelques Go de sauvegardes, comptez de l'ordre de **35 à 50 € HT par mois** au tarif public (moins avec une réservation d'un an ou les remises du contrat du Groupe). Vérifiez avec le **calculateur de prix Azure** (azure.microsoft.com/fr-fr/pricing/calculator) avant de créer les ressources.

### d) La suite

Passez directement à l'**étape 2** (clé SSH), puis à l'**étape 3** (nom de domaine, avec l'IP statique de la machine), puis à l'**étape 4**. Le script `installer-serveur.sh` fonctionne tel quel sur la machine Azure (l'utilisateur `gestion` existe déjà : le script le détecte).

---

## 1 bis. Autre possibilité : serveur loué chez OVHcloud ou Scaleway

### Taille du serveur

**2 vCPU, 4 Go de mémoire et 40 Go de disque suffisent largement** pour 4 à 5 utilisateurs. Lors d'un essai complet, au repos, l'ensemble des services occupait environ 150 Mo de mémoire. Le pic de consommation se produit pendant la construction de l'application, à chaque mise à jour (environ 1 à 1,5 Go). Le script d'installation ajoute 2 Go de mémoire d'échange pour ce moment-là. Inutile de prendre plus gros : on peut agrandir le serveur plus tard sans réinstaller.

À la commande, choisissez :
- le système **Ubuntu 24.04** ;
- un datacentre **en France** (Gravelines, Strasbourg, Roubaix ou Paris) ;
- **la clé SSH** créée à l'étape 2, si l'hébergeur la demande (c'est recommandé).

### Stockage des sauvegardes hors du serveur (Object Storage)

Créez un « bucket » (conteneur) d'**Object Storage S3, classe Standard**, chez le même hébergeur ou chez l'autre. Pour une vraie sécurité, l'idéal est **une autre région que le serveur**, par exemple un serveur à Gravelines et les sauvegardes à Strasbourg ou à Paris.
- **OVHcloud** : Public Cloud → Object Storage → créer un conteneur S3, puis un utilisateur S3. Notez la clé d'accès et la clé secrète.
  Adresse : `https://s3.<région>.io.cloud.ovh.net` (régions `gra`, `sbg`, `rbx`, `eu-west-par`).
- **Scaleway** : Object Storage → créer un bucket à Paris, puis une clé d'API (IAM). Notez l'Access Key et la Secret Key.
  Adresse : `https://s3.fr-par.scw.cloud` (région `fr-par`).

### Coût mensuel estimé

| Poste | OVHcloud | Scaleway |
| --- | --- | --- |
| Serveur 2 vCPU / 4 Go | VPS-1 (2 vCore, 4 Go, 40 Go NVMe) : **3,81 € HT** (4,57 € TTC) | DEV1-M (3 vCPU, 4 Go) : **environ 14 €**, plus le disque et l'IPv4 |
| Sauvegardes hors serveur (quelques Go) | Standard 3-AZ : environ 0,014 € HT par Go et par mois, trafic sortant gratuit, donc **moins de 0,10 €** | Standard multi-AZ : environ 0,0146 € par Go et par mois, 75 Go de sortie gratuits par mois, donc **moins de 0,10 €** |
| Nom de domaine (si besoin d'en acheter un) | environ 1 € par mois | environ 1 € par mois |
| **Total** | **environ 5 à 6 € TTC par mois** | **environ 18 à 20 € par mois** |

Volume des sauvegardes : la base compressée pèse aujourd'hui moins de 1 Mo. Même après plusieurs années, les 27 copies gardées hors du serveur (7 quotidiennes, 8 hebdomadaires et 12 mensuelles) tiendront dans quelques Go.

À ce coût s'ajoute l'usage des IA (Claude pour l'assistant, Mistral pour la transcription), facturé à la consommation par chaque éditeur.

Sources, consultées le 14 décembre 2026 (vérifiez les prix au moment de commander : ils évoluent, et les prix d'appel peuvent dépendre d'une durée d'engagement) :
- OVHcloud VPS : https://www.ovhcloud.com/fr/vps/
- OVHcloud Object Storage, tarifs : https://www.ovhcloud.com/fr/public-cloud/prices/#object-storage
- OVHcloud Object Storage, adresses S3 : https://docs.ovhcloud.com/fr/guides/storage-and-backup/object-storage/s3-location
- Scaleway Instances : https://www.scaleway.com/fr/tarifs/virtual-instances/
- Scaleway Object Storage : https://www.scaleway.com/fr/tarifs/storage

---

## 2. Créer la clé SSH (une seule fois, sous Windows)

La clé SSH remplace le mot de passe pour se connecter au serveur. Elle est plus sûre, et c'est la seule méthode qui restera autorisée.

Dans PowerShell :

```powershell
ssh-keygen -t ed25519 -C "thibaud-gestion-commerciale"
```

Appuyez sur Entrée pour accepter l'emplacement proposé. Choisissez ensuite une **phrase de passe** (elle protège la clé si le PC est volé).

Deux fichiers sont créés dans `C:\Users\<vous>\.ssh\` :
- `id_ed25519` : la clé **privée**. Elle ne quitte jamais votre PC. Gardez-en une copie dans votre gestionnaire de mots de passe.
- `id_ed25519.pub` : la clé **publique**, à donner à l'hébergeur. Pour l'afficher :

```powershell
Get-Content $env:USERPROFILE\.ssh\id_ed25519.pub
```

Copiez la ligne affichée (elle commence par `ssh-ed25519`) dans le champ « clé SSH » de la commande du VPS.

Si le serveur est déjà livré sans clé, connectez-vous une première fois avec le mot de passe reçu par e-mail, puis lancez cette commande depuis PowerShell :

```powershell
type $env:USERPROFILE\.ssh\id_ed25519.pub | ssh ubuntu@51.38.12.34 "mkdir -p ~/.ssh && cat >> ~/.ssh/authorized_keys"
```

L'utilisateur fourni est `ubuntu` chez OVHcloud et `root` chez Scaleway.

---

## 3. Faire pointer le nom de domaine vers le serveur

Chez le gestionnaire du nom de domaine (OVHcloud, Gandi, etc.), dans la zone DNS, créez un **enregistrement A** :

| Type | Sous-domaine | Cible |
| --- | --- | --- |
| A | `gestion` | `51.38.12.34` (adresse IPv4 du serveur) |

Si le serveur a aussi une adresse IPv6, ajoutez un enregistrement **AAAA** avec cette adresse.

La prise en compte peut prendre de quelques minutes à quelques heures. Pour vérifier, dans PowerShell :

```powershell
Resolve-DnsName gestion.mondomaine.fr
```

L'adresse du serveur doit apparaître. **Attendez que ce soit le cas avant l'étape 5** : sinon, le certificat HTTPS ne pourra pas être obtenu.

---

## 4. Préparer et sécuriser le serveur

Connectez-vous depuis PowerShell :

```powershell
ssh ubuntu@51.38.12.34
```

Chez Scaleway, utilisez `root@51.38.12.34`.

Sur le serveur, récupérez le script d'installation et lancez-le. Le dépôt est privé : le plus simple est de copier le fichier depuis votre PC. Depuis PowerShell, dans le dossier du projet :

```powershell
scp deploiement\installer-serveur.sh ubuntu@51.38.12.34:
```

Puis, sur le serveur :

```bash
sudo bash installer-serveur.sh gestion
```

Le script dure quelques minutes. Voici ce qu'il fait :
- il met le système à jour et installe Docker ;
- il crée l'utilisateur **`gestion`**. Il vous demande de lui choisir un mot de passe : ce mot de passe servira à `sudo`, jamais à la connexion ;
- il active le pare-feu (ports 22, 80 et 443), fail2ban (blocage des attaques sur SSH) et les mises à jour de sécurité automatiques. Le serveur redémarre seul vers 4 h 30 si une mise à jour l'exige ;
- **si une clé SSH est bien installée**, il désactive la connexion par mot de passe et la connexion directe de `root`, et l'affiche clairement. S'il ne trouve aucune clé, il laisse les mots de passe actifs et le dit en rouge.

**Avant de fermer la fenêtre**, ouvrez un second PowerShell et vérifiez que ceci fonctionne :

```powershell
ssh gestion@51.38.12.34
```

À partir de maintenant, connectez-vous toujours ainsi, avec l'utilisateur `gestion`. Le script peut être relancé sans risque.

---

## 5. Installer le logiciel et le démarrer

Connecté en `gestion` sur le serveur.

### a) Donner au serveur l'accès en lecture au dépôt GitHub (une seule fois)

```bash
ssh-keygen -t ed25519 -N "" -f ~/.ssh/id_ed25519 -C "serveur-gestion-commerciale"
cat ~/.ssh/id_ed25519.pub
```

Sur GitHub, ouvrez le dépôt, puis **Settings → Deploy keys → Add deploy key**. Collez la ligne affichée et laissez la case « Allow write access » **décochée**.

### b) Récupérer le logiciel

```bash
git clone git@github.com:mxlafourcade-ai/gestion-commerciale-crm.git
cd gestion-commerciale-crm/deploiement
```

À la première connexion à GitHub, la question « Are you sure you want to continue connecting? » s'affiche. Répondez `yes`.

### c) Remplir les réglages (`.env`)

```bash
./preparer-env.sh
nano .env
```

`preparer-env.sh` crée `.env` et génère tout seul les secrets aléatoires : mot de passe de la base, `CLE_CHIFFREMENT` et mot de passe des sauvegardes. Dans `nano`, complétez au minimum :
- `DOMAINE=gestion.mondomaine.fr`
- `URL_PUBLIQUE=https://gestion.mondomaine.fr`
- `RESTIC_REPOSITORY`, `S3_CLE_ACCES`, `S3_CLE_SECRETE` et `S3_REGION` : le stockage des sauvegardes (exemples dans le fichier) ;
- les clés `ANTHROPIC_API_KEY` et `MISTRAL_API_KEY`, ainsi que les réglages `MICROSOFT_…`, si vous utilisez ces fonctions (pour Microsoft 365, suivez [MICROSOFT-365.md](MICROSOFT-365.md)).

Pour enregistrer dans `nano` : Ctrl+O puis Entrée. Pour quitter : Ctrl+X.

**Important : copiez tout le contenu de `.env` dans votre gestionnaire de mots de passe.** Sans `CLE_CHIFFREMENT` et `RESTIC_PASSWORD`, les sauvegardes sont inutilisables. Pour afficher le fichier : `cat .env`.

### d) Démarrer

```bash
docker compose up -d --build
```

La première construction prend 3 à 5 minutes. Vérifiez ensuite l'état des services :

```bash
docker compose ps
```

`app`, `postgres` et `sauvegarde` doivent afficher **healthy**, et `caddy` doit être **Up**. Ouvrez alors https://gestion.mondomaine.fr : le cadenas HTTPS doit être présent.

---

## 6. Créer le premier administrateur

Depuis Internet, l'écran « premier lancement » est volontairement fermé : sinon, n'importe qui découvrant le site avant vous pourrait créer ce compte. Créez-le sur le serveur, depuis le dossier `deploiement` :

```bash
docker compose exec app node dist/outils/premierAdmin.js thibaud "Thibaud Lafourcade"
```

La commande affiche un **mot de passe provisoire**. Connectez-vous sur le site avec l'identifiant `thibaud` et ce mot de passe : le logiciel vous demandera aussitôt de choisir le vôtre. Les autres comptes se créent ensuite dans l'écran **Utilisateurs**.

Si plus aucun administrateur ne peut se connecter (mot de passe oublié, compte bloqué) :

```bash
docker compose exec app node dist/outils/secoursAdmin.js thibaud
```

---

## 7. Mettre à jour le logiciel

```bash
cd ~/gestion-commerciale-crm/deploiement
./mettre-a-jour.sh
```

Le script :
1. fait une sauvegarde ;
2. récupère la dernière version (`git pull`) ;
3. reconstruit et relance les services (`docker compose up -d --build`). Les évolutions de la base s'appliquent toutes seules au démarrage.

Le site est indisponible quelques secondes pendant le redémarrage. Préférez un moment calme.

---

## 8. Lire les journaux et surveiller les sauvegardes

Toutes les commandes se lancent depuis `~/gestion-commerciale-crm/deploiement` :

| Pour… | Commande |
| --- | --- |
| Voir l'état des services | `docker compose ps` |
| Lire les journaux de l'application (Ctrl+C pour sortir) | `docker compose logs -f --tail 100 app` |
| Lire les journaux HTTPS (certificat) | `docker compose logs --tail 50 caddy` |
| Lire le journal des sauvegardes | `docker compose logs --tail 50 sauvegarde` |
| Lister les sauvegardes (serveur et hors serveur) | `./restaurer.sh` (sans argument, il ne fait que lister) |
| Lancer une sauvegarde tout de suite | `docker compose exec sauvegarde sauvegarder.sh` |
| Redémarrer un service | `docker compose restart app` |

**Vérifier que les sauvegardes passent (chaque semaine, 1 minute) :**
1. `docker compose ps` : le service `sauvegarde` doit être **healthy**. Il passe **unhealthy** si aucune sauvegarde complète, y compris la copie hors serveur, n'a réussi depuis 26 heures.
2. `./restaurer.sh` : la sauvegarde de la nuit doit apparaître dans les deux listes.

En cas d'échec, `docker compose logs --tail 80 sauvegarde` donne la raison. Il s'agit le plus souvent de clés S3 erronées ou d'un bucket supprimé.

**Tester une restauration (chaque mois, 2 minutes) :**

```bash
./tester-restauration.sh                    # dernière sauvegarde du serveur
./tester-restauration.sh --distant latest   # dernière copie hors serveur
```

La sauvegarde est restaurée dans une base **temporaire**, à côté de la vraie, qui n'est jamais touchée. Le script compte les factures, recalcule toute la chaîne du journal d'audit, puis supprime la base temporaire. Le message final doit être « Test de restauration réussi ».

---

## 9. Restaurer une sauvegarde

À faire uniquement en cas de problème grave : données effacées par erreur, base abîmée, etc. **Toutes les données actuelles sont remplacées** par celles de la sauvegarde. Une copie de sécurité de l'état actuel est prise juste avant (`avant-restauration-<date>.dump`) : on peut donc revenir en arrière.

```bash
cd ~/gestion-commerciale-crm/deploiement
./restaurer.sh                                   # 1. lister les sauvegardes disponibles
./restaurer.sh base-2027-01-15_023000.dump       # 2a. restaurer une sauvegarde du serveur
./restaurer.sh --distant latest                  # 2b. ou la dernière copie hors serveur
./restaurer.sh --distant 1a2b3c4d                # 2c. ou une copie hors serveur précise (colonne ID)
```

Le script demande de taper `RESTAURER` pour confirmer. Il arrête ensuite l'application, restaure la base, puis relance l'application.

### Si le serveur est perdu

Commandez un nouveau serveur, puis refaites les étapes 3 à 5 en reprenant **le même `.env`**, conservé dans le gestionnaire de mots de passe. Une fois le logiciel démarré :

```bash
./restaurer.sh --distant latest
```

---

## Pour aller plus loin (informations techniques)

- Fichiers de ce dossier :
  - `docker-compose.yml` : les quatre services ;
  - `Dockerfile` : l'image de l'application ;
  - `Dockerfile.sauvegarde` : l'image du service de sauvegarde (PostgreSQL 16 et restic) ;
  - `Caddyfile` : le proxy HTTPS ;
  - `sauvegarde/` : les scripts exécutés dans le conteneur de sauvegarde.
- Sauvegardes locales : le dossier `deploiement/sauvegardes/` contient des fichiers `pg_dump` au format custom, gardés 14 jours (`CONSERVATION_LOCALE_JOURS`). Ce dossier n'est pas versionné.
- Copie distante : restic chiffre les données avant envoi (AES-256). Rétention : 7 quotidiennes, 8 hebdomadaires et 12 mensuelles, avec un contrôle d'intégrité d'un échantillon à chaque passage.
- Variables d'environnement de l'application, propres à la production :
  - `SERVIR_FRONT=oui` : l'API sert les écrans construits (`apps/web/dist`), avec un repli vers `index.html` pour toute adresse hors `/api` ;
  - `CONFIANCE_PROXY=oui` : l'API fait confiance à Caddy pour l'adresse IP réelle des utilisateurs.
- Une nouvelle variable d'environnement ajoutée au logiciel doit aussi être ajoutée à `.env.exemple` et à la section `app` de `docker-compose.yml`.
- Le port 22 (SSH) reste ouvert à tous, protégé par la clé et par fail2ban. Pour le restreindre à l'adresse IP du bureau : `sudo ufw delete allow 22/tcp && sudo ufw allow from <IP du bureau> to any port 22 proto tcp`.
