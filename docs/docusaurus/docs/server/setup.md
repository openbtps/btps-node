---
title: BTPS Server Setup
sidebar_label: Setup
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

# Setting Up the BTPS Server

This guide walks you through installing, configuring, and running a secure BTPS server using the Server SDK. You'll learn how to set up TLS, configure your trust store, load middleware, and start the server for production or development.

## 1. Installation

Install the SDK from npm:

<Tabs groupId="package-manager">
<TabItem value="npm" label="npm">

```bash
npm install @btps/sdk@next
```

</TabItem>
<TabItem value="yarn" label="yarn">

```bash
yarn add @btps/sdk@next
```

</TabItem>
<TabItem value="pnpm" label="pnpm">

```bash
pnpm add @btps/sdk@next
```

</TabItem>
</Tabs>

:::note
These pages describe 1.2, which is the `next` release until 1.2.0 ships: without `@next`, a package manager installs the latest 1.1 release. See [Migrating from 1.1 to 1.2](../whats-new/version-1-2-migration.md).
:::

## 2. Trust Store Selection

BTPS requires a trust store to manage trust relationships. There are two main options:

- **JsonTrustStore (default):**
  - **Best for:** Self-hosted, zero-infrastructure, small-scale or development use.
  - **Not recommended for:** Production, multi-instance, or high-throughput deployments due to lack of distributed locking and scalability.
  - **Usage:**
    ```js
    import { JsonTrustStore } from '@btps/sdk/trust';
    const trustStore = new JsonTrustStore({
      connection: './trust.json',
      // Since 1.2: answer from wherever your platform keeps the artifacts it sent and received
      isKnownArtifact: ({ artifactId, from, to }) => myArtifacts.isBetween(artifactId, from, to),
    });
    ```
  - **Events need `isKnownArtifact`:** the server accepts a `BTPS_EVENT`, and a `DETAILS_RES`, only when the store knows the artifact it names. `JsonTrustStore` keeps no artifacts, so without this callback it accepts none. See [Which artifacts your platform knows](../getting-started/server/dataStorageSupport.md#which-artifacts-your-platform-knows).
- **Database-backed Trust Stores (Recommended for Production):**
  - **Best for:** High scalability, high throughput, multi-tenant, or enterprise deployments.
  - **Options:** MongoDB, SQL, DynamoDB, Postgres, and more. See [Advanced Usage](./advancedUsages.md) for implementation examples.

> **Recommendation:** Use a database-backed trust store for any production or large-scale deployment.

## 3. BtpsServer Constructor Options

The `BtpsServer` class accepts the following options:

| Option                       | Type                    | Required | Description                                                                                                                                                           |
| ---------------------------- | ----------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `serverIdentity`             | object                  | Yes      | The server's identity, the domain's operator, with its PEM `publicKey` and `privateKey` or a `signer`. Since 1.2, `selector` is required: the selector its key is published under, which signs every answer |
| `trustStore`                 | `AbstractTrustStore`    | Yes      | Trust store instance (see above)                                                                                                                                      |
| `tlsOptions`                 | `BtpsTlsOptions`        | Yes      | Node TLS options, with the certificate (`cert`) and its key (`key`) as PEM strings                                                                                    |
| `identityStore`              | `AbstractIdentityStore` | No       | Answers identity lookups for addresses with no DNS key, and, since 1.2, serves key chains                                                                             |
| `port`                       | `number`                | No       | Port to listen on (default: 3443)                                                                                                                                     |
| `middlewarePath`             | `string`                | No       | Path to the middleware file (default: `btps.middleware.mjs` in the working directory; a missing default file is skipped)                                              |
| `onError`                    | `function`              | No       | Error handler. When set, the server no longer also writes each failed artifact to `console.error`                                                                     |
| `connectionTimeoutMs`        | `number`                | No       | Closes a connection after this long with no request being handled (default: 30000)                                                                                    |
| `maxArtifactSizeKb`          | `number`                | No       | The largest artifact accepted, in KB (since 1.2, default and minimum: 65536, that is 64 MB; 1.1: 5120, minimum 1024). Raising it for very large artifacts: [size the server for it](../features/platformChecks.md#the-servers-own-limits) |
| `maxArtifactAgeSeconds`      | `number`                | No       | Deprecated since 1.2: how far `issuedAt` may be from the server's clock (default: 300, minimum: 60). Still works, with a warning, but may not work in a future release, where every server takes 300 seconds: remove it |
| `maxInFlightPerConnection`   | `number`                | No       | Requests one connection may have handled at once (default: 32, minimum: 1)                                                                                            |
| `maxArtifactsInFlight`       | `number`                | No       | Since 1.2: artifacts the whole server may read and handle at once, over every connection (default: 2, minimum: 1)                                                     |
| `maxArtifactsWaiting`        | `number`                | No       | Since 1.2: artifacts that may wait for a place; the next is refused with 503 (default: 100, minimum: 0)                                                               |
| `documentsOnDisk`            | `{ aboveBytes?, dir? }` | No       | Since 1.2, opt-in: an encrypted document over `aboveBytes` (default: 1 MiB, minimum: 4096) is written to a file under `dir` (default: the temporary directory) as it arrives, never held in memory. `artifact.document` is then a `BTPDocumentOnDisk`, read a piece at a time |
| `keyResolver`                | `BtpsKeyResolver`       | No       | Since 1.2: finds every key the server checks, in place of its own lookup (DNS, then the identity's host), so you can cache them                                       |
| `keyChainCacheSeconds`       | `number`                | No       | Since 1.2: how long others may keep your own identities' key chains, given on each lookup answer as `maxCacheSeconds` (default: 300, maximum: 3600)                   |
| `maxAttachments`             | `BTPAttachmentLimits`   | No       | Since 1.2: attachments a `1.2.0` document may carry here, one number or one for each type (default: 20 of each, minimum: 20, maximum: 1000)                          |

Every option, with its details: [BtpsServerOptions](../sdk/typesAndInterfaces.md#btpsserveroptions). What a sender relies on, the same at every server, is not an option: since 1.2 the protocol fixes how fast an artifact must arrive and how many unreadable lines end a connection ([Fixed by the protocol](../protocol/specifications/limits.md#fixed-by-the-protocol)).

Since 1.2, every server takes artifacts up to 64 MB, about 30 MB of files once encoded and encrypted, and reads 2 at once unless `maxArtifactsInFlight` says otherwise. Receiving larger documents, such as agreements carrying many PDFs: raise `maxArtifactSizeKb` deliberately, size the server for it ([Large documents](../protocol/specifications/limits.md#large-documents)), and set `maxArtifactsInFlight` so it reads no more at once than its memory holds ([Sizing a server for very large artifacts](../features/platformChecks.md#the-servers-own-limits)). Without `documentsOnDisk`, a server holds about three times an artifact while it reads and checks it.

Since 1.2, `documentsOnDisk` lets a server take large artifacts without that cost: an encrypted document over `aboveBytes` (1 MiB by default) is written to a file under `dir` as it arrives, its signature is checked from the file, and the file is removed once the artifact is answered. The server then holds a few MB for each artifact in flight, whatever its size, so `maxArtifactsInFlight` is sized by connections and CPU. It is opt-in: with it, `artifact.document` is a `BTPDocumentOnDisk` read a piece at a time, not a string, so change any middleware or handler that reads an encrypted `document` as a string first ([Reading a large document](./middlewares.md#reading-a-large-document)).

```js
const server = new BtpsServer({
  // ...
  documentsOnDisk: { aboveBytes: 1 << 20, dir: '/var/btps/documents' }, // or {} for the defaults
});
```

Receiving documents with more than 20 attachments: every receiver takes 20 of each type, and `maxAttachments` takes more, up to 1000. The server counts an unencrypted document's attachments on arrival; an encrypted one is counted where it is opened, so give `decryptVerify` the same number ([Attachments](../protocol/specifications/limits.md#attachments)).

Since 1.2, the server signs every answer it gives, errors and refusals included, as `serverIdentity` under its `selector`. Nothing turns it off. So whoever it answers can tell the answer is the server's, and a device that requires it (`requireSignedBy`) refuses any other ([Signed answers](../features/devices.md#signed-answers-and-a-device-that-requires-them)). Without `selector`, the server throws `INVALID_CONFIG` when it is built. A PEM key held in memory signs at once; a `signer` is awaited for each answer, so keep the server's key where signing is cheap.

Since 1.2, the server also says how long others may keep the key chains of its own identities: `keyChainCacheSeconds`, given as `maxCacheSeconds` on every `1.2.0` identity-lookup answer that carries a chain. It is the longest a revocation of one of your keys takes to reach receivers. The default is 300 and the most 3600. A value above 3600 is warned about and used as 3600; a negative or fractional one is warned about and the default used. Neither stops the server. How long a key rotated away as planned still signs is not a server option: it is in the rotation record (`oldKeyValidSeconds`). See [Who decides](../features/keyRotation.md#who-decides).

```js
const server = new BtpsServer({
  // ...
  keyChainCacheSeconds: 600, // others keep your identities' key chains for at most 10 minutes
});
```

**Example:**

```js
import { readFileSync } from 'fs';
import { BtpsServer } from '@btps/sdk/server';
import { JsonTrustStore } from '@btps/sdk/trust';
const trustStore = new JsonTrustStore({ connection: './trust.json' });
const server = new BtpsServer({
  serverIdentity: {
    identity: 'admin$yourdomain.com', // the operator named by op= in your _btps.host record
    publicKey: readFileSync('./keys/public.pem', 'utf8'),
    privateKey: readFileSync('./keys/private.pem', 'utf8'),
    selector: 'btps1', // the selector your key is published under
  },
  port: 3443,
  trustStore,
  middlewarePath: './btps.middleware.mjs',
  tlsOptions: {
    cert: readFileSync('./cert.pem', 'utf8'),
    key: readFileSync('./key.pem', 'utf8'),
    minVersion: 'TLSv1.2',
  },
  onError: (err) => {
    console.error('[BTPS ERROR]', err);
  },
});
```

For more details on custom trust stores and scaling, see [Advanced Usage](./advancedUsages.md).

## 4. Middleware Setup

Middleware enables custom validation, logging, rate limiting, and business logic. Place your middleware definitions in a file (default: `btps.middleware.mjs`). Its default export is a function that returns the middleware array, or a module with `middleware` and lifecycle hooks.

**Example Middleware File:**

```js
export default function createMiddleware() {
  return [
    {
      phase: 'before',
      step: 'parsing',
      handler: async (req, res, next) => {
        // Custom logic here
        await next();
      },
    },
  ];
}
```

**Load custom middleware file:**

```js
const server = new BtpsServer({
  ...,
  middlewarePath: './custom.middleware.mjs',
});
```

## 5. TLS Configuration

**TLS is required.** Always use strong certificates in production.

- `cert`: Your TLS certificate, PEM
- `key`: Its private key, PEM
- `minVersion`: Minimum TLS version (recommended: 'TLSv1.2' or higher)

**Example:**

```js
tlsOptions: {
  cert: readFileSync('./cert.pem', 'utf8'),
  key: readFileSync('./key.pem', 'utf8'),
  minVersion: 'TLSv1.2',
}
```

## 6. Starting and Stopping the Server

Start the server asynchronously:

```js
await server.start(); // logs the port it listens on
```

Stop the server gracefully:

```js
server.stop();
```

## 7. Best Practices

- **Always use TLS in production**
- **Use a robust trust store** (prefer database/cloud for scale)
- **Leverage middleware** for all custom logic and security
- **Handle errors gracefully** with the `onError` callback
- **Monitor and log** all trust and message operations

## 8. Troubleshooting

- **Port in use:** Ensure the port is free (`lsof -i :3443`)
- **TLS errors:** Check certificate and key paths/permissions
- **Middleware not loaded:** Verify `middlewarePath` and file existence
- **Trust store errors:** Check file/database permissions and connection strings
- **High latency:** Avoid blocking code in middleware; use async operations

---

Next: [Middleware System](./middlewares.md) | [Advanced Usage](./advancedUsages.md)
