# Recette des rapports Entreprise et Correspondant

Utiliser une base de test jetable et des identités fictives. Désactiver la livraison de courriels. Garder les exports sur le poste de test. Chaque ligne ci-dessous décrit un contrôle à effectuer.

## Jeu d’essai

Préparer deux entreprises A et B. Dans A, prévoir un gestionnaire, deux correspondants et un collaborateur disposant de Rapports. Donner au premier titulaire un autre établissement dans B avec des références distinctes. Utiliser des noms reconnaissables, dont deux clients homonymes avec des identifiants différents.

Dans A, prévoir 13 transferts sur le même mois, dont un versement partiel, une avance et une annulation. Ajouter un transfert du 31 décembre versé le 1er janvier, une dette plus ancienne sans mouvement dans le mois, un ordre d’ouverture en FCFA et une remise en GNF. Conserver une marge privée non nulle. Préparer séparément une copie du jeu fictif avec un mouvement manquant pour tester la fiabilité des soldes.

## Accès et confidentialité

| Accès à Rapports | Vérification |
| --- | --- |
| Gestionnaire de A | Ouvrir la synthèse, les transactions, les versements, les correspondants, les avances, la caisse, les ordres et fonds en transit, le change, les résultats et les incidents. Filtrer par correspondant lorsque proposé. Vérifier l’absence de B. |
| Correspondant de A, « Privé · titulaire » | Ouvrir la synthèse, les transactions, les avances, la caisse, les ordres, les clients, les bénéfices et l’activité des collaborateurs. Isoler un seul des deux clients homonymes. |
| Même titulaire, « Relevé pour l’entreprise » | Contrôler la synthèse, les transactions, les avances, les mouvements de caisse et les ordres. Vérifier dans l’aperçu et les trois fichiers l’absence de taux client, bénéfice, caisse privée, identité des clients et détail de l’équipe. Le téléchargement ne transmet rien à l’entreprise. |
| Collaborateur | Vérifier que son accès aux rapports d’activité ne lui donne aucun accès à ces rapports de titulaire ou de gestionnaire, y compris par requête directe. |
| Changement d’établissement ou de droits | Ouvrir un aperçu, changer de contexte puis demander l’export. Vérifier qu’aucun ancien résultat n’est exporté sous le nouveau contexte. Un registre modifié exige une actualisation. |

Les fichiers et l’aperçu ne doivent contenir aucun PIN, code de retrait ou jeton.

## Périodes et rapprochement

1. Ouvrir Rapports. Vérifier les 30 derniers jours par défaut. Essayer « Toute période », le mois précédent et une période sans activité.
2. Choisir décembre puis janvier sur deux années successives. Essayer aussi les champs « De » et « À ». Les deux jours sont inclus en UTC. Une date future ou une plage inversée ne peut pas être appliquée. Échap annule le brouillon et rend le focus au déclencheur.
3. Comparer décembre et janvier. Un transfert créé en décembre figure dans les transactions de décembre. Son versement de janvier figure dans les versements de janvier. Vérifier les états et cumuls selon la date indiquée dans chaque tableau.
4. Pour chaque compte et devise, rapprocher le solde initial, les entrées et les sorties du solde final. Ne pas recompter les montants repris à l’ouverture. Vérifier la dette sans mouvement. Sur la copie incomplète, contrôler l’avertissement et les valeurs indisponibles. Un solde historique non démontrable ne doit jamais apparaître comme un zéro certain.
5. Dans le journal, filtrer par mode, état ou recherche. Comparer la sélection complète au rapport, y compris les lignes des pages suivantes. Masquer les montants et vérifier que l’aperçu et l’export sont bloqués.

## Documents et affichage

- Ouvrir « Aperçu PDF », essayer « Lecture », télécharger puis fermer dans Akera. Contrôler les titres, dates, devises, accents, noms longs, en-têtes répétés et totaux sur plusieurs pages.
- Ouvrir le CSV en UTF-8 avec séparateur point-virgule et le classeur Excel. Comparer les totaux à l’aperçu. Les montants Excel doivent rester numériques et les textes commençant par un signe de formule doivent rester littéraux.
- Refaire les sélections au clavier et sur petit écran en clair et en sombre, à 320, 390, 1 024 et 1 280 px. Vérifier le défilement interne des grands tableaux, la lisibilité des boutons et l’accès aux deux années sur mobile.
