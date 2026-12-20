# Akera · Rapport de recette R10-C

**20 décembre 2026 · Recette locale sur `fix/financial-integrity`**

| Ticket et action | Verdict | Conséquence pour la personne qui utilise Akera |
| --- | --- | --- |
| AK-14 · Choisir son activité et créer une société | **Conforme** | Avant les coordonnées, Or et Mixte indiquent que le négoce est indisponible. La création reste ouverte. Les profils existants, les transferts et la caisse sont préservés selon les droits. |
| AK-14 · Acheter, vendre ou expédier de l’or | **Indisponible dans l’interface** | Les destinations directes informent de cette limite. Aucune promesse de lancement ni activation de service. |
| AK-26 · Retrouver une adhésion vérifiée | **Conforme** | Le gestionnaire voit la fiche de sa société. Un lien non fiable donne « Adhésion à vérifier » et une consultation générale autorisée. |
| AK-26 · Contrôler un accès déjà retiré | **Conforme dans les cas testés** | Le serveur refuse les nouvelles demandes dans la société concernée. La session conserve ses autres droits et revient au sélecteur après détection. |
| AK-26 · Suspendre ou réactiver un membre | **Verdict partiel** | L’action n’est pas disponible. Les droits, les effets comptables et le traitement des opérations en cours restent à définir. |

## Investigation et corrections

L’audit, les décisions de recette antérieures et les contrôles d’accès du dépôt ont été confrontés aux parcours du navigateur. L’état initial était propre à `9efb6e84ffe223a203b843a5776b13767577ced1`. Les huit ajouts depuis `d555f3b` sont documentaires. Les essais avant correction ont utilisé la référence réelle. Les archives R10-B et R10-B.1, leurs 886 fichiers au total et les rapprochements AK-15 ont été contrôlés sans modification. Voir `reference.json`.

**AK-14.** L’activité apparaissait après les coordonnées. Le profil Or pouvait donner l’impression d’être prêt alors que les liens aboutissaient à des explications. Le formulaire Mixte proposait un choix sans effet sur les deux flux imposés par le service. Le parcours présente maintenant l’offre accessible avant toute saisie et reprend les mêmes limites à la confirmation et à l’accueil. Les quatre profils ont été vérifiés sur société existante puis nouvellement créée. Le contact en conflit renvoie 409 et les autres champs sont conservés. La documentation générale et les anciennes routes Or ne suffisent pas à justifier l’annonce d’un parcours opérationnel. Voir [la note Or](or/decisions.md).

**AK-26.** Les liens enregistrés depuis AK-20 ne suffisaient pas à afficher une fiche fiable. Une référence malformée pouvait bloquer la liste, et certaines incohérences laissaient apparaître un état non vérifié. Le service contrôle la chaîne invitation, adhésion et compte dans la société demandée. Seuls les renseignements nécessaires à la consultation sont rendus. La fiche distingue l’invitation acceptée, la transmission du courriel et les droits actuels. La session reste contrôlée séparément. Les cas anciens ou ambigus ne sont pas migrés. Voir les [règles par rôle](membres/decisions.md) et la [fiche membre](fiche/decisions.md).

Une sélection locale devenue invalide pouvait laisser affichée une ancienne société. La vue vérifie l’adhésion active. Un refus explicite d’accès à une société retire celle de la requête d’origine et neutralise une réponse de profil antérieure. Le refus d’une action liée au rôle reste distinct. Une relecture du profil intervient toutes les 60 secondes sur la vue privée visible en fonctionnement normal. Elle s’interrompt sur erreur. Le refus serveur s’applique aux nouvelles demandes sans attendre le rafraîchissement de l’écran. La détection par l’interface dépend du réseau et du navigateur.

## Comparaison des campagnes

| Automatisation | Référence R10-B.1 | R10-C | Ajouts |
| --- | ---: | ---: | ---: |
| Jest serveur | 513 | 513/513 | 0 |
| Vitest interface | 305 | 338/338 | 33 |
| Intégration MongoDB | 109 | 125/125 | 16 |
| Contrat | 1 | 1/1 | 0 |
| **Total** | **928** | **977/977** | **49** |

Les nouveaux tests ont également été lancés sur la référence. Les contrôles ciblés ci-dessous ne s’ajoutent pas aux totaux. Le montage de test de session a ensuite été complété pour exercer le véritable sélecteur d’entreprise.

| Fichier ou groupe ajouté | Avant | Après |
| --- | ---: | ---: |
| `ActivityAvailability.test.tsx` | 1/12 | 12/12 |
| `InvitationMember.test.tsx` | 3/15 | 15/15 |
| Six cas de `workspace.test.tsx` | 1/6 | 6/6 |
| `integration/invitationMembership.mjs` | 4/16 | 16/16 |

Le contrôle Jest existant de `companyInvitation.service.test.js` exige désormais la sélection limitée des champs, le filtre de société et l’exclusion des liens inexploitables. Les autres changements de tests ajoutent des cas. Aucun test écarté, ignoré ou en échec dans les suites finales. La construction du frontend réussit avec une alerte Vite sur le fichier principal de 846,98 ko avant compression. ESLint indique zéro erreur et l’avertissement antérieur de `ReconciliationPage.tsx` à la ligne 54, colonne 9.

| Chrome | Avant correction ou référence attendue | Réussis sur la version finale |
| --- | ---: | ---: |
| R07 à R10-A | 514 | 514/514 |
| R10-B | 138 | 138/138 |
| R10-B.1 | 132 | 132/132 |
| AK-14 | 112/146 | 146/146 |
| AK-26 | 32/46 | 52/52 |
| **Total final** | **784 historiques et 198 nouveaux** | **982/982** |

Les 34 écarts AK-14 et les 14 écarts AK-26 avant correction comptent des assertions, parfois sur une même cause. Six vérifications supplémentaires d’AK-26 nécessitent la fiche ouverte ou la possibilité de reprendre une lecture. La [matrice](matrice.md) distingue les cas exécutés, simulés et indisponibles.

## Garanties financières et réseau

- Les suites historiques contrôlent notamment l’identité des intentions, leur reprise et leur clôture, l’accord sur le taux, la cohérence des écritures, des reçus et des contrepassations. Les références et soldes sont rapprochés au sein de chaque exécution. Le reçu AK-15 `RCPT-DA2F02-000001` de la transaction `QA-261220-46E0` concorde avec les neuf relevés de sa campagne, empreinte comprise. Voir [les contrôles de régression](historiques/decisions.md).
- AK-26 utilise une modification directe de l’état de l’adhésion dans une base jetable. La préparation du test crée un ordre en attente. Le retrait d’accès n’ajoute aucune écriture et ne change ni le solde ni cet ordre. Le marqueur de résultat incertain est artificiel. L’injection ne prouve ni confirmation, ni audit, ni unicité d’une commande de suspension. Voir [les deux sessions](ak26/decisions.md).
- L’[historique de 500 opérations](historique500/decisions.md) conserve les 500 références en ordre sur 50 pages. Une insertion après la dixième page apparaît à l’actualisation. Le retour du détail rétablit la page 25, le filtre et la position. Le parcours H50 compte 58 appels sans refus, 1 006 lignes comptables équilibrées et un solde partenaire final de 1 999 000 FCFA. Les écritures de préparation et l’insertion sont isolées des lectures.
- Deux utilisateurs sur la même IP effectuent 100 requêtes en développement et 100 sur le build, sans 429. Dans un laboratoire séparé avec une fenêtre de 18 secondes et un plafond de 12 lectures, la treizième lecture comptabilisée reçoit un 429 réel. Le navigateur lit `Retry-After` de 16 secondes. La reprise manuelle après 16 809 ms obtient 200. Seule une confirmation distincte crée une collecte en attente (201, taux 84 000, montant 82 000 GNF, deux écritures, aucun reçu). Six autres refus 429 sont simulés dans les variantes, dont deux sur des créations. Un septième est simulé en lecture dans AK-26. Aucun renvoi automatique de création.
- Le relevé `historiques/http401.csv` distingue sept réponses 401 réelles (trois sessions révoquées, trois expirées et un PIN refusé) et sept simulations. Les deux scénarios de charge ordinaires sollicitent volontairement `auth/me` sans jeton (401) et les invitations avec un rôle insuffisant (403). AK-26 ajoute un 401 sans authentification en intégration et une expiration simulée dans Chrome. Les deux 401 historiques rapportés avant cette mission demeurent inexpliqués.

### Observations hors périmètre

Six collisions de codes ont été observées pendant la préparation des données fictives sur la version finale. Les rangs 210 et 221 concernent le parcours AK-15 historique. Les rangs 334, 391, 414 et 448 concernent H50. Chaque tentative concernée est suivie du contrôle de l’absence de ligne pour la clé demandée avant reprise avec cette même clé par le banc. Les relevés finaux ne présentent ni manque ni doublon. Cette méthode de préparation ne constitue pas une garantie supplémentaire pour le produit.

Cinq autres collisions ont été relevées sur la version intermédiaire `b34e802`, hors bilan final. Les rangs sont 384 et 439 sur AK-15, puis 297, 317 et 433 sur H50. Les deux extraits figurent dans `tests/intermediaire/diagnostic.json` avec leurs identifiants et les empreintes des sources.

La lecture de contrôle du taux et la demande de création d’une collecte demeurent distinctes. Un changement intervenant entre ces deux demandes n’est pas exclu par la recette. La garantie atomique et la génération des codes ne font l’objet d’aucune modification R10-C.

## Échecs et reprises hors bilan

1. La première intégration du masque hors ligne sur `b34e802` bloquait le scénario R07 de caisse. Le dernier correctif conserve le formulaire déjà ouvert du gestionnaire, la possibilité de changer de société et la déconnexion. Le solde et les résultats restent masqués. Le refus est local, le PIN est effacé et la reconnexion exige une nouvelle vérification. Les contrôles R07 et AK-11 ont été rejoués intégralement.
2. Un test de session intermédiaire ignorait la lecture de la boîte d’invitations par le véritable sélecteur. L’attente précise les deux lectures permises. Les deux derniers passages ciblés réussissent à 30/30. Les essais de mise au point des composants et du service figurent dans les notes de chaque dossier.
3. Un premier passage AK-11 a dépassé 46 secondes en attendant le reçu. Une réponse 503 du profil est enregistrée. Un premier passage final AK-14 a été interrompu après 34 contrôles. Un événement Windows 2004 signale un épuisement de ressources, sans établir à lui seul la cause des deux incidents. Un démarrage de MongoDB interrompu a laissé le test de contrat ignoré sur cet essai. D’autres passages partiels AK-12, AK-26, MongoDB et ESLint ont été écartés. Les extraits et empreintes se trouvent dans `tests/intermediaire`, `tests/reprises` et `or/essais`.
4. Les campagnes concernées ont été reprises sur la même version applicative, avec les pilotes historiques inchangés, les parcours Chrome en série et la dépendance de lecture QR rétablie depuis le cache local. Les totaux incorporent seulement les passages complets. Aucun quota applicatif ni contrôle historique n’a été assoupli.

## Versions, preuves et décisions

Les cinq commits applicatifs sont `aca7ed1` pour la relation serveur, `41994fc` pour la fiche, `700a60f` pour la session, `b34e802` pour la sélection d’activité et `5f8776d` pour la caisse hors ligne. La version testée est `5f8776d3b932285410bc01658a4651908fcb3147`. Le sixième commit ne contient que les comptes rendus. Le détail des parents, des arbres et des sept correctifs vérifiés en index isolés figure dans `commits.json`. Le dossier de livraison contient les journaux expurgés, les JSON, les CSV, une galerie hors ligne et un vérificateur autonome.

La recette utilise Chrome sur ordinateur avec des fenêtres émulées, des services locaux, des identités fictives et des bases jetables. Aucun essai sur téléphone physique, avec lecteur d’écran ou sur la production. Aucun courriel réel, push, merge ou déploiement. Le [registre des décisions](decisions.md) précise les limites de la session hors ligne et les décisions requises avant tout retrait d’accès depuis le produit, notamment la protection du dernier gestionnaire, les soldes, les opérations en attente et l’audit.
