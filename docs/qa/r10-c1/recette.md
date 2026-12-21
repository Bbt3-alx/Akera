# Recette intégrée et résultats

**Révision applicative** — `805c03eab2c1cd46de88bd6f0fc68a332547e82f`. Les six commandes automatiques et les 21 passages Chrome ont chacun un code de sortie et une fenêtre UTC dans `executions.json`. Avant et après chaque commande, le pilote a vérifié la révision et les empreintes de contenu des 88 fichiers modifiés. Aucune modification applicative pendant ou après la campagne. Le dernier commit local contient uniquement les rapports.

## Tests automatisés

| Suite | R10-C | Nouveaux | Succès finaux | Échecs |
| --- | ---: | ---: | ---: | ---: |
| Backend Jest, 80 suites | 513 | 0 | 513 | 0 |
| Frontend Vitest, 43 fichiers | 338 | 36 | 374 | 0 |
| MongoDB sur répliques locales | 125 | 25 | 150 | 0 |
| Contrat | 1 | 0 | 1 | 0 |
| **Total** | **977** | **61** | **1 038** | **0** |

Les 36 nouveaux cas frontend se répartissent entre entreprise (26) et personnel (10). MongoDB ajoute 13 cas d’adhésion et 12 du cycle de vie. Les 8 et 14 observations instrumentées correspondantes sont des preuves internes à ces tests. Les extraits JSON de ces deux groupes sont comparés aux marqueurs du journal MongoDB final. Aucun test ignoré, annulé ou en attente signalé dans les bilans finaux.

Le build de production réussit. Vite signale des morceaux de bundle de plus de 500 kB après minification. ESLint retourne 0 erreur et 1 avertissement connu dans `ReconciliationPage.tsx`, ligne 54, sur la dépendance `issues` de `useMemo`. Les avis de dépréciation Node et Mongoose visibles dans les journaux restent distincts du résultat ESLint.

## Chrome

| Groupe | Détail | Succès |
| --- | --- | ---: |
| R07 à R10-A | R07 35, R08 151, R09 61, AK-07 26, AK-11 39, AK-12 60, AK-13 142 | 514 |
| R10-B | AK-15 41, AK-19 27, AK-20 25, AK-21 45 | 138 |
| R10-B.1 | Historique de 500 opérations 68, charge et limites 64 | 132 |
| R10-C | AK-14 146, AK-26 52 | 198 |
| **Référence** | **Pilotes historiques inchangés** | **982** |
| R10-C.1 | Équipe et paramètres 48, parcours personnel 25, gel et décision 19 | 92 |
| **Total** | **Aucun écart final** | **1 074** |

Les échecs attendus du témoin initial, simulations unitaires, mesures de fréquence et passages de débogage n’entrent pas dans ces totaux. Le pilote de charge est utilisé avec trois configurations. Les identifiants de lanceur et de navigateur propres à certaines campagnes sont documentés dans leurs sous-dossiers.

## Mesures de l’interface

Windows, AMD Ryzen 5 PRO 6650U, 12 processeurs logiques. Chrome 159.0.8154.112 automatisé par Playwright local, Node v24.14.1 et MongoDB 7.0.26. Les mesures de l’équipe utilisent un build Vite local, avec interface et API sur la boucle locale. Des tests automatiques fonctionnaient en parallèle. Le service externe de polices est bloqué par le banc. Aucune dépendance visuelle distante n’est nécessaire à la vérification.

- L’observateur démarre à la capture du clic sur « Inviter un membre ». Il attend un champ courriel monté, actif et de largeur non nulle, puis relève `performance.now()`, la visibilité et le focus au premier `requestAnimationFrame`. Il mesure la disponibilité du champ côté navigateur. La présentation physique des pixels à l’écran n’est pas chronométrée.
- Première ouverture au clavier en 15,1 ms, adresse saisissable avant la fin de la lecture de l’annuaire retardée de 3 049 ms. Annulation sans POST. Trente ouvertures à chaud par clic, fermeture par Échap et retour du focus. La 29ᵉ durée par ordre croissant est de 12,4 ms. La cible proposée était de 100 ms. Aucun appel induit par les trente ouvertures.
- Dans l’onglet En activité, recherche « Equipe », rôle employé, deuxième page et position 435 px, la première ligne, l’URL, la position et l’origine temporelle du document concordent à l’annulation, à la fermeture de la fiche, après envoi et au retour. L’invitation créée n’entraîne aucune bascule automatique.
- Le contrôle complémentaire `equipe/frequence.json` isole trois périodes visibles de 65,5 s après stabilisation. Zéro appel pendant la consultation du profil. Une lecture `GET /auth/me` à 200 dans l’annuaire et une autre avec la modale ouverte. Aucune création automatique. Saisie et focus intacts. Le passage initial à Membres charge séparément l’annuaire et vérifie le profil. La surveillance de l’espace privé est à 60 s et s’arrête en cas d’erreur. Une actualisation au retour sur la fenêtre peut ajouter une lecture.
- Largeurs 360, 390, 768 et 1 366 px, clair et sombre. Contrôles clavier, focus, défilement, nom long, résultat vide, retard réseau, changement d’entreprise par second onglet, perte de connexion et relecture. Préférence de mouvement réduit exercée sur le parcours mobile. À 360 px, la commande d’actualisation prend une ligne à part. Aucun dépassement horizontal relevé. L’essai ne couvre pas un clavier logiciel de téléphone, un lecteur d’écran, Safari ou Firefox. La matrice complète de tailles et thèmes cible surtout l’annuaire et l’invitation. La galerie hors ligne des 356 captures a été vérifiée séparément à 390, 768, 1 366 et 1 440 px, sans débordement. Les 356 fichiers ont été décodés par Chrome.

## Réseau et finances

- Le refus pour doublon d’invitation et le conflit d’édition du profil sont de vrais 409. Sur la route de l’annuaire, le banc simule 401 et 403. Il simule aussi un 429 d’invitation avec quatre secondes de délai. Le dépôt d’une nouvelle opération pendant le gel et la tentative d’accès non habilité à la file produisent de vrais 403. Le transport de courriel est simulé, y compris son échec. Aucun destinataire réel.
- La coupure de réponse à l’ordre de 1 000 FCFA intervient après le succès de l’API locale. L’accès, le résultat puis les soldes sont rapprochés. Le marqueur simulé des campagnes historiques reste testé séparément. L’abandon automatique, la remise à zéro et la réémission n’interviennent pas.
- Les onze pilotes historiques totalisent 837 événements réseau. Sept 401 serveur et sept 401 simulés sont reliés à leur action dans `historiques/http401.csv`. Le reçu `RCPT-23DB44-000001` de `QA-261221-F757` concorde par référence, numéro et empreinte dans les neuf relevés concernés. Les téléchargements sont contrôlés sans publier de document financier brut.
- Les listes à 25, 100 et 500 sont exercées dans AK-15. En complément, 50 pages de 10 restituent 500 références distinctes dans l’ordre attendu. L’insertion après la page 10 n’entraîne ni doublon ni omission. La nouvelle ligne arrive en tête après actualisation. Retour au rang 250, page 25 et position 325 px. Les 58 appels du parcours sont à 200. Les 1 006 lignes s’équilibrent. Solde final du partenaire fictif de 1 999 000 FCFA.
- Les scénarios de charge développement et build vont à 100 appels chacun sans 429. La campagne à fenêtre raccourcie, propre au laboratoire, impose 12 requêtes sur 18 secondes et vérifie le refus réel à la treizième lecture, `Retry-After` exposé, reprise manuelle après 17 761 ms pour 17 s exigées puis confirmation volontaire d’une seule collecte. Six variantes de refus sont simulées séparément. Aucune protection produit désactivée.

## Comparaison et incidents de mise au point

| Moment | Observation | Résolution et preuve |
| --- | --- | --- |
| Départ R10-C | Huit fonctionnalités attendues absentes dans le témoin Chrome, trois routes à 404, cinq scénarios de composants en échec, dépôt direct possible sur une société inactive. | `equipe/avant/`, `interface/avant.log`, `adhesions/avant.json` et `gel/avant/`. Reprise des mêmes besoins en API, composants et Chrome. |
| Montage des bancs | Une sonde a démarré avant la disponibilité de son import. Deux premiers essais du témoin ont été interrompus au lancement de Chrome puis à l’arrêt de MongoDB dans un contexte de forte pression mémoire. | Lancement séparé du build et répliques jetables. Seul le témoin achevé est retenu. |
| Tests backend | 512/513 au premier passage général. L’unité du contrôleur du taux attendait sur un verrou non simulé. | Simulation d’une transaction ouverte, contrôle explicite du même objet session pour verrou et mise à jour. 513/513 au passage final. |
| Composants | 8/10 au premier passage personnel. La réponse simulée de profil ne fournissait pas la collection d’adhésions attendue. Typage du journal corrigé. | Jeu de test corrigé et vérifié à 10/10. 5/5 puis 48/48 sur les passages ciblés entreprise. |
| ESLint ciblé | Deux erreurs de rechargement à chaud et d’espacement. | Route de paramètres chargée à la demande et caractère d’espacement corrigé. |
| Chrome intermédiaire | Écart de gouttière de 15 px. Un premier passage équipe comptait 43/44. Deux essais se sont arrêtés après 26 contrôles pendant l’observation du 429. | Mesure du débordement utile, correction de la gouttière et observation du délai tant que l’avertissement est actif. Aucun assouplissement du quota. Puis 48/48 en répétition et 48/48 en recette. Voir `tests/mise-au-point/`. |

Les 17 fichiers Jest historiques adaptés utilisent les simulations du verrou et de la session. Pour le rapprochement, les quatre créations conservent les critères de contenu et vérifient le tableau et la session exigés par MongoDB. Pour la sauvegarde de transaction, la chaîne fictive de session est remplacée par l’objet transactionnel vérifié. Les deux préparations MongoDB historiques du grand livre et des groupes nécessitent désormais un profil fictif réel. Aucun scénario de lecture seule AK-26 n’a été supprimé ni remplacé. Les actions mutables font l’objet de scénarios supplémentaires.

## Observations hors périmètre

Les rangs 156 et 471 de la préparation AK-15 et 309, 340 et 377 du passage H50 ont rencontré une collision de code. Les reprises du banc ont vérifié l’absence d’écriture pour la clé avant de poursuivre. Cette observation ne résout pas la génération des codes. La garantie atomique du taux des collectes reste également à instruire. La sérialisation nécessaire au gel ne vaut pas démonstration de cette garantie. Aucun changement dédié à ces deux sujets.
