/**
 * What the script's read functions answer: the workflow, one step, what a
 * step can read, and the catalog, each as plain JSON a model reads in one
 * pass. A stored token in a config is shown as the script code that produces
 * it, so the text can be written back with the reference intact.
 */

import { BUILT_IN_ACTION_IDS } from "@wfgraph/shared/actions/built-in-actions";
import type { ExtensionCatalog } from "@wfgraph/shared/extensions/catalog";
import { isGroupNode } from "@wfgraph/shared/graph/group-boundary";
import {
  ACTION_TYPE_CONFIG_KEY,
  actionTypeOf,
} from "@wfgraph/shared/graph/node-config";
import { getNodeDisplayName } from "@wfgraph/shared/graph/node-display";
import { ENTITY_STATE_SOURCE_ID } from "@wfgraph/shared/graph/node-references";
import type { WorkflowNode } from "@wfgraph/shared/graph/types";
import { workflowStepNumbers } from "@wfgraph/shared/graph/workflow-outline";
import { readLifecycleRules } from "@wfgraph/shared/lifecycle/lifecycle-rules";
import {
  type JsonObject,
  type JsonValue,
  readJsonObject,
} from "@wfgraph/shared/types/json";
import { omitUndefined } from "@wfgraph/shared/utils/omit-undefined";
import type { AgentDocument } from "#src/document";
import { referencesForNode } from "#src/tools/reference-tools";
import {
  codeForEntry,
  configTextAsScript,
} from "#src/script/script-references";

/** The most catalog matches one `actions` or `events` call answers. */
export const MAX_CATALOG_MATCHES = 40;

/** What a script needs to know about how to configure each built-in step. */
export const BUILT_IN_SCRIPT_NOTES: Readonly<Record<string, string>> = {
  [BUILT_IN_ACTION_IDS.condition]:
    'Takes no config. Pass condition in add, insert or update. Its outlets are "true" and "false".',
  [BUILT_IN_ACTION_IDS.wait]:
    "Takes no config. Pass wait in add, insert or update: a duration, an until time, or Events with a timeout.",
  [BUILT_IN_ACTION_IDS.eventSplit]:
    'Takes no config. Each outlet is "event:<Event name>", for an Event that reaches the split.',
};

function stepNumbersOf(
  document: AgentDocument,
  catalog: ExtensionCatalog
): ReadonlyMap<string, number> {
  return workflowStepNumbers({
    nodes: document.nodes,
    edges: document.edges,
    catalog,
  });
}

/** A step as the script holds it: what `add`, `insert` and `step` answer. */
export function stepData(input: {
  readonly node: WorkflowNode;
  readonly document: AgentDocument;
  readonly catalog: ExtensionCatalog;
}): JsonObject {
  const { node } = input;
  if (node.data.type === "lifecycle") {
    return { id: node.id, label: node.data.label, kind: "lifecycle" };
  }
  return omitUndefined({
    id: node.id,
    number: stepNumbersOf(input.document, input.catalog).get(node.id),
    label: node.data.label,
    action: actionTypeOf(node),
    kind: isGroupNode(node) ? "group" : undefined,
  });
}

/** A node's config as the script reads it, each token shown as script code. */
function configView(node: WorkflowNode, document: AgentDocument): JsonObject {
  const config = readJsonObject(omitUndefined(node.data.config ?? {})) ?? {};
  const view: JsonObject = {};
  for (const [key, value] of Object.entries(config)) {
    if (key === ACTION_TYPE_CONFIG_KEY || key === "lifecycleRules") {
      continue;
    }
    view[key] =
      typeof value === "string"
        ? configTextAsScript({ text: value, document })
        : value;
  }
  return view;
}

function nextOf(node: WorkflowNode, document: AgentDocument): JsonValue {
  return document.edges
    .filter((edge) => edge.source === node.id)
    .map((edge) =>
      omitUndefined({ to: edge.target, outlet: edge.sourceHandle ?? undefined })
    );
}

/** The whole workflow: its start rules, every step in run order, and its Groups. */
export function workflowView(input: {
  readonly document: AgentDocument;
  readonly catalog: ExtensionCatalog;
}): JsonObject {
  const { document, catalog } = input;
  const numbers = stepNumbersOf(document, catalog);
  const lifecycle = document.nodes.find(
    (node) => node.data.type === "lifecycle"
  );
  const steps = document.nodes
    .filter((node) => node.data.type !== "lifecycle" && !isGroupNode(node))
    .toSorted(
      (left, right) =>
        (numbers.get(left.id) ?? Number.MAX_SAFE_INTEGER) -
        (numbers.get(right.id) ?? Number.MAX_SAFE_INTEGER)
    )
    .map((node) =>
      omitUndefined({
        number: numbers.get(node.id),
        id: node.id,
        label: node.data.label,
        action: actionTypeOf(node),
        description: node.data.description,
        enabled: node.data.enabled === false ? false : undefined,
        group: node.parentId,
        config: configView(node, document),
        next: nextOf(node, document),
      })
    );
  const groups = document.nodes.filter(isGroupNode).map((group) => ({
    id: group.id,
    label: group.data.label,
    members: document.nodes
      .filter((node) => node.parentId === group.id)
      .map((node) => node.id),
  }));
  const rules = readLifecycleRules(lifecycle?.data.config);
  return {
    start: lifecycle
      ? {
          id: lifecycle.id,
          label: lifecycle.data.label,
          rules: rules ? readJsonObject(rules) : null,
          next: nextOf(lifecycle, document),
        }
      : null,
    steps,
    groups,
  };
}

/** Every value one step can read, each with the script code that reads it. */
export function readableView(input: {
  readonly nodeId: string;
  readonly document: AgentDocument;
  readonly catalog: ExtensionCatalog;
}): JsonValue {
  const references =
    referencesForNode({
      nodeId: input.nodeId,
      document: input.document,
      catalog: input.catalog,
    }) ?? [];
  const lifecycleId = input.document.nodes.find(
    (node) => node.data.type === "lifecycle"
  )?.id;
  return references
    .filter((reference) => reference.hidden !== true)
    .map((reference) =>
      omitUndefined({
        from:
          reference.sourceNodeId === lifecycleId
            ? "start Event"
            : reference.sourceNodeId === ENTITY_STATE_SOURCE_ID
              ? "Entity State"
              : reference.sourceNodeLabel,
        path: reference.path,
        type: reference.type,
        nullable: reference.nullable,
        enumValues: reference.enumValues,
        code: codeForEntry({ entry: reference, document: input.document }),
      })
    );
}

/** A step's label as a refusal or summary quotes it. */
export function quotedLabel(
  node: WorkflowNode,
  catalog: ExtensionCatalog
): string {
  return JSON.stringify(getNodeDisplayName(catalog, node));
}
