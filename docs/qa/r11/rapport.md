# R11 · Codes de transaction et taux des collectes

Sur la version `ef3a54912c41ddfc49adb8672016feb7c1f55dda`, le second ordre passe malgré une collision imposée. La collecte de 82 000 GNF reste sans effet quand l’offre de 5 000 FCFA devient caduque. Le correspondant doit approuver les 5 125 FCFA avant que cette nouvelle contre-valeur engage l’entreprise.

| Sujet | Verdict local | Éléments décisifs |
| --- | --- | --- |
| Codes | Conforme dans les cas testés | Deux ordres distincts, deux débits attendus. Pour une intention rejouée, un seul ordre et un seul effet. Cinq collisions confirmées consécutives aboutissent à un refus sans résidu. |
| Taux | Conforme sur les conversions automatiques des deux voies | Les deux ordres de validation sont exercés avec un conflit d’écriture MongoDB. Une création validée garde sa contre-valeur, même après une coupure puis une nouvelle publication du taux. |
| 401 | Les deux incidents historiques restent non déterminés | Aucun refus spontané dans la sonde de session. Les refus provoqués et les réponses injectées sont identifiés séparément. |
| Régression | Conforme dans le laboratoire | 1 038 tests et 1 074 contrôles Chrome historiques, plus 34 tests et 31 contrôles R11. Build abouti. ESLint conserve un avertissement connu. |

Aucun double effet, engagement nouveau sans accord sur les voies automatiques, reçu historique altéré ou perte de référence détecté sur le passage final. Le témoin reproduit bien un engagement sans accord. Il est isolé de la livraison applicative.

## Un nouvel ordre, un seul envoi

Sur la référence, cinq collisions avaient été absorbées par les pilotes de préparation. La reproduction indépendante impose le même candidat à deux ordres. Le second échoue sans l’aide du banc. La correction conserve les index et les formats. Seul le rejet définitif de l’insertion pour le code candidat permet un nouveau tirage, au plus cinq propositions en tout. Une transaction MongoDB neuve reprend les contrôles d’accès, d’intention et d’offre. Un autre index ou une validation incertaine ne déclenche aucune régénération du code.

Dans Chrome, le premier ordre de 5 000 FCFA porte `QA-261221-9646`. Pour le second, saisi à 82 000 GNF, le navigateur émet un seul POST. Après rejet du premier candidat, le serveur conserve la même clé et produit `QA-261221-1C8C`. Chaque ordre débite 5 000 FCFA. Le partenaire passe de 2 500 000 FCFA avant les deux ordres à 2 495 000 puis 2 490 000 FCFA. Les deux ordres en attente ne donnent lieu à aucun reçu. Les caisses d’Alpha et de Bêta restent à 50 000 000 FCFA chacune.

Les preuves de rapprochement figurent dans `finance/ordres.csv`, `finance/soldes.csv` et `finance/ecritures.csv`. [L’analyse des codes](codes/decisions.md) détaille les index, le paiement d’un ancien ordre, les reçus, l’autre entreprise, les échecs de commit simulés et la voie du dépôt lié.

## Quand le prix engage l’entreprise

Le serveur confronte l’accord aux conditions courantes dans la transaction qui enregistre la collecte. La publication du taux, la création et le gel écrivent sur le même document de société. Un conflit oblige à reprendre les lectures sous le verrou commun. Pour une opération déjà enregistrée, le résultat initial est recherché avant toute nouvelle tarification.

Dans Chrome, une publication à 80 000 GNF pour 5 000 FCFA intervient entre l’envoi du formulaire et son arrivée au serveur. Le refus 409 ne crée aucune collecte. L’écran compare 5 000 et 5 125 FCFA, conserve les deux devises et le brouillon, efface le PIN et propose de renoncer. L’acceptation seule n’envoie rien. Après confirmation et nouvelle saisie du PIN, le serveur crée `TX-66810163`. La réponse 201 est coupée. Après passage à 91 000, la vérification en lecture seule retrouve cette collecte à 80 000 et sa promesse de 5 125 FCFA. Les fonds détenus passent de 0 à 82 000 GNF. La caisse reste inchangée. Aucun reçu de paiement n’est attendu à la création.

Une seconde expérience, indépendante du navigateur, va jusqu’au règlement. Dans `taux-avant`, le changement de taux gagne la concurrence. Après le refus, la caisse reste à 20 000 FCFA. Elle ne passe à 14 875 FCFA qu’au paiement de `TX-17498030` après nouvel accord. La tentative de second règlement laisse ce solde et l’empreinte de l’unique reçu intacts. Dans l’ordre inverse, l’engagement initial de 5 000 FCFA est conservé. Voir [le contrat de change](taux/decisions.md) et, dans l’archive, `taux/matrice.csv`, `taux/ordres.csv` et `taux/releves.csv`.

## Sessions et départ

Le signalement original ne permet pas d’associer les deux 401 à une heure, un acteur, une expiration ou une révocation. Les essais contrôlés distinguent une demande volontaire sans authentification, un jeton de laboratoire expiré et un refus injecté côté navigateur. La restauration et les deux onglets sont exercés. L’authentification et les quotas sont inchangés. [Le diagnostic](session/decisions.md) indique les informations non sensibles à relever en cas de récidive.

La confirmation du dernier gestionnaire explique qu’un dirigeant devra d’abord demander la reprise. Le retour ne peut être demandé au gestionnaire en poste qu’après réactivation. Le texte du départ ordinaire, la date estimée, le délai de 60 jours, le dossier protégé et la confirmation restent en place.

## Conditions et limites

- Les anciens clients qui créent une conversion automatique doivent fournir l’accord. Le serveur conserve la lecture des résultats acquis. Le parcours manuel du gestionnaire avec deux montants explicitement fixés et les dépôts sans conversion conservent leurs règles propres.
- La voie historique `/transactions/collections` conserve son idempotence par opération de compte, société, auteur et clé. Elle ne possède pas l’interface de clôture R08 des trois créations avec intention. Cette voie peut accepter la même chaîne comme clé opaque et n’applique pas les décisions de clôture R08. Utiliser la même chaîne sur deux routes métier différentes ne constitue pas un mécanisme de reprise interroute. Ne pas changer de route pour récupérer une opération incertaine.
- L’espace de 65 536 suffixes par préfixe et jour demeure fini. La limite de cinq essais est une borne de sécurité. Les essais ne mesurent ni une fréquence de collision en production ni un débit maximal.
- Les réserves de R10-C.1 sur l’admission d’un dossier entre instances, les pannes avant enregistrement, le contrôle des mandats et la conservation restent ouvertes. Suppression limitée à une réplique de test. Aucune autorisation de mise en service ne découle de cette recette.
- La [matrice](matrice.md) et le [protocole](recette.md) distinguent les simulations, les passages interrompus et les limites de la preuve locale. Aucun push, merge, déploiement ni travail R12.
