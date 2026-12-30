---
title: Trust permissions
sidebar_label: Trust permissions
slug: trust-permissions
---

# Trust permissions

> **Since 1.2.** The permission fields travel in `1.2.0` artifacts only.

**What it is.** A trust request lists exactly what it asks for, the way an app's sign-in screen shows what it will get, and the receiver grants all of it or part of it:

- **what may be sent**: one `send:` name per document type (`send:invoice`, `send:receipt`, `send:payslip`, `send:letter`, `send:agreement`);
- **which details each side holds of the other**: one `detail:` name per detail (`detail:legalName`, `detail:profile`, `detail:email`, `detail:phone`, `detail:address`, `detail:taxNo`, `detail:dob`, `detail:registrationNumber`);
- **required or optional**: a grant that leaves out a required name is refused; an optional one may be left out.

**Why.** A receiver sees what it agrees to, can say yes to invoices and no to letters, and both sides know which details they may hold and later refresh ([Details refresh](./detailsRefresh.md)). Each name travels on the envelope, **signed and readable**, so the receiving server checks it on arrival without decrypting anything. The **values** (a date of birth, an address) are in the document, always encrypted.

A trust without permissions (one made before 1.2, or with a 1.1 provider) is all or nothing: any document type, no details by name. A `1.2.0` request always says what it asks for: one without `permissions` is refused on arrival, and a request for everything goes as `1.1.0`, which every server still takes.

## The flow

```mermaid
sequenceDiagram
    autonumber
    participant V as Vendor's platform
    participant VS as Vendor's BTPS server
    participant CS as Client's BTPS server
    participant C as Client's platform
    V->>V: trustPermissionsFromRequest: save the request on its own record (pending)
    V->>CS: TRUST_REQ with permissions, entityType, given (signed, values encrypted)
    CS->>CS: names and kinds checked on arrival
    CS-->>V: 200: taken
    CS->>C: handed to the platform
    C->>C: the user grants all or part
    C->>VS: TRUST_RES accepted, with granted and entityType, values of granted details encrypted
    VS->>VS: granted checked against the vendor's own record (required names, nothing extra)
    VS-->>C: 200: taken
    C->>C: trustPermissionsFromResponse: save the responder's record
    VS->>V: handed to the platform
    V->>V: trustPermissionsFromResponse: save the requester's record
```

The server **only reads** trust records; the platform writes them, with the two helpers. A record's `permissions` is what every later check reads.

## The request

The vendor asks for invoices (required) and receipts (optional), and for the client's legal name (required) and address (optional). It gives the same details of its own, in `given`; its values travel in the encrypted document.

```json btps=transporter
{
  "version": "1.2.0",
  "id": "4c1b2a40-1d7e-4f38-9a3a-5b6f2c7d8e90",
  "issuedAt": "2026-11-08T00:00:00.000Z",
  "type": "TRUST_REQ",
  "from": "billing$vendor.example",
  "to": "pay$client.example",
  "selector": "btps1",
  "permissions": [
    { "name": "send:invoice", "required": true },
    { "name": "send:receipt", "required": false },
    { "name": "detail:legalName", "required": true },
    { "name": "detail:address", "required": false }
  ],
  "entityType": "organisation",
  "given": ["detail:legalName", "detail:address"],
  "document": "BASE64-OF-THE-ENCRYPTED-DOCUMENT",
  "encryption": {
    "algorithm": "aes-256-gcm",
    "encryptedKey": "BASE64-KEY",
    "iv": "BASE64-IV",
    "type": "standardEncrypt",
    "authTag": "BASE64-TAG"
  },
  "signature": {
    "algorithmHash": "sha256",
    "value": "BASE64-SIGNATURE",
    "fingerprint": "BASE64-FINGERPRINT"
  }
}
```

Opened, the document gives each name in `given` its value: in the request's own field where there is one (`detail:legalName` is `name`, `detail:address` is `address`), otherwise in `own`, by name.

```json btps=document:TRUST_REQ
{
  "id": "4c1b2a40-1d7e-4f38-9a3a-5b6f2c7d8e90",
  "name": "Vendor Pty Ltd",
  "email": "billing@vendor.example",
  "reason": "To send you invoices",
  "phone": "+61 2 0000 0000",
  "address": "1 Example Street, Sydney NSW 2000"
}
```

### What it gives back

A request says what it asks for and what it gives (`given`), and the receiver sees both. BTPS refuses no request for what it gives back: nothing is shared until the receiver grants the request, so the receiver's grant is what decides. A platform may hold requests to a rule of its own, or leave each user to decide ([Holding requests to your own rule](#holding-requests-to-your-own-rule)).

Either kind may ask for, give or grant any detail: a person may give `detail:registrationNumber` (a sole trader's ABN, for example), and an organisation may give `detail:dob`.

## The answer

The client grants the required names and one optional one: invoices and the legal name, and receipts, but not the address. Its `entityType` says what owns its address, and the document holds the value of each granted detail.

```json btps=transporter
{
  "version": "1.2.0",
  "id": "8a2e5f10-3b4c-4d6e-8f90-a1b2c3d4e5f6",
  "issuedAt": "2026-11-08T00:05:00.000Z",
  "type": "TRUST_RES",
  "from": "pay$client.example",
  "to": "billing$vendor.example",
  "selector": "btps1",
  "granted": ["send:invoice", "send:receipt", "detail:legalName"],
  "entityType": "person",
  "document": "BASE64-OF-THE-ENCRYPTED-DOCUMENT",
  "encryption": {
    "algorithm": "aes-256-gcm",
    "encryptedKey": "BASE64-KEY",
    "iv": "BASE64-IV",
    "type": "standardEncrypt",
    "authTag": "BASE64-TAG"
  },
  "signature": {
    "algorithmHash": "sha256",
    "value": "BASE64-SIGNATURE",
    "fingerprint": "BASE64-FINGERPRINT"
  }
}
```

```json btps=document:TRUST_RES
{
  "id": "res-1",
  "decision": "accepted",
  "decidedAt": "2026-11-08T00:05:00.000Z",
  "decidedBy": "pay$client.example",
  "details": { "detail:legalName": "Robert Smith" }
}
```

## What each side saves

`trustPermissionsFromRequest` and `trustPermissionsFromResponse` (`@btps/sdk/trust`) compute the records. The vendor's own record of the trust, once the answer is taken:

```json btps=permissions
{
  "requested": [
    { "name": "send:invoice", "required": true },
    { "name": "send:receipt", "required": false },
    { "name": "detail:legalName", "required": true },
    { "name": "detail:address", "required": false }
  ],
  "granted": ["send:invoice", "send:receipt", "detail:legalName"],
  "detailsHeld": ["detail:legalName"],
  "detailsShared": ["detail:legalName", "detail:address"]
}
```

`detailsHeld` are the details this side holds of the other; `detailsShared` the details it gave. The client's record is the mirror image: it holds the vendor's legal name and address, and shared its own legal name.

## The code

### Vendor: ask, from a platform's server

As the permissions journey does (`tests/e2e/permissions.e2e.test.ts`): save the request on the vendor's own record, then sign and send it.

```ts
import { signEncrypt } from '@btps/sdk/crypto';
import { BtpsTransporter } from '@btps/sdk/client';
import type { BTPTransporterArtifact } from '@btps/sdk/server';
import {
  computeTrustId,
  trustPermissionsFromRequest,
  type BTPTrustPermissions,
} from '@btps/sdk/trust';

const permissions: BTPTrustPermissions = [
  { name: 'send:invoice', required: true },
  { name: 'send:receipt', required: false },
  { name: 'detail:legalName', required: true },
  { name: 'detail:address', required: false },
];
const issuedAt = new Date().toISOString();
// The request document's id, kept on the record as requestId (since 1.2, on every trust between two identities).
const requestId = crypto.randomUUID();

// The requester's own record: pending until answered.
await trustStore.create(
  {
    senderId: vendor,
    receiverId: client,
    status: 'pending',
    requestId,
    // ...the rest of the trust record
    permissions: trustPermissionsFromRequest({ permissions, issuedAt }),
  },
  computeTrustId(vendor, client),
);

const { payload, error } = await signEncrypt(
  client,
  { accountName: 'billing', domainName: 'vendor.example', pemFiles: vendorKeys },
  {
    version: '1.2.0',
    type: 'TRUST_REQ',
    from: vendor,
    to: client,
    selector: 'btps1',
    issuedAt,
    permissions,
    entityType: 'organisation',
    given: ['detail:legalName', 'detail:address'],
    document: {
      id: requestId,
      name: 'Vendor Pty Ltd',
      email: 'billing@vendor.example',
      reason: 'To send you invoices',
      phone: '+61 2 0000 0000',
      address: '1 Example Street, Sydney NSW 2000',
    },
  },
  {
    signature: { algorithmHash: 'sha256' },
    encryption: { algorithm: 'aes-256-gcm', mode: 'standardEncrypt' },
  },
);
if (error) throw error;
const { response } = await new BtpsTransporter({}).transport(
  client,
  payload as BTPTransporterArtifact,
);
```

`signEncrypt` asks the receiver's server its version first. To a 1.1 server the request goes as 1.1 allows, without the permission fields, and the result says so in `shaped` ([Protocol versions](./versions.md)).

### Vendor: ask, from a device

A device sends the same request through its provider with `trust.request`'s options; the agent checks the artifact as its provider will before it goes.

```ts
const result = await agent.command(
  'trust.request',
  'pay$client.example',
  {
    id: crypto.randomUUID(),
    name: 'Vendor Pty Ltd',
    email: 'billing@vendor.example',
    reason: 'To send you invoices',
    phone: '+61 2 0000 0000',
    address: '1 Example Street, Sydney NSW 2000',
  },
  {
    permissions,
    entityType: 'organisation',
    given: ['detail:legalName', 'detail:address'],
    encryption: { algorithm: 'aes-256-gcm', mode: 'standardEncrypt' },
  },
);
```

### Client: grant, and save

The client grants from what was asked. Its platform answers, then saves its own record from the request it received:

```ts
import {
  computeTrustId,
  trustPermissionsFromResponse,
  type BTPPermissionName,
} from '@btps/sdk/trust';

const granted: BTPPermissionName[] = ['send:invoice', 'send:receipt', 'detail:legalName'];
// Sent like the request: type 'TRUST_RES', with `granted` and `entityType` on the envelope.
const answer = {
  version: '1.2.0',
  type: 'TRUST_RES',
  from: client,
  to: vendor,
  selector: 'btps1',
  granted,
  entityType: 'person',
  document: {
    id: 'res-1',
    decision: 'accepted',
    decidedAt: new Date().toISOString(),
    decidedBy: client,
    details: { 'detail:legalName': 'Robert Smith' },
  },
};

// Once the vendor's server has taken it, each side saves its record.
// Undefined when the answer has no `granted` or the request no `permissions`: a 1.1 trust.
const records = trustPermissionsFromResponse({ granted }, request);
if (!records) throw new Error('not a trust with permissions');
await trustStore.update(computeTrustId(vendor, client), {
  status: 'accepted',
  permissions: records.responder, // the client's; the vendor saves records.requester
});
```

## Holding requests to your own rule

BTPS passes every trust request and answer whose signature, trust and shape check out. Anything about what a party asks for, gives or grants is the platform's decision, or its user's. So BTPS refuses no request for what it gives back for what it asks. Nothing is shared until the receiver grants the request, so the receiver is protected by its own decision. Whether a request must give back what it asks is a policy, not something two providers need to agree on to talk, so it is each platform's to decide, or its users'. One platform holds every request to a rule. Another shows each user what a request gives back and lets them choose: a user may be glad to share their date of birth with a person who did not share theirs.

`detailsOwed` (`@btps/sdk/trust`) lists the details a request asks for and does not give back, as `{ asked, owed }`. Between a person and an organisation, it counts `detail:dob` and `detail:registrationNumber` as each other's return. That is only how the helper counts, for a platform that wants that rule, not a protocol rule. The list is empty when the request gives back everything it asks. It enforces nothing.

```ts
import { detailsOwed } from '@btps/sdk/trust';

const owed = detailsOwed(
  [
    { name: 'send:invoice', required: true },
    { name: 'detail:phone', required: true },
    { name: 'detail:registrationNumber', required: false },
  ],
  'person', // the asker's entityType
  [], // what it gives (given)
);
// [{ asked: 'detail:phone', owed: 'detail:phone' },
//  { asked: 'detail:registrationNumber', owed: 'detail:dob' }]
```

### Refuse it before it reaches your user

A `before` `onArtifact` middleware runs after the server's own checks and before your Transporter handler. Refuse the request there with `res.sendError`, and it never reaches your handler or your user. The rule below is one a platform might choose: a person asking an organisation gives nothing back, and any other request gives back what it asks. Your platform knows whether its own receiver (`artifact.to`) is a person or an organisation, from its own records.

```ts check
import { BTP_ERROR_VALIDATION } from '@btps/sdk/error';
import type { BTPEntityType, MiddlewareDefinition } from '@btps/sdk/server';
import { detailsOwed } from '@btps/sdk/trust';

// Your own records: whether one of your addresses is a person or an organisation.
export type KindOf = (address: string) => Promise<BTPEntityType | undefined>;

export const giveBackRule = (kindOf: KindOf): MiddlewareDefinition<'before', 'onArtifact'> => ({
  phase: 'before',
  step: 'onArtifact',
  handler: async (req, res) => {
    if (req.data.type !== 'transporter') return;
    const artifact = req.data.artifact;
    if (artifact.type !== 'TRUST_REQ' || !artifact.permissions || !artifact.entityType) return;
    // This platform's rule: a person asking an organisation gives nothing back.
    if (artifact.entityType === 'person' && (await kindOf(artifact.to)) === 'organisation') return;
    const [owed] = detailsOwed(artifact.permissions, artifact.entityType, artifact.given);
    if (owed) {
      // A plain object, so the sender is told this message, with the BTPS code and status.
      res.sendError({
        ...BTP_ERROR_VALIDATION,
        message: `${BTP_ERROR_VALIDATION.message}: asks for ${owed.asked} without giving ${owed.owed}`,
      });
    }
  },
});
```

Return it from your middleware file (`btps.middleware.mjs`) beside your other middleware, for example `giveBackRule(accounts.kindOf)` ([Middleware](../server/middlewares.md)). The sender is told `BTP_ERROR_VALIDATION` (400) with your message, so it knows which detail it did not give. Send a plain object like this one, not a `BTPErrorException`: a thrown or caught error keeps its detail on your server ([What a sender is told of an error](./platformChecks.md#what-a-sender-is-told-of-an-error)).

### Let the user decide

Take every request, as you do today: your Transporter handler stores it as a pending trust request. When your app shows the request, it shows what the request asks for and what it gives back, and the user accepts or declines.

```ts check
import type { BTPTransporterArtifact } from '@btps/sdk/server';
import { detailsOwed } from '@btps/sdk/trust';

// Your app's words for each detail.
const words: Record<string, string> = {
  'detail:phone': 'phone number',
  'detail:email': 'email',
  'detail:address': 'address',
  'detail:dob': 'date of birth',
  'detail:registrationNumber': 'registration number',
};
const word = (name: string) => words[name] ?? name;

// `sender` is the name in the opened request, e.g. "Sam asks for your phone number and gives nothing back".
export function whatItGivesBack(request: BTPTransporterArtifact, sender: string): string[] {
  if (!request.permissions || !request.entityType) return [];
  return detailsOwed(request.permissions, request.entityType, request.given).map(
    ({ asked, owed }) =>
      asked === owed
        ? `${sender} asks for your ${word(asked)} and gives nothing back`
        : `${sender} asks for your ${word(asked)} and gives no ${word(owed)} of its own`,
  );
}
```

:::note
A Transporter handler cannot choose the answer the sender gets. If it throws, the sender is told a generic 500 and may send the request again. To refuse a request, use the middleware above, not a throw in the handler.
:::

## Changing a trust later

Either side of an active trust can ask for a different set later: a `TRUST_REQ` with `change: true`, listing the **whole** set now wanted. An active trust takes one other request: a renewal of a trust its requester ended, which names it by its `requestId` ([Renewing a trust](../protocol/specifications/transporter-artifact.md#renewing-a-trust)). A renewal is a new request, not a change.

- The receiving platform saves a change it takes as `pendingChange` on its own record, until its user answers. `trustPermissionsFromRequest(request, current)` does this for the requester's record: the trust keeps running on its old grant meanwhile.
- **One at a time:** a second change while one is pending is refused, as is a change to a trust that is not active.
- The answer is an ordinary accepted `TRUST_RES`, whose `granted` is checked against the pending change.

The permissions journey adds `send:letter` and `detail:email` to a trust that granted `send:invoice`, then removes all but `send:letter`; after each answer, exactly the granted sends and details are taken.

## Errors

Each refusal below reaches the sender as itself, with its code, so a platform can tell its user what to fix. The one exception is the state of a trust: those refusals all read `BTP_ERROR_TRUST_NOT_ALLOWED`.

| Code                            | Status | Who refuses                                 | When                                                                                                                                                                                                                                                                |
| ------------------------------- | ------ | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BTP_ERROR_VALIDATION`          | 400    | the receiving server, on arrival            | a name that is not the protocol's, a name twice, a `1.2.0` request without `permissions`, `permissions` without a `send:` name, `permissions` or `granted` without `entityType`, values on a readable request or answer                                             |
| `BTP_ERROR_VALIDATION`          | 400    | `decryptVerify`, when the platform opens it | values that do not match their names, or not in their shapes                                                                                                                                                                                                        |
| `BTP_ERROR_PERMISSION_REQUIRED` | 403    | the requester's server, on the answer       | a required name not granted, or a record it cannot check                                                                                                                                                                                                            |
| `BTP_ERROR_PERMISSION`          | 403    | the requester's server, on the answer       | a name granted that was never asked for                                                                                                                                                                                                                             |
| `BTP_ERROR_TRUST_NOT_ALLOWED`   | 403    | the receiving server                        | a plain request on an active trust (it takes a change, or a renewal naming its `requestId`), a change to a trust that is not active, or a second change while one is pending. All read "not allowed" on the wire, so a stranger learns nothing of the trust's state |
| `BTP_ERROR_VERSION_UNSUPPORTED` | 400    | the sender's own SDK                        | a request to a 1.1 server with `versionFallback: false`                                                                                                                                                                                                             |

## Protocol and platform

| The protocol (the server)                                                       | The platform (you)                                                                                                                    |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| checks every name and kind on arrival                                           | decides what to ask for, and shows the user what is asked                                                                             |
| refuses no request for what it gives back                                       | decides whether a request must give back what it asks, or leaves it to its user ([your own rule](#holding-requests-to-your-own-rule)) |
| checks an answer's `granted` against the requester's record                     | saves both records, with `trustPermissionsFromRequest` and `trustPermissionsFromResponse`                                             |
| refuses a send whose type is not granted ([Document types](./documentTypes.md)) | answers the user's grant, all or part                                                                                                 |
| refuses a second pending change                                                 | saves `pendingChange` and answers it when the user does                                                                               |

Helpers in `@btps/sdk/trust`: `trustRequestProblem`, `trustResponseProblem` (the values, once opened), `trustGrantProblem` (a grant against a record), `trustPermissionsFromRequest`, `trustPermissionsFromResponse`, `detailsOwed` (what a request gives nothing back for), `DOCUMENT_TYPES`, `SEND_PERMISSIONS`, `DETAIL_PERMISSIONS`. The rules in full: [Trust permissions](../protocol/specifications/transporter-artifact.md#trust-permissions).
