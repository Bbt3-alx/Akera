# R08 · Matrice de validation

Les quatre colonnes désignent la collecte, le transfert classique, la demande de retrait et le paiement classique. Chaque ligne indique le contrôle réalisé. Les traces HTTP et les instantanés MongoDB se trouvent dans les journaux de recette du dossier de preuves. La campagne avant documente les défauts. La campagne après constitue le contrôle d’acceptation.

| Cas | AK-03 | AK-04 | AK-06 | AK-08 |
| --- | --- | --- | --- | --- |
| 1. Double clic | 1 POST | 1 POST | 1 POST | 1 POST |
| 2. Cinq réessais | 5 POST de reprise, même clé | Idem | Idem | 5 GET indisponibles côté interface et 5 rejeux HTTP contrôlés par le test serveur |
| 3. Concurrence | 4 POST simultanés, même document | Idem | Idem | 12 POST concurrents, une seule écriture de paiement et un reçu dans le test d’atomicité |
| 4. Coupure avant réception | Aucune mutation, GET 404 | Idem | Idem | Aucune mutation, GET en attente, nouvelle décision explicite |
| 5. Coupure après commit | 201 perdu, +164 000 GNF | 201 perdu, −14 800 FCFA | 201 perdu, 1 demande en attente | 200 perdu, −5 000 FCFA |
| 6. F5 | Trace visible | Trace visible | Trace visible | Lien vers le paiement et vérification par code |
| 7. Fermer puis rouvrir Chrome | Profil de test réutilisé | Idem | Idem | Idem |
| 8. Changer de page puis revenir | Tableau de bord puis formulaire | Idem | Idem | Tableau de bord puis détail |
| 9. Session expirée | 401 simulé puis reconnexion | Idem | Idem | Idem |
| 10. Changer d’entreprise | Alpha → Bêta → Alpha | Idem | Idem | Idem |
| 11. Changer d’utilisateur | Autre partenaire puis auteur | Idem | Autre compte puis gestionnaire | Autre compte puis payeur, autre gestionnaire refusé par l’API |
| 12. Deux onglets | Reprises alternées, même clé | Idem | Idem | Deux lectures simultanées, même reçu |
| 13. Modifier le montant | Interface bloquée et API 409 | Idem | Idem | Aucun montant fourni au paiement. Le serveur utilise la transaction désignée par le code. |
| 14. Deux opérations identiques voulues | 2 clés, 2 collectes | 2 clés, 2 débits | 2 clés, 2 références | Une transaction ne peut être payée deux fois. Deux paiements distincts exigent deux transactions. |
| 15. Modifier le taux | Taux de 82 000 conservé après passage à 91 000 | Idem | Montant en GNF et code inchangés après changement du taux dans le test serveur | Aucun nouveau calcul du prix lors d’une lecture de statut ou du rejeu du paiement |
| 16. Réponse tardive | Dernier 201 libéré après rapprochement | Idem | Idem | GET retenu puis libéré après confirmation dans l’autre onglet |
| 17. Expiration serveur | Aucun TTL, document vieilli à 2001 | Idem | Idem | Aucun TTL sur la transaction ou le reçu, paiement durable. Pas d’expiration serveur à déclencher. |
| 18. Vérification indisponible | Incertitude conservée sans nouvel envoi automatique | Idem | Idem | 5 lectures interrompues, aucune deuxième invitation à remettre les espèces |

## Retrouver les vérifications

- `backend/integration/companyAccess.mjs` couvre concurrence, réessais, différence de contenu, seconde intention volontaire, non-expiration des documents, autorisations et consultation du reçu. Le changement de taux en intégration utilise 99 000. Les essais Chrome utilisent 91 000.
- `backend/integration/paymentAtomicity.mjs` et `backend/integration/transactionIdempotency.mjs` vérifient les courses, les effets comptables et les reprises sur le cours historique.
- `backend/__tests__/services/correspondentCollection.service.test.js` et `correspondentDelivery.service.test.js` forcent la collision MongoDB E11000 et vérifient la relecture du gagnant.
- `frontend/integration/transfer.contract.mjs` utilise le client TypeScript et le serveur local réels. Il contrôle aussi les réponses hors société et la correspondance du reçu.
- Les suites `CreateTransactionRecovery.test.tsx`, `TransactionActions.test.tsx` et `CorrespondentIntent.test.tsx` couvrent en plus le stockage bloqué, la trace invalide, la fenêtre de réessai, les réponses tardives, le PIN et les décisions concurrentes.
- La campagne Chrome R07 est rejouée séparément. Ses 35 contrôles couvrent notamment le dépôt hors ligne, le changement de société et d’onglet, les reçus entre plusieurs fiches, les confirmations, la navigation et les quatre largeurs d’écran.

Une lecture de statut absente ou indisponible n’est jamais comptée comme un échec financier définitif. Les scénarios de reprise comptabilisent séparément la tentative bloquée avant transport, les appels effectivement reçus par l’API, les lectures de statut et la seconde opération expressément demandée.
