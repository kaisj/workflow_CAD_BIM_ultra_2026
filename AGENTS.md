# Notes pour les agents

- Sources de référence (lecture seule, ne jamais modifier) :
  - `../kjl-pro-tools-2026 (46)/` — dépôt d'inspiration (bridge, plugin C#)
  - `kjl-autocad-automation-charter.zip` — prototype UI
- `PHASE0_AUDIT.md` — audit Phase 0 déjà réalisé (lire avant tout travail Phase 3+).
- `CHARTER_AMENDMENTS.md` — prévaut sur la charte master en cas de conflit.
- Code généré : `packages/shared/generated/*` et `apps/backend/app/domain/generated/*`
  — ne jamais éditer ; modifier `packages/shared/schemas/*.schema.json` puis
  `npm run build:shared`.
- Vérifications avant de déclarer un travail terminé :
  - `npm run build:web` (tsc strict + vite)
  - `cd apps/backend && .venv/Scripts/python -m pytest`
  - `node packages/shared/scripts/generate.mjs` si schémas modifiés
- Ne jamais prétendre qu'un nœud AutoCAD fonctionne sans test sur AutoCAD réel
  (consigné dans `tests/autocad/REPORT.md`, Phase 3+).
