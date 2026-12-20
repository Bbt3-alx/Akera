# AK-14 · Services accessibles avant et après inscription

**Clarté du parcours conforme en recette locale. Négoce d’or indisponible dans l’interface.** La personne chargée de créer une entreprise connaît les limites avant de renseigner le nom, l’adresse ou le contact. Les entreprises Or conservent leur profil, la caisse et les fonctions d’administration que leur rôle autorise. Il n’y a ni activation du négoce ni changement de contrat.

## Décisions retrouvées et limites

| Source dans le dépôt | Fait vérifié | Conséquence |
| --- | --- | --- |
| `docs/audits/ux-ui-audit.md`, AK-14 et AK-21 | L’audit observait un espace déclaré prêt, puis cinq destinations sans indicateurs ni saisie. Il recommande l’information préalable pour le pilote. | Expliquer l’indisponibilité avant le formulaire et sur les liens directs. Aucune décision de fermer les inscriptions Or. |
| `README.md` et `backend/index.js` | La présentation évoque les achats, ventes et expéditions. Des routes historiques existent sous `operations`, `sells`, `shipments` et `payments`. | Les objectifs du produit et les points d’entrée de l’API ne prouvent pas la disponibilité d’un parcours navigateur. Le banc ne tente aucune opération de négoce. |
| `backend/constants/companyModules.js`, `backend/services/company.service.js`, `backend/__tests__/services/company.service.test.js` | Les trois types `transfer`, `mixed` et `gold_trading` sont admis. Le serveur fixe les deux flux de transfert pour le type mixte. L’entreprise Or possède le module de caisse. | Les quatre choix sont maintenus. Le faux choix de flux Mixte disparaît. La demande HTTP reste identique puisque `frontend/src/features/companies/onboarding.ts` ne transmet un flux que pour `transfer`. |
| `backend/serializers/auth.serializer.js`, `frontend/src/shared/navigation/moduleNavigation.ts` et son test | Le serveur normalise les modules des adhésions. Les entrées Or inachevées sont intentionnellement absentes du menu. La caisse requiert le rôle gestionnaire et le module correspondant. | Utiliser les modules de l’adhésion active pour les explications et conserver les gardes existantes. Une valeur de flux de transfert par défaut peut être stockée pour Or sans module de transfert actif. |
| `frontend/src/app/router.tsx`, `ModuleGate.tsx`, `DashboardPage.tsx` | Les cinq liens Or affichent des pages d’information. Les sociétés mixtes accèdent à un tableau de bord de transferts. | Dire clairement ce qui est disponible dans Akera et éviter tout bouton promettant une opération Or. |
| `docs/qa/r10-b/AK21/decisions.md` | Le conflit métier doit conserver les champs et cibler l’erreur. | La société mixte est créée après le seul changement du contact en conflit. |

Les décisions de recette R09 à R10-B.1 consultées n’établissent aucune autorisation de lancer le négoce. La présence de droits techniques Or n’est pas assimilée à une offre opérationnelle. Le statut complet des anciennes API Or et toute décision de lancement restent à instruire séparément.

## Correctif et vérification par action

| Parcours | Avant | Après et verdict |
| --- | --- | --- |
| Page autonome `/create-company` et formulaire intégré `/app/companies/new` | L’activité se trouvait après les coordonnées. « Or / Gold » et « Activités combinées » n’expliquaient aucune limite. | **Conforme.** Les quatre boutons radio précèdent les coordonnées. Les choix Or et Mixte précisent l’indisponibilité du négoce. Une zone de statut énumère les opérations indisponibles dès la sélection. |
| Correspondants et change | Profil de transfert accessible. | **Conforme.** L’entreprise existante ouvre les taux et la nouvelle société conserve les entrées Taux et Correspondants. Lien Or hors module refusé. Les validations financières du change relèvent aussi des campagnes R09 et R10-B.1 rejouées à part. |
| Agents distants | Profil de transfert accessible. | **Conforme.** L’entreprise existante ouvre le module, la nouvelle retrouve son menu Agents et son tableau de bord, sans lien Correspondants ou Or. |
| Mixte | Un sélecteur proposait un seul flux sans effet. | **Conforme.** Les deux flux sont annoncés et stockés. Les pages Correspondants et Agents s’ouvrent sur le profil existant. La confirmation et les deux tableaux de bord rappellent la limite. |
| Or seul | L’espace était déclaré prêt et les indicateurs indisponibles. | **Conforme pour le profil et la consultation de caisse.** L’inscription aboutit avec une adhésion gestionnaire. La page annonce l’enregistrement, précise la limite et permet d’ouvrir l’espace. Les adhésions sans droit de caisse ne reçoivent pas cette promesse dans les tests de composants. Le lien direct Transferts reste hors module. |
| Tableau de bord Or, achats, ventes, expéditions et règlements | Aucune saisie possible. Deux messages manquaient de contexte. | **Information conforme, négoce indisponible.** Dix liens directs vérifiés sur les deux profils Or et Mixte. Aucune saisie présentée, aucun appel opérationnel Or et aucun bouton de négoce. |
| Contact déjà pris | 409 traité par AK-21. | **Conforme.** Un seul refus réel du serveur, état du formulaire conservé, erreur en français associée au contact et focus déplacé. Aucune création au refus. |
| Accessibilité | Les cartes n’avaient pas de contour de focus. Les libellés des champs intégrés sombres manquaient de contraste. | **Conforme sur les contrôles ciblés.** Sélection aux flèches, radio visible, contour distinct, groupe nommé, statut annoncé, texte lisible et absence de débordement horizontal. |

## Parcours, contrôles et isolation

Le parcours part de `/login` et du sélecteur d’entreprise. Il consulte quatre sociétés existantes, leurs menus et les liens directs. Il ouvre ensuite la création intégrée puis la page autonome, sélectionne chaque profil au clavier, soumet volontairement quatre créations et vérifie la confirmation, l’entreprise active et le menu. Le service et MongoDB sont réels en local. Le parcours AK-14 ne simule aucune réponse HTTP. La création Mixte comprend une tentative supplémentaire destinée à provoquer un 409. Les doubles clics, opérations de change et contrôles de session sont documentés dans leurs campagnes respectives.

| État | Révision et campagne | Chrome | Appels |
| --- | --- | ---: | ---: |
| Avant | `9efb6e8` · `ak14-avant-803798b64fc60811e6896696` | 112/146 | 94 |
| Après | `5f8776d3` · `ak14-apres-7766953555e6d1c507d0269e` | 146/146 | 94 |

Les 34 écarts initiaux correspondent à des assertions répétées sur différents parcours. Ils portent sur l’ordre des champs et le focus, les explications Or et Mixte, les confirmations, les tableaux de bord et la précision des liens directs. Les libellés et l’ordre des 146 contrôles sont identiques d’un passage à l’autre. Seul le passage final est compté dans les nouveaux contrôles Chrome. Aucun contrôle historique modifié.

Les huit relevés MongoDB de chaque campagne conservent les quatre caisses initiales de 50 000 000 FCFA chacune, les huit lignes comptables d’ouverture équilibrées et les soldes d’adhésion nuls. Les quatre nouvelles entreprises en GNF sont à zéro. Les quatre codes renvoyés par les créations HTTP 201 correspondent exactement aux quatre sociétés enregistrées dans la même base. Aucun ordre, reçu, changement de poids, mouvement supplémentaire ou collision de code de transaction. Les quatre profils ne produisent aucune réponse 401, 403 ou 429.

Le fichier `ActivityAvailability.test.tsx` ajoute douze tests Vitest. Un réussit dès la référence. Onze échouent avant la correction. Les douze passent ensuite avec les dix-sept tests ciblés antérieurs. Les journaux de composant portent sur les essais ciblés, distincts de la régression complète. Ces tests simulent le contrat de conflit du serveur et l’adhésion pour vérifier les rôles. Un premier montage de test omettait la propriété `message` du refus et empêchait deux assertions de reconnaître le 409. Le montage corrigé reproduit la réponse de l’API, sans changer la gestion applicative des erreurs.

**Incidents de préparation.** Le premier contrôle du dossier de référence partagé détectait deux fichiers de test d’un autre ticket. La référence finale a été clonée localement et isolée. Lors d’un essai sur machine chargée, le contrôle du tableau de bord Agents a lu le libellé de chargement alors que les requêtes ont abouti. Le banc attend désormais aussi la disparition de cet état avant de vérifier le contenu, avec le même critère sur les deux versions. Les essais préparatoires sont exclus des campagnes livrées. Le passage Chrome après correction a été intégralement rejoué sur le dernier commit applicatif, après une correction de l’isolation hors ligne. Le banc et toutes les pièces du passage avant restent identiques.

**Passage interrompu hors bilan.** Lors d’une première tentative sur `5f8776d3`, Node s’est arrêté avec le code `-1073740791`. Les 34 contrôles observés et 45 réponses HTTP 200 ont été conservés dans [l’extrait expurgé](essais/ak14-apres-b2fabaeaeabe4920271d4174/extrait.json). Windows a signalé l’épuisement de ressources par un événement 2004 à 19:37:37 UTC. Cette concomitance ne suffit pas à établir une cause unique. Le passage complet publié ici a redémarré dans une base neuve avec un autre identifiant, sans modification du banc.

## Environnement et limites

Le plugin Browser et sa compétence dédiée étaient absents, motif technique `Browser plugin not available`. Le banc utilise Playwright, Chrome 159 local piloté sans fenêtre, Node 24 et MongoDB 7.0.26 jetable. Les adresses sont `http://127.0.0.1:26641` et `http://127.0.0.1:26642`. Les accès externes sont bloqués, y compris la feuille Google Fonts. Ces blocages contrôlés et le 409 du contact constituent les diagnostics console attendus. Aucun plantage JavaScript ni écran d’erreur du framework.

Les écrans de 1 366 × 900 et 390 × 844 sont émulés sur ordinateur. Chaque campagne comprend 39 captures, dont deux premières vues avant défilement et les états clair et sombre. Les zones de saisie d’adresse et de contact sont masquées. Le calcul de contraste sur les six cartes sélectionnées donne un minimum de 6,26 pour 1 pour le texte et 5,23 pour 1 pour le contour sur le fond de la carte. Il s’agit d’un contrôle ciblé. Aucun test sur appareil physique ni avec lecteur d’écran. Pour contrôler l’annonce à la voix, rejoindre « Type d’activité » avec Tab puis sélectionner Or et Mixte avec les flèches. Vérifier l’annonce du choix, de la limitation et de la liste d’opérations indisponibles.

## Vérification autonome

Depuis ce dossier, exécuter `python -B -X utf8 verifier.py` sans optimisation. Le contrôle recalcule les CSV, les seuils de contraste, les numéros de société, les états des adhésions, les soldes et les empreintes des captures. Il interdit le mélange des deux campagnes. Le manifeste global couvre aussi les scripts et les journaux. Voir les contrôles [avant](avant/controles.csv) et [après](apres/controles.csv).

Pour un nouveau passage de recette, utiliser une copie propre dédiée à la révision voulue, les dépendances applicatives déjà installées, le binaire MongoDB en cache, Redis de laboratoire sur la boucle locale au port 16479 et un dossier de sortie neuf. Lancer `node recette-ak14.mjs avant CHEMIN_REFERENCE SORTIE CHEMIN_PLAYWRIGHT` puis `node recette-ak14.mjs apres CHEMIN_VERSION_TESTEE SORTIE CHEMIN_PLAYWRIGHT`. Le script utilise `goto`, `getByRole`, `keyboard.press`, `waitForResponse`, `screenshot` et le modèle MongoDB. Les résultats publiés ici restent propres aux identifiants indiqués ci-dessus.
