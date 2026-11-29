---
title: What's new in 1.2
sidebar_label: 1.2
slug: /whats-new/1-2
---

# What's new in 1.2

BTPS 1.2 is the beta: the wire settles, and changes after it should only add, not break. A 1.2 provider talks to every 1.1 provider, and nothing a 1.1 provider sends changes. Each feature below has its own guide, with its flow, its artifacts, code for both sides, and its errors.

:::tip Upgrading from 1.1?

Start with [Migrating from 1.1 to 1.2](./version-1-2-migration.md): what changes for you, the steps in a safe order with rollback at each, and the order to adopt each feature in.

:::

**[Trust permissions](../features/trustPermissions.md).** A trust request lists what it asks for, `send:` and `detail:` names, each required or optional. The receiver grants all of it or part of it, and either side can change it later. A trust is no longer all or nothing.

**[Document types on sends](../features/documentTypes.md).** Under a trust with permissions, every send names its `documentType` on the envelope, and the receiving server takes only the types the trust grants, without opening the document.

**[Details refresh](../features/detailsRefresh.md).** Each side is told when the other's details change, and fetches again only the details it already holds by the trust, instead of sending a new trust request.

**[Verification](../features/verification.md).** A provider signs what it checked of a sender, and the sender's trust request carries it. The receiver gets the facts and decides whose verifications it trusts; BTPS verifies no one.

**[Agreements](../features/agreements.md).** A new document type that asks to be accepted, such as a contract or a phone plan, signed by each signer in turn or in any order. A signer's signed answer may also carry its own visual signature (`visualSignature`), its consent to sign electronically (`consent`), when it first viewed the agreement (`viewedAt`), and where it viewed and answered from (`viewedFrom`, `signedFrom`). Each is optional and covered by the answer's signature ([An answer](../features/agreements.md#an-answer)).

**[Cosignatures](../protocol/specifications/transporter-artifact.md#cosignatures).** An agreement's answers are signed the way everything else in BTPS is: encrypted first, then signed. Each signer's statement is encrypted once to the originator and every signer, signed over that ciphertext, and carried on the event's envelope, so every BTPS server on the way checks the signer's signature on receipt, without decrypting, and `decryptVerify` gives each recipient the statement exactly as it was signed (`cosigned`). Who signed, and in what order, is readable; what each signer said is encrypted, and padded so its length does not give the decision away. An agreement gains a `salt`, so its readable `contentSha256` cannot confirm a guess at its text. Devices send and open cosignatures with their own key, as they do documents ([Cosignatures on a device](../features/devices.md#cosignatures-on-a-device)), and a forwarded cosignature's key is checked by its history, so a signer's rotation does not stop a forward.

**[Evidence bundles and timestamps](../features/evidenceBundles.md).** One file that proves an agreement offline, with optional RFC 3161 timestamps and the signers' key chains, made and checked from code or the command line. It holds the cosignatures as they travelled and each statement's exact text, and says whether each text is the one signed (`statementMatches`).

**[Key rotation](../features/keyRotation.md).** An identity's keys form a signed chain its host serves, and every server checks each arriving key against it: a key rotated away is taken for a day's grace, a compromised one is refused at once, whatever DNS still has. Old keys can be retired and deleted, and what they signed stays verifiable.

**[Hosted keys sign](../protocol/specifications/key-rotation.md#finding-a-signature-key).** A key to check a signature is found as a key to encrypt to is: in DNS, then, when DNS has no record for it, from the identity's host, in an answer its domain's operator signed, at the selector the signature names. So an identity whose key is not in DNS, as a provider's hosted addresses are, signs documents, cosignatures, delegations and attestations that any BTPS server checks. A server, a device opening a result, and an online evidence check all find keys this way. A domain's operator's own key stays in DNS only.

**[Withdrawing proposals](../features/withdrawingProposals.md).** A payer takes back an unanswered proposal (`paid`, `disputed`, …) and may propose again later, with the chain kept traceable.

**[Devices](../features/devices.md).** A device's own key to its documents, sync between a user's devices, and each send's delivery.

**[Every answer signed](../features/devices.md#signed-answers-and-a-device-that-requires-them).** A server signs every answer it gives, errors and refusals included, as its `serverIdentity` under its `selector`, which is now required. There is no option to turn it off, so every device can require its provider's signature (`requireSignedBy`), and a forged answer on the network path is refused. A 1.1 sender takes a signed answer as any other.

**[Refresh tokens](../features/refreshTokens.md).** A token used twice revokes the device; a lost answer can be retried within a grace window; a racing refresh is told to wait; keys can be rotated with a proof.

**[Notes, discounts and BoundView](../features/notesDiscountsTemplates.md).** Notes with a format, discounts before tax, totals before tax and the tax, what each line column holds, who a document is for, [BoundView](../protocol/specifications/boundview/overview.md), a document's view the receiver sees exactly as the sender previewed it, with every fact drawn from signed data, and a letter's signatory. A BoundView is optional, and replaces 1.1's `template`, which is `1.1.0` only: a `1.2.0` artifact that carries one is refused.

**[Protocol versions](../features/versions.md).** How 1.1 and 1.2 talk: each artifact stamped with the lowest version that can say it, version refusals, trust requests shaped for a 1.1 receiver, and the closing signal.

**[Your platform's checks](../features/platformChecks.md).** What the server checks and what is the platform's: four middleware and their plain functions, what a sender is told of an error, the server's limits, and key caching.

**[Large payloads, a piece at a time](../protocol/security/decryption.md#large-payloads-a-piece-at-a-time).** `decryptBtpPayloadStream`, `decryptBtpPayloadStreamWithDecrypter` and `encryptBtpPayloadStream` (`@btps/sdk/crypto`) decrypt and encrypt a payload a piece at a time, so a platform can view, store or forward a large document, such as an agreement carrying many PDFs, without holding it in memory. `signBtpPayloadStream`, `signBtpPayloadStreamWithSigner` (through a `Signer`'s new optional `signDigest`) and `verifySignatureStream` sign and verify such an artifact the same way, giving the same signature bytes and answers as `signBtpPayload` and `verifySignature`. Decrypting can hold the plaintext to strict JSON as it is read (`{ strictJson: true }`). `checkDecryptedDocument` and `checkDocumentToSend` are the checks `decryptVerify` and `signEncrypt` run, exported, so a platform that streams runs the same rules: [Opening a large artifact, start to finish](../protocol/security/decryption.md#opening-a-large-artifact-start-to-finish). Nothing about the artifact or the wire format changes: they read and write exactly the artifacts the whole functions do. A decrypted piece is not trusted until the whole payload has been read without an error.

**[Lighter whole functions](../protocol/security/decryption.md#lighter-whole-functions).** `signBtpPayload` and `verifySignature` hash an artifact's text `document` a piece at a time instead of building a whole canonical copy of it, and `decryptBtpPayload` checks strict JSON with a tokenizer first, asking `assertStrictJson` only of text the tokenizer refuses. The API, the results and the errors are unchanged, and `signEncrypt` and `decryptVerify` benefit with no change. Measured on a 105 MB agreement (10 PDFs, a 176 MB payload): `decryptBtpPayload` 1,012 → 349 ms, `signBtpPayload` 424 → 150 ms, `verifySignature` 351 → 139 ms, and the extra memory to sign and verify a 140 MB artifact +406 → +140 MB. All 797 protocol vectors pass unchanged.

**Faster reading of long lines.** The server and the client now cut each connection into lines, one artifact to a line, with the SDK's own line reader instead of the `split2` package, which re-joined and re-searched the whole growing line on every network chunk, so the time and garbage to read one line grew with the square of its size. A 56 MB line took 13.7 s with `split2` and takes 37 ms now, and a 14 MB artifact (one 10 MB file), which kept a server at full CPU for about 35 s, long enough for its senders to time out, no longer does. There is nothing to change: no new option, nothing new exported, the wire is unchanged (still one JSON artifact to a line, so 1.1 and 1.2 talk as before), and an artifact over `maxArtifactSizeKb` is refused with `BTP_ERROR_ARTIFACT_TOO_LARGE` as before. `split2` is no longer a dependency of `@btps/sdk`. An artifact is still held whole while it is read and checked, so a server that raises `maxArtifactSizeKb` for very large artifacts needs memory to match ([Sizing a server for very large artifacts](../features/platformChecks.md#the-servers-own-limits)).

**[Large artifacts arriving at once](../protocol/specifications/limits.md#artifacts-across-the-server).** A server caps how many artifacts it reads at once, over every connection, with `maxArtifactsInFlight`, 2 by default (exported as `DEFAULT_MAX_ARTIFACTS_IN_FLIGHT`), and queues the rest, up to `maxArtifactsWaiting` (100 by default, exported as `DEFAULT_MAX_ARTIFACTS_WAITING`). A waiting artifact is not read: the server stops reading its connection, so TCP holds the sender and the wait costs no memory. The next one past the queue is answered `BTP_ERROR_TEMPORARILY_UNAVAILABLE` (503), and its sender sends it again later. A server holds about three times an artifact's size while it reads and checks it: two 64 MB artifacts need about 380 MB, so a server that sets nothing fits a 512 MB container. A place is held until its artifact is answered, whatever its size, so a busy server raises `maxArtifactsInFlight` for more small artifacts at once, or runs more instances ([Sizing a server for very large artifacts](../features/platformChecks.md#the-servers-own-limits)). An artifact with a place must keep arriving, so a peer cannot hold one by sending a byte every few seconds: after `artifactReadGraceMs` (30 seconds by default, exported as `DEFAULT_ARTIFACT_READ_GRACE_MS`), it must arrive at least at `minArtifactBytesPerSecond` (64 KB a second by default, exported as `DEFAULT_MIN_ARTIFACT_BYTES_PER_SECOND`), or it is answered `BTP_ERROR_SOCKET_TIMEOUT` (408) and its place freed. `maxInFlightPerConnection` still limits each connection. The wire is unchanged.

**[Artifact size: 64 MB guaranteed](../protocol/specifications/limits.md#artifact-size).** `maxArtifactSizeKb` is 64 MB (65,536 KB) by default, and at least 64 MB: every 1.2 server takes artifacts up to that size, so a sender within it is never refused for its size. That is about 30 MB of files once encoded and encrypted. A server may take more, with no maximum; a value below 64 MB is warned about and 64 MB is used. A 1.1 server keeps its own 5 MB default, so the guarantee holds between 1.2 servers. `DEFAULT_MAX_ARTIFACT_SIZE_KB` and `MIN_MAX_ARTIFACT_SIZE_KB` are both 65536.

**[Line item text](../protocol/specifications/limits.md#line-items).** In a `1.2.0` invoice or receipt, a line item column name and a text cell are at most 1,000 characters (`BTPS_FIELD_LIMITS.lineItems.cell`). Number cells and `1.1.0` documents are unchanged.

**[Attachments: 20 guaranteed, providers may take more](../protocol/specifications/limits.md#attachments).** In a `1.2.0` document of every type, every receiver takes 20 attachments, so a sender that sends 20 or fewer is never refused for its count. A receiver may take more, up to 1,000 by type, with `maxAttachments` on `BtpsServer` and on `decryptVerify`, which counts an encrypted document's attachments since a server cannot. A sender may hold its own documents to fewer, from 0, with `maxAttachments` in `signEncrypt`'s options; sending more than 20 is its own risk, since a receiver that takes only 20 refuses it. An agreement's terms are held to the same number. The setting is one number, or one for each type (`BTPAttachmentLimits`). A `1.1.0` document still carries at most 10, as in 1.1, and the wire is unchanged. How large the files may be together is still `maxArtifactSizeKb`.

## Upgrading from 1.1

A 1.1 provider upgrades without changing what it sends. What changes in the trust and token stores, which answers a 1.1 caller now handles, which middleware to register, and the order to adopt each feature in: [Migrating from 1.1 to 1.2](./version-1-2-migration.md).

Every change is in the [changelog](https://github.com/openbtps/btps-node/blob/release/1.2/CHANGELOG.md). The rules in full are in the [specification](../protocol/specifications/overview.md).
