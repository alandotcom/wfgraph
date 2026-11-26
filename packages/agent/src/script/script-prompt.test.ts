import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { Tool } from "effect/ai";
import { makeWorkflowDraft } from "#src/document";
import { buildSystemPrompt } from "#src/prompt";
import { agentToolkit } from "#src/toolkit";
import { fixtureCatalog } from "#src/tools/catalog-fixture";
import { makeBuilderHost } from "#src/script/builder";
import { ALL_BUILDER_FUNCTIONS_ALLOWED } from "#src/script/builder-functions";
import {
  buildScriptSystemPrompt,
  SCRIPT_BUILDER_DECLARATION,
} from "#src/script/script-prompt";
import { makeReferenceRegistry } from "#src/script/script-references";
import { scriptToolkit } from "#src/script/run-script";

/** The names the builder's host functions answer to, which the prelude defines for the script. */
function builderFunctionNames(): string[] {
  const draft = Effect.runSync(
    makeWorkflowDraft({
      document: { nodes: [], edges: [] },
      catalog: fixtureCatalog,
      integrations: [],
      validateUpdate: () => null,
      validateDraft: () => ({
        draftValid: true,
        structuralIssues: [],
        publishBlockers: [],
        warnings: [],
      }),
    })
  );
  return Object.keys(
    makeBuilderHost({
      scratch: draft,
      opening: { nodes: [], edges: [] },
      registry: makeReferenceRegistry("prompt"),
      refused: ALL_BUILDER_FUNCTIONS_ALLOWED,
    })
  );
}

describe("the script-mode system prompt", () => {
  it("declares every builder function a script can call", () => {
    // `ref` is reached through start.ref, entity.ref and a step's ref.
    const names = builderFunctionNames().filter((name) => name !== "ref");
    for (const name of names) {
      expect(SCRIPT_BUILDER_DECLARATION, name).toMatch(
        new RegExp(`function ${name}\\(`, "u")
      );
    }
    expect(SCRIPT_BUILDER_DECLARATION).toContain("ref(path: string): Ref");
  });

  it("names no tool the script toolset does not offer", () => {
    const offered = new Set(Object.keys(scriptToolkit.tools));
    const prompt = buildScriptSystemPrompt();
    for (const name of Object.keys(agentToolkit.tools)) {
      if (!offered.has(name)) {
        expect(prompt, name).not.toContain(name);
      }
    }
  });

  it("is shorter than the authoring rules of today's tools", () => {
    const lines = (text: string) => text.split("\n").length;
    expect(lines(buildScriptSystemPrompt())).toBeLessThan(
      lines(buildSystemPrompt())
    );
  });
});

describe("the script toolkit", () => {
  it("describes every tool and every parameter the model reads", () => {
    for (const tool of Object.values(scriptToolkit.tools)) {
      expect(tool.description?.trim(), tool.name).toBeTruthy();
      const schema = Tool.getJsonSchema(tool) as {
        properties?: Record<string, { description?: string }>;
      };
      for (const [name, property] of Object.entries(schema.properties ?? {})) {
        expect(
          property.description?.trim(),
          `${tool.name}.${name}`
        ).toBeTruthy();
      }
    }
  });
});
