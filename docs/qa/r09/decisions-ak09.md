# AK-09 · Ce que prouve une ligne du journal

## Lecture et décision

Avant la correction, le même libellé était produit à la fin d’une requête HTTP réussie, qu’il y ait eu une nouvelle écriture ou un simple retour du résultat existant. Un code, un montant et deux réponses 200 ne permettent pas de conclure à deux paiements.

Le journal conserve une trace par demande admise sur les routes classiques de création, de paiement, d’annulation et de contrepassation. L’écriture de la tentative intervient après les contrôles d’accès de la route. Si cette première journalisation échoue, la demande ne part pas au service financier. Les refus d’accès en amont et les coupures avant arrivée au serveur n’ont pas de trace dans ce journal métier. La commande de vérification de statut ne produit pas de mouvement.

| Libellé visible | Preuve et interprétation |
| --- | --- |
| Tentative | Demande acceptée par le serveur pour traitement, sans résultat certain à cet instant. |
| Refus | Réponse 4xx, à l’exception de 408, sans effet déjà validé pour cette demande. Une autre tentative peut avoir abouti. |
| Résultat à vérifier | Rupture de la connexion, réponse 408 ou erreur serveur avant confirmation. Ce libellé signale aussi un lien d’écriture incohérent à la lecture. |
| Opération enregistrée | Création liée à deux lignes du grand livre, au débit du partenaire et au crédit de la compensation. |
| Paiement enregistré | Quatre lignes, en deux paires passant par la position de change. La référence du reçu d’origine est attachée au paiement. |
| Annulation enregistrée | Deux lignes qui soldent la création encore en attente. |
| Contrepassation enregistrée | Six contre-écritures qui soldent le paiement et la création. Les écritures initiales et le reçu d’origine demeurent. |
| Rejeu sans nouvel effet financier | Document compatible retrouvé par le service de création ou paiement déjà exécuté par le même gestionnaire. La trace est conservée, sans nouvelles écritures. |
| Effet non documenté | Anciennes traces des transactions et autres demandes financières pour lesquelles le lien à des lignes comptables n’est pas établi. Aucune déduction à partir de leur proximité dans le temps, de leur montant ou du seul statut final. |
| Tentative clôturée sans mouvement | Clôture explicite d’une intention absente par son auteur. Elle bloque une exécution tardive. |

## Atomicité et vérification

Le service de transaction reçoit une fonction liée à la tentative authentifiée. Il lui fournit le document et les écritures effectivement insérées, dans la même session MongoDB que les mouvements et que le reçu éventuel. L’échec de rattachement annule l’ensemble. Les reprises internes de MongoDB conservent la même tentative. Une déconnexion tardive ne peut pas remplacer un état enregistré ou rejoué. Un traitement toujours en cours peut faire passer un résultat provisoirement inconnu à un résultat établi.

Le serveur conserve les références exactes des lignes. À la lecture, une seule requête supplémentaire par page retrouve les écritures concernées dans la même entreprise. Le service vérifie le rattachement à la transaction, l’unicité des identifiants, le nombre, l’ordre, les comptes, les devises et l’équilibre de chaque paire. Ces contrôles évitent par exemple de présenter les deux lignes de création comme un paiement. L’écran présente les montants du grand livre. La vérification n’utilise ni le taux courant ni un montant annoncé dans la requête.

Les compteurs du journal dénombrent les événements. Les montants d’activité du tableau de bord proviennent des transactions classées par statut. La balance générale et la reconstitution des comptes utilisent les débits et crédits du grand livre. Les tests rapprochent les soldes de caisse et de partenaire des écritures, avec un solde d’ouverture fictif.

## Réserves

- Les rejets et les réponses indéterminées sont classés après la fermeture de la réponse HTTP. Une consultation immédiate peut encore voir « Tentative ». Un arrêt brutal peut aussi laisser ce statut. Une actualisation permet de relire l’état durable.
- Les filtres et les compteurs portent sur le statut enregistré. Une dégradation constatée à la lecture des liens comptables déclenche « Résultat à vérifier » à l’écran, sans réécriture du journal historique.
- Le contrôle de la forme des écritures correspond aux quatre parcours classiques actuels. Si les comptes ou le nombre de lignes changent, ce contrôle devra évoluer en même temps. Aucune règle de débit ou de crédit n’a été changée par AK-09.
- Les autres familles de demandes conservées dans l’ancien format sont identifiées prudemment. Une demande absente de l’API ou une remise physique d’espèces ne peuvent être établies à partir du seul journal.
