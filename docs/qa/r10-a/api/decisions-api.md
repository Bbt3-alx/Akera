# AK-11 et AK-12 · Contrat de session de l’API

## Résultat reproduit sur R09

Le contrôleur de déconnexion effaçait un cookie nommé `token`. Les lectures et commandes de l’application s’authentifiaient avec l’en-tête `Authorization`. Une réponse 200 de cette route n’empêchait donc pas la réutilisation du même jeton.

Les essais d’intégration utilisent les routeurs Express d’authentification et de caisse, deux scénarios distincts avec des comptes fictifs et une réplique MongoDB locale jetable. La référence de dépôt fictive `QA-DEPOT` est réutilisée dans des entreprises de test différentes. Les routes sont montées sous `/auth` et `/cash` dans ce banc. Leurs préfixes applicatifs sont `/api/v1/auth` et `/api/v1/company/cash`.

| Après confirmation HTTP 200 de la déconnexion | R09 | R10-A |
| --- | ---: | ---: |
| GET du profil avec la même session | 200 | 401 |
| GET de la caisse avec la même session | 200 | 401 |
| POST du dépôt avec la même session et un PIN valide | 201 | 401 |
| Caisse, de 0 FCFA à | 100 FCFA | 0 FCFA |
| Mouvement de caisse | 1 | 0 |
| Écritures de financement | 2 | 0 |
| Reçus | 0 | 0 |

Les refus de R10-A portent le code `TOKEN_REVOKED`, sans contenu privé. Une autre session du même compte peut encore effectuer son propre dépôt autorisé. Le contrôle de version globale reste applicable à toutes les sessions. Le scénario séparé de correction du PIN obtient déjà sur R09 un seul dépôt de 100 FCFA après un premier refus, avec deux lignes équilibrées et sans reçu. Il reste vérifié sur R10-A.

## Décisions

- À chaque émission, `generateAccessToken` ajoute un `jti` aléatoire. Deux connexions d’un même compte dans la même seconde ont des identités distinctes. La validité reste de 15 minutes. La variable `AKERA_TEST_SESSION_SECONDS` ne réduit cette durée que sous `NODE_ENV=test`, pour un entier compris entre 1 et 900.
- `POST /api/v1/auth/logout` attend désormais le Bearer de la session visée. Le serveur vérifie sa signature et sa validité, l’auteur, la version globale et le statut du compte. Ni le corps de requête ni un identifiant d’entreprise ne peuvent désigner une autre session. La suppression historique du cookie est conservée.
- Une réponse 200 exige l’acquittement majoritaire de l’écriture dans MongoDB. La collection additive `RevokedSession` ne contient que l’empreinte SHA-256 du porteur authentifié comme clé primaire et sa date d’expiration. Cette identité fonctionne aussi avec les sessions R09 sans `jti`. Aucun nouveau stockage du jeton, du PIN ou d’un profil. Un index TTL sur `expiresAt` nettoie les décisions échues. L’admission vérifie l’expiration indépendamment de la cadence de ce nettoyage.
- Les routes protégées par `verifyToken` consultent la décision sur le primaire à chaque requête, parallèlement à la lecture existante du compte. Les réponses protégées et d’authentification portent `Cache-Control: private, no-store`. Une panne de consultation bloque l’accès. Un échec d’écriture ne donne aucune confirmation de déconnexion.
- L’admission d’une requête est le point de contrôle. Une opération déjà autorisée avant la révocation peut avoir été validée même si le navigateur ne voit plus la réponse. Préserver les repères R08 pour rapprocher son résultat en lecture après authentification, sans renvoi automatique.

## Qualification des réponses

| Statut et code | Signification |
| --- | --- |
| 401 `TOKEN_EXPIRED` | La date de fin est atteinte sur un jeton signé. |
| 401 `TOKEN_REVOKED` | Session déconnectée, y compris une nouvelle présentation après révocation, ou version globale modifiée. |
| 401 `TOKEN_INVALID`, `AUTH_HEADER_INVALID`, `TOKEN_MISSING` | Identifiant de session invalide ou absent. |
| 401 `INVALID_TRANSACTION_PIN`, `TRANSACTION_PIN_REQUIRED`, `INVALID_CURRENT_PIN`, `INVALID_PASSWORD` | Échec propre à l’action. Le refus seul ne clôt pas la session. |
| 403 `COMPANY_ACCESS_DENIED` ou refus de rôle | Réévaluer l’accès demandé. La session peut rester valide dans un autre périmètre. |
| 403 `USER_INACTIVE` ou `TOKEN_UNAUTHORIZED` | Compte inactif ou absent. |
| 503 `SESSION_UNAVAILABLE` ou coupure sans réponse | L’issue reste à vérifier. Une sortie locale ne certifie pas la révocation distante. |

## Validation et portée

`node --test --test-concurrency=1 backend/integration/sessionLifecycle.mjs` exerce neuf scénarios additionnels. Avant changement, sept échouent et deux passent. Après changement, neuf passent. Aucune modification d’assertion existante de la suite backend. Les 28 tests Jest ciblés restent inclus dans les suites générales.

L’expiration réelle est obtenue par connexion à l’API avec une durée de trois secondes, attente de l’échéance du jeton, lecture et dépôt simultanément refusés, nouvelle connexion puis vérification des deux sessions. Un autre test emploie un jeton de test déjà expiré pour isoler le code d’erreur. Les pannes MongoDB de consultation et d’écriture sont simulées par substitution des méthodes du modèle. Ce dernier test vérifie le comportement d’échec et ne représente pas une panne de réplication réelle.

Les journaux `api-rouge.log`, `api-vert.log` et `api-jest.log` ont été expurgés. Les relevés `preuves-api.json` et `mouvements-api.csv` reprennent les observations de caisse de chaque campagne. Chaque scénario repart sur son propre compte.

## Compatibilité, exploitation et retour arrière

1. Préparer la collection et son index TTL si la création automatique des index est désactivée. Synchroniser les horloges des nœuds API et MongoDB. Le coût ajouté est une consultation indexée par requête protégée et une écriture par déconnexion confirmée. Aucune migration de solde ni réécriture d’historique.
2. Tous les serveurs de lecture et de mutation doivent contrôler les révocations avant que les clients présentent une sortie comme confirmée. Une instance ancienne peut accepter un jeton révoqué, et son ancienne route de sortie peut retourner un succès sans révocation. Les anciens clients qui n’envoient pas le jeton ne peuvent plus obtenir la confirmation. Un client qui ne fait qu’effacer son état local ne révoque pas le porteur sur le serveur.
3. Deux jetons R09 strictement identiques ne sont pas distinguables. Ils représentent la même session jusqu’à échéance. Les sessions historiques aux porteurs différents restent indépendantes. Toutes les sessions émises par Akera ont une échéance. Pour les seuls porteurs signés sans échéance des anciennes fixtures d’intégration, une éventuelle révocation reste conservée sans TTL effectif.
4. Pour un retour arrière, conserver le contrôle de révocation et ses décisions sur toutes les instances. Si ce contrôle doit disparaître, suspendre les admissions et l’émission des sessions jusqu’à expiration des jetons concernés ou organiser une invalidation globale validée avant réouverture. Restaurer une version qui ignore les décisions pendant leur validité réactiverait les sessions révoquées. Les contraintes R09 restent applicables, avec `approval` sur chaque nouvelle création et la garde R08.1 active sur chaque serveur avant exposition de la clôture. Aucun déploiement ni retour arrière effectué.
