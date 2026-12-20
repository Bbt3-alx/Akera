# Décisions et conditions de reprise · R10-A

## AK-11 · La sortie est limitée à la session visée

La route R09 effaçait un cookie tandis que les requêtes utilisaient un jeton dans l’en-tête Authorization. Une autre fenêtre pouvait conserver son état en mémoire. L’essai de caisse démontre le risque par un mouvement réel sur données fictives. Le serveur doit donc refuser le porteur après confirmation de sortie, même s’il est présenté indépendamment de l’interface.

Le serveur donne à chaque nouvelle connexion un identifiant aléatoire `jti` et contrôle la révocation sur le primaire MongoDB à chaque admission protégée. Il conserve une empreinte du jeton et son échéance. L’écriture de révocation exige un acquittement majoritaire. Un échec de lecture ou d’écriture ne permet pas d’annoncer une sortie réussie. La version globale du compte et les règles de rôle restent en vigueur. L’index TTL nettoie les entrées échues. Les horaires normaux de session restent de 15 minutes.

Le client émet la sortie avec la session qui l’a demandée puis verrouille l’écran immédiatement. Il retire la société active, les données privées et les caches de requêtes. Il contrôle la session lors d’un changement de stockage, au retour au premier plan et à la restauration. Une réponse HTTP reste liée à la session de départ. Une restauration depuis le cache de navigation garde le document masqué et impose un rechargement. Les réponses protégées portent `private, no-store`. Une session distincte du même gestionnaire garde ses droits.

Les copies d’un onglet à session non persistante reçoivent un avis de fin contenant seulement un identifiant opaque et son échéance. Pour un ancien porteur R09 sans `jti`, le client calcule son empreinte avec Web Crypto avant d’afficher une vue protégée. En cas d’indisponibilité du calcul, il verrouille cette session. Deux anciens porteurs rigoureusement identiques sont indistinguables.

Hors ligne, les onglets se verrouillent et précisent que le serveur reste à confirmer. Aucun porteur supplémentaire n’est stocké pour retenter la sortie. Un jeton encore valide peut donc rester accepté jusqu’à son échéance ou sa révocation effective. Une requête déjà admise avant une sortie peut aboutir. Si sa réponse devient incertaine, il faut rapprocher son résultat en lecture. Une sortie ne constitue pas une annulation comptable.

[Contrat et coût serveur](api/decisions-api.md) · [État du navigateur et anciens porteurs](client/decisions-client.md)

## AK-12 · Décider quoi reprendre

| Signal | Décision |
| --- | --- |
| Échéance locale ou 401 `TOKEN_EXPIRED` de la session courante | Fermer la saisie et présenter une seule connexion. Le serveur reste responsable des droits. |
| 401 de session révoquée ou invalide | Verrouiller la session concernée. Une erreur d’une ancienne session ne ferme pas la suivante. |
| 401 `INVALID_TRANSACTION_PIN` | Expliquer le refus en français, vider le champ et laisser la correction locale possible. |
| 403 d’entreprise ou de rôle | Refuser le périmètre demandé sans retirer l’accès indépendant à une autre entreprise. Un compte inactif ou absent entraîne un verrou. |
| Réponse perdue ou devenue étrangère à la session, indisponibilité ou 404 de statut | Conserver le repère R08 et autoriser une nouvelle vérification. Aucun nouvel envoi automatique. |

Pour une création classique non envoyée, seuls le montant et la devise peuvent être repris en mémoire dans le même onglet. La reconnexion et la sélection de l’entreprise revalident l’auteur, le rôle de partenaire actif et l’identifiant d’adhésion. L’utilisateur confirme d’abord la reprise puis les conditions relues. Aucune nouvelle persistance de PIN, jeton, coordonnées, nom du bénéficiaire ou texte libre. Recharger ou fermer cet onglet fait perdre cette saisie non envoyée.

Une intention déjà présente, même incertaine, exclut le brouillon. La clé R08 reste liée à son contexte. La lecture de statut retrouve les conditions comptabilisées, même après modification du cours. Seule une décision autorisée de R08.1 peut libérer une tentative non aboutie par clôture. Perte du profil, de l’accès de l’auteur ou d’une clé attribuable exige un rapprochement manuel. Le client ne fabrique pas de nouvel identifiant pour contourner cet état.

## AK-13 · Ce que confirme l’opérateur

Le dialogue nomme la société, la référence, le partenaire, le bénéficiaire et la somme dans sa devise. Il précise les deux recrédits et l’invalidation du reçu. La restitution physique des espèces reste à vérifier par l’opérateur. Les seuils de contraste portent sur le fond composé, sous le pointeur et au focus lorsque l’action est disponible. La confirmation reste accessible au clavier et le déclencheur retrouve le focus après annulation. Le traitement financier de la contrepassation reste inchangé. [Mesures et parcours](AK13/decisions-ak13.md)

## Preuves, écarts intermédiaires et assertions

- API de session. Sept échecs sur neuf sur R09 puis neuf succès sur neuf sur R10-A. La suite inclut une connexion de trois secondes, une échéance réelle et la reconnexion. Les erreurs de lecture et d’écriture de la collection sont simulées. Les 28 tests Jest ciblés de l’API restent inclus dans la suite générale.
- Client. Treize échecs sur vingt sur R09, puis vingt succès. Le premier passage intermédiaire à 19 sur 20 comptait deux lectures GET comme des créations. Le nouveau test distingue la méthode et le chemin et exige les deux lectures sans POST. Le complément sur les anciennes sessions passe de 21 à 24 succès sur 24. Un avertissement d’affectation du nouveau code a été corrigé avant le dernier ESLint ciblé.
- Confirmation. Les deux contrôles clavier et d’explication ajoutés échouent sur R09 puis les 29 cas passent. Le test ajouté ensuite sur le PIN refusé échoue devant le message anglais puis les 30 cas passent. Les 27 cas d’origine restent en place.
- Premier Jest complet. 13 échecs sur 497, tous dans le banc isolé des téléchargements. Ce banc substituait les lectures MongoDB sauf celle de révocation désormais nécessaire. Il fournit une valeur éphémère de configuration et simule cette lecture en l’absence de base. Un test supplémentaire exige un refus 401 avant tout accès au reçu en cas de révocation. Les assertions d’origine sont maintenues. Résultats de contrôle dans `tests/recu.log` puis `tests/backend-final.log`, respectivement 15 sur 15 et 498 sur 498.
- Chrome AK-12. Un passage intermédiaire à 47 sur 48 lisait le résultat trop tôt après le refus de PIN. Le banc attend le 401 et son code métier ainsi que l’alerte rendue. La campagne finale ajoute l’échéance pendant la confirmation et obtient 60 succès sur 60. Les journaux intermédiaires restent dans l’archive. Les programmes de diagnostic avant correction peuvent terminer normalement tout en enregistrant des contrôles négatifs.
- Aucun cas R09 supprimé ou assoupli. Les tests ciblés, tentatives intermédiaires et répétitions ne gonflent pas les 840 tests. Les contrôles Chrome historiques conservent leurs scripts, phases et libellés. [Rapprochement des régressions](regressions/adaptations-regressions.md)

## Essais réels et simulations

Les trois échéances Chrome après correction utilisent des connexions signées par l’API locale sous `NODE_ENV=test` avec des durées de 30, 35 et 25 secondes. Les réponses du serveur expiré sont constatées directement. Sur la copie R09, le banc raccourcit uniquement la durée à la signature dans son processus. L’essai de transition reproduit également l’absence de `jti` sur un porteur signé. Aucun contrôle de signature n’est désactivé dans ces campagnes.

Sont provoqués par le banc le délai sur le PDF, le gel d’un onglet, la coupure réseau après un vrai 201, la première lecture indisponible et les trois 401 de sélection de contexte. Les contrôles de simultanéité et de réponse tardive du client utilisent un adaptateur HTTP de test. Les 401 de la régression R08 sont simulés. Le refus de périmètre 403, les deux réponses au PIN et les lectures de vérification de QR proviennent de l’API locale.

Le navigateur de recette est Chrome sur ordinateur. Le rétablissement d’un profil et le retour sur une route protégée sont vérifiés. Aucune garantie supplémentaire sur tous les modes de restauration après panne, les navigateurs tiers, les politiques de stockage bloqué, les appareils physiques ou les données déjà téléchargées avant sortie. Le coût de la lecture de révocation par requête reste à mesurer sous charge.

## Mise à niveau et retour arrière, sans déploiement

1. Conserver les décisions R08.1 avec les données et les sauvegardes. Toutes les instances qui acceptent des créations doivent appliquer le contrôle de clôture avant d’en exposer la commande. Un ancien serveur peut encore accepter une requête tardive. Un 404 ne libère jamais une intention.
2. Les clients de création doivent fournir `approval` avec taux, devise du partenaire et débit explicitement acceptés. Une nouvelle création sans accord valide est refusée en 400. Des conditions différentes entraînent un 409 `FINANCIAL_TERMS_CHANGED` et une nouvelle décision. Pour un résultat déjà comptabilisé, la portée et l’empreinte sont vérifiées avant restitution des conditions d’origine. Conserver les garanties de concurrence et les montants historiques de R09.
3. Préparer la collection de révocation et son index TTL si les index automatiques sont désactivés. Synchroniser les horloges. Toutes les instances de lecture et d’écriture doivent vérifier la révocation avant que le client affiche une sortie confirmée. Une ancienne route de sortie peut répondre 200 sans révoquer. Un ancien client qui efface simplement son état ou omet le porteur ne peut garantir une révocation. Les onglets exécutant encore le code R09 doivent être rechargés.
4. En cas de recul, conserver les contrôles de révocation, de clôture et d’approbation ainsi que les décisions enregistrées. Suspendre les créations sur toute instance incapable de les respecter. Si la vérification de révocation doit disparaître, suspendre l’admission et l’émission jusqu’à échéance des porteurs concernés ou organiser leur invalidation globale préalable. Reprendre les intentions incertaines en lecture. Un retour d’interface ne justifie ni d’effacer les décisions, ni de réémettre les opérations, ni d’assouplir les droits.

Références du dépôt utilisées pour la transition · `docs/qa/r08/architecture.md`, `docs/qa/r09/r081.md`, `docs/qa/r09/decision-taux.md` et `docs/qa/r09/decision-recu.md`.
