import { useEffect, useMemo, useState } from "react";
import type { ObjectJSONSchema, JSONSchema } from "../../../types/jsonSchema.ts";
import { isObjectSchema } from "../../../types/jsonSchema.ts";
import { Input } from "../../ui/input.tsx";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "../../ui/select.tsx";
import { useTranslation } from "../../../hooks/use-translation.ts";
import { resolvePointer, updatePointer } from "../../../lib/schemaEditor.ts";
import TypeEditor from "../TypeEditor.tsx";
import { ChevronDown, ChevronRight } from "lucide-react";

interface RefEditorProps {
	schema: JSONSchema;
	rootSchema?: JSONSchema; // for suggestions & inline editing resolution
	onChange: (schema: ObjectJSONSchema) => void;
	onRootSchemaChange?: (schema: JSONSchema) => void; // enable editing referenced target
	depth?: number;
}

function isObjectLike(schema: JSONSchema | undefined): schema is ObjectJSONSchema {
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
	// Heuristics: schemas describing objects often declare object-specific keywords
	if (!type && (properties || additionalProperties || patternProperties)) return true;
	const combiners = [allOf, anyOf, oneOf].filter(Array.isArray) as JSONSchema[][];
	return combiners.some((list) => list.some((item) => isObjectLike(item)));
}

const POINTER_DEPTH_LIMIT = 8;

function encodePointerSegment(segment: string): string {
	return segment.replace(/~/g, "~0").replace(/\//g, "~1");
}

function buildPointer(basePointer: string, ...segments: string[]): string {
	const baseSegments = basePointer === "#" ? [] : basePointer.slice(2).split("/").filter(Boolean);
	const nextSegments = segments.map(encodePointerSegment);
	const combined = [...baseSegments, ...nextSegments];
	return combined.length === 0 ? "#/" : `#/${combined.join("/")}`;
}

// Recursively collect candidate JSON Pointer paths for suggestions
function collectPointerCandidates(
	schema: JSONSchema,
	pointer = "#",
	acc: Set<string> = new Set(),
	depth = 0,
): Set<string> {
	if (!isObjectSchema(schema) || depth > POINTER_DEPTH_LIMIT) return acc;
	const normalizedPointer = pointer === "#" ? "#/" : pointer;
	if (normalizedPointer !== "#/") {
		acc.add(normalizedPointer);
	}
	if (depth === POINTER_DEPTH_LIMIT) return acc;

	const nextDepth = depth + 1;

	if (schema.$defs) {
		for (const [key, value] of Object.entries(schema.$defs)) {
			const childPointer = buildPointer(normalizedPointer, "$defs", key);
			collectPointerCandidates(value, childPointer, acc, nextDepth);
		}
	}

	if (schema.properties) {
		for (const [key, value] of Object.entries(schema.properties)) {
			const childPointer = buildPointer(normalizedPointer, "properties", key);
			collectPointerCandidates(value, childPointer, acc, nextDepth);
		}
	}

	if (schema.patternProperties) {
		for (const [key, value] of Object.entries(schema.patternProperties)) {
			const childPointer = buildPointer(normalizedPointer, "patternProperties", key);
			collectPointerCandidates(value, childPointer, acc, nextDepth);
		}
	}

	if (schema.additionalProperties && isObjectSchema(schema.additionalProperties)) {
		const childPointer = buildPointer(normalizedPointer, "additionalProperties");
		collectPointerCandidates(schema.additionalProperties, childPointer, acc, nextDepth);
	}

	if (schema.items && isObjectSchema(schema.items)) {
		const childPointer = buildPointer(normalizedPointer, "items");
		collectPointerCandidates(schema.items, childPointer, acc, nextDepth);
	}

	if (schema.prefixItems) {
		schema.prefixItems.forEach((item, index) => {
			const childPointer = buildPointer(normalizedPointer, "prefixItems", String(index));
			collectPointerCandidates(item, childPointer, acc, nextDepth);
		});
	}

	if (schema.unevaluatedItems && isObjectSchema(schema.unevaluatedItems)) {
		const childPointer = buildPointer(normalizedPointer, "unevaluatedItems");
		collectPointerCandidates(schema.unevaluatedItems, childPointer, acc, nextDepth);
	}

	if (schema.contains && isObjectSchema(schema.contains)) {
		const childPointer = buildPointer(normalizedPointer, "contains");
		collectPointerCandidates(schema.contains, childPointer, acc, nextDepth);
	}

	if (schema.dependentSchemas) {
		for (const [key, value] of Object.entries(schema.dependentSchemas)) {
			const childPointer = buildPointer(normalizedPointer, "dependentSchemas", key);
			collectPointerCandidates(value, childPointer, acc, nextDepth);
		}
	}

	if (schema.unevaluatedProperties && isObjectSchema(schema.unevaluatedProperties)) {
		const childPointer = buildPointer(normalizedPointer, "unevaluatedProperties");
		collectPointerCandidates(schema.unevaluatedProperties, childPointer, acc, nextDepth);
	}

	const combiners: Array<["allOf" | "anyOf" | "oneOf", JSONSchema[] | undefined]> = [
		["allOf", schema.allOf],
		["anyOf", schema.anyOf],
		["oneOf", schema.oneOf],
	];
	for (const [keyword, list] of combiners) {
		if (!list) continue;
		list.forEach((item, index) => {
			const childPointer = buildPointer(normalizedPointer, keyword, String(index));
			collectPointerCandidates(item, childPointer, acc, nextDepth);
		});
	}

	if (schema.if) {
		collectPointerCandidates(schema.if, buildPointer(normalizedPointer, "if"), acc, nextDepth);
	}
	if (schema.then) {
		collectPointerCandidates(schema.then, buildPointer(normalizedPointer, "then"), acc, nextDepth);
	}
	if (schema.else) {
		collectPointerCandidates(schema.else, buildPointer(normalizedPointer, "else"), acc, nextDepth);
	}

	return acc;
}

const RefEditor: React.FC<RefEditorProps> = ({
	schema,
	rootSchema,
	onChange,
	onRootSchemaChange,
	depth = 0,
}) => {
	const t = useTranslation();
	const currentRef =
		isObjectSchema(schema) &&
		Object.prototype.hasOwnProperty.call(schema, "$ref")
			? schema.$ref || "#/"
			: "#/";

	const suggestions = useMemo<string[]>(() => {
		const sourceSchema = rootSchema ?? schema;
		if (!isObjectSchema(sourceSchema)) return [];
		const candidates = collectPointerCandidates(sourceSchema, "#", new Set(["#/"]));
		const resolved = new Set<string>();
		for (const pointer of candidates) {
			const target = resolvePointer(sourceSchema, pointer);
			if (isObjectLike(target)) {
				resolved.add(pointer);
			}
		}
		if (typeof currentRef === "string" && currentRef.startsWith("#/")) {
			resolved.add(currentRef);
		}
		return Array.from(resolved).sort();
	}, [rootSchema, schema, currentRef]);

	useEffect(() => {
		if (suggestions.length > 0) {
			// Helps surface which object pointers are available for $ref selection
			console.debug("$ref suggestions", suggestions);
		}
	}, [suggestions]);

	const updateRef = (value: string) => {
		onChange({ $ref: value || "#/" });
	};

	// Inline target resolution
	const targetSchema = useMemo(() => {
		if (!rootSchema) return undefined;
		return resolvePointer(rootSchema, currentRef);
	}, [rootSchema, currentRef]);

	const [expanded, setExpanded] = useState(false);

	const handleTargetChange = (updated: ObjectJSONSchema) => {
		if (!rootSchema || !onRootSchemaChange) return;
		const newRoot = updatePointer(rootSchema, currentRef, updated);
		onRootSchemaChange(newRoot);
	};

	return (
		<div className="space-y-2">
			<label className="text-xs font-medium flex items-center gap-2">
				{t.refPathLabel}
				<span className="text-[10px] font-normal text-muted-foreground">
					{t.refPathDescription}
				</span>
			</label>
			<div className="flex gap-2">
				<Input
					value={currentRef}
					onChange={(e) => updateRef(e.target.value.trim())}
					placeholder={t.refPathPlaceholder}
					className="text-xs font-mono flex-1"
				/>
				{suggestions.length > 0 && (
					<Select
						value={suggestions.includes(currentRef) ? currentRef : undefined}
						onValueChange={updateRef}
					>
						<SelectTrigger aria-label={t.refPathLabel} className="w-48 h-8 text-xs font-mono">
							<SelectValue placeholder={t.refPathLabel} />
						</SelectTrigger>
						<SelectContent className="text-xs font-mono">
							{suggestions.map((s) => (
								<SelectItem key={s} value={s} className="text-xs font-mono">
									{s}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				)}
			</div>
			<div className="text-[10px] text-muted-foreground space-y-1">
				<p>Examples:</p>
				<code className="block">#/$defs/User</code>
				<code className="block">#/properties/address</code>
			</div>
			{targetSchema && isObjectSchema(targetSchema) && (
				<div className="mt-2 border rounded-md bg-muted/30">
					<button
						type="button"
						className="flex items-center w-full text-left px-2 py-1 text-xs hover:bg-muted/50"
						onClick={() => setExpanded((e) => !e)}
					>
						{expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />} 
						<span className="ml-1 font-mono truncate" title={currentRef}>{currentRef}</span>
						<span className="ml-auto text-[10px] italic opacity-70">
							{expanded ? "collapse" : "edit referenced object"}
						</span>
					</button>
					{expanded && (
						<div className="p-2 pt-0 animate-in">
							<TypeEditor
								schema={targetSchema}
								validationNode={undefined}
								onChange={handleTargetChange}
								depth={depth + 1}
								rootSchema={rootSchema}
							/>
						</div>
					)}
				</div>
			)}
			{!targetSchema && currentRef !== "#/" && (
				<div className="text-[10px] text-destructive/70">
					Unresolved reference: <code className="font-mono">{currentRef}</code>
				</div>
			)}
		</div>
	);
};

export default RefEditor;
