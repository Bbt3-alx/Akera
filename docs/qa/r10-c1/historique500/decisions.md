# Historique · Régression AK-15 sur la version finale R10-C.1

Le script livré dans R10-B.1 a été rejoué sans modification. Les 68 contrôles appartiennent aux 784 contrôles Chrome de référence. Leurs libellés, leur ordre et leur résultat concordent avec la série R10-B.1. Les relevés de cette série R10-C.1 proviennent d’une seule base de test neuve.

| Mesure | Observation |
| --- | --- |
| Révision | `805c03eab2c1cd46de88bd6f0fc68a332547e82f` |
| Lanceur | `h50-11cef4593f9b4902a9f7922b9abef86c` |
| Scénario | `h50-apres-8155f778dfe65edfaa26` |
| Passage UTC | 2026-12-21T00:32:09+00:00 à 2026-12-21T00:32:53+00:00 |
| Environnement local | Chrome 159.0.8154.112 sur ordinateur, 1 366 × 768, Node v24.14.1, MongoDB 7.0.26 |
| Contrôles réussis | 68/68 |
| Appels API comptés | 58, tous à 200 |
| Parcours filtré de 50 pages | 8859 ms |
| Lectures restantes sur 100 | 94 en page 1, 44 en page 50, 43 après actualisation |
| Refus 401 et 429 | Aucun |
| Détail du rang 250 | `QA-261221-26EC`, retour page 25 à 325 px |
| Insertion après la page 10 | `QA-261221-2C12` |
| Collisions de code, rangs de préparation | 309, 340, 377 |

Le gestionnaire ouvre l’historique d’Alpha Démo et sélectionne « En attente ». Les cinquante réponses paginées et les dix lignes du tableau de chaque page sont rapprochées de l’ordre MongoDB. La série contient exactement 500 références distinctes. Le filtre reste actif. Le banc clique 49 fois sur « Suivante » sans attente artificielle, changement de taille ni remise à zéro du quota de lecture pendant la navigation. À la page 25, le retour depuis le détail retrouve les mêmes lignes et la position de défilement à deux pixels près.

L’ajout par le service local intervient après la dixième page et avant la lecture de la onzième. Les quarante pages suivantes le signalent séparément. Le bouton « Actualiser » charge ensuite la transaction ajoutée et les neuf premières de la série précédente, pour un total de 501 transactions. Le champ `exact` de cette dernière vue compare les données à l’ordre initial. Le vérificateur contrôle le nouvel ordre indépendamment.

Les écritures d’initialisation et les 500 créations sont préparées par les services locaux avant le premier appel depuis le navigateur. Chaque création de 1 000 FCFA produit un débit et un crédit. Le solde partenaire passe de 2 500 000 à 2 000 000 FCFA puis à 1 999 000 FCFA avec l’insertion contrôlée. Les 1 006 lignes finales sont équilibrées. Les deux caisses restent à 50 000 000 FCFA chacune. Le correspondant reste à zéro GNF. Aucune collecte, aucun retrait, aucun reçu et aucune mutation liée à la lecture. Le rapprochement d’un reçu payé relève de la campagne AK-15 distincte.

En cas de collision de code, le banc vérifie que la clé n’a produit aucune ligne et réutilise cette clé en préparation. Cette procédure de préparation reste distincte de l’application. Le générateur de codes et les règles de création sont inchangés.

La recette utilise Playwright avec Chrome, le plugin Browser étant absent. La fenêtre de bureau ne représente pas un appareil mobile réel. Les appels comptés excluent le chargement des fichiers statiques et les prévols CORS. Les compteurs proviennent des en-têtes observés par le banc. Le banc a compté 0 avertissement et 2 erreurs de chargement après blocage volontaire des polices distantes. Aucune exception JavaScript de l’application.

Les cinq relevés MongoDB, les sept captures et la trace JSON sont regroupés sous `apres`. Le filtrage de sortie n’a gardé que le code de fin dans `apres/chrome-brut.log`. `apres/chrome.log` est reconstruit depuis les contrôles de `apres/recette.json` et identifié comme tel. La commande `python -B -X utf8 verifier.py` recalcule les cinq CSV et la synthèse à partir des pièces de cette campagne, sans réseau ni dépôt.
