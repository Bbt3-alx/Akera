# R10-B.1 · Diagnostic et décision sur les quotas HTTP

## Ce qui a été reproduit

Le serveur local de référence est celui de `f3d72330ad6447886f0013c838beb189c20943e8`. Chaque exécution démarre sa propre instance Express, une réplique MongoDB 7.0.26 jetable et un jeu fictif. Les identités de laboratoire sont créées directement en base avant la première requête. Les deux partenaires A et B utilisent le même point d’entrée réseau. Les identités sont contrôlées avec les fonctions réelles de vérification de session et de droits. La première requête HTTP est un prévol CORS.

| Étape | Référence | Après correction |
| --- | --- | --- |
| OPTIONS | 204, sans compteur | 204, sans compteur |
| GET `auth/me` sans porteur, avec expiration, puis compte inactif | 401, 401, 403. Compteur IP à 3 | Même diagnostic, compteur IP à 3 |
| 96 consultations alternées, dont une recherche POST, puis une liste de collectes | 97 réponses 200. Le dernier GET consomme la place 100 sur 100 | 97 réponses 200. A utilise 48 lectures, B utilise 49 lectures. Compteur global à 100 |
| A demande taux, collectes, remises et modifications puis répète la séquence | 8 réponses 429. Positions IP 101 à 108. La session n’est pas évaluée | 8 réponses 200. Positions 49 à 56 du compte A. B en conserve 51 disponibles |
| Chaque partenaire atteint 100 lectures, puis demande une lecture dans l’autre entreprise | Sans objet dans le premier passage | 429 `READ_RATE_LIMITED` au rang 101 de chaque compte. A utilise une seconde session |
| POST de création sans authentification | Sans objet | 401 au rang IP 4. Aucun mouvement |
| Charge supplémentaire jusqu’au rang global 301 | Sans objet | 429 `GLOBAL_RATE_LIMITED` avant vérification de la session du gestionnaire |

Ces requêtes sont volontairement rapprochées afin de tester les limites. La seconde série de quatre GET est déclenchée dans la sonde Node après une seconde d’attente. La sonde ne permet donc pas d’attribuer cet intervalle au navigateur. Les mesures Chrome du lot servent à cette attribution. `requetes.csv` fournit l’ordre, le temps écoulé en millisecondes depuis l’ouverture du serveur, la route relative à `/api/v1/` et le statut. Les deux dossiers de campagne ont des identifiants d’exécution distincts. Le prévol figure en ligne 1 sans consommation. La position du compteur peut donc différer du numéro de requête.

Les codes `AUTH_HEADER_INVALID`, `TOKEN_EXPIRED` et `USER_INACTIVE` distinguent absence, expiration et désactivation. Les deux 401 signalés dans l’incident réel ne livrent pas assez d’information pour choisir entre les causes possibles. Dans la référence, les huit refus se produisent malgré des sessions utilisables, car ils précèdent l’authentification. La mention « anonymous » sur un refus ne prouve donc aucune perte de session. Un statut 429 ne fournit aucune information sur la comptabilisation éventuelle d’une intention précédente.

## Politique active sur la référence

Dans `backend/index.js`, CORS précède le journal d’activité et Helmet. `app.use(rateLimit(RATE_LIMIT_OPTIONS))` s’exécute ensuite avant le parsing et les routes. Dans `backend/config/config.js`, la durée est de 900 000 ms et le maximum de 100. Avec `express-rate-limit` 7.5.1, la clé par défaut est `req.ip` et le magasin actif est la mémoire du processus. Le limiteur Redis `apiLimiter` de `middlewares/rateLimit.js` n’est pas monté par l’application. Les visites derrière la même adresse, les réponses de session infructueuses, les écritures, les ressources statiques servies par cette instance et les consultations authentifiées consommaient le même budget. Les prévols arrêtés par CORS sont exclus. La fenêtre est fixe à compter de la première utilisation de la clé.

Le serveur de référence transmettait déjà `Retry-After` en secondes sur ces réponses. Les en-têtes de réponse n’étaient pas exposés au JavaScript d’une autre origine. La correction expose exclusivement `Retry-After` en plus des en-têtes simples. Elle conserve les origines autorisées et les règles d’authentification.

## Politique retenue

Les deux partenaires consomment ensemble 105 lectures dans la séquence reproduite. Aucun des deux n’atteint son propre plafond de 100. Deux parcours de 50 pages chacun suffisent déjà à remplir une fenêtre IP avant le moindre autre appel. Le banc prolonge la séquence jusqu’à 100 consultations admises pour chacun. Ces constats justifient le partage suivant dans la même fenêtre de quinze minutes.

1. Une enveloppe IP globale de 300 protège l’ensemble des requêtes avant l’authentification. Elle couvre deux budgets de 100 lectures et un budget commun de 100 autres demandes. Elle compte aussi les refus. Ce dimensionnement couvre les deux lecteurs étudiés. Il ne garantit pas qu’un réseau partagé par de nombreux comptes ne sera jamais limité.
2. Le plafond IP de 100 reste actif avant l’authentification. Il couvre les connexions, écritures, consultations non authentifiées, échecs de session et autres demandes non transférées. Chaque appel réserve une place. Seule une consultation confiée au limiteur par compte libère cette place à la fin de la réponse, même si le compte a déjà consommé son propre quota. Une requête interrompue avant la fin de réponse peut conserver sa réservation. Un plafond IP épuisé peut encore empêcher une consultation ou une déconnexion serveur, qui reste alors à confirmer.
3. Le limiteur de lecture à 100 utilise exclusivement l’identité établie par `verifyToken` après signature, validité temporelle, existence du compte, version du porteur, révocation et activité. Ni le rôle, ni la société, ni un autre navigateur ne fournissent un nouveau budget au même compte. Les autorisations métier s’exécutent toujours après ces vérifications. GET, HEAD et le seul POST de recherche `/api/v1/transactions/history/search` sont classés comme consultations. Les variantes de chemin acceptées par Express sont testées. Les créations, paiements et clôtures restent des écritures.
4. Les règles spécifiques existantes de création de société, d’invitations et de PIN conservent leur emplacement et leurs seuils. Aucune modification des opérations financières, de leurs clés, de leur validation ou du format des codes.

Les compteurs restent locaux à l’instance. La recette a utilisé la connexion directe locale, sans modification de `trust proxy`. Sans vérification de l’infrastructure, l’adresse réellement vue derrière un proxy de production et le partage d’état entre plusieurs instances demeurent inconnus. Aucun en-tête d’identité fourni par le client n’a été ajouté. La règle de déploiement éventuel doit tenir compte du nombre d’instances et d’une éventuelle concentration des connexions.

## Lecture des preuves

- `mesures.json` contient les empreintes des fichiers serveur au début, revérifiées à la fin, les états MongoDB et les événements. Les clés sont pseudonymisées par HMAC avec un secret aléatoire non conservé, distinct pour chaque passage. A2 correspond à une autre session du compte A. Les valeurs ne sont comparables qu’au sein de leur exécution. Les clés IP ne sont pas des empreintes réutilisables en dehors de ce banc.
- `bucket` indique le dernier limiteur décisionnaire. `index` mesure le nombre réellement utilisé, y compris les refus. `edge` est le nouveau compteur commun. `remaining` et `reset` proviennent des en-têtes du dernier limiteur. `retry` donne le délai communiqué en secondes. `exposed` décrit les en-têtes exposés par CORS. Aucun en-tête d’identité ou contenu de requête n’est conservé.
- Les trois relevés par campagne conservent, pour QA et QB, les soldes dans l’ordre gestionnaire, partenaire A, partenaire B. Le solde fictif des deux partenaires est de 2 500 000 FCFA par compte et par entreprise. Les caisses sont à zéro. Aucun ordre, reçu, mouvement de journal, collecte, remise ou demande de modification n’est créé dans le banc de quota.
- Les six tests Jest sont exécutés aussi sur une copie de la référence munie du nouveau fichier de test. Ils abaissent le seuil à quatre pour le seul environnement de test et conservent le véritable middleware. Les six échouent avant et passent après. L’essai initial de préparation de la copie omettait `babel.config.cjs` et ne lançait aucun test. Le passage avant conservé utilise la configuration complète. Seuls des extraits de piles locales sont retirés des journaux.
- Le test MongoDB historique de la protection du PIN reste dans la suite globale du lot. Les mesures Chrome de l’interface et le contrôle de la lecture effective du délai par JavaScript sont distincts de cette sonde HTTP.

## Reproduction locale

Avec Node 24, les dépendances de la copie concernée, Redis local dédié sur le port 16481 et le binaire MongoDB 7.0.26 en cache, exécuter `node sonde.mjs avant CHEMIN_REFERENCE DOSSIER_NEUF` puis `node sonde.mjs apres CHEMIN_CORRIGE DOSSIER_NEUF`. Chaque mode refuse un sous-dossier déjà présent. Ne jamais cibler un service réel. Pour contrôler les relevés livrés sans relancer de service, utiliser `python -B -X utf8 verifier.py`.
