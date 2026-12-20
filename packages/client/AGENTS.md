# Editor

Read [`PRODUCT.md`](PRODUCT.md) and [`DESIGN.md`](DESIGN.md) for UI work. Use Base UI
primitives. The agent panel uses assistant-ui's headless primitives with the local UI
components; importing assistant-ui's widget primitives can pull in Radix.

## State and effects

- Jotai holds UI state. Use `useAtomValue` for reads, `useSetAtom` for writes, and `useAtom`
  when both are needed. Server-owned state belongs in the query cache.
- Only `src/hooks/effects.ts` imports `useEffect` or `useLayoutEffect`. Use its named hooks
  for actual synchronization. Fetch in a query, derive in render, and handle user actions
  in the event handler.
- Use `ExtensionCatalogProvider` in fixtures and pass the catalog explicitly to pure
  helpers. Only `extensions.test.ts` stubs the fetch for catalog hydration.

## RPC and cache

- Use `orpcQuery` from `src/lib/rpc-query.ts` for reads and mutations. Keep raw `workflowApi`
  in the autosave store outside React. Query keys derive from the shared RPC contract.
- Use a stable module-level `select`. Read with `queryClient.query`; a cached query with
  `staleTime: "static"` cannot guarantee that a read sees a preceding write.
- A mutation calls the appropriate `refresh*` helper in `onSuccess`. Keep invalidation
  targets in `src/lib/rpc-query.ts` and use exact procedure keys. An area key includes
  the Runs view's polling queries. `cacheWorkflowPublication` is the exception: it patches
  the returned publication fields into the open workflow's entry.
- Set `mutationMeta.errorShownByCaller` only for errors the caller renders. Use a predicate
  if the caller handles specific wire codes. Per-call handlers disappear on unmount;
  the global `MutationCache` still shows unclaimed failures.
- Keep the workflow list subscriber updating the list cache and disconnecting when the
  page is hidden. Draft subscription event IDs are persisted revisions; reconnect from
  the last received ID.

## Build

`vite.config.ts` is for the editor build and development server; tests use the root
`vitest.config.ts`. After changing how assets are served, run the client bundle test and
`pnpm run start:smoke` against the built packages.
