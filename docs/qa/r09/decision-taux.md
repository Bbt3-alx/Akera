# AK-05 · Intégrité du taux et accord de débit

## Décision

Le partenaire saisit un montant et vérifie sur un écran de confirmation l’entreprise, le bénéficiaire, les devises, le taux et le débit exact. Le bouton « Confirmer le débit » est la seule action qui autorise l’envoi. La monnaie du compte provient de l’adhésion active dans la société sélectionnée. Si le cours affiché, la devise du compte, la société, l’auteur ou l’intention changent pendant la confirmation, l’accord en cours ne permet plus d’envoyer cette saisie telle quelle. Un échec de consultation du taux bloque la création. La recherche de statut reste accessible.

Pour toute nouvelle transaction, le serveur compare le taux, la devise du partenaire et le montant débité avec les valeurs explicitement approuvées. Le champ `approval` contient ces trois valeurs. Le serveur lit lui-même le taux de l’entreprise, les devises de l’entreprise et du partenaire, puis calcule les montants. Il refuse une approbation absente ou invalide avec le statut HTTP 400 et les conditions différentes avec le statut HTTP 409 et le code `FINANCIAL_TERMS_CHANGED`.

| Option | Choix et raison |
| --- | --- |
| Numéro de version du taux | Une version lue sans écriture conditionnelle ne protège pas la fin de transaction. Un numéro en plus imposerait de reconfirmer des conditions identiques si le cours change puis retrouve sa valeur. |
| Devis signé ou enregistré avec expiration | Utile pour garantir un prix pendant une durée contractuelle. Akera demande une approbation du débit sous les conditions effectivement appliquées. Aucun engagement de prix avant validation MongoDB. |
| Comparaison optimiste | La saisie et la confirmation ne bloquent pas le gestionnaire. Une différence du cours ou du débit requiert une nouvelle décision. |
| Contrôle atomique du taux | La transaction MongoDB écrit sur le document tarifaire qu’elle vient de relire. Le filtre compare l’identifiant du document, la société, la convention et le cours. Un changement simultané provoque une nouvelle tentative transactionnelle ou un conflit. |

Le compteur interne `approvedTransfers` force cette écriture. Il ne change ni le taux, ni l’horodatage du dernier changement de prix. Il n’est pas exposé dans les réponses et ne sert pas de source aux totaux financiers. Il se crée sur le document existant sans migration destructive. Les écritures comptables, le solde et cette mise à jour sont validés ensemble. **Le cours devient acquis au commit MongoDB.** Le coût est une écriture supplémentaire par création et une possible contention entre créations dans la même société. Les clients API qui créent de nouvelles transactions doivent envoyer l’approbation.

## Montants et arrondis

La cotation est toujours exprimée en GNF pour 5 000 FCFA. Le module commun `shared/exchange.js` convertit les valeurs décimales issues de JSON en rapports d’entiers, sans division intermédiaire en virgule flottante. Pour un transfert classique, le résultat converti est arrondi à l’unité la plus proche, la demi-unité vers le haut. Si les devises sont identiques, la valeur du montant initial est conservée. Les conversions nulles ou hors de la plage sûre sont refusées. Le formulaire conserve son pas de saisie de 0,01. Le prix et le débit sont affichés avec jusqu’à 17 chiffres significatifs. La règle distincte des collectes reste inchangée.

- À 82 000 GNF pour 5 000 FCFA, la saisie de 82 000 GNF représente 5 000 FCFA.
- À 80 000 GNF pour 5 000 FCFA, la même saisie représente 5 125 FCFA. Les 125 FCFA d’écart ne sont jamais intégrés silencieusement.
- À 82 008,32 GNF pour 5 000 FCFA, 128 138 GNF valent exactement 7 812,5 FCFA, arrondis à 7 813 FCFA. La conversion de 1 GNF à ce taux serait nulle et est refusée.

## Interaction avec R08

| Situation | Comportement |
| --- | --- |
| Première soumission, refus certain sur le taux | Aucun débit, aucune écriture et aucune transaction métier. Le formulaire recharge les conditions et réclame un nouvel accord. |
| Création déjà enregistrée dont la réponse a été perdue | Le serveur vérifie la portée et l’empreinte des données métier puis renvoie le résultat original avant de consulter le taux courant. Le taux peut même avoir disparu. |
| Intention encore incertaine | Un conflit tarifaire sur la reprise ne libère pas la clé. Le partenaire peut vérifier l’état ou reconfirmer avec la même clé. |
| Nouvelle opération volontaire après confirmation | Une nouvelle clé et un nouvel accord sont nécessaires. La saisie peut être identique. |

L’approbation est une précondition de nouvelle comptabilisation. Elle reste en dehors de l’empreinte métier pour permettre la reprise et la reconfirmation sans changer la signification de la clé. Changer le bénéficiaire ou le montant saisi avec la même clé reste interdit. À la reprise, l’interface précise que des conditions déjà comptabilisées seront conservées.

## Régressions ciblées

- Les quatre nouvelles régressions HTTP et MongoDB échouaient avant correction. Les treize tests de `transactionIdempotency.mjs` réussissent après correction. Le cas concurrent modifie le taux dans une autre session après la lecture du document et avant son écriture dans la transaction de création. Les contrôles vérifient les documents, le solde et les lignes du journal.
- Les cinq régressions initiales de l’écran échouaient avant correction. Un contrôle complémentaire du changement pendant la frappe a ensuite été exécuté sur la version antérieure puis sur R09. Les treize tests de `CreateTransactionRecovery.test.tsx` réussissent avec la confirmation explicite. Les sept scénarios R08 gardent leurs assertions métier et passent par le nouveau bouton.
- Les trente-quatre tests Jest du service de transaction réussissent. Les données de test de création, de paiement, du grand livre et de contrat ont reçu une approbation correspondant aux montants de chaque scénario. Les simulations du modèle de taux reproduisent aussi la convention et l’écriture conditionnelle. Aucun scénario retiré pour AK‑05.

Les fichiers de test de cette partie utilisent uniquement des comptes fictifs. Les résultats ciblés ne s’ajoutent pas une seconde fois au total des suites générales.
