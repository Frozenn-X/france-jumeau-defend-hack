# CI/CD FranceJumeau — frontend + API + SQLite

Le pipeline v2 est **préparé dans le dépôt ; son installation sur le VPS nécessite une fenêtre de maintenance et des contrôles de production réels**. Il ne
nécessite pas de nouveau service payant, runner auto-hébergé ni secret SSH
dans GitHub. Les jobs publics utilisent GitHub Actions et le VPS tire le code
autorisé avec son accès Git existant.

## 1. CI sur PR et main-prod

`.github/workflows/quality.yml` exécute, sur PR, push et lancement manuel :

- installation verrouillée par `npm ci` et version de Node explicite ;
- lint, tests unitaires/composants/API, build et contrôles SEO ;
- tests du script de livraison et de son rollback avec systèmes simulés,
  y compris échec d'intégrité de migration, soft 404 et absence de gzip ;
- test réel de conservation de chaque observation et de la progression à
  l'import JSON ou au clonage SQLite, et détection de données altérées ;
- test SEO HTTP avec un véritable Nginx local isolé, sans toucher de vhost
  de production ;
- Playwright/Chromium avec API Node réelle sur 4301 et base SQLite temporaire,
  petits jeux de données JSON de test importés, requêtes externes désactivées ;
- archivage du frontend et des diagnostics navigateur.

Le job s'appelle désormais **quality-full**. Le script historique
`deploy-frontend.sh` (dont une copie est actuellement installée sur le VPS)
cherche un job nommé exactement `quality`. Il ne doit donc pas autoriser les
nouveaux commits. Il reste dans le dépôt pour documenter l'ancien mécanisme,
mais ne doit pas être utilisé pour les releases SQLite.

Configurer la protection de branche de `main-prod` pour exiger ce nouveau
contrôle, une PR et l'approbation souhaitée. Le dépôt ne peut pas appliquer
cette protection lui-même. Ne pas utiliser `pull_request_target` pour lancer
du code de PR ni donner de secrets aux jobs de qualité.

## 2. Autorisation manuelle exact SHA

Après une fusion et un push dont le job `quality-full` est vert, ouvrir
Actions → **Autoriser une release de production** → Run workflow, branche
`main-prod`, saisir le SHA de 40 caractères du commit à publier.

Créer au préalable l'environnement GitHub **production**, restreint à la
branche `main-prod`, avec approbation requise et sans auto-approbation si la
configuration GitHub le permet. Sans cette configuration, un lancement
manuel est bien nécessaire mais n'est pas une seconde approbation : ne
pas activer le cron tant que les règles souhaitées n'ont pas été vérifiées.

Le workflow vérifie le SHA du commit dispatché, celui de la tête
`main-prod` et la réussite du workflow de qualité du push correspondant.
Le VPS interroge ensuite l'API GitHub publique et vérifie lui-même les deux
jobs. Une PR, un push non validé, un lancement depuis une autre branche,
une qualité rouge ou une autorisation refusée n'autorisent aucune release.

## 3. Préparation initiale du VPS (opérateur, fenêtre de maintenance)

**Ne pas fusionner la transition avant d'avoir neutralisé le vieux cron**
de déploiement uniquement frontend. Celui-ci exécute actuellement toutes les
3 minutes `/home/frozen/bin/ci-deploy-fne`. Examiner `crontab -l`, sauvegarder
la crontab, commenter uniquement la ligne correspondante. Le déploiement
v2 ne modifie aucunement Nginx et ne doit pas faire de changement sur d'autres
instances PM2.

Relever et vérifier :

- utilisateur `frozen` (non root), checkout
  `/home/frozen/dev_projects/france-jumeau-dev` ;
- Nginx sert `/home/frozen/df-energie/dist`, qui pointe sur
  `/home/frozen/releases/current/dist`, et reverse-proxy `/api` vers
  `127.0.0.1:3001`. Vérifier ces deux chaînes et le HTTPS avant migration ;
- `pm2 list` / `pm2 describe <nom>` : le nom exact de l'ancienne API, son
  cwd réel et son dossier `server/data` (national, regional, éventuellement
  progress). **Ne pas confondre ces fichiers réellement utilisés en production
  avec les snapshots présents dans Git** ;
- Node 22.13+ compatible `node:sqlite`, chemin absolu de l'interpréteur
  (`command -v node`), PM2, Docker, Git, sqlite3 CLI, curl, jq, flock,
  sha256sum ; l'API doit pouvoir lier 127.0.0.1:3001 et le port local 13001
  doit être libre. Vérifier `df -h` : installation NPM, ancienne release,
  nouvelle release, copies de données et sauvegardes coexistent ;
- l'accès Git lecture déjà configuré pour le processus cron du compte
  `frozen`, y compris un éventuel deploy key SSH. Ne copier aucune clé dans
  GitHub ou dans une release. Le script n'ajoute pas de nouvel accès.

Sauvegarder la configuration Nginx, PM2, la cible du lien `current` et les
JSON live. Prévoir une fenêtre de maintenance : ce mécanisme ne promet pas
de zéro interruption lors de la migration/du redémarrage de l'API.

Installer les scripts **depuis un commit relu** dans un répertoire fixe
possédé par `frozen`, par exemple :

```bash
install -d -m 700 ~/.local/lib/francejumeau-release ~/.config ~/francejumeau-data
install -m 700 ops/deploy-release.sh ops/release-gates.sh ops/check-public-release.sh ops/verify-migration.mjs ~/.local/lib/francejumeau-release/
install -m 600 ops/release.conf.example ~/.config/francejumeau-release.conf
# Éditer les chemins exacts relevés au-dessus, notamment NODE_BIN, LEGACY_PM2_NAME, LEGACY_JSON_DIR, GIT_DEPLOY_KEY et PUBLIC_DIST_LINK.
nano ~/.config/francejumeau-release.conf
```

Ne pas installer les scripts depuis une branche non relue. Vérifier les
droits des dossiers dist afin que Nginx puisse les traverser, et garder le
dossier de données privé (700). Le script vérifie la configuration 600 et
refuse de travailler sans le fichier sentinelle `ENABLE_FULL_RELEASE`.
Cette sentinelle ne doit être créée qu'après validation de toutes les étapes,
avec la nouvelle autorisation GitHub explicitement exécutée.

```bash
touch ~/francejumeau-data/ENABLE_FULL_RELEASE
~/.local/lib/francejumeau-release/deploy-release.sh
```

Après cette première exécution contrôlée, installer la nouvelle ligne dans
la crontab de `frozen`, en adaptant les chemins absolus si besoin (s'assurer
que `PATH` du cron contient PM2, Docker, etc. et que le répertoire logs
existe) :

```cron
*/3 * * * * /home/frozen/.local/lib/francejumeau-release/deploy-release.sh >> /home/frozen/logs/ci-deploy-fne.log 2>&1
```

Vérifier ensuite le nouveau processus PM2, l'état sauvegardé (démarrage
après reboot), la release, le log de preflight, les deux SHA publics et
les métriques de fraîcheur. Garder l'ancien processus PM2 stoppé pour le
retour arrière initial jusqu'à validation complète.

## 4. Déroulement normal

Le script conserve un verrou flock commun avec l'ancien script, contrôle le
SHA de la tête avant de commencer puis juste avant la bascule. Il prépare
une release dans un worktree détaché avec image Docker Node épinglée, relance
les tests et le build, et conserve les dépendances serveur de production.

La base active n'est jamais stockée dans le dépôt ni dans les releases :
`SHARED_DIR/generations/<release>/energy.sqlite` contient la génération
persistante utilisée par le backend. À la première release, l'ancienne API
est stoppée et ses JSON copiés dans un backup immuable qui sert à l'import.
Aux releases suivantes, l'ancien writer est stoppé et SQLite crée une copie
cohérente via `.backup`, contrôlée par `PRAGMA quick_check`. Le candidat
migre/utilise une nouvelle génération ; la base précédente reste intacte.

Le backend candidat démarre sur le port local 13001 avec ingestion et accès
upstream désactivés. Le script attend `/api/ready` au bon SHA, contrôle le
GeoJSON local et l'intégrité de la base. Il vérifie ensuite chaque clé et
payload de l'historique, les comptages uniques, la progression et les
empreintes des sauvegardes. Une différence bloque la bascule. Il stoppe le candidat puis modifie
atomiquement le lien statique `current` et démarre PM2 depuis le chemin de
release résolu, avec le même SHA et le chemin de base absolu.

Cette séquence garantit une release commune, pas une transaction réseau
entre Nginx et PM2 : une brève interruption API existe. Les contrôles
publics vérifient ensuite :

- `/release-info.json` : commit frontend ;
- `/api/health` : liveness + commit backend ;
- `/api/ready` : base prête + commit backend ;
- `/api/geojson/france-regions` : GeoJSON local exploitable ;
- hash SHA-256 du HTML réellement servi, guide, robots et sitemap ;
- vrais HTTP 404 pour URL/asset absents avec page noindex ;
- compression gzip réelle et cache immutable sur JS/CSS, HTML revalidé et
  marqueur de release non mis en cache.

Les échecs de RTE/ODRÉ ou météo ne font pas échouer la livraison tant que le
service et la base sont prêts. Consulter séparément `/api/data/status`
et les statuts de données pour diagnostiquer l'âge et les erreurs des sources.

## 5. Échec, rollback et réessai

Après un échec post-arrêt de l'ancienne API, le script rétablit le lien
précédent si nécessaire, arrête/supprime le candidat et relance l'ancienne
API PM2 avec son ancienne base (ou son ancien runtime JSON). Il sauvegarde
l'état PM2 et conserve les backups et la génération candidate.

**Important :** si la nouvelle API a déjà accepté des écritures avant un
échec de smoke public, la génération candidate peut contenir ces écritures
récentes. Elles ne sont pas écrasées, mais ne seront pas visibles dans
l'ancienne base : il faut les examiner/réconcilier avant nettoyage. Ne pas
copier manuellement une base SQLite active avec son WAL ouvert. Ce mécanisme
ne protège pas contre une panne disque : prévoir aussi des sauvegardes
hors VPS et des tests de restauration. Garder au minimum la release active,
la précédente et leurs générations/backup ; aucune suppression automatique.

Une tentative échouée ne boucle pas tous les 3 min. Examiner le journal
et les backups ; lancer une **nouvelle autorisation** GitHub pour réessayer
après correction. Ne pas modifier artificiellement la qualité ou contourner
le contrôle via `--force`. Une nouvelle autorisation normale est requise.

Pour stopper l'automatisation, retirer `ENABLE_FULL_RELEASE` et désactiver
la ligne cron. Pour une restauration manuelle, stopper API/cron, vérifier
la cible et le backup avant toute manipulation, rétablir atomiquement
l'ancien lien et redémarrer l'ancien processus avec son chemin DB résolu,
puis vérifier la santé publique. Ne jamais restaurer à l'aveugle par-dessus
une base qui a accepté de nouvelles écritures.

### Supervision et seuils d’alerte proposés

Ces seuils sont des **réglages opérateur recommandés nécessitant une configuration
séparée** (supervision externe, sonde VPS et alertes). Ils ne sont pas
provisionnés ni activés automatiquement par ce dépôt.

| Signal | Seuil proposé | Diagnostic actionnable |
|---|---|---|
| `/api/health` | Critique après 3 échecs consécutifs à 1 minute d’intervalle | Comparer les réponses de l’API locale et de l’URL publique. Inspecter l’état PM2, les journaux et l’upstream Nginx. |
| `/api/ready` | Critique après 3 échecs consécutifs hors maintenance | Vérifier le chemin SQLite, les permissions, l’espace disque, les erreurs de démarrage et `preflight.log`. |
| Cohérence de release | Divergence de SHA frontend/API persistant 5 minutes hors déploiement | Comparer `release-info.json`, les commits de `/api/health` et `/api/ready`, `current/RELEASE_SHA`, `DB_PATH` et `last-success`. |
| Fraîcheur nationale | Avertissement lorsque `national.status != fresh`, y compris si l’âge dépasse 90 min | Inspecter `observedAt`, `sync.lastSuccess`, `sync.lastAttempt`, `sync.error` et les journaux d’ingestion. |
| Couverture régionale | Avertissement lorsque `freshRegions < expectedRegions`, avec fraîcheur de 120 min par région | Identifier les codes région concernés, les horodatages, les écarts de couverture et la progression du backfill. |
| Ingestion | Avertissement après 2 cycles de 15 minutes consécutifs en échec, critique après 60 min sans succès | Inspecter les journaux `[ODRÉ]`, `sync.status`, les erreurs, la couverture et la disponibilité amont. |
| Couverture des observations | Avertissement si `sync.status == partial` pendant 2 cycles consécutifs pour un même flux | Examiner `sync.coverage.missing` et suivre séparément le rattrapage historique. |
| Capacité disque | Avertissement à 80 %, critique à 90 % | Inspecter `df -h`, `df -i`, la taille des releases, des générations, des sauvegardes et des journaux avant tout nettoyage. |
| Échec de déploiement | Investiguer immédiatement en cas de rollback ou d’entrée de journal `CRITICAL` | Inspecter les journaux cron, le preflight du candidat, l’autorisation, la release précédente et la génération conservée. |
| Sauvegarde externe | Critique si aucune sauvegarde quotidienne vérifiée n’est disponible sous 26 heures | Vérifier l’exécution de la sauvegarde, le contrôle d’intégrité et la disponibilité du stockage externe. |

Les seuils de fraîcheur de **90 et 120 minutes ainsi que les 12 régions
métropolitaines attendues** s’appuient sur `server/services/rteService.js`
(lignes 30–45) et `server/services/ingestion.js`. Les autres seuils constituent
des valeurs opérationnelles par défaut proposées.

Une ingestion partielle met à jour `sync.lastSuccess` même si des observations
manquent dans la fenêtre récente. Pour chaque flux (national et régional),
contrôler `sync.coverage.missing` indépendamment de la fraîcheur de la dernière
observation. Si `sync.backfill` est renseigné, suivre la progression de
`sync.backfill.cursor` vers `sync.backfill.end`. En cas de retard, consulter
`sync.backfillCoverage`, `sync.backfillError` et `sync.backfill.retryAfter`.
Un retour à `sync.status == ok` ne garantit pas la fin du rattrapage historique.

Commandes de diagnostic rapides (avec les chemins configurés et le nom PM2) :

```bash
readlink -f "$RELEASES_DIR/current"
cat "$RELEASES_DIR/current/RELEASE_SHA"
cat "$RELEASES_DIR/current/DB_PATH"
cat "$SHARED_DIR/last-success"
pm2 describe "$PM2_NAME"
pm2 logs "$PM2_NAME" --lines 100 --nostream
df -h
df -i
```

Bien distinguer la disponibilité locale (`/api/health`, `/api/ready`) de la
fraîcheur des données amont : une panne d’un fournisseur (RTE/ODRÉ ou météo) ne
doit pas à elle seule déclencher un rollback applicatif tant que l’API et la base
restent prêtes. Par ailleurs, un SHA déployé inchangé ne produit normalement aucun
nouveau déploiement, et `last-success` ne constitue pas un battement de cœur
(*heartbeat*) du cron.

### Sauvegardes hors VPS et rétention proposées

Recommandations d’exploitation à mettre en place séparément :

- effectuer une sauvegarde SQLite quotidienne cohérente via `.backup`, ainsi
  qu’une sauvegarde avant toute migration ou récupération manuelle. Ne jamais
  copier directement une base SQLite active tant que son WAL est ouvert ;
- conserver les fichiers JSON d’origine utilisés lors de la migration, leurs
  empreintes de contrôle, le SHA de release et les métadonnées de génération
  correspondantes ;
- utiliser un stockage chiffré à accès contrôlé en dehors du VPS, avec des
  identifiants de récupération indépendants ;
- viser une rétention de **7 points quotidiens, 4 hebdomadaires et 3 mensuels** ;
- conserver localement la release active et la release précédente avec leurs
  bases et sauvegardes associées, et garder les candidats en échec jusqu’à
  réconciliation ;
- vérifier les empreintes et exécuter `PRAGMA quick_check`, puis réaliser un test
  mensuel de restauration isolée couvrant l’intégrité de la base, le décompte des
  observations, la progression et la disponibilité de l’API (`/api/ready`) ;
- exiger une revue opérateur avant toute purge, et garder l’historique des
  observations applicatives distinct de la politique de rétention des sauvegardes ;
- la planification des sauvegardes externes, le stockage, les notifications et
  la rétention automatique ne sont **pas établis par ce dépôt ni par cette
  documentation**.

## 6. Tests et limites

```bash
bash ops/tests/release-gates.test.sh
bash ops/tests/deploy-release.test.sh
node ops/tests/verify-migration.test.mjs
npm ci
npm run lint
npm test
npm run build
npm run test:seo-build
# Nginx installé : listener loopback temporaire, configuration isolée
bash ops/tests/nginx-static.test.sh
npx --no-install playwright install chromium
npm run test:e2e
```

Le test du déploiement simule GitHub, Git, Docker, PM2, SQLite CLI, Node
et HTTP dans un répertoire temporaire, avec cas succès, redéploiement
idempotent sur le même SHA et échecs entraînant rollback (public,
migration, gzip, soft 404). Il ne constitue pas un test de production. Vérifier
réellement les droits, la version de Node, la configuration PM2/Nginx,
l'authentification Git et l'import sur le VPS lors de la fenêtre prévue.
Aucun déploiement effectif n'est réalisé par la préparation du dépôt.


## 7. P0 SEO — configuration du véritable vhost

`ops/nginx-francejumeau-static.conf` est une configuration **à intégrer**, pas
un remplacement global de Nginx. Avant la fusion/transfert : établir les
chemins réels via `sudo nginx -T`, vérifier le `server_name` exact, identifier
la configuration HTTPS FranceJumeau (pas le portfolio ni le legacy redirect),
sauvegarder le fichier résolu et conserver la configuration précédente.
Ne pas afficher les secrets éventuels de `nginx -T` dans les journaux publics.

Dans ce seul bloc HTTPS :
- conserver TLS, `root` existant, reverse proxy `/api/`, redirections
  existantes, en-têtes de sécurité et journaux ;
- remplacer les directives SPA correspondantes par le contenu du snippet ;
  retirer les doublons gzip dans ce même bloc, pas au niveau d'autres sites ;
- le snippet introduit des `add_header` dans des locations : Nginx n'hérite
  plus des `add_header` du parent lorsqu'ils existent localement. Répéter ou
  inclure les en-têtes de sécurité actuels dans ces locations ;
- valider la configuration complète avec `sudo nginx -t`, recharger
  seulement si elle réussit, puis vérifier les URLs publiques, API et
  redirections sans interruption d'autres vhosts ;
- une ancienne release sans 404.html peut temporairement retourner la page
  404 par défaut. La nouvelle release contient une page d'erreur noindex.

Contrôles préalables au déploiement : HTTP/HTTPS, domaine canonique et ancien
domaine, code 404 pour une URL inventée, et gzip réellement présent sur GET
JS/CSS. Après la release, exécuter :

```bash
bash ops/check-public-release.sh SHA_COMPLET https://francejumeau.trauchessec.fr
```

Le job GitHub `Verify published frontend and API` exécute ce même script.
Un échec de ces contrôles dans le script VPS entraîne le rollback applicatif.
Pour restaurer le vhost lui-même, rétablir uniquement son fichier sauvegardé,
revalider `nginx -t` et recharger. Ne pas restaurer l'ancien `current` à
l'aveugle si une nouvelle base a déjà accepté des écritures.

Search Console : après validation du déploiement, vérifier séparément que la
propriété est autorisée, inspecter l'URL canonique et le guide, transmettre le
sitemap si nécessaire et demander une seule fois l'indexation. Ce n'est pas
un contrôle automatique de la CI ni une garantie de classement.
