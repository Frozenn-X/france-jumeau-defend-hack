# Santé publique de FranceJumeau

Le job `external-health` vérifie la disponibilité publique depuis un runner hébergé par GitHub, indépendant du VPS.
Il complète le contrôle local par systemd et peut détecter une indisponibilité complète du serveur.
La décision relative aux sauvegardes locales reste inchangée. Aucun réglage du VPS n'est modifié.

## Critères de disponibilité

Chaque tentative interroge en parallèle trois chemins fixes sur `https://francejumeau.trauchessec.fr`.

| Chemin | Réponse exigée |
|---|---|
| `/api/health` | HTTP 200, objet JSON, `status === "ok"` et `commit` valide |
| `/api/ready` | HTTP 200, objet JSON, `status === "ready"` et `commit` valide |
| `/release-info.json` | HTTP 200, objet JSON et `commit` valide |

Chaque `commit` doit être une chaîne de 40 caractères hexadécimaux minuscules.
Les trois SHA doivent être strictement identiques au cours de la même tentative.
La comparaison porte uniquement sur les versions publiques. Une version antérieure cohérente ou un retour arrière légitime est accepté, indépendamment du HEAD du dépôt.

En cas d'échec, le moniteur recommence les trois contrôles après 5, 10 puis 20 secondes, soit quatre tentatives au maximum.
Un échec persistant produit le code de sortie 1. Un succès arrête immédiatement les nouvelles tentatives.

Après un contrôle réussi, une seule requête supplémentaire vers `/api/data/status` vérifie la fraîcheur des sources.
Un avertissement apparaît si `national.status !== "fresh"` ou si `regional.freshRegions < regional.expectedRegions`.
Une réponse absente, invalide ou indisponible produit également un avertissement, sans nouvelle tentative.
Ces avertissements conservent le code de sortie 0. Un retard fournisseur ne constitue pas une panne du service.

Les quatre chemins utilisent HTTPS avec vérification TLS standard, GET sans authentification ni cache et refus des redirections.
Chaque requête dispose de 10 secondes, lecture comprise, avec une limite de 64 Kio appliquée pendant la lecture.
Le budget maximal théorique est de 85 secondes hors surcoûts, pour 13 requêtes au plus. Le job est limité à 5 minutes.

## Exécution et diagnostic

Dans GitHub, ouvrir **Actions → Santé publique FranceJumeau → Run workflow** pour lancer un contrôle manuel sans paramètre.
Consulter le journal du job `external-health` et distinguer les échecs des tests hors ligne de ceux de la sonde publique.

- **Réseau, TLS ou délai dépassé** — vérifier la résolution DNS, le certificat, le proxy et l'accessibilité du VPS.
- **Erreur HTTP ou redirection** — le journal indique le code exact, sans corps, en-têtes ni URL de destination. Vérifier les règles d’accès (403), la limitation de débit (429) ou le service et son proxy (5xx). La sonde ne suit aucune redirection.
- **État de santé ou de préparation incorrect** — vérifier l'API et l'initialisation de SQLite, notamment en cas de HTTP 503.
- **SHA différents** — vérifier la cohérence du déploiement du frontal et de l'API après la fin des tentatives.
- **Fraîcheur inconnue ou dégradée** — examiner séparément l'ingestion et la disponibilité des sources nationales et régionales.

Les tests suivants utilisent Node.js 22.16.0, des réponses en mémoire et des délais simulés, sans requête réseau ni installation de dépendances.

```sh
node --check ops/check-external-health.mjs
node --check ops/tests/check-external-health.test.mjs
node --test ops/tests/check-external-health.test.mjs
```

## Planification et limites

Le cron `17,47 * * * *` prévoit un contrôle toutes les 30 minutes, aux minutes 17 et 47 de chaque heure UTC.
Cela représente 48 exécutions par jour et environ 1 440 sur 30 jours, hors lancements manuels.
Le trafic prévu est de 192 GET par jour en régime normal et de 624 au maximum pour 48 exécutions.

Le fichier du workflow doit exister sur la branche par défaut pour activer la planification et le lancement manuel. La branche candidate seule ne suffit pas.
GitHub exécute la planification depuis la branche par défaut. Les paramètres distants de cette branche restent à vérifier.

GitHub peut retarder ou supprimer des exécutions en période de charge et désactiver la planification après 60 jours d'inactivité d'un dépôt public.
Consulter les [règles officielles de déclenchement](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows). Une interruption de GitHub Actions peut empêcher tout contrôle.

Les runners standard hébergés par GitHub sont gratuits pour les dépôts publics selon la [documentation officielle de facturation](https://docs.github.com/en/actions/concepts/billing-and-usage). La visibilité et les paramètres de facturation du dépôt restent à vérifier.
Le workflow utilise uniquement `contents: read`, sans secret configuré ni identifiants persistés. Les journaux de la sonde se limitent à des diagnostics prédéfinis et au SHA validé.

Une exécution GitHub Actions en échec constitue le seul signal de panne configuré. Aucune destination externe de notification n'est établie. La réception dépend des préférences GitHub et n'est pas garantie. L'absence de notification ne prouve pas la disponibilité.
Aucun contrôle n'autorise de déploiement, ne redémarre de service, ne déclenche de retour arrière et ne crée d'issue. Pour désactiver le moniteur, ouvrir **Actions → Santé publique FranceJumeau → … → Disable workflow**, sans intervention sur le VPS.
