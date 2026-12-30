---
title: Protocol Specification Overview
sidebar_label: Overview
---

# BTPS Protocol Specifications

## Overview

The BTPS (Billing Trust Protocol Secure) specification defines a standardized protocol for secure, trust-based document exchange between organizations. This protocol establishes cryptographic identity verification, trust management, and secure message transmission to prevent invoice fraud and enable automated, auditable billing workflows. BTPS uses DNS-based identity resolution, public-key cryptography, and TLS transport to create a federated network where only trusted parties can exchange sensitive billing documents.

## Core Protocol Components

### Identity & Discovery

- **DNS-based Identity Resolution**: Public keys and server endpoints published via DNS TXT records
- **Cryptographic Verification**: All messages signed and verified using public-key cryptography
- **Trust Management**: Explicit trust relationships required before document exchange

### Message Security

- **End-to-End Encryption**: Sensitive documents encrypted with AES-256-GCM
- **Digital Signatures**: SHA-256 signatures for message authenticity and integrity
- **TLS Transport**: All communication secured with TLS 1.3

### Document Types

- **Trust Requests**: Establish trust relationships between organizations, and since 1.2 say what may travel on them ([trust permissions](./transporter-artifact.md#trust-permissions))
- **Trust Responses**: Accept, reject, or block trust requests
- **Documents**: invoices, receipts, payslips and letters, and since 1.2 agreements, which their signers accept or decline
- **Events**: what happens to an invoice after it is sent (paid, disputed, refunded, and since 1.2 withdrawn), and since 1.2 an agreement's answers
- **Details refresh** (since 1.2): a notice that details changed, a request for them, and the answer

---

## Identity Address Format

BTPS uses email-like addressing for organizational identities:

```
<username>$<domain>
```

**Examples:**

- `billing$vendorcorp.com`
- `pay$client.com`
- `accounts$enterprise.org`
- `subdomain.accounts$vendor.com`
- `pay.john$vendor.com`

An address has exactly one separator, and:

- **The username** is letters `a`–`z`, digits, `.`, `_` and `-`, up to 64 characters.
- **The domain** follows DNS's rules: at least two labels separated by `.`, each label letters, digits and `-` (1 to 63 characters, not starting or ending with `-`), up to 253 characters in all. An international domain is written in its `xn--` form, e.g. `billing$xn--bcher-kva.example` for `bücher.example`.
- **Letters compare without case**, as in DNS: `Billing$Vendor.com` is the same address as `billing$vendor.com`.

Every limit in the protocol, addresses included, is listed on [Limits](./limits.md).

So `alice$saas.example$evil.example`, `alice$$saas.example`, `alice:x$saas.example` and `bіlling$vendor.com` (with a Cyrillic `і`) are all refused. No character can pass for another, and no `:` can appear: a trust id is a hash of `from:to`, so a `:` could make two pairs share an id, and a device's record id starts with `agent:`, which no address can then imitate (see the agent artifact's `agentId`).

---

## 🔐 DNS TXT Identity Record (Public Key)

Used to discover the **public key** and signing/encryption metadata for an identity.

### Naming Convention

```
<selector>._btps.identity.<identityName>.<domain>
```

**Example:**

```
btps1._btps.identity.finance.vendorcorp.com
```

### TXT Record Format

```
v=1.2.0; k=<key_type>; p=<base64_public_key>
```

**Parameters:**

- `v`: Protocol version: a 1.2 host publishes `1.2.0`. Readers report the value and do not check it
- `k`: Key type (`rsa`)
- `p`: Public key (base64-encoded, SPKI format, no PEM headers/footers)

**Example TXT Record:**

```
v=1.2.0; k=rsa; p=MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA...
```

---

## 🌐 DNS TXT Host Discovery Record and Selector for encryption (BTPS Server Location)

Used to resolve the BTPS server endpoint for a given **domain** (not selector-based) and also used for discovering the selector by the sender

### Naming Convention

```
_btps.host.<identity_domain>
```

**Example:**

```
_btps.host.vendorcorp.com
```

### TXT Record Format

```
v=1.2.0; u=<btps_host:port>; s=<selector>; op=<operator_identity>
```

**Parameters:**

- `v`: Protocol version: a 1.2 host publishes `1.2.0`. Readers report the value and do not check it; a record without `v`, `u` or `s` is not taken
- `u`: BTPS server host and port (e.g., `btps.vendorcorp.com:3443`). Default port is `3443` if not present.
- `s`: BTPS selector (e.g., `btps1`)
- `op`: The domain's **operator**: the identity that runs the domain's BTPS server (e.g., `admin$vendorcorp.com`). See [The Domain Operator](#the-domain-operator).

Each field is `key=value`, separated by `;`. A value is everything after the field's first `=`, so a base64 value keeps its padding.

**Example TXT Record:**

```
v=1.2.0; u=btps.vendorcorp.com:3443; s=btps1; op=admin$vendorcorp.com
```

### Lookup Flow

1. Given identity: `billing$vendorcorp.com`
2. Extract domain: `vendorcorp.com`
3. Resolve `_btps.host.vendorcorp.com` → host address, selector and operator
4. Resolve `btps1._btps.identity.billing.vendorcorp.com` → public key
5. If DNS has no such record, ask the host at `u` with an identity lookup. Only an answer signed by the domain's operator (`op`) is accepted. A DNS lookup that fails for any other reason never leads to the host.

The same steps find a key to encrypt to and, since 1.2, a key to check a signature. For a signature, the selector in step 4 is the one the signature names, not `s=`, and the identity lookup asks the host for the key at that selector (`identitySelector`). See [Finding a signature key](./key-rotation.md#finding-a-signature-key).

This separation enables:

- Independent key rotation via `selector`
- Centralized host resolution per domain
- DNS compatibility across providers

### The Domain Operator

The operator (`op`) is the identity that runs a domain's BTPS server and speaks for the domain's addresses. A receiver accepts these only from the operator of the sender's domain:

- **Delegation:** a delegation's `signedBy` must be the operator of the domain of `from`, or the sender itself (`from === signedBy`, as for `alice$alice.com`). Being an address on the same domain is not enough: on a shared domain every user can hold a key of their own, and could otherwise sign as any other user.
- **Attestation:** an attestation's `signedBy` must be the operator of the domain of `from`.
- **Identity lookup answers:** an answer from the host must be signed by the operator of the looked-up identity's domain.

The operator's own key is found in DNS only. It is the key every host answer is checked with, so no host vouches for it: a requester never asks a host for its domain's operator.

The operator may be on another domain. A business on its own domain hosted by a SaaS publishes the SaaS's identity, for example `op=admin$saas.com` in `_btps.host.bobco.com`.

A domain without `op` accepts no delegation, attestation or host lookup answer except from the sender itself.

**Changing the operator.** A receiver checks the operator once, when an artifact arrives. Artifacts already accepted are not checked again, so changing `op` does not affect them. An artifact still in flight that was delegated by the old operator is refused after the change, so change `op` once outgoing sends have been delivered, or delegate them again.

**Accounts with dots.** An identity's key record name joins the account and domain with a dot: `pat.doe$example.com` and `pat$doe.example.com` both name `btps1._btps.identity.pat.doe.example.com`. A domain that delegates a subdomain to another party must not have accounts whose dotted names overlap that subdomain, or the subdomain's owner could publish keys for them.

## Message Envelope Format

All BTPS messages follow a standardized envelope structure:

A trust request with permissions, sent from Alice's phone through her provider: the `delegation` is there only for an artifact a device signs, and its `attestation` only when the delegation is the user's own:

```json btps=transporter
{
  "version": "1.2.0",
  "issuedAt": "2026-11-08T10:30:00.000Z",
  "id": "4c1b2a40-1d7e-4f38-9a3a-5b6f2c7d8e90",
  "type": "TRUST_REQ",
  "from": "alice$saas.com",
  "to": "pay$client.com",
  "permissions": [{ "name": "send:invoice", "required": true }],
  "entityType": "person",
  "document": "BASE64-OF-THE-ENCRYPTED-DOCUMENT",
  "signature": {
    "algorithmHash": "sha256",
    "value": "BASE64-SIGNATURE",
    "fingerprint": "BASE64-FINGERPRINT"
  },
  "encryption": {
    "algorithm": "aes-256-gcm",
    "encryptedKey": "BASE64-KEY",
    "iv": "BASE64-IV",
    "authTag": "BASE64-TAG",
    "type": "standardEncrypt"
  },
  "selector": "btps1",
  "delegation": {
    "agentId": "btps_ag_3f2e1d0c-9b8a-4776-8554-433221100fed",
    "agentPubKey": "-----BEGIN PUBLIC KEY-----\nMIIBIjANBg…\n-----END PUBLIC KEY-----",
    "signedBy": "alice$saas.com",
    "issuedAt": "2026-11-08T10:30:00.000Z",
    "signature": {
      "algorithmHash": "sha256",
      "value": "BASE64-SIGNATURE",
      "fingerprint": "BASE64-FINGERPRINT"
    },
    "selector": "btps1",
    "attestation": {
      "issuedAt": "2026-11-08T10:30:00.000Z",
      "signedBy": "admin$saas.com",
      "signature": {
        "algorithmHash": "sha256",
        "value": "BASE64-SIGNATURE",
        "fingerprint": "BASE64-FINGERPRINT"
      },
      "selector": "btps1"
    }
  }
}
```

Since 1.2, a renewing trust request: Alice ended her trust with `pay$client.com` on her own side, and asks for it again by
naming the `requestId` of the request that trust came from (`renews`). It always carries `permissions` (so it is a `1.2.0`
artifact) and never `change`; its own `id` is a new request's id. See
[Renewing a trust](./transporter-artifact.md#renewing-a-trust):

```json btps=transporter
{
  "version": "1.2.0",
  "issuedAt": "2026-12-30T09:15:00.000Z",
  "id": "9e2d7c51-3a6b-4f80-b1c4-7d5e6f8a9b01",
  "type": "TRUST_REQ",
  "from": "alice$saas.com",
  "to": "pay$client.com",
  "permissions": [{ "name": "send:invoice", "required": true }],
  "entityType": "person",
  "renews": "4c1b2a40-1d7e-4f38-9a3a-5b6f2c7d8e90",
  "document": "BASE64-OF-THE-ENCRYPTED-DOCUMENT",
  "signature": {
    "algorithmHash": "sha256",
    "value": "BASE64-SIGNATURE",
    "fingerprint": "BASE64-FINGERPRINT"
  },
  "encryption": {
    "algorithm": "aes-256-gcm",
    "encryptedKey": "BASE64-KEY",
    "iv": "BASE64-IV",
    "authTag": "BASE64-TAG",
    "type": "standardEncrypt"
  },
  "selector": "btps1"
}
```

**Artifacts Fields:**

- `version`: `1.1.0` or `1.2.0`: the lowest version that can say what the artifact carries; a 1.2 server takes any `1.1.x` or `1.2.x`
- `issuedAt`: ISO 8601 timestamp of message creation
- `id`: Unique message identifier (UUID v4 recommended)
- `type`: Message type (see Artifact Types section)
- `from`: Sender's BTPS identity address
- `to`: Recipient's BTPS identity address
- `document`: The actual document content
- `signature`: Cryptographic signature for authenticity
- `encryption`: Encryption details (null for unencrypted messages)
- `delegation`: Artifacts that was delegated for agents
- Since 1.2, on the envelope where they apply: `documentType`, `permissions`, `entityType`, `given`, `change`, `renews`, `granted`, `details`, `syncOf` (see [Transporter Artifact](./transporter-artifact.md))
- `renews` (since 1.2, `TRUST_REQ` only): the `requestId` of the trust its sender ended, asked for again; taken once, only while the receiver's trust is active and keeps that id (see [Renewing a trust](./transporter-artifact.md#renewing-a-trust))

---

## Artifact Types

BTPS supports five artifact types, and different document types within them:

### 1. Transporter Artifact (`BTPTransporterArtifact`)

Transporter related artifacts are used for sending to receivers server: `TRUST_REQ`, `TRUST_RES`, `BTPS_DOC`, `BTPS_EVENT`, and since 1.2 `DETAILS_CHANGED`, `DETAILS_REQ` and `DETAILS_RES`. Mostly used server to server communication. Some instances when E2E or BYOK users may use this type artifact directly from client to server which removes server dependencies once setup properly.

### 2. Agent Artifact (`BTPAgentArtifact`)

Agent artifacts types are used for communicating from client to their identity host server. Most use cases are mobile/portable devices identities communicating to their own server communication.

### 3. IdentityLookup Artifact (`BTPIdentityLookupRequest`)

IdentityLookup artifacts are used for requesting identity public records for those identity records that are not published in DNS records. Commonly used for users operating under SaaS domain. eg: `john$saas.com`. Requires delegation support and identity storage at the implementing server.

### 4. Control Artifact (`BTPControlArtifact`)

These control artifacts are control based artifact such as pinging server and requesting graceful end session

### 5. Delivery Failure Artifact (`BTPDeliveryFailureArtifact`)

These are used for notifying the agent or client related to delivery failure. Not to be mistaken as server to server communication as this is usually used when queue artifacts could not be delivered to receiver server or receiver sent an error upon receiving by the implementing server to notify its agents by directly adding to inbox storages.

---

## Security Specifications

### Cryptographic Requirements

**Digital Signatures:**

- Algorithm: RSASSA-PKCS1-v1_5 with SHA-256, with an RSA key of at least 2048 bits
- Signature covers the entire message envelope (excluding the signature field), in its RFC 8785 (JCS) canonical form; an envelope that names a member twice is refused
- Public key must be published in DNS TXT record

**Encryption:**

- Algorithm: AES-256-GCM, with a random 256-bit key and a full 16-byte authentication tag
- Key exchange: RSA-OAEP with SHA-256 (MGF1 SHA-256), to the receiver's key
- IV: Random 12-byte initialization vector
- Encrypted content: Base64 encoded

**Transport Security:**

- TLS 1.3 required for all communications
- Certificate validation required
- Perfect Forward Secrecy (PFS) recommended

## Implementation Guidelines

### Server Requirements

- Must listen on specified port (default: 3443)
- Must support TLS with valid certificate
- Must implement trust store for relationship management
- Must validate all incoming message signatures
- Must verify sender trust before processing
- Must refuse a signed artifact whose `issuedAt` is further from its own clock than its time window allows, either way, with the window in the error message. The signature covers `issuedAt`, so a copy of an artifact sent again later cannot be given a new time, and is refused once the window has passed; a genuine sender signs a new artifact. The window is the protocol's, 300 seconds (5 minutes), so a sender's clock is held to the same window at every server. A server may still set its own, as in 1.1 (`maxArtifactAgeSeconds` in the SDK, at least 60); since 1.2 that option is deprecated and may not work in a future release
- Must treat `(from, id)` as unique: within the time window the same artifact can arrive more than once, sent again by a sender that retried under load or by someone holding a copy. The receiving platform keeps the first and ignores the rest, either where it stores artifacts or earlier, in a middleware right after signature verification (see [Ignoring Duplicate Artifacts](../../getting-started/server/middlewares.md#ignoring-duplicate-artifacts))
- Must refuse an artifact larger than its own limit before reading any more of it, answer with the limit in the error message, and close the connection gently: send the answer, then end the connection while ignoring whatever else the sender is still sending. Tearing the connection down at once would reset it, and a sender still sending could lose the answer unread.
- Must close the same gentle way after any other error that ends a connection while it still works (an unexpected failure, an idle timeout): stop reading artifacts, keep draining, send the error, then end. A sender may already be sending its next artifact. Only a connection that is already broken is torn down at once Each server chooses its limit (`maxArtifactSizeKb` in the SDK): since 1.2, 65536 KB (64 MB) by default and at least that, with no maximum, so an artifact of 64 MB or less is never refused for its size (in 1.1, 5120 KB by default, at least 1024 KB). 1 KB is 1024 bytes, and the size is the artifact's line in bytes
- Since 1.2, must say on the answer after which it ends a connection, gently or at once, that it does so: `status.closing: true` (see [Responses](./responses.md)). A sender cannot otherwise tell that an answer was its connection's last before the end arrives, and would write its next artifact to a connection nobody reads

- Must refuse an artifact of a protocol version it does not support, before any signature work, with `BTP_ERROR_VERSION_UNSUPPORTED` (400) naming the versions it supports. Versions compare by major and minor: a 1.2 server accepts any 1.1.x and 1.2.x and refuses 1.0; a 1.1 server accepts only 1.1.x. Every answer carries the version the server speaks, its own, whatever the version of what it answers. A server advertises its version as `v` in `_btps.host`, which is a hint only: a sender learns what a server speaks from the version of its answers
- Must answer success only once the artifact has been handed over: to the platform's handler or queue, which returned. Success means **received**: the receiving platform has the artifact. It does not mean the document was opened or could be decrypted. A BTPS server only verifies signatures and never decrypts; an encrypted document is the receiving platform's to open, when its user views it. A platform that later finds a document unreadable deals with it itself, as an email provider does with an unreadable attachment.

### Client Requirements

- Must generate unique message IDs
- Must sign all outgoing messages
- Must stamp an artifact `1.1.0` when everything in it can be said in 1.1, and `1.2.0` only when it uses something 1.2 adds, so a 1.1 receiver takes everything a 1.1 sender could have sent. A control artifact carries nothing from 1.2, so it is always `1.1.0`, and every 1.1 and 1.2 server answers it. An identity lookup goes out as `1.2.0`, and again as `1.1.0` when a 1.1 host refuses its version (see [Identity Lookup](./identity-lookup-artifact.md#who-may-answer)). To learn what a receiver speaks before sending, a sender can send it a `PING` and read the version of the answer; a receiver that refuses a version says which versions it supports
- may encrypt sensitive documents
- Must handle trust establishment before sending invoices
- Must implement retry logic for failed deliveries
- Must wait at least 10 seconds for the answer once an artifact is sent (20 seconds by default in the SDK), and at least 5 seconds to connect. A sender may wait longer; none waits less

### Timing

Every receiver can count on the sender's minimum reply wait:

- **A receiver answers within 10 seconds** of receiving an artifact, or answers that the sender should send again later (`429`, `5xx`). Within that time it can ride out a slow moment, such as a busy database, and answer normally.
- **A receiver never closes a connection while it is handling one of its requests.** How long it keeps an idle connection open is its own choice.
- **The connect wait is short and separate**, so a receiver that is down costs a sender only a few seconds per attempt.

The waits are a ceiling, not a hold: a receiver that answers in milliseconds keeps a connection busy for milliseconds.

### Error Handling

- Invalid signatures: Reject with 401 Unauthorized
- Untrusted sender: Reject with 403 Forbidden
- Invalid message format: Reject with 400 Bad Request
- Artifact issued outside the server's time window: Reject with the window in the message (`BTP_ERROR_ARTIFACT_TIME_WINDOW`, for example `Artifact was not issued within the time window of this server: 300 seconds`), keeping the connection open
- Artifact over the server's size limit: Reject with the limit in the message (`BTP_ERROR_ARTIFACT_TOO_LARGE`, for example `Artifact exceeds the size limit of this server: 65536 KB`) and close the connection
- Server errors: Return 500 Internal Server Error, with a generic message and never the error's own detail
- A store briefly unreachable: Return 503 (`BTP_ERROR_TEMPORARILY_UNAVAILABLE`), so the sender sends again later
- Rate limiting: Return 429 Too Many Requests
- An error on one artifact is that artifact's alone: the receiver answers it and keeps the connection, and every other artifact in flight on it. Only the connection's own failures end it: unreadable framing, a socket error, the size limit, the idle timeout
- Every error carries its BTPS code in `status.error`; see [Status Codes](./responses.md#status-codes) for each code, whether to send again, and what an error never reveals
