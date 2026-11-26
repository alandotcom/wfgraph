/**
 * The operations each authoring tool and each script builder function
 * requires of its caller.
 *
 * One table for every door into the agent's tools: the MCP endpoint refuses a
 * call its caller lacks a grant for, and a chat turn hands the model toolkits
 * whose ungranted tools answer a refusal and whose ungranted builder functions
 * throw one inside the script. A catalog tool or function reads what the
 * editor's bootstrap gives every signed-in caller and needs no grant. Every
 * other one reads the workflow, a write changes it, and `list_integrations`
 * and `integrations()` reveal the operator's Connection ids, which is
 * `integration.getAll`'s to grant. `action()` and `event()` need no grant and
 * answer Connection ids only to a caller that may call `integrations()`.
 */

import { uniq } from "es-toolkit/array";
import {
  BUILDER_FUNCTION_NAMES,
  type BuilderFunctionName,
  CATALOG_BUILDER_FUNCTIONS,
  WRITE_BUILDER_FUNCTIONS,
} from "@wfgraph/agent/script/builder-functions";
import {
  agentToolkit,
  CATALOG_TOOL_NAMES,
  WRITE_TOOL_NAMES,
} from "@wfgraph/agent/toolkit";
import {
  type WfGraphOperation,
  WfGraphOperations,
} from "@wfgraph/shared/authorization/operations";

export type AgentToolName = keyof typeof agentToolkit.tools;

/** The operations a capability needs, from how it is classified. */
function operationsFor(access: {
  readonly catalog: boolean;
  readonly write: boolean;
  readonly revealsConnections: boolean;
}): readonly WfGraphOperation[] {
  return [
    ...(access.catalog ? [] : [WfGraphOperations.workflowGetById]),
    ...(access.write ? [WfGraphOperations.workflowUpdate] : []),
    ...(access.revealsConnections ? [WfGraphOperations.integrationGetAll] : []),
  ];
}

export function agentToolOperations(
  name: AgentToolName
): readonly WfGraphOperation[] {
  return operationsFor({
    catalog: CATALOG_TOOL_NAMES.has(name),
    write: WRITE_TOOL_NAMES.has(name),
    revealsConnections: name === "list_integrations",
  });
}

export function builderFunctionOperations(
  name: BuilderFunctionName
): readonly WfGraphOperation[] {
  return operationsFor({
    catalog: CATALOG_BUILDER_FUNCTIONS.has(name),
    write: WRITE_BUILDER_FUNCTIONS.has(name),
    revealsConnections: name === "integrations",
  });
}

/** What a caller may not use: tools that answer a refusal, and builder functions that throw one. */
export type AgentToolDenials = {
  readonly tools: ReadonlySet<AgentToolName>;
  readonly builderFunctions: ReadonlySet<BuilderFunctionName>;
};

/**
 * The denials of a caller that may use every tool and builder function. A
 * call site names this value to say that nothing is denied, which is right
 * where something else checks each call's grants, as the MCP endpoint does.
 * `makeAgentToolSession` has no default, so a call site cannot forget it.
 */
export const ALL_AGENT_TOOLS_ALLOWED: AgentToolDenials = {
  tools: new Set(),
  builderFunctions: new Set(),
};

/** The tools and builder functions a caller may not use, given the operations it is granted. */
export async function deniedAgentTools(
  allows: (operation: WfGraphOperation) => Promise<boolean>
): Promise<AgentToolDenials> {
  const tools = Object.values(agentToolkit.tools).map((tool) => tool.name);
  const operations = uniq([
    ...tools.flatMap((name) => agentToolOperations(name)),
    ...BUILDER_FUNCTION_NAMES.flatMap((name) =>
      builderFunctionOperations(name)
    ),
  ]);
  const grants = new Map(
    await Promise.all(
      operations.map(
        async (operation) => [operation, await allows(operation)] as const
      )
    )
  );
  const denied = (required: readonly WfGraphOperation[]) =>
    required.some((operation) => !grants.get(operation));
  return {
    tools: new Set(tools.filter((name) => denied(agentToolOperations(name)))),
    builderFunctions: new Set(
      BUILDER_FUNCTION_NAMES.filter((name) =>
        denied(builderFunctionOperations(name))
      )
    ),
  };
}
