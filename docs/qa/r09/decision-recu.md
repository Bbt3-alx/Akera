# AK-10 · Retrouver la preuve d’un paiement classique

## Choix

Sur R08, l’interface affichait le PDF renvoyé par le paiement ou sa reprise. Une fois ce résultat perdu au rechargement, la consultation de la transaction ne suffisait plus à retrouver le document. La recette de référence ne relève qu’un téléchargement malgré les trois tentatives de récupération.

La recherche par code et la fiche par identifiant réutilisent les permissions de lecture de la transaction. Le serveur renvoie les métadonnées autorisées du reçu existant pour une opération `completed`. Cette lecture ne rejoue aucun paiement, ne régénère aucun document et ne consomme aucun numéro. Le contenu privé du PDF reste sur la route de téléchargement. La fiche et le fichier utilisent `Cache-Control: private, no-store`.

Le gestionnaire, l’employé autorisé et le partenaire auteur accèdent au même document. Un autre partenaire et un autre contexte d’entreprise reçoivent 404. La cohérence de l’instantané est vérifiée avant diffusion. La lecture confronte les champs conservés à ceux de l’opération, vérifie l’empreinte quand elle existe et exige, sur la fiche, le code, le montant et la devise de l’entreprise. Une incohérence masque le lien, signale le problème et entraîne 409 sur un téléchargement incompatible après contrôle d’accès. Le numéro d’origine et les conditions du paiement proviennent des données historiques.

L’interface indique « Reçu du paiement initial ». Elle vérifie l’entreprise, l’identité de la transaction, la devise et le montant du reçu historique. Un changement d’entreprise, de fiche ou de contexte avant la fin d’un téléchargement empêche la remise du PDF dans la nouvelle vue. La consultation du partenaire n’active pas les commandes du gestionnaire.

## Vérification

- `companyAccess.mjs` couvre le contrôle d’accès, le contenu retourné, les octets, la lecture par identifiant et la corruption volontaire du montant et du code sur une base jetable.
- `TransactionActions.test.tsx` ajoute six cas. Ils contrôlent l’affichage du document sans signaler un nouveau paiement, la consultation par son propriétaire et les discordances de transaction, de montant, de devise et de société.
- Le paiement de `QA-261220-23A8` fournit `RCPT-357292-000001`. L’empreinte SHA-256 du PDF en base et des quatre téléchargements est `f4e1a6e6cb4220325dd3fabc8867c892a771f6a163326f470bf4dd6e5c61c5ea`. Les trois relectures suivent respectivement F5, la reconnexion avec recherche et l’ouverture depuis l’historique en vue mobile.
- La recette extrait le texte de la première copie et vérifie numéro, opération, bénéficiaire, montant de 5 125 FCFA et taux historique de 80 000. Elle rend la page du PDF avec Poppler puis décode réellement le QR avec jsQR. L’URL locale renvoie HTTP 200 et `valid=true`, puis 404 et `valid=false` après contrepassation. Le reçu original subsiste en base. L’interface de récupération est limitée aux opérations payées encore valides.
- Le vérificateur autonome compare les relevés et empreintes de cette exécution. Par précaution, les PDF, les jetons QR et les identifiants de session ne sont pas joints. Pour répéter le décodage, relancer la recette sur une base fictive neuve. Le contrôle de l’instantané n’est pas une signature du binaire PDF.

## Limite historique

Un document ancien incomplet n’est pas reconstruit à partir du prix courant. L’accès par un ancien lien prend en charge les champs réellement présents, après autorisation. Si le fichier manque ou si la correspondance ne peut pas être établie sur la fiche, une vérification des archives de l’entreprise est nécessaire. Aucun transfert, création de reçu ou paiement de substitution n’est engagé.
