import type {
  JSONSchema,
  NewField,
  ObjectJSONSchema,
} from "../types/jsonSchema.ts";
import { isBooleanSchema, isObjectSchema } from "../types/jsonSchema.ts";

export type Property = {
  name: string;
  schema: JSONSchema;
  required: boolean;
};

export function copySchema<T extends JSONSchema>(schema: T): T {
  if (typeof structuredClone === "function") return structuredClone(schema);
  return JSON.parse(JSON.stringify(schema));
}

/**
 * Updates a property in an object schema
 */
export function updateObjectProperty(
  schema: ObjectJSONSchema,
  propertyName: string,
  propertySchema: JSONSchema,
): ObjectJSONSchema {
  if (!isObjectSchema(schema)) return schema;

  const newSchema = copySchema(schema);
  if (!newSchema.properties) {
    newSchema.properties = {};
  }

  newSchema.properties[propertyName] = propertySchema;
  return newSchema;
}

/**
 * Removes a property from an object schema
 */
export function removeObjectProperty(
  schema: ObjectJSONSchema,
  propertyName: string,
): ObjectJSONSchema {
  if (!isObjectSchema(schema) || !schema.properties) return schema;

  const newSchema = copySchema(schema);
  const { [propertyName]: _, ...remainingProps } = newSchema.properties;
  newSchema.properties = remainingProps;

  // Also remove from required array if present
  if (newSchema.required) {
    newSchema.required = newSchema.required.filter(
      (name) => name !== propertyName,
    );
  }

  return newSchema;
}

/**
 * Updates the 'required' status of a property
 */
export function updatePropertyRequired(
  schema: ObjectJSONSchema,
  propertyName: string,
  required: boolean,
): ObjectJSONSchema {
  if (!isObjectSchema(schema)) return schema;

  const newSchema = copySchema(schema);
  if (!newSchema.required) {
    newSchema.required = [];
  }

  if (required) {
    // Add to required array if not already there
    if (!newSchema.required.includes(propertyName)) {
      newSchema.required.push(propertyName);
    }
  } else {
    // Remove from required array
    newSchema.required = newSchema.required.filter(
      (name) => name !== propertyName,
    );
  }

  return newSchema;
}

/**
 * Updates an array schema's items
 */
export function updateArrayItems(
  schema: JSONSchema,
  itemsSchema: JSONSchema,
): JSONSchema {
  if (isObjectSchema(schema) && schema.type === "array") {
    return {
      ...schema,
      items: itemsSchema,
    };
  }
  return schema;
}

/**
 * Creates a schema for a new field
 */
export function createFieldSchema(field: NewField): JSONSchema {
  const { type, description, validation } = field;
  // For pseudo 'ref' type we expect validation to carry a $ref property (or we create an empty placeholder)
  if (type === "ref") {
    const refPath = isObjectSchema(validation) && (validation as any).$ref;
    return {
      ...(description ? { description } : {}),
      ...(refPath ? { $ref: refPath } : { $ref: "#/" }),
    };
  }
  if (isObjectSchema(validation)) {
    return {
      type,
      description,
      ...validation,
    };
  }
  return validation;
}

/**
 * Validates a field name
 */
export function validateFieldName(name: string): boolean {
  if (!name || name.trim() === "") {
    return false;
  }

  // Check that the name doesn't contain invalid characters for property names
  const validNamePattern = /^[a-zA-Z_$][a-zA-Z0-9_$]*$/;
  return validNamePattern.test(name);
}

/**
 * Gets properties from an object schema
 */
export function getSchemaProperties(schema: JSONSchema): Property[] {
  if (!isObjectSchema(schema) || !schema.properties) return [];

  const required = schema.required || [];

  return Object.entries(schema.properties).map(([name, propSchema]) => ({
    name,
    schema: propSchema,
    required: required.includes(name),
  }));
}

/**
 * Gets the items schema from an array schema
 */
export function getArrayItemsSchema(schema: JSONSchema): JSONSchema | null {
  if (isBooleanSchema(schema)) return null;
  if (schema.type !== "array") return null;

  return schema.items || null;
}

/**
 * Checks if a schema has children
 */
export function hasChildren(schema: JSONSchema): boolean {
  if (!isObjectSchema(schema)) return false;

  if (schema.type === "object" && schema.properties) {
    return Object.keys(schema.properties).length > 0;
  }

  if (schema.type === "array" && schema.items && isObjectSchema(schema.items)) {
    return schema.items.type === "object" && !!schema.items.properties;
  }

  return false;
}

/**
 * Decode a single JSON Pointer segment (handling ~0 and ~1 escapes)
 */
export function decodePointerSegment(segment: string): string {
  return segment.replace(/~1/g, "/").replace(/~0/g, "~");
}

/**
 * Resolve a JSON Pointer (limited to #/$defs/... and #/properties/... paths) against a root schema.
 * Returns the targeted schema or undefined if the pointer cannot be resolved.
 * Supports nested traversals like: #/$defs/User/properties/address
 */
export function resolvePointer(root: JSONSchema, pointer: string): JSONSchema | undefined {
  if (!isObjectSchema(root)) return undefined;
  if (!pointer || pointer === "#" || pointer === "#/") return root;
  if (!pointer.startsWith("#/")) return undefined; // only support fragment-rooted pointers
  const segments = pointer.slice(2).split("/").map(decodePointerSegment).filter((s) => s.length > 0);
  let current: JSONSchema = root;
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (!isObjectSchema(current)) return undefined;
    if (seg === "$defs") {
      const key = segments[++i];
      if (!key) return undefined;
      current = current.$defs ? current.$defs[key] : undefined;
      if (current === undefined) return undefined;
      continue;
    }
    if (seg === "properties") {
      const key = segments[++i];
      if (!key) return undefined;
      current = current.properties ? current.properties[key] : undefined;
      if (current === undefined) return undefined;
      continue;
    }
    // Unsupported segment path type
    return undefined;
  }
  return current;
}

/**
 * Immutable update of the schema targeted by the pointer. Returns a NEW root schema.
 * If pointer cannot be resolved, returns the original root unchanged.
 */
export function updatePointer(root: JSONSchema, pointer: string, updatedTarget: JSONSchema): JSONSchema {
  if (!isObjectSchema(root)) return root;
  if (!pointer || pointer === "#" || pointer === "#/") {
    // Replace root entirely
    return updatedTarget;
  }
  if (!pointer.startsWith("#/")) return root;
  const segmentsRaw = pointer.slice(2).split("/").filter((s) => s.length > 0);
  const segments = segmentsRaw.map(decodePointerSegment);
  // We will clone on the path we traverse.
  const newRoot = copySchema(root);
  let current: any = newRoot; // always object schema along path
  let parentContainer: Record<string, JSONSchema> | undefined;
  let parentKey: string | undefined;
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (!isObjectSchema(current)) return root; // bail; original root unchanged
    if (seg === "$defs") {
      const key = segments[++i];
      if (!key) return root;
      current.$defs = { ...(current.$defs || {}) };
      if (!Object.prototype.hasOwnProperty.call(current.$defs, key)) {
        // Cannot create missing target when updating; bail
        return root;
      }
      // Clone next level
      const nextVal = current.$defs[key];
      if (isObjectSchema(nextVal)) {
        current.$defs[key] = copySchema(nextVal);
      }
      parentContainer = current.$defs;
      parentKey = key;
      current = current.$defs[key];
      continue;
    }
    if (seg === "properties") {
      const key = segments[++i];
      if (!key) return root;
      current.properties = { ...(current.properties || {}) };
      if (!Object.prototype.hasOwnProperty.call(current.properties, key)) {
        return root;
      }
      const nextVal = current.properties[key];
      if (isObjectSchema(nextVal)) {
        current.properties[key] = copySchema(nextVal);
      }
      parentContainer = current.properties;
      parentKey = key;
      current = current.properties[key];
      continue;
    }
    // Unsupported path segment
    return root;
  }
  if (parentContainer && parentKey) {
    parentContainer[parentKey] = updatedTarget;
  }
  return newRoot;
}
