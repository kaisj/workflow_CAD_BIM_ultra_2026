# Guide de développement

## Prérequis

- Node ≥ 20, Python ≥ 3.12, git.
- .NET SDK ≥ 8 : nécessaire pour compiler le plugin AutoCAD (Phase 3+).
- AutoCAD 2015/2023/2025/2027 : nécessaire pour tester le bridge en conditions réelles.

## Installation

```bash
npm install                      # workspaces : apps/web, apps/desktop, packages/shared
python -m venv apps/backend/.venv
apps/backend/.venv/Scripts/pip install -e "apps/backend[dev]"   # Windows
# ou : apps/backend/.venv/bin/pip install -e "apps/backend[dev]"  # Linux/macOS
```

## Commandes courantes

| Action | Commande |
|---|---|
| **Tout lancer (recommandé)** | `npm run dev` → backend :8765 + web :5173, Ctrl+C arrête les deux |
| Frontend seul | `npm run dev:web` (http://localhost:5173, proxy `/v1` → :8765) |
| Backend seul | `cd apps/backend && .venv/Scripts/python -m app` |
| Desktop dev | `npm run build:web` puis `cd apps/desktop && npx electron .` avec `VITE_DEV_SERVER_URL=http://localhost:5173` |
| Build web | `npm run build:web` |
| Régénérer contrats | `npm run build:shared` (après modif de `packages/shared/schemas/*`) |
| Tests backend | `cd apps/backend && .venv/Scripts/python -m pytest` |
| Typecheck | `npm run typecheck` |
| Build plugin AutoCAD | `plugins/autocad/build.ps1` (4 TFM → `plugins/autocad/release/`) |

## Ajouter un nœud

1. Créer un `NodeExecutor` dans `apps/backend/app/nodes/` (builtin ou cad_nodes)
   : `type`, `category`, `security_class`, `handler(ctx, params, inputs)`,
   ports E/S, paramètres. Handler async ; pour le bridge AutoCAD utiliser
   `ctx.connector("autocad")` et les routes `cad/*` du plugin.
2. L'enregistrer via `register_*_nodes` dans `app/nodes/__init__.py`.
3. Le catalogue `/v1/nodes` et l'UI se mettent à jour automatiquement.
4. Test pytest dans `apps/backend/tests/` (mocker le connecteur si besoin).

## Ajouter un endpoint backend

1. Créer/étendre un blueprint dans `app/routes/` avec préfixe `/v1`.
2. Valider l'entrée avec les modèles générés (`app/domain/generated/`).
3. Erreurs : lever `AppError`/`ValidationError`/`NotFoundError` depuis
   `app/core/errors.py` — jamais de `abort()` nu.
4. Test pytest dans `apps/backend/tests/`.

## Git

Branches : `main` (stable), `develop`, `feature/*` par phase.
Commits conventionnels. Ne jamais committer `node_modules`, `.venv`,
`dist`, `*.db`, ni les fichiers des dépôts sources (lecture seule).
