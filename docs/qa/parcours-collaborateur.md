# Recette du collaborateur de l’établissement de Moussa

Ce guide indique les résultats à rechercher. Consigner séparément les observations, les écarts et les cas non exécutés. L’accord sur le parcours appartient à l’utilisateur.

## Préparer les essais

Travailler sur une copie locale sans connexion aux services réels. Utiliser une base temporaire distincte, des boîtes en domaine example.test et une livraison de courriels simulée. Ne jamais utiliser un code de production, conserver un PIN dans le rapport ou photographier un code de retrait. Préparer une session par personne dans des profils de navigateur séparés.

- Ouvrir une entreprise fictive « Bureau test » avec le seul circuit Correspondants / Transferts. Créer le titulaire Moussa, un second titulaire Oumar et des comptes vérifiés distincts pour Aïssatou et Ibrahima. Au départ, aucun des deux invités n’a de rôle dans la société.
- Régler chez Moussa le taux client à 16,50 GNF par FCFA. Côté entreprise, utiliser 16,40 et un arrondi à 100 dans les deux devises. N’afficher au guichet que les conditions client.
- Préparer Mamadou Fictif, +224 000 000 001, son homonyme au +224 000 000 002 et la bénéficiaire Mariama Fictive Camara Diallo au nom exceptionnellement long de la recette locale.
- Repartir d’un état neuf pour chaque groupe financier. Pour les ordres, préparer 38 000 000 GNF chez Moussa et un ordre de 30 000 000 GNF avec un destinataire fictif. Simuler les gestes de caisse sans remise réelle.

## Repères pour les permissions

| Droit isolé | Action attendue | Vérification négative |
| --- | --- | --- |
| Transfert | Encaisser au comptant avec taux verrouillé | Avance et modification du taux impossibles |
| Taux | Simuler dans les deux sens | Aucun client, PIN, enregistrement ou PDF |
| Avance | Créer une fiche et accorder une avance | Comptant et remboursement impossibles |
| Remboursement | Répartir les versements sur les dettes de l’établissement | Aucun code ni journal de collègue |
| Ordre | Exécuter les remises et consulter les siennes | Aucune création d’ordre ou résolution de doute |
| Rapports | Lire l’activité collective et filtrer par auteur | Aucun bénéfice, code d’autrui ni pouvoir de signature supplémentaire |
| Aucun | Refuser l’accès | Le lien direct ne doit rien rétablir |

Les combinaisons cumulent les droits. L’API contrôle aussi la propriété du dossier et l’état de l’établissement. La matrice automatisée des 64 configurations vérifie les règles d’autorisation sur une sélection de commandes. Elle ne représente pas 64 parcours manuels complets.

## Scénarios

| N° | Étapes | Résultat attendu |
| --- | --- | --- |
| 01 | Inviter Aïssatou chez Moussa. Depuis la connexion, ouvrir **Rejoindre un établissement**, saisir le code, lire le récapitulatif et accepter. Se reconnecter. | L’entreprise, Moussa et les droits apparaissent avant acceptation. L’espace est retrouvé sans rôle direct dans la société. |
| 02 | Essayer le même code avec Ibrahima, puis un code expiré, remplacé, révoqué ou déjà utilisé. Modifier les droits entre l’aperçu et l’acceptation. | Le mauvais compte ne voit aucun détail. Un code invalide ne donne aucun accès. Une modification impose une nouvelle vérification. |
| 03 | Inviter Aïssatou chez Oumar dans la même entreprise. Changer d’espace pendant une consultation, ouvrir une ancienne référence, puis se déconnecter. | Aucun transfert, nom de client, document ou résultat de recherche de Moussa ne reste chez Oumar. Une nouvelle connexion est requise après déconnexion. |
| 04 | Ouvrir **Mon compte**, personnaliser nom et téléphone, basculer le thème, créer puis changer le PIN et le mot de passe. | Les changements concernent le compte connecté. La consultation fonctionne sans PIN. La prise en charge d’un ordre exige un PIN configuré. |
| 05 | Tester chacun des droits isolés du tableau, puis Transfert + Avance et les six droits. Vérifier menus, liens directs, recherche et commandes. | Les deux modes sont indépendants. Aucun accès aux bénéfices, au retrait de bénéfices, à la gestion d’équipe ou au paiement FCFA. |
| 06 | Avec Taux seul, simuler 1 000 000 FCFA à 16,50 puis 16,45. Saisir ensuite 16 450 000 GNF au taux de 16,45. | 16 500 000 puis 16 450 000 GNF, et 1 000 000 FCFA dans l’autre sens. Aucun mouvement, transfert, code ni fiche. |
| 07 | Avec Transfert + Taux, saisir Amadou Test et le nom long. Fixer 1 000 000 FCFA à 16,45. Abandonner puis recommencer. Republier le taux pendant la vérification. | Le taux par défaut reste 16,50 après abandon et chez le collègue. Nouvelle lecture obligatoire si l’offre change, y compris à taux identique. Créer seulement une fiche ne change pas l’offre. |
| 08 | Confirmer avec un PIN erroné puis correct. Comparer en mémoire le code initial avec **Afficher le code** après PIN. Refaire avec le compte d’un collègue muni de Rapports. Fermer depuis le sous-écran Code. | Une seule collecte de 16 450 000 GNF. Même code pour l’auteur, aucun pour le collègue. Reçu sans code. Depuis une ligne, retour du focus à cette ligne. |
| 09 | À crédit et au comptant, essayer 16,30 deux fois, puis 16,40 et 16,45 pour 1 000 000 FCFA. Faire reprendre le cas déficitaire par Moussa dans son propre espace. | Blocage sous le seuil sans montant privé ni écriture. Les deux autres valeurs sont recevables. Aucune transmission automatique à Moussa. Sa reprise crée une seule opération à son nom. |
| 10 | Avant paiement, corriger une faute du nom avec motif. Essayer après paiement partiel, puis demander une substitution, une modification financière ou une annulation. Faire traiter une annulation par les comptes habilités. | Seule la faute de saisie sur sa propre opération encore impayée est corrigeable. Moussa seul demande une décision. Le détail distingue le refus, l’annulation et la restitution. Aucun collaborateur ne restitue de fonds. |
| 11 | Avec Avance seule, créer la fiche Mamadou, vérifier son téléphone et accorder 5 000 000 GNF. Avec Remboursement seul, Ibrahima encaisse 2 000 000 GNF. | Attestation sans encaissement initial. Caisse augmentée de 2 000 000 GNF, solde de 3 000 000 GNF et reçu accessible à Ibrahima. Chaque historique personnel reste séparé. |
| 12 | Sur une avance neuve de 1 000 000 FCFA à 16,50, signaler l’impayé sous le compte de l’auteur. Réessayer avec un collègue. Faire couvrir 16 400 000 GNF par Moussa, puis solder la dette avec Ibrahima. | Signalement par l’auteur habilité ou Moussa uniquement. Après couverture, le client doit toujours 16 500 000 GNF. Aucun second crédit entreprise après versement. La fiche affiche la dette soldée et conserve l’historique. |
| 13 | Sur une même fiche, Aïssatou puis Moussa accordent 11 500 000 et 8 400 000 GNF. Encaisser 12 000 000 GNF. Essayer une affectation manuelle incomplète, excessive ou sur l’homonyme. | 11 500 000 puis 500 000 GNF par ancienneté. Reste 7 900 000 GNF. Aucune affectation invalide ou sur l’autre fiche. |
| 14 | Préparer une ancienne avance sans identifiant client avec un nom actuel ou antérieur de la fiche. Tenter d’encaisser, puis faire rattacher par Moussa après contrôle de la référence. Actualiser. | Seule la fiche concernée est bloquée. Le collaborateur ne peut pas rattacher lui-même. Les soldes vérifiés sont ensuite disponibles. |
| 15 | Sur le même ordre, deux collaborateurs choisissent **Commencer la remise** en même temps. Répéter avec Moussa, puis deux sessions du même compte. Abandonner avant remise et essayer l’ancienne confirmation. | Une seule session obtient l’exclusivité. Caisse et réservation inchangées. Les autres ordres restent indépendants. L’ancienne confirmation est refusée après libération. |
| 16 | Simuler 10 000 000 GNF par Aïssatou, attester et confirmer. Ibrahima prend en charge les 20 000 000 restants. Refaire avec Moussa pour le solde. | 20 000 000 GNF restent réservés après la première remise. À la fin, 8 000 000 en caisse, ordre remis, aucun reliquat. Chaque personne retrouve ses remises. |
| 17 | Interrompre avant ou après confirmation. Utiliser **Vérifier le résultat** avant toute nouvelle tentative. Simuler une session expirée, une suspension, une révocation de droit et une annulation concurrente. | Si la commande a réussi, sa référence est retrouvée sans second débit. Sinon la tentative ancienne est neutralisée. Une remise incertaine reste bloquée. Après cinq minutes au plus, elle passe à vérifier, sans libération automatique. |
| 18 | Dans la fiche de Moussa, traiter deux doutes séparés. Choisir d’abord aucune espèce remise, puis sur une autre tentative indiquer la somme réellement remise. Tester motif vide, mauvais PIN, autre rôle et confirmation tardive. | Seul Moussa, après vérification, avec motif et PIN, peut libérer sans débit ou régulariser exactement une fois. L’historique distingue auteur de la remise et vérificateur. |
| 19 | Ajouter Rapports et filtrer par période, type, statut puis auteur. Ajouter deux collaborateurs du même nom. Retirer Rapports pendant la consultation et réactiver l’onglet. | Totaux limités aux lignes filtrées. Auteurs distincts. Aucune action de plus sur autrui. Après relecture, les lignes collectives disparaissent de la vue, de la recherche et du cache. |
| 20 | Suspendre un collaborateur, puis Moussa, puis réactiver Moussa. Tester ensuite son départ définitif et son retour. | Une suspension du titulaire coupe les accès de l’équipe. Seuls les accès actifs sont rétablis. Le départ définitif impose de nouvelles invitations. |
| 21 | Comparer, pour une même opération, le détail, le document, le journal de Moussa et la vue du gestionnaire. Rejouer deux confirmations concurrentes. | Le titulaire identifie l’auteur. Le gestionnaire voit le titulaire. Les PDF personnels ne révèlent ni code, ni marge, ni couverture. Aucun doublon financier. |

## Grille d’affichage et de contrôle

Rejouer à 320 × 557, 390 × 557 et 1 280 × 640, en clair et en sombre. Pour chaque dimension, vérifier accueil, menu, recherche, activité, détail, formulaires, échéances, rapports et compte. Vérifier la fiche d’ordre disponible, en cours puis à vérifier côté titulaire et collaborateur. Contrôler le masquage des montants, la lecture du nom long, le défilement, Ctrl + K, Tab, Entrée, Échap et le retour de focus. Vérifier les PDF sur un appareil physique séparément. Ne pas imprimer ou partager.

Consigner pour chaque essai le rôle, les permissions, la taille, le thème, les observations et la limite éventuelle. Une réponse PDF correcte ne prouve pas la lisibilité du document sur téléphone. Une simulation de panne ne vérifie aucun geste physique.

## Rejouer les tests automatisés

Depuis une copie isolée avec dépendances déjà présentes, MongoDB 7.0.26 local en cache, téléchargement à l’exécution désactivé et environnement de test sans identifiants de production, lancer les commandes suivantes. Les tests serveur créent leur réplique temporaire et leurs comptes fictifs. Les tests d’interface simulent les réponses HTTP.

```powershell
$env:NODE_ENV = 'test'
$env:MONGOMS_RUNTIME_DOWNLOAD = 'false'
node --test --test-concurrency=1 backend/integration/collaboratorWorkspace.mjs backend/integration/localAttribution.mjs backend/integration/correspondentTeam.mjs backend/integration/orderClaims.mjs backend/integration/orderClaimsHttp.mjs
Set-Location frontend
node node_modules/vitest/vitest.mjs run src/features/collaborator --maxWorkers=2
```

La relecture des droits a lieu à l’ouverture, au retour au premier plan et toutes les 30 secondes au premier plan hors commande en cours. Le serveur vérifie chaque opération. Le blocage d’une opération déficitaire ne donne aucun chiffre privé. Des essais répétés à des taux différents peuvent néanmoins donner un indice sur le seuil d’acceptation.

## Bilan de la première passe locale

Les résultats ci-dessous concernent des comptes fictifs et ne constituent pas une validation métier.

| Périmètre | Observations |
| --- | --- |
| Serveur | 95 tests réussis dans 11 fichiers ciblés. Les cinq fichiers indiqués plus haut ont été complétés par correspondentCorrections, correspondentFinance, managerPayments, managerProfile, managerTreasury et managerWorkspace. Les essais incluent les autorisations, le rattachement d’une ancienne avance, la récupération des commandes, les paiements concurrents et l’isolation des journaux. |
| Interface | 641 tests réussis dans 65 fichiers. TypeScript et compilation Vite réussis. ESLint signale un avertissement dans ReconciliationPage, hors du parcours. Vite signale un fichier compilé de plus de 500 ko. |
| Chrome avec API et base temporaires | Sur une première version, ouverture d’invitations avec comptes vérifiés, deux établissements, réglages personnels, changement du PIN et du mot de passe, reconnexion. Code initial comparé après PIN et retour du focus à la ligne. Contrôle des ordres sur les trois états, les deux rôles, les deux thèmes et les trois largeurs. Deux prises concurrentes ont obtenu une réponse 200 et une 409. Les remises simulées de 10 puis 20 millions ont laissé 8 millions de GNF. |
| Chrome hors ligne sur la version recompilée | Requêtes interceptées, registre fictif en mémoire, fonctions métier locales et authentification simulée. Transfert, relecture du code, fiche, avance, signalement, remboursement par un collègue et réponse PDF contrôlés. Dix vues par combinaison de thème et largeur pour un profil cumulant les droits, plus un simulateur et une confirmation de remboursement. Aucun débordement détecté sur les conteneurs mesurés ni erreur JavaScript pendant ces 62 observations. |

### Écarts corrigés

La création de la fiche n’impose plus une nouvelle acceptation du taux. La recherche reçoit le focus après ouverture. Le nom long de l’établissement est abrégé dans l’en-tête étroit et reste lisible dans le menu. La vérification des accès ferme les vues collectives devenues interdites. Le filtre distingue les auteurs homonymes. Le journal de l’établissement conserve l’auteur réel sans le divulguer au gestionnaire. Une remise ne peut pas commencer sans PIN configuré.

### Contrôles ciblés à rejouer après les correctifs du guichet

Utiliser une entreprise fictive isolée, deux sessions pour le titulaire et le collaborateur et deux onglets du collaborateur. Relever le taux de la simulation avant tout calcul. Les valeurs de cet exemple ne changent aucun paramètre de l’établissement.

| Cas | Préparation et vérification attendue |
| --- | --- |
| 04 · PIN | Ouvrir deux onglets avant la configuration. Créer le PIN dans le premier, puis revenir au second sans actualiser. Après vérification, la bannière doit disparaître. Ne consigner aucune valeur de PIN. |
| 19 · retrait de Rapports | Garder un rapport collectif ouvert, puis faire retirer Rapports par le titulaire en conservant Transfert. Ralentir la réponse du guichet et revenir à l’onglet. Dès le retour, les lignes, la recherche et le document doivent être inaccessibles. Vérifier le retour à l’accueil sans le menu Rapports. Refaire avec une suspension et avec une réponse en erreur. |
| Saisie et recherche | En clair et en sombre aux largeurs 320, 390, 1 024 et 1 280 px, vérifier un nom de 75 caractères au récapitulatif. Le libellé Bénéficiaire reste entier. Ctrl+K permet de saisir directement avec focus visible. Un seul clic sur Signaler un impayé ouvre la confirmation sans valider le champ vide. |
| Justificatif | Ouvrir un reçu depuis sa fiche. Vérifier la lecture intégrée, le PDF sur navigateur compatible, la fermeture et le téléchargement. Corriger ensuite l’orthographe du nom. La fiche change, le reçu d’origine reste identique. Vérifier aussi une avance, un remboursement réparti et une restitution. |
| Exports | Préparer un transfert personnel, une avance d’un collègue et un remboursement. Contrôler Mon activité puis Rapports avec les droits requis. Filtrer par date UTC, opération, auteur et texte. Comparer les lignes du CSV et du PDF avec la liste. L’avance augmente le nombre de transferts sans augmenter l’encaissé. Vérifier l’absence de bénéfices, de PIN et de codes. Refaire avec montants masqués puis après modification des droits. |

Ces contrôles complètent les 21 scénarios du guide. Leur présence dans ce tableau ne vaut pas validation.

### À reprendre en recette utilisateur

La relance combinant navigateur et base temporaire n’a pas obtenu d’autorisation automatique dans le délai prévu. La dernière passe navigateur hors ligne et les tests serveur séparés ne couvrent pas toute la chaîne en une seule session. Refaire notamment la création d’une fiche pendant la saisie puis l’avance, l’encaissement par un autre compte et la lecture du reçu. Restent également à vérifier l’inscription depuis un compte neuf, les appareils physiques, la lisibilité et les flux d’impression ou de partage natifs, ainsi que les combinaisons de droits et d’écrans hors des vues échantillonnées. Les essais de coupure et de remise utilisent des simulations.
