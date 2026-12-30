---
title: SDK Overview
sidebar_label: Overview
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

# BTPS SDK Usage & Reference

## Overview

The BTPS SDK (`@btps/sdk`) provides all the building blocks for secure, trust-based billing/invoice communication. Use the SDK to build your own BTPS utilities, helpers and integrations.

---

## 🚀 Installation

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

### BoundView: `@btps/boundview`

Since 1.2, a separate package captures a document's HTML preview as its
[BoundView](../protocol/specifications/boundview/overview.md) and draws a
received one. It brings `@btps/sdk` with it. See
[Using BoundView](../protocol/specifications/boundview/using.md).
For a platform with separate frontend and backend apps, see
[which app installs what](../protocol/specifications/boundview/using.md#frontend-and-backend-apps).
It is tree-shakable, so an app downloads only what it uses: see
[what an app downloads](../protocol/specifications/boundview/using.md#what-an-app-downloads).

<Tabs groupId="package-manager">
<TabItem value="npm" label="npm">

```bash
npm install @btps/boundview@next
```

</TabItem>
<TabItem value="yarn" label="yarn">

```bash
yarn add @btps/boundview@next
```

</TabItem>
<TabItem value="pnpm" label="pnpm">

```bash
pnpm add @btps/boundview@next
```

</TabItem>
</Tabs>

## ⚠️ Node.js Compatibility

This package is **ESM-only** and requires **Node.js ≥ 24**.

- ✅ Works with `import` in ESM projects (`"type": "module"` or `.mjs`)
- ❌ Does **not** support `require()` in CommonJS projects

If you're using CommonJS and still want to consume this SDK, use dynamic `import()`:

```js
// CommonJS workaround
(async () => {
  const { JsonTrustStore } = await import('@btps/sdk/trust');
  const store = new JsonTrustStore({ ... });
})();
```

---

## Importing the SDK

```js
// ESM import (recommended)
import { BtpsServer } from '@btps/sdk/server';
import { BtpsClient } from '@btps/sdk/client';
import { signEncrypt, getBTPKeyPair } from '@btps/sdk/crypto';
import { JsonTrustStore } from '@btps/sdk/trust';
import { BTPErrorException } from '@btps/sdk/error';

// Import types (TypeScript)
import type { BTPArtifact, BTPInvoiceDoc } from '@btps/sdk/server';
```

---

## 📦 Entry Points & Subpath Exports

| Import Path                | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@btps/sdk`                | Identity and DNS utilities (`parseIdentity`, `computeId`, `getHostAndSelector`, ...), and the protocol's field limits, `BTPS_FIELD_LIMITS`                                                                                                                                                                                                                                                                                                                           |
| `@btps/sdk/server`         | Server-side exports                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `@btps/sdk/server/core`    | Server core libraries                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `@btps/sdk/client`         | Client-side exports                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `@btps/sdk/crypto`         | Cryptographic utilities, with no certificate library ([what it carries](#what-the-crypto-entry-carries))                                                                                                                                                                                                                                                                                                                                                             |
| `@btps/sdk/trust`          | Trust store and trust types                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `@btps/sdk/authentication` | Authentication utilities                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `@btps/sdk/delegation`     | Delegation utilities                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `@btps/sdk/error`          | Error types and helpers                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `@btps/sdk/storage`        | Storage utilities                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `@btps/sdk/boundview`      | Since 1.2. Browser-safe: the [BoundView](../protocol/specifications/boundview/overview.md) schema, bindings, checks and limits only (`BtpBoundViewSchema`, `isPathData`, `boundValue`, `bindingProblem`, `markdownHidden`, `checkBoundView`, `keyFacts`, `boundViewResultOf`, `writtenValue`, `CONTRAST_WORK_LIMIT`, `KEY_FACTS_WORK_LIMIT`, `BTPS_FIELD_LIMITS` and the types), for a browser or app that draws or captures a BoundView without the rest of the SDK |

### What the crypto entry carries

`@btps/sdk/crypto`, and with it `decryptVerify`, imports no certificate library. An app that only signs, encrypts and decrypts documents never carries `pkijs` or `asn1js`, even where its bundler packs every import whether it is loaded or not (React Native's Metro, for example). Minified, the entry is about 233 KB.

Since 1.2, `pkijs` and `asn1js` come only with the timestamp functions of `@btps/sdk/trust` that read a whole token: `timestampRequest`, `timestampTokenOf`, `timestampFacts` and `cosignatureTimestampsProblem`. They are loaded only when one of them is used. The opening check that `decryptVerify` runs, `statementTimestampProblem`, reads only a token's time, without them. See [timestamps](./apiReference.md#timestamprequest-timestamptokenof-timestampfacts).

---

## 📁 File Structure Overview

Your installed `node_modules/@btps/sdk` will contain, beside `bin/` and `CHANGELOG.md`:

```
dist/
├── index.js                  ← Main entry (@btps/sdk)
├── index.d.ts                ← Type declarations
├── core/
│   ├── trust/
│   │   └── index.js         ← @btps/sdk/trust
│   ├── crypto/
│   │   └── index.js         ← @btps/sdk/crypto
│   ├── error/
│   │   └── index.js         ← @btps/sdk/error
│   ├── authentication/
│   │   └── index.js         ← @btps/sdk/authentication
│   ├── delegation/
│   │   └── index.js         ← @btps/sdk/delegation
│   ├── server/schemas/
│   │   └── boundView.js     ← @btps/sdk/boundview
│   └── storage/
│       └── index.js         ← @btps/sdk/storage
├── client/
│   └── index.js             ← @btps/sdk/client
└── server/
    ├── index.js             ← @btps/sdk/server
    └── libs/
        └── index.js         ← @btps/sdk/server/core
```

---

## 🧪 TypeScript Support

- Full TypeScript declarations are included.
- All types and interfaces are available for import.

---

## ✨ Utility Examples

### Generate a Key Pair

```js
import { getBTPKeyPair } from '@btps/sdk/crypto';
const { publicKey, privateKey } = getBTPKeyPair(); // RSA, 2048 bits by default
```

### Sign and Encrypt a Document

```js
import { signEncrypt } from '@btps/sdk/crypto';
const { payload, error } = await signEncrypt(
  'pay$client.com',
  { accountName: 'billing', domainName: 'vendorcorp.com', pemFiles: { publicKey, privateKey } },
  {
    version: '1.1.0', // or artifactVersion({ type, document }) from @btps/sdk/server
    type: 'BTPS_DOC',
    from: 'billing$vendorcorp.com',
    to: 'pay$client.com',
    selector: 'btps1', // the selector your own key is published under
    document: invoice,
  },
  {
    signature: { algorithmHash: 'sha256' },
    encryption: { algorithm: 'aes-256-gcm', mode: 'standardEncrypt' },
  },
);
```

### Use a Trust Store

```js
import { JsonTrustStore } from '@btps/sdk/trust';
const trustStore = new JsonTrustStore({ connection: './trust.json' });
const allTrusts = await trustStore.getAll();
```

### Use Storage Utilities

```js
import { computeId } from '@btps/sdk';
import { JsonIdentityStore } from '@btps/sdk/storage';
const identityStore = new JsonIdentityStore({ connection: './identities.json' });
const publicKey = await identityStore.getPublicKeyRecord(computeId('alice$saas.com'));
```

---

## ESM-Only

- This SDK is **ESM-only**. Use `import`/`export` syntax.
- No CommonJS (`require()`) support.

---

## Command Line

The package installs one command, `btps-verify-evidence`, which checks an agreement's evidence bundle offline (since 1.2). See [Evidence bundles](../features/evidenceBundles.md).

---

## Scripts & Development

- `yarn build` — Build the SDK
- `yarn test` — Run tests
- `yarn dev` — Start in development mode
- `yarn verify:btps-vectors` — Run the BTPS golden vectors (`test/vectors/`) against every runtime driver and the SDK source tree; see `packages/verify-btps-vectors/README.md`

---

## 🛠 Build & Contribution

This project is built with:

- TypeScript
- esbuild (ESM output only)
- `tsc` for type declarations
- No `require()` or CommonJS support

To build locally:

```bash
yarn build
```
