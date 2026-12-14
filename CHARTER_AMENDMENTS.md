# AMENDEMENTS À LA CHARTE — KJL AutoCAD Automation Studio

Ces textes **remplacent** les passages indiqués du Master Prompt. Tout le reste de la charte reste en vigueur.

---

## AMENDEMENT 1 — Remplace « PART II — SOURCE AUDIT AND MIGRATION » (sections 3 et 3-bis)

# PART II — SOURCES D'INSPIRATION (sans migration)

## 3. Dépôts de référence (lecture seule)

Dépôt d'inspiration pour le bridge et le plugin AutoCAD :

`C:\Users\jlass\PycharmProjects\KJ_Tools\kjl-pro-tools-2026_LY\kjl-pro-tools-2026 (46)`

Prototype d'interface (maquette) :

`kjl-autocad-automation-charter.zip`

Règles :

1. Ces sources sont en **lecture seule**. Ne jamais les modifier, les déplacer ni y écrire.
2. Tout le nouveau code est créé dans le dossier du projet :
   `C:\Users\jlass\PycharmProjects\KJ_Tools\kjl-pro-tools-2026_LY\workfolow_CAD&BIM_ultra_2026`
   (renommer ce dossier sans le `&` et sans la faute de frappe est fortement conseillé, par exemple `workflow_CAD_BIM_ultra_2026`).
3. **Il n'y a pas de migration** de Workflows Studio ni obligation de préserver sa sérialisation JSON, ses endpoints Flask ou ses nœuds. Seules les *idées* sont reprises.
4. Avant de reprendre une idée, lire le code correspondant et vérifier son comportement. Un bouton ou un nœud qui existe ne prouve pas que la fonction marche.
5. Ne jamais copier un fichier source tel quel. Réécrire derrière les interfaces de la charte. Consigner chaque inspiration dans `docs/INSPIRATION_LOG.md` (fichier source → ce qui a été retenu → ce qui a été écarté et pourquoi).
6. Source canonique du plugin dans le dépôt d'inspiration : `acad_plugin/KJLProToolsBridge/` (la copie à la racine est plus ancienne).

### Éléments à NE PAS reproduire

- Classes de plusieurs milliers de lignes et `switch` de routage géant.
- Contrats JSON non typés et non versionnés.
- Sources dupliquées, DLL et dossiers générés versionnés.
- Serveur de développement exposé sur le réseau local ou API sans authentification.
- Textes à encodage corrompu : tout le projet est en UTF-8, vérifié en CI.

---

## AMENDEMENT 2 — Remplace « 8. EXISTING BRIDGE PRESERVATION »

## 8. BRIDGE AUTOCAD — CONCEPTION NEUVE

Le bridge est une infrastructure critique, conçue proprement à partir des enseignements du dépôt d'inspiration.

### Architecture requise

```
React UI
 → Workflow Engine (Python)
 → Connector Manager
 → AutoCAD Connector (IConnector)
 → HTTP local authentifié + canal d'événements
 → Plugin C# (hôte + routeur de handlers)
 → Services CAD (ICad*Service) sur le thread AutoCAD
 → Base DWG
```

### Exigences

1. **Une seule voie d'exécution.** Pas de COM, sauf capacité documentée impossible autrement.
2. **Handlers enregistrés.** Une opération = une classe `ICadCommandHandler` déclarant sa route, son DTO d'entrée et de sortie et sa classe de sécurité (lecture seule, écriture non destructrice, destructrice…). Un registre remplace tout `switch`.
3. **Contrats versionnés** (`/v1/...`), générés depuis `shared/schemas`. Aucune route ne reçoit un corps JSON libre.
4. **Thread CAD unique et centralisé.** Un `CadThreadDispatcher` (dispatcher, `LockDocument`, nouvelle tentative si AutoCAD sauvegarde, timeout explicite). Aucune opération de base de données hors de ce chemin.
5. **Jobs asynchrones.** Toute opération longue ou interactive (sélection utilisateur, scan, lot) retourne un `job_id` immédiatement. Le client suit le statut ou reçoit des événements, peut annuler, et l'interface ne se fige jamais.
6. **Événements poussés.** L'état d'AutoCAD (document actif, commande en cours, sauvegarde, sélection) est publié par événements (SSE ou WebSocket local) plutôt que par interrogation périodique. Un repli par polling reste disponible.
7. **Sécurité locale.**
   - Écoute sur `127.0.0.1` uniquement, port dynamique.
   - Token par session, comparaison à temps constant, fichier de token restreint à l'utilisateur.
   - Vérification de l'en-tête `Host` et `Origin`.
   - Le serveur web de développement n'écoute que sur `localhost` par défaut.
   - Les opérations arbitraires (commande AutoCAD brute, script) sont classées « exécution de script », désactivées par défaut et soumises à confirmation.
8. **Identité.** Handles et identité de document pour les références persistantes. Jamais d'ObjectId hors transaction.
9. **Multi-instances.** Découverte, sélection explicite de l'instance, reconnexion automatique avec délai de grâce.
10. **Versions AutoCAD.** Cibles initiales : 2025 et 2026 (.NET 8), puis 2027 (.NET 10). Les versions plus anciennes ne sont pas dans le périmètre. Aucune version n'est déclarée « compatible » sans test sur une installation réelle.
11. **Preuve.** Aucun handler n'est « terminé » sans test sur AutoCAD réel, résultat consigné dans `tests/autocad/REPORT.md`.

### Mesures de qualité

- Aucun fichier de handler au-dessus de 400 lignes, aucune classe de service au-dessus de 600.
- Tests unitaires C# pour la logique pure (conversion, DTO, filtres) ; tests d'intégration AutoCAD séparés.
- Journal structuré côté plugin et côté Python, corrélé par `request_id`.

---

## AMENDEMENT 3 — Nouvelle partie « UX/UI » (à insérer après PART XII)

# PART XII-bis — DIRECTION UX/UI : MODERNE, RÉACTIVE, INTUITIVE

Référence visuelle : le prototype `kjl-autocad-automation-charter.zip`. On reprend son langage visuel et ses idées de fonctionnement, pas son code de production.

## 1. Principes

1. **Réactif** : toute action donne un retour en moins de 100 ms (état de nœud, curseur, aperçu). Les opérations longues affichent progression et bouton Annuler. Rien ne bloque l'interface.
2. **Intuitif** : un nouvel utilisateur construit le workflow de référence en moins de 5 minutes, sans documentation.
3. **Divulgation progressive** : le nœud montre l'essentiel (nom, ports, état, aperçu court) ; les paramètres avancés vivent dans l'inspecteur.
4. **Sûr par défaut** : le mode Simulation est actif au premier lancement. Toute opération destructrice demande une confirmation explicite et indique ce qu'elle va modifier.
5. **Même service, deux visages** : chaque outil autonome et le nœud correspondant appellent le même service ; l'interface montre ce lien (« Ouvrir dans l'éditeur de workflow »).
6. **Honnêteté** : une fonction non branchée à AutoCAD est étiquetée « Maquette » ou « Simulation », jamais présentée comme réelle.

## 2. Pile frontend (confirmée)

React 19 + TypeScript strict, Vite, Tailwind 4, `@xyflow/react` pour le graphe (nœuds personnalisés), Zustand pour l'état, Zod pour les schémas, lucide-react pour les icônes, Framer Motion pour les transitions, polices **embarquées localement** (Inter, JetBrains Mono), `clsx` + `tailwind-merge`.

## 3. Système de design

- **Jetons** (variables CSS) pour couleurs, espacements, rayons, ombres, durées. Thèmes sombre, clair et personnalisés basculés sans rechargement.
- **Couleur = sens** : une couleur par type de donnée (ports et fils), une par état d'exécution, une par classe de sécurité. Chaque couleur est doublée d'une icône ou d'un libellé (accessibilité daltonisme).
- Contraste conforme WCAG 2.1 AA, focus clavier visible, cibles tactiles ≥ 32 px.
- Densité réglable (confortable / compacte).

## 4. Disposition et navigation

- Barre supérieure : projet, workflow, Exécuter / Simuler / Pause / Stop / Debug, état du connecteur (pastille + document actif), paramètres.
- Gauche : bibliothèque de nœuds (recherche instantanée, catégories, favoris, récents, liste virtualisée).
- Centre : canevas infini, grille, minimap, regroupements, commentaires.
- Droite : inspecteur (paramètres, entrées, sorties, validation, aperçu, documentation).
- Bas : console, historique, erreurs, résultats, statistiques.
- Panneaux redimensionnables, repliables, mémorisés.

## 5. Interactions qui rendent l'outil fluide

- **Palette de commandes `Ctrl+K`** : chercher un nœud, un outil, un workflow ou une action, et l'ajouter ou l'ouvrir.
- **Ajout rapide** : double-clic sur le canevas ouvre la recherche ; tirer un fil dans le vide propose les nœuds compatibles avec le type du port.
- **Connexions guidées** : pendant le tirage d'un fil, les ports compatibles s'illuminent, les autres s'estompent. Un fil incompatible est refusé avec une explication.
- **Aperçu en direct** sous chaque nœud (ex. « 148 blocs · 3 calques ») et aperçu détaillé dans l'inspecteur, avec pagination pour les grands jeux de données.
- **Exécution partielle** : exécuter jusqu'à ce nœud, ou à partir de ce nœud. Les résultats déjà valides sont mis en cache et signalés comme tels.
- **Explication des filtres** : le constructeur de filtre de sélection affiche la phrase équivalente et le nombre de résultats en direct.
- **Sélection interactive non bloquante** : un bandeau « En attente de votre sélection dans AutoCAD… [Annuler] ».
- **Annuler/Rétablir** illimités par session, raccourcis standards, copier/coller entre workflows.
- **États vides utiles** : chaque panneau vide propose une action (« Charger l'exemple de référence »).
- **Erreurs actionnables** : message clair, nœud en cause, valeur attendue vs reçue, correction suggérée. Pas de trace brute par défaut.
- **Sauvegarde automatique et récupération** après plantage, avec message de restauration.

## 6. Premier lancement (onboarding)

1. Vérification de l'environnement (Windows, AutoCAD détecté, plugin chargé, version compatible), avec corrections guidées.
2. Chargement du **workflow de référence** en 6 étapes : Get Active Document → Filter Entities → Extract Properties → Transform Data (Python) → Export Table (Excel) → Execution Report.
3. Exécution en mode Simulation, puis proposition de passer en mode réel sur un dessin de test.

## 7. Performance de l'interface

- Bibliothèque de nœuds virtualisée ; rendu du graphe limité aux éléments visibles ; mémoïsation ciblée.
- Mises à jour d'état regroupées (un lot par frame) ; aucune re-génération complète du graphe pour un changement local.
- Budgets mesurés : chargement d'un graphe de 500 nœuds, recherche de nœud, scrolling de 10 000 lignes de résultats. Les chiffres réels sont consignés dans `docs/BENCHMARKS.md`.

## 8. Accessibilité et langues

- Navigation entièrement au clavier, rôles ARIA sur les panneaux et listes, annonces pour les changements d'état.
- Interface localisable (français, anglais), chaînes externalisées, dates et nombres selon la langue.

## 9. Critères d'acceptation UX

- Le workflow de référence se construit à la souris et au clavier sans erreur bloquante.
- Aucune action ne gèle l'interface plus de 100 ms (mesuré).
- Toutes les couleurs significatives ont un équivalent non coloré.
- Chaque nœud « réel » est testé avec AutoCAD ; chaque nœud « simulé » est étiqueté comme tel.