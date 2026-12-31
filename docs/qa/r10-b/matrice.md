# R10-B · Matrice avant et après

Les valeurs « avant » proviennent de la copie R10-A `adaeb907`. La colonne finale et les numéros des requêtes renvoient au code `999049f`, après le dernier changement applicatif. Chaque campagne possède sa propre base, ses propres numéros de requête et ses propres références. Les fichiers `AKxx/decisions.md` documentent les essais ciblés intermédiaires. On peut donc y rencontrer d’autres références que celles de la campagne finale.

## AK-15 · Historique

| Parcours | Avant sur R10-A | Sur la version finale |
| --- | --- | --- |
| 25 transactions effectuées | Dix lignes affichées, sans page suivante. Compteur bilingue. | Requêtes 8 à 10, trois pages de 10, 10 et 5 lignes au statut choisi. Le compteur annonce « 21 à 25 sur 25 transactions ». La suite est désactivée sur la dernière page. |
| Ouvrir sans code puis lire le reçu | La 25e ligne ne pouvait pas être atteinte par la liste. | N° 11 et 12, fiche `QA-261220-4B3D` et téléchargement à 200. Empreinte du PDF identique à celle du reçu `RCPT-711F6D-000001` en base. |
| Retour par le lien et par le navigateur | La sélection revenait à « Tous ». | Statut, page 3 et défilement vertical de 156 px retrouvés. Un second contrôle couvre le retour navigateur sur la page 2. Le partenaire retrouve sa page après ouverture de la création. |
| Recherche par code puis détail | Le premier correctif perdait encore le statut après les deux navigations. | L’opérateur passe par la recherche puis la fiche et revient à la page 2 filtrée. Voir `final/AK15/apres/retour-via-recherche.png`. Ce contrôle s’ajoute aux 40 du premier essai corrigé. |
| Date, partenaire et bénéficiaire | Filtrage par statut uniquement. | N° 14 à 16, trois consultations POST sans mutation. Une ligne retrouvée, une ligne après retour, puis aucun résultat avec un autre partenaire. Les noms ne passent pas dans l’URL. |
| 25 lignes puis une insertion | Doublon après la première page. Le compteur change en cours de parcours. | Les 25 références d’origine restent ordonnées et uniques. Le nouvel élément `QA-261220-F5B8` est annoncé séparément. N° 23, même page 2. N° 24, actualisation explicite et 26 résultats. |
| 100 transactions en attente | Témoin sans ajout, déjà parcourable par API directe. | Les dix pages de dix correspondent à l’ordre lu en base. Aucun doublon, aucune omission. |
| 500 lignes puis une insertion | La dixième ligne est relue et la dernière référence attendue manque. | Les 500 références sont retrouvées une seule fois. L’ajout `QA-261220-086E` apparaît lors de l’actualisation. La requête 85 retrouve la 501e ligne seule sur la page 51 dans Chrome. |
| Dates identiques et changements de statut | Tri par date seule. Le premier correctif contrôlait seulement le nombre de résultats dans la plage. | Intégration sur 500 lignes de même date, 50 pages de dix triées aussi par identifiant. Insertion antidatée, changement de statut et double changement à total égal provoquent une demande d’actualisation 409. |
| Isolation et largeur | La séparation de société existait déjà. | Bêta reste vide. La consultation partenaire utilise la portée de l’auteur. Aucun débordement de page à 390 px. La table peut défiler horizontalement. |

La lecture directe de la série de 500 utilise 25 lignes par requête lors du passage final pour rester sous la limite HTTP de la recette. Le premier balayage corrigé avait atteint le statut 429 à la page 46 avec dix lignes. La taille d’écran n’influence pas la taille des pages de l’application. Les tests d’intégration couvrent le parcours complet de dix en dix.

| Étape finale | Caisse Alpha, FCFA | Partenaire, FCFA | Écritures cumulées | Reçus |
| --- | ---: | ---: | ---: | ---: |
| Deux financements d’ouverture | 50 000 000 | 2 500 000 | 4 | 0 |
| 25 créations et 25 paiements | 49 975 000 | 2 475 000 | 154 | 25 |
| Après consultations et PDF | 49 975 000 | 2 475 000 | 154 | 25 |
| Ajout payé pendant la consultation | 49 974 000 | 2 474 000 | 160 | 26 |
| 100 en attente supplémentaires | 49 974 000 | 2 374 000 | 360 | 26 |
| 500 en attente au total | 49 974 000 | 1 974 000 | 1 160 | 26 |
| 501 en attente puis fin des lectures | 49 974 000 | 1 973 000 | 1 162 | 26 |

Ces écritures proviennent des préparations explicites par les services métier. Bêta reste à 50 000 000 FCFA. Le compte correspondant reste à zéro GNF. La série de 100 est incluse dans les 500. Le scénario finit avec 527 transactions, 527 empreintes de clé distinctes et 26 reçus. Voir `final/AK15/apres/etat-fin.json` et les trois CSV comptables à la racine.

## AK-19 · Lecture après erreur réseau

| Situation | Avant | Sur la version finale |
| --- | --- | --- |
| Préparation | Deux créations autorisées dans le banc. | N° 2 et 3, deux POST à 201. Références `TX-83729279` et `TX-20929508`. |
| Deux GET coupés puis clic sur le même code | Aucune nouvelle requête après le clic. | N° 17 et 18, coupures simulées sans statut HTTP. Le code reste affiché. N° 19, nouvelle lecture en cours puis 200 sur `TX-83729279`. |
| Réponse en retard | Risque de conserver une fiche d’une recherche antérieure. | N° 29, réponse initiale retenue après un 200 serveur. N° 30, la seconde référence répond 200 et reste visible. |
| Code absent | La reprise manuelle ne distinguait pas les causes. | N° 31, un seul GET à 404. Aucun POST supplémentaire. |

La préparation crédite le correspondant de 82 000 puis 164 000 GNF. Les sept relevés confirment un montant final de 246 000 GNF, deux ordres en attente, huit lignes cumulées, aucun reçu, deux caisses à 50 000 000 FCFA et le partenaire à 2 500 000 FCFA. Dès le second ordre, le même état est conservé pendant toutes les consultations.

## AK-20 · Invitation, accès et courriel

| Situation | Avant | Sur la version finale |
| --- | --- | --- |
| Invitation I1 et échec du transport | Le 201 ne distinguait pas l’issue de l’envoi. | N° 14, invitation créée à 201, état d’envoi en échec. Le destinataire vérifié utilise « Invitations reçues ». |
| Acceptation et révocation simultanées | Le 404 laissait la commande obsolète et un message anglais. | La requête 21 est retenue dans le banc. La 22 accepte à 200. Une fois libérée, la 21 obtient un vrai 404. Relecture, invitation acceptée et adhésion active, sans retrait des droits. |
| I2 dans une autre session | La vue initiale consultait seulement les demandes en attente. | N° 26 à 201 et 33 à 200. Actualisation de la vue de gestion, état obtenu du serveur et transmission soumise au transport fictif. |
| Révocation encore permise | La révocation d’une demande en attente fonctionnait. | N° 37 à 201 et 39 à 200. I3 révoquée, sans adhésion. |
| Invitation échue et messages d’actions successives | Échéance non reflétée, ancienne erreur encore visible après une autre action. | Les trois tests complémentaires vérifient l’affichage « Expirée », l’absence de suggestion de réponse pour la demande échue et le retrait des anciens messages. Voir `complement20/`. |

Les six relevés montrent deux invitations acceptées avec deux adhésions actives et une révocation sans adhésion. Les caisses restent à 50 000 000 FCFA chacune. Les quatre lignes d’ouverture sont inchangées. Aucun reçu ni transaction financière. Les envois sont simulés. Une soumission au transport ne prouve pas la réception du courriel.

## AK-21 · Création d’entreprise

| Situation | Avant | Sur la version finale |
| --- | --- | --- |
| Champs obligatoires | Trois messages déjà exploitables. | Aucun appel de création à vide. |
| Contact existant | Refus générique et exception non traitée. | N° 12, 409 associé au contact, focus sur le champ, autres valeurs conservées. N° 13, seul le contact est corrigé, 201 et une seule création. |
| Nom existant puis double conflit | Les deux refus produisaient aussi une exception. | N° 17 puis 18, 409 sur le nom, puis sur le nom et le contact appartenant à deux sociétés différentes. Messages français liés aux champs. |
| Correction intégrée à 390 px | Le serveur permettait déjà la correction. | N° 19 à 201. Cinq soumissions explicites au total, deux réussites, trois refus, aucune exception JavaScript. |

Les six états passent de deux à quatre sociétés et de deux à quatre adhésions de gestionnaire. Chaque 409 conserve le même effectif et les mêmes soldes. Les deux nouvelles sociétés commencent à zéro. Le journal reste à quatre lignes d’ouverture et aucun reçu n’est créé.

## Repérage

Les numéros sont propres au ticket et suivent l’ordre d’émission dans `requetes-finales.csv`, indépendamment de l’ordre de réception. Chaque sous-dossier `final/AKxx/apres` contient les écrans et `recette.json`. Le fichier `controles.csv` distingue « avant », « ciblée » et « finale ». Le bilan des 514 contrôles précédents est documenté dans `historique/decisions.md`. Les diagnostics des essais préparatoires restent séparés du calcul final.
