# AK-11 et AK-12 · Fin de session et saisie interrompue

## Ce qui change

Sur R09, « Se déconnecter » effaçait l’état de l’onglet courant. Les requêtes d’un autre onglet pouvaient encore joindre le jeton conservé dans sa mémoire. Sur R10-A, les deux déclencheurs de déconnexion lancent `POST /auth/logout` avec la session courante puis verrouillent immédiatement l’interface, sans attendre le réseau. Les données d’entreprise, les requêtes et mutations en cache et la fiche privée sont retirées. L’interface revient à `/login`, sans reprendre un code de transaction ou une recherche dans le lien.

Un succès HTTP confirmé, une session déjà révoquée ou déjà expirée permettent de signaler la fin de session. Sur échec ou absence de réponse, le navigateur reste verrouillé. Le message précise que la déconnexion du serveur reste à confirmer. Il n’y a pas de conservation d’une copie du jeton pour une révocation ultérieure automatique. Hors ligne, les requêtes acceptées avant la coupure peuvent donc encore être traitées et le serveur peut encore reconnaître la session jusqu’à son expiration ou sa révocation effective.

## Onglets et réponses tardives

- Le choix préexistant de connexion persistante ou limitée à l’onglet est conservé. La session propre à un onglet prend priorité sur la session persistante, avec sa propre sélection de société. Le verrou d’onglet évite d’adopter silencieusement une nouvelle session d’un autre opérateur après la sortie. Le remplacement d’une session persistante verrouille les onglets de l’ancienne identité sans supprimer le nouveau jeton.
- Le navigateur réévalue la session lors des événements de stockage, de focus, de changement de visibilité et de restauration. Pour une copie d’onglet non persistant, l’avis de fin de session utilise l’identifiant aléatoire `jti` et la date d’expiration. Si un ancien jeton R09 ne contient pas de `jti`, seule son empreinte SHA-256 accompagnée de l’échéance est publiée. Le repère n’est pas utilisable comme jeton. Il est nettoyé à l’initialisation après échéance. Avant abandon de la page, l’affichage est masqué. Une restauration depuis le cache de navigation exige une nouvelle lecture de la session.
- Les en-têtes HTTP sont associés à la session au départ de chaque requête. Une réponse qui appartient à une ancienne session est écartée, y compris une erreur d’expiration. Une réponse tardive de déconnexion ne peut pas modifier le message d’un autre verrou. Les actions financières conservent les contrôles de sélection et la désactivation de la répétition automatique.
- La version R10-A vérifie le repère des anciennes sessions limitées à un onglet avant d’afficher les écrans privés ou d’autoriser une requête. Si Web Crypto est indisponible, ces anciennes sessions se verrouillent. Un calcul en retard ne peut pas déconnecter une session qui l’a remplacée. Deux jetons R09 strictement identiques constituent une même identité de session. Un onglet exécutant encore l’ancien code R09 doit être rechargé pour observer ces marqueurs. Toutes les instances du serveur doivent appliquer la révocation. Le contrôle de date dans le navigateur dépend de l’horloge locale et n’accorde aucun droit.

## Expiration et reprise

La date d’expiration permet d’arrêter la saisie même sans requête. Une réponse explicite `TOKEN_EXPIRED` termine aussi la session. Seule l’identité courante peut déclencher ce verrou. Un refus d’accès à l’opération, une erreur de PIN ou de mot de passe restent traités localement. L’absence de réponse ne prouve pas un refus financier. Les repères privés minimaux R08 et les décisions de clôture R08.1 sont conservés.

Pour une création classique non envoyée, seuls le montant et la devise de saisie peuvent être proposés à la reprise. Ils restent dans la mémoire du même onglet avec l’identité de l’auteur, de la société et de l’adhésion. Fermer ou recharger cet onglet perd le brouillon. Aucun bénéficiaire, commentaire ou PIN n’est repris. Aucune intention en cours, même invalide, ne peut devenir un brouillon.

La reconnexion vérifie le compte et les adhésions. L’utilisateur sélectionne de nouveau son entreprise, si nécessaire. L’accès à « Retrouver mon brouillon » suppose la même adhésion active de partenaire. Un autre compte, une autre entreprise ou une autre adhésion excluent la proposition. La confirmation « Reprendre la saisie » exige un tarif disponible et recontrôle l’absence d’intention existante. L’utilisateur ressaisit le bénéficiaire et confirme explicitement les conditions tarifaires courantes. Si un envoi a eu lieu, la reprise R08 par statut garde la priorité. Un rechargement conserve alors le repère de rapprochement.

## Validation ciblée

Le test `frontend/src/features/auth/session.test.tsx` exerce l’interface React avec un adaptateur HTTP de test, un jeton fictif pour l’horloge et des réponses contrôlées. Les contrôles de stockage et de navigation y sont simulés. Les campagnes Chrome et les essais de la réplique MongoDB complètent cette démonstration.

La première exécution du test de reprise après correction comptait deux lectures GET qui simulent l’expiration comme si elles étaient des créations. Le banc distingue désormais méthode et chemin et exige exactement ces deux lectures, sans envoi supplémentaire. Aucun test de référence R09 n’a été supprimé ou affaibli. L’affectation initiale superflue dans le contrôle de déconnexion a été retirée après le premier passage ESLint.

À banc identique, 13 des 20 tests échouent sur les sources R09 dans une copie isolée et 20 sur 20 réussissent sur R10-A. Les journaux `session-avant-verifie.log` et `session-apres.log` donnent les résultats comparables. `session-vert.log` porte son nom de travail initial et documente la tentative intermédiaire avec l’erreur de comptage. `lint-apres.log` confirme la vérification ciblée sans erreur.

## Cas de transition des JWT antérieurs sans jti

Le complément ajoute quatre contrôles à la suite de vingt tests. Le premier client R10-A sans prise en charge des empreintes présente trois échecs sur vingt-quatre dans `legacy-rouge.log`. Le quatrième contrôle, qui couvre le remplacement de session, réussissait déjà. Le résultat final de `legacy-apres.log` est de 24 réussites sur 24. Les essais vérifient l’avis de fermeture hors ligne sans copie du jeton, le verrouillage des copies sans toucher à la session persistante distincte, la vérification au démarrage avant toute requête et la préservation d’un nouvel utilisateur pendant le calcul asynchrone. Ces quatre essais utilisent un stockage de test, des jetons fictifs et Web Crypto. Les deux premières séries de vingt tests restent conservées dans le dossier de preuves.
