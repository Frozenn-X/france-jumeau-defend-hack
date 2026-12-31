# Calculs énergétiques, narration et simulation

## Mesures et unités

Le périmètre des données nationales RTE est la France métropolitaine continentale, hors Corse (système EDF SEI distinct). Les valeurs de puissance sont en MW ; l'énergie consommée sur une période s'exprime en MWh et nécessite une intégration temporelle, pas une simple conversion de libellé.

La production brute des filières est `nucléaire + éolien + solaire + hydraulique + gaz + fioul + charbon + bioénergies`. Les sous-filières ne sont pas additionnées une seconde fois. Une composante absente invalide le total ; un zéro numérique réel reste zéro. La production renouvelable primaire est une **estimation** : éolien + solaire + hydraulique hors turbinage STEP + biomasse + biogaz + 50 % déchets (convention explicite, non une mesure officielle de consommation). La part se calcule sur la production totale ; la part ENR de consommation est publiée séparément par ODRÉ `part_enr_conso` et porte son propre horodatage. L'intensité carbone directe de production RTE `taux_co2` ne doit pas être confondue avec l'intensité de consommation ni avec une estimation ACV régionale.

Les échanges physiques `ech_physiques` sont positifs à l'import et négatifs à l'export. Le total des programmes commerciaux `ech_comm_*` est **distinct**. Le contrôle de puissance utilise les conventions signées RTE :

```text
résidu [MW] = production brute + échanges physiques + pompage
              + charge batteries + décharge batteries − consommation
```

La consommation RTE inclut les pertes électriques réseau, non ajoutées une seconde fois. Le résidu mesure le déséquilibre apparent (notamment arrondis et écarts de mesure), pas un pronostic de coupure. Exemple extrait du 30/09/2026 à 19:45 CEST (17:45 UTC) : 48 395 MW produits, 49 793 MW consommés, +1 404 MW physiques, −6 MW charge batteries ; résidu **0 MW**, tandis que la somme commerciale est +2 848 MW.

## Référence UTC et contrat HTTP

`GET /api/energy/snapshot?at=2026-09-30T12:00:00Z` lit les deux tables SQLite dans une transaction de lecture. `at` est obligatoire pour cette route et dans le corps JSON de `POST /api/simulate`. Format accepté `AAAA-MM-JJTHH:mm:ss[.SSS]Z` ou avec un décalage explicite `±HH:mm` (encoder le signe + en `%2B` dans l’URL). Les fractions ont de un à trois chiffres. Les dates impossibles, les heures locales sans fuseau et les références absentes donnent HTTP 400. La comparaison porte sur la milliseconde UTC exacte.

- HTTP 200 si la mesure nationale existe. `at` et `observedAt` sont normalisés en UTC. `data.national` contient la mesure et `data.regional` les observations présentes, indexées par code INSEE. `sources` indique les familles de données RTE/ODRÉ. `status.national` vaut `available` et `status.regional` vaut `complete`, `partial` ou `missing` selon la couverture des 12 régions continentales.
- `data.nationalHistory` contient les mesures nationales de l’intervalle UTC `[at − 24 h, at[`, de la plus récente à la plus ancienne. La borne basse est incluse et la mesure à `at` figure séparément dans `data.national`. Le récit et les corrélations météo utilisent ces données de la même transaction. Si l’historique manque, seule la mesure à `at` est utilisée. Le catalogue des 100 dernières mesures sert au curseur et au suivi du direct.
- Chaque région absente figure dans `missing` avec la raison `no_observation_at_instant`. La Corse (94) relève de l’observatoire EDF SEI. HTTP 404 si le national manque, avec `status.national: "missing"`, `observedAt: null`, `data.national: null` et `data.nationalHistory: []`. Les éventuelles lignes régionales restent limitées à l’instant demandé.
- `POST /api/simulate` accepte par exemple `{"at":"2026-09-30T12:00:00Z","windDelta":-20,"activeRegions":["11"]}`. Les paramètres facultatifs sont `windDelta`, `solarDelta` (−100 à 100 %), `tempDelta` (−15 à 15 °C), `activeRegions` et `importOverrides`. Une option invalide donne HTTP 400. HTTP 422 renvoie `at`, `simulationStatus: "unavailable"` et `error` si la référence manque ou si le modèle refuse le calcul. Les deltas sont réservés au succès HTTP 200, avec `at`, `original`, `simulated`, `deltas` et `record`. Les trois objets de métriques contiennent `eolien`, `solaire`, `consommation`, `imports` (solde physique) et `co2`. Les deltas valent simulé moins original, ou `null` si une valeur manque.

Le direct suit la dernière mesure nationale. Une sélection historique conserve son instant UTC même hors de la fenêtre du curseur. Une prévision expirée reste sélectionnée et devient indisponible. Les prévisions portent uniquement sur la consommation. Les données carbone de consommation courantes sont réservées au direct. L’entrée en simulation arrête la lecture automatique de la chronologie. La sortie rétablit le direct. Le scénario conserve en mémoire les observations et la météo de son ouverture. Une variation de température exige une température agrégée à ±45 minutes de la référence. Une nouvelle lecture du même instant peut refléter une consolidation RTE.

## Moteur partagé

`src/utils/energyModel.js` est le seul moteur de simulation utilisé par le tableau de bord et `POST /api/simulate`. Il prend une mesure de référence, les variations éolien/solaire/température, régions sélectionnées et perturbations commerciales, ainsi que les capacités annuelles datées et la météo alignée. Il ne modifie jamais la mesure d'origine. Une donnée absente, une sélection régionale désynchronisée ou une météo absente pour un écart thermique donnent un résultat indisponible avec explication.

- Variations éolien/solaire en puissance, bornées par les capacités connues ou la puissance déjà observée (pas de hausse supposée sans capacité disponible).
- Thermosensibilité continue illustrative : chauffage 2 400 MW/°C sous 15°C, refroidissement 800 MW/°C au-dessus de 25°C. Delta obtenu en soustrayant la sensibilité de référence à la sensibilité de la température modifiée. Valeurs modélisées, pas des prévisions.
- Compense déficit par thermique dans les bornes, surplus par réduction thermique, marge de pompage STEP (hypothèse de puissance 4,3 GW, pompage actif déduit) et écrêtage borné à la production disponible. Le résidu de référence est conservé. Déficit/surplus non compensé est explicite.
- Carbone de simulation ancré sur la production et son intensité RTE observées ; variation d'émissions directes fossiles estimée par facteurs de filière puis division par la production simulée. Pas de valeur par défaut arbitraire, pas de plafond artificiel ; ce n'est pas le modèle RTE officiel de prévision carbone.
- Perturbation commerciale hypothétique reportée sur le solde physique estimé, pas une simulation de transit des lignes ni capacité transfrontalière disponible. La carte et ses flux cartographiques restent les observations, signalées comme telles pendant le scénario.
- État simulation réinitialisé à la sortie, le narrateur utilise exactement le snapshot affiché (ou son statut indisponible). Les scénarios sont **inspirés** d'événements historiques : aucun rejeu historique n'est revendiqué.

La simulation est instantanée, sans modèle dynamique de fréquence, énergie stockable MWh, rampes, indisponibilité des centrales ni optimisation des échanges. Le prix réel n'est pas disponible ; l'illustration du merit order est entièrement fictive. Il ne s'agit ni d'un outil de décision réseau ni d'un signal EcoWatt.

## Narrateur et météo

Le graphique météo interroge `GET /api/weather/history?at=<instant ISO>` pour la fenêtre UTC `[at − 24 h, at]`. Le connecteur Open-Meteo Forecast API demande les deux dates UTC correspondantes, découpe les heures retournées à la fenêtre et expose `requested.expectedHours` / `requested.receivedHours`. Le cache est indexé par ces dates, et une fenêtre hors des 92 jours de données passées offertes par ce fournisseur est explicitement indisponible. Les analyses ne basculent pas sur la météo du jour si l'historique manque ; l'interface indique les points alignés et une couverture partielle.

La lecture automatique de la chronologie s'arrête sur une donnée définitivement indisponible (404 ou prévision expirée), ne reprend pas au rafraîchissement sans action et reste suspendue pendant le chargement d'un point.

Les textes découlent du record sélectionné, de l'observation précédente datée pour les variations (aucune variation calculée à partir d'une simple part du mix), et des données météo seulement si elles sont alignées. La météo Open-Meteo est un modèle, agrégé sur des points représentatifs des 12 régions continentales (Corse distincte) ; ce n'est pas une moyenne nationale exacte pondérée par population ou production. Une corrélation observée ne démontre pas une causalité ; pas d'irradiation inventée ni de prix de marché déduit du mix.

## Tests

`npm test` inclut des scénarios déterministes, conservation du bilan, signe physique, zéro/null, origine des données, limites de stockage, API/UI et un contrôle indépendant sur 8 831 snapshots historiques × cinq conditions = 44 155 cas numériques. Les valeurs d'origine incohérentes ne sont pas corrigées arbitrairement : les sous-filières incohérentes sont signalées. La CI navigateur vérifie la sortie d'un scénario et la restauration des chiffres physiques.

Sources : [RTE production](https://www.rte-france.com/donnees-publications/eco2mix-donnees-temps-reel/production-electricite-par-filiere), [consommation](https://www.rte-france.com/donnees-publications/eco2mix-donnees-temps-reel/consommation-france), [CO₂ produit](https://www.rte-france.com/donnees-publications/eco2mix-donnees-temps-reel/emissions-co2-par-kwh-produit-france), [CO₂ et ENR consommation](https://odre.opendatasoft.com/explore/dataset/part-enr-intensite-ges-conso-tr/), [RTE flexibilités 2024](https://analysesetdonnees.rte-france.com/bilan-electrique-2024/flexibilites), [parc production](https://odre.opendatasoft.com/explore/dataset/parc-prod-par-filiere/), [Open-Meteo](https://open-meteo.com/en/docs).
