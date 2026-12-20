# Régressions Chrome historiques · R10-B

Les sept scripts ont les mêmes empreintes SHA-256 que les scripts validés dans R10-A. Les 514 paires de phase et de libellé concordent avec la référence, répétitions incluses. Les campagnes sont exécutées en mode `apres` sur des jeux fictifs indépendants. Les contrôles propres à R10-B sont comptés séparément.

| Campagne | Contrôles réussis | Événements réseau | Relevés MongoDB | Captures |
| --- | ---: | ---: | ---: | ---: |
| R07 | 35 | 75 | 11 | 33 |
| R08 | 151 | 429 | 34 | 61 |
| R09 | 61 | 94 | 11 | 20 |
| AK07 | 26 | 49 | 3 | 11 |
| AK11 | 39 | 68 | 3 | 11 |
| AK12 | 60 | 98 | 9 | 17 |
| AK13 | 142 | 19 | 6 | 37 |
| **Total** | **514** | **832** | **77** | **190** |

Les scripts pilotent Chrome sur ordinateur avec une API locale, des répliques MongoDB jetables et des largeurs de fenêtre émulées. Les coupures, retards, gels d’onglet et erreurs imposés par le banc sont distingués des réponses de l’API. R08 simule des 401. AK-12 vérifie trois échéances réelles en environnement de test et simule séparément trois refus 401. Le volume réseau peut varier selon les rafraîchissements.

Les contrôles couvrent notamment l’isolation des fiches et téléchargements de R07, la conservation des clés et les rejeux volontaires de R08, la clôture R08.1, le taux acquis et les reçus de R09, les homonymes, la révocation, les reprises et la contrepassation. AK-13 fournit 1 064 mesures de contraste. Les vérifications QR des campagnes R09 et AK-13 figurent dans `preuves.json` à part des événements réseau.

`requetes.csv` distingue le statut visible et la réponse du serveur avant coupure. Une case vide signifie qu’aucune valeur de ce type n’a été enregistrée. `operations.csv` rassemble les statuts et les reçus à chaque relevé. `soldes.csv` donne les variations entre deux relevés de la même campagne, la première variation vaut zéro. `ecritures.csv` consigne chaque ligne à sa première observation. Certaines écritures initiales ou sans transaction classique ne portent pas de code. La devise de compte de R07 est le FCFA. `equilibre.csv` compare les cumuls par entreprise, devise et relevé. Ne pas additionner les soldes ni les cumuls de relevés successifs.

Exécuter `python -X utf8 verifier.py` avec Python standard 3.10 ou ultérieur sans optimisation. Le vérificateur reprend les contrôles de référence du mode après, recalcule les empreintes et les rapprochements, puis compare les CSV et les JSON de synthèse. Les empreintes des pièces individuelles sont également couvertes par le manifeste global. Les sept journaux sont limités aux contrôles, au bilan et au statut de sortie.
