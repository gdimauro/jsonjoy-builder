import { lazy, Suspense } from "react";
import type { JSONSchema, ObjectJSONSchema } from "../../types/jsonSchema.ts";
import { getEffectiveSchemaType } from "../../types/jsonSchema.ts";
import type { ValidationTreeNode } from "../../types/validation.ts";

// Lazy load specific type editors to avoid circular dependencies
const StringEditor = lazy(() => import("./types/StringEditor.tsx"));
const NumberEditor = lazy(() => import("./types/NumberEditor.tsx"));
const BooleanEditor = lazy(() => import("./types/BooleanEditor.tsx"));
const ObjectEditor = lazy(() => import("./types/ObjectEditor.tsx"));
const ArrayEditor = lazy(() => import("./types/ArrayEditor.tsx"));
const RefEditor = lazy(() => import("./types/RefEditor.tsx"));

export interface TypeEditorProps {
  schema: JSONSchema;
  validationNode: ValidationTreeNode | undefined;
  onChange: (schema: ObjectJSONSchema) => void;
  depth?: number;
  rootSchema?: JSONSchema; // for $ref suggestions
  onRootSchemaChange?: (schema: JSONSchema) => void; // for inline ref target edits
}

const TypeEditor: React.FC<TypeEditorProps> = ({
  schema,
  validationNode,
  onChange,
  depth = 0,
  rootSchema,
  onRootSchemaChange,
}) => {
  const effectiveType = getEffectiveSchemaType(schema);

  return (
    <Suspense fallback={<div>Loading editor...</div>}>
      {effectiveType === "string" && (
        <StringEditor
          schema={schema}
          onChange={onChange}
          depth={depth}
          validationNode={validationNode}
        />
      )}
      {effectiveType === "number" && (
        <NumberEditor
          schema={schema}
          onChange={onChange}
          depth={depth}
          validationNode={validationNode}
        />
      )}
      {effectiveType === "integer" && (
        <NumberEditor
          schema={schema}
          onChange={onChange}
          depth={depth}
          validationNode={validationNode}
          integer
        />
      )}
      {effectiveType === "boolean" && (
        <BooleanEditor
          schema={schema}
          onChange={onChange}
          depth={depth}
          validationNode={validationNode}
        />
      )}
      {effectiveType === "object" && (
        <ObjectEditor
          schema={schema}
          onChange={onChange}
          depth={depth}
          validationNode={validationNode}
          rootSchema={rootSchema}
          onRootSchemaChange={onRootSchemaChange}
        />
      )}
      {effectiveType === "array" && (
        <ArrayEditor
          schema={schema}
          onChange={onChange}
          depth={depth}
          validationNode={validationNode}
          rootSchema={rootSchema}
          onRootSchemaChange={onRootSchemaChange}
        />
      )}
      {effectiveType === "ref" && (
        <RefEditor
          schema={schema}
          onChange={onChange}
          rootSchema={rootSchema || schema}
          onRootSchemaChange={onRootSchemaChange}
          depth={depth}
        />
      )}
    </Suspense>
  );
};

export default TypeEditor;
