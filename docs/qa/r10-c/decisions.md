# R10-C · Périmètre produit et accès des membres

## Point de départ

La branche locale `fix/financial-integrity` était propre à `9efb6e84ffe223a203b843a5776b13767577ced1`. Les huit ajouts depuis `d555f3b` sont documentaires. La copie isolée de référence a servi aux essais avant correction. Les nouveaux fichiers de tests ajoutés dans les répertoires de laboratoire ne remplacent aucun fichier suivi de cette référence.

Les 462 fichiers de R10-B et les 424 fichiers de R10-B.1 ont été comparés aux ZIP locaux, empreintes comprises, sans réécriture de leurs preuves. Les deux parcours de 50 pages et les 18 rapprochements de reçus réussissent. La sonde antérieure confirme les huit refus initiaux et les huit lectures admises après correction. Les réserves d’intégrité sur AK-15 sont levées. Les détails figurent dans `reference.json`. Les deux 401 de l’incident signalé en R10-B.1 restent d’origine indéterminée.

## AK-14 · Conserver la création, annoncer les limites de l’offre

Les objectifs évoqués dans le README, les routes historiques du serveur et la disponibilité dans l’interface ont des portées différentes. Le formulaire conserve les types reconnus par le service. Le profil Or permet l’administration et, selon les droits, la caisse. Les fonctions de négoce ne sont pas opérationnelles depuis le navigateur. Le profil Mixte conserve les deux flux de transfert déjà imposés par le serveur. Le choix d’un seul de ces flux n’avait aucun effet et a été retiré pour ce profil.

La sélection visible avant les champs, la confirmation, l’accueil et les liens directs indiquent les limites du service. La recette couvre la navigation au clavier, le contraste, les deux thèmes, quatre entreprises existantes et quatre créations. La [note AK-14](or/decisions.md) consigne les sources, le conflit 409 de contrôle et les limites des essais. Le lancement de l’offre reste hors de cette mission.

## AK-26 · Vérifier la relation avant de proposer une fiche

Le [tableau des droits et leurs sources](membres/decisions.md) et la [note sur la fiche](fiche/decisions.md) complètent cette décision.

1. La session identifie la personne qui consulte. Le serveur contrôle son adhésion active dans la société demandée. L’administration des invitations exige le rôle gestionnaire pour cette société. Ni l’employé ni le partenaire ne peuvent obtenir cette liste.
2. L’acceptation est historique. L’adhésion décrit les droits actuels. Un échec de transmission n’empêche pas le destinataire vérifié d’accepter depuis son compte. Une transmission au prestataire ne garantit pas la livraison.
3. Le serveur suit la relation enregistrée de l’invitation vers l’adhésion et de l’adhésion vers le compte. Il vérifie l’entreprise, le rôle, l’invitant, la cohérence de l’adresse, la date et le statut. Une adresse identique ne crée aucun rattachement. Un compte dont l’adresse a changé peut donc nécessiter une vérification. Une référence en double ne permet de choisir aucune des lignes.
4. La fiche expose l’entreprise, le nom, le repère propre à l’adhésion, le rôle, l’état et une description limitée aux droits établis. Aucun secret, solde ni identifiant de compte supplémentaire. Une acceptation sans lien exploitable porte « Adhésion à vérifier ». Le lien vers le journal autorisé reste général. Aucune migration ni identification par approximation.
5. Révoquer une invitation encore en attente reste une action distincte. Aucune commande de suppression, de retrait de fonds ou de suspension n’a été créée.

## Retrait d’accès déjà décidé sur le serveur

La recette prépare l’état `suspended` directement sur une seule adhésion dans MongoDB jetable. Elle ne constitue pas une suspension réalisée par le produit. Cette préparation permet de tester un accès qui vient de cesser, y compris quand le solde est non nul et qu’un ordre existe déjà.

- Un 403 explicite `COMPANY_ACCESS_DENIED` retire du profil en mémoire la seule entreprise de la requête d’origine. Une relecture du profil commencée auparavant est annulée. Un refus portant sur un rôle particulier laisse la session et les autres accès intacts. Une réponse tardive ne recrée pas le contexte fermé.
- L’accès à la vue exige une adhésion active dans le profil. Le passage par le sélecteur évite de basculer silencieusement vers la seule société restante. Le cache de société est nettoyé. La clé d’intention financière reste attachée à son contexte. La protection R10-A recharge toujours un document restauré depuis le cache arrière du navigateur.
- La vérification `/auth/me` sur une vue privée visible intervient toutes les 60 secondes tant que le profil est vérifiable et sans erreur. Ce choix technique borne le coût nominal du contrôle périodique à environ 15 lectures par fenêtre de 15 minutes et par onglet visible. Les retours à la vue suivent la fraîcheur normale du cache. Une perte de connexion signalée par le navigateur masque la vue, à l’exception de la caisse déjà ouverte pour un gestionnaire. Le solde et les résultats de dépôt sont alors masqués. Le formulaire permet encore de constater le refus local, d’effacer le PIN et de changer d’entreprise. La commande de déconnexion reste disponible hors ligne. Une nouvelle vérification est requise à la reconnexion. Un refus 429 conserve la reprise manuelle et son délai.
- Le serveur contrôle chaque nouvelle demande concernée. L’interface n’est pas informée en temps réel de toute modification en base. Délais du réseau, suspension du navigateur et échecs de lecture peuvent retarder sa détection. Un client coupé du réseau ne peut pas obtenir de preuve de l’état distant. Les données d’une vue démontée et non envoyées peuvent nécessiter une nouvelle saisie. Le test d’intention conserve un marqueur fictif, indépendamment des créations et reprises financières réelles des suites historiques.

## Décisions métier à prendre avant une suspension dans Akera

| Décision à documenter | Conséquence en attendant |
| --- | --- |
| Autorité habilitée, rôles concernés, contrôle de soi-même et protection du dernier gestionnaire | Aucune nouvelle permission ni commande de retrait. |
| Sort des soldes créditeurs ou débiteurs, responsabilités, devises et clôture éventuelle | Aucun transfert, débit, crédit ou solde remis à zéro au retrait d’un accès. |
| Traitement et suivi des opérations en attente, résultats incertains, contrepassations et justificatifs | Aucun abandon automatique. Définir qui peut vérifier et terminer une demande sans double écriture. |
| Motif, journal d’audit, confirmation, contrôle concurrent, notification et réactivation | Impossible de certifier une suspension, son annulation, un double clic ou un audit métier tant que l’action n’existe pas. |
| Régularisation des anciens liens ambigus et justificatifs acceptables | Consultation générale autorisée. Pas de rattachement par nom ou courriel. |

Ces limites motivent le verdict partiel d’AK-26. Aucun choix concernant la liquidation ou les opérations en cours n’est déduit de l’existence technique de l’état suspendu.

## Garanties conservées

Les décisions R09 sur le taux accepté et les reçus, R10-A sur la session et les contrepassations, R10-B sur l’historique et les invitations, R10-B.1 sur les budgets et la reprise après refus encadrent cette livraison. Les règles de création, l’idempotence, la clôture des intentions et le générateur de codes n’ont pas été modifiés. Le contrôle du taux de collecte puis la création restent deux demandes distinctes. La garantie atomique supplémentaire et les collisions de codes sont à traiter séparément.
