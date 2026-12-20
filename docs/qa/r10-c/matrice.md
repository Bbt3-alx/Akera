# R10-C · Matrice de recette

Le point de départ est `9efb6e8`. Les parcours finaux portent sur `5f8776d`. Les chiffres comptent les assertions, y compris quand la même règle est vérifiée dans plusieurs contextes. Les sous-cas d’un parcours ne s’ajoutent pas à son total. Chaque dossier de l’archive fournit les relevés de la campagne correspondante.

## AK-14 · Disponibilité

| Situation | Écart ou risque initial | Résultat final et preuve |
| --- | --- | --- |
| Arrivée sur les deux formulaires | Des coordonnées étaient demandées avant que le choix d’activité soit éclairé. | Conforme. Choix avant les champs, descriptions Or et Mixte lisibles, statut mis à jour au clavier. `or/avant` et `or/apres`. |
| Correspondants et change | Vérifier le maintien des transferts. | Conforme. Taux et Correspondants accessibles, lien Or hors module. Création et profil existant. |
| Agents distants | Prévenir une confusion entre flux de transfert. | Conforme. Entrée Agents préservée sur l’existant et après création, sans promesse Or. |
| Mixte | Choix apparent d’un seul flux sans effet. | Conforme. Les deux flux de transfert restent actifs. Limite rappelée à la confirmation, à l’accueil et par lien direct. |
| Or seul | Un espace pouvait paraître prêt à négocier. | Conforme pour l’inscription et l’administration. Caisse disponible selon droits. Les cinq destinations Or sont informatives. Aucune opération de négoce proposée ou exécutée. |
| Contact déjà utilisé | Risque de perdre la saisie. | Conforme. 409 réel sur le profil mixte, conservation des valeurs puis création après correction du contact. Contrôle complémentaire AK-21. |
| Clavier, focus, thèmes et mobile | Des indications essentielles pouvaient manquer au premier écran. | Conforme aux mesures ciblées sur ordinateur, fenêtres de 390 et 1 366 px, clair et sombre. Lecteur d’écran et appareil physique non évalués. |
| Campagnes Chrome AK-14 | 112/146 avant | **146/146 après**. Les mêmes assertions sont rejouées. Voir [décisions et références produit](or/decisions.md). |

## AK-26 · Rattachement et contrôle d’accès

| Situation | Méthode | Verdict |
| --- | --- | --- |
| Gestionnaire actif | Liste de sa société, fiche au clavier, fermeture, droits utiles. | Conforme. Repère d’adhésion, entreprise, rôle et état courant. Aucune donnée de solde dans la fiche. |
| Employé et partenaire | Interface et requêtes directes au serveur de test. | Conforme. Pas d’administration. 403 réels sur la liste. Voir [tableau des règles](membres/decisions.md). |
| Deux homonymes, Alpha et Bêta | Comparaison des trois repères et des rattachements avec MongoDB. | Conforme. Aucun rapprochement par nom ou adresse seuls. Le changement d’entreprise ne réutilise pas une réponse antérieure. |
| Lien historique absent, étranger ou contradictoire | Écrans des invitations, relations manquantes, malformées ou en double exercées aussi en intégration. | Conforme. « Adhésion à vérifier », accès général autorisé, aucune commande ciblée ni réparation automatique. |
| Transmission en échec puis acceptation ailleurs | Envoi simulé en échec, acceptation via l’API réelle depuis un autre contexte, actualisation par le gestionnaire. | Conforme. Le statut de transport ne décide ni de l’acceptation ni des droits. L’acceptation est conservée après le changement d’état. |
| Révocation d’invitation | Cas en attente AK-20, tentative sur invitation déjà acceptée en intégration. | Conforme. Révocation limitée à l’attente. L’invitation acceptée ne peut être révoquée, réponse 404. |
| Accès retiré dans Alpha | État suspendu injecté en base. Profil ouvert, demande rejetée, actualisation du gestionnaire, retour arrière et accès direct. | Conforme dans les cas testés. 403 réels dans Alpha. La vue privée disparaît. Accès à Bêta conservé, 200 réel. |
| Hors ligne et réponse tardive | Deux sessions, perte de réseau et reconnexion sous Chrome. Profil différé simulé en composant. | Conforme. Relecture et sélection explicite, sans restauration d’Alpha. Exception de caisse hors ligne détaillée dans les [décisions](decisions.md). |
| Solde et ordre en cours | Chrome, 120 000 FCFA moins 1 000 FCFA. Intégration séparée, 10 000 FCFA moins 5 000 FCFA. | Conforme. Les soldes de 119 000 et 5 000 FCFA restent inchangés au retrait. Conservation des ordres et écritures de chaque campagne. Aucune liquidation. |
| Intention au résultat incertain | Marqueur de laboratoire dans le navigateur. Scénarios d’idempotence séparés R08 et R08.1. | Conforme pour la conservation du marqueur. Le sort métier d’une opération en cours après suspension reste ouvert. |
| Refus et transport | 429 avec délai de deux secondes, 403 de rôle, coupure et 401 d’expiration simulés. 401 réel d’intégration sans authentification. | Conforme. Reprise manuelle de lecture après délai, aucune répétition d’écriture. Le refus de rôle ne supprime pas l’accès à la société. |
| Suspension, annulation, double clic, concurrence, audit, réactivation | Aucune commande autorisée trouvée. | **Non disponibles et non certifiés.** L’injection en base ne valide aucun de ces gestes. Décisions métier requises. |
| Campagnes Chrome AK-26 | 32/46 avant | **52/52 après**. Cinq contrôles dépendent des fiches ouvertes et un de la reprise de lecture. Voir [recette détaillée](ak26/decisions.md) et [tests de composants](fiche/decisions.md). |

## Rejeu de la référence Chrome

| Campagne | Objet du contrôle | Réussis / attendus |
| --- | --- | ---: |
| R07 | Isolation des opérations, changement de société, dépôt hors ligne et PIN | 35/35 |
| R08 | Récupération des intentions et absence de double écriture | 151/151 |
| R09 avec R08.1 | Clôture, taux, exactitude et justificatifs | 61/61 |
| AK-07 | Identification et distinction des partenaires | 26/26 |
| AK-11 | Fin de session et documents privés | 39/39 |
| AK-12 | Accord, reprises et contrepassations | 60/60 |
| AK-13 | Recherche, confirmation, lisibilité et contraste | 142/142 |
| AK-15 | Historique, filtres, reçus et pagination serveur | 41/41 |
| AK-19 | Relance explicite de recherche après coupure | 27/27 |
| AK-20 | Synchronisation des invitations | 25/25 |
| AK-21 | Conflits de création et saisie conservée | 45/45 |
| H50 | 50 pages de dix, insertion après la dixième, retour sur la page 25 | 68/68 |
| Développement puis build | Correspondants, deux utilisateurs sur la même IP, 100 requêtes par passage | 13/13 et 13/13 |
| Fenêtre courte | 429 volontaire sur lecture, attente puis confirmation distincte | 17/17 |
| Variantes | Refus simulés, lectures et créations | 21/21 |
| **Référence complète** | **514 + 138 + 132** | **784/784** |
| **Avec AK-14 et AK-26** | **784 + 146 + 52** | **982/982** |

Les [rapprochements historiques](historiques/decisions.md) et le [parcours H50](historique500/decisions.md) ont leurs propres identifiants. Les quatre campagnes de quota sont détaillées dans `synthese.json` et les CSV à la racine. La [synthèse des essais automatisés et incidents](rapport.md) distingue les reprises des résultats définitifs.
