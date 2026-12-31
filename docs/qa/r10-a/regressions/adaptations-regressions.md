# R10-A · Régressions Chrome des trois versions de référence

## Conditions

Les quatre scripts de l’archive R09 ont été relancés dans le mode `apres` sur les sources locales de R10-A. Leurs noms, leurs sommes SHA-256 et les intitulés des contrôles sont rapprochés de la référence. Les contrôles AK-07 font partie de R09. Ces campagnes n’ajoutent aucun cas aux 803 tests automatisés du dépôt. Les contrôles spécifiques à R10-A font l’objet de preuves séparées.

Chaque campagne utilise ses propres sociétés fictives Alpha Démo et Bêta Démo, une nouvelle réplique MongoDB 7.0.26 à un membre, l’API locale et Vite. Le navigateur est Chrome 159.0.8154.112 piloté par Playwright sous Node 24.14.1. Les changements de largeur correspondent à des fenêtres Chrome redimensionnées. Aucun appareil mobile physique n’a été utilisé.

| Campagne | Contrôles réussis | Événements réseau | PNG | Relevés MongoDB |
| --- | ---: | ---: | ---: | ---: |
| R07 | 35 sur 35 | 75 | 33 | 11 |
| R08 | 151 sur 151 | 428 | 61 | 34 |
| R09 | 61 sur 61 | 94 | 20 | 11 |
| AK07 | 26 sur 26 | 49 | 11 | 3 |

Les quatre scripts sont identiques octet par octet aux scripts R09. Les 273 couples de phase et de libellé sont identiques, sans suppression ni substitution. Les empreintes comparées figurent dans `comparaison-regressions.json`. Aucun sélecteur, délai, profil de session ou montant de référence du banc n’a été modifié.

Les 428 événements R08 comprennent quatre déconnexions effectivement envoyées au serveur et confirmées par HTTP 200. La référence en comptait 429 avec quatre réponses 401 simulées supplémentaires sur la lecture de session, une lecture de caisse supplémentaire et aucune déconnexion serveur. La correction ne réduit pas la couverture des scénarios. Les horaires de réponse et les requêtes de rafraîchissement varient entre deux exécutions.

## Sens des résultats

- **R07** · La caisse d’Alpha passe de 50 000 000 à 49 997 085 FCFA. Deux approvisionnements de 101 et 202 FCFA, puis quatre paiements de 804, 805, 806 et 803 FCFA sont enregistrés. Les relectures de la pièce B avant et après réception tardive de A correspondent à l’empreinte du même PDF de B. Le test final compte 36 lignes et quatre reçus.
- **R08** · Chaque création incertaine est d’abord interrompue avant réception, puis enregistrée avec réponse coupée. Cinq rejeux confirment la même référence et le même résultat. Une nouvelle création volontaire reçoit une clé distincte. Le paiement est retrouvé sans nouvelle remise. Les cinq reprises de chaque création et les consultations laissent les soldes inchangés. Le solde final est de 2 465 400 FCFA pour le partenaire, 328 000 GNF pour le correspondant et 49 995 000 FCFA pour la caisse d’Alpha. Les 401 sur `auth/me` sont simulés dans cette régression. L’expiration réelle relève d’AK-12.
- **R09** · La clôture interdit la demande tardive. Le taux change de 82 000 à 80 000 GNF pour 5 000 FCFA. Le premier accord refusé ne modifie rien. Après acceptation de 5 125 FCFA et perte de la réponse 201, les cinq lectures par rejeu utilisent les conditions historiques. Le paiement et la contrepassation laissent un seul reçu. Les quatre téléchargements sont identiques au PDF de la base et la vérification du QR passe de 200 à 404. Les soldes retrouvent leurs valeurs de départ.
- **R09, homonymes** · Les deux Awa Démo disposent chacun de 2 495 000 FCFA. Une demande de retrait de 20 000 FCFA reste en attente sur le deuxième compte. La suspension de l’autre compte entraîne un refus 400 sans effet supplémentaire.

Les erreurs réseau contrôlées sont prévues pour les coupures, les lectures indisponibles, les refus ou le blocage des ressources hors des serveurs locaux. Le champ `errors` conserve les diagnostics du navigateur. Le champ `js` compte séparément les exceptions JavaScript non interceptées. Les événements comprennent aussi les demandes qui n’ont pas atteint l’API. Les journaux courts retiennent les assertions, les bilans et le code de sortie. Les entrées de PIN et les courriels fictifs sont masqués sur les captures.

## Contrôle hors ligne

Lancer `python verifier-regressions.py` avec Python 3 sans option `-O`. Le script se limite aux fichiers locaux. Il contrôle les 273 résultats, les 59 relevés de la base, les rapprochements de caisse, les mouvements des partenaires, les références et les empreintes PDF, puis régénère les contenus des trois CSV en mémoire. Les empreintes des fichiers sont dans le manifeste global.

- `soldes-regressions.csv` donne le solde de chaque compte et sa variation dans la même campagne. La première variation est nulle par convention. La colonne des reçus est le décompte de la campagne au relevé, répété pour chaque compte. Les ouvertures de partenaire sont de 2 500 000 FCFA par compte. Les correspondants démarrent à zéro GNF.
- `ecritures-regressions.csv` énumère les écritures une fois par campagne, dès leur première observation. La référence reste vide lorsque la ligne ne comporte pas de code de transaction classique. R07 utilise uniquement le FCFA pour ses comptes mouvementés. Les autres campagnes fournissent leur devise par ligne.
- `equilibre-regressions.csv` donne les cumuls de débits et crédits par entreprise, devise et relevé. Les soldes et cumuls de relevés successifs ne doivent pas être additionnés.

## Reproduction technique

Utiliser une installation locale des sources avec leurs dépendances et un Redis de test dédié à la boucle locale sur le port 16479. Les quatre recettes font appel au binaire MongoDB de test préinstallé. La lecture du QR dans R09 nécessite `pdftoppm` de Poppler et jsQR 1.4.0. Les chemins des modules Playwright et jsQR doivent être absolus. Choisir un nouveau répertoire par lancement pour conserver les pièces existantes. Exemple de commandes PowerShell après avoir défini les quatre variables de chemin.

```powershell
$env:NODE_ENV = 'test'
$env:AKERA_TEST_REDIS_PORT = '16479'
node recette-r07.mjs apres $Sources "$Sortie/R07" $Playwright
node recette-r08.mjs apres $Sources "$Sortie/R08" $Playwright
node recette-r09.mjs apres $Sources "$Sortie/R09" $Playwright $JsQR
node recette-ak07.mjs apres $Sources "$Sortie/AK07" $Playwright
```
