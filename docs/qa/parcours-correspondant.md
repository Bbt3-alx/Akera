# Valider le parcours du correspondant

Utiliser des comptes fictifs vérifiés, une réplique MongoDB temporaire et un Redis dédié aux tests. Le registre de l’entreprise doit être ouvert, avec le seul circuit Correspondants / Transferts. Les actions du gestionnaire servant à préparer les données sont déjà disponibles dans le registre.

## Contrôles de bout en bout

1. Connecter le titulaire d’un établissement puis choisir l’entreprise. Vérifier le nom, la caisse et les réservations. Créer un PIN si nécessaire. Changer de société pendant un chargement, puis ouvrir directement un lien vers un dossier de la première société. Aucune information de ce dossier ne doit apparaître.
2. Choisir **Nouveau transfert**. Saisir 1 000 000 FCFA avec un taux client de 16,5 et un taux entreprise de 16,4. Vérifier les 16 500 000 GNF encaissés, les 16 400 000 GNF pour l’entreprise et les 100 000 GNF de marge potentielle. Refaire la simulation avec un montant fixé en GNF. Vérifier le refus d’un PIN incorrect et le nouvel accord après republication des conditions.
3. Simuler une réponse perdue après confirmation. Recharger la page et choisir **Vérifier le résultat**. Le navigateur conserve uniquement l’identifiant de tentative. Si l’opération est enregistrée, retrouver la référence initiale. Sinon, la tentative est clôturée sous le même verrou que l’écriture afin qu’une requête retardée ne puisse plus débiter ni créditer la caisse.
4. Filtrer le journal, retrouver la ligne par référence et afficher le code initial après PIN. Fermer la fiche puis contrôler le focus et les filtres. Après un versement de 400 000 FCFA, le reste est de 600 000 FCFA. Réessayer après suspension, remplacement et règlement complet. La consultation ne doit produire aucune écriture d’entreprise.
5. Créer deux fiches de même nom avec des téléphones différents. Accorder les avances à la bonne fiche. Sur deux dettes de 11 500 000 et 8 400 000 GNF, répartir 12 000 000 GNF par ancienneté puis contrôler le solde de 7 900 000 GNF. Vérifier qu’un rattachement historique ne modifie pas la caisse. Une marge d’origine inconnue reste exclue du disponible.
6. Ouvrir un ordre de 30 000 000 GNF. Remettre 10 000 000 GNF. Les 20 000 000 GNF restants demeurent réservés. Répéter dans deux onglets à partir du même solde et vérifier qu’une seule remise est validée.
7. Tester la correction du nom, la substitution et le changement de montant. Une substitution après paiement est interdite. Un montant inférieur aux versements ouvre un incident après validation. Pour une annulation après 8 250 000 GNF encaissés et 400 000 FCFA versés, vérifier une restitution de 1 650 000 GNF, dont 1 640 000 GNF de l’entreprise.
8. Contrôler le détail d’un retrait de 50 000 GNF réparti sur deux disponibilités de 15 000 et 60 000 GNF. Sur une créance entreprise de 8 200 000 GNF, utiliser 2 000 000 GNF de bénéfices et apporter 6 200 000 GNF. Seul l’apport augmente les espèces. Un paiement tardif du client ne doit pas créditer l’entreprise à nouveau.
9. Inviter un collaborateur en choisissant ses droits. Vérifier le destinataire, l’échéance, le renouvellement et la révocation. L’acceptation est testée côté serveur. Elle ne crée pas de rôle dans l’entreprise. Après suspension puis réactivation du titulaire, une suspension individuelle doit rester effective.

## Rendu et confidentialité

- Contrôler les vues à 320, 390 et 1 280 pixels, en clair et en sombre. Vérifier la navigation au clavier, la recherche, le masquage des montants, les noms longs et les messages de refus.
- Ouvrir le reçu de transfert, l’attestation d’avance, le reçu de remboursement et le reçu de restitution. Vérifier la référence, la date, les montants et les identités. Réimprimer après une nouvelle opération. Les PDF ne contiennent ni code de retrait, ni taux entreprise, ni marge, ni notes privées.
- Ne pas envoyer de message réel lors des essais de partage. Les liens WhatsApp et SMS sont distincts du PDF.

## Tests automatisés

À la racine du dépôt, dans l’environnement de test du projet avec `AKERA_TEST_REDIS_PORT` et `REDIS_URL` pointant vers le Redis dédié.

```sh
node --test --test-concurrency=1 backend/integration/correspondentFinance.mjs backend/integration/correspondentTeam.mjs backend/integration/managerWorkspace.mjs backend/integration/managerPayments.mjs backend/integration/managerTreasury.mjs
npm run test --prefix frontend -- --run src/features/correspondent/ src/features/manager/
npm run verify
```
