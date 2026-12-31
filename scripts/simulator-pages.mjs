// Render the four authored public guides from source-controlled text and the real model.
// Usage: node scripts/simulator-pages.mjs [--check]. No network or generated dates.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { makeAssetPlan } from '../src/utils/fourTwinModels.js';

const site='https://francejumeau.trauchessec.fr';
const date='2026-12-31';
const fmt=n=>n.toLocaleString('fr-FR',{maximumFractionDigits:2});
const rte='https://odre.opendatasoft.com/explore/dataset/eco2mix-national-tr/';
const consolidated='https://odre.opendatasoft.com/explore/dataset/eco2mix-national-cons-def/information/';
const pages=[
 {
  type:'hydro', path:'/simulateur-barrage-hydraulique.html', title:'Simulateur de barrage hydraulique : débit, réserve et puissance', description:'Comprendre la puissance d’un barrage, calculer les MW et MWh à partir de la hauteur et du débit, puis explorer un scénario hydraulique pédagogique.', name:'Barrage hydraulique',
  params:{volumeMm3:1,fillPercent:50,head:50,flow:80,inflow:10},
  intro:'Un barrage transforme l’énergie potentielle de l’eau en énergie mécanique puis électrique. La puissance dépend principalement du débit turbiné, de la hauteur de chute et du rendement. Mais une réserve limitée empêche de maintenir indéfiniment une puissance élevée. Le simulateur FranceJumeau relie ces paramètres à un bilan d’eau et calcule les moyennes de puissance par intervalle.',
  principle:'Le réservoir stocke un volume utilisable. L’eau traverse une turbine reliée à un alternateur, puis l’électricité est injectée dans le réseau. Dans ce modèle simplifié, la hauteur de chute est constante et le rendement global vaut 85 %. Une unité hydraulique réelle peut avoir une hauteur variable, des restrictions de débit et des obligations environnementales : ces contraintes ne sont pas représentées.',
  formula:'P [MW] = 1 000 × 9,81 × Q [m³/s] × H [m] × 0,85 / 1 000 000',
  formulaText:'Q désigne le débit réellement turbiné, non le débit maximal affiché. À chaque pas, le volume final vaut volume initial + apport entrant − volume turbiné − volume déversé. Le débit demandé est limité par l’eau disponible ; le déversement empêche le réservoir de dépasser sa capacité.',
  inputs:['Volume utilisable 1 million de m³ ; réserve initiale 50 %, soit 500 000 m³.','Hauteur 50 m ; débit maximal turbiné 80 m³/s ; apport continu 10 m³/s.','Horizon 24 h, pas 30 minutes ; rendement hypothétique fixe 85 %.'],
  example:({first,last,energy})=>`Au premier intervalle, ${fmt(first.inflowM3)} m³ arrivent, ${fmt(first.releaseM3)} m³ sont turbinés, et il reste ${fmt(first.volumeAfterM3)} m³. La puissance moyenne est de ${fmt(first.outputMW)} MW. La réserve finit par s’épuiser : l’installation ne produit alors que grâce à l’apport entrant (environ ${fmt(last.outputMW)} MW dans cet exercice). L’énergie totale calculée sur la journée est de ${fmt(energy)} MWh.`,
  experiment:'Diminuez le remplissage initial, augmentez le débit maximal ou réduisez les apports. Comparez l’instant où le réservoir devient vide et la courbe de puissance moyenne. Augmenter le débit peut déplacer la production vers le début de la journée sans créer d’eau ni augmenter la réserve. Essayez aussi une réserve pleine avec un apport supérieur au débit turbiné : le modèle comptabilise explicitement le déversement.',
  limits:'Le modèle n’est pas un simulateur de crue, d’exploitation de barrage, de débit écologique ou de pompage-turbinage. Il n’identifie aucun ouvrage et ne prédit pas la quantité d’électricité qu’un barrage réel pourrait produire demain. Les chiffres de l’exercice sont choisis pour expliquer une relation physique, pas extraits d’un site réel.',
  source:['DOE — fonctionnement de l’hydroélectricité','https://www.energy.gov/cmei/water/how-hydropower-works']
 },
 {
  type:'wind',path:'/simulateur-parc-eolien.html',title:'Simulateur de parc éolien : vitesse du vent, MW et MWh',description:'Comprendre pourquoi la puissance éolienne varie avec le vent, la courbe de puissance et les pertes, avec un calcul pédagogique pour un parc fictif.',name:'Parc éolien',
  params:{turbines:12,ratingMW:4,windSpeed:9,lossPercent:10},
  intro:'Une éolienne convertit l’énergie cinétique du vent en électricité grâce à son rotor et à sa génératrice. Sa puissance ne croît pas indéfiniment avec le vent : elle augmente entre le démarrage et le plateau nominal, puis devient nulle au-delà du seuil d’arrêt du modèle. FranceJumeau permet de voir comment cette courbe affecte un parc fictif et son énergie cumulée.',
  principle:'La puissance nominale d’un parc est le nombre de machines multiplié par leur puissance unitaire. Elle n’est pas la production effective. Le modèle utilise une vitesse de vent constante à hauteur de turbine, une courbe cubique générique et une réduction globale pour les pertes. Les seuils de 3, 12 et 25 m/s sont des hypothèses de l’application, pas les caractéristiques d’un fabricant.',
  formula:'P [MW] = N × P<sub>nom</sub> × f(v) × (1 − pertes/100)',
  formulaText:'Dans l’application, f(v) vaut zéro sous 3 m/s, puis (v³ − 3³)/(12³ − 3³) entre 3 et 12 m/s. La fraction vaut un entre 12 et 25 m/s et zéro à partir de 25 m/s. Cette approximation illustre le lien entre vent et puissance, sans prétendre modéliser l’aérodynamique d’une turbine réelle.',
  inputs:['12 turbines de 4 MW, soit 48 MW nominaux.','Vent hypothétique constant à 9 m/s, pertes globales 10 %.','24 heures simulées par pas de 30 minutes ; pas de prévision météorologique.'],
  example:({first,energy})=>`La fraction de puissance avant pertes est ${fmt(first.fraction*100)} %. Après la réduction de 10 %, le parc produit ${fmt(first.outputMW)} MW en moyenne à chaque intervalle. Si cette hypothèse stable dure 24 heures, le total est ${fmt(energy)} MWh. Ce résultat ne représente ni une prévision ni un facteur de charge annuel.`,
  experiment:'Comparez 2, 9, 12 et 25 m/s : vous verrez le démarrage, la montée, le plateau et l’arrêt dans la courbe fictive. Changez la taille du parc à vent et pertes fixes : la puissance varie proportionnellement dans ce modèle. Pour comparer une puissance sur un pas à une énergie journalière, multipliez les MW moyens par la durée en heures.',
  limits:'Le vent à 10 mètres fourni par un modèle météo national ne constitue pas un vent mesuré à hauteur de rotor. Le site, les sillages, la variabilité temporelle, la densité de l’air, les courbes constructeur et les indisponibilités réelles ne sont pas simulés. Le modèle ne permet pas de choisir un site, garantir une production ou conduire une machine.',
  source:['DOE — fonctionnement des éoliennes','https://www.energy.gov/cmei/systems/how-do-wind-turbines-work'],extra:['DOE — comportement générique par vent fort','https://www.energy.gov/cmei/wind/articles/how-do-wind-turbines-survive-severe-weather-and-storms']
 },
 {
  type:'nuclear',path:'/simulateur-centrale-nucleaire.html',title:'Simulateur nucléaire pédagogique : puissance et énergie',description:'Comprendre le rôle du nucléaire dans le mix et calculer la production d’une centrale moyenne fictive à partir d’une disponibilité hypothétique, sans modéliser un réacteur.',name:'Centrale nucléaire',
  params:{availabilityPercent:85},
  intro:'Une centrale nucléaire convertit de la chaleur en électricité grâce à une chaîne de conversion thermique et mécanique. FranceJumeau représente uniquement la puissance électrique agrégée d’une installation moyenne fictive, pour expliquer la différence entre capacité nominale et production. Il ne simule ni la physique d’un réacteur ni les conditions d’exploitation d’un site.',
  principle:'Le modèle a une capacité nominale illustrative de 3,5 GW. Cette échelle correspond à un ordre de grandeur obtenu avec les 63 GW de capacité nucléaire installée en France au 31 décembre 2025 indiqués par RTE et les 18 sites de production présentés par EDF (63 ÷ 18 = 3,5). C’est une moyenne arithmétique, non une centrale identifiable, et non une mesure de capacité actuelle.',
  formula:'P [MW] = 3 500 × fraction de disponibilité hypothétique',
  formulaText:'La disponibilité est ici une fraction abstraite comprise entre 0 et 100 % : dans l’exercice, elle multiplie la capacité électrique nominale. Il ne s’agit pas d’un taux de disponibilité déduit des réacteurs du parc, ni d’une consigne de production. Une installation réelle a des contraintes de sûreté, de maintenance et d’exploitation qui ne sont pas calculées ici.',
  inputs:['Capacité électrique de référence 3 500 MW, installation moyenne fictive.','Disponibilité illustrative 85 %, constante sur tout l’exercice.','Horizon de 24 h en intervalles de 30 minutes, sans modélisation de réacteur.'],
  example:({first,energy})=>`Avec cette hypothèse, la puissance moyenne est ${fmt(first.outputMW)} MW. L’énergie sur 24 heures si cette fraction reste constante est de ${fmt(energy)} MWh, soit ${fmt(energy/1000)} GWh. Ce calcul compare une puissance avec une durée ; il ne décrit pas la production d’un site français particulier.`,
  experiment:'Comparez les fractions hypothétiques de 50 %, 85 % et 100 %. Observez la différence entre capacité nominale inchangée et énergie calculée. Le but est de comprendre comment un ajout fictif contribue au bilan national. Les mesures de la filière nucléaire sur la carte sont indépendantes de ce scénario, et leur horodatage demeure indispensable.',
  limits:'La scène est un schéma conceptuel de conversion d’énergie. Aucune procédure, aucun réglage, état opérationnel ou caractéristique de sûreté d’un réacteur n’est représenté. Les chiffres ne servent ni au dimensionnement, ni à l’exploitation, ni à prévoir les indisponibilités du parc. Il n’existe aucune commande réelle.',
  source:['EDF — fonctionnement et parc nucléaire','https://www.edf.fr/groupe-edf/comprendre/production/nucleaire/fonctionnement-centrale-nucleaire'],extra:['RTE — Futurs énergétiques, point d’étape, capacités au 31/12/2025','https://assets.rte-france.com/prod/public/2026-12/2026-12-02-dossier-fe-point-etape.pdf#page=44']
 },
 {
  type:'solar',path:'/simulateur-champ-photovoltaique.html',title:'Simulateur photovoltaïque : surface, irradiance et production',description:'Calculer les MW et MWh d’un champ photovoltaïque fictif : surface des panneaux, rayonnement, rendement, température, limitation de l’onduleur et cycle jour/nuit.',name:'Champ solaire photovoltaïque',uiName:'Champ solaire',
  params:{areaHa:10,efficiencyPercent:20,irradiance:1000,sunriseHour:6,sunsetHour:18,cellTemperature:35,inverterRatioPercent:50},
  intro:'Un panneau photovoltaïque transforme une partie du rayonnement solaire reçu en courant continu. L’onduleur le convertit en courant alternatif et impose une puissance maximale. FranceJumeau montre comment la surface de modules, le rendement, le cycle du soleil, la température de cellule et le dimensionnement abstrait de l’onduleur modifient une production hypothétique.',
  principle:'La surface est celle des panneaux, pas la superficie totale du terrain : dix hectares de panneaux représentent 100 000 m² de modules. Le modèle utilise une courbe diurne sinusoïdale, nulle en dehors des heures de lever et coucher choisies en UTC. La température de cellule reste constante. Le coefficient de température illustratif est −0,4 % par degré au-dessus de 25 °C ; les pertes agrégées valent 4 %.',
  formula:'P<sub>DC</sub> [MW] = surface [m²] × G [W/m²] × rendement × max(0, 1 − 0,004 × (T − 25)) / 1 000 000',
  formulaText:'G est l’irradiance (éclairement énergétique en W/m²), à distinguer de l’irradiation, énergie reçue par unité de surface sur une durée (Wh/m²). Le réglage « Irradiation dans le plan » du simulateur désigne ici l’irradiance maximale. G varie selon l’enveloppe diurne choisie. P_AC est le minimum entre 96 % de P_DC et la capacité nominale AC de l’onduleur. L’application intègre analytiquement cette courbe après écrêtage, puis affiche la moyenne sur chaque pas. Additionner les moyennes multipliées par leurs durées évite de perdre la production d’un court intervalle de soleil.',
  inputs:['10 ha de modules, rendement nominal 20 %, irradiance maximale hypothétique 1 000 W/m².','Température de cellule 35 °C ; lever à 06:00 UTC, coucher à 18:00 UTC.','Onduleur de capacité AC égale à 50 % du nominal DC ; 24 h, pas 30 min.'],
  example:({plan,noon,energy})=>`La capacité nominale DC est ${fmt(noon.ratingDC)} MW et le plafond AC ${fmt(plan.asset.ratedMW)} MW. Entre 12:00 et 12:30 UTC, l’onduleur limite la puissance moyenne à ${fmt(noon.outputMW)} MW. La nuit vaut zéro dans l’exercice ; l’énergie cumulée calculée sur les 24 heures est de ${fmt(energy)} MWh. Cette moyenne n’est pas une prévision météo ou un rendement annuel.`,
  experiment:'Comparez une température de cellule de 25 °C à 35 °C à surface et rayonnement fixes. Puis réduisez le plafond AC et observez l’écrêtage autour du pic diurne. Un panneau peut recevoir beaucoup de lumière sans que l’onduleur laisse augmenter la puissance AC. Modifiez le coucher du soleil pour observer l’effet de la durée d’ensoleillement sur les MWh.',
  limits:'La courbe de soleil ne calcule pas la latitude, l’orientation, l’inclinaison, les nuages, les ombrages ni le productible météorologique réel. Le modèle ne constitue ni une étude photovoltaïque, ni une garantie de production, ni un calcul de rentabilité. L’irradiance réelle doit être mesurée ou issue d’une source météo appropriée ; l’irradiation sur une période s’en déduit par intégration.',
  source:['Sandia PVPMC — modèle photovoltaïque PVWatts','https://pvpmc.sandia.gov/modeling-guide/2-dc-module-iv/point-value-models/pvwatts/']
 }
];
const link=(text,url)=>`<a href="${url}">${text}</a>`;
function render(p){
  // The timestamp deliberately anchors an illustrative UTC day, not the date of an observation.
  const plan=makeAssetPlan(p.type,p.params,48,30,'2026-12-31T00:00:00Z');
  const first=plan.frames[0],last=plan.frames.at(-1),noon=plan.frames[24];
  const energy=plan.frames.reduce((total,frame)=>total+frame.outputMW*.5,0);
  return `<!doctype html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${p.title} | FranceJumeau</title>
  <meta name="description" content="${p.description}" />
  <link rel="canonical" href="${site}${p.path}" />
  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
  <link rel="stylesheet" href="/editorial.css" />
  <meta property="og:type" content="article" />
  <meta property="og:locale" content="fr_FR" />
  <meta property="og:site_name" content="FranceJumeau" />
  <meta property="og:title" content="${p.title}" />
  <meta property="og:description" content="${p.description}" />
  <meta property="og:url" content="${site}${p.path}" />
  <meta property="og:image" content="${site}/social-preview.jpg" />
  <meta property="og:image:alt" content="Identité visuelle de FranceJumeau : éclair sur une carte stylisée" />
</head>
<body>
  <a class="skip" href="#contenu">Aller au contenu</a>
  <header>${link('FranceJumeau','/')}<nav aria-label="Navigation principale">${link('Guide de l’électricité','/comprendre-electricite-en-france.html')}</nav></header>
  <main id="contenu">
    <article>
      <p class="eyebrow">Jumeaux énergétiques · scénario pédagogique</p>
      <h1>${p.title}</h1>
      <p class="intro">${p.intro}</p>
      <p><strong>En bref :</strong> les MW mesurent une puissance, les MWh une énergie sur une durée. Une puissance moyenne de 10 MW pendant 30 minutes correspond à 5 MWh.</p>
      <section aria-labelledby="fonctionnement"><h2 id="fonctionnement">Comment fonctionne cette filière ?</h2><p>${p.principle}</p></section>
      <section aria-labelledby="calcul"><h2 id="calcul">Comment calculer la puissance et l’énergie ?</h2><p><strong>${p.formula}</strong></p><p>${p.formulaText}</p></section>
      <section aria-labelledby="exemple"><h2 id="exemple">Exemple reproductible : 24 heures simulées</h2><p>Paramètres fictifs saisis dans le jumeau, calculés directement avec le moteur du site. Il ne s’agit pas d’observations.</p><ul>${p.inputs.map(x=>`<li>${x}</li>`).join('')}</ul><p>${p.example({plan,first,last,noon,energy})}</p><p>La puissance affichée est une moyenne du pas. Les énergies du modèle sont calculées en additionnant les puissances moyennes multipliées par la durée.</p></section>
      <section aria-labelledby="essayer"><h2 id="essayer">Quoi tester dans le jumeau interactif ?</h2><p>Ouvrez la carte FranceJumeau et choisissez Jumeaux, puis « ${p.uiName??p.name} ». Si l’accès direct n’est pas affiché, sélectionnez Simulation puis « Jumeaux énergétiques · Scenario Lab » (sur mobile, Outils). Pour reproduire cet exemple, choisissez la démonstration hypothétique et les paramètres indiqués ci-dessus.</p><p>${p.experiment}</p><p>${link('Ouvrir FranceJumeau', '/')} · ${link('Lire la production par filière','/production-electricite-france.html')}</p></section>
      <section aria-labelledby="limites"><h2 id="limites">Simulation, observation et prévision : ne pas les confondre</h2><p>${p.limits}</p><p>Dans le Scenario Lab, une référence historique reprend les observations RTE/ODRÉ à leurs instants exacts. Une donnée absente reste indisponible ; une référence échantillonnée n’est pas une mesure intégrée exacte. L’installation hypothétique s’ajoute au bilan national : un déficit de ce bilan ne signifie pas une coupure ni une instruction de dispatch.</p></section>
      <section id="sources" aria-labelledby="titre-sources"><h2 id="titre-sources">Sources et méthode</h2><p>Exemple calculé par FranceJumeau ; les sources ci-dessous expliquent les principes et les données de référence. Les paramètres du modèle sont explicitement illustratifs. Dossier rédigé le <time datetime="${date}">31 décembre 2026</time>.</p><ul><li>${link(...p.source)}</li>${p.extra?`<li>${link(...p.extra)}</li>`:''}<li>${link('RTE/ODRÉ — éCO2mix national en temps réel',rte)}</li><li>${link('RTE/ODRÉ — données nationales consolidées et définitives',consolidated)}</li></ul></section>
      <a class="action" href="/">Explorer la carte FranceJumeau</a>
      <nav class="related" aria-labelledby="autres"><h2 id="autres">Comparer les quatre jumeaux</h2><ul>${pages.filter(x=>x.type!==p.type).map(x=>`<li>${link(x.name,x.path)}</li>`).join('')}<li>${link('Tous les dossiers énergie','/comprendre-electricite-en-france.html')}</li><li>${link('Mix électrique français','/mix-electrique-france.html')}</li></ul></nav>
    </article>
  </main>
  <footer>FranceJumeau — projet pédagogique de Xavier Trauchessec.</footer>
</body>
</html>
`;
}
for(const p of pages){
  const file=fileURLToPath(new URL('../public'+p.path,import.meta.url));
  const html=render(p);
  if(process.argv.includes('--check')){
    if(readFileSync(file,'utf8').replace(/\r\n/g,'\n')!==html)throw new Error('Dossier généré obsolète : '+p.path);
  }else writeFileSync(file,html,'utf8');
}
console.log('Quatre dossiers de simulation '+(process.argv.includes('--check')?'vérifiés.':'générés.'));