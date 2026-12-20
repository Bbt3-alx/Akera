# Matrice de recette · R10-A

La colonne « Après » porte sur la version corrigée. Les comparaisons de références se font au sein d’une même campagne. Les campagnes avant et après utilisent des bases distinctes. Les numéros renvoient à la colonne « N° » de `requetes.csv`, avec le ticket et la version indiqués. Les lignes API hors navigateur figurent également dans `api/preuves-api.json`.

## AK-11 · Déconnexion

| Cas | Avant sur R09 | Après et preuve |
| --- | --- | --- |
| Exposition serveur | Effacer le cookie laissait le Bearer utilisable. Même après le 200 de sortie, profil et caisse renvoyaient 200 et un dépôt 201. | Trois 401. Caisse toujours à 0 FCFA au lieu de 100, zéro mouvement et zéro ligne au lieu de deux. Aucun reçu. Voir `api/mouvements-api.csv`. |
| Onglet B masqué et confirmation ouverte | Après la sortie dans A, B et le troisième onglet réactivé affichaient encore les deux sociétés et les rôles dans le sélecteur. L’accès à la fiche a été confirmé séparément par appel direct à l’API. | Sortie 200 au n° 26. Verrou avant réactivation, dialogue retiré. Examiner `AK11-sortie-retour-B.png` et `AK11-sortie-onglet-gele.png`. |
| Lecture, téléchargement et écriture directs avec l’ancienne session | Les trois routes répondaient 200, même pour la mise à jour du taux à valeur identique. Les captures du sélecteur ne montrent pas le contenu du PDF. | N° 27 à 29, trois 401 `TOKEN_REVOKED`. N° 30, autre session du même compte à 200. |
| PDF en vol, changement d’auteur, retour du gestionnaire | Le fichier était préparé avant la sortie. L’essai ne démontre pas à lui seul un téléchargement intempestif sur R09. | Le 200 du n° 19 est admis avant la sortie puis retenu dans le banc. Aucun téléchargement dans la nouvelle session. Le gestionnaire reconnecté retrouve le reçu après autorisation. |
| Retour, avance et restauration | Certaines navigations repassaient déjà par la connexion. | Aucun écran privé restauré. Profil Chrome persistant fermé et rouvert sur la route protégée. Voir `AK11-changement-profil-restaure.png`. |
| Perte du réseau à la sortie | Deux onglets non verrouillés ensemble et aucune précision sur la révocation. | N° 46 sans réponse. Les deux onglets sont verrouillés, l’avertissement reste explicite. La reconnexion réseau n’ouvre pas la session. Voir `AK11-hors-ligne-avertissement.png`. |
| Copie d’onglet non persistant | L’essai complémentaire sans `jti` a révélé un défaut du premier correctif dans trois tests client. | Deux fenêtres ouvertes avec copie de `sessionStorage`, l’une avec une session récente, l’autre avec le format R09. N° 57 et 68, sorties à 200. Aucune requête de la copie pour se verrouiller. Images `AK11-onglet-R09-verrouille.png` et `AK11-onglet-R10-verrouille.png`. |

La transaction de référence avant est `QA-261220-6B23`. Après correction, la création de `QA-261220-6912` puis le paiement du n° 8 produisent un reçu `RCPT-C728DD-000001`. La caisse Alpha passe de 50 000 000 à 49 995 000 FCFA et le partenaire de 2 500 000 à 2 495 000 FCFA. Le journal passe de 4 à 10 lignes. Les consultations, sorties et reconnexions le laissent à 10 lignes avec un seul reçu.

## AK-12 · Saisie et expiration

| Cas | Avant ou point de comparaison | Après et preuve |
| --- | --- | --- |
| Expiration avant validation du change | À 30 s, l’API refuse le profil puis un envoi déclenché par clic, n° 13 et 14, avec `TOKEN_INVALID`. Le formulaire persiste sans reprise guidée. | N° 13, vrai 401 `TOKEN_EXPIRED`. Écran de connexion unique. Quatre écritures d’ouverture inchangées. L’écart avant sur le contrôle combiné vient du POST émis, sans création en base. |
| Même auteur et même adhésion active | Aucun guidage sur R09. | Le partenaire resélectionne Alpha, choisit son brouillon puis confirme la reprise. Seuls 82 000 et GNF sont repris. Il ressaisit le bénéficiaire. Voir `AK12-reprise-proposition.png` et `AK12-reprise-saisie-restauree.png`. |
| Changement de tarif | Première confirmation à 5 000 FCFA pour 82 000 GNF. Le gestionnaire modifie le cours au n° 12. | Le taux relu donne 80 000 GNF pour 5 000 FCFA et un débit de 5 125 FCFA. L’opérateur donne un nouvel accord. Voir `AK12-reprise-nouvel-accord.png`. |
| Réponse perdue puis expiration | Ce parcours dépasse le blocage de reprise initial. | N° 19, unique POST de création. Le serveur répond 201 après commit, la réponse est coupée. Retour du taux à 82 000 au n° 20. À 35 s, n° 21, vrai 401. Le repère R08 subsiste sans proposition de brouillon. |
| Vérification indisponible puis retour en ligne | La régression R08 contrôle aussi la perte d’une demande avant réception. | Lecture n° 29 interrompue. Le repère reste présent. Aucun renvoi au retour du réseau. Lecture n° 30 à 200 sur la même clé, même référence, taux de 80 000 et débit de 5 125 FCFA. |
| Expiration pendant la confirmation avec PIN | Contrôle additionnel après paiement. | N° 34, paiement à 200. À 25 s, n° 42, vrai 401. Le dialogue disparaît. Après reconnexion il faut le rouvrir, le PIN est vide. |
| PIN incorrect puis correct | Le premier correctif affichait encore un message anglais. Le serveur distinguait déjà un refus de PIN d’une expiration. | N° 50, vrai 401 `INVALID_TRANSACTION_PIN`, erreur française et champ vidé. N° 51, 200 sans reconnexion. Une seule inversion. |
| Autre auteur, autre société, adhésion suspendue | Trois variantes isolées avec expiration simulée sur lecture du taux. | N° 59, 71 et 88, 401 injectés. Aucun contenu de l’ancien contexte. N° 98, vrai 403 `COMPANY_ACCESS_DENIED` pour Alpha, Bêta reste accessible. |
| Deux 401 simultanés et ancien 401 tardif | Défaut ciblé du cycle de vie client. | Vitest avec réponses contrôlées, une seule sortie et nouvelle session préservée. L’intégration distincte à 3 s utilise une vraie échéance serveur avec lecture et dépôt concurrents. |
| 404 et clôture | La régression R08 conserve l’incertitude. R08.1 introduit la clôture explicite. | `regressions/regression-R09/recette.json` vérifie le refus de la demande tardive après clôture. Un GET infructueux ne vaut jamais abandon. |

| Relevé après correction | Caisse Alpha en FCFA | Partenaire en FCFA | Lignes cumulées | Reçus |
| --- | ---: | ---: | ---: | ---: |
| Ouverture puis expiration avant envoi | 50 000 000 | 2 500 000 | 4 | 0 |
| Réponse perdue puis rapprochement | 50 000 000 | 2 494 875 | 6 | 0 |
| Paiement, expiration puis refus du PIN | 49 994 875 | 2 494 875 | 10 | 1 |
| Validation finale et contrôle des droits | 50 000 000 | 2 500 000 | 16 | 1 |

Le même code `QA-261220-D610` désigne l’opération jusqu’à sa contrepassation. Le reçu unique est `RCPT-94BC39-000001`. Les 82 000 GNF sont la valeur de saisie. Le débit comptabilisé du partenaire et le montant de caisse sont en FCFA. Les écritures n’ont pas été additionnées entre devises.

## AK-13 · Reçu, confirmation et contrepassation

| Cas | Avant sur R09 | Après et preuve |
| --- | --- | --- |
| Recherche et fiche, clair et sombre, 390, 768, 1 366 et 1 440 px | Sur 16 combinaisons, 16 séries de contraste et 16 explications de conséquence échouent. Le reçu était déjà lisible. Le bouton de contrepassation descend à 2,3598 pour 1. | 16 combinaisons conformes. Minimum du texte de 4,7640 pour 1, focus de 4,9644 pour 1. Les 2 128 mesures avant et après sont dans `AK13/contrastes.csv`. |
| Contexte, clavier, annulation | Explication des conséquences incomplète. | Société, code, partenaire, bénéficiaire, montant, devise et conséquences lisibles. Libellés sur deux lignes au plus. Échap et annulation ramènent le focus. Les deux relevés après fermeture restent identiques au paiement. |
| Paiement, deux PDF et inversion | Sur `QA-261220-E398`, les mouvements de référence étaient corrects. | N° 5 et 13, création 201 et paiement 200. N° 14 et 18, deux lectures 200 du même PDF. N° 19, une contrepassation 200. QR vérifié séparément, 200 puis 404. Voir [les mesures et soldes](AK13/decisions-ak13.md). |

La transaction `QA-261220-AB49` garde une trace unique du reçu `RCPT-2519B3-000001`. La caisse Alpha et le partenaire retrouvent 50 000 000 et 2 500 000 FCFA après l’inversion de 5 000 FCFA. Le journal passe de 4 à 6 puis 10 et 16 lignes. Dans les trois campagnes R10-A, Bêta reste à 50 000 000 FCFA et le compte correspondant à 0 GNF.

## Lecture des preuves

Les captures de chaque ticket sont dans `AK11`, `AK12` ou `AK13`, sous `avant` et `apres` à côté du `recette.json` de la campagne. Les JSON conservent les contrôles, événements expurgés et relevés de la base. Une réponse absente dans le navigateur ne préjuge pas d’un échec serveur. Le numéro d’événement est propre à chaque campagne et indique l’ordre d’observation de la requête. Un téléchargement retardé peut se terminer après une requête numérotée plus loin.
