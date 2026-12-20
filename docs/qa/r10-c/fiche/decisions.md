# AK-26 · Consultation d’une adhésion depuis l’invitation

## Accès proposé

Dans « Invitations de l’entreprise », un gestionnaire actif peut déplier « Voir le membre » sur une invitation acceptée dont le serveur a vérifié le lien. Le bouton comporte le repère dans son nom accessible et indique l’état ouvert ou fermé. La fiche nommée « Fiche du membre » présente l’entreprise, le nom disponible, le repère métier, le rôle actuel, l’état de l’adhésion et une indication de ses droits. Le contrôle est utilisable au clavier avec Entrée et Espace. La présentation mobile regroupe les informations par invitation.

Les droits indiqués sont limités à la consultation des transactions dans les modules activés. La lecture par l’employé porte sur l’entreprise. Celle du partenaire porte sur ses propres transactions. Une adhésion suspendue n’accorde aucun accès à cette entreprise. Les droits particuliers d’un groupe d’agents ne sont pas déduits du rôle. Ces choix suivent `backend/services/transaction.service.js`, `backend/services/dashboard.service.js` et `backend/middlewares/resolveCompanyContext.js`.

Le serveur reste responsable du rattachement. La réponse du GET existant `/api/v1/company-invitations` porte le détail vérifié. Déplier ou fermer la fiche ne déclenche aucun appel. L’interface vérifie aussi l’entreprise sélectionnée et la cohérence entre le rôle, le repère et le statut. Elle ne rapproche aucune identité par son nom ou son courriel. Le montant initial n’est présenté que pour une invitation de partenaire en attente comportant un montant. La fiche ne contient ni solde, ni adresse, ni identifiant technique.

## Limites et choix conservatoires

- Une invitation reste « Acceptée » si l’adhésion passe à « Suspendue ». « Actualiser » relit la source et met à jour la fiche ouverte. Les trois états de l’invitation, du message et de l’adhésion restent distincts. La fiche ne certifie ni une session active ni la livraison du courriel.
- Un lien absent ou incohérent donne « Adhésion à vérifier ». Le journal d’audit de la société est accessible au gestionnaire sans filtre individuel. Il apporte une consultation de l’historique sans acquérir de droit ni confirmer l’identité du membre. Si un ancien serveur renvoie un statut isolé, la ligne le présente comme « Dernier état reçu ». Aucune fiche ciblée dans ce cas.
- Aucune action de retrait ou de suspension n’est ajoutée. La révocation existante concerne exclusivement une demande encore en attente. L’essai de suspension injecte un nouvel état de lecture dans le banc. Il ne déclenche ni n’autorise une intervention métier.
- Le cache de lecture de la liste distingue l’entreprise et l’adhésion du gestionnaire. Un changement de contexte remplace les lignes, une réponse tardive de l’ancienne société ne rouvre pas la fiche. Une relecture bloquée hors connexion ou en erreur retire le détail. Une réponse 401 ou 403 retire aussi le formulaire d’action. Un 429 utilise le délai de reprise R10-B.1. Une interruption réseau temporaire autorise une seule nouvelle tentative de lecture. Aucun rejet ne déclenche d’écriture.

## Reproduction dans Vitest

| Cas | Avant | Après |
| --- | ---: | ---: |
| Consultation, changement d’état, homonymes, contrôles de cohérence et états historiques | 0/6 | 6/6 |
| Employé, partenaire et gestionnaire suspendu | 3/3 | 3/3 |
| Changement de société pendant la réponse | 0/1 | 1/1 |
| 401, 403, 429, panne de transport et pause hors connexion | 0/5 | 5/5 |
| Sept contrôles historiques AK-20 | 7/7 | 7/7 |

Tests de composants sous jsdom avec réponses simulées dans l’adaptateur HTTP. Les cas qui ouvrent la fiche s’arrêtent avant correction sur l’absence du bouton. Ces échecs ne démontrent pas chacun un incident réseau. Le cas où la réponse simulée inclut une autre entreprise vérifie un garde-fou de rendu et ne prouve aucune fuite du serveur.

Les deux exécutions utilisent exactement le même nouveau fichier de tests. La première utilise la copie de `9efb6e8` avec ce test ajouté. La seconde utilise la copie en cours de modification sur le même parent avant le commit local. Les empreintes de `execution.json` portent sur les octets locaux, fins de ligne comprises. Le fichier historique n’a pas été modifié. Les journaux masquent les adresses de test, les chemins locaux et les extraits complets de page. Les contrôles ciblés ne s’additionnent pas au total des suites finales.

Pour rejouer les deux fichiers depuis `frontend`, utiliser `node node_modules/vitest/vitest.mjs run --maxWorkers=1 --reporter=verbose src/features/invitations/pages/InvitationMember.test.tsx src/features/invitations/pages/CompanyInvitationsPage.test.tsx`. La recette Chrome indépendante complète cette mesure de composants.
