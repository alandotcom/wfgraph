# Evals

- Run deterministic `*.test.ts` cases with the root test suite; `*.eval.ts` cases
  call a live model and run only through `pnpm run evals`.
- Filter with `pnpm run evals -t "<title prefix>"`. Scenario titles are truncated
  in test names. An extra `--` before `-t` silently runs the full suite.
- For requested live evals, check the relevant key in both root `.env.local` and
  `.env` before reporting it missing. `load-env.ts` gives `.env.local` precedence.
  Never print keys or commit generated reports under `eval-results/`.
- `WFGRAPH_EVAL_AGENT_PROVIDER` selects `openai` (default), `anthropic`, or
  `openrouter`. Each reads its own `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, or
  `OPENROUTER_API_KEY`. A missing provider key skips the suite. Set
  `WFGRAPH_EVAL_AGENT_MODEL` for non-OpenAI runs. Use `WFGRAPH_EVAL_REASONING_EFFORT`
  to vary effort and `WFGRAPH_EVAL_LABEL` to distinguish reports.
- Check both values of `WFGRAPH_EVAL_TOOLSET` when editing scenarios or judges:
  `script` (default) exercises the built-in agent's `run_script` surface;
  `tools` exercises the host and MCP authoring tools. Compare by
  `usage.metadata.toolset`. A gating judge fails below 1; advisory scores
  are recorded without failing the case.
