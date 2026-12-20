# AK-21 · Corriger la création d’entreprise

**GO en recette locale.** Les deux parcours réussissent 45 contrôles sur 45 après correction. Sur les sources R10-A, 32 contrôles sur 45 réussissaient. Trois soumissions en conflit déclenchaient trois exceptions JavaScript. Sur la version corrigée, le même nombre de 409 n’entraîne plus aucune exception. La correction du seul contact aboutit à un 201 avec une seule entreprise et une seule adhésion de gestionnaire.

## Reproduction et constats de code

Sur `/create-company`, à 1 366 px, la soumission vide signale les trois champs requis sans requête. Un nom inédit et le contact d’Alpha provoquent le 409 attendu. Dans la version initiale, l’interface conserve déjà les valeurs. Elle présente toutefois un message générique sans relier l’erreur au champ et ne déplace pas le focus vers la correction. L’exception non traitée provient du rejet de `mutateAsync` dans la soumission du formulaire. Le code d’erreur `COMPANY_ALREADY_EXISTS` ne précisait pas lequel des deux champs entrait en conflit.

Le second parcours utilise la page intégrée `/app/companies/new` à 390 px. Il reproduit le refus sur le seul nom d’Alpha, puis sur le nom d’Alpha associé au contact de Bêta. Ce cas vérifie que deux entreprises différentes peuvent porter les valeurs en conflit. Les corrections de ces deux champs aboutissent à la création de Delta.

## Décisions

- Le serveur conserve le 409, le code métier, le périmètre de recherche et les comparaisons exactes après suppression des espaces d’extrémité. Il retourne uniquement les clés `name` et/ou `contact` dans `details.fields`. Il ne retourne ni valeur stockée, ni identifiant de tiers, ni information de rapprochement entre entreprises. Une seconde lecture indexée dans la même transaction vérifie le champ qui n’a pas été trouvé sur la première entreprise. Le chemin normal de création ne requiert aucune lecture supplémentaire.
- Le formulaire gère la mutation avec les rappels de réussite et d’échec de TanStack Query. Chaque erreur connue est placée sous le champ correspondant, avec `aria-invalid`, `aria-describedby` et une alerte. Le premier champ à corriger reçoit le focus. Une saisie d’espaces seuls est rejetée localement. Le formulaire conserve l’adresse, la devise et le choix d’activité. Le parcours intégré et la page autonome gardent leurs destinations respectives.
- Pour un ancien serveur renvoyant le conflit sans indication exploitable, un message commun relié au nom et au contact demande de vérifier les deux. Un autre type de 409 ne déclenche pas l’accusation de doublon. Le contenu brut de l’erreur serveur ne s’affiche pas.
- La correction ne modifie ni les règles d’activité, ni les rôles, ni les soldes, ni les tables financières. Les clients antérieurs peuvent ignorer la nouvelle propriété de réponse. Le retour au contrat précédent rétablit le diagnostic commun sur les clients corrigés.

## Matrice des essais réels

Les numéros renvoient aux événements de `requetes.csv`. Les deux campagnes emploient les mêmes actions et deux bases locales indépendantes. Les cinq POST de création sont tous des soumissions volontaires. Chaque refus conserve la société sélectionnée et l’ensemble des valeurs à corriger.

| Cas | Réponse | Avant | Après |
| --- | --- | --- | --- |
| Page autonome vide | Aucun POST | Trois erreurs requises | Même comportement |
| N° 12 · Contact d’Alpha | 409 | Message générique et exception | « Ce contact est déjà utilisé. Indiquez un autre contact. » |
| N° 13 · Seul contact changé | 201 | Gamma créée | Gamma créée une seule fois avec la devise GNF et les agents distants |
| N° 17 · Nom d’Alpha | 409 | Message générique et exception | « Ce nom est déjà utilisé. Choisissez un autre nom. » |
| N° 18 · Nom d’Alpha et contact de Bêta | 409 | Message générique et exception | Les deux messages, focus sur le nom |
| N° 19 · Deux valeurs corrigées | 201 | Delta créée | Delta créée une seule fois, retour au tableau de bord |

Chaque refus produit quatre écarts avant correction, sur les champs désignés par l’API, les messages, le focus et l’exception. Le contrôle global des exceptions donne le treizième écart. Les cinq appels métier proviennent réellement du navigateur et de l’API locale. Les 409 signalés par Chrome dans la console sont attendus. Les diagnostics réseau liés au blocage des ressources externes sont comptés à part. Pour la lecture du n° 10 sur la caisse, aucun statut n’a été observé au changement de page. Ce signal reste vide dans le CSV. Les six relevés directs de MongoDB par campagne permettent de vérifier les soldes.

| Campagne | Code de Gamma | Code de Delta | Entreprises | Adhésions actives | Lignes de journal | Reçus |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| R10-A | GAM-261220-E0A1E745 | DEL-261220-29D2074C | 2 → 4 | 2 → 4 | 4 → 4 | 0 → 0 |
| R10-B | GAM-261220-17DFF1AE | DEL-261220-251A9F1E | 2 → 4 | 2 → 4 | 4 → 4 | 0 → 0 |

Les deux caisses existantes restent à 50 000 000 FCFA chacune. Les quatre lignes d’ouverture s’équilibrent séparément par entreprise dans cette devise. Chaque nouvelle entreprise apparaît à zéro GNF, sans écriture, transaction ou reçu. Aucun ordre financier n’est émis dans ces parcours.

## Vérifications et limites

- Quatre nouveaux cas Jest vérifient les conflits sur le nom, le contact, les deux valeurs sur une entreprise et les deux valeurs réparties sur deux entreprises. Les sept tests antérieurs sont inchangés. La suite ciblée passe de 7 succès sur 11 à 11 sur 11.
- Sept nouveaux essais Vitest avec adaptateur HTTP de test couvrent les corrections, la compatibilité des réponses ambiguës, les autres erreurs et les espaces seuls. Un seul réussissait sur R10-A, avec sept rejets non traités dans la suite. Les sept réussissent désormais sans erreur. Les journaux de types et d’ESLint sont également fournis.
- Les deux campagnes sont exécutées sur Chrome pour ordinateur, fenêtres redimensionnées. Aucun appareil physique ni lecteur d’écran testé. Les captures masquent l’adresse et le contact. Les tests contrôlent les valeurs par comparaison en mémoire. Le premier essai du banc mobile a été interrompu par la présence d’un second libellé « Agents distants » dans la navigation. Le sélecteur est désormais limité au formulaire dans les deux campagnes complètes.
- La vérification d’absence de doublon porte sur ces soumissions successives. Deux demandes concurrentes de clients distincts ne sont pas exercées ici. La prise en charge de cette course demanderait une analyse séparée des index et des doublons existants. Les index de nom et de contact ne sont pas uniques. La règle de création et les données existantes ont été conservées.

## Relecture autonome et rejeu

Exécuter `python -X utf8 verifier.py` sans optimisation. Le script utilise la bibliothèque standard, relit les deux JSON et les résultats des tests, régénère en mémoire les quatre CSV et la synthèse puis vérifie les correspondances. Les lignes de `soldes.csv` donnent des cumuls au relevé. La première variation par entreprise vaut zéro par convention.

Pour un nouveau passage, utiliser `node recette-ak21.mjs MODE SOURCES SORTIE PLAYWRIGHT` avec des chemins absolus et une sortie neuve hors des preuves. Choisir `avant` pour R10-A et `apres` pour les sources corrigées. Le banc démarre Vite et l’API sur les ports locaux 26531 et 26532 avec une réplique MongoDB 7.0.26 jetable. Prévoir les dépendances des deux projets, le module Playwright, Chrome et un Redis de test dédié sur 127.0.0.1 au port 16479. Le mode initial enregistre les écarts sans exiger le succès des contrôles.
