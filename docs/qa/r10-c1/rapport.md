# Akera · R10-C.1

## Résultat de la recette locale

Le parcours Paramètres, les commandes d’adhésion, le gel et le cycle de reprise ont été exercés avec des données fictives. L’application conserve les résultats financiers déjà validés. La suppression effective du profil est réservée au laboratoire. La mise en service réelle de la reprise et de l’effacement reste suspendue aux décisions et garanties détaillées ci-dessous.

| Périmètre | Verdict | Preuve décisive |
| --- | --- | --- |
| Paramètres | Validé en Chrome local | Ouverture de l’invitation en 15,1 ms au premier essai pendant une lecture retardée. 95ᵉ percentile de 12,4 ms sur 30 ouvertures à chaud. Même document et même position après annulation, envoi et navigation arrière. |
| Suspension et réactivation | Validées sur les rôles autorisés | Motif, contrôle de la cible, double clic, une trace par effet, retour aux droits de base après revue. Aucune variation pour les comptes créditeurs, nuls ou débiteurs testés. |
| Départ et retour | Validés | Le résultat de l’ordre à réponse perdue est retrouvé par lecture. Le retour réutilise l’adhésion et exige le consentement des deux parties. Les mandats de paiement restent retirés. |
| Gel | Validé sur les routes et services exercés | Départ du dernier gestionnaire et gel atomiques, nouvelle opération refusée, résultat antérieur rapproché, deuxième société disponible. |
| Reprise administrative | Validée en laboratoire sous mandat simulé | Dossier protégé au-delà de J+60, consentement du responsable, décision motivée d’un administrateur habilité indépendant, aucune attribution automatique au demandeur. |
| Suppression du profil | Validée sur réplique jetable uniquement | Profil et identité visuelle retirés, preuve comptable distincte et durable, relecture après interruption, échéances obsolètes neutralisées, dossiers en cours protégés. Aucune suppression réelle autorisée. |

Aucun des scénarios exécutés n’a produit de dossier protégé supprimé, d’écriture sans accord, de second effet comptable, de société active privée de gestionnaire ou d’accès entre sociétés. Cette conclusion porte sur les scénarios locaux décrits dans la [matrice de recette](matrice.md).

## Départ et traçabilité

- Branche locale `fix/financial-integrity` initialement propre. Départ `8d14b9257223607e3ec6c227e5cb3c546325b1d9`. Son parent `5f8776d3b932285410bc01658a4651908fcb3147` est la version applicative R10-C. Les neuf ajouts qui les séparent sont exclusivement documentaires sous `docs/qa/r10-c/`.
- La copie de référence isolée a servi au constat initial. L’archive R10-C préexistante a été relue et son empreinte contrôlée. Les seize pilotes Chrome historiques sont conservés à l’octet près.
- Les sources modifiées et tests représentent 88 fichiers. Version applicative `805c03eab2c1cd46de88bd6f0fc68a332547e82f`, arbre `a26c3c5ac1ca76f7e4606b62d18d3807ea3b0ace`. La seule étape Git postérieure à cette version ajoute la documentation de recette. L’archive fournit `commits.json`, les arbres, les empreintes et les correctifs.

| Étape | Révision courte | Contenu |
| --- | --- | --- |
| A | `a45f669` | États, modèles, sources d’autorité et sérialisation des écritures par société. |
| B | `ffe0c70` | Annuaire, profil, retrait, suspension et retour consenti. Services préparés avant montage de l’API. |
| C | `35c93d6` | Départ couplé au gel, dossiers de reprise, garde d’échéance, routes et essais d’intégration. |
| Interface A à C | `805c03e` | Espaces personnel, société et administration, composants et tests. |
| D | Documentation de recette | Aucun changement au code testé. Contrôle de chaque correctif dans un index Git indépendant. |

## Investigation

L’audit du projet et les décisions antérieures ont orienté la vérification du code local. La fiche issue d’une invitation ne couvrait pas tout l’annuaire. L’acceptation de l’invitation ne suffisait pas pour décider de l’accès actuel. Sur le témoin, trois nouvelles lectures répondaient 404, les destinations Paramètres et l’invitation depuis l’annuaire étaient absentes. Une sonde directe sur une société fictive inactive permettait un dépôt de 1 000 FCFA. La même sonde est maintenant refusée sans écriture. Le traitement des opérations repose sur le verrou de la société et la revalidation dans la transaction.

La navigation et les formulaires reprennent la maquette Paramètres. La maquette Tableau de bord et Transactions a seulement guidé la densité et le maintien des filtres. Les écrans utilisent la marque et les contrôles d’Akera. La saisie courte s’ouvre dans une modale, le contexte d’un membre dans un panneau et les dossiers de reprise dans des pages dédiées. `SettingsSurface` centralise le dialogue et le panneau. Les contrôles d’entreprise, les lectures par contexte, les confirmations et les deux thèmes sont réutilisables. Aucun compte, bouton de simulation ou réglage d’horloge de la maquette n’entre dans l’application.

La commande d’invitation attend l’accord du serveur avant d’annoncer la création. Elle reste dans Membres et propose « Voir les invitations ». La livraison du courriel reste indépendante. Un 409 conserve les champs exploitables, un 429 respecte le délai, une réponse perdue déclenche une vérification ciblée à l’initiative de l’utilisateur. Le serveur décide des droits dès la transition. Un changement d’onglet, une reconnexion ou une réponse tardive ne doit pas réintroduire l’ancienne fiche. Un écran déjà affiché sur un autre poste peut rester visible jusqu’à la revalidation de l’accès.

## Avant tout usage réel

1. Désigner les administrateurs de plateforme habilités et les vérificateurs indépendants. Définir les pièces recevables, le contrôle d’identité, le canal sûr de vérification, la révocation, l’arbitrage de mandats concurrents et le cas des responsables déjà membres. Le laboratoire fournit uniquement des attestations fictives.
2. Définir avec les responsables compétents le traitement des litiges, des dettes, des ordres en attente et des entreprises sans payeur. L’avertissement est intégré à l’annuaire. Aucun message externe ou remplacement automatique n’est envoyé.
3. Approuver un inventaire de conservation incluant dossiers, sauvegardes, contacts, références externes, historiques et justificatifs. Aucune durée légale n’a été choisie. Isoler les traitements de maintenance directs. Vérifier index et cohérence des profils et adhésions historiques avant mise en service.
4. Garantir une admission durable et coordonnée entre instances et en cas de panne avant validation du dépôt. Refaire les courses de délai sur cette architecture. Prévoir surveillance, suspension du traitement, contrôle des générations et procédure de reprise sur incident.
5. Conserver l’effacement désactivé en dehors du banc. Une décision et une réalisation distinctes sont nécessaires pour tout traitement opérationnel. Aucun ordonnanceur, aucune migration irréversible et aucun accès à un environnement réel dans ce lot.

## Guide de lecture

- [Recette, décomptes et incidents](recette.md) et [matrice des rôles et des douze cas](matrice.md)
- [Schéma des transitions](transitions.md) et [retrait, dernier payeur et preuve financière](adhesions/decisions.md)
- [Paramètres et composants](interface/decisions.md) et [gel, inventaire des données et procédure de reprise](gel/decisions.md)
- [Historique des contrôles Chrome](historiques/decisions.md) et [50 pages de dix opérations](historique500/decisions.md)

La livraison est locale. Aucune publication, fusion, mise en service ou intervention sur R11.
