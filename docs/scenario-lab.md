# Scenario Lab — moteur V1

Ce moteur de simulation énergétique pédagogique sur 24 ou 48 h est indépendant de l'interface, de la base de données et de tout service réseau. Il ne pilote pas de moyen de production et ne représente ni les flux sur des lignes, ni un optimum de dispatch, ni la sécurité du réseau, ni un risque de coupure. Il complète le scénario instantané existant sans le modifier.

## Contrat stable `scenario-lab/1`

Importer `simulateScenarioLab` et `scenarioBaselineSampleFromRte` depuis `src/utils/scenarioLab.js`. L'appel est pur, synchrone et déterministe. Aucun état de l'entrée n'est modifié.

```js
import { scenarioBaselineSampleFromRte, simulateScenarioLab } from './src/utils/scenarioLab.js';

// A frozen historical window with the native data cadence. Missing slots are
// explicitly represented, e.g. { at: expectedUtc }, never filled with zero.
const samples = nativeRteRows.map(scenarioBaselineSampleFromRte);
const result = simulateScenarioLab({
  baseline: {
    kind: 'observed',
    source: 'RTE/ODRE eco2mix-national-cons-def',
    sourceRevision: 'frozen-snapshot-id',
    intervalRepresentation: 'sampled',
    stepMinutes: 30,
    horizonHours: 24,
    samples, // exactly 48 samples, including explicitly missing slots
  },
  scenario: {
    demandDeltaMW: 10,
    importsDeltaMW: 0,
    assets: [{ id: 'hypothetical-wind', ratedMW: 40, availableMW: 20 }],
    storage: {
      capacityMWh: 40, initialMWh: 20, maxChargeMW: 10, maxDischargeMW: 10,
      chargeEfficiency: 0.9, dischargeEfficiency: 0.9,
    },
  },
});
```

### Référence temporelle et provenance

- `kind`: `observed` (observations fournies), `forecast` (prévisions fournies) ou `hypothetical` (données d’exercice). L'appelant doit documenter et vérifier le type ; le moteur seul ne peut pas authentifier les données.
- `source`: libellé obligatoire. `sourceRevision`, `retrievedAt`: facultatifs. Pour `forecast`, `issuedAt`, `availableAt` et `asOf` sont obligatoires, avec `issuedAt <= availableAt <= asOf <= premier at`. L'heure d'initialisation d'un modèle n'est pas forcément son heure réelle de publication ; si cette dernière est inconnue, ne pas inventer une prévision disponible à la date d'origine.
- `stepMinutes`: 15 ou 30 ; `horizonHours`: 24 ou 48 ; 48 à 192 créneaux contigus. `at` UTC ISO avec `Z`, sans arrondi, ancré au quart d'heure ; un parcours de 30 min peut partir de `13:15Z`. Sortie normalisée avec millisecondes et fin exclusive `endAt`. Le nombre de créneaux est indépendant des changements d'heure civile. Pour une observation native de 30 min ne pas produire de prétendus points natifs de 15 min ; indiquer l'absence.
- `intervalRepresentation`: `average` (moyenne effectivement fournie sur l'intervalle) ou `sampled` (puissance échantillonnée au début du créneau, intégration par maintien constant *approximative*). Ne pas assimiler des MW instantanés à des MWh mesurés. Une prévision météorologique de rayonnement moyenné sur le passé doit être alignée sur sa fenêtre de validité par l'appelant, pas sur un point arbitraire.
- Champs normalisés MW par échantillon: `demandMW`, `productionMW` (hors décharge de batteries), `netImportsMW` (positif à l'import), `pumpingMW`, `batteryChargeMW`, `batteryDischargeMW` (ces trois derniers positifs). Omission ou `null` = non disponible. Valeurs invalides, hors bornes ou timestamps incohérents sont refusés ; aucun lissage ni remplissage automatique. Le convertisseur RTE utilise `productionMW` du modèle actuel, normalise les signes des soutirages et rejette une ligne de simulation ou un horodatage non explicite.

### Entrées de scénario

| Champ | Sens |
|---|---|
| `demandDeltaMW` | Variation additive, nombre ou profil de MW par créneau. Par défaut 0. La demande négative est bornée à 0, avec `demand-floor`. |
| `importsDeltaMW` | Variation additive MW du solde import/export ; défaut 0. Pas de redispatch implicite des autres pays. |
| `netImportLimitMW`, `netExportLimitMW` | Bornes optionnelles, positives, explicitement hypothétiques. Pas de limites physiques de réseau déduites. `import-limit` signalé si une borne agit. |
| `assets` | Jusqu'à 16 unités/additions simulées (`id` unique, `ratedMW`, `availableMW` scalaire ou profil). La puissance disponible est bornée à la puissance nominale. `null` = disponibilité inconnue, pas production nulle. |
| `maxRampMWPerHour`, `initialOutputMW` (actif) | Rampe générique optionnelle en MW/h, état initial obligatoire. La puissance disponible reste une limite dure même si une chute forcée enfreint la rampe (`availability-ramp-conflict`). Une disponibilité manquante rend l'état de rampe inconnu, pas un redémarrage inventé. Un plafond nul connu impose toutefois zéro (`forced-zero` et `ramp-state-unknown`), et permet de repartir de zéro au pas suivant. Il ne s'agit pas de caractéristiques opérationnelles d'une centrale réelle. |
| `storage` | Stockage générique supplémentaire : capacité/état initial en MWh, limites de charge/décharge en MW, rendements dans ]0,1]. Le mode `balance` (défaut) charge sur surplus, décharge sur déficit ; mode `schedule`: profil signé `dispatchMW`, positif décharge, négatif charge. Une seule direction par pas. |

Un profil a exactement le nombre de créneaux de la référence. Une entrée `null` représente une information indisponible. Les limites numériques du moteur (1e6 MW par champ; 1e7 MWh de stockage) bornent le calcul et ne représentent pas des limites techniques nationales. Les champs inconnus sont refusés pour éviter les fautes silencieuses. Une absence de commande de stockage signifie absence d'action supposée sur le modèle, signalée `storage-decision-missing` / `assumedNoAction`; le résultat de ce pas reste indisponible, la trajectoire suivante est conditionnelle à cette hypothèse.

### Calcul et lecture des résultats

RTE indique que la consommation inclut les pertes électriques, mais exclut le soutirage des STEP. On utilise donc les signes normalisés :

```
referenceResidual = production + imports + dischargeBattery
                  - demand - pumping - chargeBattery
scenarioResidualBeforeStorage = referenceResidual + assetOutput
                                + appliedImportsDelta - appliedDemandDelta
scenarioResidual = scenarioResidualBeforeStorage + dischargeNew - chargeNew
```

Le modèle n'efface pas un résidu de référence mesuré, n'ajoute pas les pertes de réseau deux fois et ne recompte pas les batteries/STEP déjà incluses dans l'observation. Une unité est une **addition fictive**. Le remplacement d'une centrale réelle requiert une série de référence effectivement connue et un contrat distinct. La production de l'actif est indépendante de la demande à moins que l'appelant fournisse explicitement un profil de production scénario.

Le stockage vérifie `E_next = E + chargeMW * dtHours * ηcharge - dischargeMW * dtHours / ηdischarge`. L'énergie reste entre 0 et la capacité, les pertes sont exposées. Le solde non absorbé reste un surplus ou un déficit **indicatif**, pas une assurance de capacité de secours. Ce choix glouton local n'est pas un algorithme d'optimisation du système.

Sortie : `modelVersion`, `modelType`, `baseline` (métadonnées figées), `steps` (`at`, `endAt`, `baseline`, `scenario`), `summary`. Chaque `scenario` contient les entrées appliquées, le solde avant/après stockage, `deltaResidualMW`, `assetGenerationMW`, `assets[{id,ratedMW,availableMW,outputMW,flags}]`, `storage` (charge/décharge/énergie avant-après/pertes/décision/flags) et ses propres `flags`.

`summary.baseline` et `summary.scenario` donnent `completeIntervals`, `totalIntervals`, `knownTotals` et `fullTotals` avec `residualMWh`, `deficitMWh`, `surplusMWh`. `knownTotals` porte uniquement sur les intervalles disponibles (null si aucun), `fullTotals` est null dès qu'un seul intervalle manque. Il ne faut jamais afficher un total partiel comme une journée exhaustive. `summary.scenario.stateConditional` signale une trajectoire dépendant d'une hypothèse de stockage sans action; `conditionalIntervals` compte les intervalles numériques inclus dans les totaux qui dépendent de cette hypothèse. L'interface doit afficher ces totaux comme conditionnels, non comme des mesures ou des résultats indépendants de l'hypothèse. `summary.assets` et `summary.assetGeneration` fournissent les MWh par actif et ensemble (`knownOutputMWh`, `fullOutputMWh`, `completeIntervals`, `totalIntervals`). `summary.storage` donne les flux et l'énergie finale du modèle, avec nombre de décisions indisponibles et `stateConditional` après une hypothèse sans action. Les états de stockage suivants exposent aussi ce drapeau.

## Suite D : quatre jumeaux pédagogiques visuels

Le moteur ne contient pas les quatre scènes ni leurs modèles physiques spécialisés. Ils fourniront des profils `availableMW` (ou les paramètres génériques de stockage). Les animations se nourriront des mêmes valeurs que les graphes. Vue commune : panneau de taille/météo/demande, scène isométrique ou coupe avec composants cliquables et flux, indicateurs MW/MWh/réserve/résidu avec légende, timeline UTC et référence/scénario, lecture/pause, réduction des mouvements et navigation clavier. Tous les paramètres fictifs sont identifiés, l'interface ne représente ni un accès à des systèmes physiques ni un site réel.

- **Barrage** : réservoir → eau → turbine → alternateur → réseau. Volume utile `V`, hauteur de chute `H`, débit `Q`, rendement `η` : `P [MW]=ρgQHη/1e6`; à chaque pas `Vnext=V+(inflow−Q−spill)dtSeconds`. Limiter le débit à l'eau disponible, ne pas créer d'eau ; excès explicite en déversement. Énergie utilisable calculée avec hauteur constante ou courbe de hauteur documentée. Une STEP est un module distinct du simple barrage.
- **Parc éolien** : vent → rotor/alternateur → transformation → réseau. `P=N×Prated×f(v)×disponibilité×(1−pertes)`, courbe générique bornée (zéro sous démarrage et en cas de vent excessif, plateau nominal). Hauteur de vent cohérente et courbe explicitement fictive ou documentée. La météo influence le profil, pas la provenance.
- **Centrale nucléaire moyenne fictive** : chaleur → vapeur → turbine → alternateur → réseau ; refroidissement conceptuel. RTE fin 2025 : 63 GW en France (incluant Flamanville 3); EDF : 57 réacteurs, 18 sites de production. Une installation moyenne pédagogique ≈3,5 GW nominal électrique (63/18), un réacteur moyen ≈1,1 GW. RTE 373 TWh en 2025 soit une utilisation annuelle du parc d'environ 67,6 % (pas une disponibilité instantanée). Modèle agrégé `Pnom×fraction disponible×fraction de production`; aucune représentation d'une installation identifiable, aucun réglage de réacteur, aucune inférence de seuils opérationnels. Le climat peut agir sur la demande ; un facteur environnemental agrégé est une hypothèse explicite, non une règle de sûreté.
- **Champ photovoltaïque** : surface de panneaux (distinguer surface au sol × couverture), soleil/angle/température → courant DC → onduleur AC → réseau. `Pdc=A×Gpoa×ηref×max(0,1+γ(Tcell−25))` en W; `Pac=min(Pinverter,Pdc×ηinv×(1−pertes))`. Température cellule estimée par un modèle annoncé ; pas de soleil → zéro si l'irradiance est connue, donnée manquante → inconnue. Pas de conversion d'une puissance crête en production garantie.

## Sources de référence (consultées le 31/12/2026)

- [RTE, Bilan électrique 2025, pp. 22–23](https://assets.rte-france.com/prod/public/2026-03/Bilan-electrique-2025-rapport-complet.pdf#page=23) : capacités et production annuelles.
- [EDF, fonctionnement d'une centrale nucléaire](https://www.edf.fr/groupe-edf/comprendre/production/nucleaire/fonctionnement-centrale-nucleaire) : sites producteurs et chaîne éducative générale.
- [RTE, consommation française](https://www.rte-france.com/donnees-publications/eco2mix-donnees-temps-reel/consommation-france) : pertes incluses, pompage exclu. [RTE, production par filière](https://www.rte-france.com/donnees-publications/eco2mix-donnees-temps-reel/production-electricite-par-filiere).
- [ODRÉ données consolidées et définitives](https://odre.opendatasoft.com/explore/dataset/eco2mix-national-cons-def/information/) et [temps réel](https://odre.opendatasoft.com/explore/dataset/eco2mix-national-tr/) : nature et cadence des données; conserver les sources et versions, ne pas inventer de vintage.
- [DOE, hydropower](https://www.energy.gov/cmei/water/how-hydropower-works) et [courbe éolienne](https://www.energy.gov/cmei/wind/articles/how-do-wind-turbines-survive-severe-weather-and-storms).
- [Sandia, PVWatts](https://pvpmc.sandia.gov/modeling-guide/2-dc-module-iv/point-value-models/pvwatts/) : modèle PV avec irradiation et température.
- [Open-Meteo Forecast](https://open-meteo.com/en/docs) et [Single Runs](https://open-meteo.com/en/docs/single-runs-api) : hauteur du vent, rayonnement rétro-moyenné, archive de prévisions (l'initialisation n'est pas forcément la publication). Les sources météo futures et leurs licences doivent être validées avant tout appel de production.

## Gate de validation

Tests déterministes du moteur : identité sans variation, signe RTE, absence de double comptage, 24/48h UTC y compris changement d'heure, référence prévisionnelle connue à l'origine, sources/valeurs invalides refusées, données manquantes visibles, borne puissance/rampe et conservation MWh/SOC, déficit non masqué et absence d'effet de bord. Aucun endpoint ni interface modifié dans ce PR fondation. Les tests de parcours utilisateur et les quatre scènes font partie de D; le workflow CI commun doit néanmoins passer pour garantir l'absence de régression de l'application actuelle.
