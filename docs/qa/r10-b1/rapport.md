# Akera · R10-B.1 · Refus HTTP 429 en usage normal

**Verdict favorable en recette locale.** La création partenaire s’ouvre avec quatre lectures dans les deux modes. Après 96 appels sur la même adresse, les nouvelles ouvertures testées passent sans refus. Aucun renvoi automatique d’ordre, double effet financier, perte d’intention ou accès privé réussi après déconnexion confirmée n’a été observé dans les parcours rejoués.

Le diagnostic est limité aux données fournies et aux expériences locales. La machine, le réseau et les compteurs de l’environnement réel n’ont pas été consultés. La fréquence des 429 en exploitation reste à mesurer. Aucun push, merge, déploiement ou envoi externe. R10-C n’a pas été commencé.

## Pourquoi les refus pouvaient apparaître

Sur R10-B, le serveur comptait ensemble les utilisateurs derrière la même IP. Le 101e appel en quinze minutes était refusé avant de vérifier la session. Le formulaire chargeait aussi des listes qui n’étaient pas visibles. Le client répétait les lectures refusées environ une seconde après leur échec. Le navigateur ne pouvait pas exploiter le délai transmis par le serveur.

La reproduction associe deux preuves complémentaires.

- La sonde API a obtenu huit refus sur les quatre routes signalées, aux positions 101 à 108, après un premier GET de collectes réussi. Sur la version finale, ces huit lectures sont admises. Les deux partenaires ont alors consommé respectivement 56 et 49 lectures.
- Dans Chrome, sans attente imposée entre le refus et le réessai, le build de référence a exécuté quatre GET refusés puis quatre répétitions entre 1 103 et 1 111 ms plus tard. La répartition exacte des routes varie selon les requêtes qui atteignent la limite en premier. Une ouverture à froid sur fenêtre neuve ne suffit pas à déclencher la panne.

Les deux 401 signalés sur `auth/me` ne permettent pas à eux seuls de conclure à une perte de session. Le banc distingue l’absence de porteur, l’expiration et les refus d’autorisation. La mention « anonymous » sur une requête qui s’arrête avant authentification est insuffisante pour identifier l’utilisateur ou son état.

## Résultat par critère

| Critère | Verdict local | Résultat vérifiable |
| --- | --- | --- |
| Création partenaire et onglets | Conforme | De 10 à 4 GET en développement et de 8 à 4 sur le build. Le module lui-même passe de six à deux lectures. Zéro appel à la saisie et au retour à chaud. |
| Deux onglets et deux comptes sur une IP | Conforme | Aucun mélange détecté. Après 96 appels, quatre lectures réussies dans chaque mode. Les compteurs par compte sont distincts. |
| Historique AK-15 | Conforme | Dans Chrome, 50 pages de dix parcourues avec une insertion après la page 10 et retour du détail page 25. 500 références initiales uniques, aucun manque, aucune pause d’attente du quota. |
| Protections nominales | Conforme | Les 101es lectures des deux identités et la 301e requête globale sont refusées. La réserve IP des opérations non déléguées garde son plafond de 100. Les protections spécifiques restent en place. |
| Délai et relance manuelle | Conforme | Le vrai refus du banc court indique 16 s. Aucun appel automatique. Un GET manuel après 16 767 ms. Date HTTP, absence et anomalie d’en-tête testées séparément. |
| Taux en cache et brouillon | Conforme | L’ancien taux devient inutilisable après refus. Le brouillon reste disponible. L’acceptation du nouveau taux et une nouvelle saisie du PIN précèdent une seule création à 201. |
| Réseau, session et reprise | Conforme | 429 simulé sur une écriture puis 404 réel à la vérification, sans réémission ni abandon. Déconnexion refusée avec verrou local et révocation à confirmer. AK-11, AK-12 et AK-19 rejoués. |
| Contrôle financier | Conforme | Pour l’ordre de contrôle, un débit et un crédit de 82 000 GNF, un ordre en attente et aucun reçu. Les lectures seules ne changent pas les comptes. Les rapprochements historiques et ceux d’AK-15 restent séparés. |

## Validation après la dernière modification applicative

| Suite | Référence R10-B | Résultat R10-B.1 | Ajout |
| --- | ---: | ---: | ---: |
| Serveur Jest | 507 | 513/513 | 6 |
| Interface Vitest | 261 | 305/305 | 44 |
| MongoDB | 109 | 109/109 | 0 |
| Contrat | 1 | 1/1 | 0 |
| **Total automatisé** | **878** | **928/928** | **50** |

Le build TypeScript et Vite réussit. Le bloc principal minifié atteint 839,36 ko et Vite conserve son avertissement de taille. ESLint compte zéro erreur et l’avertissement déjà connu dans `ReconciliationPage.tsx` à la ligne 54, colonne 9. Les avertissements techniques de dépendances restent visibles dans les journaux expurgés.

| Campagnes Chrome | Résultat |
| --- | ---: |
| R07, R08, R09 | 35 + 151 + 61 |
| AK-07, AK-11, AK-12, AK-13 | 26 + 39 + 60 + 142 |
| **Référence R07 à R10-A** | **514/514** |
| AK-15, AK-19, AK-20, AK-21 | 41 + 27 + 25 + 45 |
| **Référence R10-B** | **138/138** |
| Comparaison développement et build corrigés | 13 + 13 |
| Saturation réelle et variantes simulées | 17 + 21 |
| Parcours intégral de 500 transactions | 68 |
| **Nouveaux contrôles Chrome R10-B.1** | **132/132** |

Les 652 contrôles Chrome précédents ont été rejoués avec les scripts archivés. Aucun contrôle de référence supprimé, ignoré ou modifié. Les 26 assertions de la sonde serveur, les mesures avant et les essais ciblés ne sont pas additionnés aux totaux finaux. Les premières exécutions ayant révélé un problème de profil incomplet et un blocage du rejeu sont conservées en diagnostic. La [décision technique](decisions.md) décrit les corrections et les limites.

## Traçabilité et réserves

Le point de départ est `f3d72330ad6447886f0013c838beb189c20943e8` sur `fix/financial-integrity`. Son ancêtre `999049f` diffère uniquement par dix documents. Les quatre commits applicatifs sont `889b253` pour les quotas, `e3e817c` pour le client HTTP et les lectures, `8c5c04d` pour Correspondants et `d555f3b` pour les reprises. Les 22 exécutions finales sont rattachées à `d555f3b5214c1e1b2de41158a538b5f9859acaa6` et aux mêmes 34 fichiers contrôlés. Le dernier commit ajoute seulement la documentation.

Le ZIP R10-B a été extrait et contrôlé à part, sans modification de ses preuves. Les 462 fichiers concordent avec la copie locale. Les deux reçus de la 25e transaction correspondent chacun à neuf relevés de leur propre campagne. L’écart signalé entre copies synchronisées n’a pas été reproduit localement. [Détail de la comparaison et du parcours AK-15](historique500/decisions.md).

**Risque indépendant.** Des collisions du code de transaction ont été constatées pendant la préparation des données fictives. Aucune écriture excédentaire n’a été relevée. Le générateur, le format de code et les règles de création sont inchangés.

La protection n’élimine pas les refus légitimes. Les compteurs restent locaux à chaque serveur. Les clients très actifs et les réseaux mutualisés peuvent encore atteindre un plafond. Le contrôle du taux des collectes et la création restent deux requêtes distinctes. Aucun nouvel engagement d’atomicité côté serveur. Les largeurs mobiles sont émulées sur ordinateur. Les [mesures par action](matrice.md), [résultats historiques](historiques/decisions.md) et [relevés des nouvelles campagnes](synthese.json) précisent la portée du verdict.
