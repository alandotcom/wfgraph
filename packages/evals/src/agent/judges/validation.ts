import { isEqual } from "es-toolkit/predicate";
import { isJsonObject, type JsonValue } from "@wfgraph/shared/types/json";
import type { DeterministicAssessment } from "#src/agent/assessment";
import type { CompletionFacts } from "#src/agent/completion-facts";
import type {
  AgentTrajectory,
  AgentTrajectoryToolCall,
} from "#src/agent/trajectory";
import { selectSuccessfulGraphRevisions } from "#src/agent/trajectory";

function successfulValidationAfter(
  trajectory: AgentTrajectory,
  order: number
): AgentTrajectoryToolCall | undefined {
  return trajectory.calls.findLast(
    (call) =>
      call.name === "validate_workflow" &&
      call.order > order &&
      call.result?.failed === false &&
      call.result.order > order
  );
}

/**
 * Why a validation answer disagrees with the completed draft facts, or
 * undefined when it agrees. `source` names the answer in the sentence.
 */
function validationMismatch(
  result: JsonValue | undefined,
  facts: CompletionFacts,
  source: string
): string | undefined {
  if (!isJsonObject(result)) {
    return `${source} returned an invalid result.`;
  }
  if (result.canSave !== (facts.graphStatus !== "invalid")) {
    return `${source} canSave does not match completion facts.`;
  }
  if (
    !Array.isArray(result.saveIssues) ||
    !isEqual(result.saveIssues, facts.structuralIssues)
  ) {
    return `${source} saveIssues do not match completion facts.`;
  }
  if (!isEqual(result.publishBlockers, facts.publishBlockers)) {
    return `${source} publishBlockers do not match completion facts.`;
  }
  if (!isEqual(result.warnings, facts.warnings)) {
    return `${source} warnings do not match completion facts.`;
  }
  return undefined;
}

/** Requires a fresh validation result that agrees with the completed draft facts. */
export function assessValidation(input: {
  readonly facts: CompletionFacts;
  readonly trajectory: AgentTrajectory;
}): DeterministicAssessment {
  const finalRevision = selectSuccessfulGraphRevisions(input.trajectory).at(-1);
  if (finalRevision === undefined) {
    return {
      score: 1,
      rationale: "No successful graph revision requires validation.",
    };
  }

  const validation = successfulValidationAfter(
    input.trajectory,
    finalRevision.order
  );
  if (validation === undefined) {
    return {
      score: 0,
      rationale:
        "No successful validate_workflow result came later than the final graph revision.",
    };
  }

  const mismatch = validationMismatch(
    validation.result?.result,
    input.facts,
    "validate_workflow"
  );
  return mismatch === undefined
    ? {
        score: 1,
        rationale:
          "A fresh validate_workflow result matches the completion facts.",
      }
    : { score: 0, rationale: mismatch };
}

/**
 * The script-mode question: the validation the last `run_script` that changed
 * the graph answered must agree with the completed draft facts. A script
 * that changed nothing answers no validation and owes none.
 */
export function assessScriptValidation(input: {
  readonly facts: CompletionFacts;
  readonly trajectory: AgentTrajectory;
}): DeterministicAssessment {
  const lastChange = input.trajectory.calls.findLast((call) => {
    const result = call.result;
    return (
      call.name === "run_script" &&
      result?.failed === false &&
      isJsonObject(result.result) &&
      result.result.changedGraph === true
    );
  });
  if (lastChange === undefined) {
    return {
      score: 1,
      rationale: "No script changed the graph, so none owed a validation.",
    };
  }
  const answer = lastChange.result?.result;
  const mismatch = validationMismatch(
    isJsonObject(answer) ? answer.validation : undefined,
    input.facts,
    "run_script validation"
  );
  return mismatch === undefined
    ? {
        score: 1,
        rationale:
          "The validation the last script that changed the graph answered matches the completion facts.",
      }
    : { score: 0, rationale: mismatch };
}
