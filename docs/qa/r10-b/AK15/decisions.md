# AK-15 · Historique des transactions

**GO en recette locale pour les parcours observés.** La version R10-A reproduit 11 écarts sur 25 contrôles. Le correctif réussit les 40 contrôles de la campagne étendue. La version antérieure ne proposait aucune navigation après les dix premiers résultats et perdait le statut choisi au retour de la fiche. Le compteur associait du français et de l’anglais. Le défaut de stabilité concerne aussi le serveur lorsqu’une transaction est ajoutée entre deux pages.

## Avant et après

Les bases locales jetables sont distinctes. Chaque campagne finance deux sociétés fictives, prépare 25 transactions payées puis deux séries imbriquées de 100 et 500 transactions en attente. Les préparations passent par les services de création et de paiement de l’application sur la réplique MongoDB. Elles utilisent l’accord de taux et une clé unique par opération. Aucun POST de création ou de paiement ne provient des consultations du navigateur.

- R10-A `adaeb90709bf95a375bfbe4354e739e97106154d` · 99 requêtes, dont 33 observées dans Chrome et 66 lectures directes de l’API, 3 captures et dix relevés de base.
- R10-B · 85 requêtes, dont 49 observées dans Chrome et 36 lectures directes de l’API, 9 captures et dix relevés de base.
- Requêtes secondaires sans réponse observée avant · n° 4 (company/dashboard). Après · Aucune. Une absence de réponse n’est pas comptée comme un succès. Les lectures contrôlées de transactions renvoient HTTP 200.

## Tri et ajouts concurrents

Le parcours direct de chaque série compare les références page par page au tri décroissant sur `createdAt` puis `_id`, lu indépendamment dans MongoDB avant l’ajout. Le vérificateur croise cet ordre avec les références des relevés, enregistrées dans l’ordre des identifiants des créations séquentielles. Les relevés expurgés ne contiennent pas les dates exactes. La recette Chrome ne permet donc pas d’affirmer qu’une égalité de dates a effectivement eu lieu.

| Campagne | Série initiale | Pages × limite | Lignes lues | Références distinctes | Doublon | Absente |
| --- | ---: | ---: | ---: | ---: | --- | --- |
| Avant | 25 | 3 × 10 | 26 | 25 | QA-261220-F529 | Aucune |
| Avant | 100 | 10 × 10 | 100 | 100 | Aucun | Aucune |
| Avant | 500 | 50 × 10 | 500 | 499 | QA-261220-147B | QA-261220-DB3A |
| Après | 25 | 3 × 10 | 25 | 25 | Aucun | Aucune |
| Après | 100 | 10 × 10 | 100 | 100 | Aucun | Aucune |
| Après | 500 | 20 × 25 | 500 | 500 | Aucun | Aucune |

Les deux insertions sont effectuées après la lecture de la première page. La série de 100 sert de témoin sans insertion. Sur R10-A, le déplacement des rangs fait relire la dixième ligne. La page finale de la série de 25 contient six lignes, tandis que la 500e référence disparaît du parcours initial des 50 pages. Un rafraîchissement global révèle le nouveau total.

Sur R10-B, la série de 25 conserve trois pages de 10, 10 et 5 transactions. La nouvelle référence `QA-261220-A404` est signalée séparément. « Actualiser » la place en tête et indique 26 transactions. Le parcours de 500 conserve les références initiales et le signalement de la nouvelle ligne `QA-261220-AD80`. La lecture actualisée dénombre 501 lignes. Le clic sur « Dernière » dans Chrome atteint la page 51 et y retrouve une unique transaction.

Dans l’interface, la taille reste de dix. Le balayage direct de 500 lignes utilise une limite de 10 avant et de 25 après. La première tentative corrigée à dix avait atteint la limitation HTTP 429 à la page 46, après les appels de l’interface et les deux premières séries. Une nouvelle campagne a utilisé 25 pour ce seul balayage. La limite du serveur n’a pas été désactivée. Le parcours intégral à 50 pages de dix est traité séparément en intégration. Un premier essai des filtres a aussi conduit à attendre l’affichage du résultat avant de vérifier les deux valeurs et la référence.

## Ouvrir la 25e opération sans saisie du code

La dernière opération initiale, `QA-261220-7678`, est ouverte depuis la troisième page. Le reçu `RCPT-7D9CB7-000001` est téléchargé une fois. L’empreinte mesurée sur les octets reçus est identique à celle du PDF enregistré en base, `0a640a650e87d125b2fd5c26a0da43d9828dc87b5bfbba2290a67abe25b7bcdc`. Le fichier brut et le secret de vérification ne sont pas joints. Sur R10-A aucun reçu de la 25e ligne n’a pu être téléchargé par ce parcours.

Le lien de retour replace les cinq références dans leur ordre d’origine. Le défilement mesuré passe de 156 px avant consultation à 156 px au retour. Le retour du navigateur depuis la deuxième page, puis depuis la fiche filtrée par jour, bénéficiaire et partenaire, conserve le résultat attendu. Les filtres nominatifs utilisent un POST de recherche en lecture seule. Aucun nom dans les URL observées. La réinitialisation, la recherche sans correspondance, le retour depuis le formulaire de création et l’isolation de Bêta sont également contrôlés.

Les captures proviennent de Chrome sur ordinateur, fenêtre de 1 366 × 580 et vue réduite à 390 × 844. Il n’y a pas d’essai sur appareil physique. La campagne étudie des créations concurrentes entre deux requêtes. Elle ne mesure pas une charge de production ni toutes les modifications simultanées possibles de statut.

## Comptabilité et collisions de préparation

| Point de contrôle | Partenaire Alpha en FCFA | Caisse Alpha en FCFA | Lignes des deux sociétés | Reçus |
| --- | ---: | ---: | ---: | ---: |
| Ouverture | 2 500 000 | 50 000 000 | 4 | 0 |
| 25 opérations payées et lectures | 2 475 000 | 49 975 000 | 154 | 25 |
| Ajout d’une opération payée | 2 474 000 | 49 974 000 | 160 | 26 |
| 100 opérations en attente | 2 374 000 | 49 974 000 | 360 | 26 |
| 500 opérations en attente | 1 974 000 | 49 974 000 | 1 160 | 26 |
| Ajout en attente et fin | 1 973 000 | 49 974 000 | 1 162 | 26 |

À chaque relevé, la caisse Bêta reste à 50 000 000 FCFA et le correspondant Alpha à 0 GNF. Les 527 créations de chaque campagne débitent 1 000 FCFA chacune au partenaire. Chacune produit deux lignes, et seuls les 26 paiements ajoutent quatre lignes et un reçu chacun. Les approvisionnements initiaux produisent deux lignes par société. Toutes les lignes sont en FCFA. Les contrôles comparent les relevés avant et après les lectures et reconstituent les débits et crédits par référence. Ne pas additionner les cumuls de relevés successifs.

Le générateur de données de recette a rencontré des collisions sur l’index unique du code de transaction. Le banc vérifie que le nombre d’opérations portant la clé est nul après le refus MongoDB, puis réutilise cette même clé. Cette procédure est limitée à la fabrication des données fictives. Le navigateur n’effectue aucune réémission automatique. La correspondance entre numéro de création et référence finalement enregistrée est donnée ci-dessous.

- Avant · 78 → QA-261220-5D98, 331 → QA-261220-913B.
- Après · Aucune.

Le vérificateur recalcule l’empreinte abrégée de chaque clé de préparation, exige une référence unique par opération et contrôle toutes les écritures et tous les reçus. Il n’attribue aucune écriture aux tentatives annulées. Le dossier contient uniquement les campagnes terminées. Les aléas de préparation ne sont pas transformés en contrôles supplémentaires.

## Vérification

Depuis le dossier AK15, lancer `python -X utf8 verifier.py`, sans optimisation. Le programme relit les deux JSON de campagne et les vingt relevés, contrôle les références, les dimensions des PNG, les journaux de contrôle et les empreintes de reçu consignées, puis recalcule `preuves.json` et les sept CSV.

Pour une nouvelle campagne isolée, lancer `node recette-ak15.mjs MODE SOURCES SORTIE PLAYWRIGHT` avec des chemins absolus, un répertoire de sortie neuf, Chrome et les dépendances de test installées. Le mode vaut `avant` ou `apres`. Utiliser un Redis de test dédié à 127.0.0.1 sur le port 16479, les ports 27531 et 27532 disponibles et MongoDB 7.0.26 en cache. Le script joint reflète la dernière campagne corrigée. Pour reproduire le balayage d’origine sur R10-A, utiliser une copie du script avec `const size=10` dans `sweep`. Les collisions de codes et les références varient entre deux exécutions.
