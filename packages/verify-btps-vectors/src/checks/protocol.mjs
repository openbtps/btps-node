/**
 * The protocol vectors: addresses, documents, signed artifacts, the device
 * key proof, the time window, and the manifest of the whole set.
 *
 * - manifestChecks: the set is whole, each file the bytes its manifest says.
 * - protocolSdkChecks: @btps/sdk accepts and refuses exactly as the vectors
 *   say, verifies and reproduces the signatures, and decrypts the document.
 *
 * The checks a runtime driver alone can run are in protocol-runtime.mjs.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { canonicalizeValue } from '../jcs.mjs';
import { ensure } from '../check.mjs';
import { caseDocument } from '../cases.mjs';
import { unsignedOf } from './protocol-runtime.mjs';

/** @returns {import('../check.mjs').Check[]} */
export function manifestChecks(set) {
  const listed = Object.keys(set.manifest.files);
  const present = fs
    .readdirSync(set.dir)
    .filter((f) => f.endsWith('.json') && f !== 'manifest.json' && f !== 'known-failing.json');
  return [
    {
      id: 'vectors/manifest/lists-every-file',
      run() {
        const missing = present.filter((f) => !listed.includes(f));
        const gone = listed.filter((f) => !present.includes(f));
        ensure(missing.length === 0, `not in the manifest: ${missing.join(', ')}`);
        ensure(gone.length === 0, `in the manifest but missing: ${gone.join(', ')}`);
      },
    },
    ...listed.map((file) => ({
      id: `vectors/manifest/${file}`,
      run() {
        const bytes = fs.readFileSync(path.join(set.dir, file));
        const hash = crypto.createHash('sha256').update(bytes).digest('hex');
        ensure(
          hash === set.manifest.files[file],
          `${file} does not match its SHA-256 in manifest.json`,
        );
      },
    })),
  ];
}

/**
 * @param {import('../sdk-loader.mjs').LoadedSdk} sdk
 * @returns {import('../check.mjs').Check[]}
 */
export function protocolSdkChecks(sdk, set, receiverPrivateKeyPem) {
  const rules = sdk.protocol;
  const check = (id, run) => ({
    id: `sdk/protocol/${id}`,
    run() {
      ensure(!rules.unavailable, rules.unavailable);
      return run();
    },
  });
  const { addresses, documents, signedArtifacts, deviceKeyProof, timeWindow } = set;

  return [
    ...addresses.accept.map((input, i) =>
      check(`addresses/accept-${i + 1}`, () =>
        ensure(sdk.utils.isValidIdentity(input), `refused ${input}`),
      ),
    ),
    ...addresses.refuse.map(({ input, reason }, i) =>
      check(`addresses/refuse-${i + 1} (${reason})`, () =>
        ensure(!sdk.utils.isValidIdentity(input), `accepted ${input}: ${reason}`),
      ),
    ),
    ...addresses.same.map(([a, b], i) =>
      check(`addresses/same-${i + 1}`, () =>
        ensure(
          rules.computeTrustId(a, 'x$y.example') === rules.computeTrustId(b, 'x$y.example'),
          `${a} and ${b} are not the same identity`,
        ),
      ),
    ),
    ...documents.cases.map((c) =>
      check(`documents/${c.name}`, () => {
        const { success } = rules.processBtpDocSchema(c.type).safeParse(caseDocument(c));
        if (c.expect === 'accept') ensure(success, `refused; expected it accepted`);
        else ensure(!success, `accepted; expected it refused: ${c.why}`);
      }),
    ),
    ...documents.eventEnvelope.cases.map((c) =>
      check(`documents/event-envelope/${c.name}`, () => {
        const problem = rules.lifecycleEventEnvelopeProblem(
          documents.eventEnvelope.event,
          c.envelope,
        );
        if (c.expect === 'accept') ensure(problem === undefined, `refused: ${problem}`);
        else ensure(problem !== undefined, 'accepted; expected it refused');
      }),
    ),
    ...signedArtifacts.artifacts.flatMap((a) => [
      check(`signed-artifacts/${a.name}/verifies`, () => {
        const { isValid, error } = sdk.crypto.verifySignature(
          unsignedOf(a.artifact),
          a.artifact.signature,
          signedArtifacts.sender.publicKeyPem,
        );
        ensure(isValid, `does not verify: ${error?.message}`);
      }),
      check(`signed-artifacts/${a.name}/re-signs-byte-for-byte`, () => {
        const again = sdk.crypto.signBtpPayload(unsignedOf(a.artifact), {
          publicKey: signedArtifacts.sender.publicKeyPem,
          privateKey: set.managedSignature.privateKeyPem,
        });
        ensure(again.value === a.artifact.signature.value, 'the SDK signs it to other bytes');
      }),
    ]),
    check('signed-artifacts/encrypted/decrypts-to-the-document', () => {
      const { artifact } = signedArtifacts.artifacts.find((a) => a.name === 'encrypted');
      const { data, error } = sdk.crypto.decryptBtpPayload(
        artifact.document,
        artifact.encryption,
        receiverPrivateKeyPem,
      );
      ensure(!error, `does not decrypt: ${error?.message}`);
      ensure(
        canonicalizeValue(data) === canonicalizeValue(signedArtifacts.document),
        'decrypts to another document',
      );
    }),
    check('device-key-proof/payload', () =>
      ensure(
        canonicalizeValue(
          rules.keyProofPayload(
            deviceKeyProof.payload.agentId,
            deviceKeyProof.payload.identity,
            deviceKeyProof.payload.publicKey,
          ),
        ) === deviceKeyProof.canonical,
        "the SDK's key proof payload is not the vector's",
      ),
    ),
    check('device-key-proof/verifies', () => {
      const { isValid } = sdk.crypto.verifySignature(
        deviceKeyProof.payload,
        deviceKeyProof.keyProof,
        deviceKeyProof.payload.publicKey,
      );
      ensure(isValid, 'the key proof does not verify with the new key');
    }),
    ...timeWindow.cases.map((c) =>
      check(`time-window/${c.name}`, () => {
        const error = rules.artifactTimeWindowError(
          c.issuedAt,
          c.maxAgeSeconds,
          Date.parse(timeWindow.now),
        );
        if (c.expect === 'accept')
          ensure(error === undefined, 'refused; expected it inside the window');
        else ensure(error !== undefined, 'accepted; expected it outside the window');
      }),
    ),
    ...set.versions.supported.map((c) =>
      check(`versions/supported/${c.version || 'empty'}`, () => {
        const supported = rules.versions.isSupportedVersion(c.version);
        if (c.expect === 'accept') ensure(supported, `refused ${c.version}`);
        else ensure(!supported, `accepted ${c.version}`);
      }),
    ),
    ...set.versions.stamped.map((c) =>
      check(`versions/stamped/${c.name}`, () => {
        const { artifactVersion } = rules.versions;
        ensure(typeof artifactVersion === 'function', 'the SDK has no artifactVersion');
        const stamped = artifactVersion(c.artifact);
        ensure(stamped === c.expect, `stamped ${stamped}; expected ${c.expect}`);
      }),
    ),
    ...set.documents12.cases.map((c) =>
      check(`documents-1.2/${c.name}`, () => {
        const schema = rules.processBtpDocSchema(c.type, c.version);
        const { success } = schema.safeParse(caseDocument(c));
        if (c.expect === 'accept')
          ensure(success, `refused under ${c.version}; expected it accepted`);
        else ensure(!success, `accepted under ${c.version}; expected it refused: ${c.why}`);
      }),
    ),
    ...set.boundView.cases.map((c) =>
      check(`boundview/${c.name}`, () => {
        const { checkBoundView } = rules.boundView;
        ensure(typeof checkBoundView === 'function', 'the SDK has no checkBoundView');
        const result = checkBoundView(c.document, c.document.boundView);
        ensure(result.show === c.expect.show, `show is ${result.show}; expected ${c.expect.show}`);
        const failed = (problems = []) =>
          problems
            .map(({ check: name, element, field }) => JSON.stringify([name, element ?? null, field ?? null]))
            .sort();
        const got = failed(result.problems);
        const want = failed(c.expect.problems);
        ensure(
          JSON.stringify(got) === JSON.stringify(want),
          `failed ${got.join(', ') || 'nothing'}; expected ${want.join(', ') || 'nothing'}`,
        );
      }),
    ),
    ...set.boundView.written.map((c) =>
      check(`boundview/written/${c.name}`, () => {
        const { writtenValue } = rules.boundView;
        ensure(typeof writtenValue === 'function', 'the SDK has no writtenValue');
        const drawn = writtenValue(c.value, c.bind);
        ensure(drawn === c.expect, `drawn ${JSON.stringify(drawn)}; expected ${JSON.stringify(c.expect)}`);
      }),
    ),
    ...set.eventChain.cases.map((c) =>
      check(`event-chain/${c.name}`, () => {
        const { lifecycleEventChainProblem } = rules.helpers;
        ensure(typeof lifecycleEventChainProblem === 'function', 'the SDK has no event chain rule');
        const problem = lifecycleEventChainProblem(c.event, c.envelope, c.named ?? undefined);
        if (c.expect === 'accept') ensure(problem === undefined, `refused: ${problem}`);
        else ensure(problem !== undefined, `accepted; expected it refused: ${c.why}`);
      }),
    ),
    check('sync/hash', () => {
      const { syncOfArtifact } = sdk.crypto;
      ensure(typeof syncOfArtifact === 'function', 'the SDK has no syncOfArtifact');
      const named = syncOfArtifact(set.sync.hash.sent);
      ensure(
        named.id === set.sync.hash.syncOf.id && named.sha256 === set.sync.hash.syncOf.sha256,
        'the SDK names the send by another id or hash',
      );
    }),
    ...set.sync.envelopes.map((c) =>
      check(`sync/envelope/${c.name}`, () => {
        const schema = rules.transporter.BtpTransporterArtifactSchema;
        ensure(schema !== undefined, 'the SDK has no transporter schema');
        const { success } = schema.safeParse(c.artifact);
        if (c.expect === 'accept') ensure(success, 'refused; expected it accepted');
        else ensure(!success, `accepted; expected it refused: ${c.why}`);
      }),
    ),
    ...set.sync.delivery.map((c) =>
      check(`sync/delivery/${c.name}`, () => {
        const schema = rules.responses.BtpQueryResultEntrySchema;
        ensure(schema !== undefined, 'the SDK has no query result schema');
        const { success } = schema.safeParse(c.entry);
        if (c.expect === 'accept') ensure(success, 'refused; expected it accepted');
        else ensure(!success, `accepted; expected it refused: ${c.why}`);
      }),
    ),
    ...set.responses.cases.map((c) =>
      check(`responses/${c.name}`, () => {
        const schema = rules.responses.BtpServerResponseSchema;
        ensure(schema !== undefined, 'the SDK has no server response schema');
        const { success } = schema.safeParse(c.response);
        if (c.expect === 'accept') ensure(success, 'refused; expected it accepted');
        else ensure(!success, `accepted; expected it refused: ${c.why}`);
      }),
    ),
    ...[
      ['trust-permissions', set.trustPermissions.envelopes],
      ['details', set.details.envelopes],
      ['trust-renewal', set.trustRenewal.envelopes],
    ].flatMap(([file, cases]) =>
      cases.map((c) =>
        check(`${file}/envelope/${c.name}`, () => {
          const { success } = rules.transporter.BtpTransporterArtifactSchema.safeParse(c.artifact);
          if (c.expect === 'accept') ensure(success, 'refused; expected it accepted');
          else ensure(!success, `accepted; expected it refused: ${c.why}`);
        }),
      ),
    ),
    ...set.trustPermissions.opened.map((c) =>
      problemCheck(
        `trust-permissions/opened/${c.name}`,
        c.artifact.type === 'TRUST_REQ' ? 'trustRequestProblem' : 'trustResponseProblem',
        c,
      ),
    ),
    ...set.trustPermissions.grant.map((c) =>
      problemCheck(`trust-permissions/grant/${c.name}`, 'trustGrantProblem', c, [c.record]),
    ),
    ...set.trustPermissions.documentType.map((c) =>
      problemCheck(`trust-permissions/document-type/${c.name}`, 'documentTypeProblem', c, [
        c.record,
      ]),
    ),
    // Since 1.2: a trust request against the receiver's record: a bare one on an active trust, a renewal.
    ...set.trustRenewal.requests.map((c) =>
      check(`trust-renewal/request/${c.name}`, () => {
        const validate = rules.agreements?.validateTrustRequest;
        ensure(typeof validate === 'function', 'the SDK has no validateTrustRequest');
        const { isValid, error } = validate(c.record ?? undefined, c.request);
        const found = isValid ? 'accept' : error?.code;
        ensure(found === c.expect, `${found}; expected ${c.expect}${c.why ? `: ${c.why}` : ''}`);
      }),
    ),
    ...set.details.held.map((c) =>
      problemCheck(`details/held/${c.name}`, 'detailsProblem', c, [
        c.record,
        c.sentRequest ?? undefined,
      ]),
    ),
    ...agreementChecks(set.agreements),
    ...keyRotationChecks(set.keyRotation),
    ...set.keyRotationSigners.cases.map((c) =>
      check(`key-rotation/signer/${c.name}`, () => {
        const rule = rules.agreements?.keyChainSignerProblem;
        ensure(typeof rule === 'function', 'the SDK has no keyChainSignerProblem');
        const refusal = rule(c.key, { now: c.now });
        const found = refusal === undefined ? 'accept' : refusal.code;
        ensure(found === c.expect, `${found}; expected ${c.expect}`);
      }),
    ),
  ];

  // Since 1.2: agreements, their answers, and the evidence bundle.
  function agreementChecks(agreements) {
    const named = (name) => {
      const rule = rules.agreements?.[name];
      ensure(typeof rule === 'function', `the SDK has no ${name}`);
      return rule;
    };
    return [
      ...[
        ['documents', agreements.documents],
        ['events', agreements.events],
      ].flatMap(([kind, cases]) =>
        cases.map((c) =>
          check(`agreements/${kind}/${c.name}`, () => {
            const schema = rules.processBtpDocSchema(c.type, c.version);
            const { success } = schema.safeParse(caseDocument(c));
            if (c.expect === 'accept')
              ensure(success, `refused under ${c.version}; expected it accepted`);
            else ensure(!success, `accepted under ${c.version}; expected it refused: ${c.why}`);
          }),
        ),
      ),
      // Since 1.2: a cosignature's opened statement, held to the statement's own rules and its padding.
      ...agreements.cosigned.map((c) =>
        check(`agreements/cosigned/${c.name}`, () => {
          const problem = named('cosignedStatementProblem')(c.value);
          if (c.expect === 'accept') ensure(problem === undefined, `refused: ${problem}`);
          else ensure(problem !== undefined, `accepted; expected it refused: ${c.why}`);
        }),
      ),
      ...agreements.envelopes.map((c) =>
        check(`agreements/envelope/${c.name}`, () => {
          const { success } = rules.transporter.BtpTransporterArtifactSchema.safeParse(c.artifact);
          if (c.expect === 'accept') ensure(success, 'refused; expected it accepted');
          else ensure(!success, `accepted; expected it refused: ${c.why}`);
        }),
      ),
      // Since 1.2: cosignatures as every BTPS server checks them on receipt, without decrypting, by the keys given.
      ...agreements.cosignatures.map((c) =>
        check(`agreements/cosignatures/${c.name}`, async () => {
          const keyOf = async (identity, selector) =>
            c.keys.find((k) => k.identity === identity && k.selector === selector)?.publicKey;
          const problem = await named('cosignaturesProblem')(c.artifact, keyOf);
          if (c.expect === 'accept') {
            ensure(problem === undefined, `refused: ${problem}`);
            // Since 1.2: and the token beside each, as the same server checks it.
            const stamps = await named('cosignatureTimestampsProblem')(c.artifact);
            ensure(stamps === undefined, `refused its timestamps: ${stamps}`);
          } else ensure(problem !== undefined, `accepted; expected it refused: ${c.why}`);
        }),
      ),
      // Since 1.2: the RFC 3161 token beside each cosignature, as every server checks them on receipt (BTP_ERROR_COSIGNATURE_TIMESTAMP).
      ...(agreements.timestamps ?? []).map((c) =>
        check(`agreements/timestamps/${c.name}`, async () => {
          const now = c.now === undefined ? undefined : Date.parse(c.now);
          const problem = await named('cosignatureTimestampsProblem')(c.artifact, { now });
          if (c.expect === 'accept') ensure(problem === undefined, `refused: ${problem}`);
          else ensure(problem !== undefined, `accepted; expected it refused (${c.error}): ${c.why}`);
        }),
      ),
      // Since 1.2: a cosignature opened by a recipient with its key: exactly what was signed, or refused.
      ...agreements.opened.map((c) =>
        check(`agreements/opened/${c.name}`, async () => {
          const result = await named('openCosignature')(c.cosignature, {
            identity: c.receiver.identity,
            key: c.receiver.privateKey,
          });
          if (c.expect === 'not-a-recipient') ensure(result === undefined, 'opened for someone it is not for');
          else if (c.expect === 'refuse') ensure(result !== undefined && 'problem' in result, `opened; expected it refused: ${c.why}`);
          else {
            ensure(result !== undefined && 'statement' in result, `refused: ${result?.problem}`);
            ensure(
              JSON.stringify(canonicalizeValue(result.statement)) === JSON.stringify(canonicalizeValue(c.statement)),
              'opened to another statement',
            );
          }
        }),
      ),
      ...agreements.documentType.map((c) =>
        problemCheck(`agreements/document-type/${c.name}`, 'documentTypeProblem', c, [c.record]),
      ),
      ...agreements.stamped.map((c) =>
        check(`agreements/stamped/${c.name}`, () => {
          const stamped = rules.versions.artifactVersion(c.artifact);
          ensure(stamped === c.expect, `stamped ${stamped}; expected ${c.expect}`);
        }),
      ),
      check('agreements/content-sha256', () => {
        const { document, sha256 } = agreements.contentSha256;
        const found = named('agreementContentSha256')(document);
        ensure(found === sha256, `the SDK hashes the content to ${found}`);
      }),
      check('agreements/cosignature-sha256', () => {
        const { cosignature, sha256 } = agreements.cosignatureSha256;
        const found = named('cosignatureSha256')(cosignature);
        ensure(found === sha256, `the SDK hashes the cosignature to ${found}`);
      }),
      ...agreements.statements.map((c) =>
        check(`agreements/statement/${c.name}`, () => {
          const problem = named('agreementStatementProblem')(
            c.envelope,
            c.answer,
            c.agreement,
            c.earlier,
          );
          if (c.expect === 'accept') ensure(problem === undefined, `refused: ${problem}`);
          else ensure(problem !== undefined, `accepted; expected it refused: ${c.why}`);
        }),
      ),
      ...agreements.bundles.map((c) =>
        check(`agreements/bundle/${c.name}`, async () => {
          // `options`: the timestamp roots a reader trusts, the signing-key fingerprints it kept
          // (`anchors`), and the operator fingerprints it kept, by domain (`operators`).
          const facts = await named('verifyEvidenceBundle')(c.bundle, c.options);
          const wrong = differ(c.expect, facts, 'facts');
          ensure(wrong.length === 0, `reported ${wrong.join('; ')}`);
        }),
      ),
    ];
  }

  // Since 1.2: key rotation, an identity's chain of signed key records.
  function keyRotationChecks(keyRotation) {
    const named = (name) => {
      const rule = rules.agreements?.[name];
      ensure(typeof rule === 'function', `the SDK has no ${name}`);
      return rule;
    };
    return [
      check('key-rotation/record-hash', () => {
        const { record, sha256 } = keyRotation.recordHash;
        const found = named('keyChainRecordHash')(record);
        ensure(found === sha256, `the SDK hashes the record to ${found}`);
      }),
      ...keyRotation.chains.map((c) =>
        check(`key-rotation/chain/${c.name}`, () => {
          const facts = named('verifyKeyChain')(c.chain, c.options);
          const wrong = differ(c.expect, facts, 'facts');
          ensure(wrong.length === 0, `reported ${wrong.join('; ')}${c.why ? ` (${c.why})` : ''}`);
        }),
      ),
      ...keyRotation.online.map((c) =>
        check(`key-rotation/online/${c.name}`, () => {
          const problem = named('keyChainProblem')(c.chain, c.options);
          if (c.expect === 'accept') ensure(problem === undefined, `refused: ${problem}`);
          else ensure(problem !== undefined, `accepted; expected it refused: ${c.why}`);
        }),
      ),
    ];
  }

  // A rule the SDK exports as a function returning why an artifact fails it, or undefined.
  function problemCheck(id, name, c, more = []) {
    return check(id, () => {
      const rule = rules.helpers[name];
      ensure(typeof rule === 'function', `the SDK has no ${name}`);
      const problem = rule(c.artifact, ...more);
      if (c.expect === 'accept') ensure(problem === undefined, `refused: ${problem}`);
      else ensure(problem !== undefined, `accepted; expected it refused: ${c.why}`);
    });
  }
}

/** Every fact a vector lists must be as given; a verifier may report more. */
function differ(expected, found, at) {
  if (expected === null || typeof expected !== 'object') {
    return expected === found ? [] : [`${at}: ${JSON.stringify(found)}`];
  }
  if (found === null || typeof found !== 'object') return [`${at}: missing`];
  if (Array.isArray(expected) && expected.length !== found.length) {
    return [`${at}: ${found.length} entries, not ${expected.length}`];
  }
  return Object.entries(expected).flatMap(([key, value]) =>
    differ(value, found[key], `${at}.${key}`),
  );
}
