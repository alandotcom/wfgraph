---
"@wfgraph/core": patch
---

The `hono` peer range is now `^5.0.6`, which includes the security fixes in Hono 5.0.5, and the optional `inngest` peer range is now `^4.28.1`. Runtime dependencies move to `effect` 4.2.2, `postgres` 4.4.0, `@modelcontextprotocol/server` 2.6.0, `quickjs-wasi` 3.11.0, `@hono/node-server` 2.2.0, `@marcbachmann/cel-js` 8.0.1 and `croner` 11.2.1.

An agent script that recurses or nests values too deeply now gets a `RangeError` it can catch, and an uncaught one names the script line.
