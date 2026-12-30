# Sources de données publiques de FranceJumeau

La liste des flux intégrés, des dates et des limitations est tenue à jour dans [docs/DATA.md](docs/DATA.md). Aucun abonnement ou jeton API payant n'est nécessaire.

## Intégrées

- [éCO2mix national temps réel](https://odre.opendatasoft.com/explore/dataset/eco2mix-national-tr/) : consommation, production, détail des filières (dont hydraulique), échanges physiques et commerciaux distincts, stockage, intensité de CO₂ de production et prévisions officielles de **consommation** J/J−1.
- [éCO2mix national consolidé et définitif](https://odre.opendatasoft.com/explore/dataset/eco2mix-national-cons-def/) : historique et prévisions historiques ; données mesurées à distinguer des prévisions. Le pas est de 15 minutes pour les observations récentes.
- [éCO2mix régional temps réel](https://odre.opendatasoft.com/explore/dataset/eco2mix-regional-tr/) et [consolidé](https://odre.opendatasoft.com/explore/dataset/eco2mix-regional-cons-def/) : 12 régions continentales ; 15 minutes pour le temps réel, 30 minutes pour le consolidé.
- [Intensité et part ENR de consommation](https://odre.opendatasoft.com/explore/dataset/part-enr-intensite-ges-conso-tr/) : indicateurs de consommation avec leur propre horodatage, non interchangeables avec la production.
- [Registre des installations](https://odre.opendatasoft.com/explore/dataset/registre-national-installation-production-stockage-electricite-agrege/) : puissance maximale installée en **kW**, conversion vers MW pour l'affichage.
- EcoWatt historique, EDF Corse, EcoGaz et bilan renouvelable mensuel : cf. contrat et portée dans [docs/DATA.md](docs/DATA.md).

## Non intégrées / limites

- Les identifiants `frequence-reseau-temps-reel` et `eco2mix-national-consommation-realisee-previsions` ne sont pas valides sur ODRÉ ; ne pas requêter. Les prévisions officielles existantes sont les colonnes `prevision_j` et `prevision_j1` d'éCO2mix.
- Les indisponibilités réelles par centrale (RTE REMIT), la fréquence réseau, les prix de gros et la transparence européenne ENTSO-E ne sont pas disponibles ici via une API libre sans jeton et sans restriction de redistribution vérifiée. Aucune valeur simulée ne remplace une observation officielle absente.
- Le prix indicatif calculé par heuristique n'est pas le prix spot observé et ne constitue pas un signal de marché fiable.
- Une carte de production/consommation régionale n'est pas une carte de flux aux frontières. La Corse est un système séparé du périmètre RTE continental.
