# Valider le gestionnaire du circuit Correspondants

Utiliser un compte vérifié et des données fictives. L’interface concerne une entreprise de transfert qui a choisi uniquement le circuit Correspondants. Les autres interfaces restent hors de cette validation.

## Ouverture et reprise

1. Choisir **Créer une entreprise → Correspondants / transferts → Préparer l’ouverture**. Démarrer à zéro, renseigner le taux, enregistrer le brouillon et le retrouver depuis la création d’entreprise. Confirmer par PIN et contrôler la caisse à zéro.
2. Depuis une nouvelle création, reprendre une activité. Inviter un correspondant, saisir 82 000 GNF pour 5 000 FCFA, une caisse de 3 000 000 FCFA, un coût de 16,3 GNF par FCFA et un avoir de 20 000 000 GNF chez ce correspondant.
3. Reprendre un transfert de 5 000 000 FCFA dont 2 000 000 ont déjà été versés. Laisser le justificatif manquant. Au récapitulatif, vérifier que 3 000 000 figurent dans « À vérifier avant paiement » et que l’invitation en attente permet la confirmation.
4. Depuis la fiche, vérifier le dossier avec l’original ou deux preuves distinctes du même versement. Vérifier que des montants différents échouent. Après validation, le reliquat de 3 000 000 devient payable. Les soldes d’ouverture restent inchangés. Partager manuellement le nouveau code.
5. Pour une entreprise Akera existante, utiliser **Ouvrir le registre Correspondants**. Contrôler la situation et confirmer par PIN. Rapprocher les soldes historiques incompatibles avec les caisses FCFA et les avoirs GNF et traiter les demandes de modification en attente avant toute reprise.

## Opérations à contrôler

| Écran | Contrôle attendu |
| --- | --- |
| Accueil et transactions | Retrouver le transfert par référence ou bénéficiaire. Vérifier les filtres, le détail et le solde restant. |
| Paiements | Verser une première tranche. Contrôler l’identité selon le montant initial, vérifier le débit de la caisse choisie et télécharger le reçu. Solder le transfert avec le même code. Vérifier sa désactivation et réimprimer le premier reçu inchangé. |
| Incidents et corrections | Contrôler l’identité avant correction du nom après versement. Vérifier l’historique et la restitution effective avant de solder un remboursement. |
| Avances et résultats | Couvrir une perte immédiate. Déclarer une avance irrécouvrable et vérifier que le bénéficiaire garde accès au reliquat. Contrôler une régularisation sur la période actuelle. |
| Caisses et transit | Contrôler les validations distinctes, la résolution d’un écart et l’absence de double crédit. |
| Change, réservations et retraits | Contrôler la priorité de l’engagement le plus ancien, le montant libre, la livraison partielle et la restitution de la réservation après annulation. |
| Équipe, taux et paramètres | Vérifier les droits individuels, l’invitation en attente, le renouvellement et la révocation. Accepter une invitation ne doit pas créditer deux fois un avoir repris. |
| Audit et rapprochement | Retrouver chaque mouvement, comparer les soldes et contrôler la correspondance entre versements et reçus. |

## Rejouer les vérifications techniques

À la racine, avec les dépendances installées et l’environnement de test du projet, exécuter les trois fichiers de test avec Node. Le test du parcours utilise une réplique MongoDB temporaire et nécessite Redis de test. Ne pas utiliser de service de production.

```sh
node --test --test-concurrency=1 backend/integration/managerPayments.mjs backend/integration/managerTreasury.mjs backend/integration/managerWorkspace.mjs
```

Dans `frontend`, exécuter `npm run build` et `npx vitest run`. Les essais multi-acteurs du serveur couvrent les validations de contreparties dont les interfaces restent à réaliser.

## Limites de cette étape de développement

- L’activation est explicite pour les entreprises existantes. Elle écarte les anciennes écritures financières sur cette entreprise pour éviter deux registres concurrents. Les anciens clients ne peuvent donc plus y effectuer ces opérations.
- Le registre opérationnel est conservé dans un document MongoDB par entreprise, avec contrôle de révision. Tester la volumétrie et séparer les historiques croissants avant un usage réel à grande échelle.
- Les contrôles de rôles et de solde se font sur le serveur. Le partage des codes reste une action volontaire du gestionnaire.
