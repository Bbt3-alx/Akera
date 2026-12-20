# AK-20 · Invitation traitée dans une autre session

**GO en recette locale.** La vue du gestionnaire distingue le traitement de l’invitation, l’adhésion qui en résulte et la transmission du courriel. Le destinataire vérifié peut répondre depuis « Invitations reçues » quand l’envoi échoue. Aucun renvoi automatique ni retrait d’un accès existant.

## Ce qui a été reproduit

Sur R10-A `adaeb90709bf95a375bfbe4354e739e97106154d`, le gestionnaire consultait seulement la liste des invitations en attente. Une réponse de révocation 404 ne déclenchait pas de nouvelle lecture. La ligne conservait « Révoquer » et affichait une erreur anglaise. Une création confirmée par un 201 ne précisait pas si le service d’envoi avait accepté le message. Le code court figurait dans les réponses des routes autorisées. Les preuves enregistrent uniquement la présence ou l’absence du champ de secret.

Sur 25 contrôles Chrome, 15 aboutissent avant correction et 25 après. Les bases sont indépendantes. Les repères I1 à I3 servent à relier les requêtes aux relevés MongoDB dans chaque campagne et ne permettent aucun accès. Les trois utilisateurs fictifs emploient des profils Chrome distincts. Le gestionnaire consulte Alpha à 1 440 px. Les deux destinataires disposent déjà d’un accès à Bêta et ouvrent leur boîte à 390 px. Ce sont des fenêtres sur ordinateur.

| Cas | Réponse de l’API locale et constat final |
| --- | --- |
| I1, échec du transport simulé | Création 201. L’invitation reste en attente et l’échec d’envoi est indiqué. L’employé utilise son propre compte, sans saisir de code. |
| I1, concurrence entre acceptation et révocation | Le banc retient la requête de révocation jusqu’à l’acceptation 200 dans l’autre session. Une fois libérée, elle obtient un vrai 404 `INVITATION_NOT_FOUND`. La relecture restitue « Acceptée » et « Adhésion active » sans commande de révocation. |
| I2, transmission acceptée par le transport fictif | Création 201 puis acceptation 200 dans une troisième session. « Actualiser » lit à nouveau la liste et affiche le statut de l’adhésion. L’acceptation du message par le service ne certifie jamais sa réception. |
| I3, invitation en attente | Création 201 puis révocation 200 par le gestionnaire. La ligne indique « Révoquée ». Aucune adhésion n’a été créée pour cette invitation. |

L’ordre de `requetes.csv` correspond au départ des appels. La révocation de I1 est donc numérotée avant l’acceptation, mais le serveur la traite ensuite. La colonne « Contexte » indique l’entreprise courante du navigateur. Les routes personnelles de boîte et d’acceptation utilisent l’identité vérifiée et l’entreprise de l’invitation. Les destinataires n’ont pas à être membres d’Alpha pour la voir.

## Rapprochement financier

Chaque base reçoit au départ un financement de 50 000 000 FCFA pour Alpha et un autre de 50 000 000 FCFA pour Bêta. Pour chaque entreprise, chacun des six relevés confirme un mouvement initial, deux lignes équilibrées pour ce financement, zéro variation de caisse, zéro transaction et zéro reçu. L’acceptation des deux invitations d’employé ouvre des adhésions de solde nul. Les contrôles Jest existants conservent aussi les deux écritures de solde initial d’un partenaire. Le traitement financier d’acceptation n’a pas changé.

## Décisions et limites

- Le statut du message vient de son traitement après le commit de création. Les résultats sont transmis au service, échec de l’envoi, non envoyé en mode console ou inconnu. Une exception du fournisseur ne déclenche ni nouvel essai ni journalisation du contenu. Si la sauvegarde de ce statut échoue, l’invitation déjà créée subsiste avec un envoi non confirmé.
- L’acceptation lie l’adhésion à l’invitation dans la transaction existante. La lecture de gestion vérifie l’entreprise et ne charge que le statut de l’adhésion liée. Les fiches antérieures sans lien affichent « Adhésion à vérifier ». Aucun rapprochement sur une adresse potentiellement réattribuée. Le statut actif ne se déduit jamais de la seule acceptation.
- L’interface relit la liste à l’ouverture et au retour au premier plan, sur demande et après la réponse de révocation, y compris en cas d’erreur. La boîte du destinataire relit aussi la liste sur un 404 si le gestionnaire est intervenu entre-temps. Ce fonctionnement ne garantit pas de mise à jour instantanée d’une page immobile sans événement.
- Les réponses HTTP n’incluent ni le code court ni le porteur long. L’accès aux invitations reçues reste lié au compte vérifié et les commandes de gestion restent réservées aux gestionnaires. Vérifier les éventuels clients externes qui dépendraient du code court avant toute mise à niveau. Le mode console ne publie plus le code. La reprise s’effectue dans la boîte authentifiée.
- La recette simule exclusivement la soumission du courriel, son échec et le retard d’une requête. Les créations, acceptations, révocations et lectures passent par l’API et MongoDB. Aucun courriel réel ni confirmation de livraison externe. Les adresses fictives sont masquées dans les captures et les journaux sont expurgés.

## Tests ciblés et pièces

Le banc Jest passe de 21 à 25 succès sur 25. Trois cas sont nouveaux. Le cas antérieur d’acceptation vérifie également le lien avec l’adhésion. Le test du code court conserve son assertion et exige désormais une option explicite `includeCode` réservée à la sérialisation interne. Les routes HTTP ne fournissent pas cette option. Un nouveau test contrôle l’absence de secret par défaut.

Les trois premiers tests Vitest passent de zéro à trois succès. Un quatrième cas ciblé a ensuite reproduit le défaut inverse sur la boîte du destinataire, avec les trois autres volontairement non sélectionnés. La suite finale obtient quatre succès sur quatre. ESLint ciblé termine sans erreur. Les journaux `api-*`, `client-*` et `boite-*` distinguent ces étapes. Ces cas sont inclus dans les suites générales.

Les dossiers `avant` et `apres` contiennent chacun six captures et le détail de campagne en JSON. Les CSV regroupent les requêtes observées, les états des invitations et les contrôles de caisse. Les 25 contrôles comprennent les diagnostics d’absence de réponse secrète et de mouvement supplémentaire. Les scripts en mode avant peuvent terminer normalement malgré des écarts consignés.

Depuis ce dossier, `python -X utf8 verifier.py` vérifie les pièces hors ligne. Pour une nouvelle campagne de laboratoire sur une sortie vierge, utiliser `node recette-ak20.mjs MODE SOURCES SORTIE PLAYWRIGHT` avec des chemins absolus, le mode `avant` ou `apres`, les dépendances de test installées, Chrome et le cache MongoDB 7.0.26. Les ports de test locaux sont 25531, 25532 et 16479 pour Redis. Les requêtes externes sont bloquées et le transport d’invitation est remplacé avant toute création.
