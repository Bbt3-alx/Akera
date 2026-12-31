# Paramètres de l’entreprise · choix d’interface et vérifications

## Ce qui a changé

Les paramètres d’entreprise sont réservés au gestionnaire actif de la société sélectionnée. Le sélecteur et les pages historiques restent accessibles selon leurs règles existantes. Les lectures se limitent à l’onglet visible et aux détails explicitement demandés. Les écrans emploient le dialogue natif partagé, les couleurs et les contrôles du shell Akera, la typographie Inter et les icônes déjà présentes dans le projet.

| Section | Action | Contrôles et limites |
| --- | --- | --- |
| `/settings/members` | Chercher par nom ou repère, filtrer par rôle et état, paginer par 15, consulter une fiche | Seule la liste de l’entreprise est demandée. La recherche ignore accents et casse. Un avertissement dédié au dernier payeur et une liste de groupes à régulariser sont issus du serveur. Les demandes de retour en attente passent en tête des départs. |
| Fiche membre | Suspendre, réactiver, examiner une demande de retour | Une seule surface latérale présente successivement la fiche et la confirmation. Le bouton Annuler remet la fiche. La cible est l’identifiant d’adhésion et sa version. Un changement de rôle, de demande ou de groupes à risque bloque une confirmation périmée. Aucune lecture de solde. |
| Membres ou Invitations | Inviter un membre | Le formulaire s’ouvre avant la réponse de l’annuaire. L’adresse est saisissable immédiatement. Les champs devise et solde initial apparaissent uniquement pour un partenaire. La confirmation conserve la liste, la recherche, le filtre, la page et propose un lien facultatif. L’invitation et le transport du courriel restent distincts. |
| `/settings/invitations` | Révoquer une invitation en attente ou consulter une adhésion | Le lien enregistré et contrôlé par le serveur est revérifié avec l’annuaire. Un seul repère concordant de la même entreprise, avec rôle et état identiques, permet la consultation. Toute ambiguïté reste sans action ciblée. L’écran historique conserve sa présentation et sait lire l’état quitté. |
| `/settings/company` | Modifier le nom, l’adresse ou le contact | Le bouton de confirmation est désactivé sur saisie identique. Les conflits de nom et de contact sont présentés près des champs. Les valeurs restent saisies. L’activité et la devise sont consultables. L’avertissement Or et Mixte d’AK-14 est conservé. |
| `/settings/activity` | Lire et filtrer par action | La liste paginée s’appuie sur le journal autorisé. Le lien vers le journal complet préserve l’accès aux justificatifs existants. Le libellé d’une demande financière ne prouve aucun mouvement de fonds. |

## Continuité et résultat incertain

- L’annuaire et le profil sont contrôlés par société. Les clés de lecture de paramètres incluent la personne et l’adhésion qui consulte. Le panneau membre utilise un marqueur d’historique opaque. Les filtres, la recherche et la position de retour restent dans le cache de l’entreprise et de l’entrée de navigation, sans courriel ou nom dans l’URL.
- La sélection d’une autre entreprise démonte les surfaces et change les clés de lecture. Le cas différé ouvre l’invitation alors que l’annuaire Alpha attend. Il bascule sur Bêta et libère ensuite la réponse Alpha. La nouvelle liste reste vide, le formulaire indique Bêta sans l’ancienne saisie et aucun envoi n’a lieu.
- Les écritures passent par la garde de contexte d’Akera, sans reprise automatique. Un 429 conserve son échéance dans l’onglet pour l’adhésion concernée. Le contrôle du délai se fait aussi à la validation. Un résultat de changement de droits inconnu exige une nouvelle lecture.
- L’invitation conserve uniquement sa référence de commande dans le stockage de session pendant l’incertitude. La vérification manuelle cherche cette référence exacte dans les invitations de la société. Un destinataire identique ne suffit pas. En l’absence de correspondance certaine, seule une reprise volontaire avec la même référence est proposée. Le serveur contrôle l’identité du contenu avant de reconnaître un rejeu. Ce stockage local ne vaut jamais confirmation de succès.

## Essais de composants

Les passages ont été effectués sur la copie locale à partir du parent `8d14b925` pendant l’implémentation. Ils utilisent React, Vitest et jsdom avec des données et réponses HTTP simulées. Ils ne constituent ni une mesure de latence réelle ni une preuve d’écriture MongoDB. La campagne générale et les mesures Chrome sont séparées.

| Journal | Résultat | Interprétation |
| --- | --- | --- |
| `avant.log` | 0/5 | En l’absence d’écran Paramètres à la référence, le banc a monté l’écran historique `CompanyInvitationsPage` à la place de `CompanySettings`. Le premier bouton d’invitation, les lignes de membres et l’adresse de profil n’y existaient pas. Les échecs en amont attestent ces lacunes, sans permettre de déduire le comportement de commandes non disponibles. |
| `apres.log` | 5/5 | Mêmes cinq scénarios sur le premier écran implémenté. |
| `etendu.log` | 48/48 | Les 26 cas de paramètres incluent les cinq précédents. Les 15 cas de liaison invitation et les 7 cas historiques d’invitation sont rejoués sans modification. Ces passages ne s’additionnent pas à la campagne générale. |

Une erreur initiale de typage du champ facultatif du journal a été corrigée par un contrôle explicite du contenu. Le contrôle TypeScript sans émission et ESLint ciblé ont ensuite terminé avec le code 0. Pour relancer les trois fichiers depuis `frontend` avec les dépendances installées, exécuter `node node_modules/vitest/vitest.mjs run --maxWorkers=1 --reporter=verbose src/features/settings/CompanySettings.test.tsx src/features/invitations/pages/CompanyInvitationsPage.test.tsx src/features/invitations/pages/InvitationMember.test.tsx`.

Le script local `python -B -X utf8 verifier.py` recalcule la table des cas, les identifiants de passage dérivés des empreintes des journaux expurgés et leurs bilans. Le manifeste général permet de contrôler les autres fichiers de la livraison.
