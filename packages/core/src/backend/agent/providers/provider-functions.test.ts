import { describe, expect, it } from "vitest";
import {
  DEFAULT_MAX_CONCURRENT_AGENT_TURNS,
  type WfGraphAgentModel,
} from "#src/backend/agent/config";
import type { ScriptExecutor } from "@wfgraph/agent/script/executor";
import { wfAnthropic } from "#src/anthropic";
import { nodeScriptExecutor } from "#src/backend/agent/quickjs-executor-node";
import { wfOpenAi } from "#src/openai";
import { wfOpenAiCompatible } from "#src/openai-compatible";
import { wfOpenRouter } from "#src/openrouter";
import {
  enabled,
  INVALID_TURN_LIMITS,
  settingsOf,
} from "#src/backend/agent/providers/wire-test-support";

/**
 * Each provider function, called with the option that turns the agent on (the
 * key, or the base URL for `wfOpenAiCompatible`) either set or blank.
 */
const PROVIDER_FUNCTIONS: readonly {
  readonly name: string;
  readonly build: (
    switchSet: boolean,
    maxConcurrentTurns?: number,
    executor?: ScriptExecutor
  ) => WfGraphAgentModel;
}[] = [
  {
    name: "wfOpenAi",
    build: (switchSet, maxConcurrentTurns, executor) =>
      wfOpenAi({
        apiKey: switchSet ? "sk-test" : "",
        maxConcurrentTurns,
        executor,
      }),
  },
  {
    name: "wfAnthropic",
    build: (switchSet, maxConcurrentTurns, executor) =>
      wfAnthropic({
        apiKey: switchSet ? "sk-ant-test" : "",
        model: "claude-opus-5-5",
        maxConcurrentTurns,
        executor,
      }),
  },
  {
    name: "wfOpenRouter",
    build: (switchSet, maxConcurrentTurns, executor) =>
      wfOpenRouter({
        apiKey: switchSet ? "sk-or-test" : "",
        model: "openai/gpt-6.1-terra",
        maxConcurrentTurns,
        executor,
      }),
  },
  {
    name: "wfOpenAiCompatible",
    build: (switchSet, maxConcurrentTurns, executor) =>
      wfOpenAiCompatible({
        baseUrl: switchSet ? "http://localhost:11434/v1" : "",
        model: "qwen3",
        maxConcurrentTurns,
        executor,
      }),
  },
];

describe.each(PROVIDER_FUNCTIONS)("$name", ({ name, build }) => {
  it("leaves the agent off when the option that turns it on is blank", () => {
    expect(settingsOf(build(false))).toEqual({ enabled: false });
  });

  it("runs scripts on the host's executor, and on QuickJS when it passes none", () => {
    const executor: ScriptExecutor = {
      execute: async () => ({ result: undefined }),
    };

    expect(enabled(build(true, undefined, executor)).executor).toBe(executor);
    expect(enabled(build(true)).executor).toBe(nodeScriptExecutor);
  });

  it("keeps a valid turn limit and defaults an absent one", () => {
    expect(enabled(build(true, 16)).maxConcurrentTurns).toBe(16);
    expect(enabled(build(true)).maxConcurrentTurns).toBe(
      DEFAULT_MAX_CONCURRENT_AGENT_TURNS
    );
  });

  it.each(INVALID_TURN_LIMITS)(
    "refuses a turn limit of %s, whether the agent would be on or off",
    (maxConcurrentTurns) => {
      const message = `${name}'s maxConcurrentTurns must be a positive integer`;
      expect(() => build(true, maxConcurrentTurns)).toThrow(message);
      expect(() => build(false, maxConcurrentTurns)).toThrow(message);
    }
  );
});
