# Eval instructions

The eval layer is `src/eval/`: `describeEval` binds a harness and its judges to a Vitest
suite, `EvalReporter` prints each case after the run, and `task.meta.eval` is the record
both read. A gating judge fails a case below 1; an advisory judge is only recorded.
Deterministic support tests (`*.test.ts`) run in the root suite's `node` project through
`pnpm run test`; model-backed evals (`*.eval.ts`) run only through `pnpm run evals`.

Before reporting that `OPENAI_API_KEY` is unavailable, check both `.env.local`
and `.env` at the repository root. The eval configuration loads those files
through `load-env.ts`, with `.env.local` taking precedence. Do not infer key
availability from the current shell environment, and never print the key.

When `OPENAI_API_KEY` is configured in either file, run the requested
model-backed evals. Do not commit the generated reports under `eval-results/`.

Filter a run with `pnpm run evals -t "<name>"`, and never with `pnpm run evals --
-t "<name>"`. The `--` reaches vitest ahead of the pattern, which then selects
nothing and the whole suite runs. Every scenario title is truncated in the test
name, so match a prefix rather than a phrase from the middle. `WFGRAPH_EVAL_LABEL`
names the report the run writes, beside `WFGRAPH_EVAL_AGENT_MODEL` and
`WFGRAPH_EVAL_REASONING_EFFORT`.

`WFGRAPH_EVAL_AGENT_PROVIDER` selects the provider a run measures: `openai`
(the default), `anthropic` or `openrouter`. Each reads its own key,
`OPENAI_API_KEY`, `ANTHROPIC_API_KEY` or `OPENROUTER_API_KEY`, and every
provider but `openai` needs `WFGRAPH_EVAL_AGENT_MODEL`, such as
`claude-sonnet-5-5`. A suite whose provider has no key is skipped.

`WFGRAPH_EVAL_TOOLSET` selects the tools a run offers: `script` (the default),
the `run_script` toolset and its system prompt that the built-in agent runs,
built by core's own `makeBuiltInAgentRunner`, or `tools`, the authoring tools
and their prompt that a host's own runner and an MCP client use
(`evalAgentRunner` in `src/agent/harness.ts`). Every scenario runs in both. In
script mode `EvidenceUseJudge` records itself as not applicable and counts as
neither pass nor failure, `RecoveryJudge` leaves out only its check for a fresh
read_workflow after a refusal, `ValidationJudge` reads the validation the last
`run_script` that changed the graph answered, and `EditSafetyJudge` holds a
script to the builder counterpart of each tool `editSafety.forbiddenMutations`
names, such as `add` for `add_node`. The report names the toolset in each
case's usage line and in `usage.metadata.toolset`.
