# Recette Mobile Money

Exécuter ces contrôles sur un registre de test jetable. Utiliser uniquement des numéros et références fictifs, sans appeler Orange Money ou Wave, envoyer de message ni déplacer de fonds réels.

## Préparation

- Une entreprise de test avec une caisse principale de 1 000 000 FCFA, un correspondant actif et deux collaborateurs distincts. Prévoir le droit Transfert pour le premier et uniquement Rapports pour le second.
- Configurer le taux entreprise à 16,40 GNF par FCFA, le taux client à 16,50 et l’arrondi à l’unité. Prévoir un PIN de test pour chaque acteur sans le consigner ici.
- Repartir de la situation initiale pour chaque scénario indépendant. Pour les comparaisons, noter les variations dans les deux devises séparément.

## Demande à distance

1. Depuis **Mobile Money**, envoyer au nom d’un client fictif une demande Wave de 123 000 FCFA au numéro 00000000. Refaire le parcours depuis le correspondant et depuis le collaborateur habilité, sur deux jeux indépendants.
2. Vérifier le récapitulatif puis confirmer avec le PIN. Le client verse 2 029 500 GNF dont 2 017 200 pour l’entreprise. La marge privée représente 12 300 GNF. Le transfert lié ne délivre aucun code de retrait. La caisse FCFA reste à 1 000 000. Le reçu de collecte et la confirmation du dépôt sont deux documents distincts.
3. Dans l’entreprise, ouvrir la demande en attente. Pour le test, simuler le dépôt externe en saisissant **WAVE-TEST-012** comme référence. Confirmer. La caisse passe à 877 000 FCFA, le transfert devient payé, le justificatif apparaît chez le gestionnaire, le titulaire et le collaborateur auteur. Actualiser le registre si nécessaire.
4. Consulter et télécharger le PDF. Contrôler numéro, opérateur, montant, date et référence. Les taux, la marge privée et les identifiants internes ne figurent pas sur le document. La confirmation est celle enregistrée par l’entreprise. Akera ne consulte pas de réseau opérateur.
5. Réessayer la même confirmation et la même référence sur une autre opération du même opérateur. Vérifier l’absence de second débit. Un ancien lien doit refuser le justificatif à un autre établissement, au collaborateur non auteur et après retrait du droit Transfert.

## Refus et remboursement

Sur un jeu indépendant, demander un dépôt Orange Money de 100 000 FCFA pour un autre numéro de test. Refuser avec motif avant exécution. Contrôler l’annulation du transfert, la réservation des 1 640 000 GNF de l’entreprise pour la restitution et l’absence de débit FCFA ou preuve de dépôt. Dans le détail du transfert, le titulaire restitue 1 650 000 GNF au client. Vérifier le reçu de restitution et le refus d’un second remboursement.

## Opérations au guichet

| Action pour un client sans compte Akera | Solde attendu de la caisse principale |
| --- | ---: |
| Solde initial | 1 000 000 FCFA |
| Dépôt Orange Money de 200 000 FCFA, référence OM-TEST-001 | 1 200 000 FCFA |
| Retrait Wave de 50 000 FCFA, référence WAVE-TEST-002 | 1 150 000 FCFA |
| Retrait de 1 150 001 FCFA | Refus et solde inchangé |

Les opérations au guichet ne créent ni transfert GNF, ni client Akera, ni écriture sur un portefeuille électronique. Vérifier leur présence dans le journal de caisse et leur absence des espaces des correspondants.

## Autres contrôles

- Tester un montant nul, une référence manquante, un numéro incomplet, une offre périmée et une caisse insuffisante. Aucune confirmation ne doit en résulter.
- Vérifier le blocage d’une demande déficitaire par un collaborateur et l’accord explicite du titulaire pour couvrir une perte.
- Tester le masquage des montants, les liens depuis les transferts, la recherche, le clavier, l’aperçu mobile et le téléchargement.
- Les tests automatisés du serveur sont dans `backend/integration/mobileMoney.mjs` et `backend/integration/mobileReceipt.mjs`. Les tests d’interface du module sont dans `frontend/src/features/mobileMoney/MobileMoney.test.tsx` et dans les tests de détail de chaque rôle.
