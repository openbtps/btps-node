#!/usr/bin/env node
/**
 * Generates the golden vectors that this package added to test/vectors/.
 *
 * Vectors are frozen artifacts: once committed, other runtimes are tested
 * against these exact bytes. So this script only writes files that do not
 * exist yet, and refuses to overwrite one unless given --force. Regenerating
 * changes every key and every randomised byte (OAEP seeds, GCM IVs), and
 * whoever does that owes a note on every ticket whose tests read the vectors.
 *
 * Every key it creates is a TEST-ONLY RSA-2048 key, generated locally, and is
 * labelled so in the file. None of them was produced by AWS KMS or a device
 * keystore; "managed" and "self-held" name the custody mode a vector stands
 * for, and the algorithm is the one that mode uses.
 *
 * Usage: node packages/verify-btps-vectors/scripts/generate-vectors.mjs [--force]
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { canonicalize } from '../src/jcs.mjs';
import { oaepEncrypt } from '../src/oaep-reference.mjs';
import { createWebRuntime } from '../src/runtimes/web.mjs';
import { toBase64, utf8 } from '../src/encoding.mjs';
import {
  addresses,
  agreements,
  boundViewChecks,
  agreementCosignatureTimestamps,
  agreementKeyChains,
  agreementTimestamps,
  testAuthority,
  details,
  deviceKeyProof,
  documents,
  documents12,
  eventChain,
  keyRotation,
  keyRotationSigners,
  responses,
  signedArtifacts,
  sync,
  timeWindow,
  trustPermissions,
  trustRenewal,
  versions,
  withKeyFacts,
} from './protocol-vectors.mjs';

const VECTORS_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../test/vectors',
);
const force = process.argv.includes('--force');

const TEST_ONLY =
  'TEST-ONLY key generated locally for the BTPS golden vectors. Never use it for anything else.';

function newKeyPair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  return { publicKeyPem: publicKey, privateKeyPem: privateKey };
}

function fingerprint(publicKeyPem) {
  const der = crypto.createPublicKey(publicKeyPem).export({ format: 'der', type: 'spki' });
  return crypto.createHash('sha256').update(der).digest('base64');
}

function readVector(file) {
  return JSON.parse(fs.readFileSync(path.join(VECTORS_DIR, file), 'utf8'));
}

function write(file, content) {
  const target = path.join(VECTORS_DIR, file);
  if (fs.existsSync(target) && !force) {
    console.log(`kept      ${file} (exists; --force to regenerate)`);
    return;
  }
  fs.writeFileSync(target, `${JSON.stringify(content, null, 2)}\n`);
  console.log(`wrote     ${file}`);
}

async function selfHeldSignature() {
  const keys = newKeyPair();
  const payloadRaw = JSON.stringify({
    to: 'bob$receiver.example',
    from: 'carol$saas.example',
    id: 'artifact-self-held-1',
    issuedAt: '2026-01-02T00:00:00.000Z',
    document: { payslipId: 'PS-7', netCents: 312055, currency: 'AUD', memo: 'Überstunden ✓' },
  });
  const canonicalPayload = canonicalize(payloadRaw);
  // Signed through WebCrypto, the API a browser or React Native client uses
  // for a self-held key, so this vector is not Node-signed twice over.
  const signature = await createWebRuntime().signPkcs1Sha256(
    keys.privateKeyPem,
    utf8(canonicalPayload),
  );
  return {
    custody: 'self-held',
    provenance: `${TEST_ONLY} Signed with WebCrypto RSASSA-PKCS1-v1_5/SHA-256 over the canonical payload, standing in for a device keystore. Not produced by a real iOS or Android keystore.`,
    algorithm: 'RSASSA_PKCS1_V1_5_SHA_256',
    ...keys,
    fingerprint: fingerprint(keys.publicKeyPem),
    payloadRaw,
    canonicalPayload,
    signatureBase64: toBase64(signature),
  };
}

function mgf1Sha1Negative() {
  const encryptionKey = readVector('oaep-wrap.vector.json');
  const plaintextKey = crypto.randomBytes(32);
  const wrapped = oaepEncrypt(encryptionKey.publicKeyPem, plaintextKey, {
    oaepHash: 'sha256',
    mgf1Hash: 'sha1',
  });
  return {
    description:
      'An AES key wrapped with OAEP-SHA-256 but MGF1-SHA-1 (the Java/Android default for "OAEPWithSHA-256AndMGF1Padding"). The BTPS 1.1 profile pins MGF1 to SHA-256, as AWS KMS RSAES_OAEP_SHA_256 does, so every runtime must refuse to unwrap it.',
    keyVector: 'oaep-wrap.vector.json',
    oaepHash: 'SHA_256',
    mgf1Algorithm: 'SHA_1',
    plaintextKeyBase64: plaintextKey.toString('base64'),
    wrappedKeyBase64: wrapped.toString('base64'),
    expect: 'reject',
  };
}

function selectors() {
  const senderOld = newKeyPair();
  const senderCurrent = newKeyPair();
  const receiver = readVector('oaep-wrap.vector.json');
  return {
    item: 6,
    description:
      "The sender rotated its signing key from btps1 to btps2 and kept the old key published; the receiver's current key is at btps1. The artifact's selector must name the sender's signing key (btps2), which the verifier looks up; the document is encrypted to the receiver's key at the selector its host record names. In 1.0, signEncrypt put the receiver's selector in the artifact, so the verifier looked up the sender's rotated-out key.",
    provenance: `${TEST_ONLY} The receiver encryption key is the one in oaep-wrap.vector.json.`,
    sender: {
      identity: 'alice$saas.example',
      hostSelector: 'btps2',
      keys: {
        btps1: {
          status: 'rotated-out',
          ...senderOld,
          fingerprint: fingerprint(senderOld.publicKeyPem),
        },
        btps2: {
          status: 'current',
          ...senderCurrent,
          fingerprint: fingerprint(senderCurrent.publicKeyPem),
        },
      },
    },
    receiver: {
      identity: 'bob$receiver.example',
      hostSelector: 'btps1',
      keys: {
        btps1: {
          status: 'current',
          keyVector: 'oaep-wrap.vector.json',
          fingerprint: fingerprint(receiver.publicKeyPem),
        },
      },
    },
    artifact: {
      type: 'BTPS_DOC',
      document: {
        type: 'invoice',
        title: 'INV-6',
        id: 'INV-6',
        issuedAt: '2026-01-01T00:00:00.000Z',
        totalAmount: { amount: 9900, currency: 'AUD' },
        lineItems: { columns: ['Item', 'Amount'], rows: [{ Item: 'Service', Amount: 9900 }] },
      },
    },
    expect: {
      selector: 'btps2',
    },
  };
}

function sdkDefects() {
  const receiver = readVector('oaep-wrap.vector.json');
  const aesKey = crypto.randomBytes(32);
  const iv = crypto.randomBytes(12);
  const plaintext = JSON.stringify({ invoiceId: 'INV-10', amountCents: 100 });
  const cipher = crypto.createCipheriv('aes-256-gcm', aesKey, iv);
  const data = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]).toString('base64');
  const fullTag = cipher.getAuthTag();
  const encryptedKey = crypto
    .publicEncrypt(
      {
        key: receiver.publicKeyPem,
        padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
        oaepHash: 'sha256',
      },
      aesKey,
    )
    .toString('base64');
  const encryption = (authTag) => ({
    algorithm: 'aes-256-gcm',
    encryptedKey,
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
    type: 'standardEncrypt',
  });

  return {
    item: 10,
    description:
      'BTPS 1.1 item 10 defects that can be expressed as data. The other item-10 defects (server schema, crossed responses, line length, error codes) are server-path behaviour and are tested in the SDK and the e2e journeys.',
    provenance: `${TEST_ONLY} The receiver key is the one in oaep-wrap.vector.json.`,
    gcmTag: {
      receiverKeyVector: 'oaep-wrap.vector.json',
      data,
      plaintext,
      cases: [
        { name: 'full-16-byte-tag-decrypts', encryption: encryption(fullTag), expect: 'accept' },
        {
          name: 'truncated-4-byte-tag-rejected',
          encryption: encryption(fullTag.subarray(0, 4)),
          expect: 'reject',
        },
        {
          name: 'truncated-12-byte-tag-rejected',
          encryption: encryption(fullTag.subarray(0, 12)),
          expect: 'reject',
        },
      ],
    },
    identities: [
      { input: 'alice$saas.example', expect: 'accept' },
      { input: 'alice$saas.example$evil.example', expect: 'reject' },
      { input: 'alice$$saas.example', expect: 'reject' },
      { input: '$saas.example', expect: 'reject' },
      { input: 'alice$', expect: 'reject' },
    ],
  };
}

write('self-held-signature.vector.json', await selfHeldSignature());
write('oaep-mgf1-sha1.negative.vector.json', mgf1Sha1Negative());
write('selectors.vector.json', selectors());
write('sdk-defects.vector.json', sdkDefects());

write('addresses.vectors.json', addresses());
write('documents.vectors.json', documents());
write(
  'signed-artifacts.vector.json',
  signedArtifacts(readVector('kms-signature.vector.json'), readVector('oaep-wrap.vector.json')),
);
write(
  'device-key-proof.vector.json',
  deviceKeyProof(readVector('self-held-signature.vector.json')),
);
write('time-window.vectors.json', timeWindow());
write('versions.vectors.json', versions());
write('documents-1.2.vectors.json', documents12());
write('boundview.vectors.json', boundViewChecks());
write('event-chain.vectors.json', eventChain());
write('sync.vectors.json', sync());
write('responses.vectors.json', responses());
write('trust-permissions.vectors.json', trustPermissions());
write('details.vectors.json', details());
write('trust-renewal.vectors.json', trustRenewal());
// The originator and the guarantor sign with the existing signing keys. The
// wrap key is only encrypted to, so the other signer, a device and the
// operator that delegates it get keys of their own, made here.
const agreementSet = agreements({
  originator: readVector('kms-signature.vector.json'),
  signer: newKeyPair(),
  guarantor: readVector('self-held-signature.vector.json'),
  device: newKeyPair(),
  operator: newKeyPair(),
});
// A test authority, made at generation, signs real RFC 3161 tokens: for timestamped bundles, and,
// since 1.2, beside every cosignature an artifact carries, with the receipt cases for them.
const authority = await testAuthority();
agreementSet.bundles.push(...(await agreementTimestamps(agreementSet, authority)));
await agreementCosignatureTimestamps(agreementSet, authority);
// Key chain bundles: the bank and the guarantor rotate to keys made here, and the
// guarantor's operator, with a key made here too, answers for its chain; so does a
// forger, with a key of its own.
agreementSet.bundles.push(
  ...agreementKeyChains(agreementSet, {
    originator: readVector('kms-signature.vector.json'),
    originatorNext: newKeyPair(),
    guarantor: readVector('self-held-signature.vector.json'),
    guarantorNext: newKeyPair(),
    guarantorOperator: newKeyPair(),
    forger: newKeyPair(),
  }),
);
// Each bundle also expects the keys its verifier names.
agreementSet.bundles = agreementSet.bundles.map(withKeyFacts);
write('agreements.vectors.json', agreementSet);
// An identity's four keys, made here, and a fifth under 2048 bits that every verifier refuses.
const { publicKey: smallPublic, privateKey: smallPrivate } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 1024,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});
write(
  'key-rotation.vectors.json',
  keyRotation([
    newKeyPair(),
    newKeyPair(),
    newKeyPair(),
    newKeyPair(),
    { publicKeyPem: smallPublic, privateKeyPem: smallPrivate },
  ]),
);
write('key-signers.vectors.json', keyRotationSigners());

// The manifest names every vector file with the SHA-256 of its bytes, so a
// copy of the set can be checked whole. Rewritten on every run.
const vectorFiles = fs
  .readdirSync(VECTORS_DIR)
  .filter((f) => f.endsWith('.json') && f !== 'manifest.json' && f !== 'known-failing.json')
  .sort();
const files = Object.fromEntries(
  vectorFiles.map((f) => [
    f,
    crypto
      .createHash('sha256')
      .update(fs.readFileSync(path.join(VECTORS_DIR, f)))
      .digest('hex'),
  ]),
);
fs.writeFileSync(
  path.join(VECTORS_DIR, 'manifest.json'),
  `${JSON.stringify(
    {
      name: 'btps-golden-vectors',
      protocol: 'BTPS 1.2',
      description:
        'Every file of the BTPS 1.2 golden vector set, which covers 1.1 too, with the lowercase hex SHA-256 of its bytes. See test/vectors/README.md.',
      hashAlgorithm: 'sha256',
      files,
    },
    null,
    2,
  )}\n`,
);
console.log(`wrote     manifest.json (${vectorFiles.length} files)`);
