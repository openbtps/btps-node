---
title: Key Rotation
sidebar_label: Key Rotation
slug: key-rotation
---

# Key Rotation

Since 1.2. An identity's keys form a **key chain**: signed records, each of which hands the identity's key on to the next, so a signature made with any of its keys stays verifiable, and traceable to its first key, after old keys are deleted and their DNS records retired.

**Nothing changes until an identity rotates.** An identity that never rotated has no chain (an empty one), and its key is the implicit start of its chain.

## The key rotation record

A real record, made by `signKeyRotation` with two test keys: each fingerprint is its key's, and both signatures verify.

```json btps=keyChainRecord
{
  "rotation": {
    "type": "btps.keyRotation.v1",
    "identity": "billing$vendor.example",
    "from": {
      "selector": "btps1",
      "fingerprint": "9A/K7lYabzICKs1IZgNGCK6Rny1H5oQXqtOwTBpnFDY=",
      "publicKey": "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA3KoDrvjvh1uNcZSkpxEaa+yWt/SjzOIQyQGWqd7c+SOw2btni/KQkLJb77C8LDrvd5Bz8JPLB826IJN8OYC91FFvwkiC5ig71V4qXR2IsmaxvQqJQNXbo7Cvk5iEQMJrFV49qBPahGVnvnbNu7wgcOXY6AqwcJI16Az8GQIHyTYJOkabyxm/4zP2ok2UaBYqDOrpkrrx/MAZk2evW4p2JMRQJSoAXzxmg+FYcuUEU70NeND9/DSuD9FXUMD7cs+anJfGnnbqky+mrn5xu2Zfktt7WQcjA90PesaoaoUyRhGu2lXpQ2A5iXt0LVoDxl6LAz5wNW67DHrzRntZ9AB1QwIDAQAB"
    },
    "to": {
      "selector": "btps2",
      "fingerprint": "q8kugiUhgNRgiOgsB84Rbpjvwh6uk80BVEHRJT7poII=",
      "publicKey": "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAxGtLaLhCVKkXUHXYmVUwzA1JNn1Y2O5c1UciMD6evu5tTcgIrMZhrnlv5sjy9sxLrJSP72PmC0+U2mSrsrVsjMTdtgbTTD/qqWFbcp+almAcG4lSa5bc+tzindsAQJL73O1U48jClZ/quE5Yk34iIV6CGXEq5oBknYB51nAtYtC2b4aMpHACCshQQXQAcFfLUiT0QwDH72INZW5XYkFH4RUsHRB8a7bmrZSVM+5+nyIpdjOZBmiZaMguCgGe1/6DnHFiAwrRwLnma+YsyACzXHxWhmkG8EjNGKLc3S7jgoW5o9e5NtLhz2TtL3ZDzxDVx67k44Cl7Z4I86Gaf71QmQIDAQAB"
    },
    "at": "2026-11-10T00:00:00.000Z",
    "prev": null,
    "expiry": "planned"
  },
  "signatures": [
    {
      "by": "from",
      "algorithmHash": "sha256",
      "value": "AyylHkQEwI1MEunuCL+Vs0Vrlv76ix6ilFtencxGjY1vQcU8ESJvUE+ixuUo++tMNcLYSoW1wye1mH3rw37ggZehs8NKwP7KLhgb6chVSZQ8JcHhTj1AfQFAuOGn7pTIOibfXJsKCS4O84Uw7OBN5ND4XeXOtUGh/Ilh1n/lU2H0SFbfs/ZqvU696Xbx79znUqCEXhW4wbgP1k6Ua7+HlpHUiAQcoDRXLxIfLV/2oO8mE+ut7neP6xd/+g0niG9fuwg3N+8i5qgrZsparFEV7hRKdajS3kw22GZQmtjK+QTc3NgWxWK9/erHNIkRu61rufPrKZGOk+ej/cMJ5K45jA==",
      "fingerprint": "9A/K7lYabzICKs1IZgNGCK6Rny1H5oQXqtOwTBpnFDY="
    },
    {
      "by": "to",
      "algorithmHash": "sha256",
      "value": "dWMbtjRS0WfS6nGz+p+kckSbHPPrnnBf/9wLskb0KiEgRRZmqRtnFV0/FqTIPiJml0700+0hkLPE/EEBNslIWGKqz5umFBOjZJOimYsmhhMn9Enuur4SD6kHsHaq6ksK6I1j+gSglASo+SRsBqvvQKffDw0uJ2p0tBJjeRjjGgUFPvj2H9TUNjfsBi5gkxSVGUGFoumOcwPbaw+5BshQmYxs8H7uNJNeMmFccy6J59h4HZzI/R4RWKp9MDSoWxFSLFAdvx/6oGPPqZzDxdWm8qO2gqiuJ4IUVHfxkKcX5bm1QuZWi/jRvRK4U8FlL56WI6Yz1tymJhe23NMxZxZcag==",
      "fingerprint": "q8kugiUhgNRgiOgsB84Rbpjvwh6uk80BVEHRJT7poII="
    }
  ]
}
```

| Field                  | Meaning                                                                                                                                                                                                                                                       |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `type`                 | `btps.keyRotation.v1`. Signed, so a rotation signature is never taken for any other BTPS signature                                                                                                                                                            |
| `identity`             | whose keys these are. Signed, and the identity being resolved, so a record cannot move to another identity's chain                                                                                                                                            |
| `from`, `to`           | the old key and the new one: its selector, its fingerprint, and the key itself, the DER SPKI in base64 (as a DNS key record's `p=`). **A verifier computes the fingerprint**, the SHA-256 of the DER SPKI in base64, and refuses a record that states another |
| `at`                   | when `to` starts signing; the holder's claim                                                                                                                                                                                                                  |
| `expiry`               | `planned`, or `immediate`, for a key compromised or lost, with `compromisedSince` and `reason` (`compromised` or `lost`)                                                                                                                                      |
| `oldKeyValidSeconds`   | optional, on a `planned` rotation only: how long after `at` the old key still signs a live artifact. Whole seconds, 0 to 604800 (7 days); 86400 (a day) when absent. Signed with the record. Refused on `immediate`: a compromised or lost key gets no grace  |
| `prev`                 | the SHA-256 of the previous record's signed object (`rotation` or `expiry`) in its RFC 8785 form, lowercase hex; `null` on the first record only. Signatures and timestamps are outside it                                                                    |
| `signatures`           | `from`'s and `to`'s, each over the RFC 8785 form of `rotation`, RSASSA-PKCS1-v1_5 with SHA-256, as every BTPS signature                                                                                                                                       |
| `timestamp` (optional) | an RFC 3161 token over the same bytes, DER in base64, so `at` can be proven                                                                                                                                                                                   |

Every key is RSA, at least 2048 bits. Every record carries both public keys; the first record's `from` is the identity's original key.

**Both keys sign.** `from`'s signature is the authority: the identity, as it was, hands over to the new key. `to`'s signature proves its holder has it, so an identity can never name a key it does not hold, such as another party's, and claim that party's signatures. A rotation with **immediate expiry** may go without `from`'s signature when the key is lost; then the record counts only where its authority is confirmed (see [Anchoring](#anchoring)).

### The expiry record

A key the identity already rotated away from may turn out to have been compromised earlier. The identity's **current** key signs an expiry record; nothing rotates. This one, made by `signKeyExpiry`, follows the rotation above: its `prev` is that record's `keyChainRecordHash`, and it is signed by `btps2`'s key. The two together are a valid chain:

```json btps=keyChainRecord
{
  "expiry": {
    "type": "btps.keyExpiry.v1",
    "identity": "billing$vendor.example",
    "key": {
      "selector": "btps1",
      "fingerprint": "9A/K7lYabzICKs1IZgNGCK6Rny1H5oQXqtOwTBpnFDY="
    },
    "compromisedSince": "2026-11-05T00:00:00.000Z",
    "reason": "compromised",
    "at": "2026-11-25T00:00:00.000Z",
    "prev": "a674cde2d0e2ee4f5faf2b49122bcb4fd10e482ed71d8b3b649ce424de1ccd24"
  },
  "signatures": [
    {
      "by": "current",
      "algorithmHash": "sha256",
      "value": "PbfCnONxcsIRDW/4xcRWnddiiiXBJPDYnuC6CuZeKJhN5uubO6lVIoFqvQJaLeDh3q/PzQEn7qrY/nULoBdwwLA1MrIlBTGZyTNQU4iq3maXE75PcFzDnp2P3Xt/2C/MdE8hbDny1NOPAhruJa3B5v9Ri/2KPPDwSZWnJxy7Kj2iRjuN0gVA69dNPe4q5qgcZkFZA3yr7+Ef8AKAMw7t9t2MPGxEigAudz+J7iSBTFowjw4ebtU7DY3ahdZQtByEfWGvVJhvkKr/xcCCokNecj0nNEM56oBExaDO94XJzuXT7iYYpWwEFPnOz5n9Duq0qI3JBSTnlLRMa/jybHb7jg==",
      "fingerprint": "q8kugiUhgNRgiOgsB84Rbpjvwh6uk80BVEHRJT7poII="
    }
  ]
}
```

The current key itself is never expired this way: it is rotated with immediate expiry.

## The chain rules

A verifier refuses a chain unless all of these hold. Together they make every valid chain a simple path from its first key to its current one:

1. **Links.** Each record's `prev` names a record of the chain, and only the first record's is `null`. The records may be listed in any order: a chain is read by its links.
2. **One successor.** A key hands over once. A key with two successors is a **fork**.
3. **Each key once.** A key is introduced (as the first `from`, or as a `to`) at most once, by its computed fingerprint, so `A → B → A` is refused even under a second stated fingerprint. The same key published under a later selector needs no record.
4. **One key per selector**, for the life of the identity.
5. **Time moves forward.** Each record's `at` is later than the previous record's, and `compromisedSince` is never after its record's `at`.
6. **Each rotation leaves the current key**, and each expiry names a past key, under a selector the chain names that key under, and is signed by the current one.
7. **Every record is reached** from the first record by its links.

## Validity windows

From a valid chain, each key has:

- `validFrom`: the `at` of the record that introduced it; none for the chain's first key;
- `validUntil`: the `at` of the rotation away from it; none for the current key;
- `rotatedAway`: `planned` or `immediate`;
- `graceSeconds`: for a key rotated away as planned, its rotation's `oldKeyValidSeconds`, when the rotation gives one (86400 applies when absent);
- `compromisedSince`, `reason` and `expiredAt` (when the expiry was declared), if expired.

A signature is in its key's window when the time it claims is in `[validFrom, validUntil)` and before any `compromisedSince`.

## Anchoring

A chain proves which key followed which; what ties it to the identity comes from outside the chain. 1.2 adds no DNS record or field for it.

| Anchor                                    | When    | What it confirms                                                                                                                                                                                                                                             |
| ----------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **The operator's signed answer, and DNS** | online  | the whole chain, when it came in the operator's signed [identity lookup](./identity-lookup-artifact.md) answer and its current key is a key DNS publishes for the identity, at the chain's last selector or the domain's `s=` (or the identity is host-only) |
| **A fingerprint the reader kept**         | offline | that key, and the records leading up to it; never a record after it, which a thief holding that key could have signed                                                                                                                                        |
| **None**                                  | offline | nothing: the chain is consistent but unconfirmed                                                                                                                                                                                                             |

**Host-only** means there is no DNS key record for the identity at the domain's current `s=`: its keys are its host's to answer, so the operator's signed answer anchors its chain. For an identity that publishes a key, a DNS record missing where the chain ends is **never** taken as host-only: the chain is unanchored and refused online, or a host could anchor a chain of its own making. In the SDK, `dns` is `{ kind: 'hostOnly' }` or `{ kind: 'published', fingerprints }`, with the fingerprints DNS has at the chain's last selector and at `s=`.

A rotation without `from`'s signature (a lost key) is confirmed only online: by the operator, for a host-only identity, or by DNS publishing its new key, which every later record of the chain is signed onward from. Offline, it is reported `authorityUnverified`.

**Forks and the void rule.** Online, a fork is refused. Offline, it is reported, with each branch's last key; an anchor past the fork picks a branch. Off the anchored branch, a branch whose first record was signed by a key at or after that key's `compromisedSince` is **void**, and so is every key it named: that is a thief's. On the anchored branch nothing is voided, so the record that sets `compromisedSince`, and the keys after it, always stand.

## In the SDK

From `@btps/sdk/trust`:

| Function                                  | Does                                                                                                                                     |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `signKeyRotation(rotation, { from, to })` | signs a rotation with both keys, each `{ pemFiles }` or `{ signer }` (a key in a KMS signs without leaving it)                           |
| `signKeyExpiry(expiry, current)`          | signs an expiry record with the identity's current key                                                                                   |
| `keyChainRecordHash(record)`              | the next record's `prev`                                                                                                                 |
| `verifyKeyChain(records, options)`        | the facts, refusing nothing: `chainValid`, `problem`, `keys` with their windows, `forked`, `branches`, `anchored`, `authorityUnverified` |
| `keyChainProblem(records, options)`       | why a verifier online refuses a chain, or `undefined`: invalid, forked, or not ending at the key DNS publishes                           |
| `keyAt(facts, { selector, fingerprint })` | one key of a verified chain, and its window                                                                                              |
| `keyChainSignerProblem(key, options)`     | why a live artifact signed by that key is refused now (`BTP_ERROR_KEY_RETIRED`, `BTP_ERROR_KEY_REVOKED`), or `undefined`                 |

From `@btps/sdk/crypto`: `wrapContentKeyFor` and `contentKeyOpens`, for [side-cars](#deleting-an-old-private-key). From `@btps/sdk/client`: `BtpsClient.lookupKeyChain(identity, from)`, an identity's chain from its host, with the operator's signed `answer` it came in. For [evidence bundles](#in-an-evidence-bundle), from `@btps/sdk/trust`: `signArrival`, and `buildEvidenceBundle` and `verifyEvidenceBundle` with key chains.

The SDK never needs a provider to keep a private key: once a rotation is signed, the old key may be deleted.

## Where a chain is published

At the identity's BTPS host: a `1.2.0` [identity lookup](./identity-lookup-artifact.md) with `keyChain: true` is answered with the chain, inside the operator's signed answer. The provider writes the chain and keeps it in its identity store (`getKeyChain`); the server only reads it. For an identity whose keys are in DNS, the host holds no key record, only the chain: its answer names the chain's current key.

**A host serves what it stores.** It answers with the stored records exactly as stored, and never checks them first: whether a chain holds is the receiver's to decide. A stored chain with no single current key (a fork, a loop, a record that fails its checks) is still answered with `200`, naming its last rotation's new key, unverified, for an identity whose keys are in DNS; never as an identity the host does not know. The receiver then refuses the chain (`BTP_ERROR_RESOLVE_PUBKEY`), where "not found" would have left the key to DNS alone. A lookup that does not ask for the chain is answered as before. The chain and its records are bounded (see [Limits](./limits.md)).

## Checking keys on arrival

A 1.2 server checks every arriving artifact's signing key against its identity's chain: the sender's, and a delegator's and an attestor's. It asks the identity's host for the chain, as its own identity, in a `1.2.0` lookup, and checks the answer as every lookup's answer is checked. Then:

| The chain                                                                          | The server                                                                                                               |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| none to be had: a 1.1 host, an unreachable one, or one that answers with an error  | checks the key as it [finds it](#finding-a-signature-key): in DNS, else from the identity's host                          |
| empty: the identity never rotated                                                  | checks the key as it [finds it](#finding-a-signature-key): in DNS, else from the identity's host                          |
| an answer that fails its checks, or a chain `keyChainProblem` refuses              | refuses: `BTP_ERROR_RESOLVE_PUBKEY`                                                                                      |
| a chain, and the artifact's selector names its current key                         | takes it                                                                                                                 |
| ... a key rotated away as planned, within its grace of its rotation                | takes it                                                                                                                 |
| ... a key rotated away as planned, past the grace                                  | refuses: `BTP_ERROR_KEY_RETIRED` (401)                                                                                   |
| ... an expired key (rotated with immediate expiry, or named by an expiry record)   | refuses at once, whatever the artifact's own time says: `BTP_ERROR_KEY_REVOKED` (401)                                    |
| ... no key of the chain                                                            | refuses: `BTP_ERROR_RESOLVE_PUBKEY`. A key the chain names, published under a later selector (the same key), is that key |

A key's grace is its rotation's `oldKeyValidSeconds`, or 86400 (a day) when the rotation gives none. A key still in DNS never overrides the chain: a retired or expired key is refused whatever DNS has.

### Finding a signature key

Since 1.2, a key to check a signature is found the same way as a key to encrypt to. A key the identity's chain names at the signature's selector comes from the chain, as in the table above. Any other key is found this way:

1. **DNS first:** the identity's own key record, at the selector the signature names (`<selector>._btps.identity.<account>.<domain>`).
2. **Then the identity's host, only when DNS has no record for it:** an [identity lookup](./identity-lookup-artifact.md) to the host its domain's `_btps.host` record names, taken only in an answer signed by that record's operator (`op=`). The lookup carries the signature's selector as `identitySelector`, and the answer is taken only when its `selector` is that selector.

```mermaid
sequenceDiagram
    autonumber
    participant V as Verifying server
    participant D as DNS
    participant H as The signer's host
    V->>D: the signer's key record, at the signature's selector
    alt DNS has the record
        D-->>V: the key
    else no such record
        D-->>V: no record
        V->>D: _btps.host of the signer's domain
        D-->>V: host (u=), operator (op=)
        V->>H: identity lookup, identitySelector = the signature's selector
        H-->>V: the key at that selector, in an answer the operator signed
        V->>V: refuse unless signed by op= and naming that selector
    end
    V->>V: check the signature with the key
```

So an identity whose key is not in DNS, as a provider's hosted addresses are (no provider publishes a DNS record per address), signs documents, cosignatures, delegations and attestations that any BTPS server can check. Before, such a key was found only to encrypt to, and a signature by it was refused with `BTP_ERROR_RESOLVE_PUBKEY`.

Because the host is asked for the key at the signature's own selector, a signature made before a rotation names the key it was made with, and that key is checked against the chain like any other: within the grace for a live arrival, by its history for a forwarded cosignature and in an [evidence bundle](#in-an-evidence-bundle).

Two rules bound it:

- **A DNS failure is not "no record".** Only a DNS answer that there is no such record leads to the host. A lookup that fails for any other reason never does.
- **The operator's own key is DNS's alone.** The operator's key is what every host answer is checked with, so no host vouches for it: a lookup for a domain's operator is refused before it is sent (`BTP_ERROR_IDENTITY_NOT_FOUND`).

In the SDK, a `BtpsServer` given no `keyResolver` finds keys this way, asking hosts as its `serverIdentity` (`createDefaultKeyResolver({ from })`). A server given its own `keyResolver` finds signature keys through it alone: see [BtpsKeyResolver](../../sdk/typesAndInterfaces.md#btpskeyresolver).

**A forwarded cosignature is checked by its key's history** (since 1.2). The same checks apply to each [cosignature](./transporter-artifact.md#cosignatures) an artifact carries, with one difference. A cosignature that an earlier artifact first delivered (its `artifactId` is not the carrying artifact's `id`) was signed when that artifact was sent, and is now only being forwarded. Its key, and a device's delegator's and attestor's, are taken by their history, as an [evidence bundle](#in-an-evidence-bundle) takes them: a key rotated away as planned since then still holds, whatever its grace, and an expired key, one with `compromisedSince`, is still refused. A cosignature whose key is refused makes the server refuse the artifact with `BTP_ERROR_SIG_VERIFICATION`. A cosignature made now, delivered by the artifact that carries it, is held to the table above, the grace included. So an originator can forward the signers' cosignatures long after they answered, even when a signer has rotated its key since.

**What DNS says.** Online, the chain must end at a key DNS publishes for the identity, at the chain's last selector or the domain's `s=`. The identity is host-only only when DNS has a record at neither; a DNS lookup that fails is refused, never taken for host-only. A record in the chain dated more than the `issuedAt` window (300 seconds; a server may still set its own, as in 1.1, with the deprecated `maxArtifactAgeSeconds`) in the future is refused.

**How soon a revocation counts.** A server keeps a chain for at most the `maxCacheSeconds` its answer gives: 300 when the answer gives none, never more than 3600, and not at all when it is 0. A key revoked by its owner is refused live within that time, plus the DNS time-to-live of the records the lookup itself needs (`_btps.host` and the operator's key) if those change in the same incident. So the worst case is the owner's host's `keyChainCacheSeconds`: an hour at most. A "no chain to be had" answer is kept for 300 seconds. A `keyResolver` that gives chains itself (`resolveKeyChain`) keeps its own cache, and must keep a chain no longer; it may keep it less.

**A known limit: the host cannot be reached.** A chain lookup waits the client's connect timeout (5 seconds) and then 5 seconds for the answer, since the arrival waits for it; a host that takes longer is not reached. Then the server checks the key by DNS alone, as 1.1 does. An attacker who can stop a server reaching the sender's host gets that, and it is safe only because **a provider removes an expired key's DNS record at once**: a rule, not a choice. With the record gone, the key is refused (`BTP_ERROR_RESOLVE_PUBKEY`) within its DNS time-to-live and any key cache. A provider that also talks to 1.1 peers keeps a retired key's record for the grace after a planned rotation, so a 1.1 verifier, which reads DNS only, takes artifacts already in flight.

**A known limit: a client checking its provider's answer.** A client or device checks a signed answer (`requireSignedBy`, an identity lookup's answer) by DNS alone, and a result it opens by the key DNS or, when DNS has no record for it, the sender's host gives, not by a key chain. An answer signed by an expired operator key is refused once that key's DNS record is removed, within its DNS time-to-live; the same rule, removing an expired key's record at once, covers it.

### Who decides the times

Both times belong to the key's owner, never to the receiver, so the same artifact is taken, or refused, the same way everywhere:

| Time                                       | Set by                                                                                                             | Default        | Range       |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ | -------------- | ----------- |
| The grace of a key rotated away as planned | `oldKeyValidSeconds` in the signed rotation record                                                                 | 86,400 (a day) | 0 to 604800 |
| How long a receiver may keep the chain     | `maxCacheSeconds` in the host's signed lookup answer, from the owner's host's server option `keyChainCacheSeconds` | 300            | 0 to 3600   |

A receiving server has no option for either. Without a chain (an identity whose key is only in DNS), nothing changes: the 1.1 DNS model holds, and the owner controls it through its DNS records and their time-to-live. See [Limits](./limits.md).

## Lookups, checked

Since 1.2, a client sends a `1.2.0` lookup, and asks a 1.1 host again as `1.1.0` when it refuses the version. The answer to a `1.2.0` lookup is taken only when:

- its `reqId` is the lookup's `id`;
- its `issuedAt` is within 300 seconds of the client's clock;
- it names the identity asked about (`identity`), and carries `keyChain` when it was asked for.

A 1.2 host puts `maxCacheSeconds` beside `keyChain`, a whole number from 0 to 3600: how long the asker may keep the chain, its owner's host's say. An answer without it is kept for 300 seconds ([How soon a revocation counts](#checking-keys-on-arrival)).

An old answer replayed, an answer to another lookup, and one about another identity are refused. The answer to a `1.1.0` lookup carries none of these, as in 1.1.

A lookup for a key to check a signature also sends the signature's selector as `identitySelector`, and its answer is taken only when its document's `selector` is that selector ([Finding a signature key](#finding-a-signature-key)).

## In an evidence bundle

An agreement's [evidence bundle](./transporter-artifact.md#the-evidence-bundle) is read long after it was signed, when the keys that signed it may have been rotated away, their DNS records retired, or found compromised. So a bundle may carry each signing identity's chain, and the facts report each signing key against it.

- **`keyChains`**: `[{ identity, records, operatorAnswer? }]`. `records` is the identity's chain; `operatorAnswer` is the operator's signed answer to the lookup that served it, kept whole (`lookupKeyChain`'s `answer`), so its signature checks offline with the operator's key in the bundle's `keys`. That key, like every key in a bundle, is the bundle's own: whoever built the bundle put it there. So the answer confirms a lost key's rotation only when its key is **anchored as the operator of the chain identity's domain**:

  - offline, its fingerprint is the one the reader names for that domain (`operators`, `{ [domain]: fingerprint }`; `--operator <domain>=<fingerprint>`). A plain anchor never counts here: a signing key's anchor vouches only for that key's own records, while an operator's answer vouches for another identity's. Otherwise a counterparty whose key the reader kept could answer "as operator" for anyone;
  - online, `signedBy` is the operator DNS names for that domain (its `_btps.host` record's `op=`), and its key is confirmed as `signedBy`'s, as a signing key is.

  Otherwise it shows only what the builder was given. A key whose DNS record is retired is taken from its identity's chain.

- **`arrivals`**: `[{ cosignatureSha256, arrivedAt, receivedBy, selector, signature }]`. The builder's platform signs one as each statement's cosignature arrives (`signArrival`), over the RFC 8785 form of `{ type: "btps.arrival.v1", cosignatureSha256, arrivedAt, receivedBy, selector }`: the receiver's record of when it had the statement, which the signer could not set. Since 1.2 it names the cosignature by its [`cosignatureSha256`](./transporter-artifact.md#the-chain).

For each signing key (the originator's, and each statement's: a device's is its delegator's), with its identity's chain in the bundle:

| Fact                          | Means                                                                                                                         |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `chainValid`, `problem`       | the chain holds every [chain rule](#the-chain-rules); the first one broken, if not                                            |
| `keyInChain`                  | the key that signed is a key of the chain                                                                                     |
| `authorityUnverified`         | the chain has a lost key's rotation that neither an online anchor nor an operator's answer by an anchored key confirms        |
| `operatorAnswer`              | `{ signedBy, signatureValid, answersThisChain, operatorKeyAnchored }`, when the bundle keeps an operator's answer             |
| `forked`                      | the chain gives a key two successors                                                                                          |
| `reachesKey`                  | the fingerprint of the chain's last key                                                                                       |
| `anchored`                    | what confirms the chain, and up to which key: a fingerprint the reader kept (`kept-fingerprint`), `online`, or `false`        |
| `rotatedAt`                   | when the key was rotated away from, if it was                                                                                 |
| `expiredImmediately`          | `{ at, compromisedSince, reason }`, when the key was expired                                                                  |
| `signedInWindow`              | the time the signer claims (a statement's `signedAt`, the agreement's `issuedAt`) is in the key's [window](#validity-windows) |
| `signedInWindowIndependently` | the same, by the time of a trusted, valid timestamp on the statement; absent without one                                      |
| `disownedAfterTheFact`        | the key was declared expired from before a time the statement had already arrived; absent without such a time (below)         |

**Disowned after the fact.** A party may, after signing, expire its own key from a date before its signature. The expiry stands on the chain, and `signedInWindow` is false. The bundle shows what it can against that: an independent time for the statement (a trusted timestamp's, else a signed arrival's) at or after `compromisedSince` and before the expiry was declared makes `disownedAfterTheFact` true. What follows from it is the reader's to decide. None of these facts changes `complete`.

Offline, `anchors` (signing-key fingerprints the reader kept) anchor a chain, and `operators` (operator fingerprints the reader kept, by domain) let an operator's answer confirm a lost key's rotation. Online (`verifyEvidenceBundle`'s `online`, `btps-verify-evidence --online`), each signing key is confirmed now as its identity's: a key of its identity's chain, which must hold online [as a server requires](#checking-keys-on-arrival), or, when there is no chain, its key at the signature's selector now: from DNS, or, with `online.keyResolver` (which `btps-verify-evidence --online` passes), as a server [finds it](#finding-a-signature-key), so a key not in DNS is confirmed through its host. `keysConfirmedOnline` is true only when every one is. A bundle's signatures are past, so a key since rotated away or expired is still its identity's: when it was valid is in the facts above.

## Deleting an old private key

Verifying never needs a private key; opening a document does, and one key both signs and is encrypted to. A signed artifact is never changed: its signature covers `encryption.encryptedKey`. So before a provider deletes an old private key:

1. it waits until nothing more is encrypted to the old key: the DNS time-to-live of its record, caches, the 300-second `issuedAt` window and retries;
2. for each stored artifact wrapped to the old key, it keeps a **side-car** beside it, outside its signature: `wrapContentKeyFor(artifact, oldKey, newPublicKey)` gives `{ encryptedKey, recipientFingerprint }`, the content key wrapped to the new key, once it has checked that the content key opens the document;
3. it deletes the old private key only once every side-car opens its artifact with the new key: `contentKeyOpens(artifact, sidecar, newKey)`.

`decryptVerify(senderKey, artifact, newKey, sidecar.encryptedKey)` opens the artifact with its side-car, and still verifies its untouched signature. Side-cars never enter an evidence bundle: a bundle's artifacts only have to verify.

For a key expired because it is compromised, anything already encrypted to it should be taken as exposed: a side-car protects what is stored from then on, not what a thief already copied.
