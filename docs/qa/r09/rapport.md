# Akera R09 · Exactitude financière et preuves de transaction

**GO pour le périmètre testé localement le 20 décembre 2026.** Les quatre tickets et la clôture R08.1 satisfont les contrôles ci-dessous. Aucune publication, fusion ni mise en production. Ce verdict porte sur les parcours et la base de test décrits ici.

La branche `fix/financial-integrity` était propre sur R08 `086a1e63aa9dce5b1f7a5e5f7759752b6dfa91f5`, après R07 `fb957480c258bdf89b54a1b13eee3deecd791058`. L’investigation de R08 a conduit au correctif local isolé `1b0fbd0f2fc80de42e2f19bb8282ff7920e0dca8`. Le second commit regroupe R09. Les identités complètes et les différences Git figurent à la racine de l’archive.

## Décisions par ticket

| Ticket | Verdict | Constat avant et preuve après correction |
| --- | --- | --- |
| [R08.1](r081.md) | GO | Blocage confirmé après une coupure avant réception, 31 jours simulés et trois réponses 404. La clé reste réservée jusqu’à une clôture explicite de l’auteur, actée et journalisée en base. L’arrivée tardive reçoit 409. La concurrence création ou clôture est couverte sur les trois parcours de création. |
| [AK-05](decision-taux.md) | GO | Le débit imprévu de 5 125 FCFA a été reproduit. L’approbation initiale de 5 000 conduit maintenant à un refus 409 sans mouvement. Seul un nouvel accord à 5 125 aboutit. L’historique reste à 80 000 malgré le retour du tarif à 82 000. |
| [AK-07](decisions-ak07.md) | GO | Deux Awa Démo indiscernables avec 2 495 000 FCFA chacun deviennent identifiables par une référence d’adhésion. Un seul retrait en attente sur le second compte. Suspension du premier refusée sans mouvement ni substitution. |
| [AK-09](decisions-ak09.md) | GO | Avant, des requêtes répétées pouvaient sembler autant de créations. Après, les huit traces de la transaction regroupent trois opérations enregistrées et cinq rejeux. Chaque opération ouvre ses propres lignes comptables. Aucun effacement historique. |
| [AK-10](decision-recu.md) | GO | La référence ne donnait plus accès au PDF après rechargement. Les quatre lectures du reçu d’origine ont maintenant la même empreinte et aucun effet comptable. QR décodé, valide après paiement, invalide après contrepassation. |

La [matrice des 18 scénarios](matrice.md) permet de retrouver les contrôles, captures et journaux. La [synthèse JSON](preuves.json) reprend les références, les échecs de référence, les observations en base et le détail des rejeux.

## Rapprochement de la transaction classique

Chez Alpha Démo, la partenaire demande 82 000 GNF. La convention de cotation est le nombre de GNF pour 5 000 FCFA. Le prix passe de 82 000 à 80 000. Sur R08, le premier envoi soustrayait 125 FCFA de plus que le montant prévu. Après correction, la preuve porte sur la transaction `QA-261220-23A8` et le reçu `RCPT-357292-000001`.

| Étape | Partenaire FCFA | Caisse Alpha FCFA | Lignes ajoutées | Reçus en base |
| --- | ---: | ---: | ---: | ---: |
| Ouverture | 2 500 000 | 50 000 000 | 4 de financement, dont 2 chez Bêta | 0 |
| Changement, premier accord refusé | 2 500 000 | 50 000 000 | 0 | 0 |
| Accord explicite, réponse 201 coupée | 2 494 875 | 50 000 000 | 2 | 0 |
| Consultation et cinq rejeux au tarif historique | 2 494 875 | 50 000 000 | 0 | 0 |
| Paiement | 2 494 875 | 49 994 875 | 4 | 1 |
| Relectures du reçu | 2 494 875 | 49 994 875 | 0 | 1 |
| Contrepassation | 2 500 000 | 50 000 000 | 6 | 1 |

La caisse de Bêta reste à 50 000 000 FCFA. La réponse perdue se produit après le commit du serveur. Les cinq requêtes suivantes avec la même clé et les mêmes données redonnent la référence et le débit enregistrés. La consultation du journal est filtrée sur cette référence. Le refus initial sans transaction créée se vérifie séparément dans les événements HTTP.

Dans l’archive, `soldes.csv` contient 136 lignes de relevés. `ecritures.csv` comporte 48 lignes, chacune inscrite une fois à sa première observation dans sa campagne. `equilibre.csv` présente 56 contrôles cumulés par société et devise, tous à écart nul. Les campagnes utilisent des bases distinctes. Ne pas additionner les soldes des campagnes ni les colonnes cumulées entre deux étapes. Le solde initial de chaque partenaire de test est fourni par la fixture. Les deux caisses sont financées par des écritures d’ouverture.

## Validation et comparaison

| Contrôle | R08 | R09 incluant R08.1 | Écart | Journal sous `tests/` |
| --- | ---: | ---: | ---: | --- |
| Jest backend | 493 | 497 sur 497, 79 suites | +4 | `backend.log` |
| MongoDB, réplique locale | 77 | 93 sur 93 | +16 | `mongo.log` |
| Vitest frontend | 193 | 212 sur 212, 30 fichiers | +19 | `frontend.log` |
| Contrat | 1 | 1 sur 1 | 0 | `contrat.log` |
| **Total** | **764** | **803 sur 803** | **+39** | Hors Chrome et exécutions ciblées |

Les ajouts Jest couvrent trois cas de référence partenaire et un cas de qualification du journal. Les ajouts MongoDB comprennent six tests de clôture et de course avec une création, quatre tests de taux et six tests de journal. Les 19 cas frontend se répartissent en un cas R08.1, six cas de prix, trois d’homonymie, trois de journal et six de reçu. Aucun scénario de la suite de référence n’a été supprimé. Le renforcement du contrôle des autorisations et du PDF complète un test d’intégration existant.

| Chrome 159 | Contrôles réussis | Événements de requête | Captures |
| --- | ---: | ---: | ---: |
| Référence R08 avant correction, finances | 32 sur 42 | 71 | 11 |
| Référence R08 avant correction, homonymes | 12 sur 22 | 48 | 10 |
| R09, finances et clôture | 61 sur 61 | 93 | 20 |
| R09, homonymes | 26 sur 26 | 49 | 11 |
| Régression R07 sur R09 | 35 sur 35 | 75 | 33 |
| Régression R08 sur R09 | 151 sur 151 | 429 | 61 |

Les deux passages initiaux reproduisent 20 écarts sur 64 contrôles. Les contrôles supplémentaires après correction exercent les actions devenues accessibles. Le total après correction est de **273 contrôles Chrome réussis**, dont 87 pour R09 et 186 de régression. Aucune exception JavaScript non interceptée sur ces parcours. Des échecs réseau, refus HTTP et pertes de réponse sont provoqués volontairement. Les requêtes n’ont pas toutes atteint l’API.

ESLint termine avec zéro erreur et un avertissement sur `ReconciliationPage.tsx`, ligne 54, déjà présent sur R08. L’autre avertissement R08 du journal n’apparaît plus. TypeScript et le script `npm run build` avec `NODE_ENV=production` réussissent. Vite signale le fichier principal de 816,95 ko, 230,13 ko compressé. Voir `eslint.log`, `tsc.log` et `production.log`. Le journal `vite.log` correspond au contrôle séparé avec l’environnement des tests. Jest relaie également un avertissement Node sur `url.parse()`.

## Régressions écrites et adaptations

- **R08.1** · Six échecs d’intégration et un échec d’interface sur la version antérieure, puis contrôles réussis. Voir `r081-rouge`, `intent-rouge` et leurs versions `vert`.
- **AK-05** · Quatre tests serveur et cinq tests d’interface d’abord en échec, puis réussis. Un cas supplémentaire pendant la frappe a été vérifié séparément sur la version antérieure puis sur R09. Voir `rate-red`, `consent-red`, leurs versions `green` et `saisie-rouge`, `saisie-vert`. Les créations simulées, le contrat, les cas d’atomicité, de solde et d’idempotence fournissent les conditions que le serveur exige désormais. Les doubles de taux reproduisent la convention, la devise et l’écriture conditionnelle. Les scénarios de récupération valident le nouvel écran de confirmation.
- **AK-07** · Les tests `homonymes-*` comparent le libellé, la référence, le rechargement et le refus après suspension. Les assertions de sérialisation et de tableau de bord acceptent la référence ajoutée. Le libellé de secours évite l’adresse électronique. Le message de refus couvre les causes réellement possibles.
- **AK-09** · Les cinq premiers cas HTTP échouaient sur l’ancienne distinction des événements. Un sixième contrôle vérifie les pièces comptables appartenant à la bonne opération. Les contrôles d’interface couvrent aussi les traces anciennes et la clôture. Voir `journal-back-red2`, `journal-binding-red`, `journal-front-red`, `journal-closure-red` et les journaux finaux. Les tests distinguent le statut de la demande des données comptables attachées dans la transaction MongoDB.
- **AK-10** · Le test API échouait sur l’absence de l’en-tête de confidentialité et six cas frontend sur la restitution du reçu. Voir `receipt-back-rouge`, `receipt-front-rouge` et les suites complètes. Deux tests Jest ont ensuite révélé que le double de réponse Express ne gérait pas `res.set`. Ce double et les deux assertions d’en-tête ont été ajoutés. Voir `backend-initial.log` puis `backend.log`.
- **Chrome** · Les préparations R07 et R08 fournissent l’accord tarifaire. Le double clic R08 porte sur la confirmation effective, avec relecture avant une nouvelle opération volontaire. Le cas R07 5b excluait initialement tout reçu sur B après la réponse tardive de A. Cette attente a reproduit un échec documenté dans `chrome-r07-attente-initiale.log`. Le contrôle exige désormais le numéro de B, l’absence du numéro de A et un PDF identique au premier fichier de B et différent de A. Les contrôles d’absence de faux succès, de caisse et de lignes demeurent. Les délais du banc ont été adaptés à la machine et le filtre R09 est ciblé par sa valeur métier.

## Conditions et risques résiduels

1. Toutes les instances acceptant les créations doivent honorer les décisions de clôture. Conserver ces décisions sans expiration avec les sauvegardes. La perte de profil ou d’accès de l’auteur nécessite toujours un rapprochement. La clôture par un tiers n’a pas été introduite.
2. Les anciens clients de création doivent adopter `approval`. La réservation du prix est acquise au commit, sans durée de garantie avant celui-ci. L’écriture sur le tarif peut augmenter la contention en forte charge. Aucun essai de charge distribué n’a été effectué.
3. La référence publique partenaire est dérivée de l’adhésion, sur 64 bits. La sélection bloque une ambiguïté détectée. Une adhésion recréée change de référence. La référence ne confère aucun droit.
4. Une interruption brutale peut laisser une tentative en attente de qualification. L’historique incomplet conserve son incertitude. Les filtres utilisent la qualification enregistrée et un lien comptable incohérent est signalé à la lecture. Certains libellés longs du filtre peuvent être tronqués dans le sélecteur fermé.
5. Les reçus anciens incomplets ou manquants exigent une vérification des archives. Les documents de paiement contrepassés restent conservés et leur QR cesse d’être valide.
6. Les essais reposent sur des données exclusivement fictives, Chrome local piloté par Playwright, une réplique MongoDB à un membre et Redis local. L’affichage mobile est simulé par la largeur du navigateur. Le masque de confidentialité couvre le montant sur la capture mobile 04 des homonymes. Le texte relevé, l’historique 05 et MongoDB corroborent les 20 000 FCFA. La recette ne couvre pas les appareils physiques, les autres navigateurs ou une topologie de production.

L’archive contient les scripts de recette, les journaux expurgés, les relevés et `verifier.py`. Le contrôle hors ligne reproduit les rapprochements et vérifie les empreintes sans accès au dépôt ni à un service externe.
