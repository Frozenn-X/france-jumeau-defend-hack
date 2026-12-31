# FranceJumeau — choix d’affichage mobile et cartes (lot UX)

## Décisions
- Desktop multi-panneaux conservé, avec menu Panneaux pour masquer/restaurer Analyse, Flux/région et Indicateurs indépendamment; préférences locales. WebGL avancé reste le choix par défaut, perspective inclinée avec contrôles natifs. 2D volontaire sans WebGL possible partout ; retour de secours seulement si WebGL/contexte, tuiles ou téléchargement échouent.
- Navigation mobile par vues au choix : Vue d’ensemble (KPI + carte compacte), Carte, Indicateurs, Analyse, Flux, Chronologie, Outils. Une vue à la fois, panneau réductible et fermable. Vue et mode carte mémorisés localement, pas d'inscription ni d'écriture sur serveur. Les composants et leurs données restent montés ; pas de perte de sélection/scénario quand le panneau est réduit.
- Carte 2D : voisinage géographique Natural Earth et 5 groupes de programmes commerciaux RTE (`ech_comm_angleterre`, `espagne`, `italie`, `suisse`, `allemagne_belgique`), avec signe, sens et valeur observés. Zéro ≠ mesure absente ; pas de flèche dans ces cas. Solde physique national `ech_physiques` distinct, sans attribution par pays. Les petits pays sans série RTE dédiée ne reçoivent aucun flux inventé. Snapshot temporel exact et simulations restent visuellement identifiées par le tableau de bord.

## Source cartographique
Natural Earth Admin 0 Countries 1:50m v5.1.1, domaine public ([licence](https://www.naturalearthdata.com/about/terms-of-use/)). Source originale : https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.1/geojson/ne_50m_admin_0_countries.geojson SHA256 `3E458FC036AD0A66411F2C1E6CAC49C5D7BFB81CB1123BC513B22511A2B7FDEB`. Sous-ensemble local des 13 pays ouest-européens (GBR, IRL, ESP, PRT, ITA, CHE, DEU, BEL, NLD, LUX, AUT, AND, MCO), propriétés conservées code/nom, géométrie inchangée. Aucun appel de tuiles requis en 2D ; tel fond simplifié n’est pas destiné à une délimitation administrative précise.

## Correctifs de revue
- Première ouverture mobile d’une vue non cartographique : WebGL est différé. Une carte déjà ouverte reste montée pour conserver sa position; animation et écouteurs de flux sont suspendus hors carte, et la carte est redimensionnée au retour. Réduire/Fermer restitue le focus au dock.
- Les marqueurs 3D présentent aussi le montant, zéro ou absence, et ouvrent le détail au clic/toucher ou clavier; popup et horodatage sont dérivés de la même observation à chaque rendu.
