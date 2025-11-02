const schema = {
  $schema: "https://json-schema.org/draft-07/schema",
  type: "object",
  properties: {
    person: {
      type: "object",
      description: "Personal information",
      properties: {
        firstName: { type: "string" },
        lastName: { type: "string" },
        age: { type: "number" },
        isEmployed: { type: "boolean" },
        test: { type: "ref" },
      },
      required: ["firstName", "lastName"],
    },
    address: {
      type: "object",
      description: "Address information",
      properties: {
        street: { type: "string" },
        city: { type: "string" },
        zipCode: { type: "string" },
      },
    },
    hobbies: {
      type: "array",
      description: "List of hobbies",
      items: {
        type: "object",
        properties: {
          name: { type: "string" },
          yearsExperience: { type: "number" },
        },
      },
    },
  },
  required: ["person"],
};

function isObjectSchema(schema) {
  return typeof schema !== "boolean";
}

function isObjectLike(schema) {
  if (!schema || !isObjectSchema(schema)) return false;
  const {
    type,
    properties,
    additionalProperties,
    patternProperties,
    allOf,
    anyOf,
    oneOf,
  } = schema;
  if (type === "object") return true;
  if (Array.isArray(type) && type.includes("object")) return true;
  if (!type && (properties || additionalProperties || patternProperties)) return true;
  const combiners = [allOf, anyOf, oneOf].filter(Array.isArray);
  return combiners.some((list) => list.some((item) => isObjectLike(item)));
}

const POINTER_DEPTH_LIMIT = 8;

function encodePointerSegment(segment) {
  return segment.replace(/~/g, "~0").replace(/\//g, "~1");
}

function buildPointer(basePointer, ...segments) {
  const baseSegments = basePointer === "#" ? [] : basePointer.slice(2).split("/").filter(Boolean);
  const nextSegments = segments.map(encodePointerSegment);
  const combined = [...baseSegments, ...nextSegments];
  return combined.length === 0 ? "#/" : `#/${combined.join("/")}`;
}

function collectObjectPointers(schema, pointer = "#", acc = new Set(), depth = 0) {
  if (!isObjectSchema(schema) || depth > POINTER_DEPTH_LIMIT) return acc;
  const normalizedPointer = pointer === "#" ? "#/" : pointer;
  if (normalizedPointer !== "#/" && isObjectLike(schema)) {
    acc.add(normalizedPointer);
  }
  if (depth === POINTER_DEPTH_LIMIT) return acc;

  const nextDepth = depth + 1;

  if (schema.$defs) {
    for (const [key, value] of Object.entries(schema.$defs)) {
      const childPointer = buildPointer(normalizedPointer, "$defs", key);
      collectObjectPointers(value, childPointer, acc, nextDepth);
    }
  }

  if (schema.properties) {
    for (const [key, value] of Object.entries(schema.properties)) {
      const childPointer = buildPointer(normalizedPointer, "properties", key);
      collectObjectPointers(value, childPointer, acc, nextDepth);
    }
  }

  if (schema.patternProperties) {
    for (const [key, value] of Object.entries(schema.patternProperties)) {
      const childPointer = buildPointer(normalizedPointer, "patternProperties", key);
      collectObjectPointers(value, childPointer, acc, nextDepth);
    }
  }

  if (schema.additionalProperties && isObjectSchema(schema.additionalProperties)) {
    const childPointer = buildPointer(normalizedPointer, "additionalProperties");
    collectObjectPointers(schema.additionalProperties, childPointer, acc, nextDepth);
  }

  if (schema.items && isObjectSchema(schema.items)) {
    const childPointer = buildPointer(normalizedPointer, "items");
    collectObjectPointers(schema.items, childPointer, acc, nextDepth);
  }

  if (schema.prefixItems) {
    schema.prefixItems.forEach((item, index) => {
      const childPointer = buildPointer(normalizedPointer, "prefixItems", String(index));
      collectObjectPointers(item, childPointer, acc, nextDepth);
    });
  }

  if (schema.unevaluatedItems && isObjectSchema(schema.unevaluatedItems)) {
    const childPointer = buildPointer(normalizedPointer, "unevaluatedItems");
    collectObjectPointers(schema.unevaluatedItems, childPointer, acc, nextDepth);
  }

  if (schema.contains && isObjectSchema(schema.contains)) {
    const childPointer = buildPointer(normalizedPointer, "contains");
    collectObjectPointers(schema.contains, childPointer, acc, nextDepth);
  }

  if (schema.dependentSchemas) {
    for (const [key, value] of Object.entries(schema.dependentSchemas)) {
      const childPointer = buildPointer(normalizedPointer, "dependentSchemas", key);
      collectObjectPointers(value, childPointer, acc, nextDepth);
    }
  }

  if (schema.unevaluatedProperties && isObjectSchema(schema.unevaluatedProperties)) {
    const childPointer = buildPointer(normalizedPointer, "unevaluatedProperties");
    collectObjectPointers(schema.unevaluatedProperties, childPointer, acc, nextDepth);
  }

  const combiners = [
    ["allOf", schema.allOf],
    ["anyOf", schema.anyOf],
    ["oneOf", schema.oneOf],
  ];
  for (const [keyword, list] of combiners) {
    if (!list) continue;
    list.forEach((item, index) => {
      const childPointer = buildPointer(normalizedPointer, keyword, String(index));
      collectObjectPointers(item, childPointer, acc, nextDepth);
    });
  }

  if (schema.if) {
    collectObjectPointers(schema.if, buildPointer(normalizedPointer, "if"), acc, nextDepth);
  }
  if (schema.then) {
    collectObjectPointers(schema.then, buildPointer(normalizedPointer, "then"), acc, nextDepth);
  }
  if (schema.else) {
    collectObjectPointers(schema.else, buildPointer(normalizedPointer, "else"), acc, nextDepth);
  }

  return acc;
}

const collected = Array.from(collectObjectPointers(schema)).sort();
console.log(collected);
NODE
