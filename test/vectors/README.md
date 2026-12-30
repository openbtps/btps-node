# BTPS golden vectors

These are the vectors for BTPS 1.1 and 1.2. Every runtime must reproduce them exactly: Node, web, and
later iOS and Android. The runner is
[`packages/verify-btps-vectors`](../../packages/verify-btps-vectors/).

**All keys here are TEST-ONLY RSA-2048 keys generated locally.** They are
committed on purpose, so secret scanners will flag the PEMs, and they must
never be used for anything else. No vector was produced by AWS KMS or a
device keystore: `custody` names the mode a vector stands for, and the
algorithm is the one that mode uses.

| File                                  | Content                                                                                                                                                                                                                                                          |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `jcs.vectors.json`                    | RFC 8785 cases: key order, unicode, nesting, integer money, whitespace, UTF-16 sort, escaping, number forms. Also cases that must be rejected: duplicate names (including escaped and nested), lone surrogates, numbers that overflow a double, trailing content |
| `kms-signature.vector.json`           | `custody: managed`. RSASSA-PKCS1-v1_5/SHA-256 (KMS `RSASSA_PKCS1_V1_5_SHA_256`) over the JCS form of `payloadRaw`                                                                                                                                                |
| `self-held-signature.vector.json`     | `custody: self-held`. Same algorithm, signed via WebCrypto, with its own key                                                                                                                                                                                     |
| `oaep-wrap.vector.json`               | the **encryption** key, and an AES key wrapped with OAEP-SHA-256 / MGF1-SHA-256 (KMS `RSAES_OAEP_SHA_256`)                                                                                                                                                       |
| `oaep-mgf1-sha1.negative.vector.json` | a wrap to the same key with MGF1-SHA-1, which every runtime must refuse                                                                                                                                                                                          |
| `selectors.vector.json`               | item 6: the sender rotated btps1 to btps2 and the receiver is on btps1                                                                                                                                                                                           |
| `sdk-defects.vector.json`             | item 10: GCM tags of 16, 12 and 4 bytes, and identities with extra `$`                                                                                                                                                                                           |
| `known-failing.json`                  | the item checks still expected to fail, with what fixes each. Empty in 1.1: every check must pass                                                                                                                                                                |

### The protocol vectors

What any BTPS 1.1 or 1.2 implementation, in any language, must accept, refuse and
reproduce. They are written from the specification (`scripts/protocol-vectors.mjs`),
not computed by the SDK, so they test the SDK rather than repeat it. Each file
says in its `description` how to read its cases.

| File                             | Content                                                                                                                                                                                                                                                                      |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `addresses.vectors.json`         | addresses to accept and to refuse (each with why: two `$`, a `:`, a look-alike letter, a 254-character domain, …), and pairs that are the same identity                                                                                                                      |
| `documents.vectors.json`         | documents of each artifact type (trust request, trust response, invoice, receipt, payslip, letter, lifecycle event) to accept and to refuse, every field limit at the limit and one over, and the event-envelope rule                                                        |
| `signed-artifacts.vector.json`   | two transporter artifacts exactly as they travel: a plain invoice and the same invoice encrypted to the receiver, each with its canonical form and signature. Decrypting the second with the receiver's key gives `document`                                                 |
| `device-key-proof.vector.json`   | a device moving to a new key: the key proof's payload, its canonical form and the new key's signature                                                                                                                                                                        |
| `time-window.vectors.json`       | `issuedAt` inside and outside the server's window, at the edges and just past them                                                                                                                                                                                           |
| `versions.vectors.json`          | BTPS 1.2: the versions a 1.2 implementation takes and refuses, and the version it stamps each artifact with: 1.1.0 for anything 1.1 can say, 1.2.0 only for what 1.2 adds                                                                                                    |
| `documents-1.2.vectors.json`     | BTPS 1.2: the 1.2 document rules (the withdrawn event, note formats, discounts, BoundView, the signatory, totals, line roles and the recipient), each under the version it applies to, and the 1.1 documents they must leave valid under 1.1.0. A `template` is 1.1.0 only: taken under 1.1.0, refused under 1.2.0 |
| `event-chain.vectors.json`       | BTPS 1.2: each `withdrawn` and `follows` against what the receiver holds of the event it names: its own sender's open proposal, the other party's, an answered one, none                                                                                                     |
| `sync.vectors.json`              | BTPS 1.2: a sent artifact and the `syncOf` that names it, sync envelopes to accept and refuse, and sentbox `meta.delivery` entries to accept and refuse                                                                                                                      |
| `responses.vectors.json`         | BTPS 1.2: server responses whose `status.retryAfter` (whole seconds, zero or more, on a 429 only) and `status.closing` (`true` only) to accept and refuse, each in a `1.2.0` response only                                                                                   |
| `trust-permissions.vectors.json` | BTPS 1.2: trust request, answer and send envelopes carrying permission names, to accept and refuse; the values in an opened request or answer against its names; an answer's `granted` against the requester's trust record; a send's `documentType` against the receiver's  |
| `details.vectors.json`           | BTPS 1.2: `DETAILS_CHANGED`, `DETAILS_REQ` and `DETAILS_RES` envelopes to accept and refuse, and each against the receiver's trust record and, for a response, the request it names                                                                                          |
| `trust-renewal.vectors.json`     | BTPS 1.2: trust requests that renew a trust their sender ended (`renews`), envelopes to accept and refuse, and requests, bare and renewing, against the receiver's trust record |
| `agreements.vectors.json`        | BTPS 1.2: agreements, their answer events, envelopes and opened statements to accept and refuse; events carrying cosignatures, as every server checks them on receipt; a cosignature opened by its recipient; the content and cosignature hashes; each answer against its agreement and the answers before it; evidence bundles and the facts an offline verifier reports for each (sections below) |
| `key-rotation.vectors.json`      | BTPS 1.2: key chains of rotation and expiry records, with the facts a verifier reports for each and whether a verifier online refuses it; a record's `prev` hash                                                                                                             |
| `key-signers.vectors.json`       | BTPS 1.2: whether a live artifact signed by a key of a verified chain is taken now: the current key and a key within its grace, a retired key, an expired one                                                                                                                |
| `boundview.vectors.json`         | BTPS 1.2: `cases`, well-formed BoundViews, each with `expect.show` and `expect.problems` (every failed check by `check`: `keyFacts`, `shownInFull`, `notHidden`, with its `field` or `element`, in any order); `written`, a bound value, its binding and the exact string drawn. The rendered pictures are in `boundview-pictures.vectors.json` |
| `boundview-pictures.vectors.json` | BTPS 1.2: `pictures`, each a `name`, a `document` carrying a BoundView that passes every check, a `scale`, and `sha256`, the SHA-256 of the PNG `renderBoundView` gives. A receiver drawing some other way must draw these the same, pixel for pixel |
| `manifest.json`                  | every file above with the SHA-256 of its bytes, so a copy of the set can be checked whole                                                                                                                                                                                    |

`agreements.vectors.json` has these sections. Since 1.2 an agreement's statements travel as
cosignatures: encrypted once to the originator and every signer, signed over the ciphertext, on the
event's envelope, each with its RFC 3161 timestamp token beside it (`timestamps`). The tokens are
signed by a test authority made at generation, with a key of its own that is never kept.

| Section             | Content                                                                                                                                                                                                                                                                                       |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `documents`         | agreements, read as `documents-1.2.vectors.json` is, under `version`. Each carries its `salt`                                                                                                                                                                                                 |
| `events`            | agreement events, read the same way. An event carries no `statement` or `statements`: one that does is refused                                                                                                                                                                                |
| `cosigned`          | a cosignature's opened statement, `{ statement, padding }`, to accept or refuse by the statement's own rules: its decision, visual signature, consent, times, signing contexts, `artifactId`, and padding exactly to its bucket                                                               |
| `envelopes`         | transporter artifacts as a server reads them, unopened                                                                                                                                                                                                                                        |
| `cosignatures`      | events carrying cosignatures, as every server checks them on receipt without decrypting, by the public keys given in `keys` (by identity and selector): signatures by identity keys and by devices, who may carry which, one document, one each, the chain, and a device's delegated artifact. Each carries a valid token beside each cosignature (`timestamps`), which an `accept` case must pass too |
| `timestamps`        | events whose RFC 3161 tokens beside their cosignatures every server checks on receipt, without decrypting, against its clock (`now`, the checker's own when absent) and the protocol's 300 second window: one per cosignature by its SHA-256 and no other, over that SHA-256, signed by the certificate it carries, a timestamp authority's (RFC 3161 §2.3), dated no later than the window. A refusal is `BTP_ERROR_COSIGNATURE_TIMESTAMP` (`error`) |
| `opened`            | a cosignature opened by a recipient with its private key (`receiver`, a test-only key): `accept` opens to `statement` exactly, `refuse` is refused, `not-a-recipient` is not for it                                                                                                           |
| `documentType`      | a send against the receiver's grants, as in `trust-permissions.vectors.json`                                                                                                                                                                                                                  |
| `stamped`           | the version each artifact is stamped with                                                                                                                                                                                                                                                     |
| `contentSha256`     | the SHA-256 of an agreement's RFC 8785 form without `originatorSignature`                                                                                                                                                                                                                     |
| `cosignatureSha256` | the SHA-256 of a cosignature's RFC 8785 form, signature included, without a device's delegated artifact: what the next names as `previous`                                                                                                                                                    |
| `statements`        | the originator's platform's rules between an opened answer (`answer`: its event, its cosignature and its opened statement) , its `agreement`, and the answers already taken (`earlier`)                                                                                                       |
| `bundles`           | evidence bundles, which hold `cosignatures` and each one's statement text in `statements`, and the facts an offline verifier reports for each                                                                                                                                                 |

While 1.2 is built, the 1.2 checks that fail are listed in `known-failing.json`, each with
the change that makes it pass; the list is empty again before 1.2 is released.

A long string in a document case is written as a `fill` (its length and
any prefix or suffix) and a long list as a `repeat`, so a 100,000-character
letter body need not be spelled out.

The multi-step flows (identity lookup through the host, device registration,
refresh, delegation) are not vectors: they need live servers, and the
end-to-end journeys in `tests/e2e` prove them.

The signing keys and the encryption key in these vectors are distinct, and a
check enforces it. They are keys in different roles: the signature vectors
stand for a delegator or device key, which only signs, and the wrap vector
stands for a receiver's key, which is only encrypted to. This is not a rule
that one identity holds two keys. BTPS keeps one key per identity; item 9 of
the 1.1 addendum (separate signing and encryption keys) was withdrawn on
2026-10-11.

The item 6 vectors cover the artifact's selector naming the sender's own
signing key, and the encryption-key lookup rule. Item 6c (a DNS-over-HTTPS
client) was withdrawn on 2026-10-11: lookup stays DNS first, then the
address's host, so it has no vector.

## Changing vectors

Vectors are frozen once other code is tested against them. There are no
item 9 key-use vectors: item 9 was withdrawn on 2026-10-11.
`generate-vectors.mjs` writes only the files that are missing. `--force`
regenerates every key and random byte; if you use it, say so in the pull
request, since every test that reads these files changes with them. It
always rewrites `manifest.json`, and a check fails when any file differs
from its manifest entry. To add a vector: run the generator, format the new
file with Prettier, then run the generator again so the manifest hashes the
formatted bytes.

To check that the committed set is what the generator makes, without
`--force`: run it with `--force` in a copy of the tree, format that copy's
files with Prettier, and compare. Only keys, signatures, wrapped keys, IVs,
timestamp tokens and the hashes over them may differ, and the copy must pass
`verify-btps-vectors` but for its manifest.

Money: RFC 8785 serialises an integer above 2^53 − 1 as the nearest double,
which for money would mean a silently different amount. The 1.1 documents
therefore refuse any amount that is not a safe integer of minor units.
