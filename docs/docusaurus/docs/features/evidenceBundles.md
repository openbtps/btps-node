---
title: Evidence bundles and trusted timestamps
sidebar_label: Evidence bundles and timestamps
slug: evidence-bundles
---

# Evidence bundles and trusted timestamps

> **Since 1.2.**

**What it is.** An evidence bundle is one file a party to an [agreement](./agreements.md) makes to show what was agreed: the signed agreement, every signer's cosignature in order, each one's statement as the exact text it signed, the public key behind each signature, and each cosignature's RFC 3161 **trusted timestamp**, as it travelled. Anyone can check it offline, with no provider, no network and no decryption key, in code or from the command line. The timestamps prove when each statement existed, so a bundle still proves when a statement was signed after keys have rotated. A bundle may also keep each signer's **[key chain](./keyRotation.md)**, and when each statement **arrived**, so it shows when each key was valid long after it was rotated away or expired.

**Why.** A dispute goes to a solicitor or a court, who has neither the parties' providers nor their keys. The bundle carries everything needed, and reports facts, never a verdict.

**Every party's is the same.** Since 1.2, each cosignature travels with its timestamp token, which the signer's provider got before sending, and the originator forwards every cosignature and every token to every signer. Once an agreement is complete, every party holds the same agreement, the same cosignatures and statements, an email signer's own signed name included, and the same tokens, on any provider. So the bundle each party builds says the same thing. What only one copy knows, such as when this party sent or received each statement (`arrivals`), is that party's own, and stays outside the shared part.

Whoever receives a bundle sees everything in it, by design. BTPS never publishes one; a party chooses to make and disclose it.

## The flow

```mermaid
sequenceDiagram
    autonumber
    participant S as Signer's provider
    participant T as Timestamp authority
    participant O as Originator's platform
    participant R as Reader (solicitor, court)
    S->>T: timestampRequest(cosignature): only its cosignatureSha256 leaves
    T-->>S: RFC 3161 reply, and timestampTokenOf gives the token
    S->>O: the answer: its cosignature, and its token in timestamps
    O->>O: as each cosignature arrives, signArrival over its cosignatureSha256, and keep it with its token
    O->>O: decryptVerify: each statement, opened (cosigned)
    O->>O: lookupKeyChain for each signer: its chain and the operator's signed answer
    O->>O: buildEvidenceBundle(agreement, cosignatures and statements in order, timestamps, keyChains, arrivals, keyOf)
    O->>R: the bundle, a btps-evidence/1 file
    R->>R: btps-verify-evidence bundle.json, or verifyEvidenceBundle
    R->>R: facts: signatures, each statement as signed, each signer's name, terms, order, deadline, complete, each key's fingerprint, timestamps, key chains
```

A signer builds its own bundle the same way, from its copy and what `agreement_complete` forwarded: every cosignature, every token, and the statements `decryptVerify` opened from them.

## The bundle

Since 1.2, a bundle holds the signers' `cosignatures` as they travelled, and `statements`: for each one, its opened statement as the exact text it signed, the RFC 8785 form of `{ statement, padding }` whose SHA-256 is that cosignature's `statementSha256`. A reader checks each text against its cosignature, and each cosignature's signature against the bundle's keys, without decrypting anything. `timestamps` holds the token each cosignature travelled with, one for each, by its `cosignatureSha256`: base64, at most 16,384 characters each, as on the wire.

A shortened bundle, one signer and one key shown. Placeholders stand for the wrapped keys, the ciphertext, the signatures and the timestamp token (a placeholder of base64 characters, as a token must be), and the statement's padding is cut to four characters, so it shows the shape and its hashes agree, but its signatures do not hold, and a reader would not take its cut padding. Whole, real bundles are in the golden vectors (`agreements.vectors.json`, `bundles`). The cosignature's `contentSha256` is the agreement's (`agreementContentSha256`), its `statementSha256` is the SHA-256 of `statements[0]`, and the timestamp and the arrival name the cosignature by its `cosignatureSha256`:

```json btps=bundle
{
  "format": "btps-evidence/1",
  "originator": "loans$bank.example",
  "agreement": {
    "type": "agreement",
    "title": "Home loan agreement",
    "id": "AGR-1",
    "salt": "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=",
    "issuedAt": "2026-10-19T00:00:00.000Z",
    "body": {
      "format": "markdown",
      "content": "# Home loan\n\nThe terms are attached."
    },
    "acceptance": {
      "by": "2026-11-30T00:00:00.000Z",
      "terms": [],
      "signers": [
        {
          "address": "alice$client.example"
        }
      ],
      "signingOrder": "any"
    },
    "originatorSignature": {
      "selector": "btps1",
      "signature": {
        "algorithmHash": "sha256",
        "value": "BASE64-SIGNATURE",
        "fingerprint": "BASE64-FINGERPRINT"
      }
    }
  },
  "cosignatures": [
    {
      "ref": {
        "originator": "loans$bank.example",
        "id": "AGR-1",
        "contentSha256": "377882f87ce2576d8432d29113f32077954df87cc146503c3b4cfb976cc7a542"
      },
      "signer": "alice$client.example",
      "selector": "btps1",
      "artifactId": "b38feac1-e0f1-4afb-85d2-4fbd1965357c",
      "statementSha256": "fa80828f73a68d2c657b351b8799972e503242b5060a75ed0ac2427eded1a8d8",
      "recipients": [
        {
          "identity": "alice$client.example",
          "fingerprint": "AweN/CtrGovnDg5O66wnltYg3fdHMFBpAWtvKSsfUtA=",
          "wrappedKey": "BASE64-WRAPPED-KEY-FOR-ALICE"
        },
        {
          "identity": "loans$bank.example",
          "fingerprint": "P3jb2C0c6XutGbtPyrDjDfY+M8IICzA5Ym8YkTZerAs=",
          "wrappedKey": "BASE64-WRAPPED-KEY-FOR-LOANS"
        }
      ],
      "encryption": {
        "algorithm": "aes-256-gcm",
        "iv": "shWJ8qHqIZUdHYkv",
        "authTag": "gcoCNLe4GqSM7vlpoJqCXg=="
      },
      "ciphertext": "BASE64-OF-THE-CIPHERTEXT",
      "signature": {
        "algorithmHash": "sha256",
        "value": "BASE64-SIGNATURE",
        "fingerprint": "AweN/CtrGovnDg5O66wnltYg3fdHMFBpAWtvKSsfUtA="
      }
    }
  ],
  "statements": [
    "{\"padding\":\"0000\",\"statement\":{\"agreement\":{\"contentSha256\":\"377882f87ce2576d8432d29113f32077954df87cc146503c3b4cfb976cc7a542\",\"id\":\"AGR-1\",\"originator\":\"loans$bank.example\"},\"artifactId\":\"b38feac1-e0f1-4afb-85d2-4fbd1965357c\",\"consent\":{\"at\":\"2026-11-01T23:58:21.000Z\",\"disclosureSha256\":\"9cf72b4504a4459f146c90afd9ba6b84146bd182f49551d051c2a4af26662175\",\"electronic\":true},\"decision\":\"accepted\",\"signedAt\":\"2026-11-02T00:00:00.000Z\",\"signedFrom\":{\"device\":{\"browser\":\"Google Chrome\",\"os\":\"macOS\"},\"ip\":\"203.0.113.24\"},\"signer\":\"alice$client.example\",\"terms\":[],\"viewedAt\":\"2026-11-01T23:51:07.000Z\",\"viewedFrom\":{\"device\":{\"browser\":\"Google Chrome\",\"os\":\"macOS\"},\"ip\":\"203.0.113.24\"},\"visualSignature\":{\"text\":\"Alice Ng\",\"type\":\"typed\"}}}"
  ],
  "keys": [
    {
      "identity": "loans$bank.example",
      "selector": "btps1",
      "publicKey": "-----BEGIN PUBLIC KEY-----\nMIIBIjANBg…\n-----END PUBLIC KEY-----",
      "fingerprint": "P3jb2C0c6XutGbtPyrDjDfY+M8IICzA5Ym8YkTZerAs="
    }
  ],
  "timestamps": [
    {
      "cosignatureSha256": "dd4dbaa7de33b8b8412fd83799a3d2e152a80001bfdcbaff764043d57bcda471",
      "token": "BASE64OFTHERFC3161TIMESTAMPTOKEN"
    }
  ],
  "keyChains": [
    {
      "identity": "loans$bank.example",
      "records": [
        {
          "rotation": {
            "type": "btps.keyRotation.v1",
            "identity": "loans$bank.example",
            "from": {
              "selector": "btps1",
              "fingerprint": "P3jb2C0c6XutGbtPyrDjDfY+M8IICzA5Ym8YkTZerAs=",
              "publicKey": "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA"
            },
            "to": {
              "selector": "btps2",
              "fingerprint": "q7Lw0Zt2b8VdXc5Ko3Rj9Hs6Fe1Gm4Na8Pu2Ty5Wi0E=",
              "publicKey": "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEB"
            },
            "at": "2026-11-10T00:00:00.000Z",
            "expiry": "planned",
            "prev": null
          },
          "signatures": [
            {
              "by": "from",
              "algorithmHash": "sha256",
              "value": "BASE64-SIGNATURE",
              "fingerprint": "P3jb2C0c6XutGbtPyrDjDfY+M8IICzA5Ym8YkTZerAs="
            },
            {
              "by": "to",
              "algorithmHash": "sha256",
              "value": "BASE64-SIGNATURE",
              "fingerprint": "q7Lw0Zt2b8VdXc5Ko3Rj9Hs6Fe1Gm4Na8Pu2Ty5Wi0E="
            }
          ]
        }
      ]
    }
  ],
  "arrivals": [
    {
      "cosignatureSha256": "dd4dbaa7de33b8b8412fd83799a3d2e152a80001bfdcbaff764043d57bcda471",
      "arrivedAt": "2026-11-02T00:00:03.000Z",
      "receivedBy": "loans$bank.example",
      "selector": "btps1",
      "signature": {
        "algorithmHash": "sha256",
        "value": "BASE64-SIGNATURE",
        "fingerprint": "P3jb2C0c6XutGbtPyrDjDfY+M8IICzA5Ym8YkTZerAs="
      }
    }
  ]
}
```

A key counts only when its fingerprint is its own: a bundle cannot pair one key with another's fingerprint. Here the bank rotated `btps1` to `btps2` after the agreement: DNS may no longer have `btps1`, and its chain still carries it. `keyChains[].operatorAnswer`, when the builder keeps it, is the operator's signed answer that served the chain, whole. Its key, like every key in the bundle, is whatever the builder put there.

## What a reader learns

`verifyEvidenceBundle` reports `BTPEvidenceFacts`:

| Fact                       | Means                                                                                                                                                                                                                                                                                                                                 |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `contentSha256`            | the agreement's content hash, as the bundle holds it                                                                                                                                                                                                                                                                                  |
| `originatorSignatureValid` | the originator's signature is over this content                                                                                                                                                                                                                                                                                       |
| `originatorKey`            | the key it was checked with: `{ identity, selector, fingerprint }`                                                                                                                                                                                                                                                                    |
| `originatorKeyChain`       | that key against the originator's key chain, when the bundle has one (below)                                                                                                                                                                                                                                                          |
| `termsAttached`            | each term is the SHA-256 of one of its attachments, as attached                                                                                                                                                                                                                                                                       |
| `statements[]`             | each statement: `signer`, and since 1.2 its entry's `name` and `email` and the name it signed with (`signedName`), with `nameGiven` for an email signer; `signatureValid` (its cosignature's), `keyKind` (`identity` or `device`, with `delegatedBy` and `attestedBy`), `key` (and a device's `delegationKey`), `statementMatches`, `decision`, `agreementMatches`, `termsMatch`, `withinDeadline`, `inOrder`, and its `timestamp`, `arrival` and `keyChain`, when it has them |
| `keysConfirmedOnline`      | `false` unless checked `online`: then true when every signing key is confirmed as its identity's, by its chain, or by its key as DNS or its host gives it now                                                                                                                                                                                                            |
| `complete`                 | every fact above holds, every signer accepted, once, and, since 1.2, every email signer named itself (`nameGiven`)                                                                                                                                                                                                                 |

**`statementMatches`** says the statement's text is exactly the one its cosignature signed: the bundle has one text for each cosignature, its SHA-256 is the cosignature's `statementSha256`, it is in its one RFC 8785 form and keeps the statement's rules, and it names the cosignature's agreement, signer, artifact and `previous`. When it does not hold, nothing the text says is taken: `decision` is left out, `termsMatch` and `withinDeadline` do not hold, and the facts that remain (`agreementMatches`, `inOrder`) are read from the signed cosignature. `complete` needs it.

**Who signed, by name.** Since 1.2, each statement reports its signer's entry in the agreement: `name`, its legal name, when the entry has one, and `email`, for an email signer only. `signedName` is the name the signer gave in its own statement, when it gave one. For an email signer, `nameGiven` says whether its statement carries that name, as an email signer's must; `complete` needs it. An email signer is shown by its legal name, its guest address (`signer`) and its email. Every party's bundle shows the same, because every signer holds every statement.

A statement's `visualSignature`, `consent`, `viewedAt`, `viewedFrom` and `signedFrom` are not facts it reports: they are in the bundle's statement text as the signer signed it, covered by `signatureValid` and `statementMatches`, for the reader to read. A bundle with a statement that breaks their rules reports `statementMatches: false`.

**What `complete` means, plainly.** The bundle is consistent with the keys it carries. It does **not** say each key was its identity's when it signed: a bundle forged with fresh keys labelled as the parties is consistent too. That is why every fingerprint is printed: a reader who needs more anchors the key chains on a fingerprint they kept (`anchors`, `--anchor`), or checks the keys online (`online`, `--online`). Providers make that possible: they never reuse a selector for a different key, and publish a key rotation record for every new key ([Key rotation](./keyRotation.md)).

**A key chain** reports, for a signing key: whether the chain is valid and the key is in it, whether it is anchored, and on what; whether a lost key's rotation in it is unconfirmed (`authorityUnverified`); the operator's answer, when the bundle keeps one (`operatorAnswer`: who signed it, whether its signature holds, whether it is for this chain, and whether the operator's key is anchored). An operator's answer confirms a lost key's rotation only when its key is anchored as the operator of the chain identity's domain: the fingerprint you name for that domain (`operators`, `--operator <domain>=<fingerprint>`), or, online, the key of the operator DNS names there (`--online`). A forger can sign an "operator's answer" with a key they put in the bundle themselves, and a counterparty whose key you kept could sign one for anyone, so a plain `--anchor` never confirms an answer, and an answer by a key nobody named confirms nothing; when the key was rotated away (`rotatedAt`) or expired (`expiredImmediately`); whether the time the signer claims is in the key's window (`signedInWindow`), and the timestamp's time too (`signedInWindowIndependently`). When an owner expires its key from before a statement that, by its timestamp or its signed arrival, had already arrived, `disownedAfterTheFact` says so. The facts in full: [In an evidence bundle](../protocol/specifications/key-rotation.md#in-an-evidence-bundle). A key chain fact never changes `complete`.

**A timestamp** reports `imprintMatches` (over this statement's cosignature), `signatureValid`, `time`, `authority`, `timestampingKeyUsage` (the signer's certificate is a timestamp authority's: its one extended key usage is timeStamping, critical, as RFC 3161 requires, so a TLS server's certificate under a trusted root is not) and `trusted`, given the roots the reader trusts. Every BTPS server checked each token on receipt, but BTPS never judges which authority signed it: any valid authority's token passes, and whether it is one the reader trusts is the `trusted` fact. A timestamp never changes `complete`.

## The code

### Build it

From the agreement journey (`tests/e2e/agreements.e2e.test.ts`):

```ts
import { buildEvidenceBundle } from '@btps/sdk/trust';

const bundle = buildEvidenceBundle(
  {
    originator: 'loans$bank.example',
    agreement,
    cosignatures, // as they travelled, in the order taken
    statements, // each one's statement, as decryptVerify opened it (cosigned), in the same order
    timestamps, // since 1.2: the tokens that travelled beside the cosignatures, as received
  },
  // The public key behind each signature: the originator's, each identity's, a device's delegator's and attestor's.
  (identity, selector) => keys.lookup(identity, selector),
);
```

It writes each statement as the exact text its cosignature signed, and keeps one token for each cosignature, matched by its `cosignatureSha256`. Give it the tokens from every artifact that carried them: a forward carries the same token again, and a token for a cosignature not in the bundle is left out. It refuses to build without every key it needs (`BTP_ERROR_RESOLVE_PUBKEY`), and a device's cosignature without the delegated artifact that delivered it (`BTP_ERROR_VALIDATION`).

### Keep key chains and arrivals

Sign an arrival as each cosignature arrives, and keep it with the cosignature. When you build, look up each signing identity's chain, with the operator's answer that served it:

```ts check
import { createDefaultKeyResolver, type PemKeys } from '@btps/sdk/crypto';
import {
  cosignatureSha256,
  signArrival,
  type BTPCosignature,
  type BTPEvidenceKeyChain,
} from '@btps/sdk/trust';

// As a cosignature arrives: when, signed by you, then.
export const arrived = (
  cosignature: BTPCosignature,
  you: string,
  selector: string,
  keys: PemKeys,
) =>
  signArrival(
    {
      cosignatureSha256: cosignatureSha256(cosignature),
      arrivedAt: new Date().toISOString(),
      receivedBy: you,
      selector,
    },
    { pemFiles: keys },
  );

// When you build: each signing identity's chain, asking its host as you.
export async function keyChainsFor(
  identities: string[],
  you: string,
): Promise<BTPEvidenceKeyChain[]> {
  const resolver = createDefaultKeyResolver({ from: you });
  const chains: BTPEvidenceKeyChain[] = [];
  for (const identity of identities) {
    const lookup = await resolver.resolveKeyChain?.(identity);
    if (lookup?.status === 'chain' && lookup.records.length > 0) {
      chains.push({ identity, records: lookup.records, operatorAnswer: lookup.answer });
    }
  }
  return chains;
}
```

Pass them to `buildEvidenceBundle` as `keyChains` and `arrivals`. A key `keyOf` no longer finds, its DNS record retired, is taken from its identity's chain; the keys of the operators and of the arrivals' signer join `keys`.

### The timestamps come with the cosignatures

Since 1.2, a bundle's builder does not ask for timestamps: each token was asked for by the provider that sent its cosignature, before sending, and every server checked it on receipt. Keep each token as it arrived, beside its cosignature, and pass them as `timestamps`. How a sender gets one: [A signer answers](./agreements.md#a-signer-answers).

### Check it

```ts
import { verifyEvidenceBundle, describeEvidenceFacts } from '@btps/sdk/trust';

const facts = await verifyEvidenceBundle(bundle, {
  trustedTimestampRoots: [tsaRootPem],
  anchors: [keptFingerprint], // a signing key's fingerprint you kept, as its identity's key when you saw it
  operators: { 'client.example': keptOperatorFingerprint }, // a domain's operator's key you kept
});
console.log(describeEvidenceFacts(facts));
```

To confirm each key online as well, pass `online`, with a key resolver's `resolveKeyChain` and, since 1.2, the resolver itself as `keyResolver`:

```ts check
import { createDefaultKeyResolver } from '@btps/sdk/crypto';
import { verifyEvidenceBundle } from '@btps/sdk/trust';

export async function checkOnline(bundle: unknown, you: string) {
  const resolver = createDefaultKeyResolver({ from: you }); // asks each host as you
  return verifyEvidenceBundle(bundle, {
    online: {
      resolveKeyChain: (identity) => resolver.resolveKeyChain!(identity),
      keyResolver: resolver, // a key not in DNS is confirmed through its host
    },
  });
}
```

A signing identity with no key chain is confirmed by its key at the signature's selector now. With this `keyResolver` it is found as a server finds it: in DNS or, when DNS has no record for it, from its host. Without `keyResolver`, in DNS only, so the key of a hosted identity, which is not in DNS, is not confirmed online.

From the command line:

```sh
npx -p @btps/sdk btps-verify-evidence bundle.json
npx -p @btps/sdk btps-verify-evidence bundle.json --json
npx -p @btps/sdk btps-verify-evidence bundle.json --timestamp-root tsa-root.pem
npx -p @btps/sdk btps-verify-evidence bundle.json --anchor P3jb2C0c6XutGbtPyrDjDfY+M8IICzA5Ym8YkTZerAs=
npx -p @btps/sdk btps-verify-evidence bundle.json --operator client.example=MKuYNEiUPBKA3VWHwxjZgEgC6axgI3wq9J60E6Yq/ys=
npx -p @btps/sdk btps-verify-evidence bundle.json --online 'you$your.example'
```

It prints each signer with its entry's name and email, an email signer with the name it signed with (or `NO NAME GIVEN`), and each token's time and authority. `--anchor` and `--operator` are repeatable. `--online` asks each signing identity's host for its chain as the identity you give, and checks each key without a chain as a server finds it: in DNS, or, when DNS has no record for it, from its host.

| Exit code | Means                                                    |
| --------- | -------------------------------------------------------- |
| `0`       | the agreement is complete                                |
| `1`       | it is not; the facts say why                             |
| `2`       | the file could not be read, or is not an evidence bundle |

A key chain fact and an online check never change the exit code. The printed facts end with each key's fingerprint and "keys from the bundle, not confirmed online", unless `--online` confirmed them. The security suite reads a bundle forged with fresh keys this way, and checks that both are shown (`tests/security/reviewFixes.security.test.ts`).

## Errors

| Code                       | Status | Who refuses            | When                                                                                                                          |
| -------------------------- | ------ | ---------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `BTP_ERROR_VALIDATION`     | 400    | `verifyEvidenceBundle` | not an evidence bundle (another format, a missing originator, a cosignature with both a `selector` and a `delegatedArtifact`, a timestamp token that is not base64 or is over 16,384 characters) |
| `BTP_ERROR_RESOLVE_PUBKEY` | 401    | `buildEvidenceBundle`  | a key it needs cannot be found                                                                                                |
| `BTP_ERROR_VALIDATION`     | 400    | `buildEvidenceBundle`  | a device's cosignature without the delegated artifact that delivered it                                                       |
| `BTP_ERROR_VALIDATION`     | 400    | `timestampTokenOf`     | the authority granted no token                                                                                                |

Anything else is a fact, not an error: a signature that does not hold, a statement that is not the one signed, a term not attached, an answer late or out of order, a key out of its window, a key that cannot be confirmed online.

## Protocol and platform

The protocol defines the file, the signatures and what each fact means, and every server checks each cosignature's token on receipt. Getting a token for each cosignature it sends, keeping every token it receives, building a bundle, signing arrivals, keeping key chains, and deciding when a party may have one are the platform's. Choosing which timestamp authorities to trust is the reader's. The rules in full: [The evidence bundle](../protocol/specifications/transporter-artifact.md#the-evidence-bundle).
