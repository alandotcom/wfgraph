/**
 * The shapes a script writes for a Condition, a Wait and the start rules,
 * read into the inputs `set_condition`, `set_wait` and `set_lifecycle_rules`
 * take, so every check those handlers make still applies.
 *
 * A script never names a field type: a Condition rule's type comes from the
 * reference it tests, and a filter's, an eligibility rule's or a Wait match's
 * comes from the catalog field its path names. A reference inside a spec is
 * resolved against the step that stores it, as `script-references.ts`
 * describes.
 */

import type { Effect } from "effect";
import { conditionTypeOf } from "@wfgraph/shared/conditions/condition-field-type";
import { findConditionFieldDeclaration } from "@wfgraph/shared/conditions/condition-field-type";
import type { GroupLogic } from "@wfgraph/shared/conditions/condition-model";
import {
  type ExtensionCatalog,
  findEntity,
  findEvent,
} from "@wfgraph/shared/extensions/catalog";
import {
  ENTITY_STATE_SOURCE_ID,
  type ReferenceField,
} from "@wfgraph/shared/graph/node-references";
import { readLifecycleRules } from "@wfgraph/shared/lifecycle/lifecycle-rules";
import {
  isJsonObject,
  type JsonObject,
  type JsonValue,
} from "@wfgraph/shared/types/json";
import { omitUndefined } from "@wfgraph/shared/utils/omit-undefined";
import type { AgentDocument } from "#src/document";
import type { lifecycleToolHandlers } from "#src/tools/lifecycle-tools";
import type { waitToolHandlers } from "#src/tools/wait-tools";
import {
  holdsReference,
  type ReferenceMarkers,
  type Resolution,
  resolveReference,
  soleReference,
  typedTokenReason,
} from "#src/script/script-references";

export type { Resolution };

type LifecycleHandlers = Effect.Success<typeof lifecycleToolHandlers>;
type WaitHandlers = Effect.Success<typeof waitToolHandlers>;
export type SetConditionInput = Parameters<
  LifecycleHandlers["set_condition"]
>[0];
export type SetLifecycleRulesInput = Parameters<
  LifecycleHandlers["set_lifecycle_rules"]
>[0];
export type SetWaitInput = Parameters<WaitHandlers["set_wait"]>[0];

type SetWaitEvent = Extract<
  SetWaitInput["wait"],
  { readonly mode: "event" }
>["events"][number];

/**
 * A rule over a catalog field, with no key holding `undefined`, so it is the
 * shape both a Wait match and a Lifecycle filter take.
 */
type CatalogFieldRule = NonNullable<
  SetWaitEvent["match"]
>["groups"][number]["rules"][number];

/** A Condition step's rule, which can name the step its field comes from. */
type ConditionStepRule = SetConditionInput["groups"][number]["rules"][number];

type ConditionGroups<Rule> = {
  readonly groupLogic: GroupLogic;
  readonly groups: readonly {
    readonly logic: GroupLogic;
    readonly rules: readonly Rule[];
  }[];
};

/** What every spec reader needs to look a reference or a catalog field up. */
export type SpecContext = {
  readonly document: AgentDocument;
  readonly catalog: ExtensionCatalog;
  readonly markers: ReferenceMarkers;
};

const RULE_KEYS = [
  "field",
  "op",
  "value",
  "values",
  "amount",
  "unit",
  "dateTime",
  "key",
] as const;

const TIME_UNITS = ["minutes", "hours", "days", "weeks"] as const;

function refuse<A>(reason: string): Resolution<A> {
  return { ok: false, reason };
}

/** The refusal for keys a shape does not take, or undefined when it takes them all. */
export function unknownKeysReason(input: {
  readonly value: JsonObject;
  readonly allowed: readonly string[];
  readonly where: string;
}): string | undefined {
  const extra = Object.keys(input.value).filter(
    (key) => !input.allowed.includes(key)
  );
  return extra.length === 0
    ? undefined
    : `${input.where} takes ${input.allowed.join(", ")}, and not ${extra.join(", ")}.`;
}

/** A config or rule value written as text: a string as it is, a number or boolean as its digits or word. */
export function scalarText(value: JsonValue | undefined): string | undefined {
  if (typeof value === "string") {
    return value;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return undefined;
}

/** An optional object field that must be scalar when present. */
function optionalScalarText(
  value: JsonValue | undefined,
  where: string
): Resolution<string | undefined> {
  if (value === undefined) {
    return { ok: true, value: undefined };
  }
  const text = scalarText(value);
  return text === undefined
    ? refuse(`${where} must be text, a number, or a boolean.`)
    : { ok: true, value: text };
}
/** One rule as the script wrote it, before its field is given a type. */
type WrittenRule = {
  readonly field: string;
  readonly operator: string;
  readonly value?: string | undefined;
  readonly values?: readonly string[] | undefined;
  readonly amount?: number | undefined;
  readonly unit?: (typeof TIME_UNITS)[number] | undefined;
  readonly dateTime?: string | undefined;
  readonly recordKey?: string | undefined;
};

function readWrittenRule(
  rule: JsonValue,
  where: string
): Resolution<WrittenRule> {
  if (!isJsonObject(rule)) {
    return refuse(
      `${where} is not a rule. A rule is an object such as { field, op, value }.`
    );
  }
  const extra = unknownKeysReason({ value: rule, allowed: RULE_KEYS, where });
  if (extra) {
    return refuse(extra);
  }
  const field = scalarText(rule.field);
  if (field === undefined) {
    return refuse(`${where} needs field.`);
  }
  if (typeof rule.op !== "string") {
    return refuse(
      `${where} needs op, such as "equals", "greater_than", "is_one_of", "is_true" or "is_set".`
    );
  }
  const values = rule.values;
  if (
    values !== undefined &&
    !(
      Array.isArray(values) &&
      values.every((item) => scalarText(item) !== undefined)
    )
  ) {
    return refuse(`${where} takes values as a list of strings.`);
  }
  const value = optionalScalarText(rule.value, `${where} value`);
  if (!value.ok) {
    return value;
  }
  const dateTime = optionalScalarText(rule.dateTime, `${where} dateTime`);
  if (!dateTime.ok) {
    return dateTime;
  }
  const recordKey = optionalScalarText(rule.key, `${where} key`);
  if (!recordKey.ok) {
    return recordKey;
  }
  const unit = TIME_UNITS.find((candidate) => candidate === rule.unit);
  if (rule.unit !== undefined && unit === undefined) {
    return refuse(`${where} takes unit as one of ${TIME_UNITS.join(", ")}.`);
  }
  if (rule.amount !== undefined && typeof rule.amount !== "number") {
    return refuse(`${where} takes amount as a number.`);
  }
  return {
    ok: true,
    value: omitUndefined({
      field,
      operator: rule.op,
      value: value.value,
      values: Array.isArray(values)
        ? values.flatMap((item) => scalarText(item) ?? [])
        : undefined,
      amount: typeof rule.amount === "number" ? rule.amount : undefined,
      unit,
      dateTime: dateTime.value,
      recordKey: recordKey.value,
    }),
  };
}

function isRuleShape(value: JsonValue): boolean {
  return isJsonObject(value) && "field" in value;
}

function groupShape(
  value: JsonValue,
  where: string
): Resolution<{ logic: GroupLogic; items: JsonValue }> | undefined {
  if (!isJsonObject(value)) {
    return undefined;
  }
  if ("all" in value && !("any" in value)) {
    const extra = unknownKeysReason({ value, allowed: ["all"], where });
    return extra
      ? refuse(extra)
      : { ok: true, value: { logic: "and", items: value.all ?? null } };
  }
  if ("any" in value && !("all" in value)) {
    const extra = unknownKeysReason({ value, allowed: ["any"], where });
    return extra
      ? refuse(extra)
      : { ok: true, value: { logic: "or", items: value.any ?? null } };
  }
  return undefined;
}

/**
 * A Condition spec read into groups. A spec is one rule, `{ all: [...] }` or
 * `{ any: [...] }`, whose items are rules or one level of nested
 * `{ all }` / `{ any }` groups of rules.
 */
function readConditionSpec<Rule>(input: {
  readonly spec: JsonValue | undefined;
  readonly where: string;
  readonly readRule: (rule: WrittenRule, where: string) => Resolution<Rule>;
}): Resolution<ConditionGroups<Rule>> {
  const { spec, where } = input;
  const ruleAt = (value: JsonValue, at: string): Resolution<Rule> => {
    const written = readWrittenRule(value, at);
    return written.ok ? input.readRule(written.value, at) : written;
  };
  const rulesOf = (
    items: JsonValue,
    at: string
  ): Resolution<readonly Rule[]> => {
    if (!Array.isArray(items) || items.length === 0) {
      return refuse(`${at} needs a list of at least one rule.`);
    }
    const rules: Rule[] = [];
    for (const [index, item] of items.entries()) {
      const rule = ruleAt(item, `${at}, rule ${index + 1}`);
      if (!rule.ok) {
        return rule;
      }
      rules.push(rule.value);
    }
    return { ok: true, value: rules };
  };

  if (spec === undefined || spec === null) {
    return refuse(`${where} needs a rule, { all: [...] } or { any: [...] }.`);
  }
  if (isRuleShape(spec)) {
    const rule = ruleAt(spec, where);
    return rule.ok
      ? {
          ok: true,
          value: {
            groupLogic: "and",
            groups: [{ logic: "and", rules: [rule.value] }],
          },
        }
      : rule;
  }
  const topResult = groupShape(spec, where);
  if (!topResult) {
    return refuse(
      `${where} is a rule ({ field, op, value }), { all: [...] } or { any: [...] }.`
    );
  }
  if (!topResult.ok) {
    return topResult;
  }
  const top = topResult.value;
  const items = top.items;
  if (!Array.isArray(items) || items.length === 0) {
    return refuse(`${where} needs a list of at least one rule.`);
  }
  if (items.every(isRuleShape)) {
    const rules = rulesOf(items, where);
    return rules.ok
      ? {
          ok: true,
          value: {
            groupLogic: "and",
            groups: [{ logic: top.logic, rules: rules.value }],
          },
        }
      : rules;
  }
  const groups: { logic: GroupLogic; rules: readonly Rule[] }[] = [];
  for (const [index, item] of items.entries()) {
    const at = `${where}, item ${index + 1}`;
    if (isRuleShape(item)) {
      const rule = ruleAt(item, at);
      if (!rule.ok) {
        return rule;
      }
      groups.push({ logic: "and", rules: [rule.value] });
      continue;
    }
    const nestedResult = groupShape(item, at);
    if (!nestedResult) {
      return refuse(
        `${at} is a rule, or { all: [...] } or { any: [...] } holding rules.`
      );
    }
    if (!nestedResult.ok) {
      return nestedResult;
    }
    const nested = nestedResult.value;
    if (Array.isArray(nested.items) && !nested.items.every(isRuleShape)) {
      return refuse(
        `${at} nests groups two levels deep. A group inside all or any holds rules only.`
      );
    }
    const rules = rulesOf(nested.items, at);
    if (!rules.ok) {
      return rules;
    }
    groups.push({ logic: nested.logic, rules: rules.value });
  }
  return { ok: true, value: { groupLogic: top.logic, groups } };
}

/** A rule over catalog fields (an Event payload or Entity State), typed by the field it names. */
function catalogFieldRule(input: {
  readonly rule: WrittenRule;
  readonly where: string;
  readonly fields: readonly ReferenceField[];
  readonly fieldsName: string;
  readonly subject: string;
  /** Resolves a reference in `value` or `dateTime`; absent where references are refused. */
  readonly resolveValue?:
    | ((text: string, at: string) => Resolution<string>)
    | undefined;
}): Resolution<CatalogFieldRule> {
  const { rule, where } = input;
  if (holdsReference(rule.field)) {
    return refuse(
      `${where}: ${input.subject} reads ${input.fieldsName}, so its field is a path such as "status", and never a reference value.`
    );
  }
  const declaration = findConditionFieldDeclaration(
    input.fields,
    omitUndefined({ field: rule.field, recordKey: rule.recordKey })
  );
  const fieldType = declaration ? conditionTypeOf(declaration.field) : null;
  if (!declaration || fieldType === null) {
    const paths = input.fields
      .filter((field) => field.hidden !== true && conditionTypeOf(field))
      .map((field) => field.path);
    return refuse(
      `${where} names a path that ${input.fieldsName} does not offer as a testable field. ${paths.length > 0 ? `Its testable fields are ${paths.join(", ")}.` : "It offers no testable field."}`
    );
  }
  const operand = (
    text: string | undefined,
    at: string
  ): Resolution<string | undefined> => {
    if (text === undefined || !holdsReference(text)) {
      const typed =
        text === undefined ? undefined : typedTokenReason({ text, where: at });
      return typed === undefined ? { ok: true, value: text } : refuse(typed);
    }
    return input.resolveValue
      ? input.resolveValue(text, at)
      : refuse(
          `${at} compares against a literal value, and never a reference.`
        );
  };
  const value = operand(rule.value, `${where} value`);
  if (!value.ok) {
    return value;
  }
  const dateTime = operand(rule.dateTime, `${where} dateTime`);
  if (!dateTime.ok) {
    return dateTime;
  }
  let resolvedValues: string[] | undefined;
  if (rule.values !== undefined) {
    resolvedValues = [];
    for (const item of rule.values) {
      const resolved = operand(item, `${where} values`);
      if (!resolved.ok) {
        return resolved;
      }
      if (resolved.value !== undefined) {
        resolvedValues.push(resolved.value);
      }
    }
  }
  return {
    ok: true,
    value: omitUndefined({
      field: rule.field,
      recordKey: rule.recordKey,
      fieldType,
      operator: rule.operator,
      value: value.value,
      values: resolvedValues,
      amount: rule.amount,
      unit: rule.unit,
      dateTime: dateTime.value,
    }),
  };
}

/** A Condition step's spec, as `set_condition` takes it, each field resolved for `nodeId`. */
export function readConditionStepSpec(input: {
  readonly spec: JsonValue | undefined;
  readonly nodeId: string;
  readonly context: SpecContext;
}): Resolution<SetConditionInput> {
  const { context } = input;
  const groups = readConditionSpec<ConditionStepRule>({
    spec: input.spec,
    where: "condition",
    readRule: (rule, where) => {
      const sole = soleReference({
        text: rule.field,
        markers: context.markers,
        where: `${where} field`,
      });
      if (!sole.ok) {
        return sole;
      }
      if (sole.value === undefined) {
        return refuse(
          `${where}: a Condition tests a value a step above it offers, so its field is a reference value such as a step's ref("score") or start.ref("plan").`
        );
      }
      const entry = resolveReference({
        reference: sole.value,
        targetNodeId: input.nodeId,
        document: context.document,
        catalog: context.catalog,
      });
      if (!entry.ok) {
        return refuse(`${where}: ${entry.reason}`);
      }
      const fieldType = entry.value.conditionFieldType;
      if (fieldType === undefined) {
        return refuse(
          `${where}: that value cannot be tested, because it is an object or a list, or the steps offering it disagree on its type.`
        );
      }
      const operands = [rule.value, rule.dateTime, ...(rule.values ?? [])];
      if (operands.some((text) => text !== undefined && holdsReference(text))) {
        return refuse(
          `${where} compares against a literal value, and never a reference.`
        );
      }
      const typed = operands.flatMap((text) =>
        text === undefined ? [] : (typedTokenReason({ text, where }) ?? [])
      );
      if (typed[0] !== undefined) {
        return refuse(typed[0]);
      }
      const entity = entry.value.sourceNodeId === ENTITY_STATE_SOURCE_ID;
      return {
        ok: true,
        value: omitUndefined({
          field: entry.value.path,
          sourceNodeId: entity ? undefined : entry.value.sourceNodeId,
          recordKey: rule.recordKey,
          fieldType,
          operator: rule.operator,
          value: rule.value,
          values: rule.values,
          amount: rule.amount,
          unit: rule.unit,
          dateTime: rule.dateTime,
        }),
      };
    },
  });
  return groups.ok
    ? {
        ok: true,
        value: {
          nodeId: input.nodeId,
          groupLogic: groups.value.groupLogic,
          groups: groups.value.groups,
        },
      }
    : groups;
}

const DELAY_KEYS = ["lateness", "requireActualWait", "window", "timezone"];

/** The gate, window and timezone settings shared by duration and until timing. */
function readDelayPolicy(input: {
  readonly wait: JsonObject;
  readonly nodeId: string;
  readonly context: SpecContext;
}): Resolution<Record<string, string>> {
  const { wait } = input;
  const policy: Record<string, string> = {};
  if (wait.lateness !== undefined && wait.requireActualWait === true) {
    return refuse(
      "wait takes lateness or requireActualWait, and not both: lateness lets a late run continue within that limit, requireActualWait skips one whose time has already passed."
    );
  }
  if (wait.lateness !== undefined) {
    const lateness = scalarText(wait.lateness);
    if (lateness === undefined) {
      return refuse(
        'wait.lateness is a duration such as "6h", or a duration reference.'
      );
    }
    const resolved = resolveSoleReferenceToken({
      text: lateness,
      nodeId: input.nodeId,
      context: input.context,
      where: "wait.lateness",
    });
    if (!resolved.ok) {
      return resolved;
    }
    policy.gateMode = "max_lateness";
    policy.maxLateness = resolved.value;
  } else if (wait.requireActualWait === true) {
    policy.gateMode = "require_actual_wait";
  } else if (wait.requireActualWait === false) {
    policy.gateMode = "off";
  } else if (wait.requireActualWait !== undefined) {
    return refuse("wait.requireActualWait is true or false.");
  }
  if (wait.window === "off") {
    policy.allowedHoursMode = "off";
  } else if (isJsonObject(wait.window)) {
    const extraWindow = unknownKeysReason({
      value: wait.window,
      allowed: ["start", "end"],
      where: "wait.window",
    });
    if (extraWindow) {
      return refuse(extraWindow);
    }
    const start = scalarText(wait.window.start);
    const end = scalarText(wait.window.end);
    if (start === undefined || end === undefined) {
      return refuse(
        'wait.window is { start: "09:00", end: "17:00" } or "off".'
      );
    }
    policy.allowedHoursMode = "daily_window";
    policy.windowStart = start;
    policy.windowEnd = end;
  } else if (wait.window !== undefined) {
    return refuse('wait.window is { start: "09:00", end: "17:00" } or "off".');
  }
  const timezone = optionalScalarText(wait.timezone, "wait.timezone");
  if (!timezone.ok) {
    return timezone;
  }
  if (timezone.value !== undefined) {
    policy.timezone = timezone.value;
  }
  return { ok: true, value: policy };
}

/** The token for a string that is one reference alone, resolved for `nodeId`. */
function resolveSoleReferenceToken(input: {
  readonly text: string;
  readonly nodeId: string;
  readonly context: SpecContext;
  readonly where: string;
}): Resolution<string> {
  const sole = soleReference({
    text: input.text,
    markers: input.context.markers,
    where: input.where,
  });
  if (!sole.ok) {
    return sole;
  }
  if (sole.value === undefined) {
    return { ok: true, value: input.text };
  }
  const entry = resolveReference({
    reference: sole.value,
    targetNodeId: input.nodeId,
    document: input.context.document,
    catalog: input.context.catalog,
  });
  return entry.ok
    ? { ok: true, value: entry.value.token }
    : refuse(`${input.where}: ${entry.reason}`);
}

const SUBSCRIPTION_KEYS = ["event", "match", "connectionId"] as const;

/** One Event subscription of an Event wait, with its match typed from the Event's payload. */
function readSubscription(input: {
  readonly subscription: JsonObject;
  readonly where: string;
  readonly checkKeys: boolean;
  readonly nodeId: string;
  readonly context: SpecContext;
}): Resolution<SetWaitEvent> {
  const { subscription, where, context } = input;
  if (input.checkKeys) {
    const extra = unknownKeysReason({
      value: subscription,
      allowed: SUBSCRIPTION_KEYS,
      where,
    });
    if (extra) {
      return refuse(extra);
    }
  }
  const eventName = scalarText(subscription.event);
  if (eventName === undefined) {
    return refuse(`${where} needs event, an exact Event name from events().`);
  }
  const event = findEvent(context.catalog, eventName);
  if (!event) {
    return refuse(
      `${where} names no Event in the catalog. Call events() for the exact names.`
    );
  }
  const connectionId = optionalScalarText(
    subscription.connectionId,
    `${where} connectionId`
  );
  if (!connectionId.ok) {
    return connectionId;
  }
  if (subscription.match === undefined) {
    return {
      ok: true,
      value: omitUndefined({
        event: eventName,
        connectionId: connectionId.value,
      }),
    };
  }
  const groups = readConditionSpec({
    spec: subscription.match,
    where: `${where} match`,
    readRule: (rule, at) =>
      catalogFieldRule({
        rule,
        where: at,
        fields: event.payloadFields,
        fieldsName: `the payload of ${eventName}`,
        subject: "a Wait match",
        resolveValue: (text, valueAt) =>
          resolveSoleReferenceToken({
            text,
            nodeId: input.nodeId,
            context,
            where: valueAt,
          }),
      }),
  });
  if (!groups.ok) {
    return groups;
  }
  return {
    ok: true,
    value: omitUndefined({
      event: eventName,
      connectionId: connectionId.value,
      match: {
        groupLogic: groups.value.groupLogic,
        groups: groups.value.groups,
      },
    }),
  };
}

const DURATION_KEYS = ["duration", ...DELAY_KEYS];
const UNTIL_KEYS = ["until", "offset", ...DELAY_KEYS];
const EVENT_KEYS = ["event", "match", "connectionId", "timeout", "onTimeout"];
const EVENTS_KEYS = ["events", "timeout", "onTimeout"];

/** A Wait spec as `set_wait` takes it, each reference resolved for `nodeId`. */
export function readWaitSpec(input: {
  readonly spec: JsonValue | undefined;
  readonly nodeId: string;
  readonly context: SpecContext;
}): Resolution<SetWaitInput> {
  const wait = input.spec;
  const shapes =
    'wait is { duration: "2d" }, { until: start.ref("appointmentAt"), offset: "-1d" }, { event: "Name", timeout: "7d" } or { events: [...] }.';
  if (!isJsonObject(wait)) {
    return refuse(shapes);
  }
  const keysOf = (allowed: readonly string[]) =>
    unknownKeysReason({ value: wait, allowed, where: "wait" });

  if (wait.duration !== undefined) {
    const extra = keysOf(DURATION_KEYS);
    const duration = scalarText(wait.duration);
    if (extra || duration === undefined) {
      return refuse(extra ?? 'wait.duration is a duration such as "2d".');
    }
    const policy = readDelayPolicy({ ...input, wait });
    return policy.ok
      ? {
          ok: true,
          value: {
            nodeId: input.nodeId,
            wait: { mode: "duration", duration, ...policy.value },
          },
        }
      : policy;
  }
  if (wait.until !== undefined) {
    const extra = keysOf(UNTIL_KEYS);
    const until = scalarText(wait.until);
    if (extra || until === undefined) {
      return refuse(
        extra ??
          'wait.until is a timestamp reference, such as start.ref("appointmentAt"), or an ISO timestamp.'
      );
    }
    const timestamp = resolveSoleReferenceToken({
      text: until,
      nodeId: input.nodeId,
      context: input.context,
      where: "wait.until",
    });
    if (!timestamp.ok) {
      return timestamp;
    }
    const policy = readDelayPolicy({ ...input, wait });
    if (!policy.ok) {
      return policy;
    }
    const offset = optionalScalarText(wait.offset, "wait.offset");
    if (!offset.ok) {
      return offset;
    }
    return {
      ok: true,
      value: {
        nodeId: input.nodeId,
        wait: omitUndefined({
          mode: "until" as const,
          timestamp: timestamp.value,
          offset: offset.value,
          ...policy.value,
        }),
      },
    };
  }
  if (wait.event !== undefined || wait.events !== undefined) {
    const single = wait.event !== undefined;
    const extra = keysOf(single ? EVENT_KEYS : EVENTS_KEYS);
    if (extra) {
      return refuse(extra);
    }
    const listed = single ? [wait] : wait.events;
    if (!Array.isArray(listed) || listed.length === 0) {
      return refuse(
        "wait.events is a list of at least one { event, match?, connectionId? }."
      );
    }
    const events: SetWaitEvent[] = [];
    for (const [index, item] of listed.entries()) {
      if (!isJsonObject(item)) {
        return refuse(`wait.events item ${index + 1} is not an object.`);
      }
      const subscription = readSubscription({
        subscription: item,
        where: single ? "wait" : `wait.events item ${index + 1}`,
        checkKeys: !single,
        nodeId: input.nodeId,
        context: input.context,
      });
      if (!subscription.ok) {
        return subscription;
      }
      events.push(subscription.value);
    }
    const timeout = optionalScalarText(wait.timeout, "wait.timeout");
    if (!timeout.ok) {
      return timeout;
    }
    const onTimeout = (["continue", "skip"] as const).find(
      (behavior) => behavior === wait.onTimeout
    );
    if (wait.onTimeout !== undefined && onTimeout === undefined) {
      return refuse('wait.onTimeout is "continue" or "skip".');
    }
    return {
      ok: true,
      value: {
        nodeId: input.nodeId,
        wait: omitUndefined({
          mode: "event" as const,
          events,
          timeout: timeout.value,
          timeoutBehavior: onTimeout,
        }),
      },
    };
  }
  return refuse(shapes);
}

const START_KEYS = [
  "events",
  "cancelEvents",
  "manualStart",
  "schedules",
  "concurrency",
  "filters",
  "cancelFilters",
  "track",
  "eligibility",
  "connections",
  "correlation",
];

function stringList(
  value: JsonValue | undefined,
  where: string
): Resolution<string[] | undefined> {
  if (value === undefined) {
    return { ok: true, value: undefined };
  }
  return Array.isArray(value) && value.every((item) => typeof item === "string")
    ? { ok: true, value: value.flatMap((item) => scalarText(item) ?? []) }
    : refuse(`${where} is a list of exact Event names.`);
}

/**
 * A record keyed by Event name whose `null` entries clear and whose other
 * entries set, split into the two lists `set_lifecycle_rules` takes.
 */
function eventRecord<Entry>(input: {
  readonly value: JsonValue | undefined;
  readonly where: string;
  readonly readEntry: (event: string, value: JsonValue) => Resolution<Entry>;
}): Resolution<{ set?: Entry[] | undefined; clear?: string[] | undefined }> {
  if (input.value === undefined) {
    return { ok: true, value: {} };
  }
  if (!isJsonObject(input.value)) {
    return refuse(`${input.where} is an object keyed by Event name.`);
  }
  const entries = Object.entries(input.value);
  if (entries.length === 0) {
    return { ok: true, value: { set: [] } };
  }
  const set: Entry[] = [];
  const clear: string[] = [];
  for (const [event, value] of entries) {
    if (value === null) {
      clear.push(event);
      continue;
    }
    const entry = input.readEntry(event, value);
    if (!entry.ok) {
      return entry;
    }
    set.push(entry.value);
  }
  return {
    ok: true,
    value: omitUndefined({
      set: set.length > 0 ? set : undefined,
      clear: clear.length > 0 ? clear : undefined,
    }),
  };
}

/** The start rules a script writes, as `set_lifecycle_rules` takes them. */
export function readStartRules(input: {
  readonly rules: JsonValue | undefined;
  readonly context: SpecContext;
}): Resolution<SetLifecycleRulesInput> {
  const { rules, context } = input;
  if (!isJsonObject(rules)) {
    return refuse(
      'setStart takes an object such as { events: ["order.placed"] }.'
    );
  }
  const extra = unknownKeysReason({
    value: rules,
    allowed: START_KEYS,
    where: "setStart",
  });
  if (extra) {
    return refuse(extra);
  }
  const startEvents = stringList(rules.events, "setStart events");
  if (!startEvents.ok) {
    return startEvents;
  }
  const cancelEvents = stringList(rules.cancelEvents, "setStart cancelEvents");
  if (!cancelEvents.ok) {
    return cancelEvents;
  }

  const eventPayload = (event: string, subject: string) => {
    const found = findEvent(context.catalog, event);
    return found
      ? { ok: true as const, value: found.payloadFields }
      : refuse<readonly ReferenceField[]>(
          `${subject} is keyed by an Event the catalog does not hold. Call events() for the exact names.`
        );
  };
  const filters = (key: "filters" | "cancelFilters", subject: string) =>
    eventRecord({
      value: rules[key],
      where: `setStart ${key}`,
      readEntry: (event, value) => {
        const payload = eventPayload(event, `setStart ${key}`);
        if (!payload.ok) {
          return payload;
        }
        const groups = readConditionSpec({
          spec: value,
          where: `setStart ${key}`,
          readRule: (rule, where) =>
            catalogFieldRule({
              rule,
              where,
              fields: payload.value,
              fieldsName: "that Event's payload",
              subject,
            }),
        });
        return groups.ok
          ? {
              ok: true,
              value: {
                event,
                groupLogic: groups.value.groupLogic,
                groups: groups.value.groups,
              },
            }
          : groups;
      },
    });
  const startFilters = filters("filters", "a Start Filter");
  if (!startFilters.ok) {
    return startFilters;
  }
  const cancelFilters = filters("cancelFilters", "a Cancel Filter");
  if (!cancelFilters.ok) {
    return cancelFilters;
  }

  const connections = eventRecord<{ event: string; connectionId: string }>({
    value: rules.connections,
    where: "setStart connections",
    readEntry: (event, value) => {
      const connectionId = scalarText(value);
      return connectionId === undefined
        ? refuse(
            "setStart connections maps an Event name to a connection id from integrations(), or to null to remove it."
          )
        : { ok: true, value: { event, connectionId } };
    },
  });
  if (!connections.ok) {
    return connections;
  }
  const correlation = eventRecord<{ event: string; path: string }>({
    value: rules.correlation,
    where: "setStart correlation",
    readEntry: (event, value) => {
      const path = scalarText(value);
      return path === undefined
        ? refuse(
            "setStart correlation maps an Event name to a payload path, or to null to remove it."
          )
        : { ok: true, value: { event, path } };
    },
  });
  if (!correlation.ok) {
    return correlation;
  }

  let trackedEntity: SetLifecycleRulesInput["trackedEntity"];
  let clearTrackedEntity: boolean | undefined;
  if (rules.track === null) {
    clearTrackedEntity = true;
  } else if (rules.track !== undefined) {
    const track = rules.track;
    if (!isJsonObject(track)) {
      return refuse(
        'setStart track is { entity: "Customer", bindings: { "order.placed": "customer" } }, with one binding from event(name) for each Start and Cancel Event, or null to stop tracking.'
      );
    }
    const extraTrack = unknownKeysReason({
      value: track,
      allowed: ["entity", "bindings"],
      where: "setStart track",
    });
    if (extraTrack) {
      return refuse(extraTrack);
    }
    const type = scalarText(track.entity);
    const bindings = track.bindings;
    if (type === undefined || !isJsonObject(bindings)) {
      return refuse(
        'setStart track is { entity: "Customer", bindings: { "order.placed": "customer" } }, with one binding from event(name) for each Start and Cancel Event, or null to stop tracking.'
      );
    }
    const parsedBindings: { event: string; binding: string }[] = [];
    for (const [event, binding] of Object.entries(bindings)) {
      const name = scalarText(binding);
      if (name === undefined) {
        return refuse(
          `setStart track.bindings for ${event} must be a binding name from event(name).`
        );
      }
      parsedBindings.push({ event, binding: name });
    }
    trackedEntity = {
      type,
      bindings: parsedBindings,
    };
  }

  let entityEligibility: SetLifecycleRulesInput["entityEligibility"];
  let clearEntityEligibility: boolean | undefined;
  if (rules.eligibility === null) {
    clearEntityEligibility = true;
  } else if (rules.eligibility !== undefined) {
    const eligibility = rules.eligibility;
    if (!isJsonObject(eligibility)) {
      return refuse(
        'setStart eligibility is { checkpoints: ["before-execution", "before-node"], when: { field: "status", op: "equals", value: "active" } }, or null to remove it.'
      );
    }
    const extraEligibility = unknownKeysReason({
      value: eligibility,
      allowed: ["checkpoints", "when"],
      where: "setStart eligibility",
    });
    if (extraEligibility) {
      return refuse(extraEligibility);
    }
    const checkpoints = eligibility.checkpoints;
    const validCheckpoints =
      Array.isArray(checkpoints) &&
      checkpoints.length > 0 &&
      checkpoints.every(
        (checkpoint) =>
          checkpoint === "before-execution" || checkpoint === "before-node"
      );
    if (!validCheckpoints) {
      return refuse(
        'setStart eligibility is { checkpoints: ["before-execution", "before-node"], when: { field: "status", op: "equals", value: "active" } }, or null to remove it.'
      );
    }
    const entityType =
      trackedEntity?.type ??
      readLifecycleRules(
        context.document.nodes.find((node) => node.data.type === "lifecycle")
          ?.data.config
      )?.trackedEntity?.type;
    const entity =
      entityType === undefined
        ? undefined
        : findEntity(context.catalog, entityType);
    if (!entity) {
      return refuse(
        "setStart eligibility reads the tracked Entity's State, and the workflow tracks no Entity the catalog holds. Set track first, in the same call."
      );
    }
    const groups = readConditionSpec({
      spec: eligibility.when,
      where: "setStart eligibility.when",
      readRule: (rule, where) =>
        catalogFieldRule({
          rule,
          where,
          fields: entity.stateFields,
          fieldsName: `the State of ${entity.type}`,
          subject: "Entity Eligibility",
        }),
    });
    if (!groups.ok) {
      return groups;
    }
    entityEligibility = {
      checkpoints: checkpoints.flatMap((checkpoint) =>
        checkpoint === "before-execution" || checkpoint === "before-node"
          ? [checkpoint]
          : []
      ),
      groupLogic: groups.value.groupLogic,
      groups: groups.value.groups,
    };
  }

  const concurrency = rules.concurrency;
  if (
    concurrency !== undefined &&
    concurrency !== "newest-wins" &&
    concurrency !== "first-wins" &&
    concurrency !== "unlimited"
  ) {
    return refuse(
      'setStart concurrency is "newest-wins", "first-wins" or "unlimited".'
    );
  }
  if (
    rules.manualStart !== undefined &&
    typeof rules.manualStart !== "boolean"
  ) {
    return refuse("setStart manualStart is true or false.");
  }
  let schedules: SetLifecycleRulesInput["schedules"];
  if (rules.schedules !== undefined) {
    const listed = rules.schedules;
    if (!Array.isArray(listed)) {
      return refuse(
        'setStart schedules is a list of { cron: "0 9 * * 1-5", timeZone: "America/New_York" }.'
      );
    }
    const parsedSchedules: { cron: string; timeZone: string }[] = [];
    for (const [index, schedule] of listed.entries()) {
      if (!isJsonObject(schedule)) {
        return refuse(
          'setStart schedules is a list of { cron: "0 9 * * 1-5", timeZone: "America/New_York" }.'
        );
      }
      const extraSchedule = unknownKeysReason({
        value: schedule,
        allowed: ["cron", "timeZone"],
        where: `setStart schedules item ${index + 1}`,
      });
      if (extraSchedule) {
        return refuse(extraSchedule);
      }
      if (
        typeof schedule.cron !== "string" ||
        typeof schedule.timeZone !== "string"
      ) {
        return refuse(
          'setStart schedules is a list of { cron: "0 9 * * 1-5", timeZone: "America/New_York" }.'
        );
      }
      parsedSchedules.push({
        cron: schedule.cron,
        timeZone: schedule.timeZone,
      });
    }
    schedules = parsedSchedules;
  }

  return {
    ok: true,
    value: omitUndefined({
      startEvents: startEvents.value,
      cancelEvents: cancelEvents.value,
      concurrency,
      allowManualStart:
        typeof rules.manualStart === "boolean" ? rules.manualStart : undefined,
      schedules,
      startFilters: startFilters.value.set,
      clearStartFilters: startFilters.value.clear,
      cancelFilters: cancelFilters.value.set,
      clearCancelFilters: cancelFilters.value.clear,
      eventConnections: connections.value.set,
      clearEventConnections: connections.value.clear,
      correlationPaths: correlation.value.set,
      clearCorrelationPaths: correlation.value.clear,
      trackedEntity,
      clearTrackedEntity,
      entityEligibility,
      clearEntityEligibility,
    }),
  };
}
