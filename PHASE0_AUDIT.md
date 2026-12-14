# PHASE 0 — Audit d'architecture

**Projet :** KJL AutoCAD Automation Studio
**Date :** 14 décembre 2026
**Périmètre :** bridge Flask ↔ plugin AutoCAD .NET du dépôt `kjl-pro-tools-2026 (46)` (inspiration uniquement), et prototype d'interface `kjl-autocad-automation-charter.zip`.
**Règle :** le dépôt source n'est jamais modifié. Rien n'est migré tel quel : on reprend des *patterns*, on réécrit le code.

## 0. Niveau de preuve

Ce rapport distingue strictement ce qui a été lu, exécuté ou seulement supposé.

| Élément | Statut |
|---|---|
| `PluginEntry.cs`, début de `BridgeState.cs` (330 lignes sur 580), `cad_plugin_client.py`, `bridge_service.py`, `health.py`, README, guides | **Lus** |
| `CadHelpers.cs`, `CadSelectionOps.cs`, `CadDocumentOps.cs`, `CadBlockOps.cs`, `TOKEN_AUTH_GUIDE.md`, routes Flask `cad.py` / `library.py` | **Non lus** (comptés ou listés seulement) |
| Python : `compileall` | **Exécuté, OK** |
| Python : `pytest` (copie de travail, Linux) | **Exécuté : 46 réussis, 7 échecs** (voir K) |
| Code C# | **Non compilé** (pas de Windows, pas de SDK AutoCAD) |
| Plugin avec AutoCAD réel | **Non testé** |
| Prototype UI (`src/`) | **Lu en partie** (config, types, `engine.ts`, début de `App.tsx`, début de `Canvas.tsx`, liste des composants). Non lancé dans un navigateur. |

## A. Workflows Studio existant (hors périmètre, inventaire par noms de fichiers)

Non audité en profondeur. D'après l'arborescence seulement : `components/tools/workflows/` contient un runner (`WorkflowRunner`, `strategies/`, `handlers/`, `SubgraphLoopOrchestrator`), un registre de nœuds (`NodeDescriptorRegistry.ts`), des ports d'abstraction (`ICadGateway.ts`, `IStorageProvider.ts`, `ISpreadsheetExporter.ts`), un moteur de prompt IA (`HybridPromptEngine`) et un historique de commandes. Il y a donc un début d'architecture hexagonale côté frontend, mais **le moteur d'exécution est dans le navigateur**, ce que votre charte interdit (le moteur doit être indépendant du frontend). À confirmer par une lecture réelle si vous décidez de le réutiliser.

## B. Architecture du bridge

```
React (bridge/*.ts, HttpTransportClient)
  → Flask (backend/routes/*, 176 routes)
  → cad_plugin_client.py (urllib, token, découverte de ports)
  → HTTP 127.0.0.1:5055-5070  (HttpListener dans acad.exe)
  → BridgeHttpHost (switch de 87 routes)
  → BridgeRuntime (Dispatcher + LockDocument)
  → classes *Ops (Document, Block, Selection, Takeoff, Labels, Colorizer, Preview)
  → base DWG
```

Mécanismes à retenir :

1. **Snapshot d'état `volatile`** mis à jour par les événements AutoCAD (documents, commandes, sauvegarde, `Idle`). `/cad/state` ne passe pas par le thread AutoCAD.
2. **`InvokeOnCadThreadAsync`** : exécution sur le thread UI via `Dispatcher`, `doc.LockDocument()`, nouvelle tentative (60–80 ms) si AutoCAD sauvegarde ou si le verrou est transitoire, timeout 60 s (HTTP 504), erreurs typées `ApiException`.
3. **`ExecuteInCommandContextAsync`** : pour les opérations interactives (`GetEntity`…), via `ExecuteInCommandContextAsync` (2025+) ou `SendStringToExecute("KJL_EXEC_CMD")` (variante 2015).
4. **Sécurité locale** : écoute sur `127.0.0.1` uniquement, token `GUID` régénéré à chaque démarrage, écrit dans `%LOCALAPPDATA%\KJLProTools\bridge_token_{port}.txt`, en-tête `X-KJL-Token` exigé sur **toutes** les routes, proxy système ignoré côté Python.
5. **Multi-instances** : scan des ports 5055–5070 (et des fichiers token), thread watchdog (1 s), délai de grâce 10 s, bascule automatique vers une autre instance.
6. **Opérations longues** : démarrage puis polling de statut/résultat (`scan_status`, `scan_definitions_result`).
7. **Identité persistante** : Handles et XData (ex. `KJL_TAKEOFF_MLEADER_V1`), jamais d'ObjectId.
8. **Build/installation** : `.csproj` multi-cibles, bundles `PackageContents.xml`, `install_bundle.ps1`, `AssemblyResolve` pour .NET Framework.

## C. Services Python

- `cad_plugin_client.py` : transport HTTP, `CADPluginError`, découverte d'instances. État global de module (`_ACTIVE_CAD_PLUGIN_URL`) protégé par un verrou.
- `cad_backend/bridge_service.py` : classe `BridgeService` (proxy, watchdog, état), début d'OOP.
- `backend/routes/` : `cad.py` (107 routes), `library.py` (55), `workspace.py` (6), `instances.py` (4), `health.py` (2), `static.py` (2). Presque tout est du proxy vers le plugin.
- `cad_backend/library_store.py`, `preview_cache.py`, `logger.py`.
- Excel : `openpyxl` côté Flask. Dépendances : Flask 3.1.3, flask-cors, pywin32, waitress, openpyxl, pypdf, python-docx, Pillow.

## D. Capacités du plugin C# (d'après la table de routes)

Document et session (activation, focus, commandes récentes, statistiques) · calques (lecture, application) · sélection par critères et surbrillance · blocs (scan, détails, instances, renumérotation, attributs, propriétés dynamiques, remplacement, renommage, export WBLOCK, purge, nettoyage profond, audit de version) · polylignes (lecture, dessin, répartition de blocs, tableau d'implantation) · métrés par calque avec MLeader lié · libellés automatiques liés par Handle · colorisation, X-Ray, heatmap · aperçus de blocs · création d'entités (points, textes, tableaux, insertion de blocs) · synchronisation Excel↔Handle.

Ce sont des fonctions *métier de l'application d'origine*, pas une bibliothèque générique de nœuds. Peu de primitives génériques (Get/Create/Modify Entity) : à concevoir.

## E. Nœuds réutilisables

Non audité. Le prototype d'interface définit 100 nœuds (voir section M), mais sans exécuteur réel.

## F. Endpoints

- Plugin : **87 routes** `/cad/...`, toutes en POST sauf l'état. Corps JSON non typé.
- Flask : **176** décorateurs `@route` (cad 107, library 55, workspace 6, instances 4, health 2, static 2).
- Sensible : `/cad/execute_cad_command` (commande AutoCAD arbitraire) accessible via Flask.

## G. Dépendances

Python (liste ci-dessus), .NET : `System.Text.Json` 8.0.5 (net48), `Newtonsoft.Json` 13.0.3 (net45), WPF, assemblies Autodesk (`accoremgd`, `acdbmgd`, `acmgd`) référencées par chemin `C:\Program Files\Autodesk\...`. Cibles déclarées : net45, net48, net8.0-windows, net10.0-windows.

## H. Architecture OOP proposée (bridge)

Découper le plugin en services à responsabilité unique :

| Composant | Rôle | Origine dans l'existant |
|---|---|---|
| `CadThreadDispatcher` | marshalling sur le thread AutoCAD, `LockDocument`, retry/timeout | `InvokeOnCadThreadAsync` |
| `CadCommandContextRunner` | opérations interactives | `ExecuteInCommandContextAsync` |
| `SnapshotPublisher` | état publié par événements | `BridgeRuntime` snapshot |
| `BridgeHost` + `RouteTable` | HTTP, authentification, routage | `BridgeHttpHost` (switch → registre) |
| `ICadCommandHandler` (un par opération) | une classe = une opération, enregistrée au démarrage | `*Ops` à éclater |
| `ICadSelectionService`, `ICadEntityReader/Writer`, `ICadTransactionService`, `ICadDocumentService` | services du domaine CAD | à écrire |
| DTO versionnés (`/v1/...`) | contrats typés, générés depuis `shared/schemas` | à créer |
| `JobManager` | tâches longues et interactives : `POST` → `job_id`, statut, annulation | généralise les scans |
| `EventChannel` | notifications poussées (SSE/WebSocket) | remplace le polling 1 s |

Côté Python : `ConnectorManager` + `AutoCadConnector` (`IConnector`) remplacent le proxy et les globales de module.

## I. Structure de dossiers

Conserver la cible de la section 7 de la charte, avec ces précisions :

- `autocad_plugin/` : un projet, un seul dossier source (pas de copie racine), sous-dossiers `Handlers/`, `Services/`, `Contracts/`, `Hosting/`.
- `shared/schemas/` : source unique des DTO (JSON Schema), génération TypeScript (Zod), Pydantic et C#.
- Aucune DLL ni `bin/obj` versionnés. Sorties dans `dist/`.

## J. Stratégie de réutilisation (remplace la « stratégie de migration »)

On ne migre pas, on **extrait des patterns** :

1. Reprendre l'idée (pas le fichier) pour : dispatcher, snapshot, token + découverte de ports, watchdog, jobs, XData/Handles, bundles.
2. Ré-implémenter chaque opération derrière `ICadCommandHandler`, en commençant par la tranche verticale de référence : *Get Active Document → Select by criteria → Extract properties*.
3. `CadSelectionOps` (707 lignes) est le meilleur candidat de lecture avant ré-écriture. Éviter de partir de `CadDocumentOps` / `CadBlockOps`.
4. Source canonique à lire en cas de doute : `acad_plugin/KJLProToolsBridge/` (la copie racine est plus ancienne).
5. Toute copie de code est consignée dans `docs/INSPIRATION_LOG.md` (fichier source → décision).

## K. Risques et dettes constatés

| # | Constat | Gravité |
|---|---|---|
| 1 | Classes de 4 000–5 500 lignes (`CadDocumentOps` 5 472, `CadBlockOps` 4 257) et `switch` de routage de 87 cas | Élevée |
| 2 | Deux sources du plugin divergentes (`KJLProToolsBridge/` vs `acad_plugin/KJLProToolsBridge/` : `CadBlockOps`, `CadDocumentOps`, `PluginEntry` diffèrent ; `CadSelectionOps.cs` absent de la racine) | Élevée |
| 3 | Documentation incohérente : README 2025/2026/2027 ; `.csproj` encore net45/net48 + `ACAD2015` ; bundle 2015 présent ; audit 2024 dit « 2015 abandonné » | Moyenne |
| 4 | Caractères corrompus : **144 occurrences** dans 6 fichiers Python (`cad.py` 96, `library.py` 28, `instances.py` 12, `bridge_service.py` 5, `static.py` 2, `workspace.py` 1), dont des messages utilisateur | Moyenne |
| 5 | DLL, dossier `public/assets/aistudio/` de fichiers générés, deux lockfiles (`bun.lock`, `package-lock.json`) versionnés | Moyenne |
| 6 | Vite sur `0.0.0.0` + API Flask sans authentification + route d'exécution de commande AutoCAD (le README l'admet) | Élevée |
| 7 | Sélection interactive : requête HTTP bloquée jusqu'à 120 s | Moyenne |
| 8 | Contrats JSON non typés, non versionnés | Moyenne |
| 9 | Comparaison du token par `!=` (non constante) | Faible |
| 10 | Tests : 7 échecs sur 53 (« Working outside of request context »), cause **non diagnostiquée** (environnement Linux ou helpers de test). Aucun test C#, aucun test AutoCAD | À investiguer |
| 11 | Compatibilité AutoCAD 2026 déclarée mais « à valider » selon le guide du dépôt | À valider |

## L. Feuille de route ajustée

1. **Phase 1 — Fondation** : monorepo, `shared/schemas`, CI (lint, tests), Electron minimal, thème et design system (section M).
2. **Phase 2 — Moteur** : DAG, registre, types, exécution, *indépendant du frontend* (le prototype simule dans le navigateur : à remplacer).
3. **Phase 3 — Bridge neuf** : `CadThreadDispatcher`, `SnapshotPublisher`, `BridgeHost`, handlers `GetActiveDocument`, `SelectByCriteria`, `ExtractProperties`, jobs, événements poussés. **Critère d'acceptation : test avec AutoCAD réel**, résultats consignés.
4. Phases 4 à 9 : inchangées par rapport à la charte.

## M. Prototype d'interface (`kjl-autocad-automation-charter.zip`)

**Ce que c'est :** une maquette React interactive, 19 fichiers, déjà alignée sur la charte (types de données, 9 états d'exécution, classification de sécurité, mode simulation, Python/C#/architecture, 8 outils autonomes). **Aucun appel réseau** : l'exécution est simulée (`engine.ts` renvoie des valeurs codées en dur, ex. « Tower_A_Structure.dwg · 2,863 entities »). Le journal affiche un bridge sur `127.0.0.1:8765`, alors que le vrai bridge utilise 5055–5070.

**Pile :** React 19, Vite 7, Tailwind 4, lucide-react, `clsx` + `tailwind-merge`, `vite-plugin-singlefile`. Pas de `@xyflow/react`, pas de Zustand, pas de Zod (contrairement à la charte).

**À conserver (bons éléments d'UX) :**

- Ports colorés par type de donnée (`TYPE_COLORS`), états de nœud lisibles (badges colorés).
- Badge de sécurité par nœud (`Read-Only`, `Write`, `Destructive`, `External File`, `Script`, `Native Code`).
- Mode **Simulate** actif par défaut, avec veto des opérations destructrices et confirmation explicite.
- Disposition en espaces de travail (workflow, outils, Python, C#, architecture), bibliothèque avec recherche, favoris, récents.
- Raccourcis : `Ctrl+S`, `Ctrl+Z`, `Ctrl+Y`, `Ctrl+Entrée`, `Suppr`. Annulation/rétablissement (60 niveaux). Minimap, menu contextuel, mise en page automatique.
- Chaque outil autonome déclare le **service** qu'il partage avec son nœud (champ `service` dans `TOOLS`) : c'est la règle « un moteur, pas de logique dupliquée ».

**À corriger avant de s'en inspirer pour la production :**

| Point | Problème | Remède |
|---|---|---|
| `App.tsx` (57 Ko) | tout l'état en `useState`, logique d'exécution dans le composant | stores Zustand + moteur côté Python |
| Canvas maison | pan/zoom/Bézier/minimap réécrits à la main : coûteux à maintenir, accessibilité et performances à prouver | `@xyflow/react` comme prévu par la charte, nœuds personnalisés reprenant le style |
| Événements `window` personnalisés (`kjl-add-node`) | couplage implicite | actions de store |
| Polices Google Fonts via `@import` | indisponible hors ligne dans Electron | polices embarquées localement |
| Un seul thème sombre | la charte demande sombre, clair et thèmes personnalisés | variables CSS + jetons de design |
| Autosave `localStorage` | acceptable en dev, fragile en production | persistance via le backend (SQLite) |
| Simulation codée en dur | peut faire croire qu'une fonction existe | marquer clairement « maquette » ; remplacer par l'exécution réelle |

Direction UX détaillée : voir `CHARTER_AMENDMENTS.md`, partie « UX/UI ».
