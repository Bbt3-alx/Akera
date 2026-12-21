# R11 · Matrice avant et après

Référence `6faaf997`, application `ef3a5491`. Les chemins courts de la dernière colonne sont relatifs au répertoire principal de l’archive. Les passages avant et après utilisent des bases indépendantes. Une propriété démontrée seulement après correction est signalée comme telle.

## Création et preuves

| Cas | Avant | Après | Où vérifier |
| --- | --- | --- | --- |
| Préparation des grands historiques | AK-15, rangs 156 et 471. H50, rangs 309, 340 et 377. Cinq aides du pilote après vérification qu’aucun ordre n’existait sous la clé | Les séries se terminent. Le test déterministe indépendant du banc impose le conflit sans relance extérieure | `reference.json`, `historique500/decisions.md`, `historiques/decisions.md` |
| Deux intentions, 1 000 puis 2 200 FCFA | E11000 sur le second code. Reste 119 000 FCFA | Deux références, quatre lignes, 116 800 FCFA. La seconde intention est stable | `codes/tentatives.csv` et `codes/releves.csv` |
| Second ordre dans Chrome | 409, une seule transaction au total | 201, deux transactions distinctes au total et un seul POST du second ordre | `finance/bilan.json` |
| Trois collisions successives, même intention en concurrence | La création pouvait échouer dès la première collision | Une création et un débit, y compris après relecture | `codes/observations.json` |
| Cinq collisions de suite | Erreur au premier conflit | Refus borné. Zéro réservation, ordre, reçu ou écriture résiduelle | `codes/ordres.csv`, `codes/journal.csv` |
| Autre index, erreur ultérieure ou résultat de commit incertain | Absence de preuve pour les nouveaux cas | Aucun nouveau tirage aveugle. Résultat du commit incertain retrouvé par sa clé | `codes/diagnostic.log`, `codes/observations.json` |
| Ancienne transaction et autre entreprise | Index global et codes historiques existants | Référence inchangée, paiement et accès au reçu vérifiés. Séparation des entreprises conservée | `codes/decisions.md`, `codes/http.csv` |
| Dépôt lié interdevises | 201 possible sans accord | Contrôle avant tout crédit. Arrondi à la demi-unité vers le haut, nouveau contrôle après collision | `codes/temoins.log`, `codes/observations.json` |

## Collecte de 82 000 GNF

| Cas | Avant | Après | Où vérifier |
| --- | --- | --- | --- |
| Nouveau taux validé en premier | 201 et promesse de 5 125 FCFA sans accord renouvelé | 409 sur la proposition de 5 000. Solde et journal inchangés. Accord renouvelé nécessaire | `finance/controles.csv`, `taux/matrice.csv` |
| Collecte validée en premier | Garantie déjà observée | Offre de 5 000 FCFA conservée après publication, lecture et rejeux | `taux/ordres.csv` |
| Montants, sens, devise, société ou date d’offre incohérents | Accord absent ou incomplet accepté dans les reproductions | Refus. Même une nouvelle version avec contre-valeur identique requiert un accord renouvelé | `taux/matrice.csv`, `tests/mise-au-point/ui-avant.log` |
| Collision suivie d’un changement de taux | Reprise possible sur le nouveau prix | Toute tentative relit et confronte l’accord. Aucune conversion sur l’offre caduque | `taux/apres.json` |
| Gel concurrent et collision puis gel | Les refus de gel existaient | Pas de création si le gel gagne. Si la collecte gagne, preuve antérieure consultable et règlement bloqué | `taux/releves.csv` |
| Fermeture et arrivée tardive | Offre caduque susceptible d’être engagée | Intention clôturée, création tardive refusée | `taux/matrice.csv`, `historiques/R08/recette.json` |
| Renoncer et accepter | Absence de comparaison de l’accord initial avec le montant modifié | Brouillon conservé, PIN effacé. Nouvelle action et nouveau PIN exigés | `finance/apres/03-changement.png` à `05-renoncement.png` |
| 201 perdu, troisième taux à 91 000 | Pas de témoin identique au nouveau parcours à double confirmation | Recherche seule. Une collecte, deux lignes GNF, aucune nouvelle promesse, aucun paiement | `finance/requetes.csv`, `finance/ordres.csv` |
| Paiement, puis deuxième tentative | Cas ciblé après confirmation non accessible au témoin | Un seul débit de 5 125 FCFA, même empreinte de reçu après le refus | `taux/releves.csv`, `taux/ordres.csv` |

## Sessions et continuité

| Cas | Avant | Après | Où vérifier |
| --- | --- | --- | --- |
| Deux 401 anciens | Traces individuelles insuffisantes | Toujours non déterminés. Aucun changement de quota ou d’authentification | `session/sources.json` |
| Restauration et deux onglets | Aucun refus inattendu | Aucun refus inattendu. Deux refus réels déclenchés et un simulé, classés séparément | `session/refus401.csv` |
| Retour du dernier gestionnaire | Phrase ordinaire ambiguë | Reprise puis réactivation exigées avant de demander le retour. Texte ordinaire maintenu en cogestion | `session/avant` et `session/apres`, cas 02 à 04 |
| R07 à R10-C.1 | 1 038 tests et 1 074 contrôles Chrome de référence | Toutes les suites rejouées sur le même arbre applicatif. Les ajouts R11 sont ventilés dans le protocole | `executions.json`, `tests`, `recette.md` |
