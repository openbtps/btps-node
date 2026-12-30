---
title: SDK Types & Interfaces
sidebar_label: Types & Interfaces
slug: types-and-interfaces
---

# BTPS SDK Types & Interfaces

This reference documents all types and interfaces used throughout the BTPS SDK. These are organized by category for easy navigation.

---

## Server Types

### BtpsServerOptions

Configuration options for the BTPS server.

```ts
interface BtpsServerOptions {
  serverIdentity:
    | { identity: string; publicKey: string; privateKey: string; selector: string }
    | { identity: string; signer: Signer; selector: string };
  keyResolver?: BtpsKeyResolver; // since 1.2
  trustStore: AbstractTrustStore<BTPTrustRecord>;
  identityStore?: AbstractIdentityStore<BTPIdentityRecord>;
  port?: number;
  onError?: (err: BTPErrorException) => void;
  tlsOptions: BtpsTlsOptions;
  connectionTimeoutMs?: number;
  middlewarePath?: string;
  maxArtifactSizeKb?: number;
  maxArtifactAgeSeconds?: number; // deprecated since 1.2
  maxInFlightPerConnection?: number;
  maxArtifactsInFlight?: number; // since 1.2
  maxArtifactsWaiting?: number; // since 1.2
  documentsOnDisk?: BTPDocumentsOnDiskOptions; // since 1.2
  keyChainCacheSeconds?: number; // since 1.2
  maxAttachments?: BTPAttachmentLimits; // since 1.2
}
```

**Properties:**

- `serverIdentity`: Required server identity: its identity, with its PEM public and private key, or with a `signer` holding the key elsewhere, such as a KMS (see [Keys Held Elsewhere](../protocol/security/keyManagement.md#keys-held-elsewhere-signer-and-decrypter)). Since 1.2, `selector` is required: the selector its key is published under. Without it the server throws `INVALID_CONFIG` when it is built. Since 1.2, the server signs every answer it gives, errors and refusals included, as `serverIdentity` under its `selector`, after the answer's `reqId` is set, so whoever it answers can tell the answer is the server's, and a device that requires its server's signature (`requireSignedBy`) can read it. Nothing turns it off. An answer the platform already signed keeps its signature. A PEM key signs at once; a `signer` is awaited for each answer, with the answers on one connection kept in order, so keep the key where signing is cheap. `serverIdentity` is the domain's operator (for example `admin$saas.example`), the same identity and key that signs identity-lookup answers, so a provider keeps one key pair. Every 1.1 and 1.2 client takes a lookup answer only from the operator, so a `serverIdentity` of any other identity would leave the host unable to answer lookups
- `keyResolver`: Optional, since 1.2. Finds every key the server checks a signature with (a sender's, a delegator's, an attestor's), so a provider can cache them; see [BtpsKeyResolver](#btpskeyresolver). Without it, the server uses `createDefaultKeyResolver({ from })`, asking as its `serverIdentity`: each key is looked up in DNS, then, only when DNS has no record for it, from its identity's host. A resolver you give is asked in its place, so wrap one given `from` to keep finding keys that are not in DNS
- `trustStore`: Required trust store instance for managing trust records
- `identityStore`: Optional identity store instance for managing identity records
- `port`: Optional port number (default: 3443)
- `onError`: Optional error handler function
- `tlsOptions`: Required TLS cert and key options. Use self signed cert for local development. Make sure to set rejectUnauthorized false when connecting using BtpsClient for local development
- `connectionTimeoutMs`: Optional. Closes a connection after this long with no request being handled, in milliseconds (default: 30000, no minimum). A connection is never closed while one of its requests is handled, so a server under heavy load can set it low
- `middlewarePath`: Optional path to middleware file
- `maxArtifactSizeKb`: Optional largest artifact the server can accept, in KB, where 1 KB is 1024 bytes (since 1.2, default: 65536, that is 64 MB; 5120 in 1.1). An artifact over it is refused before it is read in full, with the limit in the error message, and the connection is closed. Since 1.2 the minimum is 65536 (64 MB), what every server takes, so a sender within it is never refused for its size: a smaller value logs a warning and 65536 is used (the minimum was 1024 in 1.1), and a value that is not a size logs a warning and the default is used. There is no maximum.
- `maxArtifactAgeSeconds`: Deprecated since 1.2: remove it, and 300 seconds applies. A sender's clock has to be within the same window at every server, so it may not work in a future release, where every server takes 300 seconds. Until then it works as in 1.1, and setting it logs a warning: `[BtpsServer] maxArtifactAgeSeconds is deprecated and may not work in a future release, where every server takes 300 seconds`. Optional time window, in seconds: how far a signed artifact's `issuedAt` may be from the server's clock, either way (default: 300, that is 5 minutes). An artifact outside it is refused after its signature is checked, with the window in the error message, and the connection stays open. The minimum is 60: a smaller value logs a warning and 60 is used, and a value that is not a time logs a warning and the default is used. There is no maximum. Within the window the same artifact can arrive more than once, so a platform treats `(from, id)` as unique.
- `maxInFlightPerConnection`: Optional. How many requests one connection may have handled at once; at the limit the server stops reading it until one finishes. A request is handled until its answer is written (default: 32, minimum: 1)
- `maxArtifactsInFlight`: Optional, since 1.2. How many artifacts the whole server may read and handle at once, over every connection. An artifact takes a place before its first byte is read, and gives it up once its answer is written; one that finds none waits (see `maxArtifactsWaiting`). A whole number above 0: any other value logs a warning and 1 is used. Default 2: two artifacts of the 64 MB every server takes need about 380 MB, so a server that sets nothing fits a 512 MB container. A place is held until its artifact is answered, whatever its size, so a busy server raises it for more small artifacts at once, or runs more instances. Set it from memory: a server without `documentsOnDisk` holds about three times an artifact's size while it reads and checks it (see [Sizing a server for very large artifacts](../features/platformChecks.md#the-servers-own-limits)). With `documentsOnDisk` set, a server holds a few MB for each artifact in flight, whatever its size, so it is sized by connections and CPU instead. It complements `maxInFlightPerConnection`, which bounds one connection and counts an artifact only once it is read whole
- `maxArtifactsWaiting`: Optional, since 1.2. How many artifacts may wait for a place (`maxArtifactsInFlight`), served in order of arrival (default: 100, minimum: 0, where nothing waits). While one waits, the server reads nothing more from its connection, so TCP holds the sender and the artifact costs no memory, and `connectionTimeoutMs` does not close it. The next one past it is answered `BTP_ERROR_TEMPORARILY_UNAVAILABLE` (503) and its connection ends gently, for its sender to send it again later. A value that is not a whole number logs a warning and the default is used, and one below 0 logs a warning and 0 is used
- `documentsOnDisk`: Optional, since 1.2. An encrypted document (a transporter artifact's `document` that is a string) of more than `aboveBytes` (default 1 MiB, minimum 4096) is written to a file under `dir` (default the system's temporary directory) as it arrives, in place of being held in memory while the artifact is read, checked and handled ([BTPDocumentsOnDiskOptions](#btpdocumentsondiskoptions)). The artifact's `document` is then a [BTPDocumentOnDisk](#btpdocumentondisk), its text read a piece at a time; `isDocumentOnDisk` tells one from a string. The signature is checked from the file, with the same answer. The file is removed once the artifact is answered. Not set, nothing changes: the server holds each artifact whole, as before, and `document` is the string. An unencrypted document is an object and is never written so. Before setting it, change any middleware or handler that reads `artifact.document` as a string ([Reading a large document](../server/middlewares.md#reading-a-large-document))
- `keyChainCacheSeconds`: Optional, since 1.2. How long, in seconds, others may keep the key chains of this server's own identities: the server gives it as `maxCacheSeconds` on every `1.2.0` identity-lookup answer that carries a chain. It is the longest a revocation of one of its keys takes to reach receivers (default: 300, minimum: 0, maximum: 3600). A value above 3600 logs a warning and 3600 is used; a value that is not a whole number of 0 or more logs a warning and the default is used. Neither stops the server. How long a key rotated away as planned still signs is not set here: its owner gives it in the rotation record (`oldKeyValidSeconds`). How long this server keeps others' chains is each chain's own `maxCacheSeconds`. See [Who decides](../features/keyRotation.md#who-decides)
- `maxAttachments`: Optional, since 1.2. How many attachments a `1.2.0` document may carry here: one number for every type, or one for each type, the rest at 20 ([BTPAttachmentLimits](#btpattachmentlimits-and-btpattachingdocumenttype)). Default 20 of each, minimum 20, maximum 1000. Every receiver takes 20, so a sender that sends no more is never refused for its count. A value below 20 or not a whole number logs a warning and 20 is used, and one above 1000 logs a warning and 1000 is used. Past it, the artifact is answered `BTP_ERROR_VALIDATION` (400), for example `a letter may carry at most 20 attachments here; it carries 21`. Only an unencrypted document is counted here: an encrypted one is counted where it is opened, with `decryptVerify`'s `maxAttachments`. See [Attachments](../protocol/specifications/limits.md#attachments)

How fast an artifact with a place must arrive, and how many unreadable lines in a row end a connection, are not options: since 1.2 the protocol fixes them, the same at every server (see [Fixed by the protocol](../protocol/specifications/limits.md#fixed-by-the-protocol)).

The provider's own limit on details requests is middleware, since 1.2: `detailsRequestLimit` (see [Details refresh](../protocol/specifications/transporter-artifact.md#details-refresh)).

Since 1.2, `server.on('detailsRequested', listener)` tells a listener each time a details request arrives and passes every check, the platform's middleware included, and `server.on('detailsShared', listener)` each time one of this provider's devices sends a details response that passes them: `{ from, to, names, at }`. A listener that throws is warned about and never stops the others; `server.off` removes one.

### BTPDocumentsOnDiskOptions

Since 1.2. What `BtpsServerOptions.documentsOnDisk` takes. Exported from `@btps/sdk/server`.

```ts
interface BTPDocumentsOnDiskOptions {
  aboveBytes?: number;
  dir?: string;
}
```

**Properties:**

- `aboveBytes`: Optional. A `document` string of more bytes than this goes to disk (default: 1 MiB, `DEFAULT_DOCUMENTS_ON_DISK_ABOVE_BYTES`; minimum: 4096, `MIN_DOCUMENTS_ON_DISK_ABOVE_BYTES`). A value below the minimum logs a warning and the minimum is used; one that is not a whole number logs a warning and the default is used
- `dir`: Optional. The directory the files are written to (default: the system's temporary directory, `os.tmpdir()`). A value that is not a path logs a warning and the temporary directory is used

Neither stops the server. Each file is created with mode `0600` and a random name, `btps-document-<uuid>`, and only if no file of that name exists.

### BTPDocumentOnDisk

Since 1.2. An encrypted document a server with `documentsOnDisk` wrote to a file as it arrived, in place of holding it in memory. It stands in `BTPTransporterArtifact.document` where the string was; `isDocumentOnDisk` (`@btps/sdk/server`) tells one from a string. Exported from `@btps/sdk/server`.

```ts
interface BTPDocumentOnDisk {
  readonly onDisk: true;
  readonly path: string;
  readonly byteLength: number;
  readonly length: number;
  readonly base64: boolean;
  pieces(): AsyncIterable<string>;
  stream(): Readable;
  text(): Promise<string>;
  discard(): Promise<void>;
}
```

**Properties:**

- `onDisk`: Always `true`
- `path`: The file holding the document's text. It holds the string's text as UTF-8, which for an encrypted document is its base64, a byte a character
- `byteLength`: Bytes in the file
- `length`: The text's length, as `string.length` has it
- `base64`: Whether the text is base64 as an encrypted document is: its alphabet, in fours, padded at most twice
- `pieces()`: The text a piece at a time, about 64 KiB each: what `verifySignatureStream` and `decryptBtpPayloadStream` take ([Large payloads, a piece at a time](../protocol/security/decryption.md#large-payloads-a-piece-at-a-time))
- `stream()`: The file's bytes as a Node `Readable`
- `text()`: The whole text, read into memory
- `discard()`: Removes the file now, before the server would. Reading after this fails

The server removes the file once the artifact is answered, so a middleware or handler reads it before then. Only a `document` that is a string, as an encrypted one is, is ever written to disk; an unencrypted document is an object and arrives as it always did. See [Reading a large document](../server/middlewares.md#reading-a-large-document).

---

## Client Types

### BTPClientOptions

Configuration options for BTPS client connections.

```ts
interface BTPClientOptions {
  to: string;
  maxRetries?: number;
  retryDelayMs?: number;
  connectTimeoutMs?: number;
  replyTimeoutMs?: number;
  connectionTimeoutMs?: number;
  btpMtsOptions?: Omit<ConnectionOptions, 'port' | 'host'>;
  host?: string;
  hostSelector?: string;
  hostOperator?: string;
  requireSignedBy?: { identity: string; selector: string };
  keyResolver?: BtpsKeyResolver; // since 1.2
  version?: string;
  port?: number;
  maxQueue?: number;
}
```

**Properties:**

- `to`: Required recipient identity (e.g., 'billing$yourdomain.com')
- `maxRetries`: Optional maximum retry attempts (default: 5)
- `retryDelayMs`: Optional delay between retries in milliseconds (default: 1000)
- `connectTimeoutMs`: Optional. How long to wait to connect, in milliseconds (default and minimum: 5000)
- `replyTimeoutMs`: Optional. How long `send()` waits for the answer, in milliseconds (default: 20000, minimum: 10000). A value below a minimum is raised to it, with a warning
- `connectionTimeoutMs`: Optional. Closes the connection after this long with no artifact waiting for an answer, in milliseconds; the client reconnects on the next send (off by default)
- `btpMtsOptions`: Optional TLS connection options (excluding port and host)
- `host`: Optional custom host override
- `hostSelector`: Optional, with `host`: the selector of the host's key (default: 'btps1')
- `hostOperator`: Optional, with `host`: the identity operating that host, which must sign its identity lookup answers. Without `host`, the operator comes from DNS (`op` in `_btps.host`)
- `requireSignedBy`: Optional, since 1.2. Takes no answer but one signed by this identity under this selector, as a provider's own app expects of its server: its domain's operator (for example `admin$saas.example` under `btps1`); an unsigned answer, or one by any other signer, is refused before any key is looked up. The signer's identity compares without case; its selector exactly. A 1.2 server signs every answer. It applies to answers on this client's own connection, a device's commands to its provider: `resolveIdentity` looks a receiver's key up on a connection of its own and checks that the answer is signed by the domain's operator instead, so the pin never stands in the way of a lookup. An identity-lookup answer that arrives on the pinned connection itself is taken: with one key pair, the operator is the pinned signer
- `keyResolver`: Optional, since 1.2. Finds the keys the client checks and encrypts with: an answer's signer (`verify`), and in `resolveIdentity` the receiver's key (`encrypt`), asked in place of DNS, with the receiver's host still asked after it. `BtpsAgent` and `BtpsTransporter` take it too. See [BtpsKeyResolver](#btpskeyresolver)
- `version`: Optional, with `host`: the protocol version the host record would give (default: the SDK's own, '1.2.0'). It is reported, never checked
- `port`: Optional custom port override
- `maxQueue`: Optional maximum queue size for request handling (default: 100)

### BTPAgentOptions

Configuration options for BTPS agent connections.

```ts
interface BTPAgentOptions extends Omit<BTPClientOptions, 'to'> {
  agent:
    | { id: string; identityKey: string; identityCert: string }
    | { id: string; signer: Signer; decrypter?: Decrypter };
  btpIdentity: string;
}
```

**Properties:**

- `agent`: Required agent configuration: its ID, with its PEM identity key and certificate, or with a `signer` (and optionally a `decrypter`) holding the device key elsewhere, such as the device's own keystore
- `btpIdentity`: Required BTPS identity for the agent
- All properties from `BTPClientOptions` except `to`

### BTPTransporterOptions

Configuration options for BTPS transporter connections.

```ts
interface BTPTransporterOptions extends Omit<BTPClientOptions, 'to'> {
  maxConnections?: number;
  connectionTTLSeconds?: number;
}
```

**Properties:**

- `maxConnections`: Optional maximum active connections allowed (default: 10)
- `connectionTTLSeconds`: Optional TTL per connection in seconds (default: 300)
- All properties from `BTPClientOptions` except `to`

### BTPDocumentPieces

Since 1.2. An encrypted artifact's document given to `BtpsClient.send` or `BtpsTransporter.transport` as its text in pieces, so a large one is sent without being held whole ([send](./classApiReference.md#send)). Exported from `@btps/sdk/client`.

```ts
interface BTPDocumentPieces {
  pieces: () => AsyncIterable<string> | Iterable<string>;
}
```

**Properties:**

- `pieces`: The document's text in pieces, as `encryptBtpPayloadStream` gives it or as read back from where it was written. It is asked once for each time the artifact is written. Each piece is base64, with padding only at its very end

The artifact's own `document` is the empty string, `''`, and the text is written on the wire in its place. The bytes on the wire are identical to sending the whole artifact.

### BTPClientResponse

Response from a BTPS client operation.

```ts
interface BTPClientResponse {
  response?: BTPServerResponse;
  error?: BTPErrorException;
  shaped?: BTPShaped; // since 1.2
}

// Since 1.2: a trust request sent as its 1.1 receiver allows
type BTPShaped = {
  sentAs: string; // '1.1.0'
  leftOut: ('permissions' | 'given' | 'entityType' | 'change' | 'renews' | 'own' | 'verification')[];
};
```

**Properties:**

- `response`: Optional server response if successful
- `error`: Optional error if the operation failed
- `shaped`: Since 1.2, only when a trust request with permissions went to a receiver whose server speaks 1.1: the version it went as, and what it left out. The trust it asks for will carry no permissions. See [To a receiver whose server speaks 1.1](../protocol/specifications/transporter-artifact.md#trust-permissions)

### ConnectionStates

Current state of a BTPS client connection.

```ts
interface ConnectionStates {
  isConnecting: boolean;
  isConnected: boolean;
  isDraining: boolean;
  isDestroyed: boolean;
  shouldRetry: boolean;
}
```

**Properties:**

- `isConnecting`: Whether the connection is currently being established
- `isConnected`: Whether the connection is active and ready
- `isDraining`: Always `false` since 1.2. The socket buffers what it cannot send at once, and the client keeps no queue of its own
- `isDestroyed`: Whether the connection has been destroyed
- `shouldRetry`: Whether the connection should be retried on failure

### BtpsClientEvents

Event types emitted by BTPS client instances.

```ts
type BtpsClientEvents = {
  connected: (connectedInfo: BtpsClientConnectedInfo) => void;
  end: (endInfo: BtpsClientErrorInfo) => void;
  error: (errorInfo: BtpsClientErrorInfo) => void;
  message: (msg: BTPClientResponse & { validSignature: boolean }) => void;
  close: (closeInfo: BtpsClientErrorInfo) => void;
};
```

**Events:**

- `connected`: Emitted when connection is established, with the identity, retries used, connection states and socket ([BtpsClientConnectedInfo](#btpsclientconnectedinfo))
- `end`: Emitted when connection ends with error info
- `error`: Emitted when an error occurs with error info
- `message`: Emitted when a message is received with signature validation
- `close`: Emitted when connection closes with close info

### BtpsTransporterEvents

Event types emitted by BTPS transporter instances.

```ts
type BtpsTransporterEvents = {
  connectionCreated: (connectionId: string) => void;
  connectionUpdated: (connectionId: string) => void;
  connectionDestroyed: (connectionId: string) => void;
  connectionError: (connectionId: string, errorInfo: BtpsClientErrorInfo) => void;
  connectionEnd: (connectionId: string, endInfo: BtpsClientErrorInfo) => void;
  connectionConnected: (connectionId: string) => void;
  connectionClose: (connectionId: string, closeInfo: BtpsClientErrorInfo) => void;
  connectionMessage: (
    connectionId: string,
    message: BTPClientResponse & { validSignature: boolean },
  ) => void;
};
```

**Events:**

- `connectionCreated`: Emitted when a new connection is created
- `connectionUpdated`: Emitted when a connection is updated
- `connectionDestroyed`: Emitted when a connection is destroyed
- `connectionError`: Emitted when a connection error occurs
- `connectionEnd`: Emitted when a connection ends
- `connectionConnected`: Emitted when a connection is established
- `connectionClose`: Emitted when a connection closes
- `connectionMessage`: Emitted when a message is received on a connection

---

## Artifact Types

### BTPArtifact

Base type for all BTPS artifacts.

```ts
type BTPArtifact =
  | BTPTransporterArtifact
  | BTPAgentArtifact
  | BTPControlArtifact
  | BTPIdentityLookupRequest;
```

**Variants:**

- `BTPTransporterArtifact`: Transport artifacts for sending documents and trust requests. Its `document` is typed `BTPDocType | string`: an unencrypted document as an object, or an encrypted one as a string. Since 1.2, on a server with `documentsOnDisk` set, an encrypted document past the size set arrives as a [BTPDocumentOnDisk](#btpdocumentondisk) in this place; `isDocumentOnDisk` tells it from the string. The type stays as it was, so middleware written before compiles as it did
- `BTPAgentArtifact`: Agent artifacts for server commands
- `BTPControlArtifact`: Control artifacts for connection management
- `BTPIdentityLookupRequest`: Identity lookup requests

### BtpsAgentDoc

Document types that can be sent by BTPS agents.

```ts
type BtpsAgentDoc = BTPDocType | BTPAuthReqDoc | BTPAgentMutation | BTPIdsPayload | BTPAgentQuery;
```

**Variants:**

- `BTPDocType`: Standard BTPS document types (invoices, etc.)
- `BTPAuthReqDoc`: Authentication request documents
- `BTPAgentMutation`: Agent mutation documents
- `BTPIdsPayload`: ID payload documents
- `BTPAgentQuery`: Agent query documents

### BtpsAgentCommandOptions

Options for `BtpsAgent.command`: the [BTPCryptoOptions](#btpcryptooptions), plus the envelope fields some commands take. `signature` is optional here: the agent always signs with SHA-256. Which option each command takes: [Command Options](../client/btpsAgent/commands.md#command-options).

```ts
type BtpsAgentCommandOptions = BTPCryptoOptions & {
  relatesTo?: string;
  id?: string;
  syncOf?: BTPSyncOf; // since 1.2
  documentType?: BTPDocumentType; // since 1.2
  details?: BTPDetailPermission[]; // since 1.2
  // Since 1.2, trust permissions:
  permissions?: BTPTrustPermissions; // trust.request
  entityType?: BTPEntityType; // trust.request, trust.respond
  given?: BTPDetailPermission[]; // trust.request
  change?: true; // trust.request
  renews?: string; // trust.request, since 1.2: the requestId of the trust the user ended
  granted?: BTPPermissionName[]; // trust.respond
  cosignatures?: BTPCosignature[]; // since 1.2: event.send only
  timestamps?: BTPCosignatureTimestamp[]; // since 1.2: event.send only, beside cosignatures
};

interface BTPSyncOf {
  id: string; // the sent artifact's id
  sha256: string; // lowercase hex SHA-256 of the sent artifact's RFC 8785 form
}
```

- `id`: The id of the artifact the command sends, a UUID. Sent again under the same id after a lost answer, a document is kept once by its receiver. On `event.send`, only the event's own id
- `relatesTo`: Required on `event.send` and refused on every other action but the details ones: the `id` of the `BTPS_DOC` artifact that delivered the invoice the event is about. It is set on the `BTPS_EVENT` envelope, outside the encrypted document, so the receiving server can check it without decrypting. Since 1.2, it is also required on `details.respond` (the `DETAILS_REQ` it answers) and allowed on `details.request` (the `DETAILS_CHANGED` it follows)
- `details`: Since 1.2, required on `details.changed`, `details.request` and `details.respond`, and refused elsewhere: the `detail:` names the artifact is about, set on its envelope. A `details.respond` also needs `encryption`. See [Details refresh](../protocol/specifications/transporter-artifact.md#details-refresh)
- `syncOf`: Since 1.2, on `artifact.send` to the device's own address only, and refused elsewhere: this send is a sync, the user's own copy of the send it names. `syncOfArtifact(sentArtifact)` gives it. It is set on the envelope and stamps the artifact `1.2.0`. See [Sync](../protocol/specifications/transporter-artifact.md#sync)
- `documentType`: Since 1.2, on `artifact.send` only, and refused elsewhere: the document's own `type`, for a send under a trust with permissions, whose receiver checks that `send:<documentType>` is granted. A value that is not the document's type is refused before anything is sent. It is set on the envelope and stamps the artifact `1.2.0`, so leave it out for any other send. See [Trust permissions](../protocol/specifications/transporter-artifact.md#a-sends-document-type)
- `permissions`, `entityType`, `given`, `change`: Since 1.2, on `trust.request`: the permissions asked for, what owns the user's address, the details the user gives (their values go in the document: see [The values](../protocol/specifications/transporter-artifact.md#the-values-checked-when-opened)), and whether this changes an active trust. `entityType` is required with `permissions`. A request with `given` also needs `encryption`: details are never in the clear
- `renews`: Since 1.2, on `trust.request` only: the `requestId` of the trust the user ended, asked for again, at most 100 characters and never with `change`. See [Renewing a trust](../protocol/specifications/transporter-artifact.md#renewing-a-trust)
- `granted`, `entityType`: Since 1.2, on `trust.respond`, when accepting: the names granted, and what owns the user's address. An answer granting a `detail:` name also needs `encryption`: details are never in the clear
- `cosignatures`: Since 1.2, on `event.send` only, and refused elsewhere: the [cosignatures](../protocol/specifications/transporter-artifact.md#cosignatures) the event carries on its envelope, 1 to 20, as `cosign` makes them. Whatever the protocol allows: the device's own answer (signed with the device key, no `selector`, its statement's `artifactId` the event's `id`), or, when the device's user is the originator, the cosignatures it forwards. The receiving server checks them as it checks any sender's
- `timestamps`: Since 1.2, on `event.send` only, and only beside `cosignatures`: one RFC 3161 timestamp token for each cosignature, by its `cosignatureSha256` ([Timestamps](../protocol/specifications/transporter-artifact.md#timestamps)). Required with them: the agent refuses `cosignatures` without one token for each before sending, and the receiving server refuses a missing or invalid token (`BTP_ERROR_COSIGNATURE_TIMESTAMP`). For the device's own cosignature, get its token (`timestampRequest`, `timestampTokenOf`) before sending; forward each other token exactly as received. The device signs the artifact, so it holds every token before it sends
- Each of these is set on the envelope and stamps the artifact `1.2.0`. The built artifact is checked as its provider will check it, so a request that names a permission that is not the protocol's is refused before it is sent (`BTP_ERROR_VALIDATION`, naming the rule)

### BTPConnection

Represents a BTPS client connection managed by the transporter.

```ts
interface BTPConnection {
  id: string;
  client: BtpsClient;
  createdAt: string; // ISO string
  updatedAt: string; // ISO string
  lastUsedAt: string; // ISO string
  isActive: boolean; // Whether the connection is active
  clientOptions: BTPClientOptions;
  getStatus: () => ConnectionStates;
}
```

**Properties:**

- `id`: Unique connection identifier
- `client`: The underlying BTPS client instance
- `createdAt`: ISO timestamp when connection was created
- `updatedAt`: ISO timestamp when connection was last updated
- `lastUsedAt`: ISO timestamp when connection was last used
- `isActive`: Whether the connection is currently active
- `clientOptions`: Client configuration options
- `getStatus`: Function to get current connection states

### UpdateBTPClientOptions

Options for updating BTPS client connections.

```ts
interface UpdateBTPClientOptions {
  maxRetries?: number;
  retryDelayMs?: number;
  connectionTimeoutMs?: number;
  maxQueue?: number;
}
```

**Properties:**

- `maxRetries`: Optional maximum retry attempts
- `retryDelayMs`: Optional delay between retries in milliseconds
- `connectionTimeoutMs`: Optional connection timeout in milliseconds
- `maxQueue`: Optional maximum queue size for request handling

### BTPTransporterMetrics

Metrics for BTPS transporter instances.

```ts
interface BTPTransporterMetrics {
  totalConnections: number;
  activeConnections: number;
}
```

**Properties:**

- `totalConnections`: Total number of registered connections
- `activeConnections`: Number of currently active connections

---

## Authentication Types

### ServerAuthConfig

Configuration for BTPS authentication server.

```ts
interface ServerAuthConfig {
  trustStore: AbstractTrustStore<BTPTrustRecord>;
  tokenStore: TokenStore;
  tokenConfig?: TokenConfig;
  maxKeyAgeMs?: number; // since 1.2
  refreshGraceMs?: number; // since 1.2, default 30 000
}
```

**Properties:**

- `trustStore`: Required trust store for managing trust records
- `tokenStore`: Required token store for managing authentication tokens
- `tokenConfig`: Optional token configuration
- `maxKeyAgeMs`: Since 1.2, optional and off by default. The oldest a device key may be: a refresh signed by an older key is refused with `BTP_ERROR_KEY_TOO_OLD`, and the device moves to a new key with the same refresh token. The age runs from when the key came into use (the newest `keyHistory` entry's `lastSeen`, else the record's `createdAt`).
- `refreshGraceMs`: Since 1.2, default 30 000; `0` is off. How long a just-rotated refresh token's old value still works: a refresh retried inside the window gets the same answer again, the same new token included; after it, a second use is theft. Needs a token store with `isConsumed` and `markSuccessor`; otherwise it is `0`.

### TokenConfig

Configuration for authentication tokens.

```ts
interface TokenConfig {
  authTokenLength?: number;
  authTokenAlphabet?: string;
  authTokenExpiryMs?: number;
  refreshTokenExpiryMs?: number;
}
```

**Properties:**

- `authTokenLength`: Optional length of auth tokens (default: 12)
- `authTokenAlphabet`: Optional character set for auth tokens (default: CrockFord Base32)
- `authTokenExpiryMs`: Optional expiry time for auth tokens in milliseconds (default: 15 minutes)
- `refreshTokenExpiryMs`: Optional expiry time for refresh tokens in milliseconds (default: 7 days)

### CreateAgentOptions

Options for creating a new agent.

```ts
interface CreateAgentOptions {
  userIdentity: string;
  publicKey: string;
  agentInfo?: Record<string, string | string[]>;
  decidedBy: string;
  privacyType?: 'unencrypted' | 'encrypted' | 'mixed';
  trustExpiryMs?: number;
}
```

**Properties:**

- `userIdentity`: Required user identity for the agent
- `publicKey`: Required public key for the agent
- `agentInfo`: Optional agent information (device, OS, etc.)
- `decidedBy`: Required identity that decided to create the agent
- `privacyType`: Optional privacy level (default: 'encrypted')
- `trustExpiryMs`: Optional trust expiry time in milliseconds

### AuthValidationResult

Result of authentication token validation.

```ts
interface AuthValidationResult {
  isValid: boolean;
  userIdentity?: string;
  error?: Error;
}
```

**Properties:**

- `isValid`: Whether the token is valid
- `userIdentity`: User identity if token is valid
- `error`: Error if validation failed

### AuthRequestResponse

Response from authentication request operations.

```ts
interface AuthRequestResponse {
  success: boolean;
  response?: Omit<BTPServerResponse, 'type' | 'document'> & { document: BTPAuthResDoc };
  error?: Error;
}
```

**Properties:**

- `success`: Whether the operation was successful
- `response`: The server's answer if successful, its `document` the new session: `agentId`, `refreshToken`, `expiresAt`, `decryptBy`
- `error`: Error if operation failed

### AuthAgentOptions

Options for agent authentication.

```ts
type AuthAgentOptions = Omit<BTPAgentOptions, 'btpIdentity' | 'agent'>;
```

The options of the `BtpsAgent` that `authenticate`, `refreshSession` and `rotateKey` open for the request: every [BTPAgentOptions](#btpagentoptions) option but `btpIdentity` and `agent`, such as `host`, `port`, timeouts and `btpMtsOptions`.

---

## Delegation Types

### BtpsDelegatorOptions

Configuration options for BTPS delegator.

```ts
type BtpsDelegatorOptions = {
  identity: string;
  autoInit?: boolean;
  keyResolver?: BtpsKeyResolver; // since 1.2
} & ({ privateKey: string } | { signer: Signer });
```

**Properties:**

- `identity`: Required delegator identity
- `privateKey`: The delegator private key in PEM format, or
- `signer`: A [Signer](#signer) holding the delegator key elsewhere, such as a KMS
- `autoInit`: Optional flag to disable auto-initialization (default: true)
- `keyResolver`: Optional, since 1.2. Finds the delegator's own published key, which it checks its key against (`verify`). Without it, DNS, as before. See [BtpsKeyResolver](#btpskeyresolver)

---

## Storage Types

### BTPStorageRecord

Base interface for all storage records.

```ts
interface BTPStorageRecord {
  id: string; // unique computed id of the storage record
  createdAt: string; // date and time of the storage record creation in ISO Format
  updatedAt?: string; // date and time of the storage record update in ISO Format
  metadata?: Record<string, unknown>; // @optional Metadata of the storage record
}
```

**Properties:**

- `id`: Unique computed ID of the storage record
- `createdAt`: ISO timestamp when the record was created
- `updatedAt`: Optional ISO timestamp when the record was last updated
- `metadata`: Optional metadata for the storage record

### BTPIdentityRecord

Interface for identity storage records.

```ts
interface BTPIdentityRecord extends BTPStorageRecord {
  identity: string; // unique identity of the storage record
  currentSelector: string; // unique selector of the storage record
  publicKeys: IdentityPubKeyRecord[]; // current base64 public key of the identity
}
```

**Properties:**

- `identity`: Unique identity string
- `currentSelector`: Current selector for key management
- `publicKeys`: Array of public key records for this identity
- All properties from `BTPStorageRecord`

### IdentityPubKeyRecord

Interface for public key records within identity storage.

```ts
type IdentityPubKeyRecord = {
  selector: string;
  publicKey: string;
  keyType: 'rsa';
  version: string;
  createdAt: string;
};
```

**Properties:**

- `selector`: Key selector for rotation management
- `publicKey`: Base64-encoded public key
- `keyType`: Key type (currently only 'rsa' supported)
- `version`: Key version string
- `createdAt`: ISO timestamp when the key was created

### StorageStoreOptions

Configuration options for storage stores.

```ts
interface StorageStoreOptions {
  connection: unknown; // could be file path, MongoClient, Sequelize, etc.
  entityName?: string; // e.g. 'trustedSenders', 'trust_rejections'
}
```

**Properties:**

- `connection`: Storage connection (file path, database client, etc.)
- `entityName`: Optional entity name for multi-entity storage

### JsonTrustStoreOptions

Since 1.2, from `@btps/sdk/trust`. The options of [JsonTrustStore](./classApiReference.md#jsontruststore): `StorageStoreOptions` and an optional `isKnownArtifact` callback.

```ts
interface JsonTrustStoreOptions extends StorageStoreOptions {
  isKnownArtifact?: (query: BTPKnownArtifactQuery) => boolean | Promise<boolean>;
}
```

| Field             | Type                                                         | Required | What it says                                                                                                                                                                                                                   |
| ----------------- | ------------------------------------------------------------ | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `connection`      | `unknown`                                                    | Yes      | The JSON file's path, as in `StorageStoreOptions`                                                                                                                                                                              |
| `entityName`      | `string`                                                     | No       | The key the records are kept under in the file, as in `StorageStoreOptions`                                                                                                                                                    |
| `isKnownArtifact` | `(query: BTPKnownArtifactQuery) => boolean \| Promise<boolean>` | No       | Answers the store's `isKnownArtifact` from wherever the platform keeps the artifacts it sent and received. Without it the store knows of none: a server using it accepts no `BTPS_EVENT` and no `DETAILS_RES`. One that throws, rejects or answers anything but `true` gives `false` |

The callback is not written to the store's file. See [Which artifacts your platform knows](../getting-started/server/dataStorageSupport.md#which-artifacts-your-platform-knows).

### BTPKnownArtifactQuery

Since 1.2, from `@btps/sdk/trust`. What `isKnownArtifact` is asked: whether an artifact with this id passed between these two identities.

```ts
type BTPKnownArtifactQuery = { artifactId: string; from: string; to: string };
```

| Field        | Type     | Required | What it says                                                                                                                         |
| ------------ | -------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `artifactId` | `string` | Yes      | The id the artifact names in `relatesTo`: for a `BTPS_EVENT`, the `BTPS_DOC` that delivered the invoice. Since 1.2, for a `DETAILS_RES`, the `DETAILS_REQ` it answers |
| `from`       | `string` | Yes      | For a `BTPS_EVENT`, the event's sender. Since 1.2, for a `DETAILS_RES`, the request's sender (the response's receiver)              |
| `to`         | `string` | Yes      | For a `BTPS_EVENT`, the event's receiver. Since 1.2, for a `DETAILS_RES`, the request's receiver. Answer `true` for an artifact between the two in either direction |

---

### ProcessedArtifact

Represents a processed artifact that has been parsed and validated.

```ts
type ProcessedArtifact =
  | {
      type: 'transporter';
      artifact: BTPTransporterArtifact;
      boundView?: BTPBoundViewResult; // since 1.2
      renewsActiveTrust?: true; // since 1.2 (BTPArrivalFacts)
    }
  | { type: 'agent'; artifact: BTPAgentArtifact; respondNow: boolean };
```

**Variants:**

- **Transporter Artifact**: Regular BTPS artifact, `type: 'transporter'`. Since 1.2, `boundView` is the [checked BoundView](#btpboundviewresult) of a document the server can read, once its signature and trust are checked, and `renewsActiveTrust` marks a trust request that renews a trust held as active ([`BTPArrivalFacts`](#btparrivalfacts))
- **Agent Artifact**: Agent-specific artifact, `type: 'agent'`, with the `respondNow` flag

### BTPContext

Base context for request/response handling.

```ts
interface BTPContext {
  socket: TLSSocket;
  startTime: string;
  remoteAddress: string;
  rawPacket?: string;
  lineBytes?: number; // since 1.2
  sendRes?: (res: BTPServerResponse) => void;
  sendError?: (err: BTPError) => void;
}
```

- `rawPacket`: The line as it arrived, one artifact to a line. Since 1.2, on a server with `documentsOnDisk` set, a line whose document went to disk has a short word in the document's place here, so its length is not the line's size
- `lineBytes`: Since 1.2. The line's bytes on the wire, its newline not counted. The same as `rawPacket`'s bytes unless the server wrote the line's document to disk: then this counts the document as it arrived. Always set. A middleware that measures lines reads this, not `rawPacket.length`

### BTPRequestCtx

Request context with conditional properties based on processing phase.

```ts
type BTPRequestCtx<P extends Phase = Phase, S extends Step = Step> = Omit<
  BTPContext,
  'sendRes' | 'sendError'
> & {
  from?: string;
} & (HasRawPacket<P, S> extends true ? { rawPacket: string } : { rawPacket?: string }) &
  (HasArtifact<P, S> extends true ? { data: ProcessedArtifact } : { data?: ProcessedArtifact }) &
  (HasIsValid<P, S> extends true ? { isValid: boolean } : { isValid?: boolean }) &
  (HasIsTrusted<P, S> extends true ? { isTrusted: boolean } : { isTrusted?: boolean }) &
  (HasError<P, S> extends true ? { error: BTPErrorException } : { error?: BTPErrorException }) & {
    [key: string]: unknown;
  };
```

### BTPResponseCtx

Response context with conditional properties based on processing phase.

```ts
type BTPResponseCtx<P extends Phase = Phase, S extends Step = Step> = SetRequired<
  BTPContext,
  'sendRes' | 'sendError'
> &
  (HasReqId<P, S> extends true ? { reqId: string } : { reqId?: string }) &
  (HasArtifact<P, S> extends true ? { data: ProcessedArtifact } : { data?: ProcessedArtifact }) & {
    [key: string]: unknown;
  };
```

### ArtifactResCtx

Context for artifact response handling.

```ts
type ArtifactResCtx = {
  sendRes: Required<BTPContext>['sendRes'];
  sendError: Required<BTPContext>['sendError'];
};
```

### MiddlewareContext

Context passed to middleware handlers.

```ts
interface MiddlewareContext {
  dependencies: {
    trustStore: AbstractTrustStore<BTPTrustRecord>;
  };
  config: Record<string, unknown>;
  serverInstance: unknown;
  currentTime: string;
}
```

### MiddlewareDefinition

Definition of a middleware handler.

```ts
interface MiddlewareDefinition<P extends Phase = Phase, S extends Step = Step> {
  phase: P;
  step: S;
  priority?: number;
  config?: MiddlewareConfig;
  handler: MiddlewareHandler<P, S>;
}
```

### MiddlewareConfig

Configuration for middleware.

```ts
interface MiddlewareConfig {
  name?: string;
  enabled?: boolean;
  options?: Record<string, unknown>;
}
```

### MiddlewareModule

Complete middleware module with lifecycle hooks.

```ts
interface MiddlewareModule {
  middleware: MiddlewareDefinitionArray;
  onServerStart?: () => Promise<void> | void;
  onServerStop?: () => Promise<void> | void;
  onResponseSent?: (response: BTPServerResponse) => Promise<void> | void;
}
```

### BTPAttachment

File attachment for documents. `size` and `sha256` are computed by the sender from the decoded file bytes; a receiving platform can use them to confirm a file it stored separately is unchanged. The protocol does not check them (see the Transporter Artifact specification, Attachments).

```ts
interface BTPAttachment {
  content: string; // base64
  type: 'application/pdf' | 'image/jpeg' | 'image/png';
  filename?: string;
  size: number; // bytes of the decoded file
  sha256: string; // SHA-256 of the decoded file, 64 lowercase hex characters
}
```

### BTPDocReference

A link to another signed document, such as a corrected invoice naming the invoice it corrects (see the Transporter Artifact specification, References).

```ts
interface BTPDocReference {
  type: string; // correction_of | credits | instalment_of | follows | receipt_for | a prefixed code
  from: string;
  id: string;
  sha256: string; // lowercase hex
}
```

### BTPInvoiceDoc

Invoice document structure. It carries no status: that comes from lifecycle events. Every amount is a whole number in the ISO 4217 minor units of `totalAmount.currency` (`4997` AUD is 49.97); BTPS never converts amounts (see the Transporter Artifact specification, Money Amounts). Since 1.2 it may carry its [BoundView](#btpboundview) in `boundView`, as a receipt, a payslip, a letter and an agreement may.

```ts
interface BTPInvoiceDoc {
  type: 'invoice';
  title: string;
  id: string; // the invoice number, unique per sender
  issuedAt: string; // ISO format
  dueAt?: string; // ISO format
  totalAmount: {
    amount: number; // integer ISO 4217 minor units: 12345 USD is 123.45, 12345 JPY is ¥12,345
    currency: CurrencyCode;
  };
  subtotalAmount?: BTPInvoiceDoc['totalAmount']; // since 1.2: before tax, in the same currency
  taxAmount?: BTPInvoiceDoc['totalAmount']; // since 1.2
  lineItems: {
    columns: string[];
    roles?: Record<string, BTPLineRole>; // since 1.2: column name to what it holds, each role once at most
    rows: Array<Record<string, string | number>>; // money cells in integer minor units
  };
  issuer?: {
    name: string;
    email?: string;
    phone?: string;
    address?: string;
    identifiers?: Record<string, string>; // e.g. { 'au:abn': '51824753556' }
  };
  recipient?: { name: string }; // since 1.2: who the document is for, as the sender names them
  paymentLink?: {
    linkText: string;
    url: string;
  };
  description?: BTPNote; // a note with a format since 1.2; a plain string as in 1.1
  discount?: BTPDiscount; // 1.2: a discount on the whole invoice, before tax
  attachments?: BTPAttachment[];
  references?: BTPDocReference[];
  template?: BTPTemplate; // 1.1.0 only: refused in a 1.2.0 artifact
  boundView?: BTPBoundView; // since 1.2
  metadata?: Record<string, unknown>;
}
```

### BTPNote

A person's note. Since 1.2 it says how it is written, as a letter's body does; a plain string, as in 1.1, is read as `text`. In a `1.2.0` artifact its content is at most 5,000 characters.

```ts
type BTPNote = string | { format: 'text' | 'markdown'; content: string };
```

### BTPDiscount

Since 1.2. A discount on a whole invoice or receipt, before tax: an amount in minor units of its currency, or whole basis points from 1 to 10,000.

```ts
type BTPDiscount = { amount: number } | { percent: number };
```

### BTPLineRole

Since 1.2. What a line-item column holds, so a [BoundView](../protocol/specifications/boundview/overview.md) knows which cells are key facts.

```ts
type BTPLineRole = 'description' | 'quantity' | 'unitPrice' | 'discount' | 'tax' | 'lineTotal';
```

### BTPTemplate

`1.1.0` only. A template by name, with free data: `{ name, data }`, the 1.1 form. In a `1.1.0` invoice or receipt it is read as 1.1 reads it, and a receiver draws nothing from it. In a `1.2.0` artifact it is refused with `template is 1.1.0 only; in 1.2.0 a document's look is its boundView`: there, a document's look is its optional [BoundView](#btpboundview). A letter or a payslip has none in any version.

```ts
type BTPTemplate = { name: string; data: Record<string, unknown> };
```

### BTPBoundView

Since 1.2, in a `1.2.0` artifact: a document's BoundView, carried in its `boundView` field. What you see is what was signed: a signed canvas captured from the sender's preview, signed with the document and checked by the receiver (`checkBoundView`). Specified on [BoundView](../protocol/specifications/boundview/overview.md), with every field on its subpages. The types, schema and checks are also in the browser-safe `@btps/sdk/boundview`; the `@btps/boundview` package captures and draws a BoundView ([Using BoundView](../protocol/specifications/boundview/using.md)).

```ts
interface BTPBoundView {
  format: 1;
  page: { width: number; height: number; background?: string; breaks?: number[] };
  fonts?: Record<string, BTPBoundViewFont>; // glyph outlines, never a font file
  images?: Record<string, BTPBoundViewImage>; // pixels, never an image file
  elements: BTPBoundViewElement[]; // drawn in order
}

interface BTPBoundViewFont {
  unitsPerEm: number;
  ascent: number;
  descent: number;
  glyphs?: Record<string, { advance: number; path?: string }>; // one character to its outline; absent only when the font is just a fallback, named only by labels
  kerning?: Record<string, number>; // a pair of characters to an adjustment
  fallback?: Array<
    'arimo' | 'tinos' | 'cousine' | 'carlito' | 'caladea' | 'sans-serif' | 'serif' | 'monospace'
  >; // up to 4, tried in order: the first one the receiver holds. For labels only, never a bound value
}

interface BTPBoundViewImage {
  width: number;
  height: number;
  encoding: 'rgba8-deflate';
  data: string; // base64 of RFC 1950 deflate of width × height × 4 bytes
}

type BTPBoundViewElement =
  | {
      type: 'rect';
      x: number;
      y: number;
      width: number;
      height: number;
      radius?: number | number[];
      fill?: BTPPaint;
      stroke?: BTPPaint;
      strokeWidth?: number;
      opacity?: number;
    }
  | {
      type: 'line';
      from: [number, number];
      to: [number, number];
      stroke: BTPPaint;
      strokeWidth: number;
      dash?: [number, number];
      opacity?: number;
    }
  | {
      type: 'path';
      d: string;
      fill?: BTPPaint;
      stroke?: BTPPaint;
      strokeWidth?: number;
      opacity?: number;
      fillRule?: 'nonzero' | 'evenodd';
    }
  | {
      type: 'image';
      image: string;
      x: number;
      y: number;
      width: number;
      height: number;
      radius?: number | number[];
      opacity?: number;
    }
  | ({ type: 'text'; bind: BTPBinding } & BTPTextBox)
  | ({ type: 'label'; text: string } & BTPTextBox)
  | {
      type: 'signature';
      x: number;
      y: number;
      width: number;
      height: number;
      colour: string /* #rrggbb */;
    };

interface BTPTextBox {
  x: number;
  y: number; // the baseline
  width: number;
  align: 'start' | 'centre' | 'end';
  font: string;
  size: number;
  colour: string; // #rrggbb
  letterSpacing?: number;
  transform?: 'uppercase' | 'lowercase';
}

interface BTPBinding {
  field: string; // a signed field's path, e.g. 'totalAmount' or 'lineItems.rows.0.Amount'
  format?: BTPBindingFormat;
  range?: [number, number]; // a part of the value as its format writes it, in code points
}
```

`BTPPaint` is a colour (`#rrggbb` or `#rrggbbaa`) or a linear or radial gradient of 2 to 8 stops; `BTPBindingFormat` is a money, date, percent or groups format. Both are on [Canvas](../protocol/specifications/boundview/canvas.md#colours-and-paints) and [Bindings and formats](../protocol/specifications/boundview/bindings.md#formats).

### BTPBoundViewResult

Since 1.2. Whether a document's BoundView may be shown, as the SDK's check finds it: given by `decryptVerify` (`BTPCryptoResponse.boundView`), to a server's transporter handler as its second argument, and to `forwardTo` as `data.boundView`. `checkBoundView(document, boundView)` returns it, and `writtenValue(value, bind)` gives the exact string a binding draws; both are exported from `@btps/sdk/server`, `@btps/sdk/client` and the browser-safe `@btps/sdk/boundview`, with these types. See [Checks](../protocol/specifications/boundview/checks.md#the-result).

```ts
type BTPBoundViewResult = { show: true } | { show: false; problems: BTPBoundViewProblem[] };

interface BTPBoundViewProblem {
  check: 'wellFormed' | 'keyFacts' | 'shownInFull' | 'notHidden';
  message: string;
  element?: number; // the element's index in elements
  field?: string; // the key fact it is about; absent when the key facts check is over its work budget
}
```

### BTPSignatory

Since 1.2. A letter's or an agreement's sign-off, signed with it: drawn by a BoundView's `signature` element and shown by a receiver without one. Decoration, never proof of agreement.

```ts
interface BTPSignatory {
  name: string; // 1 to 200 characters, plain text (BTPS_FIELD_LIMITS.signature.text)
  title?: string; // 1 to 200 characters, plain text (BTPS_FIELD_LIMITS.signature.text)
  visualSignature?: BTPVisualSignature; // typed, or drawn on a 1000 by 300 canvas
}
```

### BTPReceiptDoc

Proof of a payment: the invoice without what asks for payment, plus `payment`. It is partial when `payment.amount` is less than `totalAmount`.

```ts
interface BTPReceiptDoc
  extends Omit<BTPInvoiceDoc, 'type' | 'dueAt' | 'paymentLink' | 'lineItems'> {
  type: 'receipt';
  lineItems?: BTPInvoiceDoc['lineItems'];
  payment: {
    amount: BTPInvoiceDoc['totalAmount']; // more than zero
    paidAt: string; // ISO format
    method?: string; // card | bank_transfer | cash | a prefixed code
    reference?: string;
  };
}
```

### BTPLifecycleEvent

A lifecycle event: what a `BTPS_EVENT` carries. Its `id` is the carrying artifact's `id`; replies name the event they answer in `inReplyTo` (see the Transporter Artifact specification, Lifecycle Event). Shown here as one interface; the SDK types it as a union by `eventType`, so each event type has exactly its own fields.

```ts
interface BTPLifecycleEvent {
  type: 'lifecycle_event';
  id: string; // a random UUID, the carrying artifact's id
  occurredAt: string; // ISO format
  document: { from: string; id: string; sha256: string }; // the invoice it is about
  eventType:
    | 'paid'
    | 'partially_paid'
    | 'disputed'
    | 'refund_requested'
    | 'refund'
    | 'response'
    | 'withdrawn'; // withdrawn: since 1.2
  amount?: { amount: number; currency: CurrencyCode }; // partially_paid, refund: minor units, more than zero
  reason?: string; // disputed: rejected | amount_wrong | not_as_agreed | a prefixed code
  decision?: 'accepted' | 'rejected'; // response
  inReplyTo?: string; // refund, response: the id of the event answered; withdrawn: the proposal taken back
  follows?: string; // 1.2, on a proposal sent again: the id of the withdrawn it follows
  remainingDueDate?: string; // an accepted response to a partially_paid
  message?: BTPNote; // free text for the other party; a note with a format since 1.2
}
```

### BTPEventFacts

Since 1.2. What a platform holds of a lifecycle event between two parties, as the `getEvent` it gives `eventChainCheck` answers it.

```ts
type BTPEventFacts = {
  eventType: string;
  from: string; // who sent it
  state: 'open' | 'answered' | 'withdrawn'; // a proposal is open until answered or withdrawn
  document: { from: string; id: string }; // the invoice it is about: its issuer and id
};
```

---

## Client Event Types

### BTPSRetryInfo

Information about retry attempts.

```ts
interface BTPSRetryInfo {
  willRetry: boolean;
  retriesLeft: number;
  attempt: number;
}
```

### TypedEventEmitter

Typed event emitter for client events.

```ts
type TypedEventEmitter<T = BtpsClientEvents> = {
  on<K extends keyof T>(event: K, listener: T[K]): void;
  off<K extends keyof T>(event: K, listener: T[K]): void;
};
```

---

## Authentication Events, Stores and Keys

### BtpsAuthenticationEvents

Since 1.2: what `auth.on(…)` tells its listeners.

```ts
type BtpsAuthenticationEvents = {
  keyRotated: (info: BTPKeyRotatedInfo) => void;
  refreshTokenReused: (info: BTPRefreshTokenReusedInfo) => void; // the device was revoked
};

interface BTPKeyRotatedInfo {
  agentId: string;
  identity: string;
  previousFingerprint: string;
  fingerprint: string;
  at: string; // ISO 8601
}

interface BTPRefreshTokenReusedInfo {
  agentId: string;
  identity: string;
  fingerprint?: string; // the revoked device's key, when its record was found
  at: string; // ISO 8601
}
```

### BTPsTokenDocument

Stored refresh token information.

```ts
interface BTPsTokenDocument {
  token: string;
  agentId: string;
  userIdentity: string;
  createdAt: string;
  expiresAt: string;
  decryptBy: string; // Identity to decrypt by when decrypting the document
  metadata?: Record<string, unknown>;
  successor?: BTPSealedSuccessor; // since 1.2, a consumed refresh token only: its sealed answer
  consumedAt?: string; // since 1.2, a consumed refresh token only: when consume took it
}

// Since 1.2: a refresh's answer, sealed under the old token (AES-256-GCM, key by HKDF-SHA256)
interface BTPSealedSuccessor {
  at: string; // when the old token was rotated: the grace window runs from here
  iv: string; // base64
  ciphertext: string; // base64
  tag: string; // base64
}
```

### AuthSession

Authentication session with key information.

```ts
type AuthSession = BTPsTokenDocument & {
  publicKeyFingerprint: string;
  refreshToken: string;
};
```

### TokenStore

Refresh token store interface.

```ts
interface TokenStore<T extends BTPsTokenDocument = BTPsTokenDocument> {
  store(
    token: string,
    agentId: string | null,
    userIdentity: string,
    expiryMs: number,
    decryptBy: string, // Identity to decrypt by when decrypting the document
    metadata?: Record<string, unknown>,
  ): Promise<void>;
  get(agentId: string, token: string): Promise<T | undefined>;
  remove(agentId: string, token: string): Promise<void>;
  consume(agentId: string, token: string): Promise<T | undefined>; // read and remove in one atomic step
  isConsumed?(agentId: string, token: string): Promise<T | undefined>; // since 1.2, optional
  markSuccessor?(agentId: string, token: string, successor: BTPSealedSuccessor): Promise<void>; // since 1.2, optional
  cleanup(): Promise<void>;
}
```

`isConsumed` (since 1.2) returns a token `consume` took, as it was, with `consumedAt`, when it was taken, until it would have expired; storing the token again clears it. A second use before the first refresh has an answer, inside `refreshGraceMs`, is told to try again, not taken for theft. With it, a refresh token used a second time revokes the device and fires `refreshTokenReused`. Without it, a second use is refused as in 1.1.

`markSuccessor` (since 1.2) keeps a consumed token's sealed answer on its mark, so `isConsumed` returns it as `successor`. With it, a refresh retried inside `refreshGraceMs` gets the same answer; without it, the window is off. A persistent store should keep only a hash of each token, never its value.

### AuthSessionStore

Authentication session store interface.

```ts
interface AuthSessionStore {
  store(session: AuthSession): Promise<void>;
  getByAgentId(agentId: string): Promise<AuthSession | undefined>;
  getByIdentity(identity: string): Promise<AuthSession | undefined>;
  remove(agentId: string): Promise<void>;
  cleanup(): Promise<void>;
  getAll(): Promise<AuthSession[]>;
}
```

### RefreshTokenValidationResult

The shape of an inline parameter or return type, named here for reference; it is not an exported name.

Result of refresh token validation.

```ts
type RefreshTokenValidationResult =
  | {
      isValid: false;
      error?: Error;
    }
  | {
      isValid: true;
      agentId: string;
      userIdentity: string;
    };
```

### ReissueRefreshTokenOptions

The shape of an inline parameter or return type, named here for reference; it is not an exported name.

Options for reissuing refresh tokens.

```ts
type ReissueRefreshTokenOptions = Omit<CreateAgentOptions, 'userIdentity' | 'publicKey'> & {
  publicKey?: string;
  decryptBy: string; // Identity to decrypt by when decrypting the document
};
```

### ReissueRefreshTokenResult

The shape of an inline parameter or return type, named here for reference; it is not an exported name.

Result of refresh token reissuance.

```ts
interface ReissueRefreshTokenResult {
  data?: BTPAuthResDoc;
  error?: BTPErrorException;
}
```

### PemKeys

PEM-encoded key pair.

```ts
interface PemKeys {
  publicKey: string;
  privateKey: string;
}
```

### Signer

Signs for an identity while its private key stays elsewhere: a KMS, an HSM or the user's device. `PemSigner` is the built-in implementation for a PEM key pair (`new PemSigner({ publicKey, privateKey })`). See [Keys Held Elsewhere](../protocol/security/keyManagement.md#keys-held-elsewhere-signer-and-decrypter).

```ts
interface Signer {
  readonly algorithm: 'RSASSA_PKCS1_V1_5_SHA_256';
  sign(data: Uint8Array): Promise<Uint8Array>; // the raw signature over data
  signDigest?(digest: Uint8Array): Promise<Uint8Array>; // since 1.2, optional: the same signature, from the data's SHA-256 digest
  getPublicKey(): Promise<{ publicKey: string; fingerprint: string }>; // SPKI PEM
}
```

`signDigest` (since 1.2, optional) signs the SHA-256 `digest` of what is signed, giving the same signature `sign` gives over the data itself. `signBtpPayloadStreamWithSigner` needs it, because it never holds what it signs whole. A KMS signs a digest with `MessageType: 'DIGEST'`. `PemSigner` has it: PKCS#1 v1.5 over the SHA-256 DigestInfo. A `Signer` without it works everywhere else, as before.

### Decrypter

Decrypts a document for an identity while its private key stays elsewhere. `PemDecrypter` is the built-in implementation for a PEM private key (`new PemDecrypter({ privateKey })`). An implementation must refuse an `authTag` that is not exactly 16 bytes.

```ts
interface Decrypter {
  readonly algorithm: 'aes-256-gcm';
  decrypt(request: DecryptRequest): Promise<Uint8Array>; // the plaintext
  unwrapKey?(encryptedKey: Uint8Array): Promise<Uint8Array>; // since 1.2, optional: the AES key itself
}

interface DecryptRequest {
  encryptedKey: Uint8Array; // the RSA-OAEP-wrapped AES-256 key
  iv: Uint8Array;
  ciphertext: Uint8Array;
  authTag: Uint8Array; // exactly 16 bytes
  additionalData?: Uint8Array;
}
```

`unwrapKey` (since 1.2, optional) returns the RSA-OAEP-unwrapped AES key itself, so a provider can wrap it again to one of its user's devices (`wrapForAgent`). `PemDecrypter` has it. A KMS decrypter makes the same call inside `decrypt`. `decryptBtpPayloadStreamWithDecrypter` needs it too: it has only the content key unwrapped through the `Decrypter`, and does the AES-GCM step locally.

### BtpsKeyResolver

Since 1.2. Finds the public keys BTPS checks and encrypts with, so a provider can put its own cache in front of every lookup. BTPS itself caches nothing. It is the `keyResolver` option of `BtpsServer`, `BtpsClient` (and so `BtpsAgent` and `BtpsTransporter`) and `BtpsDelegator`, and of `signEncrypt`'s `lookup`. It only finds keys: every signature, time window and delegation rule stays inside BTPS, so a resolver cannot loosen any of them.

```ts
type BTPKeyUse = 'verify' | 'encrypt';

interface BtpsKeyResolver {
  resolvePublicKey(identity: string, selector: string, use: BTPKeyUse): Promise<string | undefined>; // a PEM key
  resolveKeyChain?(identity: string): Promise<BTPKeyChainLookup>; // optional: the identity's key chain, from its host
}
```

- `verify`: a signature key (a sender's, a delegator's, an attestor's, the signer of an answer), at the selector the signature names. Without a resolver, `BtpsServer` and `BtpsAgent.openResult` find it as `createDefaultKeyResolver({ from })` does: in DNS, then from the identity's host. Elsewhere (a client checking a signed answer, `verifyTransporterSignature`, `BtpsDelegator`, an online evidence check), it is looked up in DNS only.
- `encrypt`: a receiver's key. Without a resolver it is looked up in DNS, then from the receiver's host. With one, the resolver is asked in place of DNS, and the host is still asked when it has no key.
- `_btps.host` records are not keys and stay outside the resolver. A local caching DNS resolver covers them.

`createDefaultKeyResolver({ from?, btpMtsOptions? })` (`@btps/sdk/crypto`) is the lookup BTPS does without one, to wrap. `from` is the asker's own identity, and `btpMtsOptions` the TLS options for the connection to a host.

| Given `from`?    | `verify` and `encrypt`                                                                                                                                                                       |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| yes              | DNS first, then, only when DNS has no record for the key, the identity's host, in an answer its domain's operator signed. For `verify`, only the host's key at the signature's selector is taken |
| no               | DNS only                                                                                                                                                                                     |

A DNS failure other than "no such record" never leads to asking the host. A domain's operator's key is found in DNS only: no host vouches for it ([Finding a signature key](../protocol/specifications/key-rotation.md#finding-a-signature-key)).

A cache in front of the default lookup, for a server. Given `from`, signature keys not in DNS are still found through their hosts:

```ts
import { createDefaultKeyResolver, type BtpsKeyResolver } from '@btps/sdk/crypto';

const lookup = createDefaultKeyResolver({ from: 'admin$saas.example' }); // your server's own identity
const keys = new Map<string, { pem: string; until: number }>();
const keyResolver: BtpsKeyResolver = {
  async resolvePublicKey(identity, selector, use) {
    const name = `${use}:${identity.toLowerCase()}:${selector}`;
    const held = keys.get(name);
    if (held && held.until > Date.now()) return held.pem;
    const pem = await lookup.resolvePublicKey(identity, selector, use);
    // A miss is not kept: a key published a moment later is found on the next lookup.
    if (pem) keys.set(name, { pem, until: Date.now() + 5 * 60_000 }); // as long as the provider chooses
    return pem;
  },
};
```

- **Keys outlive rotations.** A cached key outlives a rotation by up to the time it is kept, so keep it no longer than a sender's key is expected to stay published after it rotates.
- **Don't cache a miss for long, or at all.** Otherwise a key published after the lookup stays "not found" for as long as the miss is kept.
- **Without `from`, signature keys are DNS's alone.** A server given a resolver asks it in place of its own lookup. A resolver that wraps `createDefaultKeyResolver()` without `from` finds no signature key that is not in DNS, and a signature by a hosted identity is refused (`BTP_ERROR_RESOLVE_PUBKEY`).
- **A chain is kept no longer than its answer says.** A resolver with `resolveKeyChain` that caches keeps each chain no longer than its answer's `maxCacheSeconds`, its owner's host's say: 300 when the answer has none, never over 3600. It may keep it less. `createDefaultKeyResolver({ from })` does this, keeps none when it is 0, and keeps a "no chain to be had" answer for 300 seconds.
- **With `from`, a miss to encrypt to asks the host twice.** On a client, wrapping `createDefaultKeyResolver({ from })` makes the resolver ask the receiver's host itself, and then BTPS asks it again when the resolver returns nothing. A receiver whose key is in neither place is then asked twice.

### BTPSigningKey and BTPDecryptionKey

A key as the SDK takes it: a PEM key, or a key held elsewhere.

```ts
type BTPSigningKey = PemKeys | Signer;
type BTPDecryptionKey = string | Decrypter; // a PEM private key, or a Decrypter
```

### BTPPayloadPieces

Since 1.2. An encrypted payload, or a document to encrypt, a piece at a time, so neither is ever held whole. `decryptBtpPayloadStream`, `decryptBtpPayloadStreamWithDecrypter`, `signBtpPayloadStream`, `signBtpPayloadStreamWithSigner` and `verifySignatureStream` take the base64 payload as `BTPPayloadPieces<string>`. `encryptBtpPayloadStream` takes the document's JSON text as `BTPPayloadPieces<string | Uint8Array>`. An array, a generator and a Node readable stream all fit; a stream that gives a payload needs an encoding set (`{ encoding: 'utf8' }`), so that it gives text, not bytes. See [Large payloads, a piece at a time](../protocol/security/decryption.md#large-payloads-a-piece-at-a-time).

```ts
type BTPPayloadPieces<T> = AsyncIterable<T> | Iterable<T>;
```

### BTPDecryptStreamOptions

Since 1.2. How `decryptBtpPayloadStream` and `decryptBtpPayloadStreamWithDecrypter` decrypt. See [Holding the plaintext to strict JSON](../protocol/security/decryption.md#holding-the-plaintext-to-strict-json).

```ts
type BTPDecryptStreamOptions = {
  strictJson?: boolean;
};
```

| Field        | Type      | Required | What it says                                                                                                                                                                                                                                                                                                                                                     |
| ------------ | --------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `strictJson` | `boolean` | No       | Hold the plaintext to the strict JSON `decryptBtpPayload` holds it to, as it is read: JSON, with no member named twice in any object. Plaintext that is not throws `BTP_ERROR_CANONICAL_JSON`, only once the payload is read to its end and proven. Stricter in two ways: a raw control character inside a string, and nesting deeper than 1024, are refused too |

### BTPDocumentCheckOptions and BTPDocumentEnvelope

Since 1.2. What `checkDecryptedDocument` and `checkDocumentToSend` take beside the document. See [checkDecryptedDocument / checkDocumentToSend](./apiReference.md#checkdecrypteddocument--checkdocumenttosend).

```ts
type BTPDocumentCheckOptions = {
  boundView?: 'whereDrawn';
  maxAttachments?: BTPAttachmentLimits; // since 1.2
};

type BTPDocumentEnvelope = Record<string, unknown> & {
  type?: string;
  version?: string;
  documentType?: string;
};
```

| Field                                    | Type                  | Required | What it says                                                                                                                                                                                                                          |
| ---------------------------------------- | --------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BTPDocumentCheckOptions.boundView`      | `'whereDrawn'`        | No       | Do not check the document's BoundView here. Only when the BoundView is drawn with `@btps/boundview`'s `renderBoundView`, which checks it before it draws and draws none that fails. Left out, the BoundView is checked here           |
| `BTPDocumentCheckOptions.maxAttachments` | `BTPAttachmentLimits` | No       | Since 1.2. How many attachments a `1.2.0` document may carry: what this provider takes (`checkDecryptedDocument`, 20 to 1000) or sends (`checkDocumentToSend`, 0 to 1000). 20 of each when not given. Past it: `BTP_ERROR_VALIDATION` |
| `BTPDocumentEnvelope.type`               | `string`              | No       | The artifact's type, such as `'BTPS_DOC'`: which schema checks the document                                                                                                                                                           |
| `BTPDocumentEnvelope.version`            | `string`              | No       | The artifact's version: under which version the schema checks the document                                                                                                                                                            |
| `BTPDocumentEnvelope.documentType`       | `string`              | No       | The type the envelope names. The document must be that type (`BTP_ERROR_DOCUMENT_TYPE_MISMATCH`)                                                                                                                                      |
| `BTPDocumentEnvelope` (other fields)     | `unknown`             | No       | The rest of the artifact as it arrived, which some rules compare the document with: `id`, `from` and `to` for an event, and `given`, `granted` and `details` for a trust request, a trust answer and a details response               |

### BTPAttachmentLimits and BTPAttachingDocumentType

Since 1.2. How many attachments a provider takes or sends in a `1.2.0` document: one number for every type, or one for each type, the rest at 20. Exported from `@btps/sdk/server` and `@btps/sdk/crypto`. See [Attachments](../protocol/specifications/limits.md#attachments).

```ts
type BTPAttachingDocumentType = 'invoice' | 'receipt' | 'payslip' | 'letter' | 'agreement';

type BTPAttachmentLimits = number | Partial<Record<BTPAttachingDocumentType, number>>;
```

| Where it is given                                                          | Side    | Range      | Default    |
| -------------------------------------------------------------------------- | ------- | ---------- | ---------- |
| `BtpsServerOptions.maxAttachments`                                         | receive | 20 to 1000 | 20 of each |
| `decryptVerify`'s `options.maxAttachments`, `checkDecryptedDocument`'s     | receive | 20 to 1000 | 20 of each |
| `BTPCryptoOptions.maxAttachments` (`signEncrypt`), `checkDocumentToSend`'s | send    | 0 to 1000  | 20 of each |

Whole numbers only. A value that is not whole logs a warning and 20 is used; one above 1000 logs a warning and 1000 is used. To receive, one below 20 logs a warning and 20 is used: every receiver takes at least 20. An agreement's `acceptance.terms` are its attachments, so they are held to the same number.

### ParsedIdentity

Parsed BTPS identity components.

```ts
type ParsedIdentity = {
  accountName: string;
  domainName: string;
};
```

---

## Delegation Context

### OnBehalfOfOptions

The shape of an inline parameter or return type, named here for reference; it is not an exported name.

Options for custom domain delegations.

```ts
interface OnBehalfOfOptions {
  identity: string;
  keyPair: BTPSigningKey; // the user's PEM key pair, or a Signer holding the user's key
}
```

---

## Trust Store Types

### BTPTrustStatus

Possible trust record statuses.

```ts
type BTPTrustStatus = 'accepted' | 'rejected' | 'revoked' | 'pending' | 'blocked';
```

### BTPTrustDecisionType

Trust decision types (excludes 'pending').

```ts
type BTPTrustDecisionType = Exclude<BTPTrustStatus, 'pending'>;
```

### BTPEncryptionType

Privacy/encryption types for trust records.

```ts
type BTPEncryptionType = 'unencrypted' | 'encrypted' | 'mixed';
```

### KeyHistory

History record for public key usage.

```ts
interface KeyHistory {
  fingerprint: string;
  firstSeen: string; // when the key came into use
  lastSeen: string; // when it was retired
}
```

Since 1.2, `firstSeen` is when the retired key came into use: when the key before it was retired, or when the device registered. Before 1.2 it was the time of the key's last refresh.

### BTPTrustRecord

Trust record structure.

```ts
interface BTPTrustRecord {
  id: string;
  senderId: string;
  receiverId: string;
  status: BTPTrustStatus;
  createdAt: string;
  decidedBy: string;
  decidedAt: string;
  expiresAt?: string;
  publicKeyBase64: string;
  publicKeyFingerprint: string;
  keyHistory: KeyHistory[];
  privacyType: BTPEncryptionType;
  retryAfterDate?: string;
  metadata?: Record<string, unknown>;
  permissions?: BTPTrustRecordPermissions; // since 1.2: written by the platform; without it, a 1.1 trust
  requestId?: string; // since 1.2: the id of the trust request it came from; a provider MUST write it on every trust between two identities (a device's record has none)
}

// Since 1.2: written by the platform, never the BTPS server, which only reads them
interface BTPTrustRecordPermissions {
  requested: BTPTrustPermissions; // what the request asked for
  granted: BTPPermissionName[]; // what the answer granted
  detailsHeld: BTPDetailPermission[]; // the other side's details this side holds
  detailsShared: BTPDetailPermission[]; // this side's details the other side holds
  pendingChange?: { requested: BTPTrustPermissions; requestedAt: string }; // a change, until answered
}
```

### BTPTrustReqDoc

Trust request document structure.

```ts
interface BTPTrustReqDoc {
  id: string;
  name: string;
  email: string;
  reason: string;
  phone: string;
  address?: string;
  logoUrl?: string;
  displayName?: string;
  websiteUrl?: string;
  message?: BTPNote; // a note with a format since 1.2
  expiresAt?: string;
  privacyType?: BTPEncryptionType;
  own?: BTPDetailValues; // since 1.2: the values of given details 1.1 has no field for; encrypted
  verification?: BTPVerification; // since 1.2: a provider's signed statement of what it checked; encrypted
}

// Since 1.2: see Verification on the Transporter Artifact page
interface BTPVerification {
  verifiedBy: string;
  claims: { entityType?: 'person' | 'organisation' } & BTPDetailValues;
  verifiedAt: string;
  expiresAt: string;
  selector: string;
  signature: BTPSignature;
}

interface BTPVerificationFacts {
  signatureValid: boolean;
  expired: boolean;
  verifierServesSender: boolean;
  verifierIsOperator: boolean;
}

// Since 1.2: see Agreement on the Transporter Artifact page
type BTPAgreementRef = { originator: string; id: string; contentSha256: string };

// Since 1.2, one entry of an agreement's acceptance.signers has no exported name of its own:
// BTPAgreementDoc['acceptance']['signers'][number] is { address: string; name?: string; email?: string }.
// name: the signer's legal name, plain text, 1 to 200 (signature.text, as a signatory's name). email: RFC 5321, lower case, at most 254;
// an entry with an email is an email signer's, whose statement carries its name.

type BTPAgreementStatement = {
  agreement: BTPAgreementRef;
  terms: string[];
  signer: string;
  artifactId: string; // the artifact that first delivers it (a device's: its delegated artifact)
  decision: 'accepted' | 'declined';
  signedAt: string;
  previous?: string; // in a sequential agreement: the cosignatureSha256 of the cosignature before it
  name?: string; // since 1.2: the signer's own legal name, plain text, 1 to 200; required of an email signer
  visualSignature?: BTPVisualSignature; // on an acceptance only
  consent?: BTPElectronicConsent; // on an acceptance only
  viewedAt?: string; // when the signer first viewed the agreement, no later than signedAt
  viewedFrom?: BTPSigningContext; // where it viewed from, only with viewedAt
  signedFrom?: BTPSigningContext; // where it answered from
};

// The signer's own signature, typed or drawn on a 1000 by 300 canvas, as a letter's is
type BTPVisualSignature = { type: 'typed'; text: string } | { type: 'drawn'; strokes: number[][] };

// The signer's consent to sign electronically: disclosureSha256 is the SHA-256 of the disclosure
// its platform showed it, in its own words; at is when it agreed, no later than signedAt
type BTPElectronicConsent = { electronic: true; disclosureSha256: string; at: string };

// Where a signer viewed or answered from, as its platform saw it, not proof: the request's IP
// address (IPv4 or IPv6), its user agent (printable ASCII, at most 256 characters) and its device.
// At least one of the three.
type BTPSigningContext = { ip?: string; userAgent?: string; device?: BTPSigningDevice };

// The device a signer was on, as its platform could tell. Each field printable ASCII of at most
// 100 characters (id, 128); at least one. id is the platform's own identifier for a device it
// registered, such as an app installation, not a fingerprint.
type BTPSigningDevice = {
  os?: string;
  osVersion?: string;
  model?: string;
  browser?: string;
  browserVersion?: string;
  app?: string;
  appVersion?: string;
  id?: string;
};

// Since 1.2: a signer's statement as a BTPS_EVENT carries it, outside its encrypted document.
// The statement (RFC 8785 of { statement, padding }) is encrypted once to every recipient, and the
// signer signs the rest over that ciphertext: every BTPS server checks it on receipt (cosignaturesProblem).
// See Cosignatures on the Transporter Artifact page.
type BTPCosignature = {
  ref: BTPAgreementRef; // the agreement it answers
  signer: string;
  artifactId: string; // the artifact that first delivers it
  previous?: string; // the cosignatureSha256 of the cosignature before it
  statementSha256: string; // the SHA-256 of the encrypted statement's exact text
  recipients: BTPCosignatureRecipient[]; // the originator and every signer
  encryption: { algorithm: 'aes-256-gcm'; iv: string; authTag: string };
  ciphertext: string; // base64, at most 262,144 characters
  signature: BTPSignature; // over all of it but signature and delegatedArtifact
} & (
  | { selector: string; delegatedArtifact?: never } // signed by the signer's identity key
  | { delegatedArtifact: BTPTransporterArtifact & { delegation: BTPDelegation }; selector?: never } // a device's, as forwarded
  | { selector?: never; delegatedArtifact?: never } // a device's, in the delegated artifact that first delivers it
);

// Since 1.2: an RFC 3161 TimeStampToken, base64 (at most 16,384 characters), over a cosignature's
// cosignatureSha256. It travels beside the cosignature, in the artifact's timestamps, and is kept beside
// it in an evidence bundle. Every BTPS server checks it on receipt (cosignatureTimestampsProblem).
type BTPCosignatureTimestamp = { cosignatureSha256: string; token: string };

// One party a cosignature's statement is encrypted to
type BTPCosignatureRecipient = {
  identity: string;
  fingerprint: string; // the SHA-256 fingerprint of the key it is wrapped to
  wrappedKey: string; // the content key, RSA-OAEP-wrapped to that key, base64
};

// cosignaturesProblem's key lookup: the public key (PEM) of identity at selector whose fingerprint is fingerprint.
// forwarded: an earlier artifact first delivered the cosignature, so take its key by its history
type BTPCosignatureKeyOf = (
  identity: string,
  selector: string,
  fingerprint: string,
  forwarded: boolean,
) => Promise<string | undefined>;

// A public key by identity and selector: from DNS, a store, or an evidence bundle
type BTPKeyOf = (identity: string, selector: string) => string | undefined;

// An agreement's signers, how they answer, and the answers its originator's platform has taken,
// each by its cosignatureSha256
type BTPAgreementAnswers = {
  signers: string[];
  signingOrder: 'any' | 'sequential';
  answered: { signer: string; decision: 'accepted' | 'declined'; sha256: string }[];
};

// What a BTPS_EVENT carries for an agreement: an answer, or its originator's forward.
// Its statements are not in it: they travel as the artifact's cosignatures.
type BTPAgreementEvent = {
  type: 'agreement_event';
  id: string;
  occurredAt: string;
  agreement: BTPAgreementRef;
} & (
  | { eventType: 'accepted' }
  | { eventType: 'declined'; message?: BTPNote }
  | { eventType: 'agreement_progress' | 'agreement_complete' }
);

// Since 1.2: see The evidence bundle on the Transporter Artifact page
type BTPEvidenceBundle = {
  format: 'btps-evidence/1';
  originator: string;
  agreement: BTPAgreementDoc;
  cosignatures: BTPCosignature[]; // as they travelled, in order
  statements: string[]; // statements[i] is cosignatures[i]'s opened statement, as the exact text it signed
  keys: { identity: string; selector: string; publicKey: string; fingerprint: string }[];
  timestamps?: BTPCosignatureTimestamp[]; // the RFC 3161 tokens the cosignatures travelled with, one each
  keyChains?: BTPEvidenceKeyChain[];
  arrivals?: BTPEvidenceArrival[];
};

// What verifyEvidenceBundle reports: facts, never a verdict
type BTPEvidenceFacts = {
  contentSha256: string;
  originatorSignatureValid: boolean;
  originatorKey: BTPEvidenceKey; // the key it was checked with, from the bundle
  originatorKeyChain?: BTPEvidenceKeyChainFacts; // that key against the originator's chain, when the bundle has one
  keysConfirmedOnline: boolean; // false unless checked online: then true when every signing key is confirmed
  termsAttached: boolean;
  statements: {
    signatureValid: boolean; // its cosignature is signed by its signer's key, or a device its delegation vouches for
    keyKind: 'identity' | 'device';
    delegatedBy?: string; // a device's delegator
    attestedBy?: string; // and its attestor, if any
    statementMatches: boolean; // its text is exactly the one its cosignature signed
    signer: string;
    name?: string; // since 1.2: the signer's legal name, from its entry in the agreement
    email?: string; // since 1.2: the signer's email, from its entry: an email signer only
    signedName?: string; // since 1.2: the name it gave in its own opened statement
    nameGiven?: boolean; // since 1.2, an email signer only: its statement carries its own name
    decision?: 'accepted' | 'declined'; // absent when its text is not the one signed
    key: BTPEvidenceKey; // the signer's identity key, or its device's key
    delegationKey?: BTPEvidenceKey; // for a device: the key its delegation was checked with
    agreementMatches: boolean;
    termsMatch: boolean; // false when its text is not the one signed
    withinDeadline: boolean; // false when its text is not the one signed
    inOrder: boolean;
    timestamp?: BTPTimestampFacts; // when the bundle has a token for it
    arrival?: { at: string; receivedBy: string; signatureValid: boolean };
    keyChain?: BTPEvidenceKeyChainFacts;
  }[];
  complete: boolean; // every fact holds against the bundle's own keys, every signer accepted, once, and every email signer named itself; never a timestamp
};

// A key a signature was checked with, as the bundle holds it; no fingerprint when it has no usable key
type BTPEvidenceKey = { identity: string; selector?: string; fingerprint?: string };

// What an RFC 3161 token shows about its statement
type BTPTimestampFacts = {
  imprintMatches: boolean; // its imprint is the statement's cosignatureSha256
  signatureValid: boolean;
  time?: string;
  authority?: string;
  timestampingKeyUsage?: boolean; // its certificate's one usage is timeStamping, critical (RFC 3161 §2.3)
  trusted?: boolean; // only when trusted roots are given; needs timestampingKeyUsage
};

// Since 1.2: detail values by permission name, e.g. { "detail:dob": "1990-04-21" }
type BTPDetailValues = {
  'detail:legalName'?: string;
  'detail:profile'?: {
    displayName: string;
    logo?: { sha256: string; source: string };
    website?: string;
  };
  'detail:email'?: string;
  'detail:phone'?: string;
  'detail:address'?: string;
  'detail:taxNo'?: { number: string; country: string }; // country: ISO 3166-1 alpha-2
  'detail:dob'?: string; // YYYY-MM-DD
  'detail:registrationNumber'?: { number: string; country: string };
};
```

### BTPTrustResDoc

Trust response document structure.

```ts
interface BTPTrustResDoc {
  id: string;
  decision: BTPTrustDecisionType;
  decidedAt: string;
  decidedBy: string;
  expiresAt?: string;
  retryAfterDate?: string;
  message?: BTPNote; // a note with a format since 1.2
  privacyType?: BTPEncryptionType;
  details?: BTPDetailValues; // since 1.2: the value of every granted detail, by name; encrypted
}
```

---

## Core Server Types

### BTPAgentArtifact

Agent-specific artifact structure.

```ts
interface BTPAgentArtifact {
  id: string;
  action: AgentAction;
  document?:
    | BTPTransporterArtifact
    | BTPAuthReqDoc
    | BTPAgentMutation
    | BTPAgentQuery
    | BTPIdsPayload;
  agentId: string;
  to: string;
  issuedAt: string;
  signature: BTPSignature;
  encryption: BTPEncryption | null;
}
```

### BTPTransporterArtifact

Transporter artifact structure.

```ts
interface BTPTransporterArtifact {
  version: string;
  issuedAt: string;
  document: BTPDocType | string;
  id: string;
  type: BTPArtifactType;
  from: string;
  to: string;
  signature: BTPSignature;
  encryption: BTPEncryption | null;
  delegation?: BTPDelegation;
  selector: string; // Selector used for public key resolution (e.g., 'btps1', 'btps2')
  relatesTo?: string; // BTPS_EVENT only, and required there: the id of the BTPS_DOC artifact that delivered the invoice
  syncOf?: BTPSyncOf; // since 1.2, a sync only: from and to the same address, inside a device's artifact.send
  // Since 1.2, trust permissions: see Trust permissions on the Transporter Artifact page.
  permissions?: BTPTrustPermissions; // TRUST_REQ: what it asks for
  entityType?: BTPEntityType; // TRUST_REQ with permissions, accepted TRUST_RES: 'person' | 'organisation'
  given?: BTPDetailPermission[]; // TRUST_REQ: the details the sender gives
  change?: true; // TRUST_REQ: a change to an active trust
  renews?: string; // TRUST_REQ, since 1.2: the requestId of the trust its sender ended, asked for again
  granted?: BTPPermissionName[]; // accepted TRUST_RES: the names given
  documentType?: BTPDocumentType; // BTPS_DOC under a trust with permissions
  details?: BTPDetailPermission[]; // since 1.2, DETAILS_CHANGED, DETAILS_REQ and DETAILS_RES only: the names it is about
  cosignatures?: BTPCosignature[]; // since 1.2, a 1.2.0 BTPS_EVENT only: signed statements, 1 to 20, checked on receipt
  timestamps?: BTPCosignatureTimestamp[]; // since 1.2, beside cosignatures only and required with them: one RFC 3161 token each, checked on receipt
}
```

### Trust permission names

Since 1.2. From `@btps/sdk/trust`, with the lists `DOCUMENT_TYPES`, `DETAIL_TYPES`, `ENTITY_TYPES`, `SEND_PERMISSIONS` and `DETAIL_PERMISSIONS`.

```ts
type BTPDocumentType = 'invoice' | 'receipt' | 'payslip' | 'letter' | 'agreement';
type BTPEntityType = 'person' | 'organisation';
type BTPSendPermission = `send:${BTPDocumentType}`;
type BTPDetailPermission =
  | 'detail:legalName'
  | 'detail:profile'
  | 'detail:email'
  | 'detail:phone'
  | 'detail:address'
  | 'detail:taxNo'
  | 'detail:dob' // a date of birth
  | 'detail:registrationNumber'; // a registration number
type BTPPermissionName = BTPSendPermission | BTPDetailPermission;

interface BTPPermission {
  name: BTPPermissionName;
  required: boolean;
}

// One flat list, the prefix saying each name's kind: each name once, at least one send: name
type BTPTrustPermissions = BTPPermission[];
```

### BTPServerResponse

Server response structure.

```ts
interface BTPServerResponse<T = BTPServerResDocs> {
  version: string;
  status: BTPStatus;
  id: string;
  issuedAt: string;
  type: 'btps_error' | 'btps_response';
  reqId?: string;
  document?: T;
  signature?: BTPSignature;
  encryption?: BTPEncryption;
  signedBy?: string;
  selector?: string; // Selector used for public key resolution (e.g., 'btps1', 'btps2')
}
```

### BTPStatus

Status information for responses.

```ts
interface BTPStatus {
  ok: boolean;
  code: number; // 4xx: do not resend as is; 429 and 5xx: resend later
  message?: string;
  error?: string; // on an error, its BTPS code, e.g. 'BTP_ERROR_TRUST_EXPIRED'
  retryAfter?: number; // since 1.2, on a 429 only: whole seconds to wait before sending again
  closing?: true; // since 1.2: the server ends the connection after this answer; send nothing more on it
}
```

### BTPDelegation

Delegation structure.

```ts
interface BTPDelegation {
  agentId: string;
  agentPubKey: string;
  signedBy: string;
  signature: BTPSignature;
  issuedAt: string;
  attestation?: BTPAttestation;
  selector: string; // Selector used for public key resolution (e.g., 'btps1', 'btps2')
}
```

### BTPAttestation

Attestation structure for delegations.

```ts
interface BTPAttestation {
  signedBy: string;
  issuedAt: string;
  signature: BTPSignature;
  selector: string; // Selector used for public key resolution (e.g., 'btps1', 'btps2')
}
```

### BTPAuthReqDoc

Authentication request document.

```ts
interface BTPAuthReqDoc {
  identity: string;
  authToken: string;
  publicKey: string;
  agentInfo?: Record<string, string | string[]>;
}
```

### BTPAuthResDoc

Authentication response document.

```ts
interface BTPAuthResDoc {
  agentId: string;
  refreshToken: string;
  expiresAt: string;
  decryptBy: string; // Identity to decrypt by when decrypting the document
}
```

### BTPIdsPayload

IDs payload document.

```ts
interface BTPIdsPayload {
  ids: string[];
  [key: string]: unknown;
}
```

### BTPDocType

Generic document type.

```ts
type BTPDocument = BTPInvoiceDoc | BTPReceiptDoc | BTPPayslipDoc | BTPLetterDoc | BTPAgreementDoc; // what a BTPS_DOC carries
type BTPDocType =
  | BTPDocument
  | BTPLifecycleEvent
  | BTPAgreementEvent
  | BTPTrustReqDoc
  | BTPTrustResDoc;
```

`BTPPayslipDoc`, `BTPLetterDoc` and, since 1.2, `BTPAgreementDoc` are inferred from their schemas; their fields are in the Transporter Artifact specification.

### BTPStringQueryFilter

String-based query filters.

```ts
interface BTPStringQueryFilter {
  like?: string;
  in?: string[];
  eq?: string;
  ne?: string;
  notIn?: [string];
  notLike?: string;
}
```

### BTPAgentQueryDoc

Agent query document structure.

```ts
interface BTPAgentQueryDoc {
  title?: BTPStringQueryFilter;
  from?: BTPStringQueryFilter;
  to?: BTPStringQueryFilter;
}
```

### BTPAgentQuery

Agent query structure.

```ts
interface BTPAgentQuery {
  since?: string;
  until?: string;
  limit?: number;
  cursor?: string;
  query?: BTPAgentQueryDoc;
  sort?: 'asc' | 'desc';
}
```

### BTPAgentMutation

Agent mutation document.

```ts
interface BTPAgentMutation {
  id: string;
  document: BTPDocType;
}
```

### BTPAgentCreate

Agent creation document.

```ts
interface BTPAgentCreate {
  type: BTPArtifactType;
  document: BTPDocType;
}
```

### BTPQueryResultEntry

Query result entry with metadata.

```ts
interface BTPQueryResultEntry<T = BTPTransporterArtifact | BTPDeliveryFailureArtifact> {
  artifact: T;
  meta?: {
    seen?: boolean;
    seenAt?: string;
    delivery?: BTPDelivery; // since 1.2, on a sentbox result
    [key: string]: unknown;
  };
  agentKey?: BTPAgentKey; // since 1.2
}

interface BTPAgentKey {
  key?: string; // the content key, wrapped with RSA-OAEP / SHA-256 to the device's key, base64; absent only for an unencrypted artifact with cosignatures
  cosignatureKeys?: (string | null)[]; // since 1.2: each cosignature's content key, wrapped the same way, by position; null where the identity is not a recipient
  fingerprint: string; // the device key it is wrapped to, as the device's record holds it
  wrappedAt: string; // ISO 8601
} // at least one of key and cosignatureKeys

interface BTPDelivery {
  status: 'pending' | 'delivered' | 'failed';
  code?: string; // the BTPS error code of a failure
  at: string; // when it reached this status
}
```

`agentKey` (since 1.2): an encrypted artifact's content key, wrapped again by the provider to the device that asked (`wrapForAgent`), so the device opens the document with its own key (`BtpsAgent.openResult`). Since 1.2, `cosignatureKeys` does the same for the statements in the artifact's cosignatures, so the device opens those addressed to its identity. The artifact is untouched, so its signature still verifies. No other key is allowed in it.

`delivery` (since 1.2) is a send's outcome by its sender's provider's own record, with no receipt from the receiver. No other key is allowed in it.

`artifact` may also be a `BTPTrustRecord`, in an answer to `trust.fetch` (since 1.1.3); such an answer is typed `BTPQueryResult<BTPTrustRecord>`.

### BTPQueryResult

Query result with pagination.

```ts
interface BTPQueryResult<T = BTPTransporterArtifact | BTPDeliveryFailureArtifact> {
  results: BTPQueryResultEntry<T>[];
  cursor?: string;
  total?: number;
  hasNext?: boolean;
}
```

### BTPDeliveryFailureDoc

Delivery failure document.

```ts
interface BTPDeliveryFailureDoc {
  id: string;
  reason: string;
  failedAt: string;
  retryCount?: number;
  document?: BTPTransporterArtifact;
  errorLog?: BTPErrorException;
  recipient: string;
  transportArtifactId: string;
  agentArtifactId?: string;
}
```

### BTPDeliveryFailureArtifact

Delivery failure artifact.

```ts
interface BTPDeliveryFailureArtifact {
  id: string;
  issuedAt: string;
  document: BTPDeliveryFailureDoc;
  type: 'BTP_DELIVERY_FAILURE';
  from: string;
  to: string;
}
```

### BTPServerResDocs

Server response document types.

```ts
type BTPServerResDocs =
  | BTPAuthResDoc
  | BTPQueryResult
  | BTPIdentityResDoc
  | BTPCreatedResDoc
  | string;
```

### BTPCreatedResDoc

Since 1.2. "Created, with this id": the answer to a command that makes something, such as `draft.create`. It holds `id` (up to 100 characters) and nothing else, so no other answer is read as one because it has an `id`.

```ts
interface BTPCreatedResDoc {
  id: string;
}
```

### AgentAction

Available agent actions.

```ts
type AgentAction =
  | 'trust.request'
  | 'trust.respond'
  | 'trust.update'
  | 'trust.delete'
  | 'trust.fetch'
  | 'inbox.fetch'
  | 'inbox.delete'
  | 'inbox.seen'
  | 'outbox.fetch'
  | 'outbox.cancel'
  | 'sentbox.fetch'
  | 'sentbox.delete'
  | 'draft.fetch'
  | 'draft.create'
  | 'draft.update'
  | 'draft.delete'
  | 'trash.fetch'
  | 'trash.delete'
  | 'system.ping'
  | 'auth.request'
  | 'auth.refresh'
  | 'artifact.send'
  | 'event.send';
```

### AgentActionRequiringDocument

Agent actions that require a document.

```ts
type AgentActionRequiringDocument =
  | 'trust.request'
  | 'trust.respond'
  | 'trust.update'
  | 'trust.delete'
  | 'artifact.send'
  | 'event.send'
  | 'auth.request'
  | 'auth.refresh'
  | 'inbox.seen'
  | 'inbox.delete'
  | 'sentbox.delete'
  | 'outbox.cancel'
  | 'draft.create'
  | 'draft.update'
  | 'draft.delete'
  | 'trash.delete';
```

### BTPArtifactType

Artifact type identifiers.

```ts
type BTPArtifactType = 'TRUST_REQ' | 'TRUST_RES' | 'BTPS_DOC' | 'BTPS_EVENT';
```

### CurrencyCode

Supported currency codes.

```ts
type CurrencyCode =
  | 'AED'
  | 'AFN'
  | 'ALL'
  | 'AMD'
  | 'ANG'
  | 'AOA'
  | 'ARS'
  | 'AUD'
  | 'AWG'
  | 'AZN'
  | 'BAM'
  | 'BBD'
  | 'BDT'
  | 'BGN'
  | 'BHD'
  | 'BIF'
  | 'BMD'
  | 'BND'
  | 'BOB'
  | 'BRL'
  | 'BSD'
  | 'BTN'
  | 'BWP'
  | 'BYN'
  | 'BZD'
  | 'CAD'
  | 'CDF'
  | 'CHF'
  | 'CLP'
  | 'CNY'
  | 'COP'
  | 'CRC'
  | 'CUP'
  | 'CVE'
  | 'CZK'
  | 'DJF'
  | 'DKK'
  | 'DOP'
  | 'DZD'
  | 'EGP'
  | 'ERN'
  | 'ETB'
  | 'EUR'
  | 'FJD'
  | 'FKP'
  | 'FOK'
  | 'GBP'
  | 'GEL'
  | 'GGP'
  | 'GHS'
  | 'GIP'
  | 'GMD'
  | 'GNF'
  | 'GTQ'
  | 'GYD'
  | 'HKD'
  | 'HNL'
  | 'HRK'
  | 'HTG'
  | 'HUF'
  | 'IDR'
  | 'ILS'
  | 'IMP'
  | 'INR'
  | 'IQD'
  | 'IRR'
  | 'ISK'
  | 'JEP'
  | 'JMD'
  | 'JOD'
  | 'JPY'
  | 'KES'
  | 'KGS'
  | 'KHR'
  | 'KID'
  | 'KMF'
  | 'KRW'
  | 'KWD'
  | 'KYD'
  | 'KZT'
  | 'LAK'
  | 'LBP'
  | 'LKR'
  | 'LRD'
  | 'LSL'
  | 'LYD'
  | 'MAD'
  | 'MDL'
  | 'MGA'
  | 'MKD'
  | 'MMK'
  | 'MNT'
  | 'MOP'
  | 'MRU'
  | 'MUR'
  | 'MVR'
  | 'MWK'
  | 'MXN'
  | 'MYR'
  | 'MZN'
  | 'NAD'
  | 'NGN'
  | 'NIO'
  | 'NOK'
  | 'NPR'
  | 'NZD'
  | 'OMR'
  | 'PAB'
  | 'PEN'
  | 'PGK'
  | 'PHP'
  | 'PKR'
  | 'PLN'
  | 'PYG'
  | 'QAR'
  | 'RON'
  | 'RSD'
  | 'RUB'
  | 'RWF'
  | 'SAR'
  | 'SBD'
  | 'SCR'
  | 'SDG'
  | 'SEK'
  | 'SGD'
  | 'SHP'
  | 'SLL'
  | 'SOS'
  | 'SRD'
  | 'SSP'
  | 'STN'
  | 'SYP'
  | 'SZL'
  | 'THB'
  | 'TJS'
  | 'TMT'
  | 'TND'
  | 'TOP'
  | 'TRY'
  | 'TTD'
  | 'TVD'
  | 'TWD'
  | 'TZS'
  | 'UAH'
  | 'UGX'
  | 'USD'
  | 'UYU'
  | 'UZS'
  | 'VES'
  | 'VND'
  | 'VUV'
  | 'WST'
  | 'XAF'
  | 'XCD'
  | 'XOF'
  | 'XPF'
  | 'YER'
  | 'ZAR'
  | 'ZMW'
  | 'ZWL';
```

---

## Error Types

### BTPError

Base error structure.

```ts
interface BTPError {
  code?: string | number;
  message: string;
}
```

### BTPErrorResponse

Standard error response object.

```ts
interface BTPErrorResponse<T = unknown> {
  data: T;
  errors: BTPError[];
}
```

### BTPErrorException

Extended error class with additional context.

```ts
class BTPErrorException extends Error {
  code?: string | number;
  cause?: unknown;
  meta?: Record<string, unknown>;

  constructor(
    btpError: BTPError,
    options?: {
      cause?: unknown;
      meta?: Record<string, unknown>;
    },
  );

  toJSON(): object;
}
```

---

## Utility Types

### SetRequired

Utility type to make specific properties required.

```ts
type SetRequired<T, K extends keyof T> = Omit<T, K> & Required<Pick<T, K>>;
```

### Phase

Middleware processing phases.

```ts
type Phase = 'before' | 'after';
```

### Step

Middleware processing steps.

```ts
type Step = 'parsing' | 'signatureVerification' | 'trustVerification' | 'onArtifact' | 'onError';
```

### Next

Middleware next function type.

```ts
type Next = () => Promise<void> | void;
```

### MiddlewareHandler

Middleware handler function type.

```ts
type MiddlewareHandler<P extends Phase = Phase, S extends Step = Step> = (
  req: BTPRequestCtx<P, S>,
  res: BTPResponseCtx<P, S>,
  next: Next,
  context?: MiddlewareContext,
) => Promise<void> | void;
```

### MiddlewareDefinitionArray

Array of middleware definitions.

```ts
type MiddlewareDefinitionArray = Array<
  | MiddlewareDefinition<'before', 'parsing'>
  | MiddlewareDefinition<'after', 'parsing'>
  | MiddlewareDefinition<'before', 'signatureVerification'>
  | MiddlewareDefinition<'after', 'signatureVerification'>
  | MiddlewareDefinition<'before', 'trustVerification'>
  | MiddlewareDefinition<'after', 'trustVerification'>
  | MiddlewareDefinition<'before', 'onArtifact'>
  | MiddlewareDefinition<'after', 'onArtifact'>
  | MiddlewareDefinition<'before', 'onError'>
  | MiddlewareDefinition<'after', 'onError'>
>;
```

---

## Crypto Types

### EncryptionMode

Supported encryption modes.

```ts
type EncryptionMode = 'none' | 'standardEncrypt' | '2faEncrypt';
```

### EncryptionAlgorithmType

Supported encryption algorithms.

```ts
type EncryptionAlgorithmType = 'aes-256-gcm';
```

### BTPEncryption

Encryption metadata structure.

```ts
interface BTPEncryption {
  algorithm: EncryptionAlgorithmType;
  encryptedKey: string;
  iv: string;
  type: EncryptionMode;
}
```

### SignatureAlgorithmHash

The signature hash: `'sha256'` is the only one.

```ts
type SignatureAlgorithmHash = 'sha256';
```

### BTPSignature

Digital signature structure.

```ts
interface BTPSignature {
  algorithmHash: SignatureAlgorithmHash;
  value: string;
  fingerprint: string;
}
```

### BTPCryptoOptions

Options for cryptographic operations.

```ts
interface BTPCryptoOptions {
  signature: {
    algorithmHash: SignatureAlgorithmHash; // 'sha256'
  };
  encryption?: {
    algorithm: EncryptionAlgorithmType;
    mode: EncryptionMode;
  };
  versionFallback?: boolean; // since 1.2: false refuses a trust request with permissions to a 1.1 receiver
  maxAttachments?: BTPAttachmentLimits; // since 1.2: how many attachments a document this sender encrypts may carry
}
```

Since 1.2, `maxAttachments` is the sender's own limit: one number for every type, or one for each type, 0 to 1000; 20 of each when not given. `signEncrypt` refuses to encrypt a document past it, with `BTP_ERROR_VALIDATION`. Sending more than 20 is the sender's choice: a receiver that takes only the 20 every receiver takes refuses it. See [BTPAttachmentLimits](#btpattachmentlimits-and-btpattachingdocumenttype).

### BTPCryptoResponse

Response from cryptographic operations.

```ts
interface BTPCryptoResponse<T = BTPDocType> {
  payload?: BTPCryptoArtifact<T> | BTPServerResponse<T>;
  error?: BTPErrorException;
  shaped?: BTPShaped; // since 1.2: a trust request sent as its 1.1 receiver allows (see BTPClientResponse)
  boundView?: BTPBoundViewResult; // since 1.2: from decryptVerify, absent when the document carries no BoundView
  cosigned?: (BTPAgreementStatement | null)[]; // since 1.2: from decryptVerify, each cosignature's statement by position, null where the receiver is not a recipient
}
```

### BTPCryptoArtifact

A signed agent or transporter artifact, its `document` typed as `T`: what `signEncrypt` returns, and what `decryptVerify` returns opened.

```ts
type BTPCryptoArtifact<T = BTPDocType> =
  | (Omit<BTPAgentArtifact, 'document'> & { document: T })
  | (Omit<BTPTransporterArtifact, 'document'> & { document: T });
```

### BTPKeyConfig

Configuration for key generation.

```ts
interface BTPKeyConfig {
  keySize?: number;
  format?: 'pem';
  publicKeyEncoding?: 'spki';
  privateKeyEncoding?: 'pkcs8';
}
```

### BTPKeyPair

Generated key pair with fingerprint.

```ts
interface BTPKeyPair {
  publicKey: string;
  privateKey: string;
  fingerprint: string;
}
```

### VerifyEncryptedPayload

Payload for verification operations.

```ts
interface VerifyEncryptedPayload<T = unknown | string> {
  document?: T;
  signature: BTPSignature;
  encryption: BTPEncryption | null;
  delegation?: BTPDelegation;
  [key: string]: unknown;
}
```

---

## Legacy Types

### Middleware

Legacy middleware type for backward compatibility.

```ts
type Middleware<T, U> = (req: T, res: U, next: Next) => Promise<void>;
```

---

---

## More Client Types (`@btps/sdk/client`)

### BTPAgent

```ts
type BTPAgent =
  | { id: string; identityKey: string; identityCert: string }
  | { id: string; signer: Signer; decrypter?: Decrypter };
```

The `agent` option of `BtpsAgent`: its id and the device key, as a PEM key pair or a `Signer` (and `Decrypter`) holding it elsewhere, such as the device's keystore.

### BtpsAgentCommandParams

```ts
type BtpsAgentCommandParams = {
  actionType: AgentAction;
  to: string;
  document?: BtpsAgentDoc;
  options?: BtpsAgentCommandOptions;
};
```

The arguments of `BtpsAgent.command` as one object, as the agent checks them before it builds anything.

### BtpsClientConnectedInfo

```ts
type BtpsClientConnectedInfo = {
  identity: string;
  retries: number;
  states: ConnectionStates;
  socket: TLSSocket;
};
```

What a `BtpsClient` emits on `connected`.

### BtpsHostDnsTxt

```ts
type BtpsHostDnsTxt = {
  version: string;
  hostname: string;
  selector: string;
  port: number;
  operator?: string; // the identity operating the host (op=), when declared
};
```

A domain's host record as `resolveBtpsHostDnsTxt` reads it, from `_btps.host` or from the client's `host` options.

### BTPConnectionUpdate / BTPConnectionInternal

```ts
type BTPConnectionUpdate = { clientOptions?: BTPClientOptions; ttl?: number; maxQueue?: number };
type BTPConnectionInternal = BTPConnection & {
  timeout: NodeJS.Timeout;
  listeners?: BtpsClientEvents;
  inFlight: number; // sends waiting for their answer: never closed while any are
  ttlSeconds?: number; // set by updateConnection; the transporter's own TTL otherwise
};
```

How a `BtpsTransporter` keeps each connection. Exported for subclasses of the transporter; platforms rarely need them.

---

## More Server Types (`@btps/sdk/server`)

### BTPDetailsNoteDoc

```ts
type BTPDetailsNoteDoc = { message?: string | { format: 'text' | 'markdown'; content: string } };
```

Since 1.2. What a `DETAILS_CHANGED` or `DETAILS_REQ` carries: no values, an optional note. Its names are on the envelope (`details`).

### BTPArrivalFacts

```ts
interface BTPArrivalFacts {
  renewsActiveTrust?: true;
}
```

Since 1.2, from `@btps/sdk/server`. What the server found of a transporter artifact on arrival, beyond the artifact: the third argument of a Transporter handler (`onIncomingArtifact`), and fields of the `ProcessedArtifact` a `forwardTo` handler and onArtifact middleware get. `renewsActiveTrust` is set on a `TRUST_REQ` whose `renews` named the active trust the receiver holds, by its `requestId`: the requester ended that trust on its own side and asks again. The provider MUST record it as a new pending request under the new request's id and show it to be answered like any other ([Renewing a trust](../protocol/specifications/transporter-artifact.md#renewing-a-trust)).

### BTPShapedField

```ts
type BTPShapedField =
  | 'permissions'
  | 'given'
  | 'entityType'
  | 'change'
  | 'renews' // since 1.2
  | 'own'
  | 'verification';
```

Since 1.2. What a trust request leaves out when its receiver's server speaks 1.1, as listed in `shaped` (`BTPShaped`).

### BTPVersionedArtifact

```ts
type BTPVersionedArtifact = { type?: string; document?: unknown; [key: string]: unknown };
```

Since 1.2. An artifact before it is signed, as `artifactVersion` reads it: its type, its document, and the rest of its envelope.

### BTPAgentDocument

```ts
type BTPAgentDocument =
  | BTPTransporterArtifact
  | BTPAuthReqDoc
  | BTPAgentMutation
  | BTPAgentQuery
  | BTPIdsPayload
  | string;
```

What an agent artifact's `document` may be: for a command that sends, the transporter artifact the device built.

### BTPGenericArtifact

```ts
interface BTPGenericArtifact<T = string> {
  version: string;
  id: string;
  document?: T;
  issuedAt: string;
  to: string;
  signature: BTPSignature;
}
```

The fields every signed artifact shares. Exported for code that handles any artifact alike.

### BtpsServerEvents / BTPDetailsRequestedInfo / BTPDetailsSharedInfo

```ts
type BtpsServerEvents = {
  detailsRequested: (info: BTPDetailsRequestedInfo) => void;
  detailsShared: (info: BTPDetailsSharedInfo) => void;
};
interface BTPDetailsRequestedInfo {
  from: string;
  to: string;
  names: string[];
  at: string; // ISO 8601
}
type BTPDetailsSharedInfo = BTPDetailsRequestedInfo;
```

Since 1.2. What `BtpsServer.on(...)` tells its listeners: a details request arrived (`detailsRequested`), or one of this provider's devices sent a details response that passed every check (`detailsShared`). See [Details refresh](../features/detailsRefresh.md).

### BtpsErrorAction

```ts
type BtpsErrorAction = 'destroy' | 'end';
```

What `res.sendError(error, action)` does to the connection after the error: `'destroy'` tears it down at once, `'end'` sends the error and closes it gently. Without an action, the connection stays open.

### PreProcessedArtifact

```ts
type PreProcessedArtifact =
  | { artifact: BTPTransporterArtifact; type: 'transporter'; boundView?: BTPBoundViewResult }
  | { artifact: BTPAgentArtifact; type: 'agent'; respondNow: boolean }
  | { artifact: BTPIdentityLookupRequest; type: 'identityLookup' }
  | { artifact: BTPControlArtifact; type: 'control' };
```

`req.data` in `parsing` middleware: any artifact the server can parse, identity lookups and control artifacts included. From the next step on, `req.data` is a `ProcessedArtifact` (transporter or agent only).

---

## Middleware Lookup Types (`@btps/sdk/server/core`)

Since 1.2. The platform's own lookups the opt-in middleware checks take. Each reads only records the platform keeps.

```ts
// agreementOrderCheck: the originator's record of an agreement, by the copy an answer names
type BTPAgreementAnswersLookup = (query: {
  relatesTo: string;
  signer: string;
  originator: string;
}) => Promise<BTPAgreementAnswers | undefined>;

// eventChainCheck: the lifecycle event with this id between these two identities, either direction
type BTPEventLookup = (query: {
  id: string;
  from: string;
  to: string;
}) => Promise<BTPEventFacts | undefined>;

// detailsResponseCheck: the envelope of the artifact with this id that passed between them
type BTPArtifactLookup = (query: {
  artifactId: string;
  from: string;
  to: string;
}) => Promise<BTPDetailsEnvelope | undefined>;

// detailsRequestLimit: true takes the request; { retryAfter } refuses it, in whole seconds
type BTPDetailsRequestAllowance = (request: {
  from: string;
  to: string;
  names: string[];
}) => true | { retryAfter: number } | Promise<true | { retryAfter: number }>;
```

Each returns `undefined` when the platform holds no such record. See [Middleware](../server/middlewares.md).

### IRateLimitOptions / CounterRecord / IMetricsTracker

```ts
interface IRateLimitOptions {
  ipAddress?: number; // artifacts a second from one IP address (BtpsSimpleRateLimiter: 50)
  fromIdentity?: number; // artifacts a second from one identity (BtpsSimpleRateLimiter: 10)
  cleanupIntervalSec?: number; // how often old counters are dropped (60)
  maxEntries?: number; // the most counters kept (100000)
}
interface CounterRecord {
  count: number;
  windowStart: number;
}
interface IMetricsTracker {
  onMessageReceived(sender: string, recipient?: string): void;
  onMessageRejected(sender: string, recipient: string, reason: string): void;
  onError(error: Error): void;
}
```

The options and counters of `BtpsSimpleRateLimiter`, and the contract `BtpsSimpleMetricsTracker` implements.

---

## Crypto Types (`@btps/sdk/crypto`)

```ts
type SignerAlgorithm = 'RSASSA_PKCS1_V1_5_SHA_256'; // the one signing algorithm, by its KMS name
type DecrypterAlgorithm = 'aes-256-gcm'; // the one content cipher a Decrypter supports
interface SignerPublicKey {
  publicKey: string; // SPKI PEM
  fingerprint: string;
}
interface PemSignerOptions {
  publicKey: string;
  privateKey: string;
}
interface PemDecrypterOptions {
  privateKey: string;
}
// Since 1.2: an artifact's content key, wrapped to another key, kept beside the artifact
type BTPContentKeySidecar = {
  encryptedKey: string;
  recipientFingerprint: string;
};
```

`SignerPublicKey` is what `Signer.getPublicKey()` returns. `PemSignerOptions` and `PemDecrypterOptions` are the constructor options of `PemSigner` and `PemDecrypter`. `BTPContentKeySidecar` is what `wrapContentKeyFor` returns.

---

## Key Chain Types (`@btps/sdk/trust`)

Since 1.2. The records of an identity's key chain and what checking one gives. See [Key rotation](../features/keyRotation.md).

```ts
type BTPRotatedKey = { selector: string; fingerprint: string; publicKey: string };
type BTPKeyExpiryReason = 'compromised' | 'lost';

// What a rotation record signs: the key `from` hands over to `to`
type BTPKeyRotation = {
  type: 'btps.keyRotation.v1';
  identity: string;
  from: BTPRotatedKey;
  to: BTPRotatedKey;
  at: string;
  prev: string | null; // keyChainRecordHash of the record before, null for the first
} & (
  | { expiry: 'planned'; oldKeyValidSeconds?: number } // the old key's grace: 0 to 604800, 86400 when absent
  | { expiry: 'immediate'; compromisedSince: string; reason: BTPKeyExpiryReason }
);

// What an expiry record signs: a key already rotated away from, found compromised
type BTPKeyExpiry = {
  type: 'btps.keyExpiry.v1';
  identity: string;
  key: { selector: string; fingerprint: string };
  compromisedSince: string;
  reason: BTPKeyExpiryReason;
  at: string;
  prev: string;
};

// `from` and `to` sign a rotation; the identity's `current` key signs an expiry
type BTPKeyChainSignature = BTPSignature & { by: 'from' | 'to' | 'current' };

// One record of the chain, with an optional RFC 3161 token over the same bytes
type BTPKeyChainRecord =
  | { rotation: BTPKeyRotation; signatures: BTPKeyChainSignature[]; timestamp?: string }
  | { expiry: BTPKeyExpiry; signatures: BTPKeyChainSignature[]; timestamp?: string };

// One key of a verified chain, and its window
type BTPKeyChainKey = {
  selector: string;
  fingerprint: string;
  publicKey: string;
  validFrom?: string;
  validUntil?: string;
  rotatedAway?: 'planned' | 'immediate';
  graceSeconds?: number; // rotated away as planned: its rotation's oldKeyValidSeconds, when given
  compromisedSince?: string;
  reason?: BTPKeyExpiryReason;
  expiredAt?: string;
};

// What DNS says of an identity, for checking its chain online
type BTPKeyChainDns = { kind: 'hostOnly' } | { kind: 'published'; fingerprints: string[] };

// What asking an identity's host for its chain gave (BtpsClient.lookupKeyChain)
type BTPKeyChainLookup =
  | {
      status: 'chain';
      records: BTPKeyChainRecord[];
      answer?: BTPServerResponse;
      maxCacheSeconds?: number; // how long the answer lets it be kept, when it says
    }
  | { status: 'unavailable'; reason: string }
  | { status: 'invalid'; reason: string };

// The facts about a chain; it decides nothing (keyChainProblem is the online refusal)
type BTPKeyChainFacts = {
  chainValid: boolean;
  problem?: string;
  authorityUnverified: boolean; // a lost key's rotation the anchor cannot confirm
  forked: boolean; // a key has two successors
  keys: BTPKeyChainKey[];
  branches?: { tip: string; void: boolean }[];
  anchored: { by: 'kept-fingerprint' | 'online'; upTo: string } | false;
};

// A chain checked once (checkKeyChain), and its paths
type BTPKeyChainNode = { record: BTPKeyChainRecord; index: number; hash: string };
type BTPKeyChainPath = { nodes: BTPKeyChainNode[]; keys: BTPKeyChainKey[]; lost: boolean };
type BTPCheckedKeyChain =
  | { problem: string }
  | { problem?: undefined; records: BTPKeyChainRecord[]; paths: BTPKeyChainPath[] };

// Who signs a record: a key pair held here, or a Signer holding it elsewhere (a KMS)
type BTPKeyHolder = { pemFiles: PemKeys } | { signer: Signer };
```

`BTPKeyHolder` is also what `signArrival` takes.

---

## Detail Value Types (`@btps/sdk/trust`)

Since 1.2. The value each `detail:` permission carries, in a trust request's `own`, an answer's `details` and a `DETAILS_RES`.

```ts
// A tax or registration number, for any country (ISO 3166-1 alpha-2, e.g. 'AU')
type BTPNumberInCountry = { number: string; country: string };

// detail:profile: a display or trading name, logo, and website
type BTPDetailProfile = {
  displayName: string;
  logo?: { sha256: string; source: string };
  website?: string;
};

type BTPDetailValueOf = {
  'detail:legalName': string;
  'detail:profile': BTPDetailProfile;
  'detail:email': string;
  'detail:phone': string;
  'detail:address': string;
  'detail:taxNo': BTPNumberInCountry;
  'detail:dob': string;
  'detail:registrationNumber': BTPNumberInCountry;
};
```

---

## Evidence Key Chain Types (`@btps/sdk/trust`)

Since 1.2. What an evidence bundle carries of a signing identity's key chain, and the facts `verifyEvidenceBundle` reports for it. See [Evidence bundles](../features/evidenceBundles.md).

```ts
// A signing identity's chain, as a bundle carries it
type BTPEvidenceKeyChain = {
  identity: string;
  records: BTPKeyChainRecord[];
  operatorAnswer?: BTPServerResponse; // the operator's signed lookup answer that served it
};

// When the bundle's builder received a statement, signed by it then (signArrival)
type BTPEvidenceArrival = {
  cosignatureSha256: string; // the statement's cosignature, by its hash
  arrivedAt: string;
  receivedBy: string;
  selector: string;
  signature: BTPSignature;
};

// The operator's answer a bundle keeps with a chain
type BTPEvidenceOperatorAnswerFacts = {
  signedBy: string;
  signatureValid: boolean;
  answersThisChain: boolean;
  operatorKeyAnchored: boolean;
};

// A signature's key, against its identity's chain: facts, never a verdict
type BTPEvidenceKeyChainFacts = {
  chainValid: boolean;
  problem?: string;
  keyInChain: boolean;
  authorityUnverified: boolean;
  operatorAnswer?: BTPEvidenceOperatorAnswerFacts;
  forked: boolean;
  reachesKey?: string;
  anchored: BTPKeyChainFacts['anchored'];
  rotatedAt?: string;
  expiredImmediately?: { at: string; compromisedSince: string; reason: BTPKeyExpiryReason };
  signedInWindow: boolean;
  signedInWindowIndependently?: boolean;
  disownedAfterTheFact?: boolean;
};
```

---

## BoundView Types (`@btps/sdk/boundview`)

### BoundValue

```ts
type BoundValue =
  | { kind: 'text'; text: string }
  | { kind: 'date'; date: string }
  | { kind: 'percent'; basisPoints: number }
  | { kind: 'money'; amount: number; currency: string };
```

Since 1.2. A bound field's value, as `boundValue` gives it: text, a date, whole basis points, or an amount in minor units of its currency.

### BTPBoundViewCheck

```ts
type BTPBoundViewCheck = 'wellFormed' | 'keyFacts' | 'shownInFull' | 'notHidden';
```

Since 1.2. The checks a BoundView must pass to be shown, as a `BTPBoundViewProblem` names the one it failed. Also from `@btps/sdk/server`. See [Checks](../protocol/specifications/boundview/checks.md).
