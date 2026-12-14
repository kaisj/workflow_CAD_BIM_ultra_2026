import type { NodeDescriptor } from "./types";

/**
 * Seed node catalog. `mocked: true` marks nodes that have no real backend
 * yet — the UI must label them "Maquette"/"Simulation" (charter UX rule).
 * Real CAD nodes arrive with the Phase 3 bridge.
 */
export const NODE_CATALOG: NodeDescriptor[] = [
  {
    type: "cad.document.get_active",
    name: "Get Active Document",
    description: "Returns identity and metadata of the active AutoCAD document.",
    category: "AutoCAD / Document",
    icon: "file-cad",
    aliases: ["active document", "dwg info"],
    security_class: "read_only",
    mocked: true,
    inputs: [],
    outputs: [{ name: "document", data_type: "cad_document" }],
  },
  {
    type: "cad.selection.by_criteria",
    name: "Select by Criteria",
    description: "Non-blocking interactive or filtered entity selection.",
    category: "AutoCAD / Selection",
    icon: "mouse-pointer-2",
    aliases: ["select entities", "filter selection"],
    security_class: "read_only",
    mocked: true,
    inputs: [
      { name: "document", data_type: "cad_document", required: false },
      { name: "filters", data_type: "json", required: false },
    ],
    outputs: [{ name: "selection", data_type: "selection_set" }],
    parameters: [
      { name: "mode", data_type: "enum", options: ["interactive", "all", "window", "polygon", "by_layer", "by_type"], default: "interactive" },
    ],
  },
  {
    type: "cad.entity.extract_properties",
    name: "Extract Properties",
    description: "Extracts handle, layer, geometry and type for each entity.",
    category: "AutoCAD / Entity",
    icon: "list-extract",
    security_class: "read_only",
    mocked: true,
    inputs: [{ name: "selection", data_type: "selection_set" }],
    outputs: [
      { name: "entities", data_type: "list" },
      { name: "table", data_type: "data_table" },
    ],
  },
  {
    type: "python.script",
    name: "Python Script",
    description: "Runs a sandboxed Python script with declared inputs/outputs.",
    category: "Python",
    icon: "code-2",
    security_class: "script",
    mocked: true,
    inputs: [{ name: "input", data_type: "any", required: false }],
    outputs: [{ name: "output", data_type: "any" }],
    parameters: [
      { name: "script", data_type: "string", default: "" },
      { name: "timeout_s", data_type: "integer", default: 30 },
    ],
  },
  {
    type: "excel.export_csv",
    name: "Export CSV",
    description: "Writes a data table to a CSV file (never overwrites silently).",
    category: "Excel / Output",
    icon: "file-spreadsheet",
    security_class: "external_file",
    mocked: true,
    inputs: [{ name: "table", data_type: "data_table" }],
    outputs: [{ name: "file", data_type: "file_path" }],
    parameters: [
      { name: "path", data_type: "string", required: true },
    ],
  },
  {
    type: "workflow.report",
    name: "Execution Report",
    description: "Generates a summary report of the workflow execution.",
    category: "Workflow",
    icon: "clipboard-list",
    security_class: "read_only",
    inputs: [{ name: "results", data_type: "any", required: false }],
    outputs: [{ name: "report", data_type: "json" }],
  },
];

export const NODE_CATALOG_BY_TYPE = new Map(
  NODE_CATALOG.map((d) => [d.type, d])
);

export function searchNodes(query: string): NodeDescriptor[] {
  const q = query.trim().toLowerCase();
  if (!q) return NODE_CATALOG;
  return NODE_CATALOG.filter(
    (d) =>
      d.name.toLowerCase().includes(q) ||
      d.type.toLowerCase().includes(q) ||
      d.category.toLowerCase().includes(q) ||
      (d.aliases ?? []).some((a) => a.includes(q))
  );
}
