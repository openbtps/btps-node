---
title: Middleware Integration
description: Add middleware to your BTPS server for custom processing, logging, and validation.
sidebar_label: Middleware Integration
slug: middleware-integration
---

# Middleware Integration

Now that you have a working BTPS server, let's add middleware to enhance its functionality. Middleware allows you to add custom processing logic at different stages of request handling.

## Adding Middleware to Your Server

### Step 1: Create a Middleware File

Create a `btps.middleware.mjs` file in your project root:

```javascript
// btps.middleware.mjs
import { createDefaultMiddleware } from '@btps/sdk/server/core';

export default function createMiddleware(dependencies) {
  return {
    middleware: [
      // Optional: the SDK's ready-made rate limiting and metrics
      ...createDefaultMiddleware(),

      // Add your custom middleware here
    ],

    // Lifecycle hooks
    onServerStart: async () => {
      console.log('🔄 Middleware initialized');
    },

    onServerStop: async () => {
      console.log('🔄 Middleware cleaned up');
    },

    // Optional: Handle response sent events
    onResponseSent: async (response) => {
      console.log('📤 Response sent:', response.id);
    },
  };
}
```

### Step 2: Update Your Server Configuration

Modify your server setup to include the middleware path:

```typescript
// src/index.ts
import { BtpsServer } from '@btps/sdk/server';
import { JsonTrustStore } from '@btps/sdk/trust';
import { readFileSync } from 'fs';

const trustStore = new JsonTrustStore({
  connection: './trust.json',
  entityName: 'trusted_senders',
});

const server = new BtpsServer({
  serverIdentity: {
    identity: 'admin$yourdomain.com',
    publicKey: readFileSync('./keys/public.pem', 'utf8'),
    privateKey: readFileSync('./keys/private.pem', 'utf8'),
    selector: 'btps1', // the selector your key is published under
  },
  trustStore,
  tlsOptions: {
    key: readFileSync('./keys/tls-key.pem', 'utf8'),
    cert: readFileSync('./keys/tls-cert.pem', 'utf8'),
  },
  port: 3443,
  middlewarePath: './btps.middleware.mjs', // Add this line
  connectionTimeoutMs: 30000,
});

await server.start();
console.log('🚀 BTPS Server with middleware running');
```

## Default Middleware Features

A BTPS server does not limit or filter traffic by itself: how many artifacts an address or an identity may send is the provider's decision. The SDK shows where to tap in and gives you an example to start from. `createDefaultMiddleware()` is a ready-made set you can include from your middleware file:

- **Rate limiting by network address**, before parsing: 50 artifacts per second per address
- **Rate limiting by identity**, after signature verification: 30 per second per identity. It counts only once the signature proves the sender, so no one can use up another identity's allowance by naming it
- **Metrics** for received and rejected artifacts

An artifact over a limit is answered `BTP_ERROR_RATE_LIMITER` (429), which tells the sender to send again later. Since 1.2, your own middleware can also say how much later: send the error as a `BTPErrorException` with `meta: { retryAfter }`, in whole seconds, and it goes out as `status.retryAfter`. Nothing else from `meta` reaches the wire.

:::warning Not for production

The ready-made set counts with `BtpsSimpleRateLimiter`, which keeps its counters in the server's own memory. Use it for development and tests only. In production its counters are not shared between servers, and a server under a flood pays for them in memory, with at most 100,000 counters per kind before the oldest is dropped. Rate limiting done properly needs a shared store such as Redis or Memcached: implement the `RateLimiter` contract against your store, and call it from your middleware exactly as below.

:::

The steps to tap into are the same whatever store counts. This example uses the in-memory limiter for brevity; in production, replace it with your own `RateLimiter`:

```javascript
// btps.middleware.mjs
import { BtpsSimpleRateLimiter } from '@btps/sdk/server/core';
import { BTP_ERROR_RATE_LIMITER } from '@btps/sdk/error';

// Development only. In production: your RateLimiter backed by Redis or Memcached
const limiter = new BtpsSimpleRateLimiter({ ipAddress: 20, fromIdentity: 5 });

export default function createMiddleware() {
  return [
    {
      phase: 'before',
      step: 'parsing',
      handler: async (req, res) => {
        if (!(await limiter.isAllowed(req.remoteAddress, 'ipAddress'))) {
          return res.sendError(BTP_ERROR_RATE_LIMITER);
        }
      },
    },
    {
      phase: 'after',
      step: 'signatureVerification',
      handler: async (req, res) => {
        if (req.error) return; // the server refuses it already
        const { from } = req.getIdentity();
        if (!(await limiter.isAllowed(from, 'fromIdentity'))) {
          return res.sendError(BTP_ERROR_RATE_LIMITER);
        }
      },
    },
  ];
}
```

The same pattern filters anything else, such as duplicates or blocked addresses: tap into the step where the information you need is verified, and answer with an error to refuse.

## Your Platform's Checks

Since 1.2, a server checks only structure, signatures, the trust and its permissions, and that an event or a details response names an artifact your store knows (`isKnownArtifact`). That answer is the trust store's, asked inside the server's trust check: middleware can only refuse, so it cannot stand in for it (for `JsonTrustStore`, give it an `isKnownArtifact` callback, see [Which artifacts your platform knows](./dataStorageSupport.md#which-artifacts-your-platform-knows)). Checks that need more of your platform's own records are yours, and the SDK ships each as middleware from `@btps/sdk/server/core`, off until you add it with your own lookups. Each runs after the server's trust check and refuses in flight with its BTPS error, the reason in its message:

| Middleware                              | Refuses                                                                                  | Error                            |
| --------------------------------------- | ---------------------------------------------------------------------------------------- | -------------------------------- |
| `eventChainCheck({ getEvent })`         | a `withdrawn` or `follows` that breaks the chain, on an unencrypted event                | `BTP_ERROR_EVENT_CHAIN`          |
| `detailsResponseCheck({ getArtifact })` | a `DETAILS_RES` naming what its request did not ask for, arriving or sent by your device | `BTP_ERROR_PERMISSION`           |
| `agreementOrderCheck({ answers })`      | an agreement's answer that is not its sender's turn                                      | `BTP_ERROR_AGREEMENT_ORDER`      |
| `detailsRequestLimit(allow)`            | a `DETAILS_REQ` over your own limit, with `status.retryAfter`                            | `BTP_ERROR_DETAILS_RATE_LIMITED` |

Without them, these artifacts are taken, and checking them is left to your platform once they arrive. Each check is also a plain function for that, such as `lifecycleEventChainProblem` and `detailsProblem`. Put `detailsRequestLimit` last, so it counts only requests every other check takes. See [Lifecycle Event](../../protocol/specifications/transporter-artifact.md#4-lifecycle-event-btps_event), [Details refresh](../../protocol/specifications/transporter-artifact.md#details-refresh) and [Agreement events](../../protocol/specifications/transporter-artifact.md#agreement-events) for each, with an example.

## Middleware Phases and Steps

The middleware system operates in specific phases and steps:

### Phases

- **before**: Execute before the step
- **after**: Execute after the step

### Steps

- **parsing**: JSON parsing and validation
- **signatureVerification**: Cryptographic signature verification
- **trustVerification**: Trust relationship verification
- **onArtifact**: Event handler execution
- **onError**: Error handling

### Middleware Structure

```typescript
interface MiddlewareDefinition {
  phase: 'before' | 'after';
  step: 'parsing' | 'signatureVerification' | 'trustVerification' | 'onArtifact' | 'onError';
  priority?: number; // Lower numbers execute first
  config?: {
    name?: string;
    enabled?: boolean;
    options?: Record<string, unknown>;
  };
  handler: (req: BTPRequestCtx, res: BTPResponseCtx, next: Next) => Promise<void> | void;
}
```

## Middleware Dependencies

The middleware function receives dependencies that you can use:

```typescript
interface MiddlewareDependencies {
  trustStore: AbstractTrustStore<BTPTrustRecord>;
  identityStore?: AbstractIdentityStore<BTPIdentityRecord>;
  config: Record<string, unknown>;
  serverInstance: BtpsServer;
  currentTime: string;
}
```

## Simple Custom Middleware Example

Add basic request logging to your middleware file:

```javascript
// btps.middleware.mjs
import { createDefaultMiddleware } from '@btps/sdk/server/core';

export default function createMiddleware(dependencies) {
  return {
    middleware: [
      ...createDefaultMiddleware(),

      // Simple request logging
      {
        phase: 'before',
        step: 'parsing',
        priority: 1,
        config: {
          name: 'request-logger',
          enabled: true,
        },
        handler: async (req, res, next) => {
          console.log(`[${new Date().toISOString()}] Request from ${req.remoteAddress}`);
          await next();
        },
      },
    ],

    onServerStart: async () => {
      console.log('🔄 Middleware loaded');
    },
  };
}
```

## Ignoring Duplicate Artifacts

Within the time window for `issuedAt` (300 seconds, that is 5 minutes) the same artifact can arrive more than once. A sender may retry under load, or someone holding a copy may send it again. The platform treats `(from, id)` as unique. It can do that where it stores artifacts, or earlier with a middleware right after signature verification, so a duplicate is answered at once and never reaches trust checks or the platform's handler:

```javascript
// btps.middleware.mjs
export default function createMiddleware(dependencies) {
  return {
    middleware: [
      {
        phase: 'after',
        step: 'signatureVerification',
        priority: 10,
        config: { name: 'ignore-duplicates', enabled: true },
        handler: async (req, res, next) => {
          const { type, artifact } = req.data;
          // `artifacts` is wherever your platform records the artifacts it received
          if (
            req.isValid &&
            type === 'transporter' &&
            (await artifacts.has(artifact.from, artifact.id))
          ) {
            // Already received: answer success without processing it again
            return res.sendRes({
              ...dependencies.serverInstance.prepareBtpsResponse(
                { ok: true, code: 200, message: 'Already received' },
                artifact.id,
              ),
              type: 'btps_response',
            });
          }
          await next();
        },
      },
    ],
  };
}
```

Answering a duplicate with success, rather than an error, tells a sender that retried that its first attempt arrived. A platform may refuse duplicates instead with `res.sendError(...)`.

:::note Large documents on disk
Since 1.2, a server that sets `documentsOnDisk` writes an encrypted document over 1 MiB (by default) to a file as it arrives, and `artifact.document` is then a `BTPDocumentOnDisk`, read a piece at a time with `for await (const piece of artifact.document.pieces())`, not a string. `isDocumentOnDisk` from `@btps/sdk/server` tells the two apart. Any middleware that reads an encrypted `document` as a string must handle both before the option is turned on: [Reading a large document](../../server/middlewares.md#reading-a-large-document).
:::

## Testing Your Middleware

Start your server and check the console output:

```bash
npm start
```

You should see:

```
🔄 Middleware loaded
🚀 BTPS Server with middleware running
```

When requests come in, you'll see the logging output from your middleware.

## Environment-Based Configuration

You can make middleware conditional based on environment variables:

```javascript
// btps.middleware.mjs
import { createDefaultMiddleware } from '@btps/sdk/server/core';

export default function createMiddleware(dependencies) {
  const isProduction = process.env.NODE_ENV === 'production';

  const middleware = [...createDefaultMiddleware()];

  // Add production-specific middleware
  if (isProduction) {
    middleware.push({
      phase: 'before',
      step: 'parsing',
      priority: 1,
      config: {
        name: 'production-logger',
        enabled: true,
      },
      handler: async (req, res, next) => {
        console.log(`[PROD] ${req.remoteAddress} - ${new Date().toISOString()}`);
        await next();
      },
    });
  }

  return { middleware };
}
```

## Next Steps

With basic middleware integrated, you can now:

1. **[Handle Events](./eventHandlers.md)** - Process incoming artifacts
2. **[Add Authentication](./authenticationSupport.md)** - Implement identity validation
3. **[Add Delegation Support](./delegationSupport.md)** - Handle delegated identities

## Advanced Middleware

For advanced middleware patterns, custom validation, rate limiting, and complex business logic, see the [Middleware System](../server/middlewares.md) documentation.

## See Also

- [Database Integration](./databaseIntegration.md)
- [Server Setup](./setup.md)
- [Middleware System](../server/middlewares.md)
