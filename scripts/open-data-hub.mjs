import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const path = '/donnees-api-methodologie.html';
const site = 'https://francejumeau.trauchessec.fr';
const date = '2026-12-31';
const title = 'Open Data Hub : données, API et méthodologie électrique';
const description = 'Catalogue des données RTE, ODRÉ, EDF SEI et Open-Meteo utilisées par FranceJumeau, API JSON, unités, licences, fraîcheur et validation des prévisions.';
const odre='https://odre.opendatasoft.com/explore/dataset/';
const catalog='https://odre.opendatasoft.com/api/explore/v2.1/catalog/datasets/';
const license='Licence Ouverte v2.0 (Etalab)';
const licenseUrl='https://www.etalab.gouv.fr/licence-ouverte-open-licence/';
function dataset(id,name,provider,usage,update,download=true) {
  return {id,name,provider,license,licenseUrl,source:odre+id+'/',metadata:catalog+id,download:download?odre+id+'/export/':null,usage,update};
}
const datasets=[
  dataset('eco2mix-national-tr','ÉCO2mix national temps réel','RTE','Puissance produite par filière, consommation, pompage, batteries, échanges, CO₂ produit et prévisions J/J-1 de demande. France métropolitaine continentale, MW sauf taux CO₂.','Observations provisoires de 15 min ; prévisions de demande à cadence fournie par RTE (15 min observées le 31/12/2026). Predictive Twin retient seulement les instants UTC natifs à 30 min.'),
  dataset('eco2mix-national-cons-def','ÉCO2mix national consolidé et définitif','RTE','Historique national révisable, remplacement d’une mesure provisoire au même instant selon sa nature.','Mesures consolidées natives de 30 min ; publication décalée, contrôle quotidien.'),
  dataset('eco2mix-regional-tr','ÉCO2mix régional temps réel','RTE','Production/consommation des 12 régions continentales en MW, sans Corse.','Observations provisoires de 15 min ; ingestion distincte du national.'),
  dataset('eco2mix-regional-cons-def','ÉCO2mix régional consolidé et définitif','RTE','Révisions et rattrapage des observations régionales.','Mesures consolidées natives de 30 min ; publication décalée.'),
  dataset('part-enr-intensite-ges-conso-tr','Part ENR et intensité GES de l’électricité consommée','RTE','Part ENR consommée (%) et intensité de consommation (gCO₂e/kWh), distinctes de la production.','Horaire, retard attendu H−4 ; seuil de fraîcheur 6 h. Cache 5 min.'),
  dataset('nouveau_signal_ecowatt','Signal EcoWatt historique','RTE','Signal national historique daté, jamais signal courant en l’absence d’accès officiel autorisé.','J−1 ; cache 30 min.'),
  dataset('registre-national-installation-production-stockage-electricite-agrege','Registre national des installations agrégées','RTE, Enedis, EDF SEI, ELD','Nombre d’installations et puissance installée par région/filière. Agrégation des installations en service, pas production mesurée.','Millésime fournisseur ; cache 24 h. Date de référence non fournie dans la réponse agrégée.'),
  dataset('eco2mix-metropoles-tr','Consommation des grandes métropoles','RTE','Consommation des métropoles (MW) pour leur contexte propre.','Horodatage fournisseur ; cache 5 min.'),
  dataset('parc-prod-par-filiere','Parc national annuel de production','RTE','Capacités annuelles par filière, référence des bornes du moteur de simulation.','Année du jeu, cache 24 h.'),
  dataset('postes-electriques-rte','Inventaire public cartographique','RTE','Couche cartographique de contexte, pas un état opérationnel ni des mesures en direct.','Millésime fournisseur ; cache 24 h. Pas de redistribution de coordonnées dans ce catalogue.',false),
  dataset('fc-tc-nationaux-mensuels-eolien-solaire','Facteurs de charge et couverture mensuels éolien/solaire','RTE','Indicateurs nationaux mensuels en %, avec mois publié explicite.','Mensuel ; cache 24 h.'),
  dataset('signal-ecogaz','Signal EcoGaz','NaTran, Teréga','Signal journalier du réseau gazier national, distinct d’EcoWatt.','Date du jour gazier ; cache 1 h.'),
  {id:'production-delectricite-par-filiere-en-temps-reel',name:'Mix électrique de Corse',provider:'EDF SEI',license,licenseUrl,source:'https://opendata-corse.edf.fr/datasets/production-delectricite-par-filiere-en-temps-reel',metadata:'https://opendata-corse.edf.fr/data-fair/api/v1/datasets/production-delectricite-par-filiere-en-temps-reel',download:null,usage:'Production par filière (MW), liaisons et stockage ; statut estimé ou communiqué. Système EDF SEI distinct du total continental, consommation absente.',update:'Horodatage fournisseur ; cache 5 min, fraîcheur 90 min.'},
  {id:'open-meteo-forecast',name:'Open-Meteo Forecast API',provider:'Open-Meteo',license:'CC BY 4.0 (données météo)',licenseUrl:'https://open-meteo.com/en/license',source:'https://open-meteo.com/en/docs',metadata:null,download:null,usage:'Courant par point : température 2 m (°C), vent 10 m (km/h), direction 10 m (degrés), nuages (%) et code météo. Horaire : température 2 m, vent 10 m et 100 m (km/h), rayonnement instantané (W/m²) et nuages. Le rayonnement horaire a son horodatage distinct. Points représentatifs régionaux, pas des capteurs ni une moyenne pondérée. Données normalisées, agrégées et filtrées par FranceJumeau.',update:'Cache 15 min ; historique sélectionné sur la fenêtre UTC des 24 dernières heures, dans la limite passée de 92 jours du connecteur. Conditions d’accès au service distinctes de la licence des données.'},
  {id:'natural-earth-ne50m',name:'Fond géographique 2D Natural Earth',provider:'Natural Earth',license:'Domaine public',licenseUrl:'https://www.naturalearthdata.com/about/terms-of-use/',source:'https://www.naturalearthdata.com/',metadata:null,download:'https://www.naturalearthdata.com/downloads/50m-cultural-vectors/',usage:'Contours géographiques de contexte, échelle 1:50 millions.',update:'Version embarquée, pas en temps réel.'},
  {id:'carto-dark-matter',name:'Fond de carte avancé Dark Matter',provider:'CARTO / OpenStreetMap',license:'Conditions d’utilisation du service CARTO ; données OSM ODbL',licenseUrl:'https://carto.com/legal/basemap-terms/',source:'https://carto.com/attribution/',metadata:null,download:null,usage:'Fond de contexte WebGL, pas un produit électrique. Crédit © OpenStreetMap contributors, © CARTO ; ne pas extraire ou redistribuer les tuiles.',update:'Service de fond cartographique externe.'},
  {id:'france-regions-geojson',name:'Contours régionaux embarqués',provider:'Fichier du projet ; provenance amont non confirmée',license:'Non confirmée pour redistribution indépendante',licenseUrl:null,source:null,metadata:null,download:null,usage:'Support de visualisation des régions (limites cartographiques simplifiées). La provenance originale du fichier reste à confirmer ; aucun nouveau téléchargement ni licence revendiquée.',update:'Fichier statique servi par le projet.'}
];
const exampleAt='2026-12-30T12:00:00Z';
const endpoints=[
  {path:'/api/health',example:'/api/health',description:'Santé du processus : status, commit, timestamp ; ne mesure pas la fraîcheur RTE.'},
  {path:'/api/ready',example:'/api/ready',description:'SQLite initialisée : ready (200) ou initializing (503).'},
  {path:'/api/data/status',example:'/api/data/status',description:'Fraîcheur nationale, par région, état de synchronisation, couverture et rattrapage. Une réponse HTTP 200 ne garantit pas une mesure récente.'},
  {path:'/api/energy/national',example:'/api/energy/national?limit=1',description:'Dernières mesures nationales, results + metadata. limit : 1–1000, défaut 100 ; pour les exports complets utiliser ODRÉ.'},
  {path:'/api/energy/regional',example:'/api/energy/regional',description:'Dernière mesure disponible par code INSEE régional ; les horodatages peuvent différer.'},
  {path:'/api/energy/snapshot',example:'/api/energy/snapshot?at='+exampleAt,description:'Snapshot national et régional strictement au même instant UTC ; nationalHistory sur [at−24 h, at[. at ISO avec fuseau obligatoire ; 400 invalide, 404 national absent, régions manquantes explicites.'},
  {path:'/api/energy/replay',example:'/api/energy/replay?at='+exampleAt+'&hours=24',description:'Historique natif sur fenêtre UTC 24 ou 48 h, points et comparaison J−1 exactement 24 h avant. Aucune interpolation. 400 si paramètre invalide.'},
  {path:'/api/energy/forecasts',example:'/api/energy/forecasts?limit=1',description:'Prévision officielle de consommation : une valeur consommation = prevision_j si disponible, sinon prevision_j1 ; forecastHorizon indique J ou J-1. Les champs source J/J−1 restent distincts, mais pas deux séries affichées. isForecast=true, forecastScope=consumption, metadata.fetchedAt. Pas de conversion de cadence dans cette route ; limit 1–100, défaut 96. Le modèle Predictive Twin retient uniquement les créneaux futurs exacts de 30 min.'},
  {path:'/api/energy/predictive',example:'/api/energy/predictive',description:'Projection locale demande/éolien/solaire sur 48 h (96 créneaux potentiels de 30 min), méthodes, validation, couverture et comparaison RTE séparée. status available / unavailable ; aucun calcul sur requête ne déclenche de rattrapage massif.'},
  {path:'/api/energy/carbon',example:'/api/energy/carbon?limit=1',description:'Intensité GES de consommation et part ENR ; results + metadata ; âge et source indépendants du CO₂ produit.'},
  {path:'/api/energy/ecowatt',example:'/api/energy/ecowatt',description:'Signal courant indisponible sur ce connecteur ; historique national séparé, jamais présenté comme signal de sécurité actuel.'},
  {path:'/api/energy/installations',example:'/api/energy/installations',description:'Agrégats région/filière : puissance installée capacityMW, nb_installations, date de récupération ; pas de millésime dans les agrégats.'},
  {path:'/api/energy/capacity',example:'/api/energy/capacity',description:'Capacités annuelles par filière, non assimilables à la production disponible instantanément.'},
  {path:'/api/energy/metropoles',example:null,description:'Consommations métropolitaines (MW), jeu de contexte daté. Original dans le catalogue.'},
  {path:'/api/energy/substations',example:null,description:'Inventaire cartographique public, sélection limitée. Aucun exemple détaillé ni export de coordonnées dans ce hub.'},
  {path:'/api/energy/observatory',example:'/api/energy/observatory',description:'Trois états indépendants : Corse, renouvelables mensuelles, EcoGaz. Chaque bloc peut être indisponible ou ancien.'},
  {path:'/api/weather/current',example:'/api/weather/current',description:'Météo de modèle par points régionaux et agrégat continental aligné si complet ; timestamp et provenance.'},
  {path:'/api/weather/history',example:'/api/weather/history?at='+exampleAt,description:'24 h UTC jusqu’à at, receivedHours / expectedHours, indisponibilité explicite hors fenêtre de 92 jours ; pas de substitution au jour courant.'},
  {path:'/api/geojson/france-regions',example:null,description:'GeoJSON des régions embarquées ; provenance amont du fichier à confirmer avant réutilisation indépendante.'},
  {path:'/api/narration',example:null,description:'Textes et corrélations dérivés des observations et de la météo, pas une source de mesures indépendante.'},
  {path:'/api/dashboard',example:null,description:'Agrégat de plusieurs services aux horodatages différents : ne pas traiter comme un snapshot synchrone.'}
].map(e=>({method:'GET',...e}));
const manifest={schemaVersion:1,documentationVersion:date,site,description:'Catalogue descriptif des sources et interfaces publiques ; pas un export des mesures, ni garantie de disponibilité.',datasets,endpoints};
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const href=(url,label)=>'<a href="'+esc(url)+'">'+esc(label)+'</a>';
const cards=datasets.map(d=>'<li class="data-card" data-dataset="'+esc(d.id)+'"><h3>'+esc(d.name)+'</h3><p><strong>'+esc(d.provider)+'</strong> · '+esc(d.id)+'</p><p>'+esc(d.usage)+'</p><p><strong>Mise à jour :</strong> '+esc(d.update)+'</p><p><strong>Droits :</strong> '+(d.licenseUrl?href(d.licenseUrl,d.license):esc(d.license))+'</p><p>'+[d.source&&href(d.source,'Fiche source'),d.metadata&&href(d.metadata,'Métadonnées API'),d.download&&href(d.download,'Export officiel')].filter(Boolean).join(' · ')+'</p></li>').join('\n');
const routes=endpoints.map(e=>'<li class="data-card" data-endpoint="'+esc(e.path)+'"><h3><code>GET '+esc(e.path)+'</code></h3><p>'+esc(e.description)+'</p>'+(e.example?'<p>'+href(e.example,'Ouvrir un exemple JSON')+'</p>':'')+'</li>').join('\n');
const html=`<!doctype html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title} | FranceJumeau</title>
  <meta name="description" content="${description}" />
  <link rel="canonical" href="${site}${path}" />
  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
  <link rel="stylesheet" href="/editorial.css" />
  <link rel="stylesheet" href="/open-data.css" />
  <meta property="og:type" content="article" />
  <meta property="og:locale" content="fr_FR" />
  <meta property="og:site_name" content="FranceJumeau" />
  <meta property="og:title" content="${title}" />
  <meta property="og:description" content="${description}" />
  <meta property="og:url" content="${site}${path}" />
  <meta property="og:image" content="${site}/social-preview.jpg" />
</head>
<body>
  <a class="skip" href="#contenu">Aller au contenu</a>
  <header><a href="/">FranceJumeau</a><nav aria-label="Navigation principale"><a href="/comprendre-electricite-en-france.html">Guide de l’électricité</a></nav></header>
  <main id="contenu"><article>
    <p class="eyebrow">FranceJumeau · Transparence des données</p>
    <h1>Open Data Hub : données, API et méthodologie</h1>
    <p class="intro">D’où viennent les chiffres de la carte ? Quels jeux publics télécharger ? Comment les mesures, les simulations et les prévisions sont-elles distinguées ? Ce catalogue documente le fonctionnement réellement déployé. Version documentaire : <time datetime="${date}">31 décembre 2026</time>.</p>
    <div class="hub-actions"><a class="action" href="/open-data-catalog.json" download>Télécharger le catalogue JSON</a><a href="/api/data/status">Vérifier la fraîcheur actuelle</a></div>
    <nav class="hub-nav" aria-label="Sommaire"><a href="#datasets">Jeux de données et licences</a><a href="#api">API publique</a><a href="#qualite">Qualité et historique</a><a href="#calculs">Calculs et unités</a><a href="#previsions">Prévisions et backtests</a><a href="#sources">Limites et références</a></nav>
    <section id="datasets"><h2>Sources et accès aux fichiers originaux</h2>
      <p>Les liens « Export officiel » ouvrent les pages du producteur, où CSV/JSON et métadonnées peuvent être obtenus selon ses conditions. Le catalogue JSON téléchargeable liste les sources, licences et points d’entrée ; il n’inclut pas les mesures en vrac. Pour des historiques longs, privilégiez les exports du producteur plutôt que des appels répétés à ce site. Les licences ODRÉ et EDF SEI indiquées ont été vérifiées sur les métadonnées officielles le 31/12/2026.</p>
      <ul class="data-list">${cards}</ul>
      <p>Lors d’une réutilisation, mentionnez le producteur, le jeu et la date de mise à jour ou d’observation disponible. Pour Open-Meteo, indiquez la source, la licence CC BY 4.0 et les transformations réalisées. Les conditions d’accès gratuit à son API sont distinctes : <a href="https://open-meteo.com/en/pricing">offres et conditions du service</a>. Le présent catalogue n’accorde aucune licence sur les fonds CARTO ni sur les contours de provenance non confirmée.</p>
    </section>
    <section id="api"><h2>API publique : contrat de lecture JSON</h2>
      <p>Base : <code>${site}</code>. Les routes listées ci-dessous sont des lectures GET utilisées par l’application, sans promesse de SLA ni d’interface versionnée pour des traitements massifs. Un appel de synchronisation peut être déclenché si le catalogue local est vide. En cas de panne source, les services peuvent retourner une observation ancienne datée, une erreur HTTP ou un état indisponible. Respectez les limitations du producteur ; pas de contournement de cache, pas de balayage automatique. Aucune clé privée, donnée utilisateur, route de progression ou action d’écriture ne figure dans ce catalogue.</p>
      <ul class="data-list">${routes}</ul>
      <h3>Exemples minimaux de réponse</h3>
      <p>Fragments de réponses réellement consultées le 31/12/2026, réduits à quelques champs. Ils ne sont ni un flux actuel ni une garantie de présence permanente.</p>
      <p><code>GET /api/energy/national?limit=1</code></p>
      <pre><code>{
  "results": [{
    "date_heure": "2026-12-31T16:15:00+01:00",
    "consommation": 59569,
    "eolien": 17499,
    "ech_physiques": -12833,
    "nature": "Données temps réel"
  }],
  "metadata": {
    "observedAt": "2026-12-31T16:15:00+01:00",
    "ageMinutes": 25,
    "status": "fresh"
  }
}</code></pre>
      <p><code>GET /api/energy/snapshot?at=2026-12-30T12:00:00Z</code></p>
      <pre><code>{
  "at": "2026-12-30T12:00:00.000Z",
  "observedAt": "2026-12-30T12:00:00.000Z",
  "status": {"national":"available","regional":"complete"},
  "sources": {"national":"RTE/ODRÉ éCO2mix national",
              "regional":"RTE/ODRÉ éCO2mix régional"}
}</code></pre>
      <p>Le snapshot complet contient aussi <code>data.national</code>, <code>data.regional</code>, <code>data.nationalHistory</code> et <code>missing</code>. La milliseconde UTC doit correspondre exactement ; une chaîne avec décalage explicite est acceptée (encoder le signe + en %2B). L’exemple de replay de la même fenêtre 24 h comportait 97 points natifs, bornes incluses. Une fenêtre peut en contenir moins sans que les trous soient comblés.</p>
      <p>Exemple exécutable sans clé : <code>curl 'https://francejumeau.trauchessec.fr/api/energy/national?limit=1'</code>. Pour l’état actuel de chaque source, consulter les horodatages retournés, pas la date de cette documentation.</p>
    </section>
    <section id="qualite"><h2>Qualité, historique et provenance</h2>
      <ul>
        <li><strong>Ingestion :</strong> chargement national et régional séparé au démarrage puis toutes les 15 minutes après chaque cycle ; fenêtre récente de 24 h maximum, recouvrement de six heures, pagination bornée. SQLite déduplique l’instant UTC (plus code régional pour une région). La nature plus consolidée peut remplacer une observation provisoire ; le stockage ne conserve pas tous les anciens millésimes.</li>
        <li><strong>Rattrapage :</strong> fenêtres quotidiennes bornées depuis les jeux consolidés, retard éventuel indiqué ; observations à 30 min natives, aucun faux quart d’heure. La fraîcheur nationale est évaluée à 90 min, celle de chaque région à 120 min. Le statut global « ready » vérifie seulement la base.</li>
        <li><strong>Synchronisation :</strong> le national et les 12 régions ne sont pas forcément publiés au même instant. Dans une vue exacte, une région sans observation à la date sélectionnée est absente, même si sa dernière mesure est récente. La Corse reste distincte. Un zéro mesuré n’est pas une valeur manquante (null).</li>
        <li><strong>Rejeu :</strong> sélection stable d’une fenêtre 24/48 h, dates UTC, comparaison J−1 exacte et pas de reconstitution de l’information publiée à l’époque. Une révision identifiée invalide la comparaison jusqu’au rechargement. Source fine et date de publication peuvent rester inconnues.</li>
        <li><strong>Couverture prédictive :</strong> contrôles des 84 derniers jours de créneaux natifs à 30 min. Le scan examine au plus deux jours UTC complets par cycle, des plus récents aux anciens, et ne crée pas de points manquants. Les jours restant à examiner ne sont pas des jours de données absents ; la métrique coverage compte séparément les créneaux effectivement utilisables.</li>
      </ul>
      <p>Exemple de diagnostic au 31/12/2026 vers 15:32 UTC : 4 029 créneaux disponibles sur 4 032 (84 jours du modèle), alors que le rattrapage signalait encore 74 jours à examiner. La couverture change avec le temps. Pour la couverture de collecte et la consolidation, utilisez <a href="/api/data/status">/api/data/status</a> ; pour les projections actuelles et le diagnostic rétrospectif, <a href="/api/energy/predictive">/api/energy/predictive</a>.</p>
    </section>
    <section id="calculs"><h2>Calculs et unités</h2>
      <p>MW et GW mesurent une puissance ; MWh et GWh une énergie sur un intervalle. E [MWh] = somme des puissances moyennes [MW] × durée [h]. Un point à 100 MW maintenu 30 minutes vaut 50 MWh ; une donnée absente ne contribue pas comme zéro et le total incomplet doit rester identifié.</p>
      <p>Le total de production additionne nucléaire, éolien, solaire, hydraulique, gaz, fioul, charbon, bioénergies, sans additionner une deuxième fois les sous-filières. La part renouvelable primaire affichée est une estimation : éolien + solaire + hydraulique hors turbinage STEP + biomasse + biogaz + 50 % déchets, divisés par la production totale. Le taux renouvelable de consommation publié par RTE est un autre indicateur horodaté.</p>
      <p>Convention RTE : <code>ech_physiques</code> et programmes commerciaux positifs à l’import, négatifs à l’export. Le bilan de puissance apparent utilise production brute + échanges physiques + pompage + charge batteries + décharge batteries − consommation. Les pertes réseau étant incluses dans la consommation RTE, elles ne sont pas ajoutées une seconde fois. Aucun flux physique bilatéral n’est déduit des programmes commerciaux. Le résidu n’est pas un pronostic de coupure.</p>
      <p>Le registre agrège la somme des puissances installées en service (kW → MW) et la somme du nombre d’installations, non le nombre de lignes. La capacité installée ne représente ni l’énergie annuelle ni la production instantanée. Le CO₂ direct produit et le GES de consommation (incluant les échanges) ont des périmètres et dates distincts ; les estimations régionales et de simulation ne sont pas des mesures RTE officielles.</p>
      <p>La météo est un modèle, pas des mesures de capteurs : points régionaux, température à 2 m et vent courant à 10 m ; les séries horaires contiennent aussi le vent à 100 m et le rayonnement instantané, lequel conserve son horodatage horaire distinct. Agrégat arithmétique non pondéré si les séries sont complètes et alignées. Le vent à 100 m reste un modèle de point, pas une mesure de rotor. Une corrélation avec la demande ne prouve aucune causalité. Le moteur de simulation instantané modifie uniquement un scénario de référence en mémoire ; un résultat indisponible reste explicite. Le Scenario Lab cumule des apports hypothétiques sur des pas natifs 15 ou 30 min, selon l’historique, ou sur une démonstration hypothétique. Les quatre <a href="/comprendre-electricite-en-france.html#simulateurs">méthodes pédagogiques</a> documentent leurs formules et hypothèses. Pas de pilotage d’installations, fréquence dynamique ou garantie de sécurité réseau.</p>
    </section>
    <section id="previsions"><h2>Prévisions et protocole de backtest</h2>
      <p>Predictive Twin calcule 48 h sur 96 créneaux UTC de 30 minutes à partir de la dernière mesure de consommation éligible. Les trois séries sont la demande, le vent et le solaire. Les références statistiques utilisent seulement des mesures antérieures ou égales à l’origine : persistance du dernier niveau, dernier créneau quotidien UTC disponible, médianes de créneaux quotidiens ou hebdomadaires. Aucune météo future observée n’est utilisée. Pas de persistance solaire nocturne comme modèle de déploiement.</p>
      <ol>
        <li>Trois fenêtres chronologiques contiguës de 14 jours, distinctes : sélection, calibration des résidus, test final. Tous les instants cibles restent dans leur fenêtre.</li>
        <li>Origines quotidiennes à l’heure UTC de l’ancre, au moins 8 origines et 80 % des cibles par bande 0–24 h et 24–48 h. Comparaison sur les mêmes paires, erreur absolue moyenne MAE [MW] = somme des erreurs absolues / nombre de paires.</li>
        <li>Résidus de calibration pour quantiles empiriques P10/P50/P90. Si le test final est moins bon qu’une référence simple, candidat rejeté et référence brute affichée séparément, sans intervalle. Le quantile affiché exige une couverture de test d’au moins 70 % et des échantillons suffisants ; ce seuil n’est pas une garantie probabiliste.</li>
        <li>Les origines 48 h successives se chevauchent : 1 152 paires origine-cible ne signifient pas 1 152 instants indépendants. Rapporter origines, paires, instants distincts, couverture historique et créneaux de prévision réellement disponibles.</li>
      </ol>
      <p>Test rétrospectif réel au 31/12/2026, ancre 15:00 UTC, 12 origines × 96 = 1 152 paires, 624 instants distincts : demande MAE candidat 3 460 MW contre référence quotidienne 3 352 MW ; éolien 5 122 contre persistance 3 810 MW ; solaire 271 contre référence quotidienne 262 MW. Les trois candidats étaient rejetés, et les références affichées sans intervalle. Ce n’est pas une prédiction d’exactitude future.</p>
      <p>La comparaison RTE officielle ne porte que sur la consommation, récupérée avec sa propre date ; l’heure d’émission d’origine n’est pas connue. Dans ce diagnostic, 48/96 créneaux RTE étaient disponibles (pas de prolongement inventé), contre 96/96 pour les références locales. La route officielle est bornée à 96 lignes par défaut ; le 31/12/2026 la source retournait des quarts d’heure, donc le sous-échantillonnage exact à 30 min ne transforme pas ces lignes en 48 h de prévisions officielles. Les mesures révisées ne sont pas des vintages de publication archivés, donc l’évaluation est rétrospective sur les données conservées aujourd’hui, pas un backtest des anciennes prévisions officielles. La météo n’est pas encore couplée au modèle prédictif ; les recherches météo ne sont pas des résultats validés en production.</p>
    </section>
    <section id="sources"><h2>Références, limites et réutilisation</h2>
      <ul>
        <li><a href="https://odre.opendatasoft.com/">ODRÉ : portail des données ouvertes énergie</a> et <a href="https://www.rte-france.com/donnees-publications/eco2mix-donnees-temps-reel">RTE éCO2mix</a> ; licences de chaque jeu dans le catalogue.</li>
        <li><a href="https://opendata-corse.edf.fr/">EDF SEI Corse</a> ; <a href="https://open-meteo.com/en/docs">documentation Open-Meteo</a> et <a href="https://open-meteo.com/en/license">licence des données météorologiques</a>.</li>
        <li><a href="https://www.etalab.gouv.fr/licence-ouverte-open-licence/">Licence Ouverte Etalab</a>, <a href="https://www.openstreetmap.org/copyright">licence et attribution OSM</a>, <a href="https://www.naturalearthdata.com/about/terms-of-use/">Natural Earth</a> et <a href="https://carto.com/legal/basemap-terms/">conditions CARTO</a>.</li>
        <li><a href="https://github.com/Frozenn-X/france-jumeau-defend-hack/tree/7aac50a064a6c97a52ad8d1fe7a6d11c3bcb4586/docs">Documentation technique du code de référence</a> : DATA, ENERGY-MODEL, TIME-MACHINE, predictive-twin-v1, scenario-lab et four-interactive-twins.</li>
      </ul>
      <p>Les indicateurs dépendent des publications et de leur qualité. Le site n’est pas un outil de conduite, un conseil d’investissement ou une source officielle d’alerte réseau. Le prix réel de marché n’est pas collecté. La présence d’une fiche ne signifie pas que chaque source est disponible à tout instant ni que les données peuvent être redistribuées hors de leurs licences.</p>
    </section>
    <a class="action" href="/">Explorer la carte FranceJumeau</a>
  </article></main>
  <footer><a href="/comprendre-electricite-en-france.html">Guide de l’électricité</a> · FranceJumeau</footer>
</body>
</html>
`;
const root=new URL('../public/',import.meta.url);
for(const [name,content] of [[path.slice(1),html],['open-data-catalog.json',JSON.stringify(manifest,null,2)+'\n']]){
  const target=fileURLToPath(new URL(name,root));
  if(process.argv.includes('--check')){
    if(readFileSync(target,'utf8').replaceAll('\r\n','\n')!==content)throw new Error('Données documentaires hors synchronisation : '+name);
  } else writeFileSync(target,content);
}
console.log('Open Data Hub : catalogue et page cohérents.');