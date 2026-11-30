/**
 * The HTTP transport a step's effect runs with.
 *
 * `defineStep` provides this to every handler, which is what lets an
 * integration call an external system without saying where its HTTP client
 * comes from. `callExternalAsync` provides it for the one caller that is still
 * a Promise at its edge, a connection test, so nothing outside this package
 * names the layer.
 */

import type { Layer } from "effect";
import { FetchHttpClient, type HttpClient } from "effect/http";

/**
 * Effect's fetch client, which reads `globalThis.fetch` at each request unless
 * `FetchHttpClient.Fetch` is provided, so a suite stubbing fetch per case
 * reaches its own stub. `external-transport.test.ts` holds it to that.
 */
export const ExternalTransport: Layer.Layer<HttpClient.HttpClient> =
  FetchHttpClient.layer;
