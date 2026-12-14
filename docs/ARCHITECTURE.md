# Architecture — KJL AutoCAD Automation Studio

Statut : Phase 2 (moteur de workflow + nœuds réels). Voir `PHASE0_AUDIT.md` pour l'audit des sources.

## Vue d'ensemble

```
apps/web (React 19 + Vite + @xyflow/react + Zustand)
        │  HTTP /v1 (localhost uniquement)
apps/backend (Flask, Python 3.12, clean architecture)
        │  IConnector (Phase 3)
apps/desktop (Electron — main + preload sécurisé)
packages/shared (schémas JSON canoniques → Zod + Pydantic générés)
plugins/autocad (C# .NET — Phase 3)
```

## Couches backend (`apps/backend/app`)

- `core/` — config, logging JSON structuré (`request_id`), types d'erreur explicites.
- `domain/ports.py` — interfaces stables : `IConnector`, `IWorkflowRepository`,
  `IDataSerializer`, `IEventPublisher`, `IExecutionLogger`.
- `domain/workflow/` — moteur : `graph.py` (DAG, Kahn, validation),
  `registry.py` (NodeRegistry + ExecutionContext), `engine.py`
  (exécution async, états, timeout par nœud, annulation, mode simulation),
  `types.py` (états, classes de sécurité).
- `domain/generated/` — modèles Pydantic **générés** depuis `packages/shared/schemas`.
  Ne jamais éditer à la main.
- `infrastructure/` — repository SQLite, sérialiseur JSON, connecteur AutoCAD
  (`connectors/autocad/` : `transport.py` client HTTP token + découverte
  multi-instances, `connector.py` implémentation `IConnector` + statut).
- `nodes/` — exécuteurs : `builtin.py` (valeur, maths, texte, JSON, listes,
  export CSV, rapport) et `cad_nodes.py` (document, calques, blocs,
  sélection, entités — appels réels au bridge plugin).
- `services/execution_service.py` — jobs d'exécution asynchrones
  (thread + asyncio par job, polling, annulation, rétention 50 jobs).
- `routes/` — blueprints versionnés `/v1/...` (`health`, `workflows`,
  `catalog` = nœuds + connecteurs, `executions` = jobs).
- `main.py` — composition root (`create_app`).

## Contrats partagés (`packages/shared`)

Source unique : `schemas/*.schema.json` (JSON Schema draft 2020-12).
`npm run build:shared` génère `generated/*.zod.ts` et
`apps/backend/app/domain/generated/*_models.py`.
Toute évolution de contrat = modifier le schéma + régénérer + migration documentée.

## Règles structurantes

1. Le moteur d'exécution vit côté Python (`domain/workflow/engine.py`),
   exposé par jobs `POST /v1/executions` — jamais dans le navigateur.
   Le frontend se contente de soumettre le workflow et de poller les états.
2. Une opération AutoCAD = un handler `ICadCommandHandler` côté plugin C#
   (registre, pas de switch) — voir `CHARTER_AMENDMENTS.md` amendement 2.
3. Frontend : aucune logique métier dans les composants ; tout passe par les
   stores Zustand et `lib/api.ts`.
4. `mocked: true` dans le catalogue de nœuds = maquette, étiqueté « Maquette »
   dans l'UI. Jamais présenté comme réel.
5. Exécution par défaut en mode **Simulation**.

## Format workflow

`.kjlflow.json` — voir `packages/shared/schemas/workflow.schema.json`
(`format_version: "1.0"`, `additionalProperties: false`).

## Sécurité

- Backend : `127.0.0.1` uniquement, port 8765 (configurable `KJL_PORT`).
- Electron : `contextIsolation`, `nodeIntegration: false`, `sandbox: true`,
  preload minimal (`window.kjlDesktop.getInfo()`).
- Bridge AutoCAD (Phase 3) : token par session, `127.0.0.1`, port dynamique,
  jobs asynchrones, aucune route à corps JSON libre.
