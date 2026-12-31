# AK-20 · Complément de revue

Deux cas ont été identifiés sur la version intermédiaire 7ca18b7. Le changement se limite au navigateur. L’API reste seule décisionnaire de l’adhésion et des autorisations.

- Une invitation conservée en attente mais arrivée à échéance est absente de la boîte du destinataire. À l’échéance, la gestion indique « Expirée ». Elle enlève la proposition de répondre dans la boîte et explique comment révoquer l’invitation avant une nouvelle émission. Le changement de libellé dépend de l’horloge locale, sans modification automatique de la base et sans envoi. L’action reste visible uniquement pour le gestionnaire lorsque le serveur conserve un enregistrement en attente. Les statuts déjà clos restent inchangés.
- Un refus d’accès à une première invitation ne doit pas rester affiché lorsque le traitement opposé de la suivante réussit. L’acceptation remet à zéro le message de refus précédent et inversement.

Trois essais React avec Vitest et un adaptateur HTTP de test ont été ajoutés à la suite existante. Le premier avance une horloge simulée sur l’écran déjà ouvert et exige une seule lecture, sans commande. Les deux autres simulent une erreur 404 puis un succès sur une autre référence. Chacun vérifie les deux commandes envoyées et l’absence de l’ancienne alerte. Les sept cas donnent quatre succès et trois échecs avant correction puis sept succès après. Les quatre essais précédents sont conservés sans modification.

Les journaux et le CSV concernent uniquement la suite ciblée. Les trois cas supplémentaires sont inclus dans les résultats généraux. Cette vérification ne représente ni une nouvelle campagne Chrome ni une mesure de livraison réelle de courriel.
