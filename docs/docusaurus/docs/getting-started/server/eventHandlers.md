---
title: Event Handlers
description: Handle incoming artifacts and respond to client requests in your BTPS server.
sidebar_label: Event Handlers
slug: event-handlers
---

# Event Handlers

Now that you have a working BTPS server with middleware, let's add event handlers to process incoming artifacts. Event handlers allow you to respond to client requests and process different types of messages.

## Understanding Artifact Types

BTPS servers receive two main types of artifacts:

### 1. Agent Artifacts

- **Purpose**: Client requests that require immediate responses
- **Examples**: Authentication, inbox queries, system commands
- **Response**: Must respond immediately using `resCtx.sendRes()` or `resCtx.sendError()`
- **Signature**: `(artifact: BTPAgentArtifact & { respondNow: boolean }, resCtx: ArtifactResCtx) => void`

### 2. Transporter Artifacts

- **Purpose**: Document delivery (invoices, messages, etc.)
- **Examples**: Trust requests and responses, documents, lifecycle events and, since 1.2, details refresh artifacts
- **Response**: The server answers the sender itself: success once every handler has returned, an error if one throws, so the sender knows to send again
- **Signature**: `(artifact: BTPTransporterArtifact, boundView?: BTPBoundViewResult, arrival?: BTPArrivalFacts) => void | Promise<void>`. Since 1.2, `boundView` says whether a readable document's BoundView may be shown, and `arrival.renewsActiveTrust` that a trust request renews a trust you hold as active (see [A renewal](#a-renewal))

## Adding Event Handlers to Your Server

### Step 1: Basic Event Handler Setup

Update your server to handle incoming artifacts:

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
  middlewarePath: './btps.middleware.mjs',
  connectionTimeoutMs: 30000,
});

// Handle Agent Artifacts (immediate responses required)
server.onIncomingArtifact('Agent', async (artifact, resCtx) => {
  console.log('📱 Agent request:', artifact.action);

  // Handle different agent actions
  switch (artifact.action) {
    case 'system.ping':
      return handlePing(artifact, resCtx, server);

    case 'inbox.fetch':
      return handleInboxFetch(artifact, resCtx, server);

    default:
      return resCtx.sendError({
        code: 400,
        message: `Unknown action: ${artifact.action}`,
      });
  }
});

// Handle Transporter Artifacts: the sender is answered once this returns
server.onIncomingArtifact('Transporter', async (artifact, boundView, arrival) => {
  console.log('📨 Transporter message:', artifact.type);

  // Process different message types
  switch (artifact.type) {
    case 'TRUST_REQ':
      // Since 1.2: arrival?.renewsActiveTrust is a renewal, recorded as a new pending request
      await handleTrustRequest(artifact, arrival);
      break;

    case 'TRUST_RES':
      await handleTrustResponse(artifact);
      break;

    case 'BTPS_DOC':
      // Since 1.2: whether a readable document's BoundView may be shown
      await handleDocument(artifact, boundView);
      break;

    case 'BTPS_EVENT':
    case 'DETAILS_CHANGED': // since 1.2
    case 'DETAILS_REQ': // since 1.2
    case 'DETAILS_RES': // since 1.2
      await storeInInbox(artifact);
      break;
  }
});

// Start the server
await server.start();
console.log('🚀 BTPS Server with event handlers running');
```

A `BTPS_EVENT`, and a `DETAILS_RES`, reach your handler only when the trust store knows the artifact they name (`isKnownArtifact`). `JsonTrustStore` as constructed above knows of none, so the server refuses them all. Give it an `isKnownArtifact` callback, and remember each artifact you send and each one your handler takes (see [Which artifacts your platform knows](./dataStorageSupport.md#which-artifacts-your-platform-knows)).

### Step 2: Implement Handler Functions

Create the handler functions for different artifact types:

```typescript
// src/handlers.ts
import type { BTPArrivalFacts, BTPBoundViewResult } from '@btps/sdk/server';

// Handle system ping (health check): a status alone, no document
async function handlePing(artifact: any, resCtx: any, server: any) {
  return resCtx.sendRes({
    ...server.prepareBtpsResponse(
      {
        ok: true,
        message: 'Server is running',
        code: 200,
      },
      artifact.id,
    ),
    type: 'btps_response',
  });
}

// Handle inbox fetch requests
async function handleInboxFetch(artifact: any, resCtx: any, server: any) {
  const { document } = artifact;

  // Extract query parameters
  const { limit = 10, sort = 'desc' } = document || {};

  try {
    // The signed artifacts your server received for this user, as they arrived
    // (replace with your actual data source)
    const received = await getInboxArtifacts(artifact.to, { limit, sort });
    // Each result is an entry: the artifact, and what your platform knows of it
    const inboxItems = received.map((item) => ({ artifact: item, meta: { seen: false } }));

    return resCtx.sendRes({
      ...server.prepareBtpsResponse(
        {
          ok: true,
          message: 'Inbox fetched successfully',
          code: 200,
        },
        artifact.id,
      ),
      type: 'btps_response',
      document: {
        results: inboxItems,
        total: inboxItems.length,
        hasNext: false,
      },
    });
  } catch (error) {
    return resCtx.sendError({
      code: 500,
      message: 'Failed to fetch inbox',
    });
  }
}

// Handle trust responses (asynchronous)
async function handleTrustResponse(artifact: any) {
  const { from, to, document } = artifact;

  console.log(`🤝 Trust request from ${from} to ${to}`);
  console.log('Request details:', document);

  // update trust record in your database that was pending
  // Send notification to btpsTransporter if its from the agent so it can deliver to the recipient
  // Send notification to receiver if its not from Agent
  // Process according to your business logic
}

// Handle trust requests (asynchronous)
async function handleTrustRequest(artifact: any, arrival?: BTPArrivalFacts) {
  const { from, to, document } = artifact;

  console.log(`🤝 Trust request from ${from} to ${to}`);
  console.log('Request details:', document);

  // Store trust request in your database: pending, with requestId = document.id (an encrypted
  // document is opened first). Since 1.2, arrival?.renewsActiveTrust is a renewal of the active
  // trust you hold: store it the same way, over that record, carrying nothing over (see A renewal).
  // Send notification to btpsTransporter if its from the agent so it can deliver to the recipient
  // Send notification to receiver if its not from Agent
  // Process according to your business logic
}

// Handle documents (asynchronous)
async function handleDocument(artifact: any, boundView?: BTPBoundViewResult) {
  const { from, to, document } = artifact;

  console.log(`📄 Document from ${from} to ${to}`);
  // An encrypted document is a string until the receiver opens it
  console.log('Encrypted:', artifact.encryption !== null);
  // Show the sender's BoundView only when boundView?.show is true

  // Store document in your database
  // Send notification to btpsTransporter if its from the agent so it can deliver to the recipient
  // Send notification to receiver if its not from Agent
  // Process according to your business logic
}
```

### A renewal

Since 1.2. A requester that ended a trust on its own side asks for it again by naming it: `renews` on its new `TRUST_REQ`, the request id of the ended trust (see [Renewing a trust](../../protocol/specifications/transporter-artifact.md#renewing-a-trust)). The server takes it only when your record of the trust is active and keeps that `requestId`, and hands it to your handler with `arrival.renewsActiveTrust: true`. The server writes no record. Your handler MUST record it as a new pending request under the new request's id, and show it to your user to answer like any other request: nothing carries over from the ended trust.

```ts check
import type { BTPArrivalFacts, BTPTransporterArtifact } from '@btps/sdk/server';
import {
  computeTrustId,
  type AbstractTrustStore,
  type BTPTrustRecord,
  type BTPTrustReqDoc,
} from '@btps/sdk/trust';

// Your own: the request's document, opened first when it was encrypted; the sender's
// current public key, from its DNS record; and how your app shows a request to your user.
declare function openTrustRequest(artifact: BTPTransporterArtifact): Promise<BTPTrustReqDoc>;
declare function senderKey(from: string): Promise<{ base64: string; fingerprint: string }>;
declare function showToUser(
  trustId: string,
  request: BTPTrustReqDoc,
  renewal: boolean,
): Promise<void>;

// Call it from your Transporter handler:
// server.onIncomingArtifact('Transporter', (artifact, boundView, arrival) => recordTrustRequest(trustStore, artifact, arrival));
export async function recordTrustRequest(
  trustStore: AbstractTrustStore<BTPTrustRecord>,
  artifact: BTPTransporterArtifact,
  arrival?: BTPArrivalFacts,
): Promise<void> {
  if (artifact.type !== 'TRUST_REQ') return;
  const request = await openTrustRequest(artifact);
  const id = computeTrustId(artifact.from, artifact.to);
  const existing = await trustStore.getById(id);
  const key = existing
    ? { base64: existing.publicKeyBase64, fingerprint: existing.publicKeyFingerprint }
    : await senderKey(artifact.from);

  // The whole new record: pending, under the new request's id. Only the sender's keys are
  // kept. A renewal carries nothing over from the ended trust: no grants, no expiry.
  const pending: Omit<BTPTrustRecord, 'id'> = {
    senderId: artifact.from,
    receiverId: artifact.to,
    status: 'pending',
    requestId: request.id,
    decidedBy: '',
    decidedAt: '',
    createdAt: new Date().toISOString(),
    publicKeyBase64: key.base64,
    publicKeyFingerprint: key.fingerprint,
    keyHistory: existing?.keyHistory ?? [],
    privacyType: request.privacyType ?? 'encrypted', // or what your platform agrees
  };

  // A first request, a request after a rejection or revocation once retryAfterDate has
  // passed, or a renewal of the active trust the existing record holds. Replacing the
  // record whole works with any store: an update patch would leave the old fields behind.
  // Where your store has transactions, run the delete and the create in one.
  if (existing) await trustStore.delete(id);
  await trustStore.create(pending, id);

  // Since 1.2: a renewal is the requester asking again for a trust it ended. Your user
  // answers it like any other request.
  await showToUser(id, request, arrival?.renewsActiveTrust === true);
}
```

Once its record is pending under the new id, a repeat naming the old id no longer matches and is refused, so a renewal works once per trust. Write `requestId` on every trust between two identities you record, or none of them can be renewed.

## Common Agent Actions

### System Commands

```typescript
// Health check
case 'system.ping':
  return resCtx.sendRes({
    ...server.prepareBtpsResponse({
      ok: true,
      message: 'Server healthy',
      code: 200
    }, artifact.id),
    type: 'btps_response',
  });
```

An answer's `document` must be one the protocol defines (a query result, an auth session, an identity, or `{ id }` for something created), or none. A server sends any other shape as a generic error instead (`BTP_UNKNOWN_ERROR`), and reports it to `onError`.

### Inbox Operations

```typescript
// Fetch inbox messages
case 'inbox.fetch':
  const { limit = 10, sort = 'desc', query = {} } = artifact.document || {};

  // Query your inbox storage: each result is { artifact, meta? }
  const messages = await getInboxMessages(artifact.to, { limit, sort, query });

  return resCtx.sendRes({
    ...server.prepareBtpsResponse({
      ok: true,
      message: 'Inbox fetched',
      code: 200
    }, artifact.id),
    type: 'btps_response',
    document: {
      results: messages,
      total: messages.length,
      hasNext: false
    }
  });

// Mark messages as seen
case 'inbox.seen':
  const { ids } = artifact.document;

  await markMessagesAsSeen(artifact.to, ids);

  return resCtx.sendRes({
    ...server.prepareBtpsResponse({
      ok: true,
      message: 'Message marked as seen',
      code: 200
    }, artifact.id),
    type: 'btps_response'
  });
```

### Trust Operations

```typescript
// Fetch trust records: each entry's artifact is a trust record
case 'trust.fetch':
  const trustRecords = await getTrustRecords(artifact.to);

  return resCtx.sendRes({
    ...server.prepareBtpsResponse({
      ok: true,
      message: 'Trust records fetched',
      code: 200
    }, artifact.id),
    type: 'btps_response',
    document: {
      results: trustRecords.map((record) => ({ artifact: record }))
    }
  });
```

## Error Handling

### Proper Error Responses

```typescript
// Handle missing document
if (!artifact.document) {
  return resCtx.sendError({
    code: 400,
    message: 'Missing required document',
  });
}

// Handle invalid parameters
if (artifact.action === 'inbox.fetch') {
  const { limit } = artifact.document || {};
  if (limit && (limit < 1 || limit > 100)) {
    return resCtx.sendError({
      code: 400,
      message: 'Limit must be between 1 and 100',
    });
  }
}

// Handle internal errors
try {
  // Your processing logic
} catch (error) {
  console.error('Handler error:', error);
  return resCtx.sendError({
    code: 500,
    message: 'Internal server error',
  });
}
```

### Custom Error Types

```typescript
// Import error constants
import {
  BTP_ERROR_AUTHENTICATION_INVALID,
  BTP_ERROR_TRUST_NOT_ALLOWED,
  BTP_ERROR_VALIDATION
} from '@btps/sdk/error';

// Use predefined errors
case 'auth.request':
  if (!isValidAuthToken(artifact.document?.authToken)) {
    return resCtx.sendError(BTP_ERROR_AUTHENTICATION_INVALID);
  }
  break;

case 'trust.request':
  if (!isAllowedTrustRequest(artifact)) {
    return resCtx.sendError(BTP_ERROR_TRUST_NOT_ALLOWED);
  }
  break;
```

## Testing Your Event Handlers

### Test with a Simple Client

Create a test script to verify your handlers:

```typescript
// test-client.ts
import { BtpsAgent } from '@btps/sdk/client';

const agent = new BtpsAgent({
  agent: {
    id: 'btps_ag_f1e29dbd-bebe-482a-b4ac-ba4508960b28', // the agent id your server gave this device
    identityKey: '-----BEGIN PRIVATE KEY-----\n...', // The device's private key
    identityCert: '-----BEGIN PUBLIC KEY-----\n...', // The device's public key
  },
  btpIdentity: 'test$example.com',
  host: 'localhost',
  port: 3443,
  maxRetries: 3,
  retryDelayMs: 1000,
  connectTimeoutMs: 5000, // wait to connect: at least 5000 ms
  replyTimeoutMs: 20000, // wait for the answer: at least 10000 ms
  btpMtsOptions: { rejectUnauthorized: false },
});

// Test ping
const pingResult = await agent.command('system.ping', 'test$example.com');
console.log('Ping result:', pingResult);

// Test inbox fetch
const inboxResult = await agent.command('inbox.fetch', 'test$example.com', {
  limit: 5,
  sort: 'desc',
});
console.log('Inbox result:', inboxResult);
```

### Verify Handler Execution

Check your server console for handler logs:

```
🚀 BTPS Server with event handlers running
📱 Agent request: system.ping
📱 Agent request: inbox.fetch
📨 Transporter message: TRUST_REQ
📨 Transporter message: BTPS_DOC
```

## Environment-Based Configuration

### Conditional Handler Logic

```typescript
// Environment-specific handlers
const isProduction = process.env.NODE_ENV === 'production';

server.onIncomingArtifact('Agent', async (artifact, resCtx) => {
  // Production-specific validation
  if (isProduction && artifact.action === 'trash.delete') {
    // For example, keep deleted items in production
    return resCtx.sendError({
      code: 403,
      message: 'Permanent deletion is not available',
    });
  }

  // Regular handler logic
  switch (artifact.action) {
    case 'system.ping':
      return handlePing(artifact, resCtx, server);
    // ... other handlers
  }
});
```

### Feature Flags

```typescript
// Feature flag support
const ENABLE_INBOX = process.env.ENABLE_INBOX === 'true';
const ENABLE_TRUST_OPS = process.env.ENABLE_TRUST_OPS === 'true';

server.onIncomingArtifact('Agent', async (artifact, resCtx) => {
  switch (artifact.action) {
    case 'inbox.fetch':
      if (!ENABLE_INBOX) {
        return resCtx.sendError({
          code: 501,
          message: 'Inbox feature not enabled',
        });
      }
      return handleInboxFetch(artifact, resCtx, server);

    case 'trust.fetch':
      if (!ENABLE_TRUST_OPS) {
        return resCtx.sendError({
          code: 501,
          message: 'Trust operations not enabled',
        });
      }
      return handleTrustFetch(artifact, resCtx, server);
  }
});
```

## Next Steps

With event handlers configured, you can now:

1. **[Add Authentication](./authenticationSupport.md)** - Implement identity validation
2. **[Add Delegation Support](./delegationSupport.md)** - Handle delegated identities
3. **[Add Authentication Support](./authenticationSupport.md)** - Handle document processing

## See Also

- [Database Integration](./databaseIntegration.md)
- [Middleware Integration](./middlewares.md)
- [Server Setup](./setup.md)
- [Authentication Support](./authenticationSupport.md)
