---
title: Data Storage Support
sidebar_label: Data Storage
slug: supporting-data-storage
---

# Supporting Data Storage

While the basic setup uses JSON files for development, production BTPS servers need robust database storage for trust records, inbox, outbox, and trash management. This guide shows how to extend `AbstractTrustStore` for various databases with a focus on MongoDB.

## Storage Architecture

BTPS SDK provides a comprehensive storage architecture with multiple abstract classes for different storage needs:

### AbstractStorageStore

The base storage class for any type of record storage:

```typescript
abstract class AbstractStorageStore<T extends BTPStorageRecord> {
  abstract getById(computedId: string): Promise<T | undefined>;
  abstract create(record: Omit<T, 'id'>, computedId?: string): Promise<T>;
  abstract update(computedId: string, patch: Partial<T>): Promise<T>;
  abstract delete(computedId: string): Promise<void>;
}
```

### AbstractIdentityStore

Extends `AbstractStorageStore` for identity-specific storage (public keys, selectors):

```typescript
abstract class AbstractIdentityStore<T extends BTPIdentityRecord> extends AbstractStorageStore<T> {
  // computedId: computeId(identity), computed by the server; use it as given
  abstract getPublicKeyRecord(
    computedId: string,
    selector?: string,
  ): Promise<IdentityPubKeyRecord | undefined>;
  // Since 1.2, optional: the identity's key chain, oldest first, sent to a lookup that asks for it
  getKeyChain?(computedId: string): Promise<BTPKeyChainRecord[] | undefined>;
}
```

### AbstractTrustStore

The trust store interface for trust relationship management:

```typescript
abstract class AbstractTrustStore<T extends BTPTrustRecord> {
  abstract getById(computedId: string): Promise<T | undefined>;
  abstract create(record: Omit<T, 'id'>, computedId?: string): Promise<T>;
  abstract update(computedId: string, patch: Partial<T>): Promise<T>;
  abstract delete(computedId: string): Promise<void>;
  abstract getAll(receiverId?: string): Promise<T[]>;
  // Whether the artifact passed between these two parties: see Events below
  abstract isKnownArtifact(query: {
    artifactId: string;
    from: string;
    to: string;
  }): Promise<boolean>;
}
```

### JsonStorageStore

A file-based implementation of `AbstractStorageStore` for development and small-scale deployments:

```typescript
import { JsonStorageStore } from '@btps/sdk/storage';

// For general storage
const storage = new JsonStorageStore({
  connection: './data/storage.json',
  entityName: 'my_records',
});

// For identity storage
const identityStore = new JsonIdentityStore({
  connection: './data/identities.json',
  entityName: 'identities',
});
```

**Features:**

- **File-based storage**: JSON files for simple deployment
- **Atomic writes**: Uses file locking for data integrity
- **Debounced writes**: Performance optimization with delayed disk writes
- **Multi-tenant support**: Entity-based organization
- **Auto-reload**: Detects external file changes

## Which artifacts your platform knows

A server accepts a `BTPS_EVENT` only when the trust store's `isKnownArtifact` says the artifact the event names (`relatesTo`) passed between its two parties. Since 1.2, a `DETAILS_RES` is accepted the same way, for the request it answers. The server asks this inside its own trust check, so the answer must come from the trust store. Middleware runs before and after that check: it can add a refusal, but it cannot turn the store's refusal into an acceptance.

The SDK keeps no artifacts: your platform does. A trust store answers from wherever your platform keeps the artifacts it sent and received. There are two ways to give it that answer.

### The simple way: `JsonTrustStore`'s callback

Since 1.2, `JsonTrustStore` takes an optional `isKnownArtifact` callback in its options ([`JsonTrustStoreOptions`](../../sdk/typesAndInterfaces.md#jsontruststoreoptions)). The store keeps the trust records. The callback answers whether an artifact is known, from your own records.

- **Without a callback** the store knows of no artifact, as before. A server using it accepts no `BTPS_EVENT` and no `DETAILS_RES`.
- **A callback that throws, rejects, or answers anything but `true`** gives `false`.

Remember both what you send and what you receive. An event about an invoice you sent arrives from its payer, and a `DETAILS_RES` answers a request you sent. Answer in either direction:

```ts check
import { JsonTrustStore, type BTPKnownArtifactQuery } from '@btps/sdk/trust';

// Every artifact your platform sent or received, by its id.
const exchanged = new Map<string, { from: string; to: string }>();

// Call it for each artifact you send, and for each one your handler takes.
export function remember(artifact: { id: string; from: string; to: string }) {
  exchanged.set(artifact.id, { from: artifact.from, to: artifact.to });
}

export function isKnownArtifact({ artifactId, from, to }: BTPKnownArtifactQuery): boolean {
  const seen = exchanged.get(artifactId);
  if (!seen) return false;
  return (seen.from === from && seen.to === to) || (seen.from === to && seen.to === from);
}

export const trustStore = new JsonTrustStore({ connection: './data/trust.json', isKnownArtifact });
```

A `Map` lives in one process and is lost on restart. In production, and with several server instances, answer from shared storage, such as a database:

```ts check
import { JsonTrustStore } from '@btps/sdk/trust';

// Your own data access: one row for each artifact your platform sent or received.
declare const artifacts: {
  exists(where: { id: string; from: string; to: string }): Promise<boolean>;
};

export const trustStore = new JsonTrustStore({
  connection: './data/trust.json',
  // In either direction
  isKnownArtifact: async ({ artifactId, from, to }) =>
    (await artifacts.exists({ id: artifactId, from, to })) ||
    (await artifacts.exists({ id: artifactId, from: to, to: from })),
});
```

### The full way: your own store

A platform with its own trust store implements `isKnownArtifact` as one of its methods: extend `AbstractTrustStore`, as the [MongoDB](#basic-mongodb-trust-store) and [PostgreSQL](#postgresql-trust-store) stores below do. You can also extend `JsonTrustStore` and override `isKnownArtifact` (see [JsonTrustStore](../../sdk/classApiReference.md#jsontruststore)).

Checks that refuse more, such as an event's chain or what a details response may name, stay middleware (see [Your platform's checks](../../features/platformChecks.md)).

## MongoDB Trust Store Implementation

### Basic MongoDB Trust Store

```typescript
// src/storage/MongoTrustStore.ts
import { AbstractTrustStore, BTPTrustRecord, computeTrustId } from '@btps/sdk/trust';
import { StorageStoreOptions } from '@btps/sdk/storage';
import { MongoClient } from 'mongodb';

export class MongoTrustStore extends AbstractTrustStore<BTPTrustRecord> {
  constructor(options: StorageStoreOptions) {
    super(options);
    // Initialize MongoDB connection and collection
  }

  async getById(computedId: string): Promise<BTPTrustRecord | undefined> {
    // Find trust record by computedId
    // Return undefined if not found
  }

  async create(record: Omit<BTPTrustRecord, 'id'>, computedId?: string): Promise<BTPTrustRecord> {
    // Use computedId as the record id (don't generate your own)
    // Insert the record with the computedId, every field kept: since 1.2 that includes
    // requestId, which a renewal is matched by, and permissions
    // use computeTrustId from '@btps/sdk/trust'
    // Return the created record
  }

  async update(computedId: string, patch: Partial<BTPTrustRecord>): Promise<BTPTrustRecord> {
    // Update the record with the given computedId
    // Return the updated record
  }

  async delete(computedId: string): Promise<void> {
    // Delete the record with the given computedId
  }

  async getAll(receiverId?: string): Promise<BTPTrustRecord[]> {
    // Return all records, optionally filtered by receiverId
  }

  async isKnownArtifact(query: { artifactId: string; from: string; to: string }): Promise<boolean> {
    // Return true if your platform delivered an artifact with this id between
    // these two identities, in either direction. Every BTPS_EVENT is refused otherwise
  }
}
```

**Important**: The `computedId` parameter should be used as the record's `id` field. Do not generate your own IDs for trust records.

**Events**: `isKnownArtifact` is required. Every lifecycle event (`BTPS_EVENT`) names, in `relatesTo`, the `BTPS_DOC` artifact that delivered its invoice, and the server accepts the event only when this method says that artifact passed between the event's two parties. Answer it from wherever your platform records the artifacts it sends and receives (see [Which artifacts your platform knows](#which-artifacts-your-platform-knows)). See [Lifecycle Event](../../protocol/specifications/transporter-artifact.md#4-lifecycle-event-btps_event).

**Since 1.2**, a `DETAILS_RES` is accepted the same way: only when this method knows the request it names in `relatesTo`. The store reads nothing else. Checks that need more of your records, such as an event's chain or what a details response may name, are your platform's, added as middleware with your own lookups (see [Middlewares](./middlewares.md)).

### MongoDB Setup and Usage

```typescript
// src/index.ts
import { MongoClient } from 'mongodb';
import { BtpsServer } from '@btps/sdk/server';
import { MongoTrustStore } from './storage/MongoTrustStore';
import { readFileSync } from 'fs';

// Connect to MongoDB
const mongoClient = new MongoClient(process.env.MONGODB_URI || 'mongodb://localhost:27017');
await mongoClient.connect();

// Create trust store
const trustStore = new MongoTrustStore({
  connection: mongoClient,
  entityName: 'btps_trust',
});

// Create server with MongoDB trust store
const server = new BtpsServer({
  tlsOptions: {
    key: readFileSync('./keys/tls-key.pem', 'utf8'),
    cert: readFileSync('./keys/tls-cert.pem', 'utf8'),
  },
  port: 3443,
  trustStore,
  connectionTimeoutMs: 30000,
});

await server.start();
```

## Extended Storage: Inbox, Outbox, and Trash

For a complete BTPS server, you'll need to store artifacts in inbox, outbox, and trash collections. Here's a comprehensive MongoDB implementation:

### Artifact Storage Interface

```typescript
// src/storage/types.ts
export interface BTPArtifact {
  id: string;
  from: string;
  to: string;
  type: string;
  document: Record<string, unknown>;
  signature?: string;
  delegation?: Record<string, unknown>;
  createdAt: string;
  processedAt?: string;
  status: 'pending' | 'processed' | 'failed' | 'deleted';
  metadata?: Record<string, unknown>;
}

export interface ArtifactStorage {
  // Inbox operations
  addToInbox(artifact: Omit<BTPArtifact, 'id' | 'createdAt'>): Promise<BTPArtifact>;
  getInbox(receiverId: string, limit?: number): Promise<BTPArtifact[]>;
  markInboxProcessed(id: string): Promise<void>;

  // Outbox operations
  addToOutbox(artifact: Omit<BTPArtifact, 'id' | 'createdAt'>): Promise<BTPArtifact>;
  getOutbox(senderId: string, limit?: number): Promise<BTPArtifact[]>;
  markOutboxSent(id: string): Promise<void>;

  // Trash operations
  moveToTrash(id: string, reason: string): Promise<void>;
  getTrash(identity: string, limit?: number): Promise<BTPArtifact[]>;
  restoreFromTrash(id: string): Promise<void>;
  permanentlyDelete(id: string): Promise<void>;
}
```

### MongoDB Artifact Storage Implementation

```typescript
// src/storage/MongoArtifactStorage.ts
import { MongoClient } from 'mongodb';
import { BTPArtifact, ArtifactStorage } from './types';

export class MongoArtifactStorage implements ArtifactStorage {
  constructor(mongoClient: MongoClient, dbName: string = 'btps') {
    // Initialize MongoDB collections for inbox, outbox, and trash
    // Setup appropriate indexes for performance
  }

  // Inbox operations
  async addToInbox(artifact: Omit<BTPArtifact, 'id' | 'createdAt'>): Promise<BTPArtifact> {
    // Generate unique ID and timestamp
    // Store artifact in inbox collection
    // Return the created artifact
  }

  async getInbox(receiverId: string, limit: number = 50): Promise<BTPArtifact[]> {
    // Retrieve artifacts for the given receiverId
    // Sort by creation date (newest first)
    // Apply limit and filter out deleted items
  }

  async markInboxProcessed(id: string): Promise<void> {
    // Update artifact status to 'processed'
    // Set processedAt timestamp
  }

  // Outbox operations
  async addToOutbox(artifact: Omit<BTPArtifact, 'id' | 'createdAt'>): Promise<BTPArtifact> {
    // Generate unique ID and timestamp
    // Store artifact in outbox collection
    // Return the created artifact
  }

  async getOutbox(senderId: string, limit: number = 50): Promise<BTPArtifact[]> {
    // Retrieve artifacts for the given senderId
    // Sort by creation date (newest first)
    // Apply limit and filter out deleted items
  }

  async markOutboxSent(id: string): Promise<void> {
    // Update artifact status to 'processed'
    // Set processedAt timestamp
  }

  // Trash operations
  async moveToTrash(id: string, reason: string): Promise<void> {
    // Find artifact in inbox or outbox
    // Copy to trash collection with deletion metadata
    // Mark original as deleted
  }

  async getTrash(identity: string, limit: number = 50): Promise<BTPArtifact[]> {
    // Retrieve artifacts from trash for the given identity
    // Sort by deletion date (newest first)
    // Apply limit
  }

  async restoreFromTrash(id: string): Promise<void> {
    // Find artifact in trash
    // Restore to original collection (inbox or outbox)
    // Remove from trash
  }

  async permanentlyDelete(id: string): Promise<void> {
    // Permanently remove artifact from trash
  }
}
```

### Complete Server with MongoDB Storage

```typescript
// src/index.ts
import { MongoClient } from 'mongodb';
import { BtpsServer } from '@btps/sdk/server';
import { MongoTrustStore } from './storage/MongoTrustStore';
import { MongoArtifactStorage } from './storage/MongoArtifactStorage';
import { readFileSync } from 'fs';

// Connect to MongoDB
const mongoClient = new MongoClient(process.env.MONGODB_URI || 'mongodb://localhost:27017');
await mongoClient.connect();

// Create trust store
const trustStore = new MongoTrustStore({
  connection: mongoClient,
  entityName: 'btps_trust',
});

// Create artifact storage
const artifactStorage = new MongoArtifactStorage(mongoClient, 'btps');

// Create server with identity store (optional)
const server = new BtpsServer({
  serverIdentity: {
    identity: 'admin$yourdomain.com',
    publicKey: readFileSync('./keys/public.pem', 'utf8'),
    privateKey: readFileSync('./keys/private.pem', 'utf8'),
    selector: 'btps1', // the selector your key is published under
  },
  trustStore,
  identityStore: new MongoIdentityStore({
    // Optional: for SaaS-managed users
    connection: mongoClient,
    entityName: 'btps_identities',
  }),
  tlsOptions: {
    key: readFileSync('./keys/tls-key.pem', 'utf8'),
    cert: readFileSync('./keys/tls-cert.pem', 'utf8'),
  },
  port: 3443,
  connectionTimeoutMs: 30000,
});

// Handle incoming artifacts
server.onIncomingArtifact('Transporter', async (artifact, boundView, arrival) => {
  try {
    // Store in inbox using your artifact storage implementation
    await artifactStorage.addToInbox({
      from: artifact.from,
      to: artifact.to,
      type: artifact.type,
      document: artifact.document,
      signature: artifact.signature,
      delegation: artifact.delegation,
      metadata: {
        receivedAt: new Date().toISOString(),
        source: 'btps_server',
        // Since 1.2: a trust request renewing a trust you hold as active
        renewsActiveTrust: arrival?.renewsActiveTrust === true,
      },
    });

    console.log(`✅ Artifact stored in inbox: ${artifact.id}`);
  } catch (error) {
    console.error('❌ Failed to store artifact:', error);
    // Throw it again: the sender is answered with an error and sends again. Swallowing it
    // would answer the sender "delivered" for an artifact you did not store.
    throw error;
  }
});

await server.start();
console.log('🚀 BTPS Server with MongoDB storage running');
```

### Using JsonStorageStore for Development

For development and testing, you can use the built-in JSON storage. Give `JsonTrustStore` an `isKnownArtifact` callback, or the server accepts no events (see [Which artifacts your platform knows](#which-artifacts-your-platform-knows)):

```typescript
import { BtpsServer } from '@btps/sdk/server';
import { JsonTrustStore } from '@btps/sdk/trust';
import { JsonIdentityStore } from '@btps/sdk/storage';
import { readFileSync } from 'fs';
import { isKnownArtifact } from './artifacts'; // your lookup, as above

const server = new BtpsServer({
  serverIdentity: {
    identity: 'admin$yourdomain.com',
    publicKey: readFileSync('./keys/public.pem', 'utf8'),
    privateKey: readFileSync('./keys/private.pem', 'utf8'),
    selector: 'btps1', // the selector your key is published under
  },
  trustStore: new JsonTrustStore({
    connection: './data/trust.json',
    entityName: 'trusted_senders',
    isKnownArtifact, // since 1.2
  }),
  identityStore: new JsonIdentityStore({
    // Optional: for SaaS-managed users
    connection: './data/identities.json',
    entityName: 'identities',
  }),
  tlsOptions: {
    key: readFileSync('./keys/tls-key.pem', 'utf8'),
    cert: readFileSync('./keys/tls-cert.pem', 'utf8'),
  },
  port: 3443,
});
```

## SQL Database Examples

For SQL databases, here are basic implementations:

### PostgreSQL Trust Store

```typescript
// src/storage/PostgresTrustStore.ts
import { AbstractTrustStore, BTPTrustRecord, computeTrustId } from '@btps/sdk/trust';
import { StorageStoreOptions } from '@btps/sdk/storage';
import { Pool } from 'pg';

export class PostgresTrustStore extends AbstractTrustStore<BTPTrustRecord> {
  constructor(options: StorageStoreOptions) {
    super(options);
    // Initialize PostgreSQL connection pool
    // Setup table schema if needed
  }

  async getById(computedId: string): Promise<BTPTrustRecord | undefined> {
    // Query trust record by computedId
    // Return undefined if not found
  }

  async create(record: Omit<BTPTrustRecord, 'id'>, computedId?: string): Promise<BTPTrustRecord> {
    // Use computedId as the record id (don't generate your own)
    // Insert the record with the computedId, every field kept: since 1.2 that includes
    // requestId, which a renewal is matched by, and permissions
    // use computeTrustId from '@btps/sdk/trust'
    // Return the created record
  }

  async update(computedId: string, patch: Partial<BTPTrustRecord>): Promise<BTPTrustRecord> {
    // Update the record with the given computedId
    // Return the updated record
  }

  async delete(computedId: string): Promise<void> {
    // Delete the record with the given computedId
  }

  async getAll(receiverId?: string): Promise<BTPTrustRecord[]> {
    // Return all records, optionally filtered by receiverId
  }

  async isKnownArtifact(query: { artifactId: string; from: string; to: string }): Promise<boolean> {
    // Return true if your platform delivered an artifact with this id between
    // these two identities, in either direction. Every BTPS_EVENT is refused otherwise
  }
}
```

**Important**: The `computedId` parameter should be used as the record's `id` field. Do not generate your own IDs for trust records.

## Storage Types and Interfaces

### BTPStorageRecord

Base interface for all storage records:

```typescript
interface BTPStorageRecord {
  id: string; // unique computed id of the storage record
  createdAt: string; // date and time of the storage record creation in ISO Format
  updatedAt?: string; // date and time of the storage record update in ISO Format
  metadata?: Record<string, unknown>; // @optional Metadata of the storage record
}
```

### BTPIdentityRecord

Interface for identity storage records:

```typescript
interface BTPIdentityRecord extends BTPStorageRecord {
  identity: string; // unique identity of the storage record
  currentSelector: string; // unique selector of the storage record
  publicKeys: IdentityPubKeyRecord[]; // current base64 public key of the identity
}
```

### IdentityPubKeyRecord

Interface for public key records within identity storage:

```typescript
type IdentityPubKeyRecord = {
  selector: string;
  publicKey: string;
  keyType: 'rsa';
  version: string;
  createdAt: string;
};
```

### StorageStoreOptions

Configuration options for storage stores:

```typescript
interface StorageStoreOptions {
  connection: unknown; // could be file path, MongoClient, Sequelize, etc.
  entityName?: string; // e.g. 'trustedSenders', 'trust_rejections'
}
```

## Environment Configuration

```bash
# MongoDB configuration
MONGODB_URI=mongodb://localhost:27017/btps
MONGODB_DB_NAME=btps

# PostgreSQL configuration
POSTGRES_URI=postgresql://user:password@localhost:5432/btps

# Trust store configuration
TRUST_STORE_TYPE=mongodb
TRUST_STORE_ENTITY=btps_trust

# Identity store configuration (optional)
IDENTITY_STORE_TYPE=mongodb
IDENTITY_STORE_ENTITY=btps_identities
```

## Advanced Examples

For more advanced implementations including:

- DynamoDB trust stores
- Redis caching
- Multi-tenant setups
- Performance optimizations
- Connection pooling
- Backup strategies

See the **[Advanced Usage](../../server/advancedUsages.md)** documentation.

## Next Steps

With database storage configured, you can now:

1. **[Add Middleware](./middlewares.md)** - Implement custom processing logic
2. **[Handle Events](./eventHandlers.md)** - Process incoming artifacts
3. **[Add Authentication](./authenticationSupport.md)** - Implement identity verification

## Troubleshooting

### Common MongoDB Issues

**Connection Timeout**

```bash
# Error: MongoNetworkError: connection timed out
# Solution: Check MongoDB service and connection string
mongod --dbpath /data/db
```

**Index Creation Fails**

```bash
# Error: MongoError: Index with name already exists
# Solution: Drop existing indexes or use createIndex with { background: true }
```

**Memory Issues**

```bash
# Error: MongoError: WiredTiger cache out of memory
# Solution: Increase MongoDB memory limits or implement pagination
```

### Common SQL Issues

**Connection Pool Exhausted**

```bash
# Error: Pool is full
# Solution: Increase pool size or implement connection management
```

**Table Already Exists**

```bash
# Error: relation already exists
# Solution: Use CREATE TABLE IF NOT EXISTS
```
