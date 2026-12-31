# Contrats des données et migration FranceJumeau

## Périmètres et fraîcheur

| Source publique | Mesures | Affichage |
| --- | --- | --- |
| [RTE/ODRÉ éCO2mix national](https://odre.opendatasoft.com/explore/dataset/eco2mix-national-tr/) | Production/consommation électrique continentale, échanges et CO₂ production | Mesure horodatée ; nationale fraîche jusqu'à 90 min |
| [RTE/ODRÉ régional](https://odre.opendatasoft.com/explore/dataset/eco2mix-regional-tr/) | 12 régions continentales (codes 11,24,27,28,32,44,52,53,75,76,84,93) | Couverture et fraîcheur séparées (120 min par région) |
| [CO₂ consommation](https://odre.opendatasoft.com/explore/dataset/part-enr-intensite-ges-conso-tr/) | Intensité directe consommation, incluant échanges ; publication horaire avec décalage d'environ H−4 | Mesure distincte du CO₂ production, date propre ; ne pas assimiler les deux |
| [EcoWatt historique](https://odre.opendatasoft.com/explore/dataset/nouveau_signal_ecowatt/) | J−1, national, pas un signal actuel | Date et valeur historique ; signal courant indisponible, lien officiel |
| [EDF SEI Corse](https://opendata-corse.edf.fr/datasets/production-delectricite-par-filiere-en-temps-reel) | Total du mix (MW), thermique, hydro, ENR, liaisons et stockage ; statut estimé ou communiqué | Système séparé, jamais additionné au total RTE ; consommation absente, pas inventée |
| [Bilan renouvelable mensuel RTE](https://odre.opendatasoft.com/explore/dataset/fc-tc-nationaux-mensuels-eolien-solaire/) | Facteurs de charge et couverture éolien/solaire (%) | Mois exact, pas une mesure en direct |
| [EcoGaz](https://odre.opendatasoft.com/explore/dataset/signal-ecogaz/) | Signal gazier daté | Flux distinct d'EcoWatt |
| [Registre des installations](https://odre.opendatasoft.com/explore/dataset/registre-national-installation-production-stockage-electricite-agrege/) | Installations agrégées par région/filière | Jeu non figé au 31/12/2024 ; somme de nbinstallations (pas nombre de lignes) |

Seules les prévisions officielles de consommation RTE disponibles dans la
source sont exposées. Aucun solaire/éolien inventé ni valeur de demande figée.
La carte de CO₂ régional reste une estimation pédagogique, pas une mesure
officielle. La Corse est visible comme un territoire distinct, son détail
EDF accessible par sélection. Le mode chronologique national n'altère pas
la date des dernières observations régionales.

Le nouveau panneau Expert → Données regroupe les trois sources
complémentaires et les mesures de stockage déjà présentes dans éCO2mix. Les
sources ont des intervalles de cache indépendants. Une panne ne bloque pas
les autres : statut indisponible ou dernier résultat daté. Aucune clé API ou
abonnement payant n'est nécessaire. Le signal courant EcoWatt officiel exige
un accès RTE autorisé ; aucun contournement, aucun faux feu vert.
Les prix de marché non redistribuables ne sont pas collectés.

## API

- `GET /api/health` : processus vivant, horodatage et commit de release.
- `GET /api/ready` : SQLite initialisée ; 503 avant disponibilité.
- `GET /api/data/status` : dernière observation, âge, couverture régionale,
  dernière ingestion réussie/erreur et éventuels trous à rattraper.
- `GET /api/energy/national?limit=1` : données plus métadonnées de fraîcheur.
- `GET /api/energy/regional` : contrat historique conservé (objet par région).
- `GET /api/energy/forecasts` : prévision de consommation, provenance explicite.
- `GET /api/energy/ecowatt` : `results: []`, signal actuel indisponible,
  champ historique distinct.
- `GET /api/energy/observatory` : données complémentaires publiques.

Une disponibilité HTTP 200 ne garantit pas une mesure fraîche ; la fraîcheur
est un contrat séparé. La route dashboard tolère une panne indépendante.
Les valeurs de sources différentes ne doivent pas être interprétées comme
issues du même pas de temps.

## Stockage et migration

- `ENERGY_DB_PATH` : chemin absolu SQLite (défaut local server/data/energy.sqlite).
- `ENERGY_LEGACY_DIR` : chemin du **vrai** dossier JSON historique (national.json,
  regional.json obligatoires si configuré, progress.json facultatif).
- `ENERGY_SKIP_LEGACY=1` : initialiser sans importer, uniquement pour une
  base de test/une génération déjà migrée ; jamais pour la première migration
  d'une production existante.
- `INGEST_ENABLED=0` : désactive les synchronisations live et à la demande.
- `UPSTREAM_ENABLED=0` : interdit les appels externes via les adaptateurs.
- `HOST`, `PORT`, `RELEASE_SHA` : écoute et version du service.

SQLite emploie WAL, transactions et index. La clé de la mesure nationale est
l'instant UTC normalisé ; en région, le couple région/instant. Une répétition
identique ne crée pas de doublon ; une correction réécrit la mesure.
L'import initial a un marqueur transactionnel ; les fichiers JSON historiques
sont laissés intacts. Une valeur indispensable invalide ou un JSON corrompu
fait échouer l'import et le processus, sans supprimer ni tronquer les données.
Aucun nettoyage destructif automatique du stock historique.

Migration vérifiée **sur le dépôt public**, non sur le VPS : 8 831 nationales,
105 379 régionales (12 régions), 30/06/2026 18:15 UTC – 30/09/2026 17:45 UTC,
mêmes comptages après réouverture et empreintes SHA-256 des JSON identiques.
La base jetable pesait environ 92 MiB. Le VPS peut avoir accumulé des données
plus récentes depuis octobre. **Ne jamais écraser ses JSON par les snapshots
Git.** L'opérateur doit identifier le cwd PM2 réel, sauvegarder les fichiers
et utiliser la procédure de [livraison et rollback](../ops/README.md).

### Ingestion

Le service collecte la fenêtre récente (maximum 24 h par cycle) toutes les
15 minutes, avec recouvrement de six heures pour corrections rapides.
Chaque fenêtre est paginée en 100 enregistrements (tri stable), contrôlée
avant transaction ; timeout 8 secondes, deux retries transitoires avec
temporisation, et aucune synchronisation concurrente. La collecte nationale
et régionale sont indépendantes. Les trous antérieurs sont rattrapés en
fenêtres journalières bornées via les jeux consolidés, avec statut persistant
si une période n'est pas encore publiée. La dernière journée consolidée
est également revisité quotidiennement. RTE peut publier les consolidations
avec plusieurs semaines de retard ; au 30/12/2026 les observations consolidées
disponibles s'arrêtaient autour du 31/10/2026. Aucune lacune non couverte n'est
inventée ou déclarée complète. Les futurs correctifs historiques prolongés
nécessiteront une commande de réconciliation par période.

## Limites / suite recommandée

- Vérifier le pipeline sur la CI GitHub avec navigateur Chromium complet.
- Vérifier les logs et la base PM2 réellement en production, sauvegarder avant
  migration, puis faire une release manuellement autorisée (aucun déploiement
  effectué ici).
- Ajouter un monitoring d'âge des sources et couverture régionale, alertes
  sur erreur, tout en séparant les pannes du serveur et des fournisseurs.
- Étendre l'historique consolidé avec une tâche de réconciliation configurable.
- Isoler ou authentifier la progression citoyenne partagée ; préserver la
  progression historique pendant la transition.
- Décomposer le gros bundle frontend, rendre les panneaux détaillés paresseux,
  compléter la couverture mobile et l'accessibilité.
- Étudier les séries mensuelles régionales en précisant leur millésime (la
  source vérifiée se terminait en 2024), l'historique de stockage, eCorsicaWatt
  et le bilan gazier. Ne jamais présenter une donnée non vérifiée comme live.

## Contrôles de couverture et maturité des observations

Les observations RTE/ODRÉ sont au pas de 15 minutes en temps réel
([national](https://odre.opendatasoft.com/explore/dataset/eco2mix-national-tr/),
[régional](https://odre.opendatasoft.com/explore/dataset/eco2mix-regional-tr/))
et au pas de 30 minutes dans les jeux consolidés et définitifs
([national](https://odre.opendatasoft.com/explore/dataset/eco2mix-national-cons-def/),
[régional](https://odre.opendatasoft.com/explore/dataset/eco2mix-regional-cons-def/)).
Le jeu national en temps réel est rafraîchi tous les quarts d'heure ; le jeu régional est rafraîchi une fois par heure, malgré son pas natif de 15 minutes.
Dans le jeu national consolidé, seules les prévisions de consommation J et J−1
(`prevision_j`, `prevision_j1`) sont au quart d’heure. La couverture des observations
compte uniquement les mesures de consommation aux instants attendus.

Les métadonnées `sync` indiquent le jeu (`dataset`), la cadence (`cadenceMinutes`)
et les lacunes par région dans `coverage` (temps réel), `backfillCoverage`
(rattrapage) et `consolidation.coverage` (consolidation quotidienne).
Le dernier point publié borne le contrôle temps réel. L’âge reste un contrôle distinct.
Les deux traitements historiques utilisent la même grille UTC de 30 minutes.
Une fenêtre de rattrapage incomplète reste en attente. Un enregistrement définitif
conserve la priorité sur les révisions consolidées et temps réel.

L'audit du snapshot historique du dépôt a trouvé 593 observations régionales absentes par rapport à une grille théorique complète sur la période couverte ; ce chiffre n'est pas une mesure de la base réelle du VPS. Les anciennes lacunes doivent être réconciliées dès publication consolidée, sans interpoler ou fabriquer les quarts d'heure non fournis. Le rattrapage des anciennes fenêtres déjà importées au-delà de celles surveillées doit faire l'objet d'une réconciliation dédiée.

### Fraîcheur de l’intensité carbone de consommation et EcoWatt

L’intensité de consommation (gCO₂e/kWh, incluant les échanges via traçage des flux) et la part renouvelable de consommation (%) sont issues de [RTE/ODRÉ — part-enr-intensite-ges-conso-tr](https://odre.opendatasoft.com/explore/dataset/part-enr-intensite-ges-conso-tr/), Licence Ouverte 2.0. Publication horaire attendue H−4. Notre politique applicative de fraîcheur accepte une observation datée au plus de 6 heures ; ce seuil n’est pas un SLA de RTE. L’API donne `metadata.observedAt`, `fetchedAt`, `ageMinutes`, `status` et les raisons de dégradation indépendamment. Les valeurs anciennes sont exclusivement dans `historical`, jamais présentées en direct ; aucun remplissage par la production ou simulation. Les deux endpoints partagent une page validée et un cache unique. L’intensité de production `taux_co2` reste distincte.

[Widget officiel EcoWatt RTE/ADEME](https://www.monecowatt.fr/widget-ecowatt/) intégré via l’adresse officielle `https://www.monecowatt.fr/widget-home/` seulement après clic explicite. Le navigateur contacte alors le tiers ; aucun transfert anticipé par le composant, pas de lecture du contenu de l’iframe. Le lien officiel reste disponible. L’API ODRÉ `nouveau_signal_ecowatt` fournit un historique national à J−1, pas la prévision actuelle, qui nécessite l’API officielle RTE et une authentification OAuth. Pas de signal national attribué à la Corse.
