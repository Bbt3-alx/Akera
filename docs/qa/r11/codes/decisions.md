# R11 · Codes des transactions et dépôt lié

**Résultat local favorable sur les scénarios exécutés.** La création d’un transfert préserve maintenant son intention et son accord lorsqu’un autre ordre occupe déjà le code proposé. Une collision de code ne nécessite aucun second appel du navigateur. La voie historique de dépôt lié exige désormais un accord explicite pour toute nouvelle conversion.

La référence observée est `6faaf997e33edf77e814c2faa8930441b7ab7b89`. La révision de la campagne intégrée est `ef3a54912c41ddfc49adb8672016feb7c1f55dda`. L’environnement est local et les identités fictives. Les écritures ont lieu dans des répliques MongoDB de test isolées. Aucun renommage, recalcul ou remplacement de reçu historique.

## Origine et portée du problème

Les deux relevés du ZIP R10-C.1 confirment des collisions lors de la préparation aux rangs 156 et 471 dans AK-15 et 309, 340 et 377 dans H50. Pour chaque occurrence, le banc constatait l’absence de ligne sous la clé avant une nouvelle tentative. Ces cinq observations concernent la préparation de tests.

Dans le témoin isolé `temoin.mjs`, deux intentions de 1 000 et 2 200 FCFA obtiennent successivement le même candidat `A1-261221-A001`. Après la première création, le partenaire dispose de 119 000 FCFA. Sans aide du banc, le deuxième ordre échoue directement avec le code MongoDB 11000 sur `transactionCode_1`. La transaction perdante est annulée. Aucune nouvelle réservation, aucun débit, aucune écriture ou émission de reçu ne subsiste. Il n’y a aucun troisième tirage dans ce témoin.

Les trois premiers cas de non-régression des codes échouaient sur cette référence. Après correction, le même second ordre aboutit sous `A1-261221-B001` et le solde s’établit à 116 800 FCFA. Les quatre lignes des deux ordres, les décisions d’intention, les montants et les références sont rapprochés séparément.

## Identités et consommateurs

| Identité | Propriété contrôlée |
| --- | --- |
| `Transaction.transactionCode` | Index unique global sur ce champ seul. La base arbitre les insertions concurrentes. Le service conserve le préfixe `Company.code`, la date UTC au format AAMMJJ et quatre caractères hexadécimaux majuscules issus de deux octets aléatoires dans `utils/generateTransactionCode.js`. `Company.code` possède aussi son propre index unique. |
| `Transaction._id` | Identifiant MongoDB stable. Sert notamment à la relation avec les écritures et le reçu. Le tri historique et les bornes de pagination restent indépendants du tirage. |
| `Transaction.idempotencyKey` | Un index unique composé porte sur clé, société, auteur et adhésion. La clé de portée R08, l’empreinte des champs métier et la décision durable restent distinctes du code. Un ancien résultat est comparé et relu avant d’envisager un nouveau tarif. |
| `Receipt.receiptNumber` | Index unique propre aux justificatifs et unicité de la transaction rattachée. Le compteur de reçu, le code dans l’instantané, la signature et la vérification ne sont jamais régénérés pour résoudre une collision. |
| `AccountOperation` | Le dépôt lié possède son propre identifiant, son code d’opération et un index unique partiel sur société, auteur et clé. La relation `linkedTransaction` doit toujours appartenir à la société, à l’adhésion et à l’auteur. |
| `CorrespondentCollection.transactionCode` | Circuit distinct. Code TX suivi de huit chiffres, index unique partiel sur le couple société et code pour les chaînes présentes. Son générateur numérique reste séparé. Le filtre de reprise vérifie ce couple dans ce circuit. Les anciens codes de collecte et les références secondaires ne sont pas assimilés à cet index. |

Les lectures par code ou identifiant utilisent les filtres d’entreprise et de rôle de `transaction.service.js`. Les routes de `transactionRoute.js` et `frontend/src/features/transactions/api.ts` réutilisent le code pour la consultation, le paiement, son statut, l’annulation et la contrepassation. Le téléchargement confronte le code demandé et celui de l’instantané à la transaction. Les services de justificatifs, de rapprochement et de journalisation, les sérialiseurs de liste et de tableau de bord, ainsi que les exports de reçus PDF et les relevés CSV du banc conservent la référence entière. Les pilotes AK-15 et H50 reconnaissent exactement quatre caractères hexadécimaux. Aucune migration de format ou d’index.

## Stratégie et limites de capacité

Une combinaison préfixe et date possède 65 536 suffixes. Avec 500 suffixes déjà occupés, sous hypothèse de tirages uniformes indépendants et d’occupation constante, le risque de collision du prochain tirage est 500 / 65 536, environ 0,76 %. La probabilité que les cinq choix échouent est alors (500 / 65 536)⁵, environ 2,6 × 10⁻¹¹. Cette estimation concerne un ordre supplémentaire et cette occupation uniquement. Elle ne décrit aucune charge de production. Le tirage n’élimine pas la saturation. À volume durablement plus élevé, réévaluer le format et tous ses consommateurs avant d’élargir l’espace disponible.

`insertWithCode` intercepte exclusivement le rejet de l’insertion du document dans la transaction. Un doublon doit signaler exactement l’index du code attendu par le modèle. Les champs et la valeur du candidat sont rapprochés lorsqu’ils sont fournis. Une étiquette de validation indéterminée interdit la reprise. Un simple texte d’erreur ne permet pas d’identifier l’index.

`runWithCodeRetry` enveloppe toute la transaction. Après l’erreur ciblée, le pilote MongoDB sort de la tentative annulée et la session est fermée. La commande réentre dans une nouvelle session qui reprend le verrou de société, vérifie l’habilitation, relit l’intention, réserve si nécessaire, puis compare de nouveau les conditions de change. Les tests comptent les insertions et vérifient que les sessions sont distinctes. La limite de cinq inclut la première proposition. À épuisement, le service renvoie 409 avec `TRANSACTION_CODE_COLLISION` ou `CORRESPONDENT_TRANSACTION_CODE_COLLISION`. Le mécanisme MongoDB de gestion des conflits transitoires demeure distinct de cette limite de collisions.

Un conflit sur la clé d’une intention de transfert ne lance aucune seconde création. La branche historique relit le gagnant en transaction neuve et compare les champs. Un autre index, une erreur ultérieure du journal ou du commit ne déclenchent aucun changement de code. Après une réponse perdue, la vérification de l’intention précède toute reprise volontaire. La clé et les conditions déjà approuvées restent stables.

## Voie complémentaire trouvée pendant l’investigation

`POST /transactions/collections` est une voie active pour un partenaire habilité. Elle produit un ordre et un dépôt lié. Sa contre-valeur suit `convert` avec arrondi à l’entier le plus proche, demi-unité vers le haut. Elle ne passe pas par la création de `CorrespondentCollection`. Le témoin HTTP `temoin-lie.mjs` a obtenu 201 sans présenter le moindre accord, avec un crédit de 82 000 GNF, un ordre de 5 000 FCFA à payer et deux lignes comptables. Aucun débit de caisse au stade de la création.

Le client envoyait jusqu’ici le montant collecté, sa devise, le bénéficiaire, l’éventuelle description et une clé. Pour toute nouvelle création entre devises, `approval` doit comporter `companyId`, `rate`, `rateUpdatedAt` au format ISO, `inputSide` égal à `account`, `amount` et `currency` du membre, `payoutAmount` et `payoutCurrency` de la caisse, ainsi que `conversionDirection` égal à `GNF_TO_FCFA` ou `FCFA_TO_GNF`. Le serveur confronte l’accord au tarif de la société et aux deux montants recalculés après avoir acquis le verrou commun aux changements de taux et au gel. Une nouvelle opération conserve la date du tarif accepté dans `Transaction.approvedRateAt`. Ce champ facultatif n’altère aucun ancien document.

- Accord absent ou incomplet sur une conversion nouvelle, réponse 400. Désaccord sur une offre, réponse 409. Aucune création sur ces refus. Le passage historique sans conversion conserve le contrat sans taux. Un accord de change envoyé alors qu’aucune conversion n’est attendue est refusé.
- L’empreinte métier du dépôt reste inchangée. Un rejeu identique retrouve l’ordre déjà engagé, même sans fournir un nouvel accord et même après changement du taux. Un changement du contenu métier sous la même clé reste refusé. Le dépôt lié conserve sa clé opaque et son index propre. Aucune nouvelle route de clôture, aucun nouvel accès.
- Lors d’une collision suivie d’une modification du taux à 80 000, la tentative liée à 82 000 GNF est refusée à 409. Aucun crédit additionnel avant l’accord pour 5 125 FCFA. Le premier ordre conserve 5 000 FCFA. Le test inverse confirme le demi-arrondi de 16,5 à 17 GNF pour 1 FCFA.
- Cette voie a été vérifiée par HTTP local sur les routes du produit avec une session fictive. Aucun appel du client web courant à cette ancienne commande n’a été repéré. Les anciens clients produisant encore une conversion sans accord doivent présenter les conditions et transmettre l’accord pour toute création nouvelle. Le test conserve l’observation de l’audit HTTP de chaque réponse 201, distinct de la comptabilisation unique d’un résultat relu.

## Recette des codes et preuves

| Cas | Réponse ou effet établi |
| --- | --- |
| `distinct` | Deux intentions et deux ordres, deuxième code renouvelé en interne, aucune seconde incidence. |
| `concurrent` | Trois propositions déjà prises puis deux réponses pointant sur le même nouvel ordre. Le débit supplémentaire est de 3 700 FCFA. Rejeu modifié refusé. |
| `exhausted` | Cinq collisions réelles sur le même code. Aucune nouvelle réservation R08, aucun compteur de débit approuvé supplémentaire, aucune incidence financière. |
| `historical` | Ancien ordre fictif sans empreinte d’idempotence, ancien taux et code préservés. Paiement de 1 200 FCFA une seule fois, caisse de 50 000 à 48 800. Candidat de cette société forcé dans une autre société, collision globale, nouveau code sous le bon préfixe. Consultation croisée refusée à 404. Le reçu complet en base conserve son empreinte après nouvelle lecture et rejeu. |
| `linked` | Le dépôt lié dans une seule devise reçoit un nouveau code, une seule opération de 900 FCFA et deux lignes. |
| `rate` et `freeze` | Entre le rejet de l’insertion et la reprise, un vrai changement de taux ou le départ du dernier gestionnaire s’intercale. Refus 409 et 403 respectivement, sans mouvement supplémentaire. |
| `other-index` | Contrainte MongoDB réelle sur `_id`. Une seule insertion tentée, aucune réémission. |
| `after-insert` | Erreur de doublon simulée à l’écriture du résultat, après insertion. Annulation de tous les effets sans reprise du code. |
| `lost` | Après collision réelle, validation réelle puis erreur simulée du retour de commit. Une lecture ciblée retrouve l’effet unique. Le rejeu explicite ne modifie aucun montant ni nombre de lignes. |

L’injection est locale aux tests. Des octets et une horloge déterministes reproduisent les collisions. Le cas inter-entreprises force le candidat complet à la frontière de l’insertion. Le paiement ancien est testé sur une préparation fictive. L’incertitude de commit est simulée après validation effective, sans panne réelle de réseau ou de réplica. Les tests de code visent le service et MongoDB. Les trois tests complémentaires du dépôt converti utilisent les routes HTTP.

Le test Jest historique d’index non concerné utilise désormais le véritable index indépendant `_id`. Son ancien exemple `transactionCode` est désormais précisément le cas à reprendre. Un autre test Jest de dépôt lié fournit le nouvel accord sur le tarif de la préparation et vérifie la date enregistrée. Aucun cas historique supprimé.

Les sorties de débogage restent hors bilan. Le premier témoin des codes a été relu en sélectionnant explicitement le compteur de débit masqué par défaut. Deux doubles interceptions superposées dans un essai étendu ont perturbé les deux derniers tests par réutilisation d’un identifiant de fixture. Une interception unique par test a rétabli l’isolation. Le banc HTTP attend la fin de l’audit asynchrone avant de fermer la réplique. Les 10 tests MongoDB de codes, les 3 tests HTTP sur MongoDB et les 34 tests Jest ciblés du service sont inclus dans les suites finales, sans cumul des essais intermédiaires.

`observations.json` regroupe deux témoins et treize observations finales. `journal.csv`, `ordres.csv`, `tentatives.csv`, `releves.csv` et `http.csv` détaillent les rapprochements. Les relevés successifs peuvent contenir plusieurs fois les mêmes lignes. Le vérificateur contrôle les références et les montants par société, devise et intention, puis les reconstruit depuis les marqueurs du journal de la campagne finale lorsqu’il est présent. Les identifiants d’intention sont des empreintes tronquées utilisées seulement pour relier les observations. Les pièces excluent clés complètes, justificatifs bruts et jetons.

Depuis ce dossier, exécuter `python -B -X utf8 verifier.py`. Les sondes antérieures se rejouent uniquement dans une copie propre de la référence indiquée, depuis `backend/integration`, avec Node en mode module sur l’entrée standard et les dépendances de test locales déjà disponibles. Les sondes créent leurs propres répliques éphémères.
