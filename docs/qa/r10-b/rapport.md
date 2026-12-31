# Akera · R10-B · Historique et récupération après erreur

**Avis de recette locale favorable pour les quatre tickets.** Les contrôles sur données fictives n’ont montré ni lecture privée réussie après déconnexion confirmée, ni création financière renvoyée automatiquement, ni perte d’intention, ni mauvaise affectation, ni double effet. Ce constat vaut pour les scénarios rejoués. Il ne valide ni un déploiement ni la clôture de R10.

Branche `fix/financial-integrity`. La référence R10-A `adaeb90709bf95a375bfbe4354e739e97106154d` inclut R09 et R08.1. La version testée est `999049fe7ce8db04e87070b53752896478f50555`. La livraison ajoute seulement les documents de recette après cette version. Le dossier local est resté sur cette branche, sans push, fusion ou mise en production. Aucun travail sur R10-C.

## Résultats de la recette

| Ticket | Verdict | Avant | Final | Observation déterminante |
| --- | --- | ---: | ---: | --- |
| AK-15 · Historique | GO local | 14/25 | 41/41 | La 25e ligne s’ouvre sans code. Son PDF concorde avec le reçu enregistré. Le retour rétablit filtres, page et défilement. |
| AK-19 · Correspondants | GO local | 22/27 | 27/27 | Après deux lectures interrompues, le même code donne un nouveau GET à 200 sur action explicite. Une réponse tardive ne remplace pas la fiche en cours. |
| AK-20 · Invitations | GO local | 15/25 | 25/25 | Après acceptation dans une autre session, la tentative de révocation obsolète reçoit un 404. Le gestionnaire retrouve l’adhésion active. La boîte du destinataire reste utilisable malgré l’échec d’envoi. |
| AK-21 · Entreprise | GO local | 32/45 | 45/45 | Les conflits sur le nom, le contact ou les deux conservent les valeurs. Les erreurs sont en français et le focus atteint le premier champ concerné. Deux corrections explicites donnent chacune une seule création. |
| Total des scénarios R10-B | **GO local** | **83/122** | **138/138** | Aucune exception JavaScript relevée dans les parcours finaux. |

L’écart entre les nombres de contrôles avant et après vient d’AK-15. Les étapes qui dépendaient de la pagination sont devenues accessibles après correction. La recette finale ajoute aussi le retour depuis une fiche trouvée en passant par la recherche. Les 137 contrôles des essais ciblés après correction sont conservés séparément.

### Fiabilité des listes

Le serveur trie par date puis identifiant, tous deux décroissants. Pour chaque série, les références lues page par page ont été comparées dans l’ordre à celles attendues en base. Les jeux de 25, 100 et 500 ont rendu respectivement 25, 100 et 500 références distinctes, sans omission. Avec une insertion après la première page sur les jeux de 25 et 500, la série initiale est restée intacte. L’ajout a été signalé puis intégré à l’actualisation. La dernière page à 501 résultats contient une seule ligne.

Le parcours Chrome reste à dix lignes par page. Pour 500 lignes, le balayage API utilise des pages de 25 afin de respecter la limite du serveur. Un essai MongoDB indépendant vérifie 50 pages de dix à horodatage identique. Si un changement déplace des résultats dans la série, le serveur peut interrompre la lecture par un 409 et proposer une actualisation. Les cas vérifiés incluent un ajout antidaté et deux changements de statut à total constant. Les limites de cette détection sont détaillées dans les [décisions](decisions.md).

### Rapprochement financier

Les quatre recettes finales totalisent 181 événements réseau, 29 relevés de base et 1 178 lignes de journal distinctes à l’intérieur de leurs campagnes. Les 64 regroupements par relevé, société et devise sont équilibrés. Les soldes sont comparés à leur relevé précédent au sein de chaque campagne.

- AK-15 finit avec 527 transactions, 527 empreintes de clé distinctes et 26 reçus. Les lectures et le téléchargement n’ont changé ni les écritures ni les soldes. Une collision de code lors de la préparation finale a été refusée par l’index unique. Le banc a confirmé l’absence de ligne pour la clé avant de reprendre la préparation. Les montants concordent. Le risque de refus par collision du générateur existant reste à suivre.
- AK-19 compte deux ordres explicites de préparation et six tentatives de lecture. Le solde correspondant reste à 246 000 GNF après les deux ordres. Aucun reçu ni débit supplémentaire.
- AK-20 se termine avec deux invitations acceptées, deux adhésions actives et une demande révoquée sans adhésion. Les caisses restent inchangées.
- AK-21 se termine avec quatre sociétés dont deux nouvelles à solde nul. Les trois réponses 409 n’ont créé aucune entreprise. Le journal d’ouverture est inchangé.

Consulter la [matrice avant et après](matrice.md) pour les numéros des requêtes et les références de la campagne finale. Les références des campagnes indépendantes ne doivent pas être rapprochées entre elles.

## Régression sur la version finale

Les 17 exécutions ont été encadrées par un contrôle de la révision et des empreintes des 41 fichiers de code et de tests modifiés. Les passages antérieurs, y compris ceux qui chevauchaient une modification, sont exclus de ce bilan.

| Suite | Référence R10-A | Réussis en R10-B | Ajout |
| --- | ---: | ---: | ---: |
| Serveur Jest | 498 | 507 | 9 |
| Interface Vitest | 239 | 261 | 22 |
| Intégration MongoDB | 102 | 109 | 7 |
| Contrat | 1 | 1 | 0 |
| **Total** | **840** | **878** | **38** |

Compilation TypeScript et construction Vite réussies. ESLint signale zéro erreur et l’avertissement déjà présent dans `ReconciliationPage.tsx`, ligne 54, colonne 9. Le signalement Vite sur la taille des blocs reste visible dans le journal de construction. Les [décisions](decisions.md) détaillent les assertions modifiées, les essais intermédiaires en échec, les conditions de mise à niveau et le retour arrière. Aucun test de référence supprimé.

Les sept campagnes Chrome précédentes ont été rejouées sur la même version. Les 514 contrôles historiques sont distincts des 138 contrôles R10-B.

| Campagne | Contrôles réussis |
| --- | ---: |
| R07 · Contexte financier | 35/35 |
| R08 · Reprise et idempotence | 151/151 |
| R09 · Conditions financières et preuves | 61/61 |
| AK-07 · Comptes homonymes | 26/26 |
| AK-11 · Déconnexion et sessions | 39/39 |
| AK-12 · Expiration et reprise | 60/60 |
| AK-13 · Contrepassation et reçus | 142/142 |
| **Total historique** | **514/514** |

Les [résultats historiques](historique/decisions.md) documentent les rapprochements et la comparaison avec les scripts précédents. La [synthèse JSON](preuves.json) donne les volumes par campagne.

## Portée et limites

Les recettes utilisent Chrome automatisé sur ordinateur, des fenêtres redimensionnées, des API locales et des bases MongoDB jetables. Les réponses HTTP de conflit et les lectures réussies proviennent des services locaux. Les coupures, la rétention de réponses et le transport de courriel sont simulés. Aucun envoi externe. La remise effective d’un message, les téléphones physiques, une infrastructure distribuée, les volumes au-delà du jeu testé et la création simultanée de la même entreprise depuis deux postes ne sont pas validés.

La revue du code confirme que la recherche nominative est une consultation malgré son verbe POST. La reprise de lecture reste séparée des créations. La borne d’historique ne donne aucun droit et le contexte de retour reste en mémoire. Un rechargement complet ne restaure pas les critères nominatifs. La déconnexion hors ligne conserve les limites documentées en R10-A. Les décisions de clôture R08.1 et l’accord explicite R09 restent obligatoires avant toute ouverture des créations.
