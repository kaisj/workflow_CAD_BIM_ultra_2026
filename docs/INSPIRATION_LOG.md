# Journal des inspirations (sources lues → décisions)

Règle (Amendement 1 §5) : consigner chaque idée reprise des dépôts de
référence. Le code source n'est jamais copié tel quel.

| Date | Fichier source | Idée retenue | Écarté / pourquoi |
|---|---|---|---|
| 2026-12-14 | `kjl-pro-tools-2026 (46)/acad_plugin/KJLProToolsBridge` (BridgeHttpHost, BridgeRuntime) | Dispatcher + `LockDocument` + retry sur thread AutoCAD ; token session + découverte de ports ; snapshot d'état | Switch de 87 routes → registre `ICadCommandHandler` ; classes de 4 000+ lignes → services par responsabilité |
| 2026-12-14 | `kjl-autocad-automation-charter.zip` (prototype UI) | Langage visuel : ports colorés par type, badge sécurité, mode Simulation par défaut, badge « Maquette », layout 5 zones, `TOOLS[].service` | Canvas maison → `@xyflow/react` ; état `useState` monolithique → stores Zustand ; polices Google → locales ; simulation codée en dur → moteur Python Phase 2 |
| 2026-12-14 | `kjl-pro-tools-2026 (46)/backend/routes/cad.py` | Contrats `/v1` versionnés, erreurs typées `{error:{code,message}}` | 107 routes proxy non typées → handlers à DTO ; route `execute_cad_command` arbitraire → classée « script », désactivée par défaut |
| 2026-12-14 | `PHASE0_AUDIT.md` §J | Commencer par la tranche verticale Get Active Document → Select → Extract | Pas de migration : réécriture derrière interfaces |
| 2026-12-14 | `kjl-pro-tools-2026 (46)/cad_plugin_client.py` | Token par session + lecture `%LOCALAPPDATA%/KJLProTools`, découverte ports 5055-5070 + ports à token, opener sans proxy, erreurs typées, sélection d'instance, `tasklist` fallback | État global de module → `AutoCADTransport` instance (thread-safe) ; `CADPluginError` → `BridgeError` |
| 2026-12-14 | `kjl-pro-tools-2026 (46)/cad_backend/bridge_service.py` | Watchdog : scan d'instances, heartbeat, bascule auto, messages d'erreur utiles (NETLOAD, token) | Polling 1 s → refresh à la demande (`/status?refresh=1`) ; état simplifié dans `AutoCADConnector` |
| 2026-12-14 | `kjl-pro-tools-2026 (46)/bridge/clients/*.ts` | Contrats JSON exacts des routes plugin : `select_by_criteria` (source/operation/filters/zone), `query_batch_objects`, `batch_process_objects`, `fetch_layers`/`apply_layers`, `scan_blocks`, `get_block_details{name,maxInstances}`, `scan_block_definitions` + polling status/result | Routes Flask `/api/*` intermédiaires supprimées : le backend appelle le plugin directement (`cad/*`) |
| 2026-12-14 | `kjl-pro-tools-2026 (46)/PluginEntry.cs` (table de routes) | Inventaire des 87 routes réelles du plugin | Seule une sous-partie est exposée en nœuds Phase 2 (19 handlers CAD) ; le reste au fil des phases |
