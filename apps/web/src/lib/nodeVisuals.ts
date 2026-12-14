import {
  Boxes,
  Braces,
  Calculator,
  Database,
  FileDown,
  FileText,
  Filter,
  GitBranch,
  Globe,
  Layers,
  List,
  MousePointerClick,
  Play,
  ScanSearch,
  Sigma,
  Type,
  type LucideIcon,
} from "lucide-react";
import type { DataType, NodeDescriptor, ParameterSpec } from "./types";

/** Accent color per node category (kept constant across themes). */
export function categoryAccent(category: string | undefined): string {
  const c = (category ?? "").toLowerCase();
  if (c.includes("autocad") || c.includes("cad")) return "#38bdf8"; // sky
  if (c.includes("excel") || c.includes("output") || c.includes("export")) return "#34d399"; // emerald
  if (c.includes("core")) return "#94a3b8"; // slate
  if (c.includes("workflow")) return "#a78bfa"; // violet
  return "#fbbf24"; // amber fallback
}

/** Lucide icon per node type, keyed by descriptor type prefix/name. */
const TYPE_ICONS: Record<string, LucideIcon> = {
  "core.value": Type,
  "core.math": Calculator,
  "core.text.template": FileText,
  "core.json.parse": Braces,
  "core.json.stringify": Braces,
  "core.list.length": List,
  "core.list.filter": Filter,
  "io.export_csv": FileDown,
  "workflow.report": Play,
};

const CATEGORY_ICONS: Record<string, LucideIcon> = {
  document: Database,
  layers: Layers,
  blocks: Boxes,
  selection: MousePointerClick,
  entities: ScanSearch,
  excel: FileDown,
  output: FileDown,
  workflow: GitBranch,
  core: Sigma,
};

export function nodeIcon(nodeType: string, category?: string): LucideIcon {
  if (TYPE_ICONS[nodeType]) return TYPE_ICONS[nodeType];
  const c = (category ?? "").toLowerCase();
  for (const [key, icon] of Object.entries(CATEGORY_ICONS)) {
    if (c.includes(key)) return icon;
  }
  return Globe;
}

/** Port dot color for a data type — mirrors the .port-* CSS classes. */
export function portColor(dataType: string | undefined): string {
  switch ((dataType ?? "any") as DataType | string) {
    case "string": return "#a371f7";
    case "number": return "#58a6ff";
    case "boolean": return "#3fb96f";
    case "list": return "#d29922";
    case "cad-entity": return "#f778ba";
    case "cad-document": return "#39c5cf";
    case "excel": return "#217346";
    case "file": return "#e5534b";
    case "json": return "#bc8cff";
    case "null": return "#6e7681";
    default: return "#8b949e";
  }
}

export function portDotClass(dataType: string | undefined): string {
  const dt = (dataType ?? "any").replace(/[^a-z-]/g, "-");
  return `port-${dt}`;
}

/** Short config summary shown inside the node card (e.g. "count = 10"). */
export function configSummary(
  parameters: Record<string, unknown> | undefined,
  _specs?: ParameterSpec[],
  maxItems = 3,
): string {
  if (!parameters) return "";
  const parts: string[] = [];
  for (const [name, value] of Object.entries(parameters)) {
    if (value === undefined || value === null || value === "") continue;
    let v = String(value);
    if (v.length > 28) v = v.slice(0, 25) + "…";
    parts.push(`${name}=${v}`);
    if (parts.length >= maxItems) break;
  }
  return parts.join("  ");
}

/** Pick the best catalog entry to quick-connect after a node output. */
export function quickAddCandidates(
  descriptors: NodeDescriptor[],
  excludeType?: string,
): NodeDescriptor[] {
  return descriptors
    .filter((d) => d.type !== excludeType && (d.inputs?.length ?? 0) > 0)
    .slice(0, 40);
}
