# R10-B.1 · Matrice avant et après

Le préfixe des routes est `/api/v1/`. Les ouvertures Chrome naviguent directement vers `/app/correspondent-collections?tab=create-transaction`. Les identités et les financements sont créés en base avant tout appel HTTP. Les deux connexions de préparation sont comptées dans la fenêtre et séparées de la navigation. Les campagnes utilisent une seule instance API par parcours et deux comptes fictifs derrière une seule IP de boucle locale. Aucun rechargement du compteur au milieu du parcours.

## Appels des parcours Chrome

| Action | Développement R10-B | Développement final | Build R10-B | Build final |
| --- | ---: | ---: | ---: | ---: |
| Préparation, connexions explicites | 2 | 2 | 2 | 2 |
| Entrée directe à froid, compte P1 | 10 | 4 | 8 | 4 |
| Saisie du bénéficiaire, du téléphone et du montant | 0 | 0 | 0 | 0 |
| Aller dans « Mes transactions » | 0 | 1 | 0 | 1 |
| Retour à « Créer une transaction » | 0 | 0 | 0 | 0 |
| Retour navigateur vers « Mes transactions » | 0 | 0 | 0 | 0 |
| Nouvel onglet de la même session P1 | 10 | 4 | 8 | 4 |
| Ouverture du second compte P2 | 10 | 4 | 8 | 4 |
| Visibilité et retour réseau simulés, cache chaud | 0 | 0 | 0 | 0 |
| Témoins de session absente et rôle insuffisant | 2 | 2 | 2 | 2 |
| Précharge volontaire par P2 pour atteindre 96 appels | 62 | 79 | 68 | 79 |
| Nouvelle ouverture de P1, appels initiaux et relances | 16 | 4 | 12 | 4 |
| **Nombre total d’appels** | **112** | **100** | **108** | **100** |
| **Dont 429 non souhaités** | **12** | **0** | **8** | **0** |

Chaque colonne représente un navigateur et une base indépendants. La navigation normale sans précharge ne déclenche aucun 429, y compris sur la référence. La liste demandée au clic n’était auparavant gratuite qu’en apparence, son coût étant déjà imputé à la création. Les nouvelles ouvertures chargent quatre GET, dont deux propres au module. Le nombre d’appels de précharge augmente mécaniquement parce que le premier parcours en consomme moins.

L’intervalle entre la première et la dernière requête est de 14,155 s puis 27,817 s en développement, de 11,440 s puis 13,238 s sur les builds. La saisie est automatisée. Chaque navigation attend la stabilisation de l’écran. Le banc observe le retour du réseau pendant 1,35 s et la fin de la tentative limitée pendant au moins 1,7 s. La précharge utilise des lectures successives réalisées dès réception de la réponse. Les durées incluent les coûts locaux de compilation à la demande et de capture. Elles ne constituent pas un comparatif de performance.

### Détail à froid

| GET | Développement avant | Build avant | Final, les deux modes |
| --- | ---: | ---: | ---: |
| `auth/me` | 1 | 1 | 1 |
| `company-invitations/mine` | 1 | 1 | 1 |
| `security/transaction-pin/status` | 1 | 1 | 1 |
| `company/exchange-rate` | 1 | 1 | 1 |
| `correspondent-collections/correspondents` | 1 | 1 | 0 |
| `correspondent-collections?page=1&limit=50` | 2 | 1 | 0 |
| `correspondent-deliveries?page=1&limit=50` | 2 | 1 | 0 |
| `correspondent-modification-requests?page=1&limit=50` | 1 | 1 | 0 |

Les [mesures du module](vue/decisions.md) isolent les dix onglets des partenaires et gestionnaires sans la barre de navigation. Les preuves globales détaillent les actions dans `volumes.csv` et les requêtes horodatées dans `requetes.csv`. Les prévols CORS, terminés avant le limiteur, ne figurent pas dans ces deux CSV. Ils sont mesurés séparément par la sonde API.

### Après 96 appels

Sur le build R10-B, la réponse au n° 100 reste un succès. Les quatre refus suivants concernent les modifications, le statut de PIN, le taux et la boîte d’invitations. Les quatre appels sont renouvelés après 1 103 à 1 111 ms. En développement, six refus sont suivis de six relances après 1 088 à 1 100 ms. Le premier GET de collectes réussit avant un GET refusé sur cette même liste. L’ordre des ressources en concurrence varie. L’ensemble exact des quatre routes fourni dans le signalement est rejoué indépendamment par la [sonde serveur](api/decisions.md).

Sur les deux passages finaux, le compteur global atteint 100 sur 300. Le compte P1 atteint 14 lectures sur 100, P2 en atteint 83 sur 100. Les deux connexions et l’accès anonyme ne sont pas des lectures vérifiées. Le 403 d’autorisation est compté après vérification de l’identité. La dernière ouverture fait quatre lectures à 200.

## Refus attendus et reprises

| Cas | Constat sur la version finale |
| --- | --- |
| Protection nominale | La sonde API refuse la 101e lecture de chacun des deux utilisateurs et la 301e requête globale. Elle conserve le filtrage des connexions et des écritures. |
| Fenêtre courte réservée au test | Le vrai limiteur est paramétré localement à 12 demandes sur 18 s pour le seul processus de cette campagne. Le 13e GET vérifié est un 429 sur le taux. Le navigateur lit `Retry-After` à 16 s. |
| Taux en mémoire | L’écran annonce « Taux non confirmé ». Le brouillon reste présent, le PIN est effacé. Aucune requête pendant l’attente, au focus, au retour réseau ni à échéance. Après 16 767 ms, le clic émet un seul GET réussi. |
| Conditions modifiées | Passage fictif de 82 000 à 84 000 GNF pour 5 000 FCFA. L’accord sur le taux précède une nouvelle saisie du PIN. Le clic d’envoi déclenche un contrôle de taux distinct puis un seul POST à 201. |
| En-tête absent, invalide ou date HTTP | Trois réponses 429 simulées. Les deux replis indiquent un délai serveur inconnu et une attente locale de 30 s. La date HTTP donne 5 s dans cette campagne. La relance nécessite un clic. |
| Liste en erreur | Une réponse simulée à 429 sur les collectes n’empêche pas d’utiliser la création. |
| Écriture refusée et statut absent | POST intercepté par le banc et refusé à 429 avant l’API. Aucun second envoi sur reconnexion ou expiration du délai. Le vrai GET de statut reçoit 404, avec intention conservée. |
| Sortie refusée | Le 429 simulé sur la déconnexion provoque un verrouillage local et une mention de révocation à confirmer. Retour navigateur sans réouverture privée. |

Les refus simulés sont visibles dans `chrome/variantes/recette.json` sous « Refus simulé ». Ces réponses ne sont pas des appels reçus par le serveur. Les compteurs du serveur et les contrôles d’interface sont séparés.

## Historique AK-15 et comptes

| Mesure | R10-B | R10-B.1 |
| --- | ---: | ---: |
| Pages Chrome de dix lignes | 50 | 50 |
| Références initiales retrouvées une seule fois | 500 | 500 |
| Appels de la campagne | 58 | 58 |
| Lectures restantes après la première page filtrée | 93 | 94 |
| Restantes après la page 50 | 43 | 44 |
| Restantes après actualisation | 42 | 43 |
| Durée du balayage en millisecondes | 8 715 | 14 652 |
| Refus | 0 | 0 |

Insertion après la page 10. Consultation de la ligne 250 puis retour page 25. Les 500 rangs d’origine restent alignés sur l’ordre attendu. L’actualisation volontaire fait apparaître le 501e élément. Les variations de durée dépendent de la charge locale. Voir [les relevés et limites AK-15](historique500/decisions.md).

Le seul ordre créé par la recette ciblée de saturation est `TX-59157427`. Pour le compte correspondant d’Alpha, le solde passe de 0 à 82 000 GNF. Le débit `CASH_HELD_BY_CORRESPONDENT` et le crédit `PARTNER_BALANCE` sont égaux à 82 000 GNF. Le montant à payer est de 4 880 FCFA. Aucune sortie de caisse pour cet ordre en attente. Les deux caisses restent à 50 000 000 FCFA et le solde partenaire à 2 500 000 FCFA. Le journal passe de quatre à six lignes. Aucun reçu. Toutes les simples lectures conservent leurs états d’ouverture respectifs.

Les relevés des campagnes historiques sont indépendants. Ne jamais associer une référence de l’une aux comptes d’une autre. Les rapprochements sont dans [les résultats historiques](historiques/decisions.md).
