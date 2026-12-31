# Transitions et sources d’autorité

L’accès à une société dépend de son état courant et de l’adhésion du compte authentifié. Les preuves financières restent rattachées à leurs identifiants d’origine. L’administration Akera et l’exercice d’un mandat de société ont des contrôles indépendants.

## Une adhésion par compte et entreprise

~~~mermaid
stateDiagram-v2
    [*] --> active : rattachement validé
    active --> suspended : gestionnaire, motif, alerte payeur
    suspended --> active : gestionnaire, motif et droits revus
    active --> left : départ volontaire confirmé
    suspended --> left : départ personnel
    left --> left : dépôt, annulation ou refus de retour
    left --> active : demande acceptée aux conditions consenties
~~~

| Élément | Autorité et effet |
| --- | --- |
| Compte et session | `verifyToken` et compte vérifié, puis contexte de société pour les opérations privées. `GET /auth/me` reste la vue d’accès. `GET /memberships/mine` expose séparément les propres liens et dossiers utiles, y compris en l’absence d’accès privé. |
| Société | `Company` porte le profil et l’état opérationnel. Plusieurs gestionnaires sont possibles. `Company.manager` peut rester une référence historique. Un départ avec cogestionnaire conserve la société active, sans transfert de titre. |
| Rôle et droits | `CompanyMembership` impose le couple compte et société. La cible est l’adhésion stable avec sa version. L’invitation, le nom, le rôle de plateforme et le groupe ne peuvent s’y substituer. Les états antérieurs `invited` et `revoked` restent distincts des départs volontaires. |
| Retour | `MembershipReturn` distingue dossier ouvert, retrait, refus et accord. Le membre accepte son rôle de base. Un gestionnaire parti revient uniquement comme employé avec son consentement. Les droits additionnels ou de paiement nécessitent une décision distincte. |
| Dernier payeur | Les pouvoirs de paiement de groupe sont retirés. Une modification du risque impose une nouvelle confirmation. Le défaut de payeur reste signalé aux gestionnaires habilités. Sans gestionnaire, le gel prévaut. Les paiements restent en attente jusqu’à une intervention autorisée, selon les règles normales du groupe. |
| Invitation | `CompanyInvitation` sépare son statut, son transport et la validité actuelle du lien. Une ancienne acceptation ne vaut ni nouvelle admission ni nouveau crédit. Une ancienne invitation en attente ne contourne pas le départ. |
| Comptabilité | La caisse, les soldes d’adhésion et de groupe, les intentions, ordres, mouvements, pièces et écritures restent attachés à leur contexte. Aucun recalcul du montant acquis, aucun règlement à la réouverture. |

## Dernier gestionnaire et reprise

~~~mermaid
flowchart TD
  A[Société active] -->|Dernier départ confirmé, instant T| G[Inactive, génération G, échéance E]
  G -->|Mandat recevable et dépôt avant E| P[Dossier protégé, gel maintenu]
  P -->|E atteinte, décision en attente| P
  P -->|Responsable consentant, arbitrage et accord habilité| A
  P -->|Dernier refus avant E| G
  G -->|E atteinte, aucun dossier protégé| V[Revalidation transactionnelle]
  P -->|Dernier refus à E ou après| V
  V -->|Réplique de test autorisée seulement| S[Profil retiré, références archivées]
  V -->|Garde non satisfaite| B[Aucun effacement]
~~~

Le serveur calcule E à T + 60 × 24 heures UTC. L’interface indique la date, l’heure et le fuseau de Bamako. Un dossier recevable déposé avant E reste protégé au-delà de E. À E exactement, le serveur refuse tout nouveau dépôt. Le refus avant E conserve l’échéance d’origine. Une demande de retour personnel ne crée aucune protection de reprise.

La reprise requiert un mandat préalablement vérifié lié à la personne, au responsable et à cette génération. La simple connaissance du code ou une ancienne fonction de gestionnaire ne suffit pas. Les mandats incompatibles et le cas d’un responsable déjà membre demandent arbitrage. Une approbation ne rétablit jamais l’ancien gestionnaire par défaut. Le responsable accepté reçoit une adhésion unique, sans ajout d’un mandat de paiement.

## Exécution concurrente

1. Les écritures concurrentes prennent un verrou par écriture sur le même document de société dans une transaction MongoDB. Après une relance de transaction, le service relit les pouvoirs, la version, la cible et l’état. Une session sans transaction ouverte est insuffisante.
2. Le dernier départ, l’état inactif, la génération de gel, l’audit et les alertes sont validés ensemble. Une commande antérieure déjà validée garde sa preuve. Une écriture devenue interdite échoue sans mouvement. La lecture d’un résultat antérieur est limitée à son auteur encore habilité.
3. L’identifiant de commande lie l’acteur et le contenu à l’effet enregistré. Le double clic ne crée pas de deuxième effet. Une réponse incertaine impose une vérification. Aucun renvoi automatique d’ordre financier.
4. L’admission d’une demande authentifiée de forme valide est datée avant la première attente asynchrone. Les travailleurs et le dernier refus attendent les dépôts déjà en cours dans ce processus. Après examen du mandat, seule la transaction enregistrée apporte une protection durable.
5. Chaque traitement d’échéance recontrôle état, motif, génération, échéance, absence de gestionnaire et de dossier protégé. Une ancienne tâche reste sans effet après reprise, y compris en présence d’un nouveau gel. Le traitement peut redémarrer après interruption.

**Limite de validation** — la coordination des admissions en vol est locale au processus. La durabilité de cette étape en cas d’arrêt brutal et la coordination entre plusieurs serveurs restent à établir avant tout usage réel. Le laboratoire ne planifie aucune tâche externe. L’inventaire détaillé du profil et la procédure de reprise figurent dans [gel/decisions.md](gel/decisions.md).
