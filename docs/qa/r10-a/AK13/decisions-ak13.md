# AK-13 · Reçu et contrepassation

**GO pour les deux parcours vérifiés localement.** Sur la fiche payée et le résultat de la recherche, chaque combinaison de taille et de thème permet de lire le reçu, de vérifier la transaction avant de saisir le PIN, de fermer la confirmation sans mouvement et de retrouver le focus clavier. La contrepassation confirmée une seule fois restaure les soldes et invalide le QR.

## Ce que reproduisait R09

Le cas de l’audit a été rejoué sur R09 `8844b6e07bd46e26301d3f72bf447a4ac30e895c`. Sur cette révision, le texte du reçu était déjà lisible dans les deux thèmes. Le contraste du bouton « Contrepasser » restait insuffisant en sombre, au repos, au focus et au retour du focus. En clair, « Facultatif » était trop pâle, y compris sous le pointeur et au focus. Le bouton de confirmation désactivé restait sous le seuil dans les deux thèmes. La fenêtre indiquait qu’elle inverserait les écritures sans expliciter les comptes recrédités ni le devenir du reçu.

La recette initiale compte **110 contrôles réussis sur 142**. Ses 32 échecs correspondent à 16 contrôles de contraste de série et à 16 contrôles du texte de conséquence. Les 16 séries croisent deux parcours, quatre tailles et deux thèmes. Le nombre de contrôles et le nombre de mesures de couleur décrivent le même essai à deux niveaux distincts.

## Décision d’interface

Les couleurs des commandes de contrepassation s’adaptent au thème. Le reçu réutilise les couleurs de texte et de surface de l’espace de travail. Les commandes indisponibles gardent un contraste lisible sans opacité globale. Une marge de défilement protège le focus du bandeau fixe. La fenêtre utilise la largeur disponible sur mobile et peut atteindre 27 rem sur écran plus large.

La confirmation récapitule l’entreprise, la référence, le partenaire, le bénéficiaire et le montant dans sa devise. Le texte relié par `aria-describedby` annonce le recrédit de la caisse et du compte partenaire, l’invalidation du reçu et la nécessité de vérifier la restitution des espèces. La recette ne constate aucune remise physique. La modification AK-13 porte sur le texte, l’accessibilité et les styles. Elle conserve les règles métier et le traitement comptable.

## Mesures avant et après

Rapports de contraste texte sur fond, avec une cible minimale de 4,5 pour 1. Les lignes de bouton indiquent le minimum des états relevés, dont le survol et le focus pour les commandes actives. La confirmation désactivée est mesurée avant toute saisie.

| Texte | Clair avant | Clair après | Sombre avant | Sombre après |
| --- | ---: | ---: | ---: | ---: |
| Télécharger le reçu | 20,1570 | 14,4719 | 15,2526 | 13,1173 |
| Contrepasser | 6,5846 | 7,3906 | 2,3598 | 7,6869 |
| Facultatif | 3,8295 | 6,2600 | 4,7868 | 8,8892 |
| Confirmer la contrepassation, désactivé | 3,4896 | 5,6714 | 4,4856 | 7,6448 |
| Confirmer la contrepassation, actif | 7,0658 | 8,7204 | 7,0658 | 9,4172 |

Après correction, **142 contrôles sur 142 réussissent**. Les 1 064 mesures de la campagne corrigée atteignent au minimum **4,7640 pour 1**. Le minimum est le libellé « Résultat » en clair. Les contours de focus observés mesurent au moins 2 pixels et contrastent à au moins 4,9644 pour 1 avec leur entourage. Aucun libellé d’action contrôlé ne dépasse deux lignes. Le focus arrive sur le titre à l’ouverture, puis sur le PIN par tabulation et revient au déclencheur après Échap ou « Conserver la transaction ». Le PIN est vide à la réouverture.

Chrome compose les couleurs CSS calculées du texte et des fonds des ancêtres, en tenant compte de la transparence. Le script échantillonne ces couleurs en sRGB 8 bits et calcule leur luminance relative. Il contrôle le survol effectif, le focus visible, la présence du contour à l’écran et les dimensions des commandes. Le vérificateur Python recalcule les rapports depuis les couleurs enregistrées. Le fichier `contrastes.csv` réunit les 2 128 relevés des deux campagnes. La ligne de titre et le bouton de confirmation partagent leur libellé. Le champ « Zone » et les lignes détaillées de `mesures` dans le JSON permettent de les distinguer.

## Preuve d’absence de double effet

Les campagnes utilisent deux bases locales jetables distinctes. La création est envoyée à l’API avec un accord de 5 000 FCFA pour 82 000 GNF au taux de 82 000 GNF pour 5 000 FCFA. Le gestionnaire paie dans Chrome, télécharge depuis la recherche et depuis la fiche, puis ferme les confirmations par les deux voies à chaque taille et dans chaque thème. Une seule validation finale est envoyée. Ces lectures et fermetures n’ajoutent ni reçu ni mouvement.

| Étape | Caisse Alpha en FCFA | Partenaire en FCFA | Lignes cumulées des deux sociétés | Reçus |
| --- | ---: | ---: | ---: | ---: |
| Ouverture | 50 000 000 | 2 500 000 | 4 | 0 |
| Création, HTTP 201 | 50 000 000 | 2 495 000 | 6 | 0 |
| Paiement, HTTP 200 | 49 995 000 | 2 495 000 | 10 | 1 |
| Après fermetures depuis la recherche | 49 995 000 | 2 495 000 | 10 | 1 |
| Après fermetures depuis la fiche | 49 995 000 | 2 495 000 | 10 | 1 |
| Contrepassation, HTTP 200 | 50 000 000 | 2 500 000 | 16 | 1 |

La caisse Bêta reste à 50 000 000 FCFA. Les débits et crédits sont équilibrés à chaque étape, par société et devise. Les 19 requêtes suivies dans chaque campagne incluent les deux lectures du PDF et une seule contrepassation. Les deux vérifications du QR sont consignées séparément dans le journal. Le script rend la première copie avec Poppler, décode le QR avec jsQR et appelle l’API locale avant puis après la contrepassation. Les résultats sont respectivement HTTP 200 avec validité confirmée et HTTP 404 avec validité retirée. Chaque PDF téléchargé a la même empreinte SHA-256 que son original conservé dans MongoDB.

| Version | Transaction | Reçu |
| --- | --- | --- |
| Avant | QA-261220-E398 | RCPT-87C7BA-000001 |
| Après | QA-261220-AB49 | RCPT-2519B3-000001 |

## Tests et vérification

Deux cas paramétrés ont été ajoutés à `TransactionActions.test.tsx`. Les 27 cas antérieurs restent présents. Sur R09, les deux nouveaux cas échouent à la lecture de l’explication accessible. Après correction, les 29 passent. Les résultats ciblés sont dans `test-rouge.log` et `test-vert.log`. Ils ne sont pas à additionner aux suites générales. Le journal Chrome avant conserve le bilan de référence avec les 32 écarts attendus, même si le programme se termine normalement. La version corrigée échoue dès qu’un contrôle du bilan final est négatif.

- Lancer `python verifier-ak13.py` depuis ce répertoire avec Python 3.10 ou ultérieur, sans optimisation. Il utilise uniquement la bibliothèque standard. Le contrôle relit les deux JSON et le CSV, recalcule les contrastes, confronte les preuves de focus, reconstitue les soldes et vérifie les traces de requêtes, de téléchargement et de QR.
- Les dossiers `avant` et `apres` contiennent chacun `recette.json` et 37 captures. Comparer notamment `fiche-390-dark-confirmation.png`, `fiche-390-light-focus.png` et `recherche-1366-dark-recu.png`. Le masque rose protège le champ PIN lorsque celui-ci a été rempli.
- Pour une nouvelle campagne en environnement de test, le script accepte `node recette-ak13.mjs MODE SOURCES SORTIE PLAYWRIGHT JSQR`. Choisir `avant` ou `apres` et un répertoire de sortie neuf hors de l’archive. Utiliser des chemins absolus pour les sources et les deux modules. Prévoir Chrome local, les dépendances installées, MongoDB 7.0.26 disponible dans le cache de test, Redis dédié sur le port 16479, les ports locaux 21531 et 21532 et `pdftoppm` dans le PATH.

## Portée et limites

Les écrans de 390 × 844, 768 × 1 024, 1 366 × 768 et 1 440 × 900 pixels sont des vues redimensionnées de Chrome 159.0.8154.112 sur ordinateur. Aucun téléphone physique, autre navigateur, lecteur d’écran ou affichage à fort grossissement n’a été testé. La mesure porte sur les couleurs calculées de fonds uniformes. Les captures rendent compte de l’apparence. La recette valide le parcours décrit avec des données fictives et n’établit aucune garantie générale de conformité de l’application.

Les deux campagnes ne signalent aucune exception JavaScript. Chacune conserve quatre erreurs de chargement de ressource `net::ERR_FAILED`. Le banc bloque les accès hors des services locaux et les journaux ne précisent pas les URL de ces ressources. Les 19 réponses suivies de l’API sont toutes en 200 ou 201. Les journaux diffusés se limitent aux contrôles et aux bilans de Chrome, avec chemins personnels expurgés des sorties Vitest. Les PDF, le contenu du QR et les secrets de session restent hors dossier. Le vérificateur autonome examine leurs traces et leurs empreintes, sans rejouer Chrome ni redécoder un fichier absent.
