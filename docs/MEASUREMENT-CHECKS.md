# Vérifications des unités régionales et des capacités

- Source [registre national RTE/ODRÉ](https://odre.opendatasoft.com/explore/dataset/registre-national-installation-production-stockage-electricite-agrege/).
  Le champ `puismaxinstallee` exprime une puissance maximale installée en **kW**.
  Le serveur conserve `puissance_totale` en kW pour compatibilité historique et fournit
  `capacityMW = puissance_totale / 1000` et `capacityUnit = MW`.
  Un arrondi d'affichage n'intervient qu'après conversion.
- Les agrégats par région et filière sont ordonnés et parcourus jusqu'à une page
  de moins de 100 groupes. Le `total_count` du résultat groupé peut être
  propre à la page ; il n'est pas utilisé comme condition d'arrêt. Le serveur
  renvoie le nombre de groupes complets et refuse les doublons/erreurs de pages.
- Vérification directe le 30 décembre 2026 : 126 groupes (100+26), dont sept
  PACA. Normandie nucléaire : 12 260 000 kW = 12 260 MW, neuf installations.
- Source nationale [parc par filière RTE](https://odre.opendatasoft.com/explore/dataset/parc-prod-par-filiere/).
  Les capacités annuelles sont des MW ; les valeurs affichées indiquent
  désormais l'année source. L'hydraulique est affiché en total (25 746,69 MW
  dans le parc 2025) sans sous-capacités inventées. Le ratio de puissance
  instantanée sur capacité installée n'est pas le facteur de charge mensuel.
- Source [éCO2mix régional RTE](https://odre.opendatasoft.com/explore/dataset/eco2mix-regional-tr/).
  La production est la somme des six filières renseignées. Observation
  Normandie du 30/12/2026 à 07:45 CET : 32 + 7 179 + 1 719 + 0 + 13 + 59
  = 9 002 MW, consommation 2 868 MW, solde physique -6 134 MW.
  Les champs absents/ND/null sont indisponibles, jamais automatiquement nuls.
  Le solde physique se lit depuis `ech_physiques`, négatif pour un export,
  positif pour un import, et n'est pas redérivé par soustraction.
- L'estimation carbone régionale demeure une approximation de production ACV
  illustrative (facteurs simplifiés non certifiés), distincte des mesures
  d'émissions directes nationales. Les capacités des centrales individuelles
  sont des repères statiques indicatifs ; le statut réel n'est pas disponible
  et aucun état de panne pseudo-aléatoire n'est présenté.
- Source prévision [éCO2mix national](https://odre.opendatasoft.com/explore/dataset/eco2mix-national-tr/).
  La requête accepte J ou J−1, choisit J en priorité et expose
  `forecastHorizon`. La prévision de consommation ne produit pas de mix ni de
  facteur d'utilisation des centrales.

Les tests du registre, des mesures strictes et des panneaux couvrent la
pagination, les valeurs nulles et réelles nulles au sens de 0 MW, la
conversion de sous-MW, le calcul régional et l'ouverture des détails.
