#!/usr/bin/env node
/**
 * Generates Zod (TypeScript) and Pydantic (Python) contracts from the
 * JSON Schema sources in packages/shared/schemas/.
 *
 * Supported subset: object/string/number/boolean/array, required, enum,
 * const, $ref (#/definitions/...), additionalProperties:false (strict).
 * Nested anonymous objects become generated classes named
 * <Parent><Prop> (e.g. KJLWorkflowExecutionSettings).
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SCHEMAS_DIR = join(ROOT, "schemas");
const OUT_TS = join(ROOT, "generated");
const OUT_PY = join(
  ROOT, "..", "..", "apps", "backend", "app", "domain", "generated"
);

const toCamel = (s) => s.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
const pascal = (s) =>
  s.split(/[_\-\s]+/).map((w) => w[0].toUpperCase() + w.slice(1)).join("");

// ---------- schema -> typed node tree ----------
function buildNode(schema, defs, nameHint) {
  if (schema.$ref) {
    return { kind: "ref", name: schema.$ref.split("/").pop() };
  }
  if (schema.const !== undefined) return { kind: "literal", value: schema.const };
  if (schema.enum) return { kind: "enum", values: schema.enum };
  switch (schema.type) {
    case "string": return { kind: "string" };
    case "number":
    case "integer": return { kind: "number" };
    case "boolean": return { kind: "boolean" };
    case "array":
      return { kind: "array", items: buildNode(schema.items ?? {}, defs, nameHint) };
    case "object": {
      if (schema.additionalProperties === true || !schema.properties) {
        return { kind: "dict" };
      }
      const props = {};
      for (const [k, v] of Object.entries(schema.properties)) {
        props[k] = buildNode(v, defs, `${nameHint}${pascal(k)}`);
      }
      return {
        kind: "object",
        name: nameHint,
        required: new Set(schema.required ?? []),
        props,
        strict: schema.additionalProperties === false,
      };
    }
    default: return { kind: "unknown" };
  }
}

// Collect named object classes in dependency order (children first).
function collectClasses(rootNode, defs) {
  const classes = new Map(); // name -> node
  const visit = (n) => {
    if (!n || typeof n !== "object") return;
    if (n.kind === "ref") {
      const defName = n.name;
      if (!classes.has(defName)) {
        classes.set(defName, buildNode(defs[defName], defs, defName));
        visit(classes.get(defName));
      }
      return;
    }
    if (n.kind === "object") {
      if (n.name && !classes.has(n.name)) classes.set(n.name, n);
      for (const p of Object.values(n.props ?? {})) visit(p);
      if (n.items) visit(n.items);
    } else if (n.items) visit(n.items);
  };
  visit(rootNode);
  // Order: dependencies first. Simple approach: repeatedly emit classes
  // whose ref-deps are already emitted; fall back to insertion order.
  const emitted = new Set();
  const ordered = [];
  const depsOf = (n) => {
    const deps = new Set();
    const scan = (x) => {
      if (!x || typeof x !== "object") return;
      if (x.kind === "ref") deps.add(x.name);
      if (x.kind === "object" && x.name) deps.add(x.name);
      if (x.kind === "object") Object.values(x.props ?? {}).forEach(scan);
      if (x.items) scan(x.items);
    };
    scan(n);
    deps.delete(n.name);
    return deps;
  };
  const pending = [...classes.entries()];
  while (pending.length) {
    const idx = pending.findIndex(([name, n]) =>
      [...depsOf(n)].every((d) => emitted.has(d) || !classes.has(d))
    );
    const [name, n] = pending.splice(idx === -1 ? 0 : idx, 1)[0];
    ordered.push([name, n]);
    emitted.add(name);
  }
  return ordered;
}

// ---------- Zod ----------
function emitZodExpr(n) {
  switch (n.kind) {
    case "string": return "z.string()";
    case "number": return "z.number()";
    case "boolean": return "z.boolean()";
    case "literal": return `z.literal(${JSON.stringify(n.value)})`;
    case "enum": return `z.enum([${n.values.map((v) => JSON.stringify(v)).join(", ")}])`;
    case "dict": return "z.record(z.string(), z.unknown())";
    case "unknown": return "z.unknown()";
    case "array": return `z.array(${emitZodExpr(n.items)})`;
    case "ref": return `${n.name}Schema`;
    case "object": {
      const fields = Object.entries(n.props).map(([k, v]) => {
        const inner = emitZodExpr(v);
        return `    ${k}: ${inner}${n.required.has(k) ? "" : ".optional()"}`;
      });
      const shape = `{\n${fields.join(",\n")}\n  }`;
      return n.strict ? `z.strictObject(${shape})` : `z.object(${shape})`;
    }
  }
}

function emitZodClass(name, n) {
  if (n.kind !== "object") return "";
  const typeName = name === "KJLWorkflow" || name === "KJLNodeDescriptor" ? name : name;
  return `export const ${name}Schema =\n  ${emitZodExpr(n)};\nexport type ${typeName} = z.infer<typeof ${name}Schema>;`;
}

// ---------- Pydantic ----------
function emitPyType(n) {
  switch (n.kind) {
    case "string": return "str";
    case "number": return "float";
    case "boolean": return "bool";
    case "literal": return `Literal[${JSON.stringify(n.value)}]`;
    case "enum": return `Literal[${n.values.map((v) => JSON.stringify(v)).join(", ")}]`;
    case "dict": return "dict[str, Any]";
    case "unknown": return "Any";
    case "array": return `list[${emitPyType(n.items)}]`;
    case "ref": return n.name;
    case "object": return n.name;
  }
}

function emitPyClass(name, n) {
  if (n.kind !== "object") return "";
  const lines = [`class ${name}(BaseModel):`];
  for (const [k, v] of Object.entries(n.props)) {
    const pyName = toCamel(k);
    const ann = emitPyType(v);
    const needsField = pyName !== k || !n.required.has(k);
    if (n.required.has(k) && pyName === k) {
      lines.push(`    ${pyName}: ${ann}`);
    } else if (n.required.has(k)) {
      lines.push(`    ${pyName}: ${ann} = Field(alias="${k}")`);
    } else if (pyName !== k) {
      lines.push(`    ${pyName}: ${ann} | None = Field(default=None, alias="${k}")`);
    } else {
      lines.push(`    ${pyName}: ${ann} | None = None`);
    }
  }
  if (n.strict) lines.push(`    model_config = ConfigDict(extra="forbid")`);
  return lines.join("\n");
}

// ---------- driver ----------
const files = [
  ["workflow.schema.json", "KJLWorkflow", "workflow"],
  ["node-descriptor.schema.json", "KJLNodeDescriptor", "node_descriptor"],
];

mkdirSync(OUT_TS, { recursive: true });
mkdirSync(OUT_PY, { recursive: true });

for (const [file, rootName, slug] of files) {
  const schema = JSON.parse(readFileSync(join(SCHEMAS_DIR, file), "utf8"));
  const defs = schema.definitions ?? {};
  const rootNode = buildNode(schema, defs, rootName);
  const classes = collectClasses(rootNode, defs);

  // TypeScript
  const tsParts = [
    `// GENERATED from packages/shared/schemas/${file} — do not edit.`,
    `// Regenerate: npm run build:shared`,
    `import { z } from "zod";`,
    ``,
  ];
  for (const [name, n] of classes) {
    tsParts.push(`// ${name}`, emitZodClass(name, n), ``);
  }
  writeFileSync(join(OUT_TS, `${slug}.zod.ts`), tsParts.join("\n"));

  // Python
  const pyParts = [
    `"""GENERATED from packages/shared/schemas/${file} — do not edit.`,
    `Regenerate: npm run build:shared"""`,
    `from __future__ import annotations`,
    `from typing import Any, Literal`,
    `from pydantic import BaseModel, ConfigDict, Field`,
    ``,
  ];
  for (const [name, n] of classes) {
    pyParts.push(emitPyClass(name, n), ``);
  }
  writeFileSync(join(OUT_PY, `${slug}_models.py`), pyParts.join("\n"));

  console.log(`generated ${slug}: ${classes.length} classes`);
}
