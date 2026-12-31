# Correspondants · Contrôles ciblés R10-B.1

## Banc et périmètre

Le banc Vitest emploie un routeur en mémoire, jsdom, les hooks de requêtes et le client HTTP du projet avec un adaptateur fictif. Il observe les URL et les méthodes au niveau du module. L’identité et l’adhésion sont déjà chargées. Les lignes suivantes ne comptent ni la connexion ni les appels de la barre de navigation. Les refus de ce banc sont simulés. La recette Chrome et les mesures HTTP avec le serveur local sont séparées.

Les deux exécutions conservent chacune leur propre identifiant, heure UTC, journal et fichier JSON. Les journaux sont reconstruits depuis le rapport JSON de Vitest en gardant les résultats, durées et premières lignes de diagnostic. Les chemins locaux et les traces de pile sont omis. Les quatre empreintes concernent les fichiers du module qui changent dans ce lot, avec les fins de lignes de chaque copie. La base est R10-B. Sur la copie de comparaison, seul le fichier du nouveau test a été ajouté. La campagne ciblée après correction utilise la copie de travail avant clôture de la mission. La régression générale finale fait foi pour les révisions livrées.

## Ouverture directe, cache de la vue vide

| Rôle | Onglet | GET avant | GET après | Lectures conservées |
| --- | --- | ---: | ---: | --- |
| Partenaire | Créer une transaction | 6 | 2 | Statut du PIN et taux |
| Partenaire | Mes transactions | 6 | 1 | Transactions |
| Partenaire | Mes retraits | 6 | 1 | Retraits |
| Partenaire | Modifications | 6 | 1 | Demandes |
| Gestionnaire | Vue d’ensemble | 5 | 3 | Correspondants, transactions et retraits |
| Gestionnaire | Payer par code | 5 | 0 | Aucune avant la recherche |
| Gestionnaire | Transactions | 5 | 2 | Correspondants pour le filtre, transactions |
| Gestionnaire | Demander un retrait | 5 | 1 | Correspondants |
| Gestionnaire | Retraits | 5 | 1 | Retraits |
| Gestionnaire | Modifications | 5 | 1 | Demandes |

Le jeu de test tient sur une page. Un bilan de gestion plus volumineux parcourt toujours les pages nécessaires jusqu’à disposer de résultats complets. Sur erreur, le module s’abstient de présenter des totaux partiels comme définitifs. La création partenaire utilise l’adhésion active. Le service serveur vérifie déjà que l’adhésion désigne le compte propre. La confirmation d’un retrait utilise la référence et l’identité déjà affichées sur la fiche. Les filtres textuels de la liste de transactions attendent 300 ms après la dernière saisie. Pendant ce délai, le module masque les anciens résultats et leurs actions.

## Reprise et conséquences financières

- Les erreurs sont rattachées aux requêtes de la vue active. Les statuts de PIN inconnus ne proposent pas de créer un nouveau PIN. Les erreurs 429 ne sont pas assimilées à une recherche infructueuse.
- Une actualisation refusée ne fournit aucun taux utilisable, même en présence d’une ancienne valeur en cache. Le brouillon reste dans la vue. Lors d’un changement d’onglet, seuls les paramètres du montant et le taux de comparaison sont retenus en mémoire dans le contexte de l’auteur et de l’entreprise. Les bénéficiaires, notes et PIN ne sont pas repris.
- Le formulaire vérifie de nouveau le taux à la première soumission. Les champs restent inertes durant cette lecture. Un changement exige la validation du nouveau calcul et une nouvelle saisie du PIN. Aucune écriture automatique après un refus, un changement d’identité ou une perte de connexion pendant la vérification.
- Ce contrôle client ne rend pas atomiques la dernière lecture et la création. Les règles de création serveur restent inchangées. Une reprise explicite liée à une intention incertaine conserve sa clé initiale. La vérification de statut demeure indépendante de l’actualisation du taux.
- Sur la révision de départ, les 22 cas ciblés échouent comme attendu. Certains parcours s’arrêtent sur une commande absente ou sur le remplacement du formulaire par la réussite fictive. Il s’agit d’échecs d’assertion ou du banc de comparaison, distincts des erreurs vues dans Chrome. Après correction, les 22 cas passent ainsi que les 59 tests du module déjà présents. Aucun des 59 tests de référence n’a été modifié. Ne pas additionner de nouveau ces résultats au total global.

Le vérificateur autonome compare les deux listes d’assertions, les résultats attendus et le contenu des journaux et du CSV. Les résultats sont consultables sans réseau avec `python -B -X utf8 verifier.py`.
