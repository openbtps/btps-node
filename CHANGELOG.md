# Changelog

All notable changes to `@btps/sdk` and the BTPS protocol it implements. The
format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and
versions follow [Semantic Versioning](https://semver.org/).

## [1.2.0-rc.3.8] — 2026-12-30 (beta, release candidate)

A requester that ends a trust on its own side can ask for it again. Before,
its receiver's provider, never told of the end, still held the trust as active
and refused every new request as already trusted, until the trust expired (up
to a year). A request may now name the trust its sender ended (`renews`); it
is taken once, as a new pending request. A bare request on an active trust is
still refused.

A long invoice keeps its BoundView. Its limits are raised so that a document
of several hundred lines fits: 5,000 text elements over about 30 A4 pages,
where 1,000 stopped a typical design at 50 to 150 lines. The receiver's
checks are made faster to match, with the same results, and the key facts
check gets a work budget, as the contrast check has. `BTPS_FIELD_LIMITS`
can now be imported, so a platform checks against the protocol's own
numbers. Everything else is as in rc.3.7 below; `@btps/boundview` is released in step
and now needs this SDK.

Once an agreement is complete, every party's evidence is the same, on any
provider. Every cosignature now travels with an RFC 3161 timestamp token,
which the provider sending it asks an authority for before it sends, and
which every BTPS server checks on receipt without decrypting; the originator
forwards each token with its cosignature as received, so every party's
evidence bundle holds the same tokens. **An answer or forward without its
tokens is now refused** (`BTP_ERROR_COSIGNATURE_TIMESTAMP`), an rc.3.7 one
included. An agreement may name each signer's legal name and email, and a
signer who signs through a guest address made from an email (an email signer)
names itself in its answer.

### Decided

- A bare trust request on an active trust stays refused
  (`BTP_ERROR_TRUST_ALREADY_ACTIVE`): that refusal is the shield against
  repeated asking. Only a request naming the ended trust's request id
  (`renews`) gets through, once. (Founder, 2026-12-21.)
- A trust record keeps the id of the request it came from (`requestId`). A
  provider MUST write it on every trust it records from this release on; a
  record made before has none and cannot be renewed: that pair recovers when
  the trust expires. (Founder, 2026-12-21.)
- The SDK server never writes a trust record: the provider records a renewal
  as pending in its handler. (Founder, 2026-11-07.)
- The release is 1.2.0-rc.3.8. (Founder, 2026-12-21.)
- Once an agreement is complete, every party's evidence is identical, on any
  provider: a timestamp token beside every cosignature is required, and an
  email signer is shown by legal name, guest address and email. Which
  timestamp authority to trust is not judged by BTPS: any valid authority's
  token passes, and `trusted` stays a reported fact. Answers without tokens,
  rc.3.7's among them, are refused: agreements are 1.2 only, and 1.2 has had
  no final release. (Founder, 2026-12-30.)

### Added

- **`renews`, a request that asks again for the trust its sender ended.** A
  new `TRUST_REQ` envelope field, 1.2.0 only (so the request carries
  permissions), never with `change`, at most 100 characters
  (`BTPS_FIELD_LIMITS.trustRequest.renews`): the `requestId` of the ended
  trust. `validateTrustRequest` takes it only while the receiver's record is
  active and keeps that same `requestId`, and all the other limits hold
  (blocked, `retryAfterDate`); otherwise it is refused,
  `BTP_ERROR_TRUST_NOT_ALLOWED`. A record without `requestId` cannot be
  renewed. The provider records a taken renewal as a new pending request under
  the new request's id, so a repeat naming the old id no longer matches: it
  works once per trust. A device sets it with `trust.request`'s
  `options.renews`; to a 1.1 receiver it is left out with the other permission
  fields (`shaped.leftOut`), and that receiver refuses the request as already
  trusted.
- **`renewsActiveTrust`.** A renewal that was taken reaches the Transporter
  handlers flagged as one: a third handler argument, `BTPArrivalFacts`
  (`{ renewsActiveTrust?: true }`), and the same field on what `forwardTo` and
  onArtifact middleware get.
- **`BTPTrustRecord.requestId`**, optional: the id of the trust request the
  trust came from (`BtpTrustRecordSchema` takes it).
- **Golden vectors**: `test/vectors/trust-renewal.vectors.json`, renewing
  envelopes to accept and refuse, and requests, bare and renewing, against the
  receiver's record.

- **A work budget for the key facts check** (`KEY_FACTS_WORK_LIMIT`,
  500,000, from `@btps/sdk/server` and `@btps/sdk/boundview`, beside
  `CONTRAST_WORK_LIMIT`). The check counts its work: each key fact written
  in each format its kind is drawn in, and each character a text that writes
  it shows. A BoundView that would need more fails the check with
  `{ check: 'keyFacts', message: 'it is too complex to check its key facts' }`:
  it is not shown, and the document is accepted, as for any BoundView that
  fails a check. A crafted BoundView, a money format of its own for each of
  5,000 texts over a document of 10,000 lines (20,000 key facts), cost a
  receiver 57 s at rc.3.7's caps (100,000,000 steps at the new ones); it now
  stops at the budget, in about 0.5 s on the bench. The long invoice above
  needs about 42,000, under a tenth of it. Under the budget every result is
  as before.

- **`BTPS_FIELD_LIMITS` from `@btps/sdk` and `@btps/sdk/boundview`.** The
  protocol's field limits, read-only (`as const`), the same object from
  both, so a platform checks a document or a BoundView against the numbers
  a receiver uses instead of copying them. `@btps/sdk/boundview` stays safe
  for a browser or a web worker: the limits are plain numbers and bring no
  server code with them. (`@btps/sdk/server` has exported them all along.)
- `bench/boundView.bench.ts`: what a receiver spends on a long invoice's
  BoundView, at rc.3.7's caps and at rc.3.8's, and on one crafted to cost.

- **`timestamps`, an RFC 3161 token beside each cosignature.** A new
  transporter artifact field, `[{ cosignatureSha256, token }]`, 1.2.0 only,
  allowed only beside `cosignatures`, and required with them, on an answer
  (`accepted`, `declined`), `agreement_progress` and `agreement_complete`:
  exactly one token per cosignature, matched by its SHA-256
  (`cosignatureSha256`), and none for anything else. `token` is a
  TimeStampToken in base64, at most 16,384 characters
  (`BTPS_FIELD_LIMITS.agreement.timestampTokenChars`); at most
  `agreement.signers` (20) tokens. The provider that sends a cosignature
  asks its authority for the token before sending (`timestampRequest`, then
  `timestampTokenOf` on the reply; the SDK makes no network call); the
  originator forwards each token with its cosignature exactly as received.
  A device sends them with `event.send`'s `options.timestamps`, beside
  `options.cosignatures`. An artifact carrying either is stamped 1.2.0.
- **`BTP_ERROR_COSIGNATURE_TIMESTAMP`** (400, "A cosignature's timestamp is
  missing or invalid", the broken rule after a colon). Every BTPS server
  checks the tokens on receipt, after the cosignatures' signatures, without
  decrypting, and refuses the artifact when a token is missing or extra, its
  imprint is not that cosignature's SHA-256, its signature does not verify
  with the certificate it carries, that certificate is not a timestamp
  authority's (RFC 3161 §2.3: its one extended key usage, timeStamping,
  critical), or its time is later than the server's clock plus its artifact
  time window (`maxArtifactAgeSeconds`, 300 seconds by default).
  `decryptVerify` also refuses, with the same error, a statement it opens
  whose token is missing or dated earlier than the statement's `signedAt`
  less 300 seconds.
- **`cosignatureTimestampsProblem(artifact, { now?, maxSkewSeconds? })`** and
  **`statementTimestampProblem(cosignature, statement, timestamps, { maxSkewSeconds? })`**,
  from `@btps/sdk/trust`: the receipt check and the opening check, for a
  platform that runs them itself. **`BTPCosignatureTimestamp`**, the entry's type.
- **A signer's `name` and `email` in an agreement.** Each entry of
  `acceptance.signers` may carry `name`, the signer's legal name (plain text,
  1 to 200 characters, the same rule as a signatory's name,
  `BTPS_FIELD_LIMITS.signature.text`), and `email` (an RFC 5321
  address, lower case, at most 254 characters,
  `BTPS_FIELD_LIMITS.agreement.signerEmail`), signed by the originator with
  the rest. A signer whose entry has an `email` is an email signer.
- **`name` on a statement** (`BTPAgreementStatement`), the signer's own legal
  name, by the same rules: required in an email signer's answer, accepted or
  declined, optional for any other. The statement is encrypted, so no server
  sees it: `agreementStatementProblem` refuses an email signer's statement
  without it ("an email signer's statement carries its name").
- **Evidence names its signers and keeps every token.** `buildEvidenceBundle`
  takes `timestamps`, the tokens that travelled beside the cosignatures, and
  keeps one for each of its cosignatures (the bundle stays
  `btps-evidence/1`; a bundle token is base64 of at most 16,384 characters
  too). `verifyEvidenceBundle` reports, for each statement, its entry's
  `name` and `email`, the statement's own name (`signedName`) and, for an
  email signer, `nameGiven`, which `complete` now requires.
  `btps-verify-evidence` prints each signer with its entry's name and email,
  an email signer by the name it signed with, and each token's authority.
- **Golden vectors**: `agreements.vectors.json` gains a `timestamps` section
  (receipt cases) and cases for the token's shape and place, signer names and
  emails, and email and account signers' statements with and without a name.

- **`isKnownArtifact`, a `JsonTrustStore` option.** `JsonTrustStore` takes an
  optional callback, `(query: BTPKnownArtifactQuery) => boolean |
  Promise<boolean>`, and answers `isKnownArtifact` with it, from wherever the
  platform keeps the artifacts it sent and received. The store keeps trust
  records, not artifacts, and the SDK keeps none. Without a callback it knows
  of none, as before, so a server using it accepts no `BTPS_EVENT` and no
  `DETAILS_RES`; a callback that throws, rejects or answers anything but
  `true` gives `false`. It is the store's answer, not middleware's: the server
  asks it inside its trust check, and middleware can only refuse. A subclass
  that overrides `isKnownArtifact` works as before. New types from
  `@btps/sdk/trust`: `JsonTrustStoreOptions` (`StorageStoreOptions` with
  `isKnownArtifact`) and `BTPKnownArtifactQuery` (`{ artifactId, from, to }`).

### Changed

- **A device's own provider does not send on an ended trust.** `BtpsServer`
  refuses a device's `artifact.send` of a document when the user's own record
  of that trust is revoked, and its `event.send` when the user's records hold
  no trust active either way and one revoked (`BTP_ERROR_TRUST_REVOKED`),
  whatever the other side still holds.
- The nest example's trust record keeps every status, `retryAfterDate`,
  `requestId` and `permissions`.

- **An answer or forward without its timestamps is refused.** An artifact
  that carries cosignatures without one valid token for each, an rc.3.7
  answer among them, is refused on receipt
  (`BTP_ERROR_COSIGNATURE_TIMESTAMP`). A platform that sends answers or
  forwards must fetch a token for each cosignature it sends of its own and
  forward the tokens it received.
- **Decrypting carries no certificate library.** The opening check
  (`statementTimestampProblem`, which `decryptVerify` runs) reads only a
  timestamp token's time, straight from the token's bytes, without `pkijs`
  and `asn1js`, and `decryptVerify` imports nothing that loads them. So an
  app that decrypts documents does not carry them, even where its bundler
  packs every import whether it is loaded or not (React Native's Metro, for
  example): `@btps/sdk/crypto`, minified, is about 233 KB, where reading the
  time through `timestampFacts` made it about 653 KB. The check, its results
  and its errors are unchanged, and the time read is `timestampFacts`'s
  `time`, to the millisecond. `timestampRequest`, `timestampTokenOf`,
  `timestampFacts` and `cosignatureTimestampsProblem` still load `pkijs` and
  `asn1js` when used. No public API changed.
- **An agreement's signer entry** is `{ address, name?, email? }`, was
  `{ address }`.
- **One limit for every name a person signs with**
  (`BTPS_FIELD_LIMITS.signature.text`, under 1.2.0): 100 → 200 characters,
  room for a long legal name. It covers a signatory's `name` and `title`, a
  typed `visualSignature`'s `text`, an agreement signer entry's `name` and a
  statement's own `name`, all plain text (no control, hidden or
  direction-changing characters), 1 to 200. Only a limit loosens, so nothing
  valid before is refused; a receiver on rc.3.7 or earlier refuses a
  signatory name, title or typed signature over 100 characters. The letter
  signatory vectors test 200 (accepted) and 201 (refused, "a name is at most
  200 characters").

- **BoundView limits for long documents** (`BTPS_FIELD_LIMITS.boundView`,
  under 1.2.0): `textElements` 1,000 → 5,000, `elements` 2,000 → 10,000,
  `json` 384 KiB → 1.5 MiB (1,572,864 bytes), `pageHeight` 20,000 →
  40,000 and `position` 20,000 → 40,000. `pageHeight` is the whole canvas,
  every page of it (`breaks` cut it into pages), and `position` bounds every
  coordinate and size on it, so both are raised with the rest: 5,000 text
  elements fill about 25 to 30 A4 pages (1,123 px each), past 20,000 px;
  40,000 px is about 35. Every other limit is unchanged: `breaks` (100),
  `pageWidth`, each element's own, images, fonts and glyphs, and the
  artifact's size. A BoundView at the new caps is about 1.2 MB of JSON, a
  small part of the 64 MiB every 1.2 server takes. A receiver on rc.3.7 or
  earlier refuses a BoundView over the old caps, as not well formed; a
  sender that sends to one keeps to the old caps or sends without a
  BoundView, as for any document that does not fit.
- **The BoundView checks are faster, with the same results.** A key fact's
  texts are found by what they write, each text's value written once,
  instead of trying every text for every fact; what lies over or under a
  fact is found among the elements near it on the page, not among every
  element; and the contrast check reads each colour once and works out a
  colour's luminance once for a run of points on it, and once for a fact
  with nothing beneath it. Every result and
  problem is as before (checked against the old code on the vectors and on
  thousands of altered BoundViews). Measured with `bench/boundView.bench.ts`
  (a multi-page invoice: a sheet per page, a heading band of labels, five
  bound values a row with a rule under it and every other row shaded), on
  an Apple M4, Node 24, the document's schema and the checks together, as a
  server runs them on arrival: at rc.3.7's caps (190 lines, 991 text
  elements, 5 pages) 1,565 → 116 ms; at the new caps (967 lines, 4,996 text
  elements, 6,496 elements, 25 pages, 1.1 MiB) 24,066 → 539 ms.


## [1.2.0-rc.3.7] — 2026-11-30 (beta, release candidate)

`BtpsClient` sends a large artifact without holding it twice: it writes the
artifact's line a piece at a time instead of as one string, and can write an
encrypted document from its text in pieces, never held whole. `BtpsServer` can
receive one without holding it at all: with `documentsOnDisk`, opt-in, an
encrypted document is written to a file as it arrives, and the server holds a
few MB for each artifact in flight, whatever its size. The bytes on the wire
are unchanged. Everything else is as in rc.3.6 below; `@btps/boundview` is
released in step, unchanged.

### Added

- **Receiving a large artifact without holding it.**
  `BtpsServerOptions.documentsOnDisk`, `{ aboveBytes?, dir? }`, opt-in: not
  set, nothing changes. When set, a transporter artifact's top-level `document`
  that is a string (an encrypted document; an unencrypted one is an object and
  is never affected) of more than `aboveBytes` (default 1 MiB,
  `DEFAULT_DOCUMENTS_ON_DISK_ABOVE_BYTES`; minimum 4096,
  `MIN_DOCUMENTS_ON_DISK_ABOVE_BYTES`, both from `@btps/sdk/server`) is
  written to a file under `dir` (default `os.tmpdir()`) as it arrives, by a
  byte-level reader in the line framer: the server never holds the document,
  not as bytes, not as the line's string, not as the parsed value. A word
  stands in the line in its place. The file is mode 0600, named
  `btps-document-<uuid>`, created with `wx`. `artifact.document` is then a
  `BTPDocumentOnDisk`: `{ onDisk: true, path, byteLength, length, base64,
  pieces(), stream(), text(), discard() }`, `pieces()` about 64 KiB each. The
  type of `BTPTransporterArtifact.document` stays `BTPDocType | string`, so
  existing middleware compiles; `isDocumentOnDisk` (`@btps/sdk/server`) tells.
  `base64` says whether the text is base64 as an encrypted document is. The
  server removes the file once the artifact is answered; a handler or
  middleware reads it before then. A middleware that only reads
  `artifact.document` as a string must be changed before the option is turned
  on, which is why it is opt-in. The signature is checked from the file a
  piece at a time (`verifySignatureStream`), with exactly the same answer as
  before, delegated artifacts too. `maxArtifactSizeKb` still counts every byte
  of the line, document included. `rawPacket` holds the line with the stand-in
  word; `BTPContext.lineBytes`, new and always set, is the line's true bytes
  on the wire, newline not counted. A `document` string that contains a JSON
  escape (never an encrypted one) is read back whole after the line ends, so
  for it nothing changes. The wire is unchanged: 1.1 and 1.2 senders see
  nothing different. Measured 2026-11-30 with a real 52 MB encrypted
  agreement carrying six PDFs (28 MB of files), the receiving server a real
  `BtpsServer` with a middleware that hashes and stores the arrival a piece at
  a time, the sender in another process, Node 24 in a Docker container with a
  hard 256 MB memory limit (`--max-old-space-size=160
  --max-semi-space-size=8`). Before, holding the line whole, one 52 MB
  artifact was killed by the container (OOM): the line's bytes, the line as a
  string (kept as `rawPacket`), a parsed copy of the document and the
  strict-JSON check's copy, well over 150 MB for one artifact. After: process
  idle 134 to 137 MB RSS (each run's own, before its first artifact); one
  artifact peak 155.8 MB RSS (+19 MB), heap unchanged;
  four 52 MB artifacts at once (`maxArtifactsInFlight: 4`) peak 179.4 MB RSS
  (+46 MB), heap 31 → 31.5 MB, external memory peak 48 MB (socket and file
  buffers). So with the option a server holds a few MB for each artifact in
  flight whatever its size, and `maxArtifactsInFlight` is sized by
  connections and CPU, not memory. Pieces are 64 KiB because V8 keeps a string
  or buffer past about 128 KB in large-object space, freed only by a full
  collection; 1 MiB pieces piled up (about 90 MB of dead buffers at the
  four-at-once peak, measured).
- **Sending an encrypted document from its text in pieces.**
  `BtpsClient.send(artifact, timeoutMs?, documentPieces?)` and
  `BtpsTransporter.transport(to, artifact, clientOptions?, documentPieces?)` take a
  `BTPDocumentPieces`, `{ pieces: () => AsyncIterable<string> |
  Iterable<string> }` (`@btps/sdk/client`): an encrypted artifact whose own
  `document` is `''` has its text written in its place, on the wire, from
  `documentPieces.pieces()`, each piece checked as base64 (padding only at its very
  end). A non-encrypted artifact, or one whose `document` is not `''`, is
  refused with `BTP_ERROR_VALIDATION`, as is a piece that is not base64. A
  line that fails once begun ends its connection, and every send on it is
  answered. The bytes on the wire are identical to sending the whole
  artifact, so receivers of any version see nothing different. The sender
  never holds the ciphertext as one string: it streams it from a file, or
  from `encryptBtpPayloadStream` a piece at a time.

### Changed

- **A large artifact is sent a piece at a time.** `BtpsClient` wrote each
  artifact as one string, `JSON.stringify(artifact) + '\n'`, in one socket
  write: for a 50 MB encrypted agreement that is a 50 MB string, the joined
  line and a socket buffer of about 50 MB. It now writes exactly the same
  line in pieces of about 1 MiB, each write waiting for the connection's
  buffer to empty when it is full, or for the connection to close. A long
  string, such as the encrypted `document`, is cut into slices, never
  between the two halves of a character outside the BMP; small members are
  gathered into one piece, so a small artifact is still one write. A
  connection's lines are written one after another, so two artifacts sent at
  once on one connection never interleave. A line that cannot be written
  answers its send with a `BTPErrorException`: `BTP_ERROR_CONNECTION_CLOSED`
  when the connection closed mid-line, `BTP_ERROR_VALIDATION` for an artifact
  that contains itself. There is no option and no API change, and
  `BtpsTransporter` benefits with no change. The wire is unchanged, still one
  JSON artifact to a line, so 1.1 and 1.2 receivers see nothing different.
  Measured with a real agreement of six PDFs (28 MB of files, a 50 MB
  encrypted artifact), Node with `--max-old-space-size=320`: the sending
  process's extra memory for one send +164 → +21 MB, and for two sent at
  once on one connection +164 → +22 MB (heap +150 → +16 MB), in the same
  time. A receiving server without `documentsOnDisk` still holds about three
  times an artifact while it reads and checks it; with it (Added, above), a
  few MB for each, whatever its size.

## [1.2.0-rc.3.6] — 2026-11-29 (beta, release candidate)

Every 1.2 server holds a sender to the same rules. It takes artifacts up to
64 MB and 20 attachments of each document type, reads a set number of
artifacts at once and queues the rest, cuts off an artifact that arrives too
slowly, and signs every answer it gives. What a sender relies on when it
arrives is fixed by the protocol, not set by each server, and how long an old
key still signs, and how long its chain is kept, are its owner's to say. BTPS
no longer refuses a trust request over which details it gives or grants: that
is the receiver's decision. Everything else is as in rc.3.5 below;
`@btps/boundview` is released in step, unchanged.

### Added

- **Artifacts across the server.** `maxArtifactsInFlight` (default 2,
  `DEFAULT_MAX_ARTIFACTS_IN_FLIGHT`; a whole number above 0) caps how many
  artifacts the whole server reads and handles at once, over every
  connection. An artifact takes a place from its first byte until it is
  answered. One that finds no place waits, in order of arrival, with nothing
  of it read: the server stops reading its connection, so TCP holds the
  sender and the wait costs no memory. Up to `maxArtifactsWaiting` wait
  (default 100, `DEFAULT_MAX_ARTIFACTS_WAITING`; minimum 0). The next is
  answered `BTP_ERROR_TEMPORARILY_UNAVAILABLE` (503) and its connection ends
  gently, for its sender to send again later. A connection waiting for a
  place is not closed as idle. A value the server cannot use is warned about
  and replaced: 1 in flight, 0 waiting, or the default when the waiting
  number is not a whole number. A server holds about three times an
  artifact's size while it reads and checks it, so two 64 MB artifacts need
  about 380 MB. `maxInFlightPerConnection` still limits each connection. See
  [Artifacts across the server](https://www.openbtps.org/docs/next/protocol/specifications/limits#artifacts-across-the-server).
- **Attachments: 20 of each type guaranteed.** In a `1.2.0` document of every
  type that carries attachments (invoice, receipt, payslip, letter,
  agreement), every receiver takes 20, so a sender within 20 is never refused
  for its count. `maxAttachments` sets how many a provider takes or sends,
  one number for every type or one for each, the rest at 20. On
  `BtpsServer` it is what the server takes in an unencrypted document, 20 to
  1000; past it, the artifact is answered `BTP_ERROR_VALIDATION`. On
  `decryptVerify` (a new 6th parameter, `options`) and
  `checkDecryptedDocument`, it is what a provider takes in an encrypted
  document, where it is opened, 20 to 1000. In `signEncrypt`'s options and
  on `checkDocumentToSend`, it is what a provider sends, 0 to 1000: above
  20, a receiver that takes only the 20 refuses it. Each is 20 by default,
  and a value outside its range is warned about and replaced by 20, 0 or 1000.
  An agreement's terms are its attachments, held to the same number; an
  agreement statement's `terms` may list up to 1000 hashes (10 before).
  `BTPS_FIELD_LIMITS.documentAttachments` is `{ standard: 20, ceiling: 1000 }`.
  New types `BTPAttachmentLimits` and `BTPAttachingDocumentType`
  (`@btps/sdk/crypto`, `@btps/sdk/server`). A `1.1.0` document still carries
  at most 10. See
  [Attachments](https://www.openbtps.org/docs/next/protocol/specifications/limits#attachments).
- **A key's owner sets its times.** A planned rotation may carry
  `oldKeyValidSeconds`, inside the signed record: how long the old key still
  signs, 0 to 604800 (7 days), a day when it gives none. An immediate
  rotation that carries it is refused. `signKeyRotation` takes it, and throws
  `BTP_ERROR_VALIDATION` outside that range. A verified chain's key carries
  it as `graceSeconds` (`BTPKeyChainKey`).
- The server option `keyChainCacheSeconds`: how long others may keep the key
  chains of this server's own identities, default 300, 0 to 3600. A value
  above 3600 is used as 3600, and one that is not a whole number of 0 or more
  as 300, each with a warning. The server gives it as `maxCacheSeconds` on
  every `1.2.0` identity-lookup answer that carries a chain
  (`BTPIdentityResDoc.maxCacheSeconds`, 0 to 3600), and
  `BtpsClient.lookupKeyChain` returns it (`BTPKeyChainLookup`). It is the
  longest a revocation of one of its keys takes to reach receivers. See
  [Who decides the times](https://www.openbtps.org/docs/next/protocol/specifications/key-rotation#who-decides-the-times).
- Constants (`@btps/sdk/server/core`): `MAX_OLD_KEY_VALID_SECONDS` (604800)
  and `MAX_KEY_CHAIN_CACHE_SECONDS` (3600), beside
  `DEFAULT_RETIRED_KEY_GRACE_SECONDS` (86400) and
  `DEFAULT_KEY_CHAIN_MAX_CACHE_SECONDS` (300); and the values the protocol
  fixes, `ARTIFACT_READ_GRACE_MS` (30000), `MIN_ARTIFACT_BYTES_PER_SECOND`
  (65536) and `MAX_CONSECUTIVE_INVALID_LINES` (10). See
  [Fixed by the protocol](https://www.openbtps.org/docs/next/protocol/specifications/limits#fixed-by-the-protocol).
- `detailsOwed` (`@btps/sdk/trust`): the details a trust request asks for and
  does not give back, as `{ asked, owed }`, counting `detail:dob` and
  `detail:registrationNumber` as each other's return between a person and an
  organisation. It enforces nothing. A platform that wants a rule refuses in
  a `before` `onArtifact` middleware, or asks its user. See
  [Holding requests to your own rule](https://www.openbtps.org/docs/next/features/trust-permissions#holding-requests-to-your-own-rule).

### Changed

- **Breaking between candidates.** A server built without
  `serverIdentity.selector` throws, and the options listed under Removed no
  longer exist. An rc.3.5 receiver still refuses a trust request or answer
  for the details it gives or grants, and refuses a key chain whose rotation
  carries `oldKeyValidSeconds`. Nothing a 1.1 artifact sends or receives
  changes: a 1.1 sender takes a signed answer as any other.
- **64 MB guaranteed.** `maxArtifactSizeKb` is 65536 (64 MB) by default and
  at least that, about 30 MB of files once encoded and encrypted, so a sender
  within it is never refused for its size. A lower value is warned about and
  64 MB is used; there is no maximum. `DEFAULT_MAX_ARTIFACT_SIZE_KB` and
  `MIN_MAX_ARTIFACT_SIZE_KB` are both 65536 (5120 and 1024 before). A 1.1
  server keeps its own 5 MB default, so the guarantee holds between 1.2
  servers. See
  [Artifact size](https://www.openbtps.org/docs/next/protocol/specifications/limits#artifact-size).
- **Line item text.** In a `1.2.0` invoice or receipt, a line item column
  name and a text cell are at most 1000 characters
  (`BTPS_FIELD_LIMITS.lineItems.cell`). Number cells and `1.1.0` documents
  are unchanged.
- **Every answer a 1.2 server gives is signed**, errors, refusals and
  identity-lookup answers included, as its `serverIdentity` under its
  `selector`. There is no option to turn it off, so every device can require
  its provider's signature (`requireSignedBy`). `serverIdentity.selector` is
  required, in the type and when the server is built (`INVALID_CONFIG`
  without it). A key pair held by the server signs each answer at once; a
  `Signer` signs once for every answer, and each answer on a connection goes
  out after the ones before it. An answer whose signing fails is reported to
  `onError` and sent unsigned. See
  [Signed answers](https://www.openbtps.org/docs/next/features/devices#signed-answers-and-a-device-that-requires-them).
- **BTPS refuses no trust request over the details it gives or grants.**
  Gone: an organisation's request had to give every detail it asked for; a
  person's did too unless its receiver was an organisation, by
  `entityTypeOf`; a person never gave or granted `detail:registrationNumber`,
  and an organisation never `detail:dob`. Either kind may now ask for, give
  or grant any detail, and whether a request must give back what it asks is
  its receiver's decision, its platform's or its user's. The names and the
  values' shapes are checked as before, and so are required permissions
  (`BTP_ERROR_PERMISSION_REQUIRED`). In `trust-permissions.vectors.json`, six
  cases now expect `accept`, and the description says so.
- **A key's times are its owner's, never the receiver's**, so an artifact is
  taken or refused the same way everywhere. A key rotated away as planned is
  refused with `BTP_ERROR_KEY_RETIRED` past its rotation's
  `oldKeyValidSeconds`, a day when it gives none. A chain is kept for its
  answer's `maxCacheSeconds`, 300 when absent, never over 3600. A
  `keyResolver` that gives chains (`resolveKeyChain`) keeps each no longer,
  and may keep it less. `createDefaultKeyResolver` keeps each chain that
  long, not at all when it is 0, and a "no chain to be had" answer 300
  seconds. `keyChainSignerProblem(key, options)` takes `{ now?, anyAge? }`:
  the grace is the key's `graceSeconds`, else 86400, and `anyAge` holds a
  key rotated away as planned whatever its age, as for a forwarded
  cosignature.
- Golden vectors: `key-signers.vectors.json` cases no longer carry
  `retiredKeyGraceSeconds`; a key's grace is its `graceSeconds`, 86400 when
  absent. Two cases are renamed
  (`retired-as-planned-within-the-protocols-day`,
  `retired-as-planned-past-the-protocols-day`), three are added for an
  owner's grace, and `retired-with-no-grace` gives `graceSeconds: 0`. The
  file has 9 cases, and the suite 831 checks. See
  [Golden vectors](https://www.openbtps.org/docs/next/protocol/specifications/golden-vectors).
- A connection that sends 10 lines in a row the server cannot read is
  answered and ended at every server (`MAX_CONSECUTIVE_INVALID_LINES`): the
  protocol fixes the number.

### Removed

- The server option `signAnswers`: every answer is signed.
- The server option `entityTypeOf`: BTPS no longer asks whether a receiver
  is a person or an organisation.
- The server options `retiredKeyGraceSeconds` and `keyChainMaxCacheSeconds`:
  use `oldKeyValidSeconds` on a planned rotation, and `keyChainCacheSeconds`
  for your own identities' chains. `createDefaultKeyResolver` no longer takes
  `keyChainMaxCacheSeconds`, and `keyChainSignerProblem` no longer takes
  `retiredKeyGraceSeconds`.
- The server option `maxConsecutiveInvalidLines`: fixed at 10.
- Dependency: `split2`.

### Deprecated

- `maxArtifactAgeSeconds`, the `issuedAt` window a server sets. A sender's
  clock has to be within the same window at every server, so a future
  release may not honour it, and every server will take 300 seconds. It
  still works as before (default 300, minimum 60), and setting it logs a
  warning. Remove it, and 300 seconds applies.
  `DEFAULT_MAX_ARTIFACT_AGE_SECONDS` and `MIN_MAX_ARTIFACT_AGE_SECONDS` stay
  exported.

### Fixed

- **Long lines are read in time that grows with the line, not its square.**
  The server and the client cut each connection into lines with the SDK's
  own line reader instead of `split2`, which joined and searched the whole
  growing line again on every network chunk. A 56 MB line took 13.7 s and
  takes 37 ms now, and a 14 MB artifact (one 10 MB file), which kept a
  server at full CPU for about 35 s, long enough for its senders to time
  out, no longer does. There is no option and nothing new is exported. The
  wire is unchanged, and an artifact over `maxArtifactSizeKb` is refused with
  `BTP_ERROR_ARTIFACT_TOO_LARGE` as before. An artifact is still held whole
  while it is read and checked.

### Security

- **An artifact that arrives too slowly is cut off.** Once it has a place,
  an artifact has 30 seconds (`ARTIFACT_READ_GRACE_MS`), and a millisecond
  more for every `MIN_ARTIFACT_BYTES_PER_SECOND / 1000` bytes it has sent, so
  past its grace it must arrive at least at 64 KB a second
  (`MIN_ARTIFACT_BYTES_PER_SECOND`). Slower, it is answered
  `BTP_ERROR_SOCKET_TIMEOUT` (408), its connection is closed and its place
  freed, so a peer cannot hold a place by sending a byte at a time. Time the
  server itself stops reading is never counted. The protocol fixes both
  values, the same at every server, so a sender knows how slow it may be.
- Dependency updates: the example Nest app takes mongoose 8.24.11
  (`^8.24.7`) for its critical and high advisories, and the lockfiles take
  Dependabot's updates to development tools, the example app and the docs
  site. No dependency of `@btps/sdk` itself changes with them.

### Upgrading from rc.3.5

- **Set `serverIdentity.selector`** to the selector your server's key is
  published under in DNS. Without it, the server throws `INVALID_CONFIG` when
  it is built. Keep the key where signing is cheap: a `Signer` that calls a
  KMS makes one call for every answer.
- **Remove the options that no longer exist:** `signAnswers`,
  `entityTypeOf`, `retiredKeyGraceSeconds`, `keyChainMaxCacheSeconds`,
  `maxConsecutiveInvalidLines`, and `keyChainMaxCacheSeconds` on
  `createDefaultKeyResolver`. TypeScript refuses them.
- **Stop setting `maxArtifactAgeSeconds`:** 300 seconds applies.
- **A details rule is now yours.** BTPS takes a trust request whatever it
  gives back for what it asks. To hold requests to a rule, refuse them in a
  `before` `onArtifact` middleware, with `detailsOwed` from
  `@btps/sdk/trust`, or let your user decide.
- **Say how long others keep your chains** with `keyChainCacheSeconds`
  (default 300, at most 3600), and give a planned rotation
  `oldKeyValidSeconds` when a day is not the grace you want. A custom
  `keyResolver` that gives chains keeps each no longer than its answer's
  `maxCacheSeconds`.
- **Size the server for its artifacts:** every server takes 64 MB, a lower
  `maxArtifactSizeKb` is raised to it, and two artifacts are read at once by
  default (about 380 MB). Raise `maxArtifactsInFlight` for more small
  artifacts at once, or run more instances.
- **Attachments:** to take more than 20 of a type, set `maxAttachments` on
  your server and on `decryptVerify`; to send more than 20, in `signEncrypt`'s
  options.

The steps and the code: [Migrating from 1.1 to 1.2](https://www.openbtps.org/docs/next/whats-new/1-2/migration).

## [1.2.0-rc.3.5] — 2026-11-27 (beta, release candidate)

An agreement's statements travel as cosignatures on the event's envelope,
encrypted once to the originator and every signer and then signed, so every
BTPS server verifies them on receipt without decrypting. Who signed, and in
what order, stay readable; what each signer said stays encrypted. This changes
the agreement wire format between candidates: agreement artifacts made with
earlier candidates are not accepted by rc.3.5. Everything else is as in rc.3.4
below; `@btps/boundview` is released in step, unchanged.

### Added

- **Cosignatures.** A `BTPS_EVENT` envelope carries `cosignatures`, `1.2.0`
  only, 1 to 20 (new types `BTPCosignature` and `BTPCosignatureRecipient`). A
  signer's answer carries its own; the originator's forwards carry the ones
  they forward, in order and unchanged. Each cosignature's statement is
  encrypted once with AES-256-GCM, its key wrapped with RSA-OAEP to the
  originator and every signer, and the cosignature is then signed over that
  ciphertext and `statementSha256`. See
  [Cosignatures](https://www.openbtps.org/docs/next/protocol/specifications/transporter-artifact#cosignatures).
- The encrypted text is the RFC 8785 form of `{ statement, padding }`, padded
  with `0`s to a multiple of 4096 characters, so its length does not tell an
  acceptance from a decline. There is no signature inside it: the outer
  signature covers `statementSha256`, which binds the signer to every byte of
  the statement. `cosignatureSha256` is the chain hash: what the next
  statement names as `previous`, and what timestamps and arrivals are over.
- Every BTPS server verifies an artifact's cosignatures on receipt, inside
  signature verification (`cosignaturesProblem`): each signature, by the
  signer's identity key or under the device rules; all name one document; a
  signer cosigns once; one that names `previous` follows the one before it;
  only the document's originator forwards other signers' cosignatures. See
  [What every server checks on receipt](https://www.openbtps.org/docs/next/protocol/specifications/transporter-artifact#what-every-server-checks-on-receipt).
- A forwarded cosignature, one whose `artifactId` is not the carrying
  artifact's id, is checked by its key's history: a key rotated away as
  planned still holds, and a compromised key is always refused. A cosignature
  made now keeps the live rules, the grace period included. See
  [Checking keys on arrival](https://www.openbtps.org/docs/next/protocol/specifications/key-rotation#checking-keys-on-arrival).
- `decryptVerify` opens the cosignatures addressed to the receiver and returns
  their statements in `cosigned`, by position (`null` where the receiver is
  not a recipient), each held to exactly the text that was signed. A
  cosignature addressed to the receiver is refused, never skipped, when no key
  is given. It gains a 5th parameter, `cosignatureKeys`, the content keys a
  provider wrapped for a device. See
  [decryptVerify](https://www.openbtps.org/docs/next/sdk/api-references#decryptverify).
- Devices send and open cosignatures:
  `BtpsAgent.command('event.send', …, { cosignatures })` sends them, and
  `cosign` takes a keystore `Signer`. `wrapForAgent` gains a 4th parameter,
  `identity` (the artifact's `to` by default), and also wraps for an
  unencrypted artifact that has cosignatures. `agentKey.cosignatureKeys`
  carries each cosignature's content key, wrapped to the device key, and
  `agentKey.key` is now optional. `openResult` returns `cosigned`, and
  `openCosignature`'s receiver can take that `wrappedKey`. See
  [Cosignatures on a device](https://www.openbtps.org/docs/next/features/devices#cosignatures-on-a-device).
- `@btps/sdk/trust` exports `cosign`, `cosignatureSha256`,
  `cosignatureSignedPart`, `cosignedStatementText`, `cosignaturesProblem`,
  `openCosignature`, `statementOfText` and `cosignedStatementProblem`, and the
  types `BTPCosignature`, `BTPCosignatureRecipient` and `BTPCosignatureKeyOf`,
  whose `forwarded` parameter says a cosignature's key is taken by its
  history. See
  [cosign](https://www.openbtps.org/docs/next/sdk/api-references#cosign-cosignaturesha256-cosignaturesignedpart-cosignedstatementtext).
- Limits: `BTPS_FIELD_LIMITS.agreement.statementPaddingBucket` (4096) and
  `BTPS_FIELD_LIMITS.agreement.cosignatureCiphertextChars` (262144). See
  [Agreement](https://www.openbtps.org/docs/next/protocol/specifications/limits#agreement).

### Changed

- **Breaking between candidates.** Agreement artifacts made with earlier
  candidates are not accepted by rc.3.5. Nothing a 1.1 artifact sends or
  receives changes, and signature schemas are as in rc.3.4.
- `agreement_event` documents no longer carry `statement` or `statements`; the
  statements travel as cosignatures.
- An agreement statement gains a required `artifactId`: the artifact that
  first delivers it (a device's delegated artifact), so a stolen device key
  cannot pair a fresh statement with an old delegation.
- An agreement gains a required `salt`: 32 random bytes inside the encrypted
  content, so the `contentSha256` readable on every cosignature cannot confirm
  a guess at a standard agreement's text.
- These take cosignatures, with their opened statements where they need them,
  where they took statement records:
  `agreementStatementProblem(envelope, answer, agreement, earlier)`, whose
  `answer` is `{ eventType, agreement, cosignature, statement }` and whose
  `earlier` holds `{ cosignature, statement }` pairs;
  `timestampRequest(cosignature)`; and
  `buildEvidenceBundle({ originator, agreement, cosignatures, statements })`.
  See
  [agreementStatementProblem](https://www.openbtps.org/docs/next/sdk/api-references#agreementstatementproblem-agreementorderproblem).
- An evidence bundle holds `cosignatures` and `statements`, each statement's
  exact text. Its facts gain `statementMatches`, and `decision` is absent when
  the statement does not match its cosignature. The published JSON Schema is
  updated. `btps-verify-evidence` reads the new bundle, and refuses a bundle in
  the earlier candidates' format as not an evidence bundle (exit 2). See
  [The bundle](https://www.openbtps.org/docs/next/features/evidence-bundles#the-bundle).
- Golden vectors: `agreements.vectors.json` is rewritten, with the new
  sections `cosigned`, `cosignatures`, `opened` and `cosignatureSha256`
  (which replaces `statementSha256`). The suite is 828 checks. See
  [Golden vectors](https://www.openbtps.org/docs/next/protocol/specifications/golden-vectors).

### Removed

- `signStatement` and `signStatementOnDevice`: use `cosign`, with the signer's
  `selector`, or on a device without one.
- `deviceStatementRecord`: a device's cosignature is forwarded by the
  originator with its `delegatedArtifact`.
- `statementSignatureFacts`: `cosignaturesProblem` checks cosignatures on
  receipt, and `verifyEvidenceBundle` reports each one's facts.
- `statementRecordSha256`: use `cosignatureSha256`.
- Types `BTPStatementRecord`, now `BTPCosignature`, and
  `BTPStatementSignatureFacts`, now each entry of `BTPEvidenceFacts`'
  `statements`.
- Schema `BtpStatementRecordSchema`, now `BtpCosignatureSchema`.

### Fixed

- **A details message is not held to the trust's privacy type.** The server
  checked a `DETAILS_CHANGED`, `DETAILS_REQ` and `DETAILS_RES` against the
  trust's privacy type as if it were a document, so under an `encrypted` trust,
  the default, an unencrypted notice or request was refused with
  `BTP_ERROR_PRIVACY_TYPE`, and under an `unencrypted` trust a response, always
  encrypted, could never be delivered. A details message is about the trust,
  as a trust request or answer is, and what it carries decides: a response,
  with values, is always encrypted; a notice or a request, with none, may go
  unencrypted. Documents and events are held to the privacy type as before.
- **Breaking between candidates: details are never in the clear.** A
  `TRUST_REQ` that gives a detail (`given`), or a `TRUST_RES` that grants one
  (a `detail:` name in `granted`), is refused unencrypted with
  `BTP_ERROR_VALIDATION`, even when its values are only in the request's 1.1
  fields (`name`, `email`, `phone`, `address`). Before, only one carrying `own`
  or `details` was. `BtpsAgent` requires `options.encryption` on such a
  `trust.request` or `trust.respond`, as on `details.respond`. Two new vectors
  in `trust-permissions.vectors.json` (`request-giving-details-unencrypted`,
  `response-granting-details-unencrypted`). A request without details, and one
  shaped for a 1.1 receiver, may go unencrypted as before.
- **A signature by an identity whose key is not in DNS is checked through its
  host.** A key to check a signature is found as a key to encrypt to is: in
  DNS first, the identity's own record at the selector, then, only when DNS
  has no record for it, from the identity's host, through an identity lookup
  in an answer signed by the operator its domain's host record names (`op=`).
  So an identity whose key is not in DNS, as a provider's hosted addresses
  are, signs documents, cosignatures, delegations and attestations that any
  BTPS server can check. Before, such a key was found only to encrypt to, and
  a signature by it was refused with `BTP_ERROR_RESOLVE_PUBKEY`. The host is
  asked for the key at the selector the signature names:
  `BtpsClient.resolveIdentity` gains a 4th optional parameter,
  `identitySelector`, sent as the lookup's `identitySelector`, and the answer
  is taken only when it names that selector, so a signature made before a
  rotation is checked against the identity's key chain like any other (the
  grace period for live arrivals, history in evidence).
  `createDefaultKeyResolver({ from })` asks the host for both uses, `'verify'`
  and `'encrypt'`; without `from`, DNS only, for both. `BtpsServer`, given no
  `keyResolver`, uses it asking as its `serverIdentity`;
  `BtpsAgent.openResult`, given none, asks as the agent's own identity; and
  `verifyEvidenceBundle`'s `online` option takes an optional `keyResolver`,
  which `btps-verify-evidence --online` passes. A DNS failure other than "no
  such record" never leads to asking the host. A domain's operator's key is
  found in DNS only: `resolveIdentity` refuses to ask a host for it
  (`BTP_ERROR_IDENTITY_NOT_FOUND`), because it is the key every host answer is
  checked with. See
  [Checking keys on arrival](https://www.openbtps.org/docs/next/protocol/specifications/key-rotation#checking-keys-on-arrival).

## [1.2.0-rc.3.4] — 2026-11-26 (beta, release candidate)

A platform can decrypt, encrypt, sign and verify a large payload a piece at a
time, such as an agreement carrying many PDFs, without holding it in memory,
and run the same document checks `decryptVerify` and `signEncrypt` run. The
whole functions are lighter on a large document, with the same results.
Everything else is as in rc.3.3 below.

### Added

- `decryptBtpPayloadStream`, `decryptBtpPayloadStreamWithDecrypter` and
  `encryptBtpPayloadStream` (`@btps/sdk/crypto`): `decryptBtpPayload`,
  `decryptBtpPayloadWithDecrypter` and `encryptBtpPayload`, a piece at a time.
  A decrypted piece is not trusted until the loop over it ends without
  throwing; `encryptBtpPayloadStream`'s `encryption` settles only once its
  `payload` has been read to its end. Through a `Decrypter`, `unwrapKey` is
  needed. New type `BTPPayloadPieces<T>`, an `AsyncIterable<T>` or an
  `Iterable<T>`.
- Additive: nothing about the artifact or the wire format changes. They read
  and write exactly the artifacts the existing functions do, and those are
  unchanged. They run on Node.js only, as they use Node's `crypto`. See
  [Large payloads, a piece at a time](https://www.openbtps.org/docs/next/protocol/security/decryption#large-payloads-a-piece-at-a-time).
- Docs: [Large documents](https://www.openbtps.org/docs/next/protocol/specifications/limits#large-documents),
  on receiving them. `maxArtifactSizeKb` stays 5 MB by default; a platform
  raises it deliberately, and sizes its server for what that holds. Files are
  base64 inside the JSON, and the encrypted payload is base64 again, so 100 MB
  of PDFs is about 178 MB of payload: a receiver taking agreements with up to
  105 MB of files allows about 190 MB (194,560 KB).
- `signBtpPayloadStream`, `signBtpPayloadStreamWithSigner` and
  `verifySignatureStream` (`@btps/sdk/crypto`): `signBtpPayload`,
  `signBtpPayloadWithSigner` and `verifySignature`, a piece at a time. Each
  takes the artifact without its `document`, and the document's text in
  pieces (an encrypted artifact's base64 payload, as `encryptBtpPayloadStream`
  gives it). They give the same signature bytes as `signBtpPayload`, and the
  same answer and errors as `verifySignature`, `BTP_ERROR_SIG_MISMATCH`
  included, over `{ ...artifact, document }`. A signature made either way
  verifies either way: no artifact or wire change.
- `Signer.signDigest`, optional: signs the SHA-256 digest of what is signed,
  the same signature as `sign` over the data (a KMS signs with
  `MessageType: 'DIGEST'`). `signBtpPayloadStreamWithSigner` needs it, and
  refuses a `Signer` without it with `BTP_ERROR_UNSUPPORTED_ENCRYPT`.
  `PemSigner` has it: PKCS#1 v1.5 over the SHA-256 DigestInfo.
- `decryptBtpPayloadStream` and `decryptBtpPayloadStreamWithDecrypter` take
  `{ strictJson: true }` (new type `BTPDecryptStreamOptions`): the plaintext
  is held to the strict JSON `decryptBtpPayload` holds it to, as it is read.
  Text that is not throws `BTP_ERROR_CANONICAL_JSON` only once the payload is
  proven; a tampered payload throws its decryption error first. Stricter in
  two ways: a raw control character inside a string, and nesting deeper than
  1024, are refused too.
- `checkDecryptedDocument` (async) and `checkDocumentToSend`
  (`@btps/sdk/crypto`): the checks `decryptVerify` runs after decrypting and
  `signEncrypt` runs before encrypting, exported, and now called by both. Each
  returns `undefined` or the error. A document with its files held apart
  (each attachment's `content` empty, its `size` and `sha256` kept) is
  checked as it is. `{ boundView: 'whereDrawn' }` leaves the BoundView to
  `@btps/boundview`'s `renderBoundView`, which checks it before drawing. New
  types `BTPDocumentCheckOptions` and `BTPDocumentEnvelope`. See
  [Opening a large artifact, start to finish](https://www.openbtps.org/docs/next/protocol/security/decryption#opening-a-large-artifact-start-to-finish).
- Dependency: `stream-json` 3.9.0 (BSD-3-Clause), for the streaming JSON
  tokenizer behind `strictJson` and `decryptBtpPayload`'s strict JSON check.

### Changed

- `signBtpPayload` and `verifySignature` hash an artifact's text `document` a
  piece at a time instead of building its whole canonical copy, and
  `decryptBtpPayload` and `decryptBtpPayloadWithDecrypter` check strict JSON
  with a tokenizer first, asking `assertStrictJson` only of text it refuses.
  The API, results and errors are unchanged, and `signEncrypt` and
  `decryptVerify` benefit with no change. Measured on a 105 MB agreement (10
  PDFs, a 176 MB payload): `decryptBtpPayload` 1,012 → 349 ms,
  `signBtpPayload` 424 → 150 ms, `verifySignature` 351 → 139 ms; the extra
  memory to sign and verify a 140 MB artifact +406 → +140 MB. All 797
  protocol vectors pass unchanged.

## [1.2.0-rc.3.3] — 2026-11-25 (beta, release candidate)

An agreement's signed answer can carry the signer's consent to sign
electronically, when it viewed the agreement, and where it viewed and answered
from, so that any platform's evidence shows them. Everything else is as in
rc.3.2 below; `@btps/boundview` is released in step, unchanged.

### Added

- An agreement statement's `consent`, optional, on an acceptance only:
  `{ electronic: true, disclosureSha256, at }`, the SHA-256 of the disclosure
  the signer's platform showed it, in that platform's own words, and when it
  agreed. New type `BTPElectronicConsent`.
- An agreement statement's `viewedAt`, optional, on an acceptance or a
  decline: when the signer first viewed the agreement.
- Both are inside the statement, so its signature covers them, and neither
  `consent.at` nor `viewedAt` may be later than its `signedAt`. A statement
  without them stays valid. Six golden vectors cover them.
- An agreement statement's `viewedFrom`, optional, only beside a `viewedAt`
  (a `viewedFrom` without one is refused), and `signedFrom`, optional, on an
  acceptance or a decline: where the signer viewed and answered from, as its
  platform saw the request. Each is a signing context
  `{ ip, userAgent, device }` with at least one of the three: `ip`, an IPv4 or
  IPv6 address; `userAgent`, printable ASCII of at most 256 characters; and
  `device`,
  `{ os, osVersion, model, browser, browserVersion, app, appVersion, id }`,
  with at least one field, each printable ASCII of at most 100 characters
  (`id`, 128). `id` is the platform's own id for a device it registered, such
  as an app installation, not a fingerprint. New types `BTPSigningContext` and
  `BTPSigningDevice`.
- Both contexts are inside the statement, so its signature covers them, and a
  statement without them stays valid. A context is the platform's
  observation, not proof of where the signer was or what it used; BTPS only
  carries the fields, and how accurate they are is the platform's
  responsibility. An IP address and device details are personal information
  in many jurisdictions, so a platform that records them should tell the
  signer before it signs, for example in the disclosure that
  `consent.disclosureSha256` names. Seven more golden vectors cover them; the
  vector suite is 797 checks in total.

### Removed

- `BtpsServerSyncFactory` (`@btps/sdk/server/core`): a copy of
  `BtpsServerLightweightFactory`, which it imported the server the same way as.
  Use `BtpsServerLightweightFactory`.
- `InMemoryQueue` and `BTPSMessageQueue` (`@btps/sdk/server`): nothing in the
  SDK used them, and the server keeps no queue. A platform that wants one
  keeps its own.

### Fixed

- `BTPCryptoOptions.signature`, and so `BtpsAgentCommandOptions.signature`, is
  optional in its type, as it always was in its schema: an artifact is always
  signed with SHA-256, the one algorithm BTPS signs with. Options with only
  `encryption` now typecheck.
- `BtpsSimpleMetricsTracker.onError` takes any `Error`, as `IMetricsTracker`
  declares, and logs one that is not a BTPS error by its name and message. It
  threw on any error without `toJSON`.

## [1.2.0-rc.3.2] — 2026-11-22 (beta, release candidate)

BoundView, as proved in a platform before release: the snapshot binds and draws
a design as the page shows it, a drawn signature follows one rule that a page
and the engine draw alike, an image under a fact is read by its pixels, and the
key facts are the ones agreed. A receiver's BoundView checks change with it
(key facts, images, up to 8 fonts); everything else is as in rc.3.1 below.

### Added

- `@btps/boundview`: one rule for a drawn signature, in the new
  `@btps/boundview/signature` entry (no engine, safe in any page) and the
  package root: `SIGNATURE_STROKE` (8), `signatureDrawing(strokes)`, the
  shapes with every attribute as the drawing writes it, and
  `signatureSvg(strokes, colour?)`, a whole `<svg viewBox="0 0 1000 300">`.
  The engine draws a `signature` element by the same function, so a page that
  shows a signature this way and the receiver's picture cannot differ.

### Changed

- A BoundView carries up to 8 fonts (`BTPS_FIELD_LIMITS.boundView.fonts`),
  where it carried 4. Each weight, and each style with tabular figures, is a
  font of its own, so a design that sets one family in several weights, with
  and without tabular figures, needs more than 4.
- A BoundView's key facts leave out what the receiving app shows apart from
  it (`issuer.name`, `recipient.name`), what follows from what is shown
  (`subtotalAmount`, `discount`), and what does not change what is owed,
  paid or said (an invoice's or receipt's `issuedAt`, `payment.method`,
  `payment.reference`; a payslip's `employee.employeeId`, `issuedAt`,
  `payRate`, `leave`, `yearToDate`; a letter's `id`). Each earning's and
  deduction's description is now a key fact. 1.2.0-rc.3.1 required
  `issuedAt` and `issuer.name` on every type, and `recipient.name`,
  `subtotalAmount` and `discount` where a type carries them, but no
  earning's or deduction's description. The Checks page lists each type's;
  `keyFacts(document)` (`@btps/sdk/boundview`) gives a document's.
- A key fact counts as shown when an element bound to another field writes
  it exactly the same in the same format: a receipt's total and amount paid,
  or two dates on one day, share one element. 1.2.0-rc.3.1 counted only an
  element bound to the fact itself.
- A binding's `range` is the code points of the value as its format writes
  it, for any format, so a wrapped or split amount or date is bound in
  pieces. 1.2.0-rc.3.1 refused a range with a format ("a range is for text
  written as it is"). For text, a range means what it did.
- In a markdown note or body, a key fact need not show what a renderer does
  not draw: the marks `#`, `*`, `_`, `` ` ``, `>`, `-` and `+`, a backslash
  that escapes the next character, a link's brackets and destination, the
  angle brackets of an autolink, and an ordered list's number.
  `markdownHidden` (`@btps/sdk/boundview`) marks them. 1.2.0-rc.3.1 excused
  only the marks, without `+`.
- An `image` element may carry `radius`, as a `rect` does; the receiver
  clips the image to its rounded corners.
- "Not hidden" counts two boxes as overlapping only when they share more
  than 0.005 pixels each way, half the format's 0.01 pixel precision, so
  boxes that touch through the rounding of a sum do not cover each other,
  and a box past the page's edge by no more than that is inside the page.
  1.2.0-rc.3.1 counted any overlap, and any reach past the edge.
- BoundView: an image under a fact is checked by its pixels for contrast,
  not refused. Each pixel is blended beneath the fact as a shape's fill is,
  so a faint watermark or soft background picture passes and a dark or busy
  one where the fact lies fails the 3:1 contrast. A watermark or background
  picture behind a fact is common in invoice designs, and contrast is what
  keeps a fact readable. 1.2.0-rc.3.1 refused any image under a fact ("an
  image lies under it").
- `@btps/boundview`: each bundled font also carries Latin Extended
  (Vietnamese included), Greek, Cyrillic, general punctuation, currency signs
  (`₹ ₩ ₪ ₺ ₽ ₱`), letterlike symbols (`№`), arrows and `− ≈ ≠ ≤ ≥ ∞`, as
  far as the font has them, in a second file (`<name>-more.json`) loaded
  only when a text needs one of them. `loadBundledFonts(names, characters?)`
  takes the characters needed, and `bundledCharactersFor(document, view)`
  names them. A typed signature's characters Caveat lacks are drawn in
  Arimo. 1.2.0-rc.3.1 bundled Latin and Latin-1 only.
- `@btps/boundview`: a drawn signature's stroke of one point is drawn as a
  dot as wide as the pen, and a point repeated at once counts once
  (`signatureDrawing`). 1.2.0-rc.3.1 drew a stroke of one point as nothing.

### Fixed

- `@btps/boundview`: `snapshotBoundView` draws every style whose font file it
  cannot read with one shared bundled font, which carries every glyph they
  draw. Each such style carried its own copy of the same bundled font, which
  pushed a template past the font limit.
- `@btps/boundview`: `snapshotBoundView` binds each of a line's cells once,
  at the first free place on the line, in the order the document lists its
  columns. In 1.2.0-rc.3.1 a cell took every place its value was written on
  its line, so on an untaxed line of one item, whose unit price and amount
  are the same ("A$300.00" twice side by side), the unit price took both.
  The line's amount went unbound, the BoundView failed its key-facts check,
  and the sender's app sent the document without a picture.
- `@btps/boundview`: `snapshotBoundView` shares the places a value is written
  between fields written alike, outside line items: a receipt's
  `totalAmount` and `payment.amount`, or its `issuedAt` and `payment.paidAt`
  on the same day. Each takes the first free place, and the last of them
  takes every place left. In 1.2.0-rc.3.1 the first such field took every
  place, so a receipt whose total equalled the amount paid could never show
  `payment.amount`, and a page that wrote the date twice still could not
  show `payment.paidAt`. The BoundView failed its key-facts check, and the
  sender's app sent the document without a picture. A value written once
  now shows every field written alike (see Changed).
- `@btps/boundview`: `snapshotBoundView` binds long text over several lines,
  a letter's `body.content` or a markdown description, in order: each line
  picks up where the last left off. A line is taken only when all it skips
  is whitespace, or, for markdown, whitespace and what a renderer does not
  draw (see Changed). A line break in the text that
  the page lays out as a space ends one bound piece and starts the next, so
  each piece writes exactly what it shows. In 1.2.0-rc.3.1 a line was
  matched anywhere after the last, so a word another field shows first (a
  letterhead's "Studio" before a letter signed "Kind regards, Studio") took
  the match past the letter's text, and a soft line break drawn as a space
  never matched. Either way `body.content` went unbound, the BoundView
  failed its key-facts check, and the sender's app sent the document without
  a picture.
- `@btps/boundview`: `snapshotBoundView` reads a page's woff2 fonts,
  decompressed with Brotli, which it loads only for a woff2 file, and reads
  a variable font at the page's weight and optical size. 1.2.0-rc.3.1 drew a
  font offered only as woff2 with a bundled font of the same widths, and a
  variable font at its default instance.
- `@btps/boundview`: `snapshotBoundView` reads every file of a family split
  by `unicode-range`, and takes each character from the file the browser
  drew it with: the last rule that holds it first, the next where that one
  has no glyph. A character no page font has is drawn with the bundled font
  of the same widths; only a bound value no font can draw fails. 1.2.0-rc.3.1
  read one file of the family.
- `@btps/boundview`: `snapshotBoundView` finds a value however the page lays
  it out: split across elements ("300" in an `<h1>` and "Empire" in an
  `<h2>`, "INV-" and "0042" in touching spans), or wrapped over lines, an
  amount wrapped at a space between its groups included. It binds the
  pieces by range. Where values overlap, the longest match takes the place,
  so "1,452" in "A$1,452.00" is the amount's. It also finds a line item
  whose cells stand above or below its description, as a table row or a
  card lays them out. A line is placed where most of its cells stand,
  nearest them, so a heading repeating its description is not taken for
  it, and a cell is never taken from inside another field's longer match
  (a quantity "10" in "10/02/2026", an amount 1 in the invoice number "A1").
  1.2.0-rc.3.1 matched each line of text on its own and bound only long
  text over several lines, so a split or wrapped value went unbound and the
  BoundView failed its key-facts check.
- `@btps/boundview`: `snapshotBoundView` emits the `signature` element where
  the page draws the document's visual signature: an SVG that draws, shape
  for shape, what `signatureSvg` draws for its strokes, or the line that is
  exactly its typed text, in the page's rarest typeface. Any other drawing
  of the strokes is not taken as the signature. 1.2.0-rc.3.1 emitted none, so a letter or agreement with a
  visual signature always failed its key-facts check.
- `@btps/boundview`: `snapshotBoundView` makes a text's box no wider than
  the browser drew it, rounded down, so text touching what follows it is not
  covered by it. 1.2.0-rc.3.1 rounded the box up from the value's measured
  width, which could reach into the next element and fail "Not hidden".
- `@btps/boundview`: `snapshotBoundView` makes the page the preview's box
  plus any overflow that is not clipped. 1.2.0-rc.3.1 used the box alone, so
  a fact drawn in the overflow lay outside the page and failed "Not hidden".
- `@btps/boundview`: `BoundViewSnapshotError` carries `view`, the BoundView
  a receiver would not show, when the snapshot made one.
- `@btps/boundview`: `renderBoundView` and the snapshot's SVG logo check
  free the drawing engine's WebAssembly memory after each drawing. In
  1.2.0-rc.3.1, after some tens of thousands of drawings in one page, every
  drawing failed.
- `@btps/sdk/boundview`: the BoundView schema checks an image's data with
  `atob`. 1.2.0-rc.3.1 used Node's `Buffer`, so the check failed in a
  browser without it.
- `@btps/boundview`: `snapshotBoundView` draws a 3D transform
  (`perspective()`, `rotateX`/`rotateY`, `matrix3d`) as its 2D part, as
  documented. The transform origin was placed before the 2D part was taken,
  so with perspective the element was drawn small and elsewhere, and a design
  could be refused for covering a fact. `rotate: y 25deg` (an axis given) is
  turned about that axis, no longer read as a flat turn.
- BoundView: contrast is sampled strictly inside a fact's box, never on its
  far edge, so a border or shadow that only touches a fact no longer gets it
  refused.
- The sweep (`packages/boundview/sweep`) now makes payslips and agreements
  too, and tests each claim of "What BoundView does not support".

### Security

- `markdownHidden` (`@btps/sdk/boundview`), which every receiver runs on a
  sender's markdown in a BoundView check, finds links and autolinks in one
  pass each. Its patterns rescanned the rest of the text from each `[` or
  `<`, so text made of many of them took time growing with the square of its
  length. What it finds is unchanged.
- `@btps/boundview`: `signatureSvg` and `signatureShapes` take a colour only
  as `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa` or `currentColor`, and throw a
  `TypeError` on anything else, so a value passed in is never written into
  the markup.
- BoundView: a font's glyph outlines are the sender's. A receiver checks
  that every character of a bound value has a glyph and fits, not that a
  glyph's shape is the character it stands for, so a dishonest sender could
  draw a 1 as a 7. This is accepted and documented: the receiving app's own
  view of the signed data is authoritative, and is shown alongside the
  BoundView or a press away (Security model, "Glyph shapes are the sender's").

## [1.2.0-rc.3.1] — 2026-11-15 (beta, release candidate)

Two fixes to `@btps/boundview`'s `snapshotBoundView`, found adding BoundView to
a platform. Nothing else changes: everything in rc.3 below holds.

### Fixed

- `@btps/boundview`: `snapshotBoundView` builds in an app whose bundler takes
  opentype.js's ES module build, as Next.js's Turbopack does. 1.2.0-rc.3
  imported opentype.js's default export, which that build does not have, and
  such a build failed. It now reads `parse` from either build.
- `@btps/boundview`: `snapshotBoundView` finds a line item where its cells
  stand together. 1.2.0-rc.3 anchored a line where its description was first
  written, so a title that repeated it ("Website care, December" over a line
  "Website care") took the line's description, the line's amount went unbound,
  and the BoundView failed its key-facts check. A line's description is now
  bound only on its own line.

## [1.2.0-rc.3] — 2026-11-15 (beta, release candidate)

BoundView: a document's own look, signed with it, every fact drawn from its
signed data. It replaces rc.1's templates. Everything in rc.2 and rc.1 below
still holds, except where this section changes it.

### Added

- **BoundView.** A document may carry its BoundView in
  `boundView` (`BTPBoundView`), `1.2.0` only: a canvas captured from the
  sender's own preview, signed with the document, so the receiver sees what
  the sender saw. Text that shows a fact binds a signed field and is drawn from
  it, never carried as text; fonts travel as glyph outlines and images as
  pixels, so nothing is fetched and no font or image file is parsed. A
  receiver checks a BoundView wherever the document is opened (`checkBoundView`): a
  BoundView that breaks its schema or a limit, or binds a missing field, is refused
  with the document; one that hides, shrinks or leaves out a key fact is not
  shown, and the receiver shows its own view of the data. `decryptVerify`
  returns whether an opened document's BoundView may be shown (`boundView`,
  `BTPBoundViewResult`), and a server hands its transporter handlers the same,
  once an artifact's signature and trust are checked. `checkBoundView` and
  `writtenValue` are exported from `@btps/sdk/server` and `@btps/sdk/client`.
  Images inflate with fflate, a new dependency (MIT, no dependencies of its
  own), stopping once past their stated length. Specified on the new
  BoundView pages, with golden vectors for the schema in
  `documents-1.2.vectors.json` and for the checks in `boundview.vectors.json`.
  A BoundView is optional: without one, a receiver shows its own view of the
  data.
- **`@btps/boundview`, a new package.** `snapshotBoundView` captures a
  platform's own HTML preview as a BoundView in the browser: every fact found
  by its value, fonts read as glyph outlines, images as pixels, an SVG logo as
  outlines when they draw as the browser drew it. It throws
  `BoundViewSnapshotError` with what a receiver would refuse or not show.
  `renderBoundView` draws a received one with resvg compiled to WebAssembly,
  handed only checked values, and gives a PNG, the same bytes everywhere
  (`boundview-pictures.vectors.json`), or null when a check fails. It bundles
  open-licence glyph outlines for label fallbacks and typed signatures.
- **`@btps/sdk/boundview`.** A BoundView's schema, bindings and checks alone,
  for a browser or app without the rest of the SDK.
- **Totals, line roles and the recipient.** An invoice or receipt may carry
  `subtotalAmount` and `taxAmount`, and name what each line-item column holds
  (`lineItems.roles`, `BTPLineRole`); an invoice, receipt, letter or agreement
  may name its `recipient`. `1.2.0` only.
- **A letter's signatory.** A letter or an agreement may carry `signatory`
  (`BTPSignatory`), `1.2.0` only: a name, a title, and a visual signature,
  typed (drawn in the open-licence script font Caveat) or drawn as integer
  strokes on a 1,000 by 300 canvas, never markup. Such a signature is
  decoration and proves no agreement.

### Changed

- **`template` is `1.1.0` only.** A `1.1.0` invoice or receipt's `template`
  is read as 1.1 reads it, `{ name, data }` with free data, and nothing is
  drawn from it. A `1.2.0` artifact with one is refused: "template is 1.1.0
  only; in 1.2.0 a document's look is its boundView". A document with a
  `template` and nothing from 1.2 is still sent as `1.1.0`; once a platform
  adds anything from 1.2 to it, its own SDK refuses it until `template` is
  removed. See Migrating from 1.1 to 1.2, Dropping `template`.

### Removed

- **Templates by reference, and template formats 1 and 2** (rc.1). A `1.2.0`
  template's named data fields (`version`, `sha256`, `source`, `logo`), a
  letter's or payslip's template, and a letter template's signature values
  (`template.data.values`, `BTPTemplateValues`) are gone: a document's look is
  its BoundView, and a letter's sign-off its `signatory`. Removed with them:
  the Templates page, `schemas/btps-template.schema.json` and
  `templates.vectors.json`.

## [1.2.0-rc.2] — 2026-11-11 (beta, release candidate)

What eBill found running 1.2.0-rc.1. Everything in rc.1 below still holds.

### Added

- **A signer's own signature on its acceptance.** An agreement statement may
  carry `visualSignature`, typed (`{ type: 'typed', text }`) or drawn
  (`{ type: 'drawn', strokes }`), with a letter signature's limits, on an
  `accepted` statement only. It is inside the statement, so the statement's
  signature covers it and the evidence bundle keeps it. It is optional in the
  protocol; a platform may require one. A 1.2.0-rc.1 receiver refuses a
  statement that carries one.
- The server option `entityTypeOf`: whether one of the platform's own
  addresses is a person or an organisation, so the server can tell what a
  person's trust request owes (see Changed).

### Changed

- A `1.2.0` trust request carries `permissions`. One without them is refused
  on arrival; a request for everything is a `1.1.0` one, which every server
  still takes.
- A person asking an organisation for details gives nothing in return. An
  organisation's request still gives what it asks for to anyone, and a
  person's to another person. Only the receiver's own server knows what the
  receiver is, so a person's request is now checked there, against
  `entityTypeOf`, instead of by the schema; without the option, every receiver
  is held to be a person, as before.

### Fixed

- A refusal of a trust's permissions reaches the sender as itself:
  `BTP_ERROR_PERMISSION_REQUIRED` for a grant that withholds a required name,
  `BTP_ERROR_PERMISSION` for a name not granted or not asked for,
  `BTP_ERROR_DOCUMENT_TYPE_MISMATCH` and `BTP_ERROR_DETAILS_NOT_HELD`. Each
  read `BTP_ERROR_TRUST_NOT_ALLOWED` on the wire, so a platform could not tell
  its user what to fix. Refusals about a trust's state still read "not
  allowed", so a stranger learns nothing of it.

## [1.2.0-rc.1] — 2026-11-08 (beta, release candidate)

What's new, with a guide for each feature: [What's new in 1.2](https://www.openbtps.org/docs/next/whats-new/1-2).
Upgrading a 1.1 provider: [Migrating from 1.1 to 1.2](https://www.openbtps.org/docs/next/whats-new/1-2/migration).

### Added

- **BTPS 1.2 speaks 1.1 and 1.2.** A 1.2 server takes any 1.1.x and 1.2.x
  artifact. A 1.2 sender stamps an artifact `1.1.0` whenever everything in it
  can be said in 1.1 (`artifactVersion`), and `1.2.0` only when it uses
  something 1.2 adds, so a 1.1 and a 1.2 provider always talk. Identity
  lookups and control artifacts are always `1.1.0`.
- `BtpsClient.getServerVersion()`: the version a server speaks, from its
  answer to a `PING` that every 1.1 and 1.2 server answers.
- `resolveIdentity` also returns `serverVersion` when the address's host
  answered: the version its server speaks, from its signed answer.
- A "created, with this id" answer, `{ id }` (`BTPCreatedResDoc`), so
  `draft.create` can return the new draft's id.
- **The `withdrawn` event.** The sender of an unanswered proposal takes it
  back with `withdrawn`, naming it in `inReplyTo`; a proposal sent again names
  the `withdrawn` it follows in `follows`. Both travel only in `1.2.0`
  artifacts; under `1.1.0` an event is read exactly as 1.1 reads it
  (`processBtpDocSchema` now takes the artifact's version).
- `BTP_ERROR_EVENT_CHAIN`: the new `eventChainCheck` middleware
  (`@btps/sdk/server/core`, off until added) refuses a `withdrawn` or
  `follows` from the invoice's issuer, since only the payer withdraws or
  proposes again. With the platform's own `getEvent` lookup, it also refuses a
  `withdrawn` that does not take back the payer's own open proposal about the
  same invoice, and a `follows` that names no `withdrawn` about it. It tells
  the sender which rule it broke. The server checks no chain itself.
  `lifecycleEventChainProblem` and `lifecycleEventSenderProblem`
  (`@btps/sdk/server`) let a platform check an encrypted event the same way
  once it has opened it.
- **Notes say how they are written.** An invoice's and receipt's
  `description`, an event's `message`, and a trust request's or response's
  `message` may be `{ format: 'text' | 'markdown', content }` (`BTPNote`); a
  plain string is still taken, read as `text`. In a `1.2.0` artifact a note's
  content is at most 5,000 characters.
- **Discounts.** An invoice or receipt may carry `discount`, `{ amount }` in
  minor units or `{ percent }` in whole basis points (1 to 10,000), applied
  before tax (`BTPDiscount`). In a `1.2.0` artifact a line's `discount` cell is
  an amount of at least 0.
- **Templates by reference.** In a `1.2.0` artifact a template's named `data`
  fields (`version`, `sha256`, `source`, `logo`) are well formed when present
  (`BTPTemplate`), a `source` always comes with its `sha256`, and a letter or
  payslip may name a template. The template file's format is specified on the
  new Templates page, with a JSON Schema published with the docs
  (`schemas/btps-template.schema.json`) and golden vectors
  (`templates.vectors.json`). Format 1 says how an invoice or receipt looks,
  never what it says: it never carries or changes a value, hides no section
  with signed fields, fetches nothing and runs nothing, and its labels, terms
  and footer are plain text, with no markup and no control, hidden or
  direction-changing character. What those words say is the platform's
  policy; the Templates page recommends refusing digit runs and web, email
  and BTPS addresses, where a fake payment detail would hide. Its fingerprint is the
  SHA-256 of its RFC 8785 canonical form. The SDK renders nothing.
- **Template format 2: payslips and letters.** Format 2 is format 1 for
  invoices and receipts, plus a payslip template (the payslip's own sections
  and labels, every one with signed fields shown) and a letter template, which
  sets only the page, a letterhead placing the sender's own fields, and a
  footer with a sign-off and signature slots, never the body. A letter's
  template carries the slots' values in `template.data.values`
  (`BTPTemplateValues`), signed with the letter, 1.2.0 only: a typed
  signature, drawn in the open-licence script font Caveat, a name, a title, and
  a drawn signature as integer strokes on a 1,000 by 300 canvas, never markup.
  Such a signature is decoration and proves no agreement.
- Every 1.2 document rule applies under `1.2.0` only: a document valid in 1.1
  reads exactly as before in a `1.1.0` artifact. The schemas 1.1 reads with are
  kept beside the newest (`Btp…V1_1Schema`). A device checks what it sends
  under the version it will stamp it with, so it sends whatever a 1.1 device
  could; a draft or edit takes either version's shape.
- **Signed answers, and a device that requires them.** A server with
  `signAnswers` signs every answer, errors included, as `serverIdentity` under
  its new `selector`. A client with `requireSignedBy: { identity, selector }`
  takes no answer but one signed by that signer under that selector, and
  refuses any other before it looks up a key. `serverIdentity` is the
  domain's operator, whose key signs identity-lookup answers too, so a
  provider keeps one key pair and its app pins the operator.
- **Sync.** A device's sync is an `artifact.send` to the user's own address
  that names the send it copies on its envelope, `syncOf: { id, sha256 }`
  (`BtpsAgentCommandOptions.syncOf`; `syncOfArtifact` computes it). It is only
  from and to the same address, only in `1.2.0` artifacts, and only inside a
  device's `artifact.send`: a server refuses one sent to it directly
  (`BTP_ERROR_SYNC_NOT_ALLOWED`).
- **Trust permissions on the envelope.** A `TRUST_REQ` may carry
  `permissions` (one flat list of the `send:` and `detail:` names it asks
  for, each `required` or not, each once, with at least one `send:`), `entityType`, `given` (the details it gives) and `change`; an
  accepted `TRUST_RES` carries `granted` and the responder's `entityType`; a
  `BTPS_DOC` may carry `documentType`. All are signed, readable and `1.2.0`
  only. A server refuses on arrival a name that is not the protocol's, a
  request that does not give what it asks for (a person's `detail:dob` and an
  organisation's `detail:registrationNumber` swap between kinds), and a
  readable request or answer that carries values unencrypted. The names are
  exported from `@btps/sdk/trust` (`DOCUMENT_TYPES`, `SEND_PERMISSIONS`,
  `DETAIL_PERMISSIONS`).
- **Trust permission values, checked when opened.** A request gives each name
  in `given` its value, in the 1.1 field it has (`name` is `detail:legalName`,
  and so on) or else in `own`, by name; an answer holds every granted detail's
  value in `details`, by name. `decryptVerify` refuses a request or answer
  whose values do not match its names, or whose values are not their names'
  shapes (`{ number, country }`, a `YYYY-MM-DD` date, a profile with https
  addresses), with `BTP_ERROR_VALIDATION`. `trustRequestProblem` and
  `trustResponseProblem` in `@btps/sdk/trust` run the same check.
- **Trust permissions on the trust record.** A record may carry `permissions`
  (`requested`, `granted`, `detailsHeld`, `detailsShared`, `pendingChange`),
  which the platform writes and the server only reads; without it, a 1.1
  trust. `trustPermissionsFromRequest` and `trustPermissionsFromResponse`
  compute what to save. A server refuses a `TRUST_RES` whose `granted` leaves
  out a required name, or that its record cannot check
  (`BTP_ERROR_PERMISSION_REQUIRED`), or that grants a name never asked for
  (`BTP_ERROR_PERMISSION`), and takes an answer on an accepted trust only to a
  pending change (`trustGrantProblem`; `validateTrustResponse` gains an
  optional `response`). `BTPDetailValues` now types each detail's value.
- **A send's document type.** Under a trust with permissions, a server refuses
  a `BTPS_DOC` that names no `documentType`, or one whose `send:<type>` the
  trust does not grant (`BTP_ERROR_PERMISSION`), and a readable document that
  is not its `documentType` (`BTP_ERROR_DOCUMENT_TYPE_MISMATCH`, also from
  `decryptVerify` once opened and from `signEncrypt` before sending). A device
  sets it with `artifact.send`'s new `documentType` option. A trust without
  permissions takes any type, as in 1.1 (`documentTypeProblem`). A device's
  send is checked the same way by its own provider before it goes, from the
  user's own record of the trust in its direction, sender to receiver.
- **Details refresh.** Three new artifact types, `DETAILS_CHANGED`,
  `DETAILS_REQ` and `DETAILS_RES`, carry `details`, the `detail:` names they
  are about, on the envelope, so each side of an active trust is told when the
  other's details change and can fetch again only what it already holds. A
  server checks the names against its own record of the trust, in either
  direction (`BTP_ERROR_DETAILS_NOT_HELD`), and that a response answers a
  request it knows (`isKnownArtifact`, `BTP_ERROR_PERMISSION`). Two new
  middleware (`@btps/sdk/server/core`, off until added) are the platform's:
  `detailsResponseCheck({ getArtifact })` refuses a response naming what its
  request did not ask for (`BTP_ERROR_PERMISSION`), and
  `detailsRequestLimit(allow)` a request over the provider's own limit
  (`BTP_ERROR_DETAILS_RATE_LIMITED`, with `status.retryAfter`). A request
  that passes every check, middleware included, is told to
  `server.on('detailsRequested', …)`. `decryptVerify` refuses an opened
  response whose values do not match its names (`detailsProblem`).
  `JsonTrustStore` keeps no artifacts, so a server using it as is takes no
  `DETAILS_RES` until the store is extended to answer from the platform's own
  records. The known-failing vector list is empty.
- **Details refresh from a device.** New agent actions `details.changed`,
  `details.request` and `details.respond`, with the `BtpsAgent` command option
  `details` (a response also needs `relatesTo` and encryption). The device's
  own provider checks the names before it sends them, as the receiver will,
  from the user's own record of the trust, and tells
  `server.on('detailsShared', …)` of each response that passes every check.
- **A device's trust request and answer with permissions.** New `BtpsAgent`
  command options: `permissions`, `entityType`, `given` and `change` on
  `trust.request`, and `granted` and `entityType` on `trust.respond`. They go
  on the envelope and stamp the artifact `1.2.0`, and the agent checks the
  artifact as its provider will before it goes, so a request that does not
  give what it asks for is refused before it is sent.
- **Verification.** A trust request's document may carry `verification`, a
  provider's signed statement of what it checked of the sender: `claims` by
  the protocol's names only (`entityType` and `detail:` values in their
  shapes), signed over the sender's own address so it cannot be copied. A
  request carrying one is encrypted. `signVerification` makes one;
  `verificationFacts` reports `{ signatureValid, expired,
verifierServesSender, verifierIsOperator }` and refuses nothing. Only one who
  runs a BTPS server verifies: `verifiedBy` is the `op` of its own domain's
  `_btps.host`, or `decryptVerify` refuses the request (`verifierRefusal`); a
  lookup that fails is `BTP_ERROR_RESOLVE_DNS`, to try again.
  Whose verifications to trust is each provider's to decide.
- **A trust request composed for its receiver's version.** Before a trust
  request with permissions is signed, the agent and `signEncrypt` ask the
  receiver's server its version with one `PING`. To a 1.1 server it goes as
  1.1 allows, without the permission fields and the values that stamp it
  `1.2.0`, and the result says so in `shaped` (`{ sentAs, leftOut }`); with
  `versionFallback: false` it is refused with the receiver's version. If the
  server cannot be asked, nothing is sent. A request without permissions is
  never asked about. `shapeTrustRequestFor11` and `composeTrustRequestFor`
  are exported for platforms that build artifacts another way.
- **Agreements.** `agreement` is a fifth document type, `1.2.0` only: a letter
  that asks its signers to accept it (`BTPAgreementDoc`). It carries a required
  `acceptance` (`by`, `terms` naming its attachments, 1 to 20 `signers`,
  `signingOrder` `any` or `sequential`) and `originatorSignature`, and a letter
  never carries `acceptance`. `send:agreement` joins the permission names, and
  letter templates draw agreements too (`kinds` `letter`, `agreement`).
- **Agreements are signed over their content.** `signAgreement` signs
  `{ originator, id, contentSha256 }` (`agreementRef`, `agreementContentSha256`),
  and `originatorSignatureValid` checks it. A signer's answer is a statement
  record, signed with its identity key (`signStatement`) or a device key
  (`signStatementOnDevice`, completed by `deviceStatementRecord` with the
  delegated artifact that delivered it). `statementSignatureFacts` reports
  `signatureValid`, `keyKind` and, for a device, `delegatedBy` and
  `attestedBy`; `statementRecordSha256` is what the next statement names as
  `previous`.
- **Agreement events.** A `BTPS_EVENT` may carry an `agreement_event`,
  `1.2.0` only (`BTPAgreementEvent`): a signer's `accepted` or `declined`,
  each with its statement record, and the originator's `agreement_progress`
  and `agreement_complete`, carrying the records so far. The server checks an
  answer's structure, signatures, trust and permissions only; its order is the
  originator's platform's. The new `agreementOrderCheck` middleware
  (`@btps/sdk/server/core`, off until added with the platform's own lookup)
  refuses an answer out of turn in flight from its envelope, without opening
  it (`BTP_ERROR_AGREEMENT_ORDER`; `agreementTurnProblem`). Once opened, the
  platform checks the statement with `agreementStatementProblem`
  (`agreementOrderProblem` for its `previous`). A `withdrawn` can never name
  an answer.
- **The evidence bundle.** `buildEvidenceBundle` makes a `btps-evidence/1`
  file (`BTPEvidenceBundle`, JSON Schema `btps-evidence.schema.json`): the
  opened agreement, every statement record in order, and the key behind each
  signature. `verifyEvidenceBundle` checks it offline and reports facts
  (`BTPEvidenceFacts`), never a verdict; `describeEvidenceFacts` prints them,
  as the new `btps-verify-evidence` command does. Providers never reuse a
  selector for a different key, and publish a key rotation record for every
  new key.
- **Trusted timestamps.** An evidence bundle may carry RFC 3161 tokens, each
  over a statement record's SHA-256 (`timestamps`). `timestampRequest` builds
  the request (only the hash leaves the provider), `timestampTokenOf` reads the
  authority's reply, and `timestampFacts` reports a token's facts;
  `verifyEvidenceBundle` reports each statement's, and whether its authority is
  trusted given `trustedTimestampRoots` (`btps-verify-evidence
--timestamp-root`). Only a timestamp authority's certificate is trusted: its
  one extended key usage is timeStamping, critical, as RFC 3161 requires
  (`timestampingKeyUsage`), so a TLS server's certificate under a trusted root
  is not. A timestamp never changes `complete`. New dependencies:
  `pkijs` and `asn1js` (BSD-3-Clause), loaded only when a timestamp is used.
- `meta.delivery` on a sentbox result: a send's outcome by its provider's own
  record, `{ status: 'pending' | 'delivered' | 'failed', code?, at }`
  (`BTPDelivery`).
- **Device-key theft signals.** With a token store that has the new, optional
  `isConsumed`, a refresh token used a second time, which only a copy of it can
  do, revokes the device and fires `refreshTokenReused`. Without it, a second
  use is refused as in 1.1, and `BtpsAuthentication` warns once.
  `InMemoryTokenStore` has it. `auth.on('keyRotated', …)` tells a listener
  when a device moves to a new key.
- **A grace window for a retried refresh** (`refreshGraceMs`, default 30 s,
  `0` off). A device that lost a refresh's answer asks again with its old token:
  inside the window it gets the same answer, the same new token included, and
  nothing is revoked; after it, a second use is theft. The answer is kept
  sealed under the old token (AES-256-GCM, key by HKDF-SHA256, bound to the
  device and user), never in plain text, through the new, optional
  `TokenStore.markSuccessor`. A store without it has no window, and
  `BtpsAuthentication` warns once. `InMemoryTokenStore` has it.
- **A maximum key age** (`maxKeyAgeMs`, off by default): a refresh signed by an
  older device key is refused with `BTP_ERROR_KEY_TOO_OLD`, and the device
  moves to a new key with the same refresh token.
- **A device reads encrypted documents with its own key.** A query result may
  carry `agentKey: { key, fingerprint, wrappedAt }`: the artifact's content key
  wrapped again to the device that asked, by `wrapForAgent`
  (`@btps/sdk/server`). The artifact is untouched, so its signature still
  verifies. `BtpsAgent.openResult` checks the key is its own, checks who signed
  the artifact as a server does on arrival (a delegation and its attestation
  too), and decrypts. A `Decrypter` gains the optional `unwrapKey`, which
  `PemDecrypter` has, and `decryptVerify` an optional `contentKey`.
- `verifyTransporterSignature` (`@btps/sdk/server`): who signed a transporter
  artifact, checked as a server checks it on arrival. The server and
  `openResult` share it.
- **One `keyResolver` option for every key lookup** (`BtpsKeyResolver`), so a
  provider can cache keys; BTPS itself caches nothing. `BtpsServer`,
  `BtpsClient` (and so `BtpsAgent` and `BtpsTransporter`), `BtpsDelegator`
  and `signEncrypt`'s `lookup` take it, and it is asked for a key and what it
  is for, `verify` or `encrypt`. Without it, every lookup is as before.
  `createDefaultKeyResolver` is that lookup, to wrap.
- `yarn bench`: what a server spends on one arriving artifact, step by step.
- **A 429 can say how long to wait.** `status.retryAfter`, in a `1.2.0`
  response and on a 429 only, is the whole seconds a sender should wait before
  sending again. A server sends it from an error's `meta.retryAfter`, for its
  own refusals and middleware's `res.sendError` alike; nothing else from
  `meta` reaches the wire, and `cause` never does.
- **An answer says when it is the connection's last.** `status.closing: true`,
  in a `1.2.0` response, is on every answer after which a server ends the
  connection: a refusal that ends it, `QUIT`, an idle timeout. A `BtpsClient`
  that reads it sends its next artifact on a new connection. Before, the end
  could reach the client after the answer did, and a send written in between
  went to a connection nobody read and failed with
  `BTP_ERROR_CONNECTION_ENDED`. A 1.1 server's answers say nothing, so with
  one the client still only lets in an end that has already arrived, as in
  1.1.
- **Key rotation records.** An identity's keys form a key chain: each
  rotation is signed by the old key and the new one (`signKeyRotation`), a
  rotation with immediate expiry marks a compromised or lost key, and an
  expiry record (`signKeyExpiry`) marks a key the identity already left.
  `verifyKeyChain` reports a chain's facts (each key's window, forks,
  anchors, a lost key's authority) and `keyChainProblem` is the refusal a
  verifier applies online. Fingerprints are computed from each key, never
  taken from the record. A `1.2.0` identity lookup may ask for the chain
  (`keyChain: true`); its answer names its identity and carries the chain,
  which an identity store gives with `getKeyChain`. Nothing changes for an
  identity that never rotates. See
  [Key Rotation](https://www.openbtps.org/docs/next/protocol/specifications/key-rotation).
- **Keys checked against their chain on arrival.** A server asks the
  sender's host for its key chain (the sender's, a delegator's, an
  attestor's) and refuses a key rotated away as planned past
  `retiredKeyGraceSeconds` (default a day) with `BTP_ERROR_KEY_RETIRED`, and
  an expired key at once, whatever the artifact's time, with
  `BTP_ERROR_KEY_REVOKED`, though DNS still has it. A chain is kept for at
  most `keyChainMaxCacheSeconds` (default 300): the longest a revoked key can
  still be taken. A host that cannot be reached, or speaks 1.1, leaves the
  key to DNS, as in 1.1; so a provider removes an expired key's DNS record at
  once. `BtpsClient.lookupKeyChain` asks a host for a chain, with the
  operator's signed `answer` it came in, and a `keyResolver` may give chains
  (`resolveKeyChain`), kept no longer than `keyChainMaxCacheSeconds`.
  `createDefaultKeyResolver` gives them only with `from`; without it, a
  server given it asks for chains itself. A host answers a chain lookup for
  an identity whose keys are in DNS from its chain alone. A host serves the
  chain it stores exactly as stored and never checks it: a stored fork, loop
  or broken record is answered with `200` and the last rotation's new key,
  never as an unknown identity, so the receiver refuses it rather than
  checking the key by DNS alone.
- **Content-key side-cars.** `wrapContentKeyFor` wraps a stored artifact's
  content key to a new key, checked to open the document, and
  `contentKeyOpens` confirms it; the artifact is never changed, and
  `decryptVerify` opens it with the side-car. A provider deletes an old
  private key once every side-car opens.
- **Key chains in evidence bundles.** A bundle may keep each signing
  identity's chain, with the operator's signed answer that served it
  (`keyChains`), and when each statement arrived, signed by the builder then
  (`arrivals`, `signArrival`); a key whose DNS record is retired is taken
  from its chain. `verifyEvidenceBundle` reports each signing key against its
  chain (`originatorKeyChain`, each statement's `keyChain`): its window,
  `rotatedAt`, `expiredImmediately`, `authorityUnverified`, and
  `disownedAfterTheFact` when an owner expired its key from before a
  statement that had already arrived. The operator's answer is reported
  (`operatorAnswer`) and confirms a lost key's rotation only by the operator
  of the chain identity's domain: the fingerprint the reader names for that
  domain (`operators`), or, online, the operator DNS names there (`op=`),
  its key confirmed. Its key is otherwise the bundle's own, which a forger
  could have put there. `anchors` are signing-key fingerprints a reader
  kept; `online` confirms each key now, and only then is
  `keysConfirmedOnline` true. `btps-verify-evidence` takes `--anchor`,
  `--operator <domain>=<fingerprint>` and `--online`. None of these changes
  `complete`.

### Changed

- A client no longer keeps a copy of an artifact the socket could not send at
  once. It queued one, as though the write had failed, and never sent or freed
  it until the connection ended: on a long-lived connection, every artifact
  past the socket's buffer, about 16 KB, stayed in memory. The socket buffers
  what it cannot send at once, and nothing was ever sent twice.
  `getConnectionStates().isDraining` is always `false`.
- `decryptVerify` refuses every signature that does not verify. Before, one
  that failed without an error object went on to be decrypted.
- A refresh never makes a revoked or blocked device accepted again.
- `keyHistory[].firstSeen` is when the retired key came into use (when the key
  before it was retired, or when the device registered). It was the time of
  the key's last refresh.
- A receiver's refusal of an artifact's version reaches the sender as a
  `BTP_ERROR_VERSION_UNSUPPORTED` error with `receiverVersion`, the version
  the receiver speaks, beside its answer. `send` now returns both `response`
  and `error` for it, where 1.1 returned the response with no error: a caller
  that checks `error` first now takes that path.
- A client refuses to send an artifact stamped lower than what it uses, and an
  agent artifact stamped lower than the artifact it carries.
- An answer a provider builds in a shape no answer allows reaches its sender
  as a generic `btps_error` against its request's `reqId`, and the connection
  stays open. It was closed without an answer, which a device saw only as
  "Connection closed". The server still reports it to `onError`.
- A server whose implementor takes errors, through the `onError` option or
  `onError` middleware, no longer also writes each failed artifact to
  `console.error`. With neither, it writes as before.
- An identity lookup goes out as `1.2.0`, and again as `1.1.0` when a 1.1
  host refuses the version. Its answer is refused unless it answers this
  lookup (`reqId`), is fresh (`issuedAt` within 300 seconds), and names the
  identity asked about; a 1.1 answer carries none of these. A host that does
  not answer is given up on after the client's reply timeout.

### Fixed

- A change to an active trust (`TRUST_REQ` with `change: true`) reaches its
  receiver. The server refused every trust request on an active trust, a
  change too, so permissions could never be added or removed later. It now
  takes a change while the receiver's record of the trust is active and has
  no change pending, and refuses anything else as before. The receiving
  platform saves the change as `pendingChange` until its user answers.
- A refresh that races another with the same token is told to try again
  (`BTP_ERROR_TEMPORARILY_UNAVAILABLE`) instead of revoking the device; a
  token store records `consumedAt` on the consumed mark.
- An evidence bundle's facts name the key each signature was checked with,
  and say the keys are the bundle's own, not confirmed online
  (`keysConfirmedOnline: false`).
- A client acts on `status.closing` only in an answer it takes, signed as
  `requireSignedBy` requires.

### Security

- A server checks each line against the schema of the kind of artifact it is
  taken for, and control and identity lookup artifacts take no other member
  (also in 1.1.3).
- Every list 1.2 adds to an artifact is refused when too long before its
  entries are read.
- A server with `signAnswers` signs no more answers than a connection has
  lines in flight, and ends a connection after `maxConsecutiveInvalidLines`
  unreadable lines in a row (default 10).
- `BtpsAuthentication` errors carry no refresh token or registration code.
- An error thrown, or passed on as caught, reaches the sender only as a BTPS
  constant, else as the generic 500; a platform's own plain answer sent with
  `res.sendError` goes as given.

### Upgrading from 1.1

A 1.1 provider upgrades without changing what it sends: a 1.2 server and
client take 1.1 artifacts and talk to 1.1 providers, and a trust record
without `permissions` is a 1.1 trust, checked as 1.1 checks it. In short:

- **Answers a caller now handles:** `send`'s `error` beside the `response`
  when the receiver refuses the artifact's version; `decryptVerify` refusing
  every signature that does not verify; no `console.error` beside `onError`;
  `getConnectionStates().isDraining` always `false`.
- **The token store** may add `isConsumed` and `markSuccessor`, and record
  `consumedAt`, to revoke a device whose refresh token is used twice.
- **The trust store** has no new method; `isKnownArtifact` is also asked
  about the `DETAILS_REQ` a `DETAILS_RES` answers. A record may carry
  `permissions`, which the platform writes.
- **The refusals for what 1.2 adds** (`eventChainCheck`,
  `detailsResponseCheck`, `agreementOrderCheck`, `detailsRequestLimit`) are
  middleware the platform registers, from `@btps/sdk/server/core`.
- **Arriving keys are checked against their identity's key chain:** a key
  rotated away past `retiredKeyGraceSeconds` (a day) is refused, an expired
  one at once. A chain is kept for at most `keyChainMaxCacheSeconds` (300
  seconds), and a `keyResolver` that gives chains keeps each no longer. A
  key whose identity never rotated is checked by DNS, as in 1.1.
- **Rotating a key** is a signed record the identity store keeps
  (`keyChain`, `getKeyChain`), with the provider's rules: remove an expired
  key's DNS record at once, re-publish unchanged keys under a new `s=`, and
  delete an old private key only once its side-cars open.

The steps, in a safe order with rollback at each, the code, and the order to
adopt each feature in: [Migrating from 1.1 to 1.2](https://www.openbtps.org/docs/next/whats-new/1-2/migration).

## [1.1.3] — 2026-10-30 (alpha)

A patch release. Every document a compliant sender sent before is still
valid; what is new only adds.

### Security

- **A crafted document can no longer exhaust a receiver's memory**
  (GHSA-mrhx-c7xc-m3w5, in zod 3). zod makes one issue for every invalid
  entry of a list, with no cap, and keeps reading after a `.max()` fails: one
  5 MB document cost 2 GB to check. Every list and record in a document now
  has a protocol limit, far above any real document, and is checked before
  zod reads inside it. Over its limit, a list is refused with one issue; a
  list of more than 100 entries stops at its first invalid entry. Both crafted
  documents now cost one issue and under a megabyte. The limits are on the
  [Limits](https://www.openbtps.org/docs/protocol/specifications/limits) page and
  in `BTPS_FIELD_LIMITS`.
- **`generateUserToken` draws every character from a secure random source**,
  about 60 bits for a 12-character token, where it had about 32.

### Added

- `encryptBtpPayload`, `decryptBtpPayload` and
  `decryptBtpPayloadWithDecrypter` take an optional document type. Given one,
  they check the document against it, limits included. Without one they
  behave as before.
- `BtpsAgent.command` takes `options.id`, a UUID: the artifact is sent under
  it, so a document sent again after a lost answer keeps its id. On
  `event.send` it may only be the event's own id.
- `trust.fetch` may answer with trust records (`BTPTrustRecord`), which now
  have a schema, as well as with the requests' `TRUST_REQ` artifacts.
- `BTP_ERROR_TEMPORARILY_UNAVAILABLE` (503), for a trust or identity store to
  throw when it is briefly unreachable, so a sender sends again later.

### Fixed

- **An error on one artifact no longer ends its connection**, and every other
  artifact in flight on it. The server answers that artifact's error and
  keeps the connection; only framing, socket, size and timeout failures end
  it.
- **Each artifact on a connection is attributed to its own sender.**
  `getIdentity()` returned the first artifact's sender for every later one,
  in middleware, rate limits and logs.
- **An identity lookup whose store throws is answered with an error**, where
  it was left unanswered as an unhandled rejection.
- **A client keeps an identity lookup's answer when the host closes the
  connection first**, as it does right after answering. The lookup failed
  with `BTP_ERROR_CONNECTION_CLOSED` whenever the close arrived while the
  answer was being verified.
- **A `BtpsTransporter`'s idle connections no longer keep a process alive**
  for up to five minutes after its work is done.

## [1.1.2] — 2026-10-19 (alpha)

A patch release: the protocol and the API are unchanged.

### Fixed

- **A client or transporter can keep sending after a server ends the
  connection.** The next send used the ended connection and failed with
  `BTP_ERROR_CONNECTION_CLOSED`. It now makes a new one. A `BtpsTransporter`
  keeping one connection per receiver depends on this.
- **An answer is not lost when the server ends the connection right after
  writing it**, as a rate limit does. Sends waiting on a connection are failed
  only once the lines already received have been read.
- **A connection's end fails only the sends written to it.** An older
  connection closing late used to fail the sends waiting on the newer one.
- **Sends made while the client is connecting each go out once**, on the
  connection being made. Before, they waited for an earlier answer, and one
  could be written twice.
- **`maxRetries` retries the connection, as documented.** A retry used to
  reconnect without sending what was waiting, which then timed out. Each new
  connection has its own tries, and an error event's `willRetry` says whether
  another follows.

## [1.1.1] — 2026-10-19 (alpha)

A patch release: the protocol and the API are unchanged.

### Fixed

- **The package is about 3.8 MB smaller.** It no longer ships type
  declarations that no entry point can reach: the exports map lets a project
  import only the entry points, so those files were never read. The
  declarations every entry point needs are all still included, and CI now
  type-checks each entry point against the packed package.

### Corrected

- The 1.1.0 notes said every trust refusal reads `BTP_ERROR_TRUST_NOT_ALLOWED`.
  Two stay distinct on the wire: an expired trust reads
  `BTP_ERROR_TRUST_EXPIRED`, and an artifact sent without the encryption the
  trust requires reads `BTP_ERROR_PRIVACY_TYPE`. Every other refusal, including
  a trust that was never made, is pending, rejected, revoked or blocked, reads
  `BTP_ERROR_TRUST_NOT_ALLOWED`.

## [1.1.0] — 2026-10-18 (alpha)

BTPS 1.1 is the alpha release of the protocol: 1.2 is planned as the beta and
1.3 as the general release. A 1.1 server refuses 1.0 artifacts, so both sides
of an exchange must upgrade together.

### Breaking

- **Protocol version 1.1.0.** Servers check every artifact's `version` and
  refuse another major.minor with `BTP_ERROR_VERSION_UNSUPPORTED` (400).
- **Node.js 24 or later.**
- **Canonical signing (JCS, RFC 8785).** Signatures are over the canonical
  form, so any implementation in any language produces the same bytes. A line
  that names a member twice is refused.
- **The 1.1 invoice.** Money is in integer minor units
  (`{ amount: 150000, currency: 'AUD' }` is AUD 1,500.00). The invoice has no
  `status`: status comes from lifecycle events. It may carry several
  attachments (with size and SHA-256), the issuer's address and identifiers,
  and references to other documents. A credit note is an invoice with a
  `credits` reference. The schema is strict: a field it does not name is
  refused.
- **An artifact's `selector` names the sender's own signing key.** In 1.0,
  `signEncrypt` wrote the receiver's selector.
- **The domain operator.** A domain names the identity that operates it in its
  `_btps.host` record (`op=<identity>`). Delegations, attestations and
  identity-lookup answers are accepted only from that operator. A SaaS must
  publish `op=` for its domain.
- **Address characters.** The username is letters, digits, `.`, `_` and `-`
  (up to 64); the domain follows DNS's rules, with international names in
  their `xn--` form; exactly one `$`. Letters compare without case.
- **Client timeouts.** `connectTimeoutMs` (at least and by default 5 s) and
  `replyTimeoutMs` (at least 10 s, default 20 s) replace the single wait.
  `connectionTimeoutMs` is now only an idle timeout.
- **Error codes on the wire.** Every refusal carries its exact status and its
  code in `status.error`. A refusal never tells the sender what only the
  receiver knows: a trust that was never made, is pending, rejected, revoked or
  blocked all read `BTP_ERROR_TRUST_NOT_ALLOWED`.
- **Field limits.** Trust requests, trust responses and lifecycle events have
  a longest length for each text field, and every document's `id` and
  references are limited, the same at every provider
  (`BTP_ERROR_VALIDATION`). An encrypted document is checked by the sender's
  SDK before encrypting and by the receiver's after decrypting. The numbers
  are exported as `BTPS_FIELD_LIMITS`. Every limit is listed on the new
  Limits page of the protocol docs.
- **`trust.update` and `trust.delete`** edit the user's own trust records at
  their provider and send nothing to the other side.
- **`BtpsTransporter.getConnectionTTLSeconds()`** returns seconds (it returned
  milliseconds).

### Added

- **Protocol golden vectors** for any implementation, in any language:
  addresses, every document type with each field limit at and one over,
  two artifacts exactly as they travel (plain and encrypted), the device key
  proof, the time window, and a manifest of the whole set with each file's
  SHA-256. `yarn verify:btps-vectors` checks them on Node and WebCrypto and
  against the SDK.
- **Receipts, payslips and letters.** A `BTPS_DOC` now carries an `invoice`,
  a `receipt`, a `payslip` or a `letter`, by its `type`.

  - A receipt is the invoice without `dueAt` and `paymentLink`, with a
    required `payment`; it may name the invoice it pays (`receipt_for`).
  - A payslip lists earnings, deductions, contributions and leave, each by an
    open code, with decimals written as text.
  - A letter has a title and one body, `text` or `markdown`, and no money.

- **Lifecycle events (`BTPS_EVENT`):** `paid`, `partially_paid`, `disputed`,
  `refund_requested`, `refund` and `response`. Each names the invoice it is
  about (`document` and the `relatesTo` artifact id). Replies carry
  `inReplyTo`. An event may come back over the trust that delivered the
  invoice.
- **`Signer` and `Decrypter` interfaces**, so a platform can keep private keys
  in a KMS or a device keystore. PEM and KMS-shaped implementations are
  included.
- **Device keys:** registration codes and refresh tokens are taken once,
  atomically. Every refresh is signed by the device's current key.
  `BtpsAuthentication.rotateKey` moves a device to a new key with a proof
  signed by that key.
- **Identity lookup through the host,** for an address whose key is not in
  DNS, answered and signed by the domain's operator.
- **Server guards:** a maximum artifact size (`maxArtifactSizeKb`, 5 MB by
  default), a time window for `issuedAt` (`maxArtifactAgeSeconds`,
  5 minutes by default), and a limit on requests handled at once per
  connection (`maxInFlightPerConnection`, 32 by default). At that limit the
  server reads no more from the connection until one finishes, so a sender
  that does not wait for answers is slowed instead of filling its memory.
- **`privacyType` is enforced:** a plain artifact over a trust that requires
  encryption is refused (`BTP_ERROR_PRIVACY_TYPE`).
- **`sentbox.fetch` and `sentbox.delete`** agent actions.
- **Exports:** `BtpsTransporter`, the transporter's defaults and error codes,
  the timeout, size, time-window and idle defaults, and `CURRENCY_CODES`.
- **Transporter connections stay open while busy.** The TTL is idle time, a
  connection is never closed while a send waits for its answer, and a full
  pool closes the connection idle longest instead of refusing.
- **Test suites:** end-to-end journeys (`ci/e2e`) and an attack, spoofing,
  spam and probing suite (`ci/security`), against real servers over TLS.
- **Documentation:** the client pages, the security best practices
  ("Defending your provider"), and a docs build that fails on any broken link
  (`ci/docs`).

### Fixed

- A sender whose published key is not a public key no longer writes a
  console line for every artifact it signs. The refusal
  (`BTP_ERROR_SIG_MISMATCH`) says why in `meta.reason`.

- A JSON store with no records no longer reads its file again on every
  lookup.

- A client bundle no longer carries the server. `@btps/sdk/client` imported
  the server entry for one constant, and `@btps/sdk/authentication` reached
  the JSON file stores through the trust barrel, so a phone or browser app
  bundled `BtpsServer`, its middleware loader and file locking. The trust
  rules now live apart from the file store; `@btps/sdk/trust` exports the same
  names.

- A device can send. Its `artifact.send`, `event.send`, `trust.request` and
  `trust.respond`, addressed to someone else, were refused as a signature
  failure, because the server looked the device up under the receiver. It is
  now looked up under the sender of the artifact it carries.

- AES-GCM requires a full 16-byte authentication tag. RSA keys under 2048
  bits are refused.
- A server with no handler for an artifact refuses it
  (`BTP_ERROR_ARTIFACT_NOT_ACCEPTED`) instead of answering success, and
  answers success only once the handler has returned.
- Each line gets its own request context, and an answer is correlated to its
  request id. An error the server wrote before it could read an id goes to the
  single pending send.
- `PING` keeps the connection open. A connection is never closed mid-request.
- `getServerIdentity()` never returns the private key.
- Device records are kept apart from trust between identities, so a trusted
  business cannot act as one of the receiver's devices.
- Device `artifact.send` and `event.send` pass the server's schema, and
  attested delegations verify.
- `signEncrypt` finds the receiver's key in DNS first, then from the
  receiver's host.
- `transport()` answers `{ error }` when no connection can be opened instead
  of throwing. The client's `connected` event is typed with what it emits.
- The default middleware counts an identity's rate limit after signature
  verification. Rate limiting is off unless a provider enables it.

[1.1.3]: https://github.com/openbtps/btps-node/releases/tag/v1.1.3
[1.1.2]: https://github.com/openbtps/btps-node/releases/tag/v1.1.2
[1.1.1]: https://github.com/openbtps/btps-node/releases/tag/v1.1.1
[1.1.0]: https://github.com/openbtps/btps-node/releases/tag/v1.1.0
