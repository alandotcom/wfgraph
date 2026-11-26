---
"@wfgraph/core": minor
---

The build agent a provider function turns on (`wfOpenAi`, `wfAnthropic`, `wfOpenRouter` or `wfOpenAiCompatible`) now edits a workflow by writing a short JavaScript program in one tool, `run_script`, beside the run tools `list_runs`, `read_run`, `start_test_run` and `list_field_options`. Each program runs in an interpreter inside the server process under a memory limit and a time limit, its edits land on the draft as one change, and the caller's grants apply to each builder function as they apply to the matching authoring tool. A host with its own runner (`agent: { runner }` and `streamAgentTurn`) and an MCP client keep the authoring tools unchanged. A Cloudflare Worker host needs no new configuration, and a provider entry adds a 623 KiB WebAssembly module and about 110 KiB of JavaScript to the Worker's upload.
