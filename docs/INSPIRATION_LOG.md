# Journal des inspirations (sources lues → décisions)

Règle (Amendement 1 §5) : consigner chaque idée reprise des dépôts de
référence. Le code source n'est jamais copié tel quel.

| Date | Fichier source | Idée retenue | Écarté / pourquoi |
|---|---|---|---|
| 2026-12-14 | `kjl-pro-tools-2026 (46)/acad_plugin/KJLProToolsBridge` (BridgeHttpHost, BridgeRuntime) | Dispatcher + `LockDocument` + retry sur thread AutoCAD ; token session + découverte de ports ; snapshot d'état | Switch de 87 routes → registre `ICadCommandHandler` ; classes de 4 000+ lignes → services par responsabilité |
| 2026-12-14 | `kjl-autocad-automation-charter.zip` (prototype UI) | Langage visuel : ports colorés par type, badge sécurité, mode Simulation par défaut, badge « Maquette », layout 5 zones, `TOOLS[].service` | Canvas maison → `@xyflow/react` ; état `useState` monolithique → stores Zustand ; polices Google → locales ; simulation codée en dur → moteur Python Phase 2 |
| 2026-12-14 | `kjl-pro-tools-2026 (46)/backend/routes/cad.py` | Contrats `/v1` versionnés, erreurs typées `{error:{code,message}}` | 107 routes proxy non typées → handlers à DTO ; route `execute_cad_command` arbitraire → classée « script », désactivée par défaut |
| 2026-12-14 | `PHASE0_AUDIT.md` §J | Commencer par la tranche verticale Get Active Document → Select → Extract | Pas de migration : réécriture derrière interfaces |
