---
title: Trust Record
sidebar_label: Trust Record
slug: trust-record
---

# BTPS Trust Record

## Overview

The BTPS protocol uses a trust system to ensure that only approved and verified senders can deliver important business documents (like invoices or bills) to your company. This trust system is designed to be secure, easy to manage, and flexible for both small businesses and large enterprises.

Trust records are the core data structures that maintain the state and history of trust relationships between organizations in the BTPS network.

---

## Trust Establishment Flow

```
+-------------------+         1. Trust Request         +--------------------+
|   Sender Company  |  ----------------------------->  |   Receiver Company |
| (billing$vendor)  |                                  |  (finance$vendor)  |
+-------------------+                                  +--------------------+
         |                                                      |
         |                     2. Receiver's server verifies    |
         |                        the request's signature with  |
         |                        the sender's key: from DNS,   |
         |                        else from the sender's host   |
         |                                                      |
         | 3. Receiver approves, rejects, or blocks sender      |
         |    and sends a signed trust response                 |
         |<-----------------------------------------------------|
         |                                                      |
         | 4. Sender's server accepts the response only if it   |
         |    holds a pending record for this request           |
         |                                                      |
         | 5. If approved, sender can send business documents   |
         |----------------------------------------------------->|
```

The receiver's server refuses a trust request while trust between the pair is already active, blocked, or before its `retryAfterDate`; the sender sees `BTP_ERROR_TRUST_NOT_ALLOWED`. Since 1.2, an active trust takes two kinds of request: a change, one at a time (see Permissions, below), and a renewal of a trust the requester ended, which names it by its `requestId` and is taken once (see [Renewing a trust](#renewing-a-trust)).

## Trust Record Structure

A BTPS trust record contains comprehensive information about a trust relationship between two organizations:

The vendor's own record of its trust with a client, once the client granted invoices and receipts. Its `id` is `computeTrustId('billing$vendorcorp.com', 'pay$client.com')`:

```json btps=record
{
  "id": "7cedf7a0bd8f21ab0f3d26cceebaa87e7ad177114ea51d23dc0123b4fe017e3d",
  "senderId": "billing$vendorcorp.com",
  "receiverId": "pay$client.com",
  "status": "accepted",
  "createdAt": "2025-01-15T10:30:00.000Z",
  "decidedBy": "pay$client.com",
  "decidedAt": "2025-01-15T11:00:00.000Z",
  "expiresAt": "2026-01-15T11:00:00.000Z",
  "publicKeyBase64": "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA...",
  "publicKeyFingerprint": "P3jb2C0c6XutGbtPyrDjDfY+M8IICzA5Ym8YkTZerAs=",
  "keyHistory": [
    {
      "fingerprint": "q7Lw0Zt2b8VdXc5Ko3Rj9Hs6Fe1Gm4Na8Pu2Ty5Wi0E=",
      "firstSeen": "2024-01-15T10:30:00.000Z",
      "lastSeen": "2025-01-10T15:45:00.000Z"
    }
  ],
  "privacyType": "encrypted",
  "requestId": "0d4f6a2e-8b1c-4e7a-9f3d-2c5b7a9e1f04",
  "permissions": {
    "requested": [
      { "name": "send:invoice", "required": true },
      { "name": "send:receipt", "required": false }
    ],
    "granted": ["send:invoice", "send:receipt"],
    "detailsHeld": [],
    "detailsShared": []
  }
}
```

### Trust Record Fields

**Core Identification:**

- `id`: Unique trust identifier - a 64-character SHA-256 hash, in lowercase hex, of `senderId:receiverId` in lower case (`computeTrustId`). This ensures:
  - **Directional uniqueness**: `billing$vendor.com:pay$client.com` ≠ `pay$client.com:billing$vendor.com`
  - **Collision resistance**: Suitable for billions of trust records without conflicts
  - **Database optimization**: 64-character hex string ideal for database indexing
  - **High throughput**: Supports >1M operations/second depending on infrastructure
  - **Deterministic**: Same input always produces the same ID
  - **Human-debuggable**: Clear hash format for logging and troubleshooting
  - **Explicit trust verification**: Used to verify trust in every protocol request, ensuring trust relationships are explicit and directional
- `senderId`: BTPS identity of the sender (e.g., `billing$vendorcorp.com`)
- `receiverId`: BTPS identity of the receiver (e.g., `pay$client.com`)

### Trust Directionality

The computed trust ID enforces **explicit, directional trust relationships**. This means:

- If Company A requests trust from Company B and B accepts, only A can send documents to B
- B cannot automatically send documents to A - this would require a separate trust request from B to A
- Trust relationships are **not bidirectional** by default
- This prevents spam and ensures each organization/individuals controls who can send them documents

**Example:** A phone company sends a trust request to an individual customer and the customer accepts. This means:

- ✅ Phone company can send bills to the customer
- ❌ Customer cannot send invoices to the phone company (would require separate trust request)
- This prevents customers from spamming the phone company with unwanted documents

**Status & Timeline:**

- `status`: Current trust status (`accepted`, `rejected`, `revoked`, `pending`, `blocked`)
- `createdAt`: Trust record creation timestamp (ISO format)
- `decidedBy`: Identity of the person/system that made the decision; empty on a `pending` record
- `decidedAt`: Decision timestamp (ISO format); empty on a `pending` record, and only there
- `expiresAt`: Trust expiration date (optional, ISO format)
- `retryAfterDate`: Date when retry is allowed for rejected/revoked trusts (optional)
- `metadata`: The platform's own data (optional)
- `requestId`: Since 1.2, the `id` of the trust request document the trust came from. A provider MUST write it on every trust between two identities it records, on both sides: the requester when it sends the request, the receiver when it records it. A renewal names a trust by it. It is optional for two kinds of record: one made before it existed, which cannot be renewed, and a device's record (`BtpsAuthentication`'s), which comes from no trust request and has none

**Cryptographic Information:**

- `publicKeyBase64`: Current public key in base64 format
- `publicKeyFingerprint`: SHA-256 fingerprint of current public key, in base64
- `keyHistory`: Array of previous public keys and their usage periods. Each entry's `firstSeen` is when that key came into use and `lastSeen` when it was retired. The current key came into use at the newest entry's `lastSeen`, or at `createdAt` if the key was never rotated; a device's maximum key age (`maxKeyAgeMs`, since 1.2) counts from then

**Privacy & Security:**

- `privacyType`: Agreed privacy level (`unencrypted`, `encrypted`, `mixed`)

**Permissions (since 1.2, optional):**

- `permissions`: what this trust permits, by name (see [Trust permissions](./specifications/transporter-artifact.md#trust-permissions)). A record without it is a 1.1 trust, which permits any document type.
  - `requested`: what the request asked for, `[{ name, required }]`
  - `granted`: the names the answer granted
  - `detailsHeld`: the other side's details this side holds, by name
  - `detailsShared`: this side's details the other side holds, by name
  - `pendingChange`: `{ requested, requestedAt }`, a change sent on an active trust, until it is answered

**The platform writes it; the BTPS server only reads it.** As with every other field here, the server never writes a trust record: the platform does, through its trust store, when it sends a request and when its user decides. It must save `permissions` then. `trustPermissionsFromRequest` and `trustPermissionsFromResponse` in `@btps/sdk/trust` compute what to save. The server reads it to check each answer: a `TRUST_RES` whose `granted` leaves out a required name, or arrives where the requester's record has no `permissions`, is refused (`BTP_ERROR_PERMISSION_REQUIRED`), and one granting a name never asked for is refused too (`BTP_ERROR_PERMISSION`). An accepted trust takes an answer only while a change is pending, checked against the change.

**Once a change is answered, the platform clears `pendingChange`,** whichever way it went, or the trust keeps taking answers to a change already decided:

- **Accepted:** save the record `trustPermissionsFromResponse` returns, which has no `pendingChange`. The new grant replaces the old one.
- **Rejected:** keep the current permissions and remove `pendingChange`, so the trust runs on its old grant.

**A change is taken on an active trust, one at a time.** A `TRUST_REQ` with `change: true` is taken only while the receiver's record of that trust, from that sender, is active; a 1.1 trust without `permissions` takes one too, to move to permissions. Any other trust request on an active trust is refused, except a renewal naming the trust's `requestId` ([Renewing a trust](#renewing-a-trust)), as is a change to a trust that is not active (none, pending, blocked, rejected, expired, or before its `retryAfterDate`). The receiving platform saves a change it takes as `pendingChange` on its own record until its user answers, and a second change is refused until then. All of these read "not allowed" on the wire.

---

## Trust Status Types

### Active Statuses

- **`accepted`**: Trust relationship is active and sender can deliver documents
- **`pending`**: Trust request received, awaiting decision from receiver

### Inactive Statuses

- **`rejected`**: Trust request denied, sender cannot send documents
- **`revoked`**: Previously accepted trust has been terminated
- **`blocked`**: Sender permanently blocked, no future requests allowed

### Status Transitions

```
pending → accepted    (Trust approved)
pending → rejected    (Trust denied)
pending → blocked     (Sender blocked)
accepted → revoked    (Trust terminated)
accepted → pending    (A renewal naming the trust's requestId, since 1.2)
rejected → pending    (New request after retry period)
revoked  → pending    (New request after retry period)
```

**Important Rules:**

- Only one trust record can exist per sender-receiver pair
- A new trust request is refused while trust is active, blocked, or before `retryAfterDate`; after a rejection or revocation it is allowed once that date has passed. Since 1.2, an active trust takes a change, one at a time (above), and a renewal naming its `requestId`, taken once (below)
- Trust decisions are final until manually changed by the receiver
- Blocked senders cannot send new trust requests

### Renewing a trust

Since 1.2. A requester can end a trust on its own side, and its provider then refuses its sends on it. The receiver's provider is not told: it still holds the trust as active, and refuses a new request as already active (`BTP_ERROR_TRUST_ALREADY_ACTIVE`). That refusal stays, because it stops a sender asking again and again. To ask again, the requester names the trust it ended in `renews` on its new request: the trust's `requestId`.

```mermaid
sequenceDiagram
    participant A as Requester's provider
    participant B as Receiver's provider
    Note over A: A ends the trust on its own side (revoked)
    Note over B: B still holds it accepted, requestId req-1
    A->>B: TRUST_REQ (id req-2), no renews
    B-->>A: refused, already active
    A->>B: TRUST_REQ (id req-2, renews req-1)
    Note over B: active and requestId is req-1: taken
    Note over B: records it pending, requestId req-2
    B-->>A: delivered
    A->>B: TRUST_REQ (renews req-1) again
    B-->>A: refused: no active trust keeps req-1
    B->>A: TRUST_RES accepted (id req-2)
    Note over A,B: the trust works again
```

- The receiver takes a renewal only while its record is active and keeps that same `requestId`; a blocked record and a `retryAfterDate` not yet passed still refuse it.
- It records the renewal as a new pending request under the new request's `id`, so a repeat naming the old id is refused: a renewal works once per trust.
- A renewal is a whole new request. It asks for the permissions it wants, and the receiver answers it afresh. Nothing carries over from the ended trust: no permissions, no grants, no expiry.
- A record without `requestId` cannot be renewed: that pair waits for the trust to expire.

The rules as MUSTs are on [Transporter Artifact](./specifications/transporter-artifact.md#renewing-a-trust).

---

## Key History Management

BTPS maintains a complete history of public keys used by each identity:

```json sketch
{
  "keyHistory": [
    {
      "fingerprint": "q7Lw0Zt2b8VdXc5Ko3Rj9Hs6Fe1Gm4Na8Pu2Ty5Wi0E=",
      "firstSeen": "2024-01-15T10:30:00.000Z",
      "lastSeen": "2025-01-10T15:45:00.000Z"
    },
    {
      "fingerprint": "MKuYNEiUPBKA3VWHwxjZgEgC6axgI3wq9J60E6Yq/ys=",
      "firstSeen": "2025-01-10T15:45:00.000Z",
      "lastSeen": "2025-01-15T10:30:00.000Z"
    }
  ]
}
```

Each entry's `firstSeen` is when that key came into use (since 1.2; in 1.1 it was the time of its last refresh), and `lastSeen` when it was retired, so each key's `firstSeen` is the `lastSeen` of the key before it.

**Key History Purpose:**

- **Audit Trail**: Complete record of all keys used by an identity
- **Key Rotation**: Track when keys were changed and why
- **Security Analysis**: Detect suspicious key changes or compromises
- **Compliance**: Maintain records for regulatory requirements

**Key Rotation Process** (a device's record):

1. The device generates a new key pair
2. It refreshes with a `keyProof` signed by the new key (`BtpsAuthentication.rotateKey`)
3. `BtpsAuthentication` moves its record to the new key, and adds the old one to `keyHistory`
4. `keyRotated` fires, and the device signs with the new key from then on

An identity's own keys rotate through its [key chain](./specifications/key-rotation.md), served by its host, not through this record.

---

## Privacy Types

BTPS supports three privacy levels for document exchange:

### `unencrypted`

- Documents sent without encryption
- Suitable for non-sensitive information
- Fastest processing and lowest overhead
- **Use case**: Public announcements, general communications

### `encrypted`

- All documents encrypted end-to-end
- Maximum security and privacy
- Higher processing overhead
- **Use case**: Financial documents, sensitive business data

### `mixed`

- Selective encryption based on document type
- Balance between security and performance
- Documents marked as sensitive are encrypted
- **Use case**: Mixed document types with varying sensitivity

---

## Detailed Trust Flow

1. **Trust Request Initiation**

   - Sender creates trust request with business details
   - Request includes: company name, contact info, reason, privacy preferences
   - Request signed with sender's private key

2. **Identity Verification**

   - Receiver's BTPS server queries sender's DNS TXT record
   - Verifies public key and server endpoint
   - Validates cryptographic signature on trust request

3. **Trust Record Creation (Anti-Spam Protection)**

   - Unique trust ID generated: `senderId:receiverId`
   - Current timestamp and request details recorded, with `requestId`, the request document's `id` (since 1.2)
   - Public key and fingerprint stored
   - Privacy type to be agreed upon
   - Status set to `pending`
   - **Anti-spam protection**: `retryAfterDate` set to prevent trust request spam
   - **Recommended cooling-off period**: 24 hours (1 day) from request receipt
   - **Purpose**: Rejects duplicate trust requests from same sender within the cooling-off period

4. **Trust Decision**

   - Receiver reviews trust request and sender information
   - Decision options: accept, reject, or block
   - Trust record updated with appropriate status

5. **Trust Record Finalization**

   - Decision timestamp and decision maker recorded
   - Trust expiration date set (if applicable)
   - Final trust record stored in trust store

6. **Document Exchange**
   - If accepted, sender can send documents
   - All documents verified against trust record
   - Privacy level enforced based on agreed type

---

## Trust Record Lifecycle

### 1. **Creation Phase**

```
Trust Request (sender keeps a pending record) → Identity Verification → Pending Record at the receiver → Decision → Trust Response → Status at both sides
```

### 2. **Active Phase**

```
Document Exchange → Key Rotation → Expiry Extension
```

### 3. **Maintenance Phase**

```
Status Updates → Key History Updates → Expiration Management
```

### 4. **Termination Phase**

```
Revocation → Blocking → Record Archival
```

---

## Trust Store Implementation

### File-Based Trust Store

`JsonTrustStore` keeps its records as one JSON array, or under the key its `entityName` names:

```json sketch
{
  "trusts": [
    {
      "id": "7cedf7a0bd8f21ab0f3d26cceebaa87e7ad177114ea51d23dc0123b4fe017e3d",
      "senderId": "billing$vendorcorp.com",
      "receiverId": "pay$client.com",
      "status": "accepted",
      "createdAt": "2025-01-15T10:30:00.000Z",
      "decidedBy": "pay$client.com",
      "decidedAt": "2025-01-15T11:00:00.000Z",
      "expiresAt": "2026-01-15T11:00:00.000Z",
      "publicKeyBase64": "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA...",
      "publicKeyFingerprint": "P3jb2C0c6XutGbtPyrDjDfY+M8IICzA5Ym8YkTZerAs=",
      "keyHistory": [],
      "privacyType": "encrypted",
      "requestId": "0d4f6a2e-8b1c-4e7a-9f3d-2c5b7a9e1f04"
    }
  ]
}
```

### Database Trust Store

- **Primary Key**: `id` (trust identifier)
- **Indexes**: `senderId`, `receiverId`, `status`, `createdAt`
- **Since 1.2**: a `requestId` column, written on every trust between two identities (a device's record has none); a renewal is matched by it
- **Constraints**: Unique `senderId:receiverId` combination
- **Audit Trail**: Separate table for trust status changes

---

## Security Considerations

### Trust Record Security

- **Immutable History**: Key history cannot be modified once recorded
- **Cryptographic Verification**: All trust decisions cryptographically signed
- **Audit Logging**: Complete audit trail of all trust operations
- **Access Control**: Trust records protected by appropriate access controls

### Key Management

- **Key Rotation**: Regular key updates for security
- **Key Validation**: Verification of key authenticity via DNS
- **Compromise Response**: Immediate key revocation procedures
- **Backup Keys**: Secure backup of critical keys

### Trust Decision Security

- **Multi-Factor Authentication**: For sensitive trust decisions
- **Approval Workflows**: Multi-step approval for high-value relationships
- **Rate Limiting**: Prevent trust request spam
- **Monitoring**: Real-time monitoring of trust operations

---

## Compliance & Audit

### Regulatory Compliance

- **Data Retention**: Trust records retained for required periods
- **Privacy Protection**: Compliance with GDPR, CCPA, etc.
- **Financial Regulations**: SOX, PCI-DSS compliance for financial data
- **Industry Standards**: ISO 27001, SOC 2 compliance

### Audit Requirements

- **Trust Decision Audit**: Who made what decision when
- **Key Change Audit**: Complete history of cryptographic key changes
- **Access Audit**: Who accessed trust records and when
- **Compliance Reporting**: Automated compliance reporting

---

## Best Practices

### Trust Management

- **Regular Reviews**: Periodic review of trust relationships
- **Expiration Management**: Proactive management of trust expirations
- **Cleanup Procedures**: Removal of obsolete trust records
- **Documentation**: Clear documentation of trust policies

### Security Practices

- **Principle of Least Privilege**: Minimal trust for maximum security
- **Regular Key Rotation**: Scheduled key updates
- **Incident Response**: Clear procedures for trust compromises
- **Monitoring**: Continuous monitoring of trust operations

### Operational Practices

- **Automated Workflows**: Automated trust approval for known partners
- **Manual Review**: Manual review for new or high-risk relationships
- **Escalation Procedures**: Clear escalation for trust issues
- **Training**: Regular training on trust management procedures

---

## Why Trust Records Matter

- **Fraud Prevention**: Only approved senders can deliver documents
- **Spam Reduction**: Eliminates unwanted or fake invoices
- **Compliance**: Maintains audit trails for regulatory requirements
- **Security**: Cryptographic verification of all communications
- **Automation**: Enables automated trust management workflows
- **Scalability**: Scales from small businesses to global enterprises

---

**Legend:**

- **Trust Record**: Complete data structure containing trust relationship information
- **Trust Status**: Current state of the trust relationship
- **Key History**: Complete record of cryptographic keys used by an identity
- **Privacy Type**: Agreed level of encryption for document exchange
- **Trust Store**: Storage system for trust records (file or database)
- **Audit Trail**: Complete history of all trust-related operations
