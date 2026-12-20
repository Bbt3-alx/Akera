# Akera · Recette R10-A du 20 décembre 2026

**GO en recette locale pour AK-11, AK-12 et AK-13.** Les contrôles après correction n’ont révélé aucune lecture privée admise après révocation confirmée, aucune réémission automatique, aucune confusion de compte ou de société, aucune perte du repère d’intention et aucun double effet financier. La sortie hors ligne ne certifie jamais la révocation distante. Le périmètre s’arrête à R10-A. R10-B et R10-C restent en attente. Ce verdict ne vaut ni validation de R10 dans son ensemble ni autorisation de mise en production.

| Ticket | R09 reproduit | R10-A | Décision motivée |
| --- | ---: | ---: | --- |
| AK-11 | 22/31 | 39/39 | GO local. Après la sortie confirmée, la fiche, le PDF et l’écriture sont refusés. Une autre connexion du même gestionnaire garde son accès. |
| AK-12 | 9/12 | 60/60 | GO local. Trois expirations réelles, un envoi dont la réponse est perdue, une seule référence retrouvée, un PIN corrigé sans perdre la session. |
| AK-13 | 110/142 | 142/142 | GO local. Les 1 064 mesures après correction atteignent 4,5 pour 1. La seule contrepassation restaure les soldes et invalide le QR. |

R09 totalise 141 contrôles réussis sur 185 dans ces campagnes de diagnostic. Les 44 écarts comprennent plusieurs observations d’un même incident, notamment sur les différentes tailles d’écran. Les 241 contrôles finaux incluent huit contrôles supplémentaires sur les copies d’onglet et 48 étapes supplémentaires après le point de blocage de la reprise. Les 273 contrôles historiques sont comptés séparément.

## Point de départ et reprise

La branche `fix/financial-integrity` part de `8844b6e07bd46e26301d3f72bf447a4ac30e895c`, dont le parent est R08.1 `1b0fbd0f2fc80de42e2f19bb8282ff7920e0dca8`. Les décisions et les garanties antérieures ont été conservées. Le périmètre fonctionnel vient de `Akera-R10-Codex.md`, empreinte SHA-256 `2ad20b080724bb6822b83dfc8e1ab4866fc292b53691f4e370ca4194ae0e8d95`.

À la reprise, 20 fichiers suivis modifiés et six nouveaux fichiers contenaient déjà le socle de révocation, la gestion des sessions, le brouillon et les améliorations de la confirmation. Les 26 ont été examinés et sauvegardés avant reprise hors du dépôt dans `Akera-R10A-avant-reprise-20261220-133951.zip`, empreinte `316cbe49b4381275605f50a06fc374a8b6565a79f7126b011c6c5be8e2becfbf`. Les six nouveaux fichiers sont inclus dans les commits locaux. Aucun rétablissement global du dépôt.

La reprise a notamment couvert les réponses tardives, le contrôle des copies d’onglet sans identifiant de session récent, la traduction du refus de PIN et le banc des téléchargements protégés. Dix-neuf fichiers sont identiques octet par octet à la sauvegarde de travail. Sept ont été complétés. Le 27e fichier adapte le test de route de reçu. Les trois commits applicatifs sont `8a50d46` pour le serveur, `57a2ae6` pour la session et la saisie, puis `6f0b8cc` pour la confirmation, le reçu et le PIN. Les deux commits suivants ne portent que sur le dossier de recette. La relecture des captures précise les informations encore affichées dans le sélecteur R09, séparément des accès vérifiés par appel direct. Les identifiants complets et les arbres Git des correctifs sont dans `commits.json` de l’archive.

## Tests du dépôt

| Suite | R09 validée | R10-A réussis | Nouveaux cas | Trace finale |
| --- | ---: | ---: | ---: | --- |
| Backend Jest | 497 | 498 sur 498 | 1 | `tests/backend-final.log`, 79 suites |
| Frontend Vitest | 212 | 239 sur 239 | 27 | `tests/frontend.log`, 31 fichiers |
| Intégration MongoDB | 93 | 102 sur 102 | 9 | `tests/mongo.log` |
| Contrat | 1 | 1 sur 1 | 0 | `tests/contrat.log` |
| **Total** | **803** | **840 sur 840** | **37** | Les essais ciblés sont inclus dans ces totaux. |

Les 803 correspondent au bilan validé de R09. Les cas ciblés ont été exécutés avant et après et les suites complètes sur les sources corrigées. Aucun test de référence retiré. Les changements de banc et les essais intermédiaires sont expliqués dans [les décisions](decisions.md).

La compilation TypeScript et le build Vite aboutissent. Vite signale le fichier JavaScript principal de 823,47 kB après minification. ESLint ne relève aucune erreur et conserve un avertissement sur la dépendance de `useMemo` dans `ReconciliationPage.tsx` à la ligne 54, hors périmètre. Les journaux des tests signalent aussi la dépréciation de `url.parse()` et de l’option Mongoose `new`. Voir `tests/production.log` et `tests/eslint.log`.

## Recette financière et utilisateur

- Les quatre campagnes historiques Chrome ont réussi avec les mêmes scripts et les mêmes libellés de contrôle que R09. R07 compte 35 succès, R08 en compte 151, R09 en compte 61 et AK-07 en compte 26. Les 646 événements réseau, 59 relevés MongoDB et 125 captures correspondants sont distincts des nouvelles campagnes. [Le bilan détaillé](regressions/adaptations-regressions.md) retrace les opérations et les rejouements volontaires.
- Les six campagnes AK-11 à AK-13 réunissent 262 événements réseau, 29 relevés MongoDB et 114 captures. Les deux vérifications du QR par campagne AK-13 sont consignées séparément. Les fichiers `requetes.csv`, `soldes.csv`, `ecritures.csv` et `equilibre.csv` relient les phases réseau, les variations des comptes et les cumuls par société et devise. Les contrôles de caisse isolés de l’API sont dans `api/`.
- Chaque campagne utilise des données fictives et une base locale indépendante. Les 72 lignes d’écritures observées dans les six campagnes comprennent les financements initiaux. Sur les 58 groupes par relevé, entreprise et devise, le cumul des débits égale celui des crédits. Les consultations n’ajoutent aucune écriture. Les références et empreintes des reçus sont dans [les preuves consolidées](preuves.json).
- La [matrice](matrice.md) donne les observations avant et après, les numéros d’événement et les limites. Les captures montrent les parcours exercés automatiquement avec Chrome et Playwright. Les mesures portent sur des fenêtres redimensionnées. Aucun mobile physique ni panel d’utilisateurs humains.

## Portée de la décision

Les essais ont été conduits par étapes sur la copie de travail. Les régressions historiques et la campagne de contraste ont été exécutées au cours du lot, avant la fin des compléments sur les sessions anciennes et le message de PIN. Les contrôles spécifiques de ces compléments et les suites générales ont ensuite réussi. La recette ne constitue pas une campagne de charge, un test de bascule de cluster ou une validation sur parc réel.

La portée hors ligne, l’absence de persistance du brouillon, le comportement des anciens clients et les conditions de retour arrière sont explicités dans [les décisions](decisions.md). Les protections de clôture, d’approbation et de révocation doivent être homogènes avant toute exposition. Aucun push, merge, déploiement ou envoi externe.
