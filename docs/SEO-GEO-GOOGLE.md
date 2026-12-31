# FranceJumeau — SEO et visibilité dans Google AI Overviews / AI Mode

## Périmètre et plan

Cette tranche couvre uniquement les pages HTML et leur maillage, pas une modification du modèle énergie, du tableau de bord, de la collecte, de Search Console ou du déploiement. Elle conserve le serveur statique, les canoniques existantes, le sitemap et le budget initial.

1. Contrat : quatre nouvelles pages autonomes, des titres et descriptions propres, une seule H1, des liens HTML, une source et des limites explicites. Le contrôle SEO doit échouer si les routes sont ajoutées sans sitemap/pages.
2. Contenu : dossier barrage, éolien, nucléaire agrégé et photovoltaïque. Leur exemple numérique est exécuté par `makeAssetPlan` avec un jour UTC fictif de 48 pas de 30 min. Chaque page distingue MW/MWh, données observées, référence historique, projection et scénario hypothétique. Aucun chiffre n’est présenté comme live ou propre à un site réel.
3. Maillage : page d’accueil HTML sans JS, guide, liens croisés et lien visible au pied de la carte. Pas de nouvel espace dynamique, redirection, paramètres indexables ni URL profonde fictive. Les pages pointent vers l’entrée réelle de l’application avec les instructions de navigation.
4. Dates : `lastmod` est renseigné uniquement pour l’accueil et le guide modifiés de manière éditoriale ainsi que les quatre nouveaux documents. Ce n’est pas une date calculée au build. Mettre à jour uniquement lorsqu’un contenu est substantiellement changé. Aucun balisage Article/FAQ ajouté sans besoin ; le WebSite existant est conservé.
5. Vérification : tests habituels, build, contrôle SEO, rendu de chaque document sans JavaScript en 360 px, URL inconnues 404 et maillage visible dans la carte. Après revue, le workflow CI valide aussi le vrai Nginx et le navigateur.

## Génération reproductible

Les textes originaux et leurs paramètres se trouvent dans `scripts/simulator-pages.mjs`. Re-générer volontairement les pages publiques avec `node scripts/simulator-pages.mjs` puis vérifier avec `node scripts/simulator-pages.mjs --check`. La génération ne fait aucun appel réseau, ne lit aucune donnée utilisateurs et n’utilise pas d’heure courante. Une évolution du moteur qui modifie les exemples sera détectée par `npm run test:seo-build`.

## Approche Google uniquement

Le [guide officiel Google sur les fonctionnalités génératives](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide) rattache leur visibilité aux fondations du référencement. La priorité est de rendre des réponses utiles, vérifiables et spécifiques au produit disponibles en HTML : unités, exemple reproductible, contexte et sources primaires. Aucun `llms.txt`, contenu de porte d’entrée, promesse de résultat enrichi ou outil tiers d’indexation n’est introduit. L’indexation et l’inclusion dans une réponse de Google ne sont pas garanties.

## Checkpoint post-déploiement (hors de cette PR)

- Vérifier les URL publiques, les réponses HTTP et les éventuels en-têtes `X-Robots-Tag`, le sitemap et les canoniques du build réellement servi.
- Dans la propriété Search Console existante, soumettre/actualiser le sitemap et inspecter les quatre nouvelles URL. Ne demander une indexation que si l’inspection est pertinente ; cela ne garantit pas de résultat ni de délai.
- Suivre sur la même propriété les pages, requêtes, impressions, clics et pages indexées ; comparer les périodes lorsque les données sont disponibles. Ne pas déduire une citation dans AI Overviews à partir d’une impression agrégée.
- Prioriser ensuite les pages qui répondent mal à une intention mesurable, corriger les URL non indexables par leur cause réelle, compléter les modèles à partir de questions utiles. Ne créer aucun doublon de contenu pour le seul objectif de volume.