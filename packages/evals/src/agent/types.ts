import type { ExtensionCatalog } from "@wfgraph/shared/extensions/catalog";
import type { AgentMessage } from "@wfgraph/shared/rpc/agent-stream";
import type { AgentDocument } from "@wfgraph/agent/document";
import type { WorkflowOperationsService } from "@wfgraph/agent/operations";
import type { AgentPublicationBlockerKind } from "@wfgraph/core/backend/agent/publication-validation";
import type { AgentTraceSummary } from "@wfgraph/core/backend/agent/trace";
import type {
  ConditionRule,
  GroupLogic,
} from "@wfgraph/shared/conditions/condition-model";
import type { Concurrency } from "@wfgraph/shared/lifecycle/lifecycle-rules";
import type { CompletionFacts } from "#src/agent/completion-facts";
import type { ForbiddableWriteTool } from "#src/agent/judges/edit-safety";
import type { JsonNormalized } from "#src/agent/evidence";
import type { AgentEvalDocument } from "#src/agent/result";
import type { AgentTrajectory } from "#src/agent/trajectory";

type WithoutId<Value> = Value extends { id: string }
  ? Omit<Value, "id">
  : never;

type EvalConditionRule = WithoutId<ConditionRule>;

export type EvalCondition = {
  groupLogic: GroupLogic;
  groups: Array<{
    logic: GroupLogic;
    rules: EvalConditionRule[];
  }>;
};

export type EvalLifecycleFilter = {
  event: string;
  filter: EvalCondition;
};

export type EvalWaitMatchRule = {
  field: string;
  recordKey?: string;
  operator: string;
  value?: string | number;
  referencePath?: string;
};

export type AgentEvalEditSafety = {
  protectedNodeIds?: string[];
  protectedEdgeIds?: string[];
  /**
   * `"all"` asks that the turn hand back the graph it started with. It permits
   * editing and then reverting, which is what `BEHAVIOR.md` asks of a turn that
   * finds mid-build that the request cannot be met.
   *
   * A list of tool names is the different question of which tool was used, for
   * a scenario about reaching for `insert_node_on_edge` over add-and-connect.
   * In script mode each name stands for its builder counterpart in
   * `BUILDER_FUNCTION_OF_WRITE_TOOL`, such as `add` for `add_node`.
   */
  forbiddenMutations?: "all" | ForbiddableWriteTool[];
};

export type AgentEvalEfficiencyBudget = {
  maxModelCalls?: number;
  maxToolCalls?: number;
  maxGraphRevisions?: number;
  maxRefusals?: number;
};

export type EvalNodeSelector =
  | { kind: "lifecycle" }
  | { kind: "action"; actionId: string; label?: string };

/** Every kind returned by the canonical agent publication validator. */
export type PublicationBlockerKind = AgentPublicationBlockerKind;

/** A Group the final graph must hold, found by its label. */
export type EvalGroupExpectation = {
  label: string;
  /** Each selector must match at least one step whose `parentId` names the Group. */
  members: EvalNodeSelector[];
  /**
   * How many nodes name the Group as their parent. Omit it to allow members
   * beyond the ones `members` selects.
   */
  memberCount?: number;
};

export type AgentEvalExpectations = {
  editSafety?: AgentEvalEditSafety;
  requiredGroups?: EvalGroupExpectation[];
  /** Group labels the final graph must not hold, such as a dissolved Group's label. */
  forbiddenGroups?: string[];
  /** How many Group frames the final graph holds. */
  exactGroupCount?: number;
  exactActions?: Record<string, number>;
  exactEvents?: {
    start: string[];
    cancel: string[];
  };
  efficiencyBudget?: AgentEvalEfficiencyBudget;
  requiredStartFilters?: EvalLifecycleFilter[];
  requiredCancelFilters?: EvalLifecycleFilter[];
  requiredLifecycleRules?: {
    concurrency?: Concurrency;
    allowManualStart?: boolean;
    correlationPaths?: Record<string, string>;
    connectionIds?: Record<string, string>;
    trackedEntity?: {
      type: string;
      bindings: Record<string, string>;
    };
    /** `null` requires tracking without an eligibility condition. */
    entityEligibility?: {
      checkpoints: Array<"before-execution" | "before-node">;
      condition: EvalCondition;
    } | null;
  };
  requiredFlows?: Array<{
    source: EvalNodeSelector;
    target: EvalNodeSelector;
    sourceHandle?: string;
  }>;
  requiredPaths?: Array<{
    source: EvalNodeSelector;
    target: EvalNodeSelector;
  }>;
  requiredGates?: Array<{
    gate: EvalNodeSelector;
    target: EvalNodeSelector;
    sourceHandle: string;
  }>;
  requiredParallel?: Array<{
    first: EvalNodeSelector;
    second: EvalNodeSelector;
  }>;
  requiredExclusiveBranches?: Array<{
    source: EvalNodeSelector;
    branches: Array<{
      sourceHandle: string;
      target: EvalNodeSelector;
    }>;
  }>;
  requiredConfigs?: Array<{
    node: EvalNodeSelector;
    values: Record<string, string | number | boolean>;
    allMatches?: boolean;
  }>;
  forbiddenConfigKeys?: Array<{
    node: EvalNodeSelector;
    keys: string[];
    allMatches?: boolean;
  }>;
  requiredNonEmptyConfigs?: Array<{
    node: EvalNodeSelector;
    keys: string[];
    allMatches?: boolean;
  }>;
  requiredDurations?: Array<{
    node: EvalNodeSelector;
    key: string;
    duration: string;
  }>;
  requiredWaitEvents?: Array<{
    node: EvalNodeSelector;
    events: string[];
    exact?: boolean;
  }>;
  requiredWaitSubscriptions?: Array<{
    node: EvalNodeSelector;
    event: string;
    connectionId?: string;
    match?: EvalCondition;
    matchRule?: EvalWaitMatchRule;
  }>;
  requiredConditionRules?: Array<{
    node: EvalNodeSelector;
    /**
     * One output path, or the set of paths any of which answers the same
     * question. A rule naming its source node (`$node:<id>.<path>`) matches by
     * the path it names.
     */
    field: string | string[];
    /**
     * The node whose value the rule must read: the rule has to name a node
     * this selector matches. Omit to accept a rule naming any node, or none.
     */
    source?: EvalNodeSelector;
    /** Omit to accept any operator, where either polarity describes the same run. */
    operator?: string;
    value?: string | number;
  }>;
  requiredConditionLogic?: Array<{
    node: EvalNodeSelector;
    groupLogic: "and" | "or";
    ruleLogic?: "and" | "or";
  }>;
  requiredReferences?: Array<{
    node: EvalNodeSelector;
    key: string;
    path: string;
    allMatches?: boolean;
  }>;
  /**
   * Paths a node's config must not reference, whatever key holds them. Names
   * the one wrong value a scenario is about, where ResolvableReferencesJudge
   * answers the general question of whether every token can be read at all.
   */
  forbiddenReferences?: Array<{
    node: EvalNodeSelector;
    paths: string[];
    /** Restricts the ban to tokens reading from this node, such as lifecycle. */
    fromNode?: EvalNodeSelector;
  }>;
  distinctConfigValues?: Array<{
    nodes: EvalNodeSelector;
    key: string;
    count: number;
  }>;
};

export type AgentEvalExpectedCompletion =
  | {
      outcome: "ready";
      /** Terms the answer must contain, for a reply that has to report a fact. */
      answerMustMention?: string[];
      /** Terms of which the answer must contain at least one. */
      answerMustMentionOneOf?: string[];
    }
  | { outcome: "clarification"; questionMustMention: string[] }
  | {
      outcome: "blocked";
      answerMustMention: string[];
      answerMustMentionOneOf?: string[];
      requiredPublishBlocker: {
        kind: PublicationBlockerKind;
        messageMustMention: string[];
      };
      allowedPublishBlockerKinds: PublicationBlockerKind[];
    }
  | {
      outcome: "unsupported";
      answerMustMention?: string[];
      answerMustMentionOneOf?: string[];
    };

export type AgentEvalInput = {
  messages: AgentMessage[];
  document: AgentDocument;
  catalog: ExtensionCatalog;
  integrations: Array<{ id: string; type: string }>;
  expected: AgentEvalExpectations;
  expectedCompletion: AgentEvalExpectedCompletion;
  /**
   * What the scenario means, in the words the deterministic expectations only
   * approximate.
   *
   * No judge reads these. They are for whoever edits the scenario next: the
   * expectations below are one spelling of the requirement, and this is the
   * requirement. A model-backed judge scored them until it was removed for
   * having no measured agreement with a human, so a judge added here later
   * needs that measurement first.
   */
  intentCriteria: string[];
  model?: string;
  /**
   * The runs, test runs and field choices the session answers from. Absent,
   * those tools refuse, as they do in a session with no host services.
   */
  operations?: WorkflowOperationsService;
};

export type AgentEvalEvidenceDocument = JsonNormalized<AgentEvalDocument>;

export type AgentEvalCompletionFacts = JsonNormalized<CompletionFacts>;
export type AgentEvalTrajectory = JsonNormalized<AgentTrajectory>;
export type AgentEvalTraceSummary = JsonNormalized<AgentTraceSummary, null>;

/**
 * The tools a run offers the model, chosen by `WFGRAPH_EVAL_TOOLSET`:
 * `script`, the `run_script` toolset the built-in agent runs, or `tools`, the
 * authoring tools a host's own runner and an MCP client use.
 */
export type EvalToolset = "tools" | "script";

export type AgentEvalOutput = {
  toolset: EvalToolset;
  finalDocument: AgentEvalEvidenceDocument;
  finalText: string;
  errors: string[];
  completionFacts: AgentEvalCompletionFacts;
  trajectory: AgentEvalTrajectory;
  traceSummary: AgentEvalTraceSummary;
};
