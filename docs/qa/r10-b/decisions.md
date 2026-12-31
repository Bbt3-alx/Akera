# Décisions R10-B · Lecture, reprise et compatibilité

## AK-15 · Paginer une liste en mouvement

La version de départ transmettait toujours la page 1 et une limite de dix. Le serveur acceptait déjà une pagination par décalage mais le tri utilisait uniquement la date. Avec un ajout en tête après la première page, les positions se décalent. Le dernier élément déjà lu peut revenir et une référence manquer au terme du parcours prévu.

Le service conserve les routes de liste existantes et le choix entre auteur et société. Le tri porte sur `createdAt` puis `_id`, en ordre décroissant pour les deux clés. Deux index composés soutiennent les consultations par société avec ou sans statut. Chaque page visible contient au plus dix lignes. Une requête d’historique va de 1 à 100 lignes. La validation rejette les valeurs non scalaires, les dates non conformes et les bornes illisibles.

Le client demande une nouvelle série par `history=start`. Le serveur applique les droits et les filtres, puis calcule dans une même agrégation les lignes de la page, le total, la première position et les données de contrôle. La borne retournée contient la date et l’identifiant de tête, le total initial et la révision la plus récente de la plage. Elle ne confère aucun droit. Chaque appel recalcule la société et la portée de l’auteur. Les clients anciens conservent leur format et bénéficient du départage des dates égales. Ils doivent adopter le paramètre de série pour bénéficier de la stabilité sous insertion.

- Toute ligne plus récente que la borne est comptée séparément. La liste conserve ses rangs. Une actualisation volontaire ouvre une nouvelle série en première page.
- Si le total borné ou la date maximale de mise à jour de la plage évolue, la navigation s’arrête sur `409 HISTORY_CHANGED`. Un message propose de repartir de la première page. Les essais couvrent aussi un échange de statuts à total égal. Il n’y a aucun verrou sur les opérations financières.
- Ce mécanisme ne conserve pas d’instantané permanent en base. Il ne garantit pas de détecter une réécriture administrative qui préserverait à la fois le nombre de résultats et la dernière date de modification. La recette ne simule pas de modification directe des horodatages en exploitation. Les performances au-delà de 500 lignes et les écritures massives concurrentes restent à mesurer.
- Les filtres de date couvrent le jour local, de minuit inclus au minuit suivant exclu. Les noms sont traités comme du texte littéral, sans expression fournie par l’opérateur. Le partenaire ne peut pas élargir sa portée par un filtre de nom de partenaire. Les noms passent dans le corps de la consultation `POST /api/v1/transactions/history/search`. Ce point d’entrée réutilise la lecture autorisée et ne route jamais vers la création d’un transfert. Les champs nominatifs sont masqués dans le journal.
- Pour le retour, le navigateur ne reçoit qu’une clé de navigation et, si nécessaire, une indication du détour par une page intermédiaire. Le cache en mémoire est séparé par auteur, société, adhésion, rôle et entrée de navigation. Il contient les filtres appliqués, la borne, la page et les deux positions de défilement. Le verrou de session R10-A le purge. Aucune donnée personnelle ajoutée à l’URL. La restauration est prévue pendant la session dans le même document. Un rechargement complet ou une nouvelle connexion exige de sélectionner de nouveau les critères.
- La première version restaurait un retour direct mais perdait la page après une recherche suivie d’un détail. La version finale propage aussi le contexte depuis la recherche ou la création. Les boutons Retour directs, le retour navigateur et le détour par la recherche sont couverts. La création d’une transaction n’est pas nécessaire pour consulter l’historique.

## AK-19 · Même code après une interruption

Le changement de texte du formulaire était le seul moyen de changer la clé de requête. Après épuisement des essais réseau, une nouvelle soumission avec le même code n’avait donc aucun effet. La nouvelle commande relit explicitement ce code. Un échec de connexion autorise une seule répétition de lecture. La consultation ne redémarre pas d’elle-même au retour du réseau. Une réponse métier 404 ne déclenche pas cette répétition.

Pendant la vérification, la commande est désactivée, le chargement est annoncé et le détail précédent est retiré avec son PIN. Le signal d’annulation et la clé société/code isolent les réponses tardives. Le paiement et les créations conservent leurs propres invariants. La [preuve AK-19](AK19/decisions.md) distingue les deux créations de préparation des six lectures du scénario corrigé.

## AK-20 · Trois états distincts

L’invitation, l’adhésion et l’envoi possèdent chacun une source d’information distincte. Une invitation acceptée garde le lien de l’adhésion créée ou activée. La vue de gestion utilise le statut de cette adhésion dans la même société. Une ancienne invitation acceptée sans lien reste « Adhésion à vérifier ». Aucune autorisation n’est déduite de la seule acceptation.

La tentative de courriel suit l’enregistrement de la demande. La réponse du transport, son échec et l’absence de transmission sont distingués. Une soumission au transport ne garantit ni remise ni lecture du message. Si l’enregistrement de son résultat échoue, l’état reste inconnu. Une réponse à l’invitation reçue par le compte vérifié constitue la voie de reprise, sans renvoi automatique. Le code court et le jeton de l’invitation sont absents des réponses de gestion. Le mode console et les journaux de résolution ne les écrivent plus.

L’actualisation et la relecture après conflit de révocation réconcilient la vue avec le serveur. Le traitement inverse est couvert dans la boîte du destinataire. Révoquer une invitation encore en attente ne suspend pas une adhésion active. Le complément de revue traite une demande échue encore enregistrée en attente et retire les anciens messages d’échec lors d’une autre action. Le jugement d’échéance de l’interface dépend de l’horloge locale. Le serveur reste responsable de l’admission.

[Décisions et limites AK-20](AK20/decisions.md) · [Échéance et erreurs successives](complement20/decisions.md)

## AK-21 · Conflit de nom ou de contact

Le serveur conserve `409 COMPANY_ALREADY_EXISTS` et précise uniquement les clés des champs en conflit dans `details.fields`. Il vérifie, au besoin, le second champ dans la même transaction, y compris lorsque deux entreprises distinctes possèdent les valeurs concernées. Aucune valeur existante ni identité tierce n’est renvoyée.

Le formulaire intercepte les rejets, conserve les valeurs, place le message français au champ concerné et y dirige le focus. Un serveur plus ancien peut encore renvoyer un conflit ambigu. Le message demande alors de vérifier le nom et le contact sans désigner arbitrairement un champ. La réussite requiert une nouvelle action de l’opérateur. Les règles de création et les index d’unicité existants n’ont pas été modifiés. Deux soumissions simultanées de deux clients distincts n’ont pas été testées. [Essais AK-21](AK21/decisions.md)

## Assertions et incidents conservés

| Contrôle | Avant | Après | Interprétation |
| --- | --- | --- | --- |
| AK-15 MongoDB | 0/6 puis 6/7 lors du complément | 6/6 puis 7/7 | Tri, filtrage, isolation, entrées invalides, insertions, statut puis changement à effectif constant. |
| AK-15 interface | 0/3 puis 3/4 | 3/3 puis 4/4 | La quatrième assertion exige le retour après un détour par le code. |
| Masquage des journaux | 3/5 | 5/5 | Deux nouveaux contrôles exigent le masquage du corps de recherche et du lien. |
| AK-19 interface | 1/4 ciblé | 59/59 dans le module | Quatre nouveaux cas. Le chemin encodé reste contrôlé. L’appel exact vérifie aussi le signal d’annulation transmis au GET. |
| AK-20 serveur | 21/25 | 25/25 | Trois nouveaux cas. Le test de sérialisation du code court demande désormais explicitement son inclusion interne. Les réponses publiques exigent son absence. Le test d’acceptation vérifie en plus le lien avec l’adhésion. |
| AK-20 interface | 0/3, puis échec du cas inverse, puis 4/7 | 7/7 | Sept nouveaux cas au total. Les derniers portent sur l’échéance et les retours d’actions successives. |
| AK-21 | 7/11 Jest et 1/7 Vitest | 11/11 et 7/7 | Quatre nouveaux cas serveur et sept côté formulaire. Les rejets non traités de référence sont consignés. |

Aucun test de la référence n’a été supprimé. Les essais ciblés ne sont pas additionnés une seconde fois aux suites globales. Les scripts historiques et les couples de phase et de libellé sont contrôlés par empreinte. Les premiers essais de Chrome sur AK-15 nécessitaient d’attendre le rendu de la ligne après la réponse du filtre, puis le balayage direct des 500 lignes a atteint une limite HTTP. Le banc attend maintenant la ligne, vérifie les deux champs et la référence et respecte la limite du serveur.

La préparation des données a également rencontré des collisions de code de transaction. La première campagne s’est interrompue sur `E11000`. Dans le banc suivant, un refus sur l’index unique du code déclenche une vérification de l’absence de ligne pour la clé de préparation. Le banc réutilise ensuite cette même clé. La campagne de référence a rencontré ce cas deux fois et la campagne finale une fois au rang 249 de la préparation. Aucun mouvement excédentaire dans les relevés. Ce traitement est limité à la constitution du jeu fictif. Le générateur applicatif demeure inchangé. La possibilité d’un refus de création par collision reste une limite à suivre séparément.

Le premier passage global, lancé au commit `7ca18b7`, a enregistré 11 échecs MongoDB avec des délais de démarrage de répliques de test et un contrôle négatif AK-12 sur la proposition de reprise. Le contrôle de révision a écarté les passages chevauchant les derniers changements. Ces journaux de diagnostic restent distincts des résultats finaux. La régression entière a été relancée après le dernier changement applicatif, avec un seul parcours Chrome à la fois. Aucune durée de production, limite de requêtes ou assertion de session n’a été assouplie.

Au passage suivant, les trois tests de conflit AK-21 en interface ont observé le focus avant l’exécution différée de `setFocus`. Le journal `tests/avant-focus.log` conserve les trois échecs sur 261. La bibliothèque de formulaire reporte le focus après la mise à jour des erreurs. Le dernier changement se limite au nouveau test. Il attend désormais l’élément actif attendu avec `vi.waitFor` en gardant la même assertion. Aucune modification du formulaire ou de la gestion du 409 pendant cette étape. Les sept cas ciblés ont réussi, puis toutes les campagnes ont été lancées de nouveau sur `999049f`.

## Conditions de mise à niveau et de retour arrière

Aucun déploiement dans cette mission. Avant une éventuelle mise à niveau, préparer les index additifs de l’historique et les champs facultatifs des invitations. Vérifier que toutes les instances comprennent les nouvelles consultations et la réponse de pagination avant d’exposer les commandes clientes. Un ancien gestionnaire d’invitations peut encore dépendre du code court. Il doit utiliser la boîte vérifiée ou le courriel autorisé et ne doit pas afficher une transmission comme une livraison. La compatibilité du conflit ambigu de création est couverte par un test.

1. Maintenir la séparation auteur, entreprise, rôle et référence de R07. Une réponse étrangère au contexte ne doit pas ouvrir de fiche ou déclencher un téléchargement.
2. Conserver les repères minimaux et les clés R08. Une réponse perdue ou une lecture 404 n’autorise ni abandon ni renvoi automatique. Sauvegarder les décisions de clôture R08.1 avec les données métier. Toutes les instances acceptant des créations doivent appliquer la clôture avant d’exposer sa commande.
3. Pour une nouvelle transaction, exiger `approval` avec le taux, le débit et la devise du partenaire. Un accord absent ou invalide est refusé en 400. Des conditions différentes exigent un nouvel accord après le 409 `FINANCIAL_TERMS_CHANGED`. Un résultat déjà comptabilisé se retrouve dans ses conditions d’origine après contrôle de portée et d’empreinte.
4. Conserver la révocation R10-A sur chaque instance de lecture et d’écriture, son index TTL et ses décisions. Une sortie hors ligne verrouille le client sans garantir l’invalidation distante. La fin de session ne révoque pas rétroactivement un ordre déjà admis.
5. Lors d’un retour arrière, retirer l’interface dépendante avant les routes nouvelles. Maintenir la confidentialité des journaux. Conserver les nouveaux champs, les liens d’adhésion et les décisions financières. Suspendre les créations sur une instance incapable de respecter les contrôles R08.1 et R09. Garder la révocation ou rendre les porteurs concernés invalides avant toute réouverture. Rapprocher les opérations incertaines par lecture sous l’identité autorisée.

Les décisions antérieures du dépôt restent applicables dans `docs/qa/r08/architecture.md`, `docs/qa/r09/r081.md`, `docs/qa/r09/decision-taux.md`, `docs/qa/r09/decision-recu.md` et `docs/qa/r10-a/decisions.md`.
