---
title: Middleware System
description: Deep dive into the BTPS Server SDK middleware system, phases, steps, and best practices.
sidebar_label: Middleware System
---

# Middleware System in BTPS Server

The BTPS Server SDK features a powerful, phase-based middleware system that lets you intercept, validate, transform, and control every step of the request lifecycle. Middleware is the primary way to add custom business logic, security, logging, and multi-tenant routing.

## Default Middleware: Quick Start

For development and tests, the SDK provides a **default middleware set**. A BTPS server never loads it by itself; you include it from your middleware file:

- **IP-based rate limiting** (before parsing)
- **Identity-based rate limiting** (after signature verification, so only a proven sender is counted)
- **Signature and trust verification metrics**
- **Message processing metrics**
- **Error logging**

This default middleware is defined in [`defaultMiddleware.ts`](https://github.com/openbtps/btps-node/blob/master/src/server/libs/defaultMiddleware.ts) and can be used as-is or as a starting point for your own configuration.

**How to use:**

- If you do not specify a custom middleware file, the server will not use this default middleware as its purely for inspection and implementation guide. However one can include this default middleware into the btps.middleware.mjs of the running server root folder
- To customize, you can import and extend it in your own middleware file:

```js
import { createDefaultMiddleware } from '@btps/sdk/server/core';

export default function createMiddleware() {
  return [
    ...createDefaultMiddleware(),
    // Add your custom middleware here
  ];
}
```

See [`example.btps.middleware.mjs`](https://github.com/openbtps/btps-node/blob/master/example.btps.middleware.mjs) for a real-world example of extending and customizing the default middleware.

> **Note:** The default middleware keeps its counters in the server's own memory, so it is for development and tests only. In production, use middleware backed by shared services, such as Redis for rate limiting behind the `RateLimiter` contract and Prometheus for metrics.

## Middleware Phases & Steps

Middleware can be registered for specific **phases** and **steps** in the request lifecycle:

| Phase  | Step                  | Description                                             |
| ------ | --------------------- | ------------------------------------------------------- |
| before | parsing               | Before request is parsed/validated                      |
| after  | parsing               | After request is parsed/validated                       |
| before | signatureVerification | Before signature is verified                            |
| after  | signatureVerification | After signature is verified                             |
| before | trustVerification     | Before trust is checked                                 |
| after  | trustVerification     | After trust is checked                                  |
| before | onArtifact            | Before the artifact is handed over (takes the artifact) |
| after  | onArtifact            | After the artifact is handed over                       |
| before | onError               | Before error is handled                                 |
| after  | onError               | After error is handled                                  |

## Middleware Execution Flow

```mermaid
flowchart TD
  A[Incoming TLS line] --> S{Size within maxArtifactSizeKb?}
  S -- no --> X1[BTP_ERROR_ARTIFACT_TOO_LARGE]
  S -- yes --> B[before:parsing]
  B --> C[Parse & Validate]
  C --> D[after:parsing]
  D --> V{Version supported?}
  V -- no --> X2[BTP_ERROR_VERSION_UNSUPPORTED]
  V -- yes --> T{control or identityLookup?}
  T -- yes --> Y[Answered here; no later phase runs]
  T -- no --> E[before:signatureVerification]
  E --> F[Verify Signature]
  F --> G[after:signatureVerification]
  G --> F2{Signature valid?}
  F2 -- no --> X3[A signature error, e.g. BTP_ERROR_SIG_VERIFICATION, or since 1.2 a cosignature that does not hold, a cosignature's timestamp missing or invalid, or a key its chain retired or revoked]
  F2 -- yes --> W{issuedAt within 300 seconds?}
  W -- no --> X4[BTP_ERROR_ARTIFACT_TIME_WINDOW]
  W -- yes --> H[before:trustVerification]
  H --> I[Verify Trust]
  I --> J[after:trustVerification]
  J --> I2{Trusted?}
  I2 -- no --> X5[BTP_ERROR_TRUST_NOT_ALLOWED, TRUST_EXPIRED or PRIVACY_TYPE, or since 1.2 a permission refusal]
  I2 -- yes --> K[before:onArtifact]
  K --> L{A handler, forwardTo or before:onArtifact middleware?}
  L -- no --> X6[BTP_ERROR_ARTIFACT_NOT_ACCEPTED]
  L -- yes --> L2[Hand Over the Artifact]
  L2 --> M[after:onArtifact]
  M --> N[Send Response]
```

A middleware that sends a response itself stops processing at that point. If you include the default middleware, it rate-limits by IP at `before:parsing` and by identity at `after:signatureVerification`; without it there is no rate limit.

The server also limits how many requests one connection may have in progress (`maxInFlightPerConnection`, 32 by default): at the limit it stops reading from that connection until one finishes. Since 1.2, it ends a connection after 10 lines in a row it cannot read, and `maxArtifactsInFlight` limits how many artifacts the whole server reads at once, over every connection (2 by default): the rest wait unread, up to `maxArtifactsWaiting` (100 by default), and the next is answered `BTP_ERROR_TEMPORARILY_UNAVAILABLE` (503). An artifact with a place that arrives slower than 64 KB a second once its 30 seconds of grace are spent is answered `BTP_ERROR_SOCKET_TIMEOUT` (408), and its place freed. The protocol fixes both, the same at every server ([Fixed by the protocol](../protocol/specifications/limits.md#fixed-by-the-protocol)).

Since 1.2, the signature step checks each arriving key against its identity's key chain (`BTP_ERROR_KEY_RETIRED`, `BTP_ERROR_KEY_REVOKED`). Since 1.2, it also checks every cosignature a `BTPS_EVENT` carries, an agreement's signed statements, without decrypting (`BTP_ERROR_SIG_VERIFICATION`, see [Cosignatures](../protocol/specifications/transporter-artifact.md#cosignatures)), and then the RFC 3161 timestamp token beside each one (`BTP_ERROR_COSIGNATURE_TIMESTAMP`, see [Timestamps](../protocol/specifications/transporter-artifact.md#timestamps)). The trust step checks trust permissions: a grant (`BTP_ERROR_PERMISSION_REQUIRED`), a send's document type (`BTP_ERROR_PERMISSION`, `BTP_ERROR_DOCUMENT_TYPE_MISMATCH`) and the details a refresh names (`BTP_ERROR_DETAILS_NOT_HELD`). Since 1.2 it also takes a renewal, a trust request whose `renews` names the `requestId` of a trust held as active, and from then on `req.data.renewsActiveTrust` is `true` for the `onArtifact` middleware ([Renewing a trust](../protocol/specifications/transporter-artifact.md#renewing-a-trust)). The checks that need your platform's own records are middleware you add (see below).

## Middleware Types & Structure

A middleware definition is an object with the following structure:

```js
{
  phase: 'before' | 'after', // Before or after the step
  step: 'parsing' | 'signatureVerification' | 'trustVerification' | 'onArtifact' | 'onError', // The step
  priority?: number, // (Optional) Lower numbers run first
  config?: { name?: string, enabled?: boolean, options?: { ... } }, // (Optional) options reach the handler as context.config
  handler: async (req, res, next, context) => { ... }, // Middleware function
}
```

- **phase**: Whether the middleware runs before or after the step
- **step**: The step it runs around
- **priority**: (Optional) Controls execution order within the phase/step
- **config**: (Optional) Custom configuration for the middleware; `enabled: false` turns it off
- **handler**: The async function that implements your logic. It is awaited, so it does not have to call `next`

Server start and stop hooks are not middleware definitions: export them alongside the middleware (`onServerStart`, `onServerStop`, `onResponseSent`).

## Writing Custom Middleware

Middleware is defined as an array of objects in a `.mjs` file (default: `btps.middleware.mjs`). Each object specifies the phase, step, and handler function. A handler stops the request by answering it with `res.sendError()` or `res.sendRes()`; otherwise the server carries on to the next middleware and step.

**Example:**

```js
export default function createMiddleware() {
  return [
    // Block specific IPs
    {
      phase: 'before',
      step: 'parsing',
      handler: async (req, res) => {
        if (req.remoteAddress === '1.2.3.4') {
          return res.sendError({ code: 403, message: 'Blocked IP' });
        }
      },
    },
    // Log parsed artifacts
    {
      phase: 'after',
      step: 'parsing',
      handler: async (req) => {
        console.log('Parsed artifact:', req.data?.artifact);
      },
    },
    // Require signature
    {
      phase: 'before',
      step: 'signatureVerification',
      handler: async (req, res) => {
        if (!req.data?.artifact?.signature) {
          return res.sendError({ code: 400, message: 'Missing signature' });
        }
      },
    },
  ];
}
```

## Opt-in Checks (since 1.2)

Four checks need records only your platform keeps, so the SDK ships them as middleware from `@btps/sdk/server/core`, off until you add them with your own lookups. Each runs `after` `trustVerification` and refuses in flight, the broken rule in its message:

| Middleware                              | Refuses                                                                                              | Error                            |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------- | -------------------------------- |
| `eventChainCheck({ getEvent? })`        | A `withdrawn`, or a proposal that `follows` one, that breaks the event chain                         | `BTP_ERROR_EVENT_CHAIN`          |
| `agreementOrderCheck({ answers })`      | An agreement answer that is not its signer's turn                                                    | `BTP_ERROR_AGREEMENT_ORDER`      |
| `detailsResponseCheck({ getArtifact })` | A `DETAILS_RES` that answers no request its receiver sent, or names what the request did not ask for | `BTP_ERROR_PERMISSION`           |
| `detailsRequestLimit(allowance)`        | A `DETAILS_REQ` over your own limit, with `status.retryAfter`                                        | `BTP_ERROR_DETAILS_RATE_LIMITED` |

```js
import { eventChainCheck, detailsRequestLimit } from '@btps/sdk/server/core';

export default function createMiddleware() {
  return [
    eventChainCheck({ getEvent: ({ id, from, to }) => events.find({ id, from, to }) }),
    detailsRequestLimit(async ({ from, to }) =>
      (await counts.thisMonth(from, to)) < 10 ? true : { retryAfter: 3600 },
    ),
  ];
}
```

Each check's lookup is described in the [API Reference](../sdk/apiReference.md#eventchaincheck); the lookup types in [Types & Interfaces](../sdk/typesAndInterfaces.md#middleware-lookup-types-btpssdkservercore).

## Reading a large document

Since 1.2. A server that sets `documentsOnDisk` ([BtpsServerOptions](../sdk/typesAndInterfaces.md#btpsserveroptions)) writes an encrypted document over `aboveBytes` (1 MiB by default) to a file as it arrives, instead of holding it in memory. In that case `artifact.document` is not a string but a [BTPDocumentOnDisk](../sdk/typesAndInterfaces.md#btpdocumentondisk), read a piece at a time; `isDocumentOnDisk` (`@btps/sdk/server`) tells the two apart. An unencrypted document is an object and arrives as it always did, and so does an encrypted one within `aboveBytes`. The server removes the file once the artifact is answered, so read it before your handler returns.

The option is opt-in because of this: a middleware or handler that reads an encrypted `document` as a string (hashes it, stores it, passes it to `decryptBtpPayload`) must handle both before the option is turned on. The type of `artifact.document` stays `BTPDocType | string`, so it compiles as it did; `isDocumentOnDisk` is the check.

```ts check
import { createHash } from 'crypto';
import { isDocumentOnDisk, type BTPTransporterArtifact } from '@btps/sdk/server';

// The SHA-256 of an encrypted document, however it arrived. A document on disk is
// read a piece at a time (about 64 KiB each) and never held whole.
export async function documentSha256(
  artifact: BTPTransporterArtifact,
): Promise<string | undefined> {
  const { document } = artifact;
  const hash = createHash('sha256');
  if (isDocumentOnDisk(document)) {
    for await (const piece of document.pieces()) hash.update(piece);
  } else if (typeof document === 'string') {
    hash.update(document);
  } else {
    return undefined; // an unencrypted document is an object, never on disk
  }
  return hash.digest('hex');
}
```

In a middleware file, the same choice:

```js
// btps.middleware.mjs
import { isDocumentOnDisk } from '@btps/sdk/server';

export default function createMiddleware() {
  return [
    {
      phase: 'before',
      step: 'onArtifact',
      handler: async (req) => {
        const { artifact } = req.data;
        if (isDocumentOnDisk(artifact.document)) {
          // Read the file now: the server removes it once the artifact is answered
          for await (const piece of artifact.document.pieces()) {
            await store.append(artifact.id, piece);
          }
        } else {
          await store.put(artifact.id, artifact.document); // a string or an object, as before
        }
      },
    },
  ];
}
```

`pieces()` is what `verifySignatureStream` and `decryptBtpPayloadStream` take, so a platform decrypts a document on disk a piece at a time without reading it whole ([Opening a large artifact, start to finish](../protocol/security/decryption.md#opening-a-large-artifact-start-to-finish)). `stream()` gives the file's bytes as a Node `Readable`, `text()` reads the whole text into memory, and `discard()` removes the file early. The signature was already checked from the file, with the same answer as before.

Two things in the request context change with the option. `req.rawPacket` holds the line with a short word in the document's place, so its length is not the line's size; `req.lineBytes`, since 1.2 and always set, is the line's true bytes on the wire, its newline not counted. A middleware that measures lines reads `lineBytes`. `maxArtifactSizeKb` still counts every byte of the line, document included.

## Queuing in Middleware

Middleware can hand an artifact to your own queue for async processing. A `before onArtifact` middleware counts as taking the artifact, so the server answers success once it returns. Queue what the server found with it too: since 1.2, `req.data.renewsActiveTrust` marks a trust request that renews a trust you hold as active, which your platform records as a new pending request ([A renewal](../getting-started/server/eventHandlers.md#a-renewal)):

```js
import { enqueueArtifact } from './queue';

export default function createMiddleware() {
  return [
    {
      phase: 'before',
      step: 'onArtifact',
      handler: async (req) => {
        const { artifact, renewsActiveTrust } = req.data;
        // Throw if the queue is unavailable: the sender is told to send again
        await enqueueArtifact(artifact, { renewsActiveTrust: renewsActiveTrust === true });
      },
    },
  ];
}
```

## Middleware Context & API

Each handler receives:

- `req`: Request context (`data.artifact`, since 1.2 `data.renewsActiveTrust` on a renewal from `before onArtifact` on, `remoteAddress`, `getIdentity()`, `isValid`, `isTrusted`, `error`, `rawPacket`, and since 1.2 `lineBytes`, the line's bytes on the wire; see [Reading a large document](#reading-a-large-document) for how `documentsOnDisk` changes `data.artifact.document` and `rawPacket`)
- `res`: Response context (`sendError`, `sendRes`)
- `next`: Optional to call: the server continues once the handler returns, unless it answered
- `context`: (Optional) Additional context (dependencies, config, server instance)

**Short-circuit:** Call `res.sendError()` or `res.sendRes()` to stop processing and return a result.

## Loading & Ordering Middleware

- Middleware is loaded from the file specified by `middlewarePath` (default: `btps.middleware.mjs` in the root).
- Middleware is optional, so a missing file never stops the server. If you set `middlewarePath` and the file is not there, the server logs a warning and runs without middleware.
- A definition with an invalid `phase`, `step`, `handler` or `priority` is skipped with a warning. A handler is awaited, so it does not have to take `next`.
- Middleware is executed in the order listed for each phase/step.
- Use the `priority` field to control execution order (lower numbers run first).

## Server Lifecycle Middleware

You can register hooks for server start/stop:

```js
export default function createMiddleware(dependencies) {
  return {
    middleware: [
      // ...your middleware
    ],
    onServerStart: async () => {
      // Initialize resources, connect to DB, etc.
    },
    onServerStop: async () => {
      // Cleanup resources, flush logs, etc.
    },
  };
}
```

## Best Practices

- **Keep middleware focused:** Each handler should do one thing (e.g., rate limit, log, validate).
- **Short-circuit on error:** Use `res.sendError()` to stop processing and return an error.
- **Order matters:** Middleware is executed in the order listed for each phase/step.
- **Test in isolation:** Write unit tests for complex handlers.
- **Use server-level hooks:** For metrics, health checks, or resource cleanup.

## Debugging Middleware

- Add logging to each handler to trace execution.
- Use the `onError` phase to catch and log errors. With `onError` middleware loaded (`before` or `after`), or the server's `onError` option set, the server no longer also writes each failed artifact to `console.error`: those errors are yours to log.
- Test middleware with known-good and known-bad artifacts.
- Use health checks and metrics to monitor server readiness and performance.

---

Next: [Advanced Usage](./advancedUsages.md) | [Debugging](./debugging.md)
