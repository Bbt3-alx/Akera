# R07 · Isolation des opérations financières

**GO pour AK-01, AK-02, AK-17 et AK-18 sur la branche locale `fix/financial-integrity`.** Les neuf scénarios ont réussi sur données fictives. La décision concerne uniquement l’isolation du contexte. Les autres risques financiers de l’audit restent à traiter avant une décision de mise en production.

**Référence du 17 décembre 2026.** La copie de travail était propre à l’ouverture. Son HEAD `b35e5726a7092ab2540f695c4aa4c3ef6479e13f` correspondait exactement à la révision de `docs/audits/ux-ui-audit.md`. L’état initial a été rejoué depuis une archive de ce commit. La correction a été vérifiée dans la copie de travail, sans fusion ni envoi distant.

| Ticket | Verdict | Preuve décisive |
| --- | --- | --- |
| AK-01 · Destination du dépôt | **Résolu** | Aucun POST à la reconnexion. Après décision explicite, Alpha seule reçoit 101 FCFA. La requête lente de 202 FCFA reste chez Alpha. La révocation des droits donne 403 et zéro écriture. |
| AK-02 · Paiement et reçu | **Résolu** | A ne présente ni le succès ni le PDF de B, avec ou sans cache. Les réponses tardives et un PDF en transit restent sans effet sur la nouvelle fiche. Un code discordant donne 409. |
| AK-17 · Entreprise visible | **Résolu** | Société et rôle visibles pendant la création et la confirmation à quatre largeurs. L’entreprise et le montant en devise figurent dans la confirmation. |
| AK-18 · Actions incompatibles | **Résolu** | Une seule action confirmable. Échap restitue le focus, modifier le code retire la cible et le double clic ne déclenche qu’une requête. |

[Consulter les preuves structurées des deux campagnes](preuves.json). Le fichier réunit les contrôles, en-têtes de société traduits en noms fictifs, réponses HTTP, soldes successifs, mouvements, statuts, écritures et empreintes des reçus. Les colonnes de `lignesComptables` sont l’entreprise, le code de transaction éventuel, le compte, le débit et le crédit. Les archives complètes accompagnent le rapport dans le dossier local `R07-preuves`.

## Causes et choix techniques

### AK-01 · Séparer la validation de la reprise réseau

Sur la référence, TanStack Query suspendait le dépôt hors ligne. Lors de la reprise, l’intercepteur Axios lisait l’entreprise alors active. Le serveur utilisait l’en-tête `x-company-id` reçu. Le gestionnaire ayant accès aux deux entreprises, les contrôles d’accès acceptaient légitimement Bêta. En outre, le sélecteur relançait des lectures de l’ancien contexte après la bascule. Dans un second onglet, la sélection persistante pouvait diverger de celle en mémoire.

- `useCompanyMutation` capture la sélection et la session du formulaire. Avant l’appel API, il compare la sélection Zustand, la session et le stockage du navigateur. Le contrôle de l’objet de sélection détecte aussi un aller-retour local Alpha → Bêta → Alpha. Axios fixe les en-têtes dans le même tour d’exécution.
- La vérification s’exécute même hors ligne. Une coupure détectée ou une sélection périmée interrompt l’envoi. Aucun rejeu automatique. Le gestionnaire doit revoir l’entreprise et valider à nouveau. La caisse efface le PIN et refuse d’afficher comme réussi un dépôt dont la réponse indique une autre société.
- Avant une bascule locale avec formulaire modifié ou opération en cours, le sélecteur nomme les deux sociétés et demande confirmation. Un refus conserve la saisie. L’accord écarte les lectures de société, remonte le contenu dans le nouveau contexte et laisse les requêtes déjà envoyées finir dans leur société d’origine. Un changement détecté depuis un autre onglet ramène au choix d’entreprise.
- Le contrôleur de caisse reste fondé sur le contexte autorisé côté serveur. Le test retire la qualité de gestionnaire actif chez Alpha après un premier GET autorisé, tout en gardant l’accès chez Bêta. Le POST chez Alpha échoue avec 403. Les deux soldes, les mouvements et le grand livre restent à zéro dans ce test isolé.

La même combinaison de mutations et d’en-têtes dynamiques existait dans plusieurs modules. Le contrôle commun couvre 32 points d’appel, dont la caisse, les transactions, les correspondants, les agents distants, le taux, le rapprochement et les invitations émises par une société. L’acceptation personnelle d’une invitation et l’authentification gardent leur comportement. Les clés d’idempotence, calculs, règles de solde et transactions comptables restent inchangés.

### AK-02 et AK-18 · Lier la fiche, l’action et le document

Les boutons de paiement, d’annulation et de contrepassation avaient chacun leur état. Réutiliser le composant sur un résultat en cache conservait le succès, le reçu ou la confirmation de l’ancienne fiche. Le texte saisi pouvait également changer pendant que l’ancienne cible restait actionnable. L’ancien téléchargement contrôlait les droits sans connaître la référence attendue à l’écran.

- La lecture vérifie la société et le code, y compris pour une entrée en cache. Toute modification du code retire immédiatement le résultat soumis. Recherche et détail partagent un panneau identifié par société, code et identifiant de transaction.
- Le panneau conserve une seule intention. Une garde synchrone dans le cache des mutations empêche un second envoi pour la même société et le même code, y compris après remontage. La réponse doit correspondre à la société, à l’identifiant, au code et au statut attendu. Les erreurs et les succès appartiennent au panneau d’origine.
- Le client rapproche société et identifiant du reçu de la transaction affichée, puis transmet son code au téléchargement. Le serveur recherche le reçu dans la société autorisée, vérifie le droit de lire la transaction liée et compare les codes demandé, enregistré et archivé lorsqu’ils existent. Une discordance donne 409 avant de servir le PDF. Un accès hors société donne 404. Les anciens liens sans paramètre restent utilisables sous contrôle d’accès.
- Si la fiche se ferme pendant le transfert du PDF, l’interface abandonne l’enregistrement local. Un document déjà téléchargé reste sur l’appareil. L’abandon d’une contrepassation conserve le reçu de la même opération.

### AK-17 · Garder la société identifiable

La barre latérale disparaissait aux petites largeurs. L’en-tête fixe affiche désormais l’entreprise et le rôle. Le dépôt, la création et les confirmations rappellent la société dans le contenu. La devise provient de la caisse ou de la transaction concernée. Le choix évite de déduire une devise unique à partir du compte connecté.

## Recette avant et après

Chrome 159.0.8154.59, Node 24.14.1, MongoDB 7.0.26 en jeu de réplicas local temporaire et API locale. Deux sociétés fictives commencent avec 50 000 000 FCFA chacune. Six transferts en attente sont préparés avant la connexion. Les réponses lentes sont retenues après traitement par le serveur. Le passage hors ligne utilise la simulation réseau du navigateur.

Sur `b35e572`, **14 des 30 contrôles échouent**. Sur la version corrigée, **35 sur 35 réussissent**. Les cinq contrôles ajoutés vérifient le PIN effacé, la nouvelle validation, la sélection imposée dans le premier onglet, le code du PDF et l’équilibre comptable.

| Scénario | Observation vérifiée | Capture ou trace du dossier de preuves |
| --- | --- | --- |
| 1. Alpha hors ligne puis Bêta | Avant, Bêta atteint 50 000 101. Après, les deux caisses restent à 50 000 000 et le livre à 16 lignes. Le PIN disparaît du champ et reste absent des deux stockages Web. Un nouveau POST 201 chez Alpha ajoute exactement 101 et deux lignes. | `apres/01a-hors-ligne.png` · `apres/01e-revalidation.png` |
| 2. Réponse de dépôt lente | Le serveur accepte 202 chez Alpha avec 201 avant la bascule. Après libération de la réponse, aucun succès chez Bêta. Alpha atteint 50 000 303 et le livre 20 lignes. | `apres/02b-beta-apres-reponse.png` |
| 3. Second onglet | Avant, le dépôt de 303 partait chez Alpha sans décision. Après, le premier onglet reste sur `/select-company` avec avertissement. Aucun POST, mouvement ou changement de solde. | `apres/03b-onglet-1.png` · `apres/03c-reconnexion.png` |
| 4. A → paiement de B → A | B seule est débitée de 804. Retour à A sans lecture réseau, puis rechargement sans cache. A reste en attente dans les deux cas, sans succès ni reçu de B. | `avant/04b-A-retour-cache.png` · `apres/04b-A-retour-cache.png` · `apres/04c-A-sans-cache.png` |
| 5. Paiement tardif | Réponse de C sur A puis d’A sur B. Seules les transactions demandées sont payées, chacune avec quatre écritures et un reçu. Aucun succès de la cible précédente sur la nouvelle fiche. | `apres/05b-A-apres-reponse-C.png` · `apres/05c-B-apres-reponse-A.png` |
| 6. PDF et changement de fiche | Avant, les téléchargements depuis B puis A avaient la même empreinte. Après, seul le PDF de B est enregistré. Le GET du PDF de D reçoit 200 après le changement de fiche sans lancer un second téléchargement. | `apres/06-A-apres-pdf-D.png` · `telechargements` dans les preuves |
| 7. Actions incompatibles | Avant, deux confirmations pouvaient coexister. Après, une seule est disponible. Échap rend le focus à « Annuler ». Changer le code ferme la confirmation et retire les actions. | `avant/07a-exclusivite.png` · `apres/07a-exclusivite.png` · `apres/07b-modification-code.png` |
| 8. Retour et actualisation | Ouverture du détail E puis du paiement, retour et F5. Aucun succès, dialogue ou ancien reçu réactivé. | `apres/08b-retour.png` · `apres/08c-rechargement.png` |
| 9. Création et confirmation | Le partenaire et le gestionnaire voient Alpha Démo et leur rôle à 390 × 844, 768 × 1024, 1 366 × 768 et 1 440 × 900. Aucun débordement horizontal mesuré. | `apres/09-confirmation-390.png` · `apres/09-creation-768.png` · `apres/09-confirmation-1366.png` · `apres/09-creation-1440.png` |

**Rapprochement de la campagne finale.** Les deux dépôts représentent 303 FCFA. Les paiements de B, C, D et A représentent respectivement 804, 805, 806 et 803 FCFA. Alpha termine à **49 997 085 FCFA**, Bêta à **50 000 000 FCFA**. Le solde partenaire reste à 2 495 167 FCFA après la préparation des six transferts. Le grand livre passe de 16 à 36 lignes, avec deux écritures par dépôt et quatre par paiement. Les soldes de caisse recalculés à partir de `COMPANY_CASH` correspondent aux documents MongoDB à chaque relevé. Débits et crédits s’équilibrent par société. Les scénarios 7 à 9 ne modifient aucun document contrôlé.

Le reçu `RCPT-3E7567-000001` de B, code `QA-261217-7785`, compte 5 560 octets. Le fichier téléchargé et le PDF enregistré en base ont le même SHA-256 `c3fc7edca91a6b026903ed4600bb7e92b2f6c50379c17409cdaa6a4d332e45aa`. A portait le code `QA-261217-60B4` et n’a obtenu son propre reçu que lors de son paiement ultérieur.

## Régressions et suites automatisées

Les premiers tests ont été exécutés avant le correctif de chaque défaut. Les séries intermédiaires ont ensuite été complétées pour les cas limites.

| Étape | Résultat |
| --- | --- |
| Société et transport | 6 échecs sur 6 initialement, dont un POST chez Bêta au lieu de zéro. Deux échecs supplémentaires pendant le durcissement, aller-retour de société et réponse de caisse discordante. Les **9 tests** passent désormais, y compris le refus volontaire de changer de société. |
| Actions et PDF | 13 échecs sur 14 initialement. Deux régressions détectées sur 18 à l’étape suivante, entrée en cache incohérente et reçu perdu après abandon d’une contrepassation. Les **18 tests** passent désormais, dont erreurs tardives, nouvelle tentative de téléchargement et navigation directe. |
| Reçu côté serveur | Avant, les tests Jest et MongoDB obtenaient 200 avec un mauvais code. Après, 409 sans PDF. Un reçu d’une autre société donne 404 et un reçu correspondant donne 200. |
| Jest serveur, `jest --runInBand` | 491 tests réussis dans 78 suites. |
| Vitest interface, `npm run test --prefix frontend -- --run --maxWorkers=2` | 169 tests réussis dans 27 fichiers, dont les 27 nouveaux tests d’isolation. |
| `npm run test:integration` | 69 réussis, aucun ignoré. Les scénarios existants d’atomicité, de grand livre et d’idempotence restent verts. |
| `npm run test:contract` | 1 réussi avec l’API réelle, une base locale jetable et Redis de test sur 127.0.0.1 port 16479. |
| `npm run lint --prefix frontend` | 0 erreur. Deux avertissements sur les dépendances de `useMemo` dans `AuditTimelinePage.tsx` et `ReconciliationPage.tsx`, deux pages inchangées. |
| `npm run build --prefix frontend` | TypeScript et Vite réussis. Le fichier JavaScript principal atteint 792,26 ko après minification, au-dessus du seuil d’avertissement de 500 ko. |

Les quatre suites représentent **730 tests automatisés réussis**. Les contrôles Chrome sont comptés séparément. Une exécution simultanée a épuisé la mémoire de PowerShell. La recette, le contrat et le lint interrompus ont été relancés en série. Les journaux de la campagne finale contiennent 13 chargements de ressources en échec et 5 erreurs de réseau déconnecté dans le navigateur isolé. Aucune exception JavaScript non interceptée ni réponse HTTP d’erreur parmi les appels API de la recette finale. Les refus attendus ont été testés séparément dans les suites automatisées.

## Fichiers modifiés

Chemins relatifs à la racine du dépôt. Les fichiers regroupés sur une ligne partagent le répertoire indiqué.

| Répertoire | Fichiers et intervention |
| --- | --- |
| `frontend/src/shared/api` | `http.ts`, `useCompanyMutation.ts` et `companyIsolation.test.tsx` pour la fixation des en-têtes, les contrôles et les tests. |
| `frontend/src/shared/components` | `AppLayout.tsx` et `workspace.css` pour l’en-tête, la détection inter-onglets et le renouvellement du formulaire. |
| `frontend/src/features/auth` | `store.ts` pour relire la session selon le mode de connexion choisi. |
| `frontend/src/features/companies` | `store.ts`, `hooks.ts`, `components/CompanySwitcher.tsx` et `pages/CompanySelectPage.tsx` pour la sélection explicite et le cache. |
| `frontend/src/features/companyCash` | `hooks.ts` et `pages/CompanyCashPage.tsx` pour le dépôt et le contrôle de la réponse. |
| `frontend/src/features` | `correspondentCollection/hooks.ts`, `exchangeRates/hooks.ts`, `invitations/hooks.ts`, `reconciliation/hooks.ts` et `remoteAgentPayout/hooks.ts` pour les mutations liées à une société. |
| `frontend/src/features/transactions` | `api.ts`, `hooks.ts`, `pages/CreateTransactionPage.tsx`, `pages/TransactionDetailsPage.tsx`, `pages/TransactionSearchPage.tsx` et `pages/TransactionActions.test.tsx`. |
| `frontend/src/features/transactions/components` | `TransactionActions.tsx` remplace `PayTransactionButton.tsx`, `CancelTransactionButton.tsx` et `ReverseTransactionButton.tsx`. |
| `backend` | `controllers/receipt.controller.js`, `services/transaction.service.js`, `__tests__/routes/receiptDownload.route.test.js` et `integration/companyAccess.mjs`. |
| `frontend/integration` | `transfer.contract.mjs` vérifie les trois réponses du téléchargement. |
| `docs/qa/r07` | `rapport.md` et `preuves.json` documentent la décision et les observations. |

## Limites et risques résiduels

- **Perte de réponse.** Une opération reçue par le serveur peut réussir pendant un changement d’entreprise. L’utilisateur est invité à vérifier son résultat dans la société d’origine avant un nouvel essai. Les clés d’idempotence existantes ne sont pas prolongées au-delà de la durée de vie du formulaire. Les risques AK-03 et AK-04 liés à la répétition d’une intention après incident restent ouverts.
- **Portée de la protection.** Le serveur vérifie l’entreprise demandée et les droits. Il ne peut pas déduire l’écran vu par un autre client autorisé chez les deux sociétés. Les liens historiques dépourvus de code ne fournissent aucune référence d’écran à comparer. Les appels actuels de l’interface transmettent systématiquement cette référence.
- **Expérience hors ligne.** Il faut ressaisir le PIN et confirmer après reconnexion. Une bascule acceptée efface le brouillon. La mise en attente automatique des mutations de société est supprimée. Le PIN est utilisé en mémoire pour la demande et aucun stockage persistant de PIN n’a été ajouté.
- **Couverture.** Les petites tailles ont été simulées dans Chrome sur ordinateur. Un téléphone physique, Safari, les noms de société exceptionnellement longs et toutes les variantes des 32 appels ne sont pas couverts par ces neuf scénarios. Les noms très longs peuvent être tronqués dans la barre. Le récapitulatif de confirmation donne le nom complet.
- **Hors R07.** L’audit relève aussi le cours appliqué au débit (AK-05), les retraits indiscernables (AK-06) et le statut obsolète après paiement (AK-08). Ces problèmes distincts restent à instruire. Aucune régression bloquante n’a été observée dans le périmètre testé. Aucune dépendance de l’application n’a été ajoutée.
