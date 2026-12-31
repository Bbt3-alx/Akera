# AK-07 · Identification des partenaires

Les deux comptes fictifs portent le même nom « Awa Démo », utilisent le FCFA, appartiennent à Alpha Démo et disposent chacun de 2 495 000 FCFA. Avant correction, chacun s’affichait sous le même libellé. Le solde ne permettait donc pas de choisir.

## Décisions

- Chaque adhésion reçoit à la lecture une référence publique stable de la forme `PT-XXXX-XXXX-XXXX-XXXX`. Elle dérive des 64 premiers bits de SHA-256 appliqué à une chaîne préfixée propre à cet usage et à l’identifiant de l’adhésion. La référence est identique dans les sélecteurs, l’historique et le récapitulatif, y compris si le nom est modifié. Un compte dans une autre entreprise a sa propre référence. La solution couvre les anciens documents sans migration et sans modifier l’identifiant utilisé pour l’autorisation et les écritures.
- Une référence courte n’est ni une preuve d’identité ni une contrainte unique en base. Si deux comptes actifs portent une même référence, le formulaire de retrait bloque le choix et invite à faire vérifier le compte. Une référence manquante et un même libellé complet sont traités avec la même prudence.
- L’adhésion ne garantit ni nom commercial ni localisation ou téléphone utilisable. Son libellé associe le nom disponible, la référence publique et la devise dans le contexte de l’entreprise active. Les écrans n’affichent plus d’e-mail pour remplacer un nom absent. Les champs historiques de l’API restent compatibles avec les autres consommateurs.
- La recherche locale du formulaire accepte une référence ou un nom, sans tenir compte des accents, espaces et tirets. La sélection conserve son contrôle natif et le libellé complet est répété hors du menu, notamment sur téléphone. Rechercher ou changer de compte efface le PIN saisi.
- Au premier changement dans le formulaire, le choix est figé. Si le seul compte actif A laisse place à B après une actualisation des données, B n’est pas sélectionné automatiquement à sa place. Le contrôle atomique de rôle, de devise, d’activité de l’adhésion et de provision existant sur le serveur est maintenu. Son rejet commun ne permet pas de conclure seul à un manque de provision. Le message propose de recharger la liste pour retirer un compte suspendu.
- Deux attentes de tests de présentation changent pour remplacer le courriel par un nom prudent quand les informations manquent. Le test de message de refus couvre sa formulation plus précise. Les tests de sérialisation et de tableau de bord vérifient le nouveau champ. Les contrôles de reprise R08 sont conservés.

## Lecture des preuves

Les captures 01 et 02 comparent les choix au clavier. Les captures 03 à 05 montrent le nom long, la confirmation mobile et l’historique du retrait. Les captures 06 à 09 reprennent la même référence dans les transactions classiques. La capture 10 montre la suspension en cours de saisie. Les relevés MongoDB permettent de comparer le compte destinataire, les documents et le journal avant et après la demande.

Le compte QAother, second homonyme, reçoit une seule demande de 20 000 FCFA en attente. Le refus de création sur QApartner après suspension ne modifie ni la demande précédente, ni les soldes, ni le journal. Les deux transactions classiques en attente ont été créées avant le relevé initial pour contrôler le rapprochement des noms et des références dans les écrans de paiement. Aucun paiement n’est confirmé dans ce scénario.

## Limites des captures

Les captures utilisent un masque rose de confidentialité sur les contrôles de mot de passe, les courriels fictifs et les identifiants techniques. Lors de la confirmation mobile 04, ce masque recouvre aussi la ligne du montant à l’ancien emplacement du contrôle PIN. Le texte visible consigné dans `recette.json`, la capture 05 et le relevé MongoDB permettent de vérifier les 20 000 FCFA. Les essais mobiles sont réalisés dans Chrome redimensionné à 390 × 844 pixels.

Le navigateur bloque les requêtes en dehors des deux serveurs locaux de la recette. La console conserve des échecs de chargement de ressources et le refus HTTP 400 attendu après suspension. Le journal API et les exceptions JavaScript sont comptés séparément.
