# Built-in integrations

Read [`docs/integrations.md`](../../../docs/integrations.md) for the public
integration, codec, config form, and OAuth contracts. Use `twilio/` as a simple
integration example and `resend/` for provider-backed fields and webhook Events.

## Definition and transport

- Export one named factory from `[name]/index.ts`. Construct the definition
  once unless host options require it per call, as Slack's do. Declare actions
  and their handlers directly inside `defineIntegration` so each handler gets
  the inferred input and credentials types.
- Use `callExternal` from `@wfgraph/core/plugin` for vendor API requests. Keep
  auth headers, endpoints, wire schemas, and error wording in `client.ts`.
  An SDK is appropriate only for protocol logic such as webhook signature
  verification. Keep each integration within its Worker bundle budget and
  use static imports for server modules.
- Put action side effects inside `step.run`. Connection tests in `test.ts`
  return a Promise and use `callExternalAsync` to provide transport. Validate
  known credential formats before calling the vendor. Modules imported by the
  definition should only import types back from `index.ts` to avoid a cycle.
- `ui.ts` is the browser boundary: register each integration's SVG icon
  and any action output renderers in `integrationUi`. Keep vendor clients out.
- Derive fields from input schemas. Use `configFields` only for additional UI
  behavior. Match `optionsSource` to a provider of the right kind; see
  `resend/config-options.ts`. `literal: true` keeps a value out of templating
  in every run mode, which is required for test destinations.

## OAuth adapters

- Keep provider protocol details in `[name]/oauth.ts`. Export an `IntegrationOAuth` value.
  See Slack for registered credentials, Resend and PostHog for metadata clients,
  and `oauth-cimd.ts` for client metadata form requests.
- Keep registered secrets in a closure. For metadata clients, use `context.metadataDocumentUrl`
  for both client IDs and `context.callbackUrl` for the sole redirect URI. Use `pkce: "S256"`
  where required and consume the provided challenge and verifier directly.
- Register the ceiling of supported scopes. When the provider's consent page
  chooses the permissions, omit the requested scope. Return `grantedAccessLabel`
  from the provider response on both exchange and refresh.
- Send exchange, refresh, and revocation as `POST` through `callExternalAsync(callExternal(...))`.
  Set neither an idempotency key nor `safeToRepeat`; core owns the single-writer claim.
  Decode success and error envelopes. Reject incomplete rotations before returning
  and map credentials only to the declared keys.
- Strip secret values and their encoded forms from provider errors. Prefer
  bounded error codes and never log an OAuth request or response body.
- In `oauth.test.ts`, assert the full authorization URL, exact wire requests,
  metadata document for metadata clients, rotation fields, failures, and redaction.
  Browser binding, encrypted storage, refresh claims, and races are core tests.

## Adding or changing an integration

1. Add `./[name]` to `packages/plugins/package.json`. The build and workspace
   aliases already resolve it to `[name]/index.ts`.
2. Register its UI in `ui.ts`, its definition in `integrations.test.ts`, and
   its budget in `scripts/plugins/worker-bundle.test.ts`.
3. Assert contributed action slugs and fields in `[name]/index.test.ts`.
   Use `runAction` for handler behavior with encoded input and the appropriate
   `runMode`; see `slack/send-slack-message.test.ts`. Use recorded wire
   fixtures for client decoders; see `twilio/client.test.ts`.
4. Run `pnpm exec vitest run packages/plugins scripts/plugins/worker-bundle.test.ts`.
   Exercise new integrations through `examples/app.ts`: add a connection,
   build a workflow that uses an action, and run it.
