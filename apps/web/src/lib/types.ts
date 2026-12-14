/** Core domain types — mirror packages/shared/schemas (source of truth). */

export type DataType =
  | "any" | "boolean" | "integer" | "float" | "string"
  | "list" | "dict" | "point2d" | "point3d" | "vector" | "matrix"
  | "geometry" | "cad_entity" | "cad_entity_collection" | "cad_handle"
  | "cad_layer" | "cad_block" | "cad_document" | "selection_set"
  | "data_table" | "excel_workbook" | "excel_worksheet" | "file_path"
  | "json" | "null";

export type ExecutionState =
  | "idle" | "ready" | "running" | "success" | "warning"
  | "error" | "skipped" | "waiting_for_user" | "cancelled";

export type SecurityClass =
  | "read_only" | "write" | "destructive"
  | "external_file" | "script" | "native_code";

export type ExecutionMode = "manual" | "auto" | "simulation" | "batch";

export interface PortSpec {
  name: string;
  data_type: DataType;
  required?: boolean;
  description?: string;
}

export interface ParameterSpec {
  name: string;
  data_type: DataType | "enum" | "string_list";
  default?: unknown;
  required?: boolean;
  description?: string;
  options?: string[];
}

export interface NodeDescriptor {
  type: string;
  name: string;
  description: string;
  category: string;
  icon?: string;
  aliases?: string[];
  security_class: SecurityClass;
  inputs: PortSpec[];
  outputs: PortSpec[];
  parameters?: ParameterSpec[];
  /** True = prototype/simulation only, no real backend yet (UX rule: honesty). */
  mocked?: boolean;
}

export const SECURITY_LABELS: Record<SecurityClass, string> = {
  read_only: "Read-Only",
  write: "Write",
  destructive: "Destructive",
  external_file: "External File",
  script: "Script",
  native_code: "Native Code",
};

export const EXECUTION_STATE_LABELS: Record<ExecutionState, string> = {
  idle: "Idle",
  ready: "Ready",
  running: "Running",
  success: "Success",
  warning: "Warning",
  error: "Error",
  skipped: "Skipped",
  waiting_for_user: "Waiting",
  cancelled: "Cancelled",
};
