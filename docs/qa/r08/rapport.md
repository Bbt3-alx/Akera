# Akera · R08 · Reprise des opérations financières

**Verdict R08 — GO sur les quatre parcours testés en environnement local.** Après une coupure survenue après validation MongoDB, la reprise retrouve l’opération d’origine. Les trois formulaires de création permettent ensuite une seconde opération volontaire, même si la saisie est identique. Pour un paiement, la consultation retrouve le reçu sans débiter la caisse de nouveau.

Branche `fix/financial-integrity` · Parent R07 `fb957480c258bdf89b54a1b13eee3deecd791058` · Données fictives · Aucun envoi distant ni fusion.

[Décisions et diagramme du cycle de vie](architecture.md) · [Matrice des 18 scénarios](matrice.md) · [Résultats structurés](preuves.json)

## Résultats par ticket

| Ticket | Reproduction sur R07 après une reprise | Résultat avec R08 | Verdict |
| --- | --- | --- | --- |
| AK-03 · Collecte | Deux documents, +328 000 GNF et quatre lignes de journal | Une collecte `TX-24254961`, +164 000 GNF et deux lignes après cinq reprises | **GO** |
| AK-04 · Création de transaction | Après F5, deux transactions, −29 600 FCFA et quatre lignes | Une transaction `QA-261220-9034`, −14 800 FCFA et deux lignes après F5 et cinq reprises | **GO** |
| AK-06 · Demande de retrait | Deux demandes de 20 000 GNF sans référence visible | Une demande `CDL-261220-66DC4B5420045218`, visible et en attente après cinq reprises. Débit et réservation nuls | **GO** |
| AK-08 · Paiement | Le serveur évitait déjà un double débit. L’écran proposait encore de payer après la réponse perdue. Deux POST reçus | Un POST reçu pour `QA-261220-2219`, un débit de 5 000 FCFA et un reçu `RCPT-0463AF-000001` retrouvé en lecture seule | **GO** |

Le scénario « avant » reproduit 17 contrôles en échec sur 36. Le scénario « après » étend la couverture à 151 contrôles, tous réussis. Les deux campagnes n’ont donc pas le même dénominateur. Les captures `02-reponse-perdue`, `04-reprise` avant correction et `09-confirme` après correction montrent la différence à l’écran.

## Causes et corrections

- **AK-03 et AK-06.** Chaque nouvel envoi fabriquait une clé différente. La contrainte d’unicité acceptait logiquement les deux documents. Les créations réutilisent désormais l’identité réservée avant transport. Les services relisent le document gagnant en cas de collision concurrente sur l’index d’idempotence. Le retrait reçoit sa référence dès la création, sans changer les règles de confirmation.
- **AK-04.** L’identité restait dans le composant et disparaissait lors du démontage. Une trace minimale permet de retrouver la même clé après F5, changement de page, reconnexion ou réouverture du profil. Le serveur compare les données normalisées et restitue le résultat enregistré, y compris son taux.
- **AK-08.** La caisse avait déjà été débitée lorsque l’écran a perdu la réponse. L’interface conserve l’incertitude, invite à vérifier le statut et avertit de ne pas remettre les espèces une deuxième fois. Seul le payeur autorisé récupère le résultat du paiement conclu via la nouvelle consultation. Un paiement en attente exige une décision explicite avant un nouvel envoi.

## Contrôle comptable

| Compte observé | Avant envoi | Après rapprochement | Débit et crédit des lignes ajoutées |
| --- | ---: | ---: | --- |
| AK-03 · Correspondant | 0 | 164 000 GNF | 164 000 GNF de chaque côté |
| AK-04 · Partenaire | 2 495 000 | 2 480 200 FCFA | 14 800 FCFA de chaque côté |
| AK-06 · Correspondant | 328 000 | 328 000 GNF | Aucune ligne avant confirmation |
| AK-08 · Caisse Alpha | 50 000 000 | 49 995 000 FCFA | Deux paires de 5 000 FCFA via le compte de position de change. La caisse n’est créditée qu’une fois dans le journal. |

Les quatre parcours sont enchaînés sur une même base par campagne. Six lignes de préparation existent au départ. Pour chaque création, le premier POST est coupé avant réception. Le second est validé, puis sa réponse est perdue. Les cinq reprises reçues utilisent la même clé et retournent la même référence. Seul le dernier POST, demandé séparément par « Nouvelle opération », crée un nouveau document. Ainsi la seconde collecte volontaire explique les 328 000 GNF disponibles au début d’AK-06.

Les 46 relevés des deux campagnes ont été comparés par entreprise et devise. L’écart débit-crédit vaut zéro sur chacun. La caisse Bêta reste à 50 000 000 FCFA. Les instantanés après commit et après rapprochement sont identiques. Les huit lignes attribuables aux quatre intentions sont isolées dans `ecritures.csv`. Le fichier `soldes.csv` inclut aussi les créations volontaires.

Pour AK-08, le premier POST est coupé avant réception et le second est le seul reçu par le serveur. Cinq vérifications indisponibles et deux consultations avec réponse retardée ne créent aucun autre débit. Le PDF téléchargé mesure 5 553 octets. Son SHA-256 est identique à celui du reçu MongoDB et figure dans `preuves.json`. Un reçu confirme une écriture informatique. La remise physique des espèces doit être vérifiée séparément.

## Validation et traçabilité

| Contrôle final | Résultat | Journal dans le dossier `tests` de l’archive |
| --- | --- | --- |
| Backend Jest | 493/493, 78 suites | `jest-final.log` |
| Intégration MongoDB | 77/77 | `integration-final.log` |
| Contrat client et serveur | 1/1 | `contract-verified.log` |
| Frontend Vitest | 193/193, 29 fichiers | `frontend-verified.log` |
| Chrome R08 | 151/151, 428 appels observés, 61 captures | `chrome-final.log` |
| Régression Chrome R07 | 35/35, 74 appels, 33 captures | `chrome-r07.log` |
| ESLint | Aucune erreur, deux avertissements préexistants | `lint-verified.log` |
| TypeScript et Vite | Compilation de production réussie | `build-verified.log` |

Les 764 tests automatisés excluent les 186 contrôles Chrome et les exécutions ciblées intermédiaires. Aucune exception JavaScript non interceptée dans les trois recettes. Les tests R07 incluent les dépôts hors ligne, les changements de contexte, les réponses tardives et le rattachement des reçus. Le serveur garde ses transactions MongoDB, ses autorisations et ses règles comptables. Aucune dépendance ajoutée.

Les journaux ciblés conservent la progression des régressions. Les tests transactions et paiement ont d’abord échoué sur sept cas, puis les 26 tests sont passés. Deux courses entre onglets reproduites séparément portent cet ensemble à 28 réussites. Les correspondants comptaient huit cas en échec, puis deux cas supplémentaires hors ligne, avec 52 réussites dans le groupe final. Les sept cas HTTP et MongoDB sont passés de zéro à sept réussites. Deux collisions forcées en échec ont ensuite été corrigées, avec 63 réussites dans les services concernés.

## Limites et décisions d’exploitation

- **Reprise locale.** Une seule création non résolue par type, utilisateur et entreprise sur le même profil. La fermeture du navigateur conserve la trace. La suppression des données du site ou un changement d’appareil peuvent la faire perdre. Dans ce cas, rapprocher l’historique et le journal avant de ressaisir.
- **Délai.** Après 30 jours, ou si l’horloge précède la création, seule la vérification reste possible pour une création incertaine. Une absence de résultat ne prouve pas un échec. Une intervention du gestionnaire peut être nécessaire. Aucun TTL observé sur les documents métier. Toute future purge doit préserver la détection des clés déjà utilisées.
- **Compatibilité.** Les créations nécessitent un contexte sécurisé, le stockage local et Web Locks. Si la réservation est impossible, l’envoi est bloqué. Le stockage client ne fait pas autorité. Aucun PIN ni identifiant de connexion supplémentaire n’y est enregistré par le mécanisme de reprise. Les clés antérieures gardent leur portée historique. Les anciens retraits sans référence ne sont pas renumérotés.
- **Périmètre.** Chrome 159, Node 24.14.1, MongoDB 7.0.26 en replica set local et Redis isolé. La session expirée est simulée par une réponse 401. Les interruptions sont injectées au niveau HTTP. Les essais ne mesurent ni les remises physiques, ni les pannes multi-régions, ni les performances en charge.
- **Avertissements.** ESLint signale deux avertissements dans `AuditTimelinePage.tsx` et `ReconciliationPage.tsx`. Vite signale un fichier JavaScript de 804 ko après minification. Les tests signalent aussi les dépréciations de `url.parse()` et de l’option Mongoose `new`. Le verdict couvre R08 en local. Aucun déploiement n’a été effectué.
