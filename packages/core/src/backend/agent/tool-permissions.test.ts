import { describe, expect, it } from "vitest";
import { BUILDER_FUNCTION_NAMES } from "@wfgraph/agent/script/builder-functions";
import { WfGraphOperations } from "@wfgraph/shared/authorization/operations";
import {
  builderFunctionOperations,
  deniedAgentTools,
} from "#src/backend/agent/tool-permissions";

const { integrationGetAll, workflowGetById, workflowUpdate } =
  WfGraphOperations;

describe("builderFunctionOperations", () => {
  // Written out in full so a builder function added without a decision about
  // its grants fails here, rather than running under whatever its sets imply.
  it("asks each builder function for the grants its counterpart tool asks", () => {
    const read = [workflowGetById.id];
    const write = [workflowGetById.id, workflowUpdate.id];
    expect(
      Object.fromEntries(
        BUILDER_FUNCTION_NAMES.map((name) => [
          name,
          builderFunctionOperations(name).map((operation) => operation.id),
        ])
      )
    ).toEqual({
      actions: [],
      action: [],
      events: [],
      event: [],
      integrations: [integrationGetAll.id],
      ref: read,
      workflow: read,
      step: read,
      readable: read,
      validate: read,
      setStart: write,
      add: write,
      insert: write,
      update: write,
      remove: write,
      connect: write,
      disconnect: write,
      revertTurn: write,
    });
  });
});

describe("deniedAgentTools", () => {
  it("denies the write tools and write functions to a caller who may only read", async () => {
    const denied = await deniedAgentTools(
      async (operation) => operation.id !== workflowUpdate.id
    );

    expect(denied.tools).toContain("add_node");
    expect(denied.tools).not.toContain("read_workflow");
    expect([...denied.builderFunctions].toSorted()).toEqual(
      [
        "setStart",
        "add",
        "insert",
        "update",
        "remove",
        "connect",
        "disconnect",
        "revertTurn",
      ].toSorted()
    );
  });

  it("denies nothing to a caller granted everything", async () => {
    const denied = await deniedAgentTools(async () => true);

    expect(denied.tools.size).toBe(0);
    expect(denied.builderFunctions.size).toBe(0);
  });
});
