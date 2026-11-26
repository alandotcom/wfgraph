/**
 * The host half of the script builder: one `ScriptHostFunction` per builder
 * operation, each running the same handler its tool runs.
 *
 * Every function works on the scratch draft of the script's transaction. A
 * write runs inside a nested transaction of that scratch, so a call the
 * script catches and survives leaves no half-made edit behind. A refusal is
 * the handler's own reason, with any advice that names a tool rewritten to
 * name the script function that does the same job.
 *
 * The handlers are Effects over a `Ref`, so each call runs synchronously with
 * `Effect.runSync`, which is what a host function called from inside the
 * interpreter has to be.
 */

import { Effect, Result } from "effect";
import { BUILT_IN_ACTION_IDS } from "@wfgraph/shared/actions/built-in-actions";
import {
  type ExtensionCatalog,
  findAction,
} from "@wfgraph/shared/extensions/catalog";
import { isGroupNode } from "@wfgraph/shared/graph/group-boundary";
import { actionTypeOf } from "@wfgraph/shared/graph/node-config";
import type { WorkflowNode } from "@wfgraph/shared/graph/types";
import { workflowStepNumbers } from "@wfgraph/shared/graph/workflow-outline";
import { readLifecycleRules } from "@wfgraph/shared/lifecycle/lifecycle-rules";
import { flattenConfigFields } from "@wfgraph/shared/plugins/action-fields";
import {
  isJsonObject,
  type JsonObject,
  type JsonValue,
  readJsonValue,
} from "@wfgraph/shared/types/json";
import { omitUndefined } from "@wfgraph/shared/utils/omit-undefined";
import {
  type AgentDocument,
  WorkflowDraft,
  type WorkflowDraftService,
} from "#src/document";
import { catalogToolHandlers } from "#src/tools/catalog-tools";
import { graphReadToolHandlers } from "#src/tools/graph-read-tools";
import { graphWriteToolHandlers } from "#src/tools/graph-write-tools";
import { lifecycleToolHandlers } from "#src/tools/lifecycle-tools";
import { waitToolHandlers } from "#src/tools/wait-tools";
import type { ScriptHostAnswer, ScriptHostFunction } from "#src/script/sandbox";
import type {
  BuilderFunctionName,
  BuilderRefusals,
} from "#src/script/builder-functions";
import {
  holdsReference,
  type ReferenceRegistry,
  type ReferenceSource,
  readScriptText,
  resolveScriptText,
  stepName,
} from "#src/script/script-references";
import {
  readConditionStepSpec,
  readStartRules,
  readWaitSpec,
  type Resolution,
  scalarText,
  type SpecContext,
  unknownKeysReason,
} from "#src/script/script-specs";
import {
  BUILT_IN_SCRIPT_NOTES,
  MAX_CATALOG_MATCHES,
  MAX_CATALOG_QUERIES,
  quotedLabel,
  readableView,
  startRulesView,
  stepData,
  workflowView,
} from "#src/script/script-views";

type Refusal = { readonly reason: string };

/** The handlers every builder call reaches, bound to one draft. */
const handlersOver = (draft: WorkflowDraftService) =>
  Effect.all({
    catalog: catalogToolHandlers,
    read: graphReadToolHandlers,
    graph: graphWriteToolHandlers,
    lifecycle: lifecycleToolHandlers,
    wait: waitToolHandlers,
  }).pipe(Effect.provideService(WorkflowDraft, draft));

type Handlers = Effect.Success<ReturnType<typeof handlersOver>>;

/**
 * Tool names in a handler's refusal, each with the script function that does
 * the same job, so the advice in a reason is advice a script can follow.
 */
const TOOL_ADVICE: readonly (readonly [RegExp, string])[] = [
  [/\blist_references\b/gu, "readable(step)"],
  [/\bread_workflow\b/gu, "workflow()"],
  [/\bread_nodes\b/gu, "workflow()"],
  [/\blist_actions\b/gu, "actions(query)"],
  [/\bdescribe_action\b/gu, "action(id)"],
  [/\blist_events\b/gu, "events(query)"],
  [/\bdescribe_event\b/gu, "event(name)"],
  [/\blist_integrations\b/gu, "integrations()"],
  [/\bset_lifecycle_rules\b/gu, "setStart"],
  [/\bset_condition\b/gu, "the condition option"],
  [/\bset_wait\b/gu, "the wait option"],
  [/\bupdate_node\b/gu, "update"],
  [/\badd_node\b/gu, "add"],
  [/\binsert_node_on_edge\b/gu, "insert"],
  [/\bconnect_nodes\b/gu, "connect"],
  [/\bsourceHandle\b/gu, "outlet"],
];

/** A handler's reason with each tool name replaced by its script function. */
export function translateToolAdvice(reason: string): string {
  return TOOL_ADVICE.reduce(
    (text, [pattern, replacement]) => text.replaceAll(pattern, replacement),
    reason
  );
}

function refuse(reason: string): Effect.Effect<never, Refusal> {
  return Effect.fail({ reason });
}

function fromResolution<A>(
  resolution: Resolution<A>
): Effect.Effect<A, Refusal> {
  return resolution.ok
    ? Effect.succeed(resolution.value)
    : refuse(resolution.reason);
}

/** Runs one builder call and answers what the script receives. */
function settle(effect: Effect.Effect<JsonValue, Refusal>): ScriptHostAnswer {
  const result = Effect.runSync(Effect.result(effect));
  return Result.isSuccess(result)
    ? { ok: true, value: result.success }
    : { ok: false, message: translateToolAdvice(result.failure.reason) };
}

/**
 * The node a script names: a handle it holds (`{ step: id }`, or `$start`
 * for the Lifecycle Node), a step number, or an id or exact label.
 */
function resolveStep(input: {
  readonly value: JsonValue | undefined;
  readonly document: AgentDocument;
  readonly catalog: ExtensionCatalog;
  readonly where: string;
}): Resolution<WorkflowNode> {
  const { value, document, where } = input;
  const lifecycle = document.nodes.find(
    (node) => node.data.type === "lifecycle"
  );
  if (isJsonObject(value) && value.step === "$start") {
    return lifecycle
      ? { ok: true, value: lifecycle }
      : {
          ok: false,
          reason: `${where}: the workflow has no Lifecycle Node yet. Call setStart first.`,
        };
  }
  if (isJsonObject(value) && typeof value.step === "string") {
    const id = value.step;
    const node = document.nodes.find((candidate) => candidate.id === id);
    return node
      ? { ok: true, value: node }
      : {
          ok: false,
          reason: `${where}: that step is no longer in the workflow. Call workflow() to see what it holds.`,
        };
  }
  const numbers = workflowStepNumbers({
    nodes: document.nodes,
    edges: document.edges,
    catalog: input.catalog,
  });
  if (typeof value === "number") {
    const id = [...numbers].find(([, number]) => number === value)?.[0];
    const node = document.nodes.find((candidate) => candidate.id === id);
    return node
      ? { ok: true, value: node }
      : {
          ok: false,
          reason:
            numbers.size === 0
              ? `${where}: the workflow has no numbered steps yet.`
              : `${where}: no step has that number. The steps are numbered 1 to ${numbers.size}.`,
        };
  }
  if (typeof value === "string") {
    const byId = document.nodes.find((node) => node.id === value);
    if (byId) {
      return { ok: true, value: byId };
    }
    const byLabel = document.nodes.filter(
      (node) =>
        node.data.label.trim().toLowerCase() === value.trim().toLowerCase()
    );
    const [only, ...others] = byLabel;
    if (only && others.length === 0) {
      return { ok: true, value: only };
    }
    if (only) {
      return {
        ok: false,
        reason: `${where}: ${byLabel.length} steps carry that label (${byLabel
          .map((node) => stepName({ node, document, catalog: input.catalog }))
          .join(", ")}). Name the step by its handle or number.`,
      };
    }
    return {
      ok: false,
      reason: `${where}: no step has that id or label. Call workflow() for the steps.`,
    };
  }
  return {
    ok: false,
    reason: `${where} names a step with the value add, insert or step returned, the start object, a step number, or a step's id or label.`,
  };
}

/** The config keys an action declares, with integrationId for an integration's action. */
function declaredConfigKeys(
  catalog: ExtensionCatalog,
  actionId: string
): readonly string[] {
  const action = findAction(catalog, actionId);
  const keys = flattenConfigFields(action?.configFields ?? []).map(
    (field) => field.key
  );
  return action?.integration ? [...keys, "integrationId"] : keys;
}

type ConfigEntry = { readonly key: string; readonly value: string | null };

/** A script's config object as entries, checked against the keys the action declares. */
function readConfig(input: {
  readonly value: JsonValue | undefined;
  readonly actionId: string | undefined;
  readonly storedKeys: readonly string[];
  readonly catalog: ExtensionCatalog;
  readonly registry: ReferenceRegistry;
}): Resolution<readonly ConfigEntry[]> {
  if (input.value === undefined || input.value === null) {
    return { ok: true, value: [] };
  }
  if (!isJsonObject(input.value)) {
    return {
      ok: false,
      reason: 'config is an object of config keys, such as { body: "Hi" }.',
    };
  }
  const entries: ConfigEntry[] = [];
  const declared =
    input.actionId === undefined
      ? []
      : declaredConfigKeys(input.catalog, input.actionId);
  for (const [key, raw] of Object.entries(input.value)) {
    const value = raw === null ? null : scalarText(raw);
    if (value === undefined) {
      return {
        ok: false,
        reason: `config key ${key} holds a value config cannot store. A config value is text, a number, true or false, a reference, or null to remove the key.`,
      };
    }
    const known =
      declared.includes(key) ||
      (value === null && input.storedKeys.includes(key));
    if (!known) {
      const note =
        input.actionId === undefined
          ? undefined
          : BUILT_IN_SCRIPT_NOTES[input.actionId];
      return {
        ok: false,
        reason: note
          ? `${input.actionId} ${note}`
          : declared.length === 0
            ? `${input.actionId ?? "This step"} declares no config keys.`
            : `${input.actionId} has no config key ${key}. Its config keys are ${declared.join(", ")}.`,
      };
    }
    // Every value is read as script text here, literal ones included, so
    // text typed to look like a token is refused before any handler sees it.
    const reading =
      value === null
        ? undefined
        : readScriptText({
            text: value,
            registry: input.registry,
            where: `config key ${key}`,
          });
    if (reading && !reading.ok) {
      return reading;
    }
    entries.push({ key, value });
  }
  return { ok: true, value: entries };
}

function literalEntries(
  entries: readonly ConfigEntry[]
): { key: string; value: string }[] {
  return entries.flatMap((entry) =>
    entry.value !== null && !holdsReference(entry.value)
      ? [{ key: entry.key, value: entry.value }]
      : []
  );
}

/** The step options a refusal lists, per function. */
const ADD_KEYS = [
  "label",
  "after",
  "outlet",
  "config",
  "description",
  "wait",
  "condition",
];
const INSERT_KEYS = [
  "label",
  "between",
  "outlet",
  "nextOutlet",
  "config",
  "description",
  "wait",
  "condition",
];
const UPDATE_KEYS = [
  "label",
  "description",
  "enabled",
  "config",
  "wait",
  "condition",
];

/** The outlet an edge leaves by, "started" by default out of the Lifecycle Node. */
function outletFrom(
  node: WorkflowNode,
  outlet: JsonValue | undefined
): string | undefined {
  return (
    scalarText(outlet ?? undefined) ??
    (node.data.type === "lifecycle" ? "started" : undefined)
  );
}

function keysReason(
  value: JsonObject,
  allowed: readonly string[],
  where: string
): string | undefined {
  return unknownKeysReason({ value, allowed, where });
}

/**
 * Every match for one query or several, first match kept per id, at most
 * `MAX_CATALOG_MATCHES`, so one call answers several lookups. More than
 * `MAX_CATALOG_QUERIES` queries are refused.
 */
function searchAll<Item>(
  name: "actions" | "events",
  query: JsonValue | undefined,
  search: (text: string | undefined) => Effect.Effect<readonly Item[]>,
  idOf: (item: Item) => string
): Effect.Effect<Item[], Refusal> {
  return Effect.gen(function* () {
    if (Array.isArray(query) && query.length > MAX_CATALOG_QUERIES) {
      return yield* refuse(
        `${name} takes at most ${MAX_CATALOG_QUERIES} queries in one call. Split the lookups across several calls.`
      );
    }
    const queries =
      query === undefined || query === null
        ? [undefined]
        : Array.isArray(query)
          ? query.flatMap((item) => scalarText(item) ?? [])
          : [scalarText(query)];
    // A Map, because an action id or Event name is text a host chose.
    const found = new Map<string, Item>();
    for (const text of queries) {
      for (const item of yield* search(text)) {
        if (!found.has(idOf(item))) {
          found.set(idOf(item), item);
        }
      }
    }
    return [...found.values()].slice(0, MAX_CATALOG_MATCHES);
  });
}

/**
 * The builder's host functions over one script's scratch draft. Each function
 * `refused` names answers its reason without running, so it changes nothing
 * and the script throws that reason.
 */
export function makeBuilderHost(input: {
  /** The scratch draft of the script's transaction. */
  readonly scratch: WorkflowDraftService;
  /** The graph the turn began with, which `revertTurn` puts back. */
  readonly opening: AgentDocument;
  readonly registry: ReferenceRegistry;
  /** The functions this caller may not call, or `ALL_BUILDER_FUNCTIONS_ALLOWED`. */
  readonly refused: BuilderRefusals;
}): Readonly<Record<BuilderFunctionName, ScriptHostFunction>> {
  const { scratch, opening, registry, refused } = input;
  const { catalog } = scratch;

  /**
   * The Connection ids of one integration, for the answers of action and
   * event. A Connection id is integration.getAll's to grant, and that grant
   * is what lets a caller call integrations(), so a caller refused
   * integrations() is answered no ids here either.
   */
  const connectionIdsOf = (
    integration: string | undefined
  ): string[] | undefined =>
    integration === undefined || refused.functions.has("integrations")
      ? undefined
      : scratch.integrations
          .filter((connection) => connection.type === integration)
          .map((connection) => connection.id);

  const contextOver = (document: AgentDocument): SpecContext => ({
    document,
    catalog,
    registry,
  });

  /** A read over the scratch draft as it stands. */
  const read = (
    answer: (
      document: AgentDocument,
      handlers: Handlers
    ) => Effect.Effect<JsonValue, Refusal>
  ): ScriptHostAnswer =>
    settle(
      Effect.gen(function* () {
        const handlers = yield* handlersOver(scratch);
        return yield* answer(yield* scratch.current, handlers);
      })
    );

  /** A write that is kept whole or not at all, even when the script catches its refusal. */
  const write = (
    edit: (
      draft: WorkflowDraftService,
      handlers: Handlers
    ) => Effect.Effect<JsonValue, Refusal>
  ): ScriptHostAnswer =>
    settle(
      scratch.transaction((draft) =>
        Effect.flatMap(handlersOver(draft), (handlers) => edit(draft, handlers))
      )
    );

  const stepNow = (draft: WorkflowDraftService, nodeId: string) =>
    Effect.map(draft.current, (document) => {
      const node = document.nodes.find((candidate) => candidate.id === nodeId);
      return node ? stepData({ node, document, catalog }) : null;
    });

  const stepAt = (
    draft: WorkflowDraftService,
    value: JsonValue | undefined,
    where: string
  ) =>
    Effect.flatMap(draft.current, (document) =>
      fromResolution(resolveStep({ value, document, catalog, where }))
    );

  /**
   * After a step exists: its referencing config values, then its Wait or
   * Condition spec, each resolved against the graph as it now stands.
   */
  const finishStep = (step: {
    readonly draft: WorkflowDraftService;
    readonly handlers: Handlers;
    readonly nodeId: string;
    readonly referencing: readonly ConfigEntry[];
    readonly wait: JsonValue | undefined;
    readonly condition: JsonValue | undefined;
  }) =>
    Effect.gen(function* () {
      const { draft, handlers, nodeId } = step;
      if (step.referencing.length > 0) {
        const document = yield* draft.current;
        const config: { key: string; value: string }[] = [];
        for (const entry of step.referencing) {
          const resolved = resolveScriptText({
            text: entry.value ?? "",
            targetNodeId: nodeId,
            document,
            catalog,
            registry,
            where: `config key ${entry.key}`,
          });
          config.push({
            key: entry.key,
            value: yield* fromResolution(resolved),
          });
        }
        yield* handlers.graph.update_node({ nodeId, config });
      }
      const node = (yield* draft.current).nodes.find(
        (candidate) => candidate.id === nodeId
      );
      const actionId = node ? actionTypeOf(node) : undefined;
      if (step.wait !== undefined) {
        if (actionId !== BUILT_IN_ACTION_IDS.wait) {
          return yield* refuse("wait applies to a Wait step only.");
        }
        const spec = readWaitSpec({
          spec: step.wait,
          nodeId,
          context: contextOver(yield* draft.current),
        });
        yield* handlers.wait.set_wait(yield* fromResolution(spec));
      }
      if (step.condition !== undefined) {
        if (actionId !== BUILT_IN_ACTION_IDS.condition) {
          return yield* refuse("condition applies to a Condition step only.");
        }
        const spec = readConditionStepSpec({
          spec: step.condition,
          nodeId,
          context: contextOver(yield* draft.current),
        });
        yield* handlers.lifecycle.set_condition(yield* fromResolution(spec));
      }
      return null;
    });

  /** The edge from one step to another, chosen by outlet when several run between them. */
  const edgeBetween = (edge: {
    readonly document: AgentDocument;
    readonly from: WorkflowNode;
    readonly to: WorkflowNode;
    readonly outlet: string | undefined;
  }): Resolution<string> => {
    const { document, from, to } = edge;
    const between = document.edges.filter(
      (candidate) =>
        candidate.source === from.id &&
        candidate.target === to.id &&
        (edge.outlet === undefined || candidate.sourceHandle === edge.outlet)
    );
    const [only, ...others] = between;
    const fromName = stepName({ node: from, document, catalog });
    const toName = stepName({ node: to, document, catalog });
    if (!only) {
      return {
        ok: false,
        reason: `No edge runs from ${fromName} to ${toName}${edge.outlet === undefined ? "" : " by that outlet"}.`,
      };
    }
    if (others.length > 0) {
      return {
        ok: false,
        reason: `${between.length} edges run from ${fromName} to ${toName}. Pass outlet to choose one: ${between.map((candidate) => candidate.sourceHandle ?? "none").join(", ")}.`,
      };
    }
    return { ok: true, value: only.id };
  };

  const hostFunctions: Record<BuilderFunctionName, ScriptHostFunction> = {
    ref: ([source, path]) =>
      read((document) => {
        const fieldPath = scalarText(path);
        if (fieldPath === undefined || fieldPath.trim() === "") {
          return refuse('ref needs a field path, such as ref("email").');
        }
        if (isJsonObject(source) && source.entity === true) {
          return Effect.succeed(
            issue({ kind: "entity" }, fieldPath, `entity.${fieldPath}`)
          );
        }
        if (isJsonObject(source) && source.step === "$start") {
          return Effect.succeed(
            issue({ kind: "start" }, fieldPath, `start.${fieldPath}`)
          );
        }
        return Effect.flatMap(
          fromResolution(
            resolveStep({ value: source, document, catalog, where: "ref" })
          ),
          (node) => {
            if (node.data.type === "lifecycle") {
              return Effect.succeed(
                issue({ kind: "start" }, fieldPath, `start.${fieldPath}`)
              );
            }
            if (isGroupNode(node)) {
              return refuse("A Group has no output to read.");
            }
            const action = findAction(catalog, actionTypeOf(node) ?? "");
            const outputs = action?.outputFields ?? [];
            const declared =
              action === undefined ||
              outputs.some(
                (field) =>
                  field.path === fieldPath ||
                  (field.valueType !== undefined &&
                    fieldPath.startsWith(`${field.path}.`))
              );
            if (!declared) {
              const name = stepName({ node, document, catalog });
              const paths = outputs
                .filter((field) => field.hidden !== true)
                .map((field) => field.path);
              return refuse(
                paths.length === 0
                  ? `${name} has no output fields to read.`
                  : `${name} has no output field at that path. Its output fields are ${paths.join(", ")}.`
              );
            }
            return Effect.succeed(
              issue(
                { kind: "step", nodeId: node.id },
                fieldPath,
                `${quotedLabel(node, catalog)}.${fieldPath}`
              )
            );
          }
        );
      }),

    workflow: () =>
      read((document) => Effect.succeed(workflowView({ document, catalog }))),

    step: ([which]) =>
      read((document) =>
        Effect.map(
          fromResolution(
            resolveStep({ value: which, document, catalog, where: "step" })
          ),
          (node) => stepData({ node, document, catalog })
        )
      ),

    readable: ([which]) =>
      read((document) =>
        Effect.map(
          fromResolution(
            resolveStep({ value: which, document, catalog, where: "readable" })
          ),
          (node) => readableView({ nodeId: node.id, document, catalog })
        )
      ),

    actions: ([query]) =>
      read((_document, handlers) =>
        Effect.map(
          searchAll(
            "actions",
            query,
            (text) =>
              Effect.map(
                handlers.catalog.list_actions(
                  omitUndefined({ query: text, limit: 50 })
                ),
                (page) => [
                  ...Object.entries(BUILT_IN_SCRIPT_NOTES)
                    .filter(
                      ([id]) =>
                        text === undefined ||
                        id.toLowerCase().includes(text.trim().toLowerCase())
                    )
                    .map(([id, notes]) => ({
                      id,
                      label: id,
                      description: notes,
                    })),
                  ...page.actions.map((action) => ({ ...action })),
                ]
              ),
            (action) => action.id
          ),
          (found) => found
        )
      ),

    action: ([id]) =>
      read((_document, handlers) => {
        const actionId = scalarText(id);
        if (actionId === undefined) {
          return refuse('action takes an action id, such as action("Wait").');
        }
        return Effect.map(
          handlers.catalog.describe_action({ actionId }),
          (described) => {
            return omitUndefined({
              ...described.action,
              connectionIds: connectionIdsOf(described.action.integration),
              config: described.configFields.map((field) => ({ ...field })),
              outputs: described.outputFields.map((field) => ({ ...field })),
              notes: BUILT_IN_SCRIPT_NOTES[actionId],
            });
          }
        );
      }),

    events: ([query]) =>
      read((_document, handlers) =>
        searchAll(
          "events",
          query,
          (text) =>
            Effect.map(
              handlers.catalog.list_events(
                omitUndefined({ query: text, limit: 50 })
              ),
              (page) => page.events.map((event) => ({ ...event }))
            ),
          (event) => event.name
        )
      ),

    event: ([name]) =>
      read((_document, handlers) => {
        const eventName = scalarText(name);
        if (eventName === undefined) {
          return refuse(
            'event takes an Event name, such as event("order.placed").'
          );
        }
        return Effect.map(
          handlers.catalog.describe_event({ eventName }),
          (described) =>
            readJsonValue(
              omitUndefined({
                ...described,
                connectionIds: connectionIdsOf(described.integration),
              })
            )
        );
      }),

    integrations: () =>
      read((_document, handlers) =>
        Effect.map(handlers.catalog.list_integrations(), (listed) =>
          readJsonValue(listed.integrations)
        )
      ),

    validate: () =>
      read((_document, handlers) =>
        Effect.map(handlers.read.validate_workflow(), (validation) =>
          readJsonValue(validation)
        )
      ),

    setStart: ([rules]) =>
      write((draft, handlers) =>
        Effect.gen(function* () {
          const spec = readStartRules({
            rules,
            context: contextOver(yield* draft.current),
          });
          yield* handlers.lifecycle
            .set_lifecycle_rules(yield* fromResolution(spec))
            .pipe(
              Effect.mapError((refusal) => ({
                reason: `${refusal.reason} Each setStart call is checked whole when it runs, so give every key the rules need, such as a Cancel Event's correlation, in that one call.`,
              }))
            );
          const lifecycle = (yield* draft.current).nodes.find(
            (node) => node.data.type === "lifecycle"
          );
          const stored = readLifecycleRules(lifecycle?.data.config);
          return stored ? startRulesView(stored) : null;
        })
      ),

    add: ([action, options]) =>
      write((draft, handlers) =>
        Effect.gen(function* () {
          const actionId = scalarText(action);
          if (actionId === undefined || !isJsonObject(options)) {
            return yield* refuse(
              'add takes an action id and options, such as add("Wait", { label: "Wait a day", after: start, wait: { duration: "1d" } }).'
            );
          }
          const extra = keysReason(options, ADD_KEYS, "add");
          if (extra) {
            return yield* refuse(extra);
          }
          const label = scalarText(options.label);
          if (label === undefined) {
            return yield* refuse(
              "add needs options.label, the name the step carries on the canvas."
            );
          }
          const after =
            options.after === undefined || options.after === null
              ? undefined
              : yield* stepAt(draft, options.after, "add after");
          const config = yield* fromResolution(
            readConfig({
              value: options.config,
              actionId,
              storedKeys: [],
              catalog,
              registry,
            })
          );
          const added = yield* handlers.graph.add_node(
            omitUndefined({
              actionId,
              label,
              description: scalarText(options.description),
              sourceNodeId: after?.id,
              sourceHandle: after
                ? outletFrom(after, options.outlet)
                : undefined,
              config: literalEntries(config),
            })
          );
          yield* finishStep({
            draft,
            handlers,
            nodeId: added.nodeId,
            referencing: config.filter(
              (entry) => entry.value !== null && holdsReference(entry.value)
            ),
            wait: options.wait,
            condition: options.condition,
          });
          return yield* stepNow(draft, added.nodeId);
        })
      ),

    insert: ([action, options]) =>
      write((draft, handlers) =>
        Effect.gen(function* () {
          const actionId = scalarText(action);
          if (actionId === undefined || !isJsonObject(options)) {
            return yield* refuse(
              'insert takes an action id and options, such as insert("Wait", { label: "Wait a day", between: [first, second], wait: { duration: "1d" } }).'
            );
          }
          const extra = keysReason(options, INSERT_KEYS, "insert");
          if (extra) {
            return yield* refuse(extra);
          }
          const label = scalarText(options.label);
          const between = options.between;
          if (
            label === undefined ||
            !Array.isArray(between) ||
            between.length !== 2
          ) {
            return yield* refuse(
              "insert needs options.label and options.between, the two steps whose edge the new step goes on: [from, to]."
            );
          }
          const from = yield* stepAt(
            draft,
            between[0],
            "insert between, first step"
          );
          const to = yield* stepAt(
            draft,
            between[1],
            "insert between, second step"
          );
          const edgeId = yield* fromResolution(
            edgeBetween({
              document: yield* draft.current,
              from,
              to,
              outlet: scalarText(options.outlet ?? undefined),
            })
          );
          const config = yield* fromResolution(
            readConfig({
              value: options.config,
              actionId,
              storedKeys: [],
              catalog,
              registry,
            })
          );
          const inserted = yield* handlers.graph.insert_node_on_edge(
            omitUndefined({
              edgeId,
              actionId,
              label,
              description: scalarText(options.description),
              outgoingSourceHandle: scalarText(options.nextOutlet ?? undefined),
              config: literalEntries(config),
            })
          );
          yield* finishStep({
            draft,
            handlers,
            nodeId: inserted.nodeId,
            referencing: config.filter(
              (entry) => entry.value !== null && holdsReference(entry.value)
            ),
            wait: options.wait,
            condition: options.condition,
          });
          return yield* stepNow(draft, inserted.nodeId);
        })
      ),

    update: ([which, changes]) =>
      write((draft, handlers) =>
        Effect.gen(function* () {
          const node = yield* stepAt(draft, which, "update");
          if (!isJsonObject(changes)) {
            return yield* refuse(
              'update takes a step and its changes, such as update(step, { label: "New name" }).'
            );
          }
          const extra = keysReason(changes, UPDATE_KEYS, "update");
          if (extra) {
            return yield* refuse(extra);
          }
          if (
            changes.enabled !== undefined &&
            typeof changes.enabled !== "boolean"
          ) {
            return yield* refuse("update enabled is true or false.");
          }
          const document = yield* draft.current;
          const actionId = actionTypeOf(node);
          const config = yield* fromResolution(
            readConfig({
              value: changes.config,
              actionId,
              storedKeys: Object.keys(node.data.config ?? {}),
              catalog,
              registry,
            })
          );
          const resolved: { key: string; value: string }[] = [];
          for (const entry of config) {
            if (entry.value === null) {
              continue;
            }
            const value = yield* fromResolution(
              resolveScriptText({
                text: entry.value,
                targetNodeId: node.id,
                document,
                catalog,
                registry,
                where: `config key ${entry.key}`,
              })
            );
            resolved.push({ key: entry.key, value });
          }
          const cleared = config.flatMap((entry) =>
            entry.value === null ? [entry.key] : []
          );
          const label = scalarText(changes.label);
          const description = scalarText(changes.description);
          if (
            label !== undefined ||
            description !== undefined ||
            typeof changes.enabled === "boolean" ||
            config.length > 0
          ) {
            yield* handlers.graph.update_node(
              omitUndefined({
                nodeId: node.id,
                label,
                description,
                enabled:
                  typeof changes.enabled === "boolean"
                    ? changes.enabled
                    : undefined,
                config: resolved.length > 0 ? resolved : undefined,
                clearConfigKeys: cleared.length > 0 ? cleared : undefined,
              })
            );
          }
          yield* finishStep({
            draft,
            handlers,
            nodeId: node.id,
            referencing: [],
            wait: changes.wait,
            condition: changes.condition,
          });
          return null;
        })
      ),

    remove: ([which]) =>
      write((draft, handlers) =>
        Effect.gen(function* () {
          const node = yield* stepAt(draft, which, "remove");
          if (node.data.type === "lifecycle") {
            return yield* refuse(
              "The Lifecycle Node cannot be removed. Change its start rules with setStart."
            );
          }
          yield* handlers.graph.delete_node({ nodeId: node.id });
          return null;
        })
      ),

    connect: ([fromValue, toValue, outlet]) =>
      write((draft, handlers) =>
        Effect.gen(function* () {
          const from = yield* stepAt(draft, fromValue, "connect, first step");
          const to = yield* stepAt(draft, toValue, "connect, second step");
          yield* handlers.graph.connect_nodes(
            omitUndefined({
              source: from.id,
              target: to.id,
              sourceHandle: outletFrom(from, outlet),
            })
          );
          return null;
        })
      ),

    disconnect: ([fromValue, toValue, outlet]) =>
      write((draft, handlers) =>
        Effect.gen(function* () {
          const from = yield* stepAt(
            draft,
            fromValue,
            "disconnect, first step"
          );
          const to = yield* stepAt(draft, toValue, "disconnect, second step");
          const edgeId = yield* fromResolution(
            edgeBetween({
              document: yield* draft.current,
              from,
              to,
              outlet: scalarText(outlet ?? undefined),
            })
          );
          yield* handlers.graph.disconnect_nodes({ edgeId });
          return null;
        })
      ),

    revertTurn: () =>
      settle(
        Effect.as(
          scratch.update(() => opening),
          null
        )
      ),
  };

  /** Hands out a reference and answers what the script's reference object carries. */
  function issue(
    source: ReferenceSource,
    path: string,
    describes: string
  ): JsonValue {
    return { marker: registry.issue({ source, path }), describes };
  }

  if (refused.functions.size === 0) {
    return hostFunctions;
  }
  const refusal: ScriptHostAnswer = { ok: false, message: refused.reason };
  const answered = { ...hostFunctions };
  for (const name of refused.functions) {
    answered[name] = () => refusal;
  }
  return answered;
}
