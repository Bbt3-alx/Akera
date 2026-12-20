# R08 · Cycle de vie et décisions d’architecture

Une confirmation de l’utilisateur définit une intention. Les appels de reprise peuvent être nombreux. Ils visent tous l’identité d’origine. Deux opérations aux mêmes montants et au même bénéficiaire restent indépendantes si l’utilisateur les crée délibérément.

## Cycle de vie

```mermaid
stateDiagram-v2
    [*] --> draft
    draft --> submitting : Identité enregistrée avant le POST
    submitting --> confirmed : Réponse cohérente
    submitting --> rejected : Refus certain au premier envoi
    submitting --> unknown : Coupure, délai dépassé ou fermeture
    rejected --> draft : Corriger la saisie
    unknown --> reconciling : Vérifier le statut
    reconciling --> unknown : Introuvable, en cours ou service indisponible
    reconciling --> confirmed : Document autorisé retrouvé
    unknown --> submitting : Reprise volontaire avec la même clé
    confirmed --> draft : Nouvelle création explicite
    confirmed --> [*] : Paiement retrouvé
```

| État | Ce que fait le client |
| --- | --- |
| `draft` | Formulaire en mémoire, aucun effet financier. |
| `submitting` | Une trace minimale est écrite avant transport. Le verrou local protège la réservation de la clé. Un nouveau clic ne soumet pas en parallèle dans le même formulaire. |
| `unknown` | Le résultat est à vérifier. Une trace existante sans preuve serveur dans la vue courante est traitée avec prudence, même si le navigateur a été fermé brutalement. |
| `reconciling` | Lecture authentifiée, sans mouvement comptable. L’indicateur de vérification est transitoire. Fermer l’onglet à ce stade laisse la trace récupérable. |
| `confirmed` | Une réponse du serveur permet d’afficher la référence et, pour un paiement conclu, le reçu correspondant. Une création confirmée peut être suivie d’une autre avec une nouvelle clé. |
| `rejected` | Un refus certain du premier envoi rend la correction possible. Un refus reçu après une tentative incertaine ne prouve pas l’absence de l’écriture initiale. |

## 1. Réutiliser les identités métier

| Parcours | Avant R08 | Identité et durée côté serveur |
| --- | --- | --- |
| AK-03, collecte | Clé générée dans le gestionnaire de soumission, remplacée à chaque clic. La soumission suivante créait une nouvelle identité, même avec les mêmes données et le même PIN. | Index unique partiel sur entreprise, créateur et clé de la collecte. |
| AK-04, transaction | Empreinte et clé dans le composant React. Réessai protégé tant que l’instance et les données restaient les mêmes. Le succès, F5, un départ de la page ou une reconnexion perdaient cette identité. | Index unique sur clé, entreprise, créateur et adhésion. Comparaison des champs métier normalisés indépendamment du taux courant. |
| AK-06, retrait | Clé neuve à chaque envoi. Une référence fournie par le client était facultative. Deux demandes en attente pouvaient apparaître sans identifiant lisible. | Index unique partiel sur entreprise, créateur et clé. Le serveur attribue un code public aux nouvelles demandes dépourvues de référence. Le code généré est un résultat, exclu de l’empreinte de rejeu. |
| AK-08, paiement | Le serveur reconnaissait la transaction déjà payée. Une réponse perdue laissait le dernier état « En attente » et la confirmation à l’écran. | Le code de la transaction dans la société reste la clé métier. L’identifiant immuable de la transaction fait office d’empreinte de cette commande sans montant fourni par le caissier. Le paiement conclu est lié au payeur et au reçu. |

Les documents métier n’ont pas de TTL. Le TTL de 30 secondes de `IdempotencyKey` s’applique à un autre mécanisme. Les tests contrôlent les index et vieillissent les documents des trois créations jusqu’en 2001 avant reprise. La garantie tient pendant la vie des documents et de leurs index. Si une politique de purge est introduite, il faudra conserver une preuve durable des clés consommées avant de supprimer les documents.

Pour les créations, la nouvelle clé contient le préfixe `r08`, un UUID aléatoire et le SHA-256 de la portée entreprise, utilisateur, type et UUID. La portée est publique. L’API contrôle toujours le contexte authentifié, la société, le rôle et l’adhésion. Une clé R08 d’une autre portée donne un conflit à la création, et aucune donnée à la consultation. Les clés historiques restent interprétées dans leurs périmètres d’origine. L’empreinte métier locale est distincte, calculée sur les seuls champs de saisie autorisés et l’UUID. Le serveur fait sa propre comparaison du contenu.

## 2. Persister le minimum utile

La mémoire React ne survit pas à F5. Le stockage de session ne garantit pas la reprise après fermeture du navigateur. Un service de brouillons côté serveur exigerait une nouvelle persistance avant le premier POST et un protocole pour retrouver ces brouillons. Le choix retenu utilise `localStorage` pour un petit enregistrement par utilisateur, entreprise et type de création. Les paiements sont en plus séparés par code. Le hook `useFinancialIntent` est partagé par les trois créations. Le paiement garde un parcours spécifique car sa référence existe avant toute remise.

- L’enregistrement contient l’identité, la clé, la portée, l’empreinte, l’état, l’heure initiale, l’identifiant de tentative et, si connue, la référence serveur. Les noms, téléphones, notes, montants en clair, PIN, mots de passe, jetons et PDF sont exclus. La politique de connexion existante reste inchangée.
- L’empreinte locale est une aide à la comparaison. Les données sont ressaisies après fermeture et le PIN reste exigé sur les parcours qui le demandent. Un identifiant de tentative distinct empêche un refus ancien de libérer la clé d’un envoi plus récent.
- La réservation utilise Web Locks pour la courte comparaison et écriture locales. Les onglets se synchronisent par événement de stockage. Le verrou est libéré avant l’attente réseau. Une trace corrompue, un stockage indisponible ou l’impossibilité de réserver la clé bloquent l’envoi de création.
- L’utilisateur peut vérifier le résultat sans ressaisir les détails. Une création incertaine peut être rejouée à l’identique pendant **30 jours**. Au-delà, ou si l’horloge locale précède la date de création, seule la vérification reste proposée. La trace ne disparaît pas au changement d’entreprise, à la déconnexion ou à l’expiration de la session. Une création confirmée reste repérable jusqu’à la décision « Nouvelle opération ». Une vue rechargée exige une vérification serveur avant de présenter une confirmation.
- Pour un paiement, le serveur reste consultable par code pendant la conservation de la transaction. La trace en attente est retirée après résolution. Un onglet ayant gardé une fiche périmée doit obtenir son propre état. Aucun délai ne crée une seconde transaction ni une nouvelle remise.
- Si la recherche reste sans résultat après expiration, le gestionnaire doit rapprocher l’historique et le journal avant toute nouvelle opération. Aucun effacement automatique de l’incertitude. L’effacement manuel des données du navigateur, un autre appareil ou un nouveau profil peuvent faire perdre le repère local.

## 3. Réconcilier en lecture seule

| Requête GET | Autorisation et résultat attendu |
| --- | --- |
| `/transactions/intent` | Auteur et adhésion dans la société, transaction d’origine. |
| `/correspondent-collections/intent` | Auteur et adhésion, y compris l’appartenance au correspondant pour un partenaire. |
| `/correspondent-deliveries/intent` | Gestionnaire auteur dans l’entreprise sélectionnée, demande et référence initiales. |
| `/transactions/payment/:transactionCode` | Gestionnaire autorisé. Après paiement, uniquement le payeur d’origine. Transaction et reçu lorsqu’il existe. |

Les trois premières lectures reçoivent `Idempotency-Key` dans un en-tête. Les quatre réponses utilisent `Cache-Control: private, no-store`. Un 404 peut signaler une écriture encore en cours ou un résultat invisible. Une vérification indisponible garde l’issue inconnue. Le client ne rejoue jamais automatiquement sur reconnexion.

Les créations restent atomiques avec les soldes et le journal. Après une collision concurrente sur l’index attendu, les services relisent le gagnant dans une nouvelle session et contrôlent la compatibilité avant de le retourner. Le même montant avec une nouvelle identité reste admissible. Une demande de retrait en attente ne réserve ni ne débite de fonds. Un paiement déjà conclu n’autorise pas une nouvelle remise. La preuve informatique du débit est distincte de la remise physique des espèces.
