# R10-C.1 · Gel et reprise d’entreprise

## Verdict

**Le départ du dernier gestionnaire gèle les opérations dans la même transaction MongoDB.** Le parcours de reprise fonctionne en laboratoire avec un mandat préalablement vérifié par simulation. L’effacement du profil est effectif sur les sociétés fictives arrivées à échéance. L’effacement hors laboratoire est bloqué. Aucune procédure d’habilitation réelle ni durée légale de conservation n’est déduite des essais.

| Action | Autorité et condition | Effet établi |
| --- | --- | --- |
| Quitter et geler | Dernier gestionnaire actif, depuis son compte, confirmation explicite | Départ, audit, passage à l’état inactif et génération du gel dans la même transaction. Aucun successeur désigné. |
| Consulter le résultat d’une intention antérieure | Auteur disposant toujours de son adhésion active et des droits de lecture d’origine | Lecture ciblée par son ancienne clé sur les trois GET `/intent`. Le départ et la suspension ferment aussi cette voie. |
| Déposer une demande | Compte vérifié titulaire d’un mandat recevable pour cette génération, strictement avant l’échéance | Dossier protégé dès l’enregistrement. Aucune ouverture d’accès. |
| Accepter la charge | Seul le responsable proposé, par sa session personnelle | Consentement daté. L’entreprise reste gelée. |
| Décider | Administrateur de plateforme habilité, distinct du demandeur et du responsable | Motif obligatoire. Accord du responsable et vérification explicite obligatoires pour approuver. |
| Supprimer le profil | Travailleur du laboratoire après le délai ou dernier refus tardif | Nouvelle vérification du motif, de la génération, de l’état, du nombre de gestionnaires et des dossiers dans la transaction. |

## Transitions et autorité

Le schéma `CompanyMembership` identifie une seule adhésion par compte et société. Plusieurs gestionnaires sont possibles. La référence `Company.manager` est historique après le départ. Les opérations autorisées dépendent de l’adhésion active dans la société. L’approbation d’une reprise renseigne la référence du mandataire choisi et crée une seule adhésion de gestionnaire avec solde nul, sans permission de paiement ajoutée.

~~~text
Active avec gestionnaire
  ├─ départ laissant un autre gestionnaire → active
  └─ dernier départ confirmé → inactive, génération G, échéance E = T + 60 × 24 h
      ├─ dépôt valable avant E → gel maintenu, dossier protégé
      │   ├─ décision en attente à E ou après → protection maintenue
      │   ├─ accord habilité et charge acceptée → active, G neutralisée
      │   ├─ refus avant E → même E, nouveau mandat corrigé possible
      │   └─ dernier refus à partir de E → suppression du profil en laboratoire
      └─ E atteinte sans demande protégée → suppression du profil en laboratoire
~~~

L’horloge métier du serveur détermine T et E en UTC. L’interface les affiche dans le fuseau de Bamako. Le départ et le gel partagent une référence de commande. Chaque dossier a ses propres dates de dépôt, de consentement et de décision. Un même acteur rejouant sa référence reçoit le résultat enregistré. La même référence avec un contenu différent échoue. Une simple visite et une demande de retour ordinaire ne protègent pas le profil.

## Concurrence et limites du laboratoire

Les services de commande écrivent un compteur technique sur la société au début de la transaction. Une commande concurrente et un départ se disputent donc le même document. Une transaction relancée par MongoDB contrôle à nouveau l’état. Une session Mongo sans transaction est refusée. Après le contrôle initial de la route, l’identité HTTP est confrontée à l’adhésion, son rôle et sa version. Les traitements directs des services financiers prennent également le verrou. Les lectures ne doivent jamais réactiver la société.

L’autorité temporelle est l’entrée de la commande authentifiée dans le service, après validation de sa forme. Une référence de mandat est requise. L’heure est fixée avant le premier accès asynchrone. Le service inscrit l’admission en cours avant de céder la main à MongoDB. Un travailleur ou une décision attend les soumissions déjà reçues puis relit la situation sous verrou. Seule la validation du mandat lié à la personne, au responsable et à cette génération peut enregistrer durablement le dossier. La réponse de succès suit la validation de la transaction. L’admission temporaire disparaît sur erreur et ne prolonge aucune échéance.

Les deux essais à E moins une milliseconde déclenchent la concurrence avant même que la transaction de dépôt puisse commencer. Deux travailleurs concurrents, ou le dernier refus et un travailleur, rencontrent ensuite un dossier protégé. Les redémarrages sont simulés par arrêt du contrôleur, déconnexion puis reconnexion du client MongoDB à la même réplique jetable. Les profils retirés restent absents. Les décisions et dossiers confirmés sont durables.

**Limite bloquante avant toute activation réelle.** La coordination des dépôts encore en vol s’applique au processus unique de laboratoire. La protection d’un dossier enregistré est persistante. Un arrêt brutal avant l’enregistrement ne constitue pas une réception confirmée. Avant d’autoriser plusieurs processus ou une ingestion externe différée, prévoir une admission durable commune avec horodatage autoritatif, vidage des admissions antérieures à E et essais d’arrêt entre réception et validation. Le produit ne dispose actuellement d’aucune activation de la suppression pour un tel déploiement.

## Périmètre financier et de conservation

| Objet | Traitement à l’échéance sur données fictives |
| --- | --- |
| `Company` | Suppression du document et de ses entrées d’index après archivage. Retrait du nom, du code opérationnel, de l’adresse, du contact, des modules, workflows et du pointeur de gestionnaire. |
| `CompanyBranding` | Retrait du document, de la couleur, du pied de page et du lien de logo. Aucune ressource externe n’est contactée. Le modèle ne contient pas de fichier joint local à effacer. |
| `CompanyFinanceArchive` | Conservation séparée sous l’identifiant d’origine des montants, de la devise, des positions en poids, des références historiques et des repères de numérotation des reçus. Aucun objet d’accès. |
| Adhésions, retours, groupes et invitations | Conservation des identités, soldes, dettes et états historiques nécessaires au rapprochement. Invitations encore en attente expirées. Aucun profil exploitable via `/auth/me` ni via une action de retour. |
| Ordres, paiements, litiges, mouvements, taux historiques, décisions d’intention, reçus et grand livre | Conservation par référence d’origine, sans écriture de règlement, débit, abandon, contrepassation, nouvelle émission ni réattribution. |
| Dossiers, attestations, décisions et audit | Identifiants techniques et événements conservés. Aucune pièce de mandat brute. L’événement de suppression indique une action du système reliée à l’auteur du gel. |
| Comptes personnels, autres entreprises | Aucun retrait en cascade. Les droits dans la seconde société restent actifs. |
| Session, caches et supports externes | Sélection périmée retirée à la détection, contrôles serveur à chaque nouvelle requête. Une vue déjà rendue peut attendre la relecture du profil. Aucun effacement à distance de sauvegardes, de fichiers téléchargés, de journaux tiers ou de copies hors ligne. |

Les services concernés couvrent les commandes de transfert, de caisse, de taux, d’invitation, d’opération de compte, de correspondant, de groupe et de paiement distant, les rapprochements, la présentation de l’entreprise et les écritures du grand livre. Une ancienne remise de correspondant sans PDF ne peut obtenir une émission nouvelle pendant le gel. La vérification existante d’un justificatif déjà émis reste distincte du téléchargement privé. Les outils historiques de maintenance et les accès directs à MongoDB ne sont pas des procédures autorisées de régularisation. Aucun traitement de maintenance n’a été exécuté.

## Procédure de reprise et conditions de mise en service

1. Le dirigeant obtient une attestation d’habilitation par la procédure de vérification indépendante. Dans les tests, le module `integration/support/companyLifecycleLab.mjs` simule uniquement cette préparation et les habilitations de plateforme. Aucun endpoint public ne les délivre. Le nom, le code, l’adresse électronique ou la fonction passée ne suffisent pas.
2. Le dirigeant connecté dépose le mandat disponible dans son espace personnel. Il retrouve la date et l’état du dossier, y compris après l’échéance. Un refus avant E nécessite un mandat corrigé et vérifié à nouveau.
3. Le responsable proposé confirme personnellement la prise de charge. L’administrateur examine le mandat et le consentement, motive sa décision et vérifie le responsable. Les conflits de représentation doivent être arbitrés avant l’approbation. Une adhésion préexistante du responsable bloque l’attribution automatique. Le dossier reste protégé tant qu’il n’est pas tranché.
4. Un accord rend la société active et neutralise l’échéance dans la transaction. Il ne confère aucun accès supplémentaire au demandeur. Une tâche de l’ancienne génération, même après un second gel, ne peut retirer le nouveau profil.
5. Avant tout usage réel, faire valider l’autorité de plateforme, les vérificateurs, les justificatifs, l’opposition de mandats, le traitement des anciens membres et des ordres litigieux, la protection des archives et la conservation des pièces et contacts. Inventorier les références externes, sauvegardes, scripts historiques et caches avant tout effacement réel. Contrôler aussi la préparation des index et la reprise sur incident. Aucune migration irréversible ni planification active dans ce lot.

Le traitement des profils n’est autorisé que pour le client MongoDB connecté à la réplique locale créée par `MongoMemoryReplSet` et explicitement inscrite par le banc sous `NODE_ENV=test`. Il n’y a ni minuterie de production ni index TTL décidant d’une suppression. En laboratoire, arrêter puis relancer la sélection des échéances suffit à reprendre un balayage. Les sélections et les décisions en concurrence sont testées.

## Lecture des preuves

Le constat initial et le contrôle après correction isolent le service de dépôt appelé directement sur une société inactive fictive. Le premier appel a créé deux lignes pour 1 000 FCFA et le profil demeurait sélectionnable. Le contrôle corrigé retourne `COMPANY_ACCESS_DENIED` sans écriture. Un gel motivé par le dernier départ donne `COMPANY_FROZEN` aux membres encore actifs. Le script `sonde.mjs` s’exécute depuis la racine d’une copie locale avec `node --input-type=module` sur son entrée standard. Ces sondes sont des mesures de mise au point et ne s’ajoutent pas aux tests finaux.

Les anciennes unités Jest simulent désormais la transaction et son verrou. Les assertions de rapprochement et de mise à jour du taux tiennent compte du passage de la session MongoDB et du tableau exigé pour créer une ligne dans la transaction. La vérification du contrôleur du taux vérifie que mise à jour et verrou partagent la même session. Les deux anciennes préparations MongoDB de grand livre et de groupe créent maintenant un vrai profil fictif à la place d’un identifiant isolé. Les cas historiques sont maintenus. Les 221 résultats Jest ciblés, dont la reprise après une attente de cinq secondes liée au montage du contrôleur du taux, ne sont pas additionnés à la campagne complète.

Les douze tests MongoDB du cycle produisent quatorze observations distinctes. Une observation de concurrence détaille séparément les soldes avant la course, après le premier résultat et après une demande tardive. Les essais instrumentent les routes réelles et, pour les frontières temporelles, l’entrée des services. Des empreintes permettent de comparer journaux, opérations et reçus sans publier de justificatif brut. La révocation de l’attestation de test, la définition des rôles de plateforme et l’horloge sont simulées.

Le parcours Chrome part de `/settings/companies`. La gestionnaire annule puis confirme le dernier départ. Un partenaire déjà connecté confirme une opération préparée avant le gel. L’envoi reçoit un 403 et le rapprochement technique antérieur par `GET /transactions/intent`, déclenché dans le navigateur, reçoit un 200. La personne mandatée dépose à J+59 et consulte à J+61. L’accès administratif lui est refusé. Le responsable accepte sa charge et un administrateur distinct confirme ensuite. Les réponses serveur sont réelles. Aucun courriel envoyé. Aucun appel au service externe de police n’est autorisé.

Chrome automatisé sur ordinateur utilise les fenêtres de 390 et 1 366 pixels, sans téléphone physique. Le scénario de reprise contrôle l’avertissement, la restitution de la liste après annulation, les pages de dépôt et d’administration, la décision et les résultats visibles. Il vérifie les titres, le contenu, les erreurs JavaScript et le débordement horizontal. Le navigateur intégré dédié était indisponible, motif technique `Browser plugin not available`. Le pilote utilise Playwright local, `getByRole`, `route.fetch`, `screenshot` et des captures avec masquage. Les simulations visuelles de la maquette sont remplacées par les confirmations réelles. Les préférences et la matrice de thèmes sont traitées par le banc d’interface séparé.

La campagne Chrome `gel-fefd67f3fe9c44ff81696ac8eb22f030` sur `805c03eab2c1cd46de88bd6f0fc68a332547e82f` comporte 19 contrôles, 12 captures, sept relevés et 42 appels. L’ordre fictif `QA-261221-E268` reste en attente avec 119 000 FCFA au solde du partenaire. Chaque caisse reste à 50 000 000 FCFA. Les seules réponses de refus sont celles d’une écriture de partenaire après gel et de la lecture administrative non autorisée. La campagne MongoDB `bb77b4e2-501f-44b4-bdc8-b5ae8ce2f828` a ses propres identités et soldes. Les CSV sont recalculés par `python -B -X utf8 verifier.py` dans le dossier de preuves.
