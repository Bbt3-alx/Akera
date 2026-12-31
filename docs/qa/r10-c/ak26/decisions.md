# AK-26 · Recette dans Chrome

Deux campagnes isolées utilisent chacune une base MongoDB jetable, des profils de navigateur distincts et des personnes fictives. Les codes d’entreprise QA et QB désignent Alpha et Bêta dans chaque campagne. Les deux personnes nommées Awa Démo ont des comptes différents. Les repères sont recalculés d’après l’adhésion cible. Aucun identifiant brut de compte ni secret de connexion n’est nécessaire au rapprochement hors ligne.

| Campagne | Révision | Résultats | Requêtes | Captures |
| --- | --- | ---: | ---: | ---: |
| `ak26-e1d3d8ed6281613e67af` | `9efb6e8` | 32/46 | 84 | 15 |
| `ak26-85a060d8f18344509c020ea92fb3426e` | `5f8776d` | 52/52 | 85 | 15 |

Les six contrôles supplémentaires deviennent possibles avec l’interface corrigée. Cinq portent sur l’absence de solde et de commande de retrait à l’intérieur des fiches ouvertes. Le sixième vérifie la reprise manuelle de la lecture après un 429. Les historiques AK-20 et AK-21 sont rejoués indépendamment.

## Scénario et données

1. Le gestionnaire crée une invitation de partenaire pour Alpha. La transmission simulée échoue. Le partenaire accepte depuis sa boîte dans un autre contexte Chrome. L’administrateur actualise la liste. Les invitations anciennes sans lien et avec lien vers Bêta restent à vérifier.
2. La commande « Voir le membre » est activée au clavier. L’employé homonyme, le partenaire et le même employé dans Bêta ont trois repères distincts. Le navigateur teste également la fermeture. Les deux profils sans rôle gestionnaire obtiennent un refus serveur réel. Aucun accès ciblé ne leur est donné par l’interface.
3. L’acceptation crédite un solde de départ de 120 000 FCFA. Le service de transaction crée ensuite un ordre fictif de 1 000 FCFA en attente. Ce sont des préparations explicites du scénario. Le nouveau solde est de 119 000 FCFA. Un marqueur de collecte au résultat inconnu est placé dans le stockage local du compte pour contrôler sa conservation, sans ordre de collecte associé.
4. Le compte est ouvert dans deux contextes. Un contexte passe hors connexion. La base de test met la seule adhésion de partenaire d’Alpha à l’état suspendu. Aucune API de suspension n’est créée ou appelée. Le gestionnaire relit la liste. Une nouvelle demande de lecture et une tentative d’administration sous le compte suspendu reçoivent 403. L’accès à Bêta reçoit 200.
5. Sur la session restée connectée, l’ouverture de Correspondants reçoit le refus du serveur et renvoie vers le sélecteur. L’autre session relit son profil à la reconnexion. L’utilisateur retrouve Bêta, sans donnée d’Alpha après retour arrière ni ouverture directe. Le test automatisé avec profil différé couvre également une réponse en cours lors du retrait d’accès.
6. Le gestionnaire rencontre successivement un 429 avec délai de deux secondes, un refus de rôle, une interruption réseau et un 401 d’expiration. Cette séquence est simulée au niveau de la lecture des invitations. Les reprises automatiques sont limitées à une nouvelle lecture après la panne de transport. Aucun renvoi d’écriture. Les réponses serveur réelles sont identifiées dans `requetes.csv` par la colonne de simulation vide.

Les cinq relevés de chaque passage distinguent la préparation, l’acceptation, la création de l’ordre, l’état suspendu et la fin. Après création, référence, soldes, six lignes comptables dans Alpha, deux dans Bêta, ordre et absence de reçu restent identiques dans les trois derniers relevés de la même campagne. Le passage avant donne `QA-261220-FDF9` et le passage corrigé `QA-261220-CE8E`. Les références ne se comparent pas d’une campagne à l’autre.

## Portée de la preuve

Les profils passent par `/login`, `/app/company/invitations`, `/app/invitations`, le tableau de bord et le sélecteur. Chrome local utilise `http://127.0.0.1:25831` et une API locale sur le port 25832. Les largeurs de 390, 1 366 et 1 440 px sont émulées. Le texte, les intitulés accessibles, le clavier, les débordements et les exceptions JavaScript sont contrôlés. Les rectangles de masquage retirent les adresses et champs de saisie de la preuve. Sur les captures pleine hauteur, la barre fixe peut recouvrir une partie de la liste au point de défilement. La fiche mobile reste lisible.

Les tentatives de chargement de polices externes ont été bloquées. Les messages de ressource et les refus attendus des requêtes figurent dans les relevés. Aucune exception d’application observée. Les écrans de contrôle et la galerie restent consultables hors connexion.

Un premier essai de mise au point avait laissé le sélecteur basculer immédiatement vers la société restante. Le correctif efface la sélection après le changement d’écran et affiche un avertissement. La recette finale exige le sélecteur sur les deux sessions. La fiche en lecture seule et les contrôles d’un état déjà suspendu sont validés. Il n’existe pas de procédure de suspension autorisée à certifier.
