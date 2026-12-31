# R11 · Sessions et confirmation du départ

## Verdict

**Les deux 401 historiques sur `/auth/me` restent non déterminés.** Le signalement de R10-B.1 donne le nombre de réponses et la route, sans horaire individuel, code métier, onglet, identité de session ou chronologie d’actions pour ces deux requêtes. L’intervalle du 20 décembre de 16 h 21 min 33,567 s à 16 h 21 min 35,396 s UTC décrit huit 429. On ne peut pas le réutiliser comme horodatage des 401. Le libellé anonyme d’un limiteur placé avant le contrôle d’identité n’établit pas qu’une session a disparu.

La régression locale n’a reproduit aucun 401 spontané. La connexion, la restauration sur document neuf, le rechargement, le partage d’une session entre deux onglets et leur verrouillage après déconnexion ont été exercés sur les deux versions. Aucune modification de l’authentification ou des quotas.

**Le dernier gestionnaire est informé de la nécessité d’une reprise avant son retour.** Le cas de cogestion conserve le texte de retour ordinaire. La date estimée en heure de Bamako, les 60 jours, la protection du dossier pendant son examen, la conservation des soldes et le bouton de gel restent affichés. Le contrôle s’appuie sur `lastManager` retourné par le serveur. Les données de confirmation et les règles de départ sont inchangées.

## Reproduction et comparaison

| Contrôle | Témoin `6faaf997` | Recette finale `ef3a5491` |
| --- | --- | --- |
| Compte fictif et session persistante | Connexion et restauration réussies | Même résultat |
| Démarrage sans session | Redirection vers la connexion sans tentative de profil | Même résultat |
| Appel volontaire sans porteur sur `GET /auth/me` | 401 serveur, `AUTH_HEADER_INVALID` | Même résultat |
| Deux onglets de la même origine | A et B lisent le profil. La déconnexion sur B ferme aussi la vue de A | Même résultat |
| Session de test de quatre secondes | Première lecture 200 puis 401 serveur, `TOKEN_EXPIRED` | Même résultat |
| 401 simulé en restauration | Retour à la connexion, une seule requête observée | Même résultat |
| Confirmation du gestionnaire avec cogestionnaire chez Bêta | Message ordinaire correct | Message ordinaire conservé |
| Confirmation du dernier gestionnaire chez Alpha | Message ordinaire ambigu malgré le gel | Reprise préalable par un dirigeant puis demande au gestionnaire en poste |
| Tests de composant | 11/12 | 12/12 sur la copie corrigée |
| Contrôles Chrome | 16/17, unique écart de texte | 17/17 |
| Événements API et sondes | 35 | 35 |

Les dix tests existants de `PersonalSettings.test.tsx` sont conservés. Deux cas supplémentaires distinguent le départ ordinaire d’un cogestionnaire et celui du dernier gestionnaire. Les passages Vitest ciblés et l’essai Chrome intermédiaire ne s’ajoutent pas au total de la campagne finale.

La première mise au point du pilote attendait le tableau de bord après ouverture directe des paramètres avec une session absente. Le lien de retour avait correctement redirigé le compte vers Mes entreprises après connexion. La sonde définitive vérifie d’abord la redirection sans session puis ouvre explicitement la page de connexion pour contrôler le parcours vers le tableau de bord. Le passage interrompu est exclu du décompte.

## Sources et limites

- `sources.json` identifie le signalement R10-B.1 et projette les lignes utiles des anciennes sondes et des campagnes Chrome de R10-C.1. Ces anciennes mesures d’essai restent distinctes de la console d’origine. Les deux passages API R10-B.1 comprennent chacun un test sans porteur et un test de session expirée. La phase de charge commune R10-B.1 ajoute 94 refus sans porteur après correction des quotas. Les sept réponses serveur du sous-ensemble historique R10-C.1 se répartissent entre trois révocations, trois expirations et un refus de PIN. Sept autres 401 y étaient simulés. Les codes retournés sur d’autres routes ne permettent pas d’attribuer les deux signalements.
- `backend/middlewares/verifyToken.js` distingue l’absence d’en-tête, l’expiration et la révocation. `frontend/src/features/auth/hooks.ts` conditionne la consultation du profil à une session. `frontend/src/features/auth/store.ts` distingue le stockage du navigateur des sessions propres à un onglet et du verrou local.
- Chaque passage démarre un build local, une réplique jetable MongoDB et une API de test. Les adresses techniques restent sur la boucle locale. Les ressources externes sont bloquées. A et B sont deux onglets d’une même session persistante. C ouvre une autre session pour le cas simulé. La sonde sans porteur est une requête explicite émise depuis la page. La sonde d’expiration utilise une connexion API distincte avec la durée de test du serveur, puis deux lectures du profil avec la même session. Elle n’enregistre ni porteur, ni corps de réponse. Le 401 de C est injecté au niveau du navigateur. La vérification du non-renvoi de cette lecture comprend une attente de 1,3 seconde après le retour à la connexion.
- `requetes.csv` et `refus401.csv` associent numéro d’ordre, début et fin le cas échéant, passage, action, onglet et origine. Les heures sont en UTC sur le poste local. Les prévols CORS et les ressources statiques sont exclus. Les étapes financières n’utilisent aucune intention dans ce parcours. Les confirmations sont ouvertes puis annulées. La recette historique couvre les commandes de départ effectivement validées.
- `soldes.csv` et `ecritures.csv` reprennent les trois relevés de chaque passage. Chacune des deux sociétés a été alimentée de 50 000 000 FCFA avant le premier relevé. Les deux lignes d’ouverture, le mouvement de caisse, les soldes nuls des gestionnaires et leurs accès sont identiques aux trois relevés. Aucun ordre, aucun reçu et aucune nouvelle incidence comptable. Les relevés successifs ne sont pas des mouvements supplémentaires.
- Pour de futurs signalements, relever un identifiant de corrélation non sensible commun au client et au serveur, la route, le code de refus, l’action et l’horodatage UTC. Ne pas conserver de secret ni le contenu de la requête.

Exécutions Chrome `session-f7f84f1ba8104edeb56e82b1d9cc7704` et `session-504f71b8b79e47238da0d3f4d34834be`. Le vérificateur `python -B -X utf8 verifier.py` recalcule le diagnostic et les tableaux sans service externe.
