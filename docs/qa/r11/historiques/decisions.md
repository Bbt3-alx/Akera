# Régression Chrome · R07 à R10-B sur la version applicative R11

Révision `ef3a54912c41ddfc49adb8672016feb7c1f55dda`. Les sept premières campagnes reprennent 514 contrôles R07 à R10-A. Les quatre suivantes reprennent les 138 contrôles ajoutés dans R10-B. Chaque ligne représente un passage indépendant sur sa propre base locale jetable. Le vérificateur recalcule les SHA-256 des onze scripts et les empreintes de tous les couples phase et libellé, répétitions comprises, à partir des résultats. Les 652 contrôles conservent les libellés historiques. Deux pilotes évoluent. AK-19 fournit la version et les montants approuvés pour ses deux créations de préparation. R08 confirme la republication de l’offre sur la nouvelle opération volontaire après les cinq rejeux, avant la nouvelle saisie du PIN. Les 652 contrôles ont réussi.

| Campagne | Contrôles | Événements | Relevés | Écritures | Reçus finaux | Téléchargements | Captures |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| R07 | 35 | 82 | 11 | 36 | 4 | 2 | 33 |
| R08 | 151 | 283 | 34 | 18 | 1 | 1 | 61 |
| R09 | 61 | 94 | 11 | 16 | 1 | 4 | 20 |
| AK07 | 26 | 26 | 3 | 8 | 0 | 0 | 11 |
| AK11 | 39 | 68 | 3 | 10 | 1 | 0 | 11 |
| AK12 | 60 | 100 | 9 | 16 | 1 | 0 | 17 |
| AK13 | 142 | 19 | 6 | 16 | 1 | 2 | 37 |
| AK15 | 41 | 84 | 10 | 1162 | 26 | 1 | 10 |
| AK19 | 27 | 17 | 7 | 8 | 0 | 0 | 5 |
| AK20 | 25 | 40 | 6 | 4 | 0 | 0 | 6 |
| AK21 | 45 | 25 | 6 | 4 | 0 | 0 | 6 |
| **Total** | 652 | 838 | 106 | 1298 | 35 | 10 | 217 |

## Rapprochement des preuves

Une exécution porte l’identifiant aléatoire choisi au lancement par le banc. Il figure dans son `execution.json`, dans `preuves.json` et dans les CSV de consolidation. Les fichiers ne sont pas assemblés à partir de plusieurs passages. Quand un événement comporte un horaire, celui-ci doit entrer dans la fenêtre de cette exécution. Les scénarios AK-15 et AK-20 ne datent pas chaque requête. Pour eux, le numéro d’ordre, la provenance des fichiers et les relevés associés font foi. `pieces.json` donne l’empreinte de chaque pièce par campagne. Le bilan de chaque passage provient de son propre `recette.json`. Les journaux expurgés peuvent ne conserver qu’une partie des contrôles ou le code de sortie. Aucun événement n’est reconstitué à partir d’un autre passage.

Le fichier `situations.csv` dénombre les opérations par relevé et `soldes.csv` répertorie les soldes observés et leurs variations. La première observation a une variation nulle par convention. `ecritures.csv` enregistre une ligne par écriture à sa première observation. Les totaux de `equilibre.csv` sont cumulatifs par relevé, société et devise. Les relevés successifs ne doivent pas être additionnés. La numérotation des requêtes recommence à 1 par campagne dans `requetes.csv`. Les cellules vides indiquent une valeur non applicable ou absente. Le statut observé peut différer de celui du serveur après une coupure simulée. Aucun statut HTTP 429 dans les événements de ces campagnes historiques. Les exercices volontaires de limite sont comptés séparément.

Le relevé `http401.csv` relie chaque réponse 401 à son exécution et à son numéro dans `requetes.csv`. Le banc observe 7 réponses 401 du serveur et 7 réponses 401 simulées. Cas dont le motif reste à vérifier dans ces onze parcours — 0. Les simulations de R08 et AK-12 utilisent les marqueurs du script qui intercepte la requête. Les motifs du serveur proviennent des codes renvoyés. Les deux 401 signalés avant R10-B.1 en situation réelle restent indéterminés.

Les scripts d’origine R07 et R08 relancent le serveur local à certains jalons. Le compteur en mémoire appartient à chaque instance. Ces scénarios vérifient l’isolation et la reprise des opérations. Leurs volumes ne mesurent pas la capacité d’une seule fenêtre de quota. Le banc complémentaire des 50 pages travaille sur une même instance sans réinitialisation.

La campagne R08 compte 15 tentatives GET de lecture d’intention. Le contrôle porte sur l’identité des clés, des références et des opérations et sur les montants. Le nombre d’événements réseau peut varier avec les consultations de statut. La vérification AK-12 conserve les contrôles de perte de réponse, de suspension, d’expiration et de reprise. Les échecs réseau et les sessions expirées simulés, les refus métier attendus et les réponses réelles sont distingués dans les traces. Une réponse perdue ne constitue pas un échec comptable.

## AK-15 · Reçu de la seule campagne en cours

Identifiant `ak15-ee7de9c4ad2d4385b53a0f4ba6cca1ec`. La 25e transaction `QA-261221-8084` a le reçu `RCPT-97FA8B-000001`. La comparaison porte sur son code, son numéro et l’empreinte SHA-256 `0a25258957dfd43164e0d79007ad2175fff23b128a8f1f6ee2eea1c770c19407`. Le téléchargement concorde avec chacun des neuf relevés postérieurs aux 25 paiements dans cette même exécution. Les dix téléchargements du groupe et les numéros des relevés concordants sont dans `recus.csv`. Les PDF bruts sont exclus.

Le script AK-15 historique conserve le balayage API de 500 opérations par groupes de 25. Le parcours intégral de 50 pages de dix dans Chrome est une campagne complémentaire, hors des 652 contrôles. Les collisions de code rencontrées lors de la préparation historique se situent aux rangs suivants — aucune. La reprise du banc vérifie l’absence de ligne pour la clé avant tout nouvel essai. Le contrôle financier rapproche les opérations, soldes, écritures et reçus sans conclure à l’absence de risque du générateur.

## Portée

Chrome automatisé sur ordinateur, tailles de fenêtre émulées et services locaux. Le fichier `contrastes.csv` reprend les vérifications AK-13 de contraste, focus et mise en page. Le courriel des invitations, des coupures réseau et certaines expirations sont simulés. Les traces d’erreur de ressource du navigateur peuvent inclure les requêtes externes bloquées par le banc et les refus attendus. Aucune exception JavaScript signalée par les onze scénarios. Aucune validation sur appareil physique, de remise réelle de courriel ou de service distant.

Depuis ce dossier, exécuter `python -B -X utf8 verifier.py` avec Python 3.10 ou plus récent et les assertions actives. Le vérificateur utilise seulement la bibliothèque standard. Il nécessite les pièces du dossier et fonctionne sans le ZIP antérieur.
