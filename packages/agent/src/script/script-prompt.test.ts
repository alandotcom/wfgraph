import { describe, expect, it } from "@effect/vitest";
import { Tool } from "effect/ai";
import { buildSystemPrompt } from "#src/prompt";
import { agentToolkit } from "#src/toolkit";
import {
  BUILDER_FUNCTION_NAMES,
  BUILDER_FUNCTIONS,
} from "#src/script/builder-functions";
import {
  buildScriptSystemPrompt,
  SCRIPT_BUILDER_DECLARATION,
} from "#src/script/script-prompt";
import { scriptToolkit } from "#src/script/run-script";

const OPENING_BRACKETS = "([{<";
const CLOSING_BRACKETS = ")]}>";

/**
 * The declaration of `name` in `SCRIPT_BUILDER_DECLARATION`: each parameter's
 * name, and the rest of the line after the parameter list's closing
 * parenthesis, which begins with the return type. The parameter list is split
 * at the commas no bracket encloses, since a parameter's type can hold commas
 * of its own. The scanner counts `<` as an opening bracket and `>` as a closing
 * one, so a parameter type holding `=>` would close a bracket it never opened;
 * declaring a function-typed parameter needs the scanner to skip `=>` first.
 * Answers `undefined` when the declaration has no `function name(`.
 */
function declaredSignature(
  name: string
): { parameters: string[]; afterParameters: string } | undefined {
  const opening = `function ${name}(`;
  const start = SCRIPT_BUILDER_DECLARATION.indexOf(opening);
  if (start === -1) return undefined;
  const rest = SCRIPT_BUILDER_DECLARATION.slice(start + opening.length);
  const parameters: string[] = [];
  let depth = 0;
  let current = "";
  for (const [index, char] of rest.split("").entries()) {
    if (depth === 0 && char === ")") {
      if (current.trim() !== "") parameters.push(current);
      return {
        parameters: parameters.map(
          (parameter) => parameter.split(/[?:]/u)[0]?.trim() ?? ""
        ),
        afterParameters: rest.slice(index + 1).split("\n")[0] ?? "",
      };
    }
    if (depth === 0 && char === ",") {
      parameters.push(current);
      current = "";
      continue;
    }
    if (OPENING_BRACKETS.includes(char)) depth += 1;
    if (CLOSING_BRACKETS.includes(char)) depth -= 1;
    current += char;
  }
  return undefined;
}

describe("the script-mode system prompt", () => {
  it.each(BUILDER_FUNCTION_NAMES)(
    "declares %s with the parameter names and answer kind of its BUILDER_FUNCTIONS entry",
    (name) => {
      const { parameters, answer } = BUILDER_FUNCTIONS[name];
      const declared = declaredSignature(name);

      expect(declared, `function ${name}( is declared`).toBeDefined();
      expect(declared?.parameters).toEqual(parameters);
      if (answer === "step") {
        expect(declared?.afterParameters).toMatch(/^: Promise<Step>;/u);
      }
      if (answer === "nothing") {
        expect(declared?.afterParameters).toMatch(/^: Promise<void>;/u);
      }
      if (answer === "value" || answer === "workflow") {
        expect(declared?.afterParameters).not.toMatch(/^: Promise<Step>;/u);
        expect(declared?.afterParameters).not.toMatch(/^: Promise<void>;/u);
      }
    }
  );

  it("declares the ref every reference source answers", () => {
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
