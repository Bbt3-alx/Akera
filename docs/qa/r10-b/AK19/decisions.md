# AK-19 · Rechercher à nouveau un code dans Correspondants

**GO en recette locale.** Après deux interruptions de lecture du même code, le gestionnaire clique sur « Rechercher à nouveau » sans modifier le champ. Chrome émet une nouvelle demande de consultation. La fiche revient avec le code et le montant attendus. La caisse, les soldes, les ordres, le journal et les reçus restent inchangés pendant ces recherches.

## Cause et décision

Le formulaire « Payer par code » affectait le texte saisi à l’état React de recherche. À code inchangé, la clé de la requête ne changeait plus et les deux lectures réseau initiales étaient épuisées. L’opérateur restait bloqué devant une consigne destinée à l’équipe technique.

Le premier envoi du formulaire sélectionne le code. Un nouvel envoi à code inchangé demande explicitement la relecture de la requête existante. La clé comprend toujours la société et le code. Une interruption de connexion donne lieu à un seul nouvel essai de lecture automatique. Une réponse métier 404 est présentée directement. Le retour du réseau seul ne déclenche aucune création. Le contrôle reste limité à la consultation d’un code. Les fonctions de création, paiement, annulation et rapprochement R08 restent intactes.

Le bouton se désactive pendant la lecture, le chargement est annoncé et le code saisi demeure visible. La fiche précédente et son champ de PIN disparaissent pendant la vérification. Le gestionnaire doit revoir le bénéficiaire et le montant avant de saisir un nouveau PIN. Une saisie différente annule la lecture précédente via le signal de la requête HTTP. Revenir rapidement sur le premier code demande une lecture fraîche. Les contrôles de session et de contexte de R07 à R10-A restent applicables.

## Avant et après

Les numéros indiqués sont ceux de `requetes.csv` dans chaque campagne. Un événement désigne une requête observée dans le navigateur ou un appel direct du banc à l’API. Une coupure avant réception ne produit aucun statut HTTP.

| Situation | Avant sur R10-A | Après sur R10-B |
| --- | --- | --- |
| Préparation par le correspondant | N° 2 et 3, deux POST 201 pour `TX-90759893` et `TX-56949165` | N° 2 et 3, deux POST 201 pour `TX-21669237` et `TX-10089919` |
| Premier clic du gestionnaire | N° 17 et 18, deux GET interrompus | N° 17 et 18, deux GET interrompus |
| Clic sur le même code après retour du réseau | Aucun GET supplémentaire, message sur le démarrage de l’API | N° 19, un GET 200, chargement puis fiche `TX-21669237`. Montant à payer de 5 000 FCFA. |
| Réponse A retardée pendant la recherche B | N° 28 et 29, l’affichage de B était déjà préservé | N° 29 et 30, le serveur a répondu 200 à A. La requête A est annulée côté navigateur. La fiche B reste visible après libération de A. |
| Code absent sur écran de 390 px | N° 30 et 31, deux GET 404 | N° 31, un seul GET 404 et « Code de transaction introuvable. » |
| Total | 22 contrôles réussis sur 27, 31 événements | 27 sur 27, 31 événements |

Le total des lectures par code reste à six par campagne. Le nouveau GET de reprise et la suppression de la répétition inutile du 404 expliquent ce total. Les requêtes de navigation et de préparation sont consignées séparément. Le gestionnaire ne soumet aucun ordre ni paiement.

## Rapprochement des deux campagnes indépendantes

| Relevé | Caisse Alpha en FCFA | Caisse Bêta en FCFA | Partenaire en FCFA | Correspondant Alpha en GNF | Lignes cumulées | Reçus |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Ouverture | 50 000 000 | 50 000 000 | 2 500 000 | 0 | 4 | 0 |
| Création A | 50 000 000 | 50 000 000 | 2 500 000 | 82 000 | 6 | 0 |
| Création B | 50 000 000 | 50 000 000 | 2 500 000 | 246 000 | 8 | 0 |
| Deux coupures, reprise, réponse tardive et 404 | 50 000 000 | 50 000 000 | 2 500 000 | 246 000 | 8 | 0 |

Les deux créations de préparation portent sur 82 000 et 164 000 GNF au cours de 82 000 GNF pour 5 000 FCFA. Elles représentent respectivement des montants à payer de 5 000 et 10 000 FCFA. À chaque création correspond une opération de compte et deux écritures équilibrées en GNF. Leur rapprochement utilise le lien MongoDB entre la transaction, l’opération de compte et les lignes du journal. Les deux ordres restent en attente. Les sept relevés par campagne incluent le décompte des reçus classiques et celui des reçus de correspondants. Les cumuls des relevés successifs ne doivent pas être additionnés.

## Validation et limites

- Quatre cas ajoutés dans `CorrespondentLookup.test.tsx` avec le véritable composant, React Query et un adaptateur HTTP de test. Sur R10-A, trois échecs et un succès. Après correction, les six fichiers de test de Correspondants totalisent 59 succès sur 59 incluant les quatre ajouts. ESLint ciblé aboutit sans erreur. Voir `avant.log`, `apres.log` et `lint.log`.
- L’assertion de `api.test.ts` conserve le contrôle exact du chemin encodé avec la barre oblique et vérifie en plus que le GET reçoit le signal d’annulation fourni. Aucun test de référence supprimé. Les scénarios ciblés comprennent les doubles clics, le PIN effacé à la nouvelle vérification, la lecture tardive et la succession A, B, A avec la première réponse encore en attente.
- Chrome piloté par Playwright, fenêtres de 1 366 et 390 px sur ordinateur. Les deux interruptions avant l’API, la retenue temporaire de réponses et leur libération sont provoquées par le banc. Le serveur local et la réplique MongoDB sont réels. Aucun appareil physique, aucune panne de production et aucun paiement réel. Les deux états « avant » et « après » sont exercés avec le même script et des données fictives indépendantes. Une campagne préliminaire avant correction a permis de compléter le relevé des écritures et des reçus. Les deux campagnes conservées incluent ces rapprochements.
- Captures `01` à `05` de chaque dossier, journaux de navigateur et `recette.json`. La capture `02` montre le moment du nouveau clic, la `03` son résultat. Les adresses de test et le champ du PIN sont masqués sur les captures. Les journaux de test sont expurgés.

## Reproduction

Exécuter `python -X utf8 verifier.py` pour le contrôle autonome des deux JSON, des résultats ciblés, des captures et des quatre CSV. La vérification repose sur la bibliothèque standard de Python.

Pour une nouvelle campagne, utiliser `node recette-ak19.mjs MODE SOURCES SORTIE PLAYWRIGHT` avec `avant` ou `apres`, la racine de la révision correspondante, un chemin de sortie neuf hors de l’archive et le chemin absolu du module Playwright. Prévoir les dépendances du projet, Chrome, le binaire local MongoDB 7.0.26, un Redis local de test dédié sur 16479 et les ports libres 24531 et 24532. Le mode avant conserve les échecs observés dans le JSON même si le script se termine normalement.
