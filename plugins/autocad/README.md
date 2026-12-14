# KJLBridge — plugin AutoCAD .NET

Bridge HTTP local entre **KJL AutoCAD Automation Studio** et AutoCAD.
Conception propre (clean-room) : un seul chemin d'exécution, registre de
handlers `ICadCommandHandler`, dispatcher centralisé sur le thread CAD,
contrat versionné `/v1`, auth par token, aucun COM.

## Cibles

| AutoCAD | TFM .NET | DLL |
|---------|----------|-----|
| 2015    | net45    | `release/acad2015/KJLBridge.dll` |
| 2023    | net48    | `release/acad2023/KJLBridge.dll` |
| 2025    | net8.0   | `release/acad2025/KJLBridge.dll` |
| 2027    | net10.0  | `release/acad2027/KJLBridge.dll` |

Le `.csproj` détecte automatiquement l'installation AutoCAD correspondant à
chaque TFM (`C:\Program Files\Autodesk\AutoCAD <année>`). Override possible :
`dotnet build -p:AutoCADDir="C:\Program Files\Autodesk\AutoCAD 2025"`.

## Build

```powershell
cd plugins\autocad\KJLBridge
dotnet build -c Release
```

Puis copier les sorties vers `release/` (voir tableau ci-dessus) ou NETLOAD
directement depuis `bin\Release\<tfm>\KJLBridge.dll`.

## Chargement dans AutoCAD

1. `NETLOAD` → sélectionner `KJLBridge.dll` **de la version correspondant à
   votre AutoCAD** (ou glisser-déposer le DLL).
2. Le plugin démarre un `HttpListener` sur `127.0.0.1:5055-5070`, écrit le
   token de session dans `%LOCALAPPDATA%\KJLBridge\bridge_token_{port}.txt`
   et affiche une bannière dans la ligne de commande.
3. Commande `KJLBRIDGE` dans AutoCAD : réécrit le fichier token et affiche
   l'état (port, dessin actif, PID).

## Contrat HTTP `/v1`

Toutes les routes exigent l'en-tête `X-KJL-Token` (lu depuis le fichier token).
Erreurs : `{ "success": false, "error": "..." }` avec code HTTP adapté.

| Méthode | Route | Rôle |
|---------|-------|------|
| GET  | `/v1/ping` | sonde de vie + identité plugin |
| GET  | `/v1/state` | snapshot complet (document, calque, sélection, commandes, sauvegarde) |
| POST | `/v1/cad/document/stats` | statistiques du dessin |
| POST | `/v1/cad/document/activate` | activer un document ouvert (`file`) |
| POST | `/v1/cad/layers/fetch` | liste des calques |
| POST | `/v1/cad/layers/apply` | créer/mettre à jour des calques (`layers[]`) |
| POST | `/v1/cad/entities/query_batch` | requêter entités (`layer`, `entityType`, `blockName`, `maxResults`) |
| POST | `/v1/cad/entities/batch_process` | modifier entités par handles (`layer`, `color`, `linetype`, `lineweight`, `linetypeScale`) |
| POST | `/v1/cad/selection/select_by_criteria` | sélection par source/filtres/opération |
| POST | `/v1/cad/selection/select_batch` | sélection interactive courante |

Routes `cad/blocks/*` (scan, détails, définitions) : prévues Phase 4 —
le registry renvoie un 404 explicite en attendant les handlers.

## Architecture

```
PluginEntry (IExtensionApplication)
  └─ BridgeHttpHost      HttpListener + auth token + dispatch registry
       └─ CadCommandHandlerRegistry   "METHOD /v1/route" → ICadCommandHandler
            └─ handlers               Appels AutoCAD via CadRuntime
  └─ CadRuntime           InvokeOnCadThreadAsync (LockDocument + retry
                          save/busy) / ExecuteInCommandContextAsync
                          (prompts interactifs) + SnapshotPublisher
                          (événements DocumentManager/Idle)
```

Règles : jamais d'accès `DocumentManager` hors du thread CAD ; les opérations
interactives (`Editor.GetSelection`) passent par le contexte de commande
(`ExecuteInCommandContextAsync`, ou `KJL_EXEC_CMD` sur AutoCAD 2015).

## Dépannage

- **Token 401** : lancer `KJLBRIDGE` dans AutoCAD pour réécrire le fichier.
- **Port occupé** : le plugin scanne 5055→5070 ; le backend découvre les
  instances via les fichiers token.
- **Erreur de chargement .NET Framework** : vérifier que `Newtonsoft.Json.dll`
  est à côté de `KJLBridge.dll` (copié automatiquement par le build).
- **Log de démarrage** : `%LOCALAPPDATA%\KJLBridge\bridge_startup.log`.
