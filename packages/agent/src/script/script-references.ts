/**
 * Reference values: how a script names a value an earlier step offers, and how
 * the host turns one into the token a config stores.
 *
 * A script never writes `{{@nodeId:Label.path}}` itself. It asks the builder
 * for a reference (`start.ref("email")`, `lookup.ref("data.id")`,
 * `entity.ref("status")`), and the prelude answers a reference object whose
 * text is a marker naming the source and the path, under a nonce fresh for
 * each run. The marker is what a reference becomes when the script puts it in
 * a template literal or passes it as a value, so text that mixes words and
 * references arrives as one string. Making a reference calls nothing on the
 * host, so the host checks a marker where it is used: `checkReference` applies
 * the checks a reference needs on its own, and `resolveReference` then looks
 * it up in what `referencesForNode` offers the step that reads it, which is
 * the same answer `list_references` gives, and writes that entry's token. A
 * reference the step cannot read is refused with the reason, and text typed
 * to look like a token is refused outright.
 */

import {
  type ExtensionCatalog,
  findAction,
} from "@wfgraph/shared/extensions/catalog";
import { parseEntityStateConditionPath } from "@wfgraph/shared/conditions/condition-model";
import { isGroupNode } from "@wfgraph/shared/graph/group-boundary";
import { actionTypeOf } from "@wfgraph/shared/graph/node-config";
import { getNodeDisplayName } from "@wfgraph/shared/graph/node-display";
import {
  ENTITY_STATE_SOURCE_ID,
  findTemplateTokens,
  formatTemplateToken,
} from "@wfgraph/shared/graph/node-references";
import type { WorkflowNode } from "@wfgraph/shared/graph/types";
import { upstreamNodeIds } from "@wfgraph/shared/graph/upstream-nodes";
import { workflowStepNumbers } from "@wfgraph/shared/graph/workflow-outline";
import { isBlank } from "@wfgraph/shared/types/string";
import type { AgentDocument } from "#src/document";
import { explainArrivingEventChange } from "#src/tools/reference-diagnosis";
import { referencesForNode } from "#src/tools/reference-tools";

/** Where a reference reads from: a step's output, the Arriving Event, or Entity State. */
export type ReferenceSource =
  | { readonly kind: "step"; readonly nodeId: string }
  | { readonly kind: "start" }
  | { readonly kind: "entity" };

export type ScriptReference = {
  readonly source: ReferenceSource;
  /** The dotted field path under the source, never empty. */
  readonly path: string;
};

/** One value a step can read, as `referencesForNode` answers it. */
export type ReadableEntry = NonNullable<
  ReturnType<typeof referencesForNode>
>[number];

export type Resolution<A> =
  | { readonly ok: true; readonly value: A }
  | { readonly ok: false; readonly reason: string };

/** The most entries a refusal lists when it names what would have been readable. */
const LISTED_ALTERNATIVES = 15;

/**
 * How one script run reads its reference markers. A marker is
 * `⟦wfref:<nonce>:<source>:<id>:<path>⟧`, where `source` is `start`,
 * `entity` or `step`, `id` is the step's node id (empty for the other two),
 * and `id` and `path` are written with `encodeURIComponent`, so neither can
 * hold `:` or `⟧`. The prelude writes markers in this form, and
 * `referenceMarker` is the same encoding on the host. The nonce is fresh for
 * each run, so a marker from an earlier run does not read.
 */
export type ReferenceMarkers = {
  /** The nonce this run's prelude writes into every marker. */
  readonly nonce: string;
  /**
   * The reference a marker carries, or undefined for a marker of another run
   * or text that does not decode.
   */
  readonly read: (marker: string) => ScriptReference | undefined;
};

/** Every piece of text shaped like a marker, valid or not. */
export const MARKER_PATTERN = /⟦wfref:[^⟧]*⟧/gu;

const MARKER_PARTS =
  /^⟦wfref:([A-Za-z0-9]+):(start|entity|step):([^:⟧]*):([^:⟧]*)⟧$/u;

/** `decodeURIComponent`, answering undefined for text it cannot decode. */
function decodedPart(text: string): string | undefined {
  try {
    return decodeURIComponent(text);
  } catch {
    return undefined;
  }
}

export function referenceMarkers(nonce: string): ReferenceMarkers {
  return {
    nonce,
    read: (marker) => {
      const match = MARKER_PARTS.exec(marker);
      if (match?.[1] !== nonce) {
        return undefined;
      }
      const [, , kind, encodedId = "", encodedPath = ""] = match;
      const id = decodedPart(encodedId);
      const path = decodedPart(encodedPath);
      if (id === undefined || path === undefined) {
        return undefined;
      }
      if (kind === "step") {
        return id === ""
          ? undefined
          : { source: { kind: "step", nodeId: id }, path };
      }
      if (id !== "") {
        return undefined;
      }
      return kind === "start"
        ? { source: { kind: "start" }, path }
        : { source: { kind: "entity" }, path };
    },
  };
}

/** The marker the prelude writes for `reference` in the run whose nonce is `nonce`. */
export function referenceMarker(input: {
  readonly nonce: string;
  readonly reference: ScriptReference;
}): string {
  const { source, path } = input.reference;
  const id = source.kind === "step" ? source.nodeId : "";
  return `⟦wfref:${input.nonce}:${source.kind}:${encodeURIComponent(id)}:${encodeURIComponent(path)}⟧`;
}

/** One run of literal text or one reference, in the order a string holds them. */
export type TextPiece =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "reference"; readonly reference: ScriptReference };

/**
 * A string from the script read as text and references. `where` names the
 * field in a refusal, such as `config key body`.
 */
export function readScriptText(input: {
  readonly text: string;
  readonly markers: ReferenceMarkers;
  readonly where: string;
}): Resolution<readonly TextPiece[]> {
  const pieces: TextPiece[] = [];
  let cursor = 0;
  for (const match of input.text.matchAll(MARKER_PATTERN)) {
    const reference = input.markers.read(match[0]);
    if (reference === undefined) {
      return {
        ok: false,
        reason: `${input.where} holds a reference that this script run did not create. Get each reference from start.ref, entity.ref or a step's ref in the same script.`,
      };
    }
    if (match.index > cursor) {
      pieces.push({
        kind: "text",
        text: input.text.slice(cursor, match.index),
      });
    }
    pieces.push({ kind: "reference", reference });
    cursor = match.index + match[0].length;
  }
  if (cursor < input.text.length) {
    pieces.push({ kind: "text", text: input.text.slice(cursor) });
  }

  const typed = pieces.flatMap((piece) =>
    piece.kind === "text"
      ? (typedTokenReason({ text: piece.text, where: input.where }) ?? [])
      : []
  );
  const [reason] = typed;
  return reason === undefined
    ? { ok: true, value: pieces }
    : { ok: false, reason };
}

/**
 * The refusal for literal text typed to look like a token or a marker, or
 * undefined for text that does not. A script names a value through a
 * reference object, so `{{` or `}}` in its text is never taken as a token.
 */
export function typedTokenReason(input: {
  readonly text: string;
  readonly where: string;
}): string | undefined {
  return /\{\{|\}\}/u.test(input.text) || input.text.includes("⟦wfref")
    ? `${input.where} holds text typed to look like a reference, with {{ or }}. Typed reference text is refused. Pass a reference value instead, such as start.ref("email") or a step's ref("path"), inside a template literal when it sits among words.`
    : undefined;
}

/** Whether a string holds any reference marker, valid or not. */
export function holdsReference(text: string): boolean {
  return text.includes("⟦wfref");
}

/**
 * How a refusal names a node: its step number and label, as the editor's
 * outline prints them, or the Lifecycle Node by that name.
 */
export function stepName(input: {
  readonly node: WorkflowNode;
  readonly document: AgentDocument;
  readonly catalog: ExtensionCatalog;
}): string {
  if (input.node.data.type === "lifecycle") {
    return "the Lifecycle Node";
  }
  const label = JSON.stringify(getNodeDisplayName(input.catalog, input.node));
  const number = workflowStepNumbers({
    nodes: input.document.nodes,
    edges: input.document.edges,
    catalog: input.catalog,
  }).get(input.node.id);
  return number === undefined ? `step ${label}` : `step ${number} ${label}`;
}

/** The script code that reads one entry, for `readable` and for a refusal's list. */
export function codeForEntry(input: {
  readonly entry: Pick<ReadableEntry, "sourceNodeId" | "path">;
  readonly document: AgentDocument;
}): string {
  const { entry } = input;
  if (entry.sourceNodeId === ENTITY_STATE_SOURCE_ID) {
    const fieldPath =
      parseEntityStateConditionPath(entry.path)?.fieldPath ?? entry.path;
    return `entity.ref(${JSON.stringify(fieldPath)})`;
  }
  const source = input.document.nodes.find(
    (node) => node.id === entry.sourceNodeId
  );
  return source?.data.type === "lifecycle"
    ? `start.ref(${JSON.stringify(entry.path)})`
    : `(await step(${JSON.stringify(entry.sourceNodeId)})).ref(${JSON.stringify(entry.path)})`;
}

/**
 * A stored config string with each token written as the script code that
 * produces it, inside `${...}`, so a script editing the text can paste it into
 * a template literal. Text with no token is answered unchanged.
 */
export function configTextAsScript(input: {
  readonly text: string;
  readonly document: AgentDocument;
}): string {
  const tokens = findTemplateTokens(input.text);
  if (tokens.length === 0) {
    return input.text;
  }
  let rendered = "";
  let cursor = 0;
  for (const token of tokens) {
    rendered += input.text.slice(cursor, token.start);
    // A token for Entity State carries the raw State path, where an entry
    // carries the qualified Condition path, so it is written directly.
    const code =
      token.nodeId === ENTITY_STATE_SOURCE_ID
        ? `entity.ref(${JSON.stringify(token.fieldPath)})`
        : codeForEntry({
            entry: { sourceNodeId: token.nodeId, path: token.fieldPath },
            document: input.document,
          });
    rendered += `\${${code}}`;
    cursor = token.end;
  }
  return rendered + input.text.slice(cursor);
}

function listed(values: readonly string[]): string {
  const shown = values.slice(0, LISTED_ALTERNATIVES).join(", ");
  return values.length > LISTED_ALTERNATIVES
    ? `${shown}, and ${values.length - LISTED_ALTERNATIVES} more (readable(step) lists them all)`
    : shown;
}

function entryMatches(
  entry: ReadableEntry,
  reference: ScriptReference,
  sourceNodeId: string
): boolean {
  if (reference.source.kind === "entity") {
    return (
      entry.sourceNodeId === ENTITY_STATE_SOURCE_ID &&
      parseEntityStateConditionPath(entry.path)?.fieldPath === reference.path
    );
  }
  return entry.sourceNodeId === sourceNodeId && entry.path === reference.path;
}

/**
 * A reference as it reads on its own, before any step reads it: its path is
 * not blank, its step is still in the workflow and is no Group, and the path
 * is one the step's action declares as output. A reference to the Lifecycle
 * Node is answered as a start reference. The prelude makes a reference
 * without asking the host, so these checks run wherever a marker is used.
 */
export function checkReference(input: {
  readonly reference: ScriptReference;
  readonly document: AgentDocument;
  readonly catalog: ExtensionCatalog;
}): Resolution<ScriptReference> {
  const { reference, document, catalog } = input;
  const { source, path } = reference;
  if (isBlank(path)) {
    return {
      ok: false,
      reason: 'ref needs a field path, such as ref("email").',
    };
  }
  if (source.kind !== "step") {
    return { ok: true, value: reference };
  }
  const node = document.nodes.find(
    (candidate) => candidate.id === source.nodeId
  );
  if (!node) {
    return {
      ok: false,
      reason:
        "ref: that step is no longer in the workflow. Call workflow() to see what it holds.",
    };
  }
  if (node.data.type === "lifecycle") {
    return { ok: true, value: { source: { kind: "start" }, path } };
  }
  if (isGroupNode(node)) {
    return { ok: false, reason: "A Group has no output to read." };
  }
  const action = findAction(catalog, actionTypeOf(node) ?? "");
  const outputs = action?.outputFields ?? [];
  const declared =
    action === undefined ||
    outputs.some(
      (field) =>
        field.path === path ||
        (field.valueType !== undefined && path.startsWith(`${field.path}.`))
    );
  if (declared) {
    return { ok: true, value: reference };
  }
  const name = stepName({ node, document, catalog });
  const paths = outputs
    .filter((field) => field.hidden !== true)
    .map((field) => field.path);
  return {
    ok: false,
    reason:
      paths.length === 0
        ? `${name} has no output fields to read.`
        : `${name} has no output field at that path. Its output fields are ${paths.join(", ")}.`,
  };
}

/**
 * The entry `target` reads for `reference`, or the sentence saying why it
 * cannot read it and what it could read from that source instead.
 */
export function resolveReference(input: {
  readonly reference: ScriptReference;
  readonly targetNodeId: string;
  readonly document: AgentDocument;
  readonly catalog: ExtensionCatalog;
}): Resolution<ReadableEntry> {
  const { document, catalog } = input;
  const checked = checkReference(input);
  if (!checked.ok) {
    return checked;
  }
  const reference = checked.value;
  const target = document.nodes.find((node) => node.id === input.targetNodeId);
  if (!target) {
    return {
      ok: false,
      reason: "The step that would read this value is not in the workflow.",
    };
  }
  const targetName = stepName({ node: target, document, catalog });
  const available =
    referencesForNode({ nodeId: target.id, document, catalog }) ?? [];

  if (reference.source.kind === "entity") {
    const match = available.find((entry) => entryMatches(entry, reference, ""));
    if (match) {
      return { ok: true, value: match };
    }
    const fields = available
      .filter(
        (entry) =>
          entry.sourceNodeId === ENTITY_STATE_SOURCE_ID && entry.hidden !== true
      )
      .map(
        (entry) =>
          parseEntityStateConditionPath(entry.path)?.fieldPath ?? entry.path
      );
    return {
      ok: false,
      reason:
        fields.length === 0
          ? `${targetName} cannot read Entity State, because the workflow tracks no Entity. Set track in setStart first.`
          : `The tracked Entity has no State field at that path. Its fields are ${listed(fields)}.`,
    };
  }

  const source =
    reference.source.kind === "start"
      ? document.nodes.find((node) => node.data.type === "lifecycle")
      : document.nodes.find(
          (node) =>
            reference.source.kind === "step" &&
            node.id === reference.source.nodeId
        );
  if (!source) {
    return {
      ok: false,
      reason:
        reference.source.kind === "start"
          ? "The workflow has no Lifecycle Node yet, so there is no start Event to read. Call setStart first."
          : "The step this reference reads from is no longer in the workflow.",
    };
  }

  const match = available.find((entry) =>
    entryMatches(entry, reference, source.id)
  );
  if (match) {
    return { ok: true, value: match };
  }

  const sourceName =
    reference.source.kind === "start"
      ? "the start Event"
      : stepName({ node: source, document, catalog });
  if (source.id === target.id) {
    return { ok: false, reason: `${targetName} cannot read its own output.` };
  }
  if (!upstreamNodeIds(target.id, document.edges).has(source.id)) {
    const connected = document.edges.some((edge) => edge.target === target.id);
    return {
      ok: false,
      reason: connected
        ? `${targetName} cannot read ${sourceName}, because ${sourceName} does not run before it. A step reads only from steps above it, so connect it below ${sourceName}, directly or through other steps.`
        : `${targetName} is not connected yet, so it can read nothing. Give it after (or connect it) so it runs below ${sourceName}.`,
    };
  }

  const offered = available
    .filter(
      (entry) => entry.sourceNodeId === source.id && entry.hidden !== true
    )
    .map((entry) => entry.path);
  if (reference.source.kind === "start") {
    const because = explainArrivingEventChange({
      token: formatTemplateToken({
        nodeId: source.id,
        nodeLabel: source.data.label,
        fieldPath: reference.path,
      }),
      nodeId: target.id,
      document,
      catalog,
    });
    if (because) {
      return {
        ok: false,
        reason: `${targetName} cannot read that start Event field. ${because} To read it from a step output, search actions() for a lookup whose output carries that value, add it above the Wait, and read the lookup's output with its ref.`,
      };
    }
    return {
      ok: false,
      reason:
        offered.length === 0
          ? `${targetName} can read no start Event field: no Event that reaches it carries a payload field.`
          : `No Event that reaches ${targetName} carries a payload field at that path. The start Event fields it can read are ${listed(offered)}.`,
    };
  }
  return {
    ok: false,
    reason:
      offered.length === 0
        ? `${sourceName} offers ${targetName} no output fields.`
        : `${sourceName} offers ${targetName} no output at that path. Its output fields are ${listed(offered)}.`,
  };
}

/**
 * A string from the script with each reference replaced by the token the
 * target reads it through, or the refusal of the first one it cannot read.
 */
export function resolveScriptText(input: {
  readonly text: string;
  readonly targetNodeId: string;
  readonly document: AgentDocument;
  readonly catalog: ExtensionCatalog;
  readonly markers: ReferenceMarkers;
  readonly where: string;
}): Resolution<string> {
  const reading = readScriptText(input);
  if (!reading.ok) {
    return reading;
  }
  let resolved = "";
  for (const piece of reading.value) {
    if (piece.kind === "text") {
      resolved += piece.text;
      continue;
    }
    const entry = resolveReference({ ...input, reference: piece.reference });
    if (!entry.ok) {
      return {
        ok: false,
        reason: `${input.where}: ${entry.reason}`,
      };
    }
    resolved += entry.value.token;
  }
  return { ok: true, value: resolved };
}

/**
 * The one reference a string holds when the whole string is that reference,
 * which is what a Condition field, an until time and a match value take.
 */
export function soleReference(input: {
  readonly text: string;
  readonly markers: ReferenceMarkers;
  readonly where: string;
}): Resolution<ScriptReference | undefined> {
  const reading = readScriptText(input);
  if (!reading.ok) {
    return reading;
  }
  const [first, ...rest] = reading.value;
  if (first === undefined || first.kind === "text") {
    return reading.value.some((piece) => piece.kind === "reference")
      ? {
          ok: false,
          reason: `${input.where} takes one reference on its own, with no text around it.`,
        }
      : { ok: true, value: undefined };
  }
  return rest.length === 0
    ? { ok: true, value: first.reference }
    : {
        ok: false,
        reason: `${input.where} takes one reference on its own, with no text around it.`,
      };
}
