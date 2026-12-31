# AK-15 · Cinquante pages dans Chrome

## Contrôle de la livraison R10-B

Le ZIP local `Akera-R10-B-f3d72330.zip` a été extrait dans un dossier indépendant après comparaison de son SHA-256 avec le compagnon et la valeur de livraison. Le contrôle CRC a réussi. Les 462 fichiers extraits correspondent à la copie locale de ces pièces. Les 461 empreintes du manifeste sont valides. Après lecture du vérificateur principal et revue des imports et appels des six modules, le lancement sous Python avec assertions actives a réussi. Voir `controle-r10b.log` et `controle-r10b.json`.

| Chemin dans le ZIP de référence | Transaction | Reçu | Relevés MongoDB concordants |
| --- | --- | --- | ---: |
| AK15/avant | Aucune ouverture de la 25e ligne | Aucun téléchargement | Sans objet |
| AK15/apres | QA-261220-7678 | RCPT-7D9CB7-000001 | 9/9 |
| final/AK15/apres | QA-261220-4B3D | RCPT-711F6D-000001 | 9/9 |

Les deux campagnes corrigées ont des bases différentes. Dans chacune, le code, le numéro et le SHA-256 du PDF téléchargé correspondent ensemble à tous les relevés postérieurs au paiement, y compris le relevé initial des 25 paiements et le relevé final. Le ZIP ne contient pas les PDF bruts. La comparaison utilise les empreintes enregistrées lors du téléchargement et de la lecture de la base. Aucun défaut de rapprochement sur le ZIP local. La copie synchronisée signalée à distance reste hors du constat. Une copie incomplète ou un rapprochement entre campagnes ne peuvent être attribués au logiciel avec les éléments disponibles.

Le vérificateur de ce dossier compare les extraits fournis sans autre dépendance. Avec le ZIP R10-B d’origine disponible, la commande `python -B -X utf8 verifier.py <chemin-du-ZIP-R10-B>` refait aussi la comparaison dans cette archive en lecture seule.

## Parcours R10-B.1

Le lanceur final h50-d2af3e4db590495a8c3ec293b5d81f5e sur la révision d555f3b5214c1e1b2de41158a538b5f9859acaa6 correspond au passage h50-apres-fbf5343f28e8237f4fe4. Le fichier `apres/execution.json` est la copie exacte des métadonnées du lanceur. Les horaires du scénario doivent être compris dans cette exécution. Les empreintes du script, des métadonnées, de la trace et du journal brut figurent dans `resultats.json`. Le filtrage des sorties n’a conservé que `Exit h50 0` dans `apres/chrome-brut.log`. Le journal `apres/chrome.log` est explicitement reconstruit depuis les 68 verdicts de `recette.json` de cette seule exécution. Le vérificateur le recalcule intégralement.

Chrome sur ordinateur à 1 366 × 768, géré par Playwright. Le plugin Browser était indisponible. Vite et API locaux, MongoDB jetable. Chaque passage a un identifiant propre et une base indépendante. Les services métier préparent 500 créations en attente, hors HTTP. Le gestionnaire se connecte dans le navigateur et ouvre l’historique avec le filtre « En attente ». Sur cette fenêtre neuve, la page initiale sans filtre, la connexion et la consultation du détail participent au volume total. Les réponses aux prévols CORS et les fichiers statiques ne sont pas comptés. Seules les métadonnées nécessaires des échanges API sont conservées. Les compteurs proviennent des en-têtes observés par Playwright. Leur observation ne prouve pas leur disponibilité à un script de la page.

| Version | Identifiant | Contrôles | Appels API | Temps du parcours en ms | Restant page 1 | Restant page 50 | Après actualisation | HTTP 429 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| avant | h50-avant-875fb550a9f277e59049 | 68 | 58 | 8715 | 93 | 43 | 42 | 0 |
| apres | h50-apres-fbf5343f28e8237f4fe4 | 68 | 58 | 14652 | 94 | 44 | 43 | 0 |

Du choix du statut au dernier affichage, le scénario clique 49 fois sur « Suivante ». Chaque page fournit dix lignes à la fois dans le DOM et dans la réponse du serveur. Le relevé des 500 rangs de chaque passage dans `ordre.csv` confirme l’ordre MongoDB, l’unicité des références et l’absence de perte. Les requêtes, leurs horaires relatifs et les valeurs de quota sont dans `requetes.csv`. Aucune pause artificielle, remise à zéro de compteur ou modification de taille de page. Les délais techniques correspondent à la disponibilité des vues attendues et aux prises de preuve. La réussite sur une fenêtre neuve ne préjuge pas de la disponibilité du même budget après d’autres usages.

Après la page 10, le service crée une transaction de plus sans interrompre la consultation. Les 40 pages suivantes annoncent cette nouvelle ligne séparément. À la page 25, le gestionnaire ouvre la fiche du rang 250 puis revient via « Retour à la liste ». Après la page 50, le clic sur « Actualiser » retrouve l’ajout en tête et porte le compteur à 501. Le champ `exact` compare la page affichée à la série initiale. Il est donc faux pour la nouvelle première page. Cette page est vérifiée séparément avec l’ajout suivi des neuf premiers éléments d’origine.

| Version | Rang 250 | Position retrouvée en px | Ajout | Collisions de code, rangs de préparation |
| --- | --- | ---: | --- | --- |
| avant | QA-261220-CBA7 | 325 | QA-261220-5EA1 | 176, 312, 428 |
| apres | QA-261220-9556 | 325 | QA-261220-F973 | 361, 367 |

Les deux caisses restent à 50 000 000 FCFA. Le solde partenaire passe de 2 500 000 à 2 000 000 FCFA pendant la préparation. Il atteint 1 999 000 FCFA après l’insertion. Le correspondant reste à zéro GNF. Les 501 transactions ont des codes et empreintes de clé distincts. Le journal comporte quatre lignes d’ouverture et deux par création, soit 1 006 lignes. Le détail par société et référence figure dans `journal.csv`. Aucun reçu, retrait ou collecte. Les relevés encadrant les lectures sont inchangés hors insertion volontaire.

Le générateur existant peut produire une collision rejetée par l’index unique. Dans le banc seulement, le service est rappelé avec la même clé de préparation après vérification qu’aucune ligne n’a été inscrite pour cette clé. Le vérificateur recalcule les empreintes de toutes les clés de préparation et les écritures correspondantes. Le format des codes et le comportement des créations dans l’application sont inchangés.

Le premier essai de préparation de ce banc avait signalé comme erreur de console le blocage volontaire de la feuille de style externe des polices. Le banc identifie maintenant précisément cette ressource et son erreur réseau. Les deux reprises documentées bloquent toujours son chargement. Aucune exception JavaScript de l’application. Les essais de mise au point ne participent pas aux décomptes.
