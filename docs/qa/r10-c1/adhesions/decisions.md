# Adhésions · Départ personnel, retour et rapprochement

**Consultation, retrait d’accès et retour vérifiés sur les cas locaux.** Une opération de 1 000 FCFA est enregistrée avant le départ de la partenaire. Sa réponse réseau est perdue. Après son retour, la consultation du statut retrouve la même référence `QA-261221-5018` et le même solde de 119 000 FCFA. Il y a une seule création, deux lignes supplémentaires et aucun reçu de paiement.

## Périmètre et sources d’autorité

| Sujet | Règle appliquée | Source dans le dépôt |
| --- | --- | --- |
| Annuaire et profil | Session valide, compte vérifié, société choisie, gestionnaire actif. Filtre sur la société et vérification au moment de la commande. Profil éditable pour nom, adresse et contact. Les règles de conflit de création restent en vigueur. | `routes/membershipRoute.js`, `services/membershipDirectory.service.js`, `models/CompanyProfileGuard.js`, `services/company.service.js` |
| Rattachement | Le couple utilisateur et société est unique. Le repère provient de l’adhésion. Le rôle du compte de plateforme est distinct. Le champ historique `Company.manager` ne donne aucun pouvoir de gestion à une personne partie. | `models/CompanyMembership.js`, `middlewares/resolveCompanyContext.js`, `utils/companyOperation.js` |
| Suspension, réactivation | Gestionnaire de la même société. Cible employé ou partenaire, soi-même et gestionnaires exclus. Motif contrôlé. La réactivation exige la confirmation des droits de base. | `services/membershipAccess.service.js` |
| Départ | L’utilisateur confirme uniquement sa propre adhésion active ou suspendue. Un nouvel avertissement est exigé si la perte du dernier gestionnaire ou du dernier payeur n’avait pas été annoncée. Le départ du dernier gestionnaire et le gel sont dans la même transaction. | `services/membershipAccess.service.js`, `services/companyLifecycle.service.js` |
| Retour | La personne choisit de demander son retour, au rôle précédent ou comme employé si elle était gestionnaire. Elle accepte ces conditions. Le gestionnaire doit confirmer ce même périmètre. Un changement de conditions invalide l’accord. Un refus motivé ou une annulation laisse la personne sans accès. Le titulaire peut retirer une demande de retour déjà déposée même pendant le gel. Cette annulation personnelle ne change ni l’échéance ni la protection des dossiers de reprise. | `models/MembershipReturn.js`, `services/membershipAccess.service.js` |
| Paiements | Les droits supplémentaires et droits de groupe sont retirés. Aucun remplaçant automatique. Un groupe actif sans payeur est signalé aux gestionnaires dans l’annuaire. Les restrictions ordinaires restent en vigueur pour modifier un groupe ayant un paiement en attente. | `models/RemoteAgentGroup.js`, `services/remoteAgentGroup.service.js`, `services/membershipDirectory.service.js` |
| Invitation | La référence de commande peut être retrouvée par le gestionnaire pour vérifier une réponse perdue. Un ancien lien ne permet ni de créer une deuxième adhésion ni de rejouer un crédit d’ouverture. Une invitation acceptée reste historique. | `services/companyInvitation.service.js`, `models/CompanyInvitation.js` |
| Audit | Un événement métier par transition validée. Auteur, cible, société, versions, état, motif, résultat, heure et référence de commande sont enregistrés dans la transaction. Les refus métier d’une demande sont des décisions. Les erreurs de validation et d’autorisation n’enregistrent aucune transition. | `models/AuditLog.js`, `services/membershipAccess.service.js`, `middlewares/activityLogger.js` |

Chaque commande prend le verrou d’écriture de la société. L’état, la version d’accès et les droits sont revérifiés. Une même commande avec le même contenu retrouve son résultat tant qu’il est courant. La réutilisation avec un autre contenu ou après une transition ultérieure échoue. La préservation du lien ne déverrouille pas les droits. La récupération d’une entreprise gelée suit une procédure différente.

Le profil utilise un compteur commun pour sérialiser les contrôles sur nom et contact, y compris entre deux sociétés. Les index historiques de ces champs ne sont pas uniques. Aucune valeur de profil n’est inscrite dans ce compteur. Le dossier de retour lie le compte, l’adhésion, la société, le départ et le rôle. Aucun crédit ou rétablissement de groupe ne fait partie du retour.

## Comparatif et contrôles ciblés

- `avant.json` documente la session gestionnaire sur `8d14b925`. Les invitations répondent 200, l’annuaire et les deux vues de profil répondent 404. `apres-init.json` montre les quatre lectures à 200 dans la copie en développement avant commit. Les deux JSON portent le même parent Git. La sonde `constat.mjs` a utilisé deux répliques MongoDB jetables. Une première tentative de montage, pendant l’écriture du module partagé, a été interrompue faute d’import disponible. Elle n’a produit aucune observation fonctionnelle.
- Les cinq suites Jest ciblées passent à 69/69 avec adaptation des simulations des verrous. Aucun ancien test n’a été retiré. Les 13 nouveaux tests de `backend/integration/membershipLifecycle.mjs` passent sur la copie de travail. Huit scénarios restituent les comparaisons financières dans `cas-mongo.json`. Le test de dette utilise un solde fictif initial de −1 500 FCFA. Le groupe de démonstration conserve 50 000 FCFA et son paiement en attente. Les comparaisons vérifient aussi les documents financiers complets, hors données sensibles des preuves. Les suites finales sont comptées séparément dans le rapport général.
- Un premier essai Chrome de mise au point a validé les séquences métier. Le contrôle de largeur exigeait une différence nulle entre largeur du document et largeur de fenêtre. Trois modales présentaient un écart de −15 px dû à la gouttière de défilement. La mesure de dépassement compare maintenant la largeur du contenu à la largeur utile du document et teste tout excédent positif. `diagnostic.json` conserve l’écart initial, hors bilan final.

## Chrome sur la version applicative

`personnel-a71042761d1d43cd9e71e0e9852d747c` · `805c03eab2c1cd46de88bd6f0fc68a332547e82f`

| Étape | Vérification |
| --- | --- |
| Ouverture | Alpha est QA, Bêta est QB. Deux homonymes fictifs. Le compte `agent` accepte l’invitation de partenaire d’Alpha depuis le contexte de Bêta. Crédit initial de 120 000 FCFA. Le compte `second` est employé des deux sociétés. |
| Réponse perdue | Chrome envoie un ordre au serveur local et le serveur répond 201. Le banc interrompt la remise de cette réponse au navigateur. L’interface signale l’incertitude. La référence et la clé de l’ordre sont rapprochées avec le document MongoDB. |
| Départ | Annulation avant confirmation, puis double clic sur le départ. Une seule transition et une seule trace. La clé locale reste présente. L’accès à Bêta est conservé. |
| Retours | Demande annulée, demande refusée avec motif puis nouvelle demande approuvée. Le gestionnaire confirme le périmètre. Sept étapes d’accès concernent le même partenaire. |
| Rapprochement | Après la réouverture d’Alpha, la lecture du statut renvoie le même code et la même clé. Aucune réémission financière. |
| Départ de l’employé | Réponse 200 du serveur volontairement perdue. L’interface propose de vérifier le résultat. La lecture confirme le départ et les droits restants dans Bêta. |

Le passage compte 25 contrôles, 75 appels, dix relevés MongoDB et huit captures. Les tables `journal.csv`, `releves.csv` et `ecritures.csv` sont recoupées avec `apres/recette.json`. Les clés de commande et d’intention sont remplacées par des alias stables propres au passage. Chaque commande et sa version doivent correspondre à une seule ligne d’audit. La colonne d’entreprise des requêtes indique l’en-tête reçu. Les routes personnelles consultent l’adhésion de l’utilisateur identifié indépendamment de cet en-tête.

L’API est locale et les deux ruptures de transport sont provoquées par le banc après réponse effective. Le serveur local, les décisions et les écritures ne sont pas simulés. Les identités, soldes initiaux, invitations historiques et ordres de test sont fictifs. Aucun courriel transmis. Chrome sur ordinateur utilise des fenêtres de 390 × 844 px et de 1 440 × 900 px. Les déclarations de polices externes sont bloquées. Les messages techniques de restauration du routeur sont recensés dans les traces, avec 0 avertissements d’hydratation. Aucune exception JavaScript détectée.

Pour vérifier les pièces sans réseau, exécuter `python -B -X utf8 verifier.py` dans ce dossier. Pour une nouvelle recette, utiliser `node personnel.mjs apres CHEMIN_DÉPÔT DOSSIER_NEUF CHEMIN_PLAYWRIGHT` avec Chrome local, dépendances du projet, MongoDB 7.0.26 déjà en cache et Redis de laboratoire sur le port 16479. Les ports 25831 et 25832 doivent être libres. Le profil d’essai et ses références sont propres à la nouvelle campagne.
