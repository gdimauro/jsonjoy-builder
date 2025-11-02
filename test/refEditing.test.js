import assert from "node:assert";
import { describe, test } from "node:test";
import { resolvePointer, updatePointer } from "../src/lib/schemaEditor.ts";
import { getEffectiveSchemaType } from "../src/types/jsonSchema.ts";

/**
 * Tests focused on $ref pseudo type handling and pointer resolution/update utilities.
 */

describe("$ref Editing", () => {
  test("effective type should be ref when $ref key exists", () => {
    const schema = { $ref: "#/$defs/User" };
    assert.strictEqual(getEffectiveSchemaType(schema), "ref");
  });

  test("resolvePointer should find $defs entry", () => {
    const root = {
      type: "object",
      $defs: {
        User: { type: "object", properties: { name: { type: "string" } } },
      },
    };
    const target = resolvePointer(root, "#/$defs/User");
    assert.ok(target, "Should resolve pointer");
    assert.strictEqual(target.properties.name.type, "string");
  });

  test("resolvePointer should find nested property", () => {
    const root = {
      type: "object",
      properties: {
        address: {
          type: "object",
          properties: { street: { type: "string" } },
        },
      },
    };
    const target = resolvePointer(root, "#/properties/address/properties/street");
    assert.ok(target, "Should resolve nested property pointer");
    assert.strictEqual(target.type, "string");
  });

  test("updatePointer should immutably update target schema", () => {
    const root = {
      type: "object",
      $defs: {
        User: { type: "object", properties: { name: { type: "string" } } },
      },
    };
    const updatedUser = { type: "object", properties: { name: { type: "string" }, age: { type: "integer" } }, required: ["name", "age"] };
    const newRoot = updatePointer(root, "#/$defs/User", updatedUser);
    assert.notStrictEqual(newRoot, root, "Root should be new object");
    assert.strictEqual(newRoot.$defs.User.properties.age.type, "integer");
    assert.deepStrictEqual(newRoot.$defs.User.required, ["name", "age"]);
    // Original root should remain unchanged
    assert.strictEqual(root.$defs.User.properties.age, undefined);
  });

  test("updatePointer should not create missing path entries", () => {
    const root = { type: "object" };
    const newRoot = updatePointer(root, "#/$defs/Missing", { type: "string" });
    assert.strictEqual(newRoot, root, "Unchanged when path missing");
  });
});
