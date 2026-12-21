# R11 · Protocole et recette intégrée

## Périmètre vérifié

Le dépôt local Akera était propre, sur `fix/financial-integrity`, à `6faaf997e33edf77e814c2faa8930441b7ab7b89`. Son parent `805c03eab2c1cd46de88bd6f0fc68a332547e82f` est l’application R10-C.1. Le dernier changement de la référence ajoute neuf pièces de documentation. Les décisions consultées sont inventoriées dans `lectures.json`. Le SHA-256 du ZIP R10-C.1 correspond à la contre-vérification indépendante, `923f8e10d358fdddf8ca7aa6a7c40c14dbe2b019ce5eaf10a6f7f48bdb2d6e1f`.

Un témoin local isolé reproduit les défauts à la référence. Les corrections de création (`2f65836`), d’accord serveur (`1670f6c`), du formulaire (`c6508a3`) et du dernier gestionnaire (`ef3a549`) précèdent la campagne intégrée. La livraison ajoute seulement la documentation de recette. Le lanceur vérifie le commit, l’arbre, la propreté Git et les empreintes des 23 fichiers applicatifs et de tests modifiés avant et après chaque exécution finale. La révision et l’arbre attendus sont `ef3a54912c41ddfc49adb8672016feb7c1f55dda` et `fb0f9b62292050336b9a535dd0d16993fba81cf6`.

Node 24.14.1, MongoDB 7.0.26 en répliques locales jetables, serveurs de test en boucle locale et Redis dédiés. Chrome 159.0.8154.112 piloté par Playwright local, le plugin Browser spécialisé n’étant pas disponible. Données fictives. Pas d’envoi de message réel, de publication, de migration ou de traitement de suppression hors laboratoire.

## Tests automatisés

| Suite | R10-C.1 | Ajouts R11 | Réussis |
| --- | ---: | ---: | ---: |
| Jest, 80 suites | 513 | 0 | 513 |
| Vitest, 43 fichiers | 374 | 9 | 383 |
| Intégration MongoDB | 150 | 25 | 175 |
| Contrat | 1 | 0 | 1 |
| **Total** | **1 038** | **34** | **1 072** |

Les 25 ajouts MongoDB se répartissent en 10 cas de codes, 3 de dépôt lié et 12 de collecte correspondante. Les 9 ajouts Vitest couvrent l’offre et le formulaire (7) puis les confirmations de départ (2). Les marqueurs du journal MongoDB sont des observations des tests. Ils ne s’ajoutent pas au total. Aucune suppression de cas historique. Des fixtures et doubles fournissent le taux daté, les champs d’accord et les index réellement concernés. L’essai de doublon sans lien avec le code utilise un autre index. Les contrôles spécialisés couvrent l’index du code. La politique de lecture, d’intention, de gel et de règlement reste exercée.

Les extraits `tests/reference` contiennent les bilans et les libellés disponibles dans les journaux R10-C.1. Le vérificateur rapproche 80 noms de suites Jest et 149 libellés MongoDB présents dans les deux journaux. Les totaux complets proviennent des bilans des lanceurs. Le filtre de secrets omet dans les deux versions le libellé AK-11 contenant les mots anglais « bearer and ». Le passage supplémentaire `tests/mise-au-point/sessionLifecycle.log` confirme ce cas sous le même commit, hors cumul. Les journaux Vitest agrégés n’énumèrent pas les noms individuels.

La construction de production aboutit. Le fichier principal atteint 851,45 kB et 241,70 kB gzip. Vite signale la taille du paquet. ESLint compte zéro erreur et un avertissement préexistant dans `ReconciliationPage.tsx`, ligne 54. Des avertissements Node et Mongoose de dépréciation demeurent dans les journaux.

## Chrome

| Famille | Contrôles réussis | Pièces de l’archive |
| --- | ---: | --- |
| R07, R08 y compris R08.1, R09, AK-07, 11, 12, 13 | 514 | `historiques/` |
| AK-15, 19, 20, 21 | 138 | `historiques/` |
| Historique de 500 lignes | 68 | `historique500/` |
| Charge, quota réel et réponses simulées | 64 | `chrome/` et `synthese.json` |
| AK-14 et AK-26 | 146 + 52 | `or/` et `ak26/` |
| Équipe, adhésions et gel | 48 + 25 + 19 | `equipe/`, `adhesions/` et `gel/` |
| **Historique** | **1 074** | [Rapport historique](historiques/decisions.md) |
| R11, codes et offres | 14 | `finance/apres/` |
| R11, sessions, sonde API d’expiration et départs | 17 | `session/apres/` |
| **Total** | **1 105** | `executions.json` |

Dix-sept des dix-neuf scripts Chrome historiques sont inchangés. Les deux versions d’origine modifiées sont conservées dans `laboratoire`. Le vérificateur compare les lignes ajoutées aux scripts. Aucune assertion historique retirée.

- R08 vérifie cinq rejeux volontaires sur le résultat initial. Ensuite, le pilote republie le taux de 82 000 et lance une **nouvelle opération volontaire**. Le contrôle préalable détecte la nouvelle version malgré le prix identique. Le pilote accepte la republication et ressaisit le PIN, tout en contrôlant le nombre d’envois avant cette validation.
- AK-19 prépare deux collectes via API. Il fournit désormais la version d’offre et les contre-valeurs de 5 000 et 10 000 FCFA. Les 27 contrôles de recherche sont conservés.

## Rapprochements et limites

Les exports `equilibre.csv` et `equilibre.json` ventilent les lignes suivant les dimensions indiquées, sans compensation entre sociétés ou devises. Les six séries historiques représentent 2 490 lignes réparties en 1 123 groupes. Les 76 lignes de `finance/ecritures.csv` incluent le témoin et les états successifs. Chaque référence, intention, variation de solde et reçu attendu est contrôlé séparément sur les parcours critiques. La colonne du code peut être vide pour un financement ou un mouvement de collecte. Dans la série Chrome R11, la collecte est rapprochée par son unicité, la clé abrégée, les deux lignes supplémentaires et la variation GNF. Les essais MongoDB documentent séparément l’ordre et les écritures. Les comptes de laboratoires différents ne se cumulent jamais.

Les 50 pages de 10 retrouvent 500 références uniques malgré une insertion. Le rang 250, la position de défilement et la nouvelle première référence sont contrôlés. [Le rapport de pagination](historique500/decisions.md) détaille les 58 appels, les 1 006 lignes et le solde de 1 999 000 FCFA. Dans AK-15, le reçu téléchargé de la 25e transaction est rapproché de neuf relevés de cette même exécution.

Au démarrage, quatre lectures sont mesurées sur chacune des deux campagnes normales de 100 appels, sans 429. La fenêtre courte de test produit un refus réel. Les variantes injectent séparément les erreurs d’en-tête et le refus d’écriture. Après coupure du 201 de l’ordre `QA-261221-5F20`, le départ, les demandes et le retour conservent un seul ordre de 1 000 FCFA et un solde de 119 000 FCFA. Les parcours de gel vérifient séparément le refus d’écriture et la consultation du résultat antérieur.

## Incidents de banc et mesures exclues du cumul

- Les six échecs ciblés du formulaire de collecte et l’échec distinct de la confirmation de départ au témoin, les passages ciblés, les témoins Chrome, les essais de préparation et les traces instrumentées restent hors cumul. Les scripts des sondes et les détails sont décrits dans les décisions par sujet.
- R08 s’est interrompu après 33 contrôles en attendant un POST bloqué par l’écran de nouvelle offre. Un ajustement intermédiaire cherchait ce bouton avant la vérification du taux. Les deux tentatives sont conservées sous `tests/mise-au-point` et le pilote final suit la chronologie du formulaire.
- AK-11 a dépassé le délai d’attente du bouton de téléchargement dans un autre onglet. Le pilote des variantes s’est arrêté après le contrôle d’incertitude de l’écriture 429, avant la capture suivante. Sa cause précise reste inconnue. Le rejeu séquentiel des deux pilotes inchangés a abouti. Les passages interrompus ne sont ni additionnés ni présentés comme des réussites.
- Les écritures concurrentes, les conflits MongoDB et la validation sont réels dans le laboratoire. Les candidats de code et les barrières de concurrence sont contrôlés. Les coupures, le signal de commit incertain après validation réelle, certaines expirations et réponses HTTP sont provoqués. Les mandats et l’écoulement des délais longs sont simulés. Aucun téléphone physique, trafic réel, contrôle multi-instance de reprise à échéance ou test de capacité en production.
