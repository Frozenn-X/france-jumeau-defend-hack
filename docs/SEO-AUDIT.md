# Audit SEO FranceJumeau — 30 décembre 2026

Site : https://francejumeau.trauchessec.fr/ (production publique inspectée, pas la PR). Cet audit est une proposition, pas une modification de production. Les résultats d'une recherche Web ponctuelle ne constituent pas une mesure de position Google ni une preuve d'absence d'indexation. Seul Google Search Console (propriété du site) permettra de confirmer l'indexation et les impressions Google.

## Recherches observées

| Requête | Résultats/intentions observés | Stratégie |
|---|---|---|
| `FranceJumeau`, URL exacte, `site:francejumeau.trauchessec.fr` | Site propre non retrouvé dans l'échantillon. Palmarès officiel du hackathon et LinkedIn ressortent. | Priorité indexation et notoriété de marque. |
| `carte énergie de la France` | Intentions mixtes : cartes d'infrastructures, cours scolaires, électricité/gaz, cartes générales. | Page carte orientée électricité plus pédagogique. Préciser périmètre et vocabulaire. |
| `énergie en France` | Contenu généraliste et sites publics (SDES, gouvernement, encyclopédies). | Article de référence expliquant énergie totale vs électricité, renvoi vers la carte. Mot-clé beaucoup plus concurrentiel. |
| `carte interactive électricité France production consommation temps réel régions` | Outils RTE et données publiques, tableaux spécialisés. | Cible principale : exploration des régions, données datées, comparaisons, méthodologie. |

Concurrents et références : [RTE éCO2mix](https://www.rte-france.com/donnees-publications/eco2mix-donnees-temps-reel), [RTE données régionales](https://www.rte-france.com/donnees-publications/eco2mix-donnees-temps-reel/donnees-regionales), [Agence ORE](https://www.agenceore.fr/datavisualisation/production-elec-par-territoire), [Ampère Media carte de l'énergie](https://amperemedia.fr/explorer/carte-energie/). Le [palmarès officiel Defend Hack 2](https://anisayari.com/fr/blog/defend-hack-2-gagnants-hackathon-energie) contient un lien vers l'ancien domaine redirigé.

## Mesures et contrôles

- Accueil et guide HTML : HTTP 200 ; `lang=fr`, title, description, canonical, Open Graph, robots, sitemap (2 URLs) présents. Balise de vérification Google présente (ne prouve pas l'indexation).
- Ancien domaine `hackaton-energie.trauchessec.fr` redirige définitivement en un saut vers le domaine canonique ; HTTP redirige vers HTTPS. Préserver ces redirections.
- `/page-inexistante-test-seo` retourne 200 avec l'accueil SPA : risque de soft 404 et duplication ; servir 404 pour les chemins inconnus (sans casser les routes/API/assets).
- L'accueil initial contient un H1 descriptif et deux paragraphes, mais `createRoot` remplace le DOM ; sur le rendu React le H1 est seulement le nom du produit. Le contenu textuel utile doit être visible après exécution JS aussi.
- JavaScript principal **production** 1 632 790 octets, sans `Content-Encoding` malgré demande gzip/br ; durée observée 8,71 s lors d'un GET (réseau/proxy compris, non assimilable à Core Web Vitals). Build initial de la PR 1,897 Mo brut/558 Ko gzip théorique. HTML compressé, image sociale ~483 Ko, cache assets un an. Mesurer de nouveau après release ; éviter de confondre poids brut, transfert et performance utilisateur.
- PageSpeed API : HTTP 429 (pas de mesure CWV). UA Googlebot reçoit 200 sans noindex ; ce n'est pas une simulation de Googlebot ni une garantie d'indexation.
- Portfolio public inspecté : aucun lien FranceJumeau observé. Ajouter un vrai lien éditorial et un cas d'étude quand le portfolio sera actualisé.

## P0 — corrections et mesure

1. Utiliser Search Console : inspecter URL canonique et guide, statut d'indexation, canonical choisi par Google, sitemap, rendu et erreurs. Après une publication vérifiée, demander l'indexation une fois. Suivre clics/impressions/CTR et positions moyennes (France, mobile/desktop) sur 28 et 90 jours, par requête et par page.
2. Configurer vrai statut 404 pour routes inexistantes ; vérifier redirections et exclusion des chemins non indexables sans bloquer les assets nécessaires au rendu.
3. Title proposé : **Carte de l’électricité en France en temps réel | FranceJumeau**. H1 rendu : **Carte de l’électricité en France** ; intro visible et datée, préciser périmètre France continentale + Corse séparée et fréquence des sources, pas de promesse de temps réel absolu. Description : « Explorez la production, la consommation, le mix électrique et le CO₂ par région. Carte interactive fondée sur les données RTE, avec date et sources. »
4. Gzip/Brotli pour JS/CSS/JSON (niveau et charge CPU à mesurer), cache HTML court, assets nommés par hash immuables, chargement différé MapLibre et panneaux experts. Mesurer LCP, INP, CLS au 75e percentile (cibles Google LCP ≤2,5 s, INP ≤200 ms, CLS ≤0,1). Ne pas prétendre avoir atteint ces résultats avant mesure terrain.

## P1 — contenu qui répond aux recherches

Créer des pages HTML pré-rendues ou SSR avec contenu réellement distinct, source, date et données accessibles sans JS. Liens HTML crawlables, canonical propre, sitemap mis à jour. Pas de pages massives générées pour chaque mot-clé.

| Page | Requêtes principales |
|---|---|
| `/` | carte électricité France, carte énergie France (préciser électricité) |
| `/production-electricite-france/` | production d'électricité France aujourd'hui |
| `/consommation-electricite-france/` | consommation électrique France temps réel |
| `/mix-electrique-france/` | mix électrique France, nucléaire/renouvelables |
| `/intensite-carbone-electricite-france/` | émissions CO₂ électricité France |
| `/regions/` + fiches originales | production/consommation par région, comparaison territoriale |
| `/methodologie/` | source, formule, unités, périmètres, lacunes, distinction mesures/prévisions/simulations |
| `/a-propos/` | FranceJumeau, hackathon, auteur, GitHub |

## P2 — autorité et amélioration continue

- Lien portfolio/README (texte descriptif et étude de cas), conserver le lien du palmarès ; envisager une réutilisation référencée sur data.gouv.fr après accord utilisateur et vérification des conditions de publication.
- Mettre en avant l'originalité : carte interactive réellement accessible, pédagogie sourcée, comparaison régionale, observatoire de disponibilité ; la robustesse métier est un avantage SEO et produit.
- Prioriser les requêtes longues et de marque avant de vouloir battre les institutions sur « énergie en France ». Pas de garantie de rang, pas d'achat de liens, pas de bourrage de mots-clés.

Documentation primaire : [SEO JavaScript](https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics), [Exploration et indexation FAQ](https://developers.google.com/search/help/crawling-index-faq), [Core Web Vitals](https://developers.google.com/search/docs/appearance/core-web-vitals).

## Mise en œuvre P0 — 30 décembre 2026

- Métadonnées de l’accueil et titre Open Graph mis à jour ; un H1 descriptif
  et la même information essentielle sont visibles avec et sans JavaScript.
  La date de la dernière mesure nationale et la distinction continent/Corse
  restent visibles dans React ; aucune date de mesure n'est inventée.
- MapLibre et les panneaux avancés sont chargés en modules séparés. Si le
  téléchargement de la carte échoue, la carte 2D locale reste utilisable.
  Le script SEO impose un budget de 750 ko brut / 260 ko gzip pour le
  JavaScript d'entrée (le total transféré, worker et ressources cartographiques
  compris, est différent et doit être mesuré).
- Routes inconnues : le preview Vite est en mode multipage, avec 404 pour les
  routes et ressources inconnues ; un document 404 non indexable est fourni.
  Le statut HTTP, la compression et le cache doivent être vérifiés au niveau
  du vhost Nginx réel et après déploiement.
- Search Console : navigateur non connecté au compte Google propriétaire.
  L'inspection propriété/URL, la soumission du sitemap et la demande
  d'indexation restent à effectuer après une publication validée. Ne pas
  soumettre avant que les statuts HTTP publics et le canonical soient corrects.
