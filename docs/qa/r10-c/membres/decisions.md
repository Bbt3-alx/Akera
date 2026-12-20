# AK-26 · Adhésion liée à une invitation

**Consultation vérifiée. Retrait d’accès en attente d’une décision métier.** L’audit `docs/audits/ux-ui-audit.md` relevait l’absence de fiche après acceptation. AK-20 enregistrait déjà le lien vers une adhésion pendant l’acceptation dans `services/companyInvitation.service.js`. Le modèle admet l’état `suspended`. Les routes inspectées ne fournissent aucune commande de suspension générale de cette adhésion.

## Qui peut faire quoi

Les références du tableau sont relatives à `backend/`. La société A désigne celle sélectionnée pour la lecture. Les règles s’appliquent de nouveau si la même personne passe à B.

| Acteur et contexte | Actions et limites | Sources |
| --- | --- | --- |
| Session valide d’un compte actif et vérifié | La sélection `x-company-id` désigne une société existante, active et non supprimée. Le serveur charge l’adhésion active du compte dans cette seule société. Le rôle et les droits transmis par le client ne remplacent pas cette recherche. | `middlewares/verifyToken.js`, `middlewares/requireVerifiedUser.js`, `middlewares/resolveCompanyContext.js` |
| Gestionnaire actif de A | Créer une invitation employé ou partenaire, lister les invitations de A et révoquer une invitation encore `pending` de A. La fiche s’appuie sur cette même lecture. Le journal d’audit de A est consultable sans supposer qu’il contient le rattachement recherché. | `routes/companyInvitationRoute.js`, `services/companyInvitation.service.js`, `routes/auditTimelineRoute.js` |
| Employé actif de A | Consultation des transactions de A. Aucune administration des invitations. Les actions d’agent distant dépendent en outre des modules et des droits du groupe. | `controllers/transaction.controller.js`, `routes/companyInvitationRoute.js`, `routes/remoteAgentPayoutRoute.js`, `services/remoteAgentPayout.service.js` |
| Partenaire actif de A | Historique des transactions dont il est l’auteur dans A. Création soumise aux contrôles du module, du compte, du taux et du débit. Aucune administration des invitations. | `routes/transactionRoute.js`, `controllers/transaction.controller.js`, `services/transaction.service.js`, `routes/companyInvitationRoute.js` |
| Destinataire vérifié, même sans adhésion dans A | Boîte et résolution personnelles. L’acceptation requiert une invitation en attente, non échue, adressée au compte. Le rejet exige le destinataire et l’état en attente. Une adhésion existante exclut une nouvelle acceptation pour le même compte et la même société. | `routes/companyInvitationRoute.js`, `services/companyInvitation.service.js`, `models/CompanyMembership.js` |
| Adhésion absente, invitée ou suspendue dans A | Accès refusé aux routes de A protégées par le contexte société. La session peut rester valide et conserver ses adhésions actives dans B. `GET /auth/me` renvoie les seules adhésions actives. Une invitation acceptée demeure acceptée. | `middlewares/resolveCompanyContext.js`, `services/auth.service.js`, `services/membership.service.js` |
| Gestionnaire d’un groupe d’agents dans A | Avec les contrôles du module et du PIN, la modification d’un membre du groupe vise cet objet de groupe. La règle du dernier payeur en présence de paiements en attente concerne uniquement ce groupe. | `routes/remoteAgentPayoutRoute.js`, `services/remoteAgentGroup.service.js`, fonctions `wouldLeaveNoActivePayMember` et `assertNoPendingPayouts` |

## Vérification du lien

- La liste de gestion suit le lien enregistré à l’acceptation. Le serveur vérifie de nouveau la société, le rôle, l’auteur de l’invitation, la date d’acceptation présente, le compte lié et la cohérence de son adresse. Le nom et l’adresse ne servent jamais à retrouver une adhésion. Une adresse changée peut demander une vérification manuelle.
- Une référence absente, invalide, orpheline, hors société, incohérente ou répétée dans les acceptations de A laisse la fiche et le statut d’adhésion non confirmés. Le contrôle des doublons utilise la liste complète des acceptations de A, y compris avec le filtre `accepted`. Préserver cette portée si la liste est paginée ultérieurement.
- Le repère public `PT` du partenaire reste celui de R09. Le repère `EM` de l’employé est également propre à son adhésion. Ces repères ne confèrent aucun droit. La fiche contient seulement le nom, le repère, le rôle et l’état actuel. Elle utilise l’entreprise déjà fournie. Le solde initial est retiré des lignes acceptées en gestion. Les autorisations techniques de groupes, soldes courants, identifiants du destinataire et secrets d’invitation sont exclus de la fiche.
- Une acceptation peut coexister avec un envoi échoué et une adhésion désormais suspendue. Aucun de ces trois états ne prouve une session ouverte. La réponse du prestataire n’atteste pas la lecture du courriel. Les règles AK-20 de création, d’acceptation et de révocation restent inchangées.

## Questions métier à trancher avant tout retrait

1. Qui peut demander, décider, exécuter et annuler une suspension ou une réactivation, notamment pour soi-même ou le dernier gestionnaire ? Quelle délégation et quelles traces d’audit sont obligatoires ?
2. Quelle procédure s’applique aux soldes positifs ou négatifs, aux groupes d’agents, aux opérations en attente, aux paiements, aux contestations et aux intentions dont le résultat reste incertain ? Qui pourra en assurer la reprise ?
3. Quel responsable peut rétablir un lien historique absent ou ambigu, avec quelles pièces et quelle validation ?

Aucune commande, migration ou règle de liquidation ajoutée. Confirmation, annulation, double clic, concurrence et audit d’une suspension métier sont donc sans parcours exécutable. Seul l’état déjà suspendu est injecté dans la réplique de test. Cette injection et la consultation du journal ne constituent pas une procédure de suspension.

## Preuves serveur avant et après

Les deux passages MongoDB ciblés utilisent le même fichier `integration/invitationMembership.mjs` ajouté à la copie de référence puis à la version locale. Les invitations fictives en attente sont insérées en base et acceptées par la route réelle. Aucun courriel envoyé.

| Passage ciblé | Référence 9efb6e8 | Code AK-26 |
| --- | ---: | ---: |
| MongoDB jetable et API locale | 4/16 | 16/16 |
| Jest, quatre suites d’invitations | 25/25 | 25/25 |

Avant correction, les rôles de lecture et les liens absents, orphelins ou hors société étaient déjà contrôlés. Une référence malformée provoquait une réponse 400 pour la liste. D’autres incohérences laissaient apparaître un statut non vérifié. Le contrôle Jest de projection dans `__tests__/services/companyInvitation.service.test.js` exige maintenant les seuls champs nécessaires au contrôle du lien, le filtre de société et l’exclusion des références inexploitables. Les 24 autres contrôles de ces suites conservent leurs libellés.

Le 16e cas MongoDB utilise la même session dans deux entreprises. Un solde d’ouverture de 10 000 FCFA dans A et une transaction de 5 000 FCFA en attente laissent 5 000 FCFA. Après injection de la suspension, la lecture et une nouvelle création dans A reçoivent 403. La lecture dans B réussit. La révocation de l’invitation déjà acceptée renvoie 404. La transaction et les quatre lignes comptables sont identiques, avec zéro reçu et un seul enregistrement d’audit de création. Le 401 du quatrième cas est provoqué par l’absence volontaire de porteur. Les deux 401 historiques de R10-B.1 restent indéterminés.

`executions.json` et `controles.csv` distinguent chaque passage, identifié par l’empreinte du journal expurgé. Les premiers passages de mise au point à 12 cas et le premier Jest corrigé sont hors bilan. Le passage ciblé à 16 cas ajoute les liens malformés, le compte disparu, l’état invité et la date absente. Les contrôles ciblés ne sont pas additionnés à la régression générale. Les empreintes locales concernent les fichiers de cette intervention et leurs fins de ligne au moment de la collecte. Vérification hors ligne avec `python -B -X utf8 verifier.py`.
