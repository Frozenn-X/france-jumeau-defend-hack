# Jumeaux énergétiques — Scenario Lab V1

Entrée : mode Simulation → Jumeaux énergétiques. Quatre vues pédagogiques isométriques, paramètres et chronologie partagés. La scène et les indicateurs utilisent les sorties du moteur `scenarioLab/1` ; la vue n'est ni un plan d'installation réelle ni un outil de conduite. Aucune commande externe.

## Références, provenance et limites

- L'ancre nationale UTC sélectionnée et le lot d'observations sont figés à l'ouverture. Une action explicite peut charger un historique plus large depuis le catalogue national SQLite existant. Les mesures postérieures à l'ancre ne participent jamais au scénario.
- Fenêtre 24/48 h, borne de fin exclusive ; pour un historique mixte consolidé/temps réel, grille commune 30 min, fin alignée sur sa borne UTC et affichée à côté de l'ancre originale. Une source temps réel seule conserve sa cadence 15 min même si les quarts intermédiaires sont absents. Une cadence inférée est explicitement étiquetée. Seules les mesures à l'instant exact sont utilisées. Lacunes inconnues, aucune interpolation ni somme intégrale en présence de lacunes ; les MW sont des échantillons, leur intégration est une approximation.
- La démonstration hypothétique nécessite un choix explicite : demande et production de référence constantes, 45 GW, échanges et stockage nuls. Aucun chiffre n'est présenté comme mesure. Le modèle d'installation reste hypothétique même quand la référence nationale est observée.
- Le scénario ajoute l'installation hypothétique à la production du système, sans remplacer une installation réelle. Les valeurs de demande sont modifiables ; l'écart de bilan ne représente ni risque de coupure ni ordre de dispatch. Le contexte météo Open-Meteo agrégé, lorsqu'il est exactement aligné, est affiché comme contexte non utilisé dans les calculs. Aucun vent national à 10 m n'est pris pour le vent du parc à hauteur de moyeu. Pas de météo future reconstruite. Intégration de séries météo/prévision conformes à leurs publications à prévoir avec Predictive Twin.

## Modèles génériques

| Filière | Hypothèses et calculs |
|---|---|
| Hydraulique | Volume utilisable, remplissage, chute constante, débit max et entrant. Conservation : Vfin = Vdébut + entrant − turbiné − déversé. Puissance : ρgQHη, rendement illustratif 85 %. Aucun pompage ni détail d'installation. |
| Éolien | Taille, puissance unitaire, vent hypothétique, pertes. Courbe illustrative cubique normalisée entre 3 et 12 m/s, plateau nominal puis arrêt à 25 m/s. Pas une courbe constructeur. |
| Nucléaire | Centrale moyenne agrégée ~3,5 GW (63 GW de capacité France, RTE 2025, divisée par 18 sites productifs, EDF). Disponibilité hypothétique entre 0 et 100 %. Pas de paramètres de réacteur, circuit d'installation, procédure, contrôle réel ni inférence de disponibilité. |
| Solaire | Surface des modules (non surface cadastrale), rendement STC, pic d'irradiation dans le plan, heures de lever/coucher UTC choisies, température cellule, onduleur. Enveloppe diurne sinusoïdale hypothétique, zéro la nuit ; dérating −0,4 %/°C illustratif, perte agrégée 4 %, puissance AC écrêtée par l'onduleur. |

Sources : [RTE bilan électrique 2025](https://assets.rte-france.com/prod/public/2026-03/Bilan-electrique-2025-rapport-complet.pdf), [EDF fonctionnement et parc](https://www.edf.fr/groupe-edf/comprendre/production/nucleaire/fonctionnement-centrale-nucleaire), [DOE hydro](https://www.energy.gov/cmei/water/how-hydropower-works), [DOE vent](https://www.energy.gov/cmei/wind/articles/how-do-wind-turbines-survive-severe-weather-and-storms), [Sandia PVWatts](https://pvpmc.sandia.gov/modeling-guide/2-dc-module-iv/point-value-models/pvwatts/), [ODRÉ observations](https://odre.opendatasoft.com/explore/dataset/eco2mix-national-cons-def/information/).

## Vérification

Les puissances simulées sont des moyennes de pas ; le solaire intègre analytiquement les sinusoïdes après écrêtage AC, indépendamment de la cadence 15/30 min. Les références observées restent des échantillons, leur intégration est approximative.

Tests purs : réservoir à sec, conservation de l'eau, seuil et limite vent, nuit solaire, écrêtage et échauffement, disponibilité moyenne nucléaire, fenêtre UTC/lacunes et grille commune. Tests de composants : démo explicite, quatre modèles/commandes, pas 48 h et explications interactives. Tests Playwright : navigation réelle depuis le mode Simulation, ouverture, quatre scènes, zéro production = aucun flux animé, contrôle au clavier et fermeture avec restitution du focus, vue mobile compacte et panneaux repliables indépendants. Aucun stockage de scénarios de l'utilisateur ni écriture réseau.
