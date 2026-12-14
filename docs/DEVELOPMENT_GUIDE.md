# Guide de développement

## Prérequis

- Node ≥ 20, Python ≥ 3.12, git.
- AutoCAD 2025/2026 : nécessaire seulement à partir de la Phase 3.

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

## Ajouter un nœud (côté frontend, avant le moteur Python)

1. Décrire le nœud dans `apps/web/src/lib/nodeCatalog.ts`
   (`NodeDescriptor` : type, catégorie, ports typés, `security_class`,
   `mocked: true` tant que le backend n'existe pas).
2. Le nœud apparaît dans la bibliothèque, se dépose sur le canevas,
   s'inspecte dans le panneau de droite.
3. L'exécution réelle viendra du moteur Python (Phase 2) — ne pas simuler
   dans le navigateur au-delà du stub actuel.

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
