/**
 * @license
 * Copyright (c) 2025 Bhupendra Tamang
 * Licensed under the Apache License, Version 2.0
 * https://www.apache.org/licenses/LICENSE-2.0
 */

/*
 * BTPS 1.2: RFC 3161 timestamps on an agreement's statements. A test
 * authority, made here with a self-signed certificate, signs real tokens.
 */

import { describe, expect, it } from 'vitest';
import * as asn1js from 'asn1js';
import * as pkijs from 'pkijs';
import { cosignatureSha256 } from './cosignatures.js';
import {
  cosignatureTimestampsProblem,
  statementTimestampProblem,
  timestampFacts,
  timestampRequest,
  timestampTokenOf,
} from './timestamps.js';
import type { BTPCosignature } from './types.js';
import { startTimestampAuthority } from '../../../tests/timestampAuthority.js';

// What a timestamp is over is a cosignature's hash: its shape here need only be one, not a signed one.
const record: BTPCosignature = {
  ref: { originator: 'loans$bank.example', id: 'AGR-1', contentSha256: 'a'.repeat(64) },
  signer: 'alice$client.example',
  selector: 'btps1',
  artifactId: '00000000-0000-4000-8000-000000000001',
  statementSha256: 'b'.repeat(64),
  recipients: [],
  encryption: { algorithm: 'aes-256-gcm', iv: 'AA==', authTag: 'AA==' },
  ciphertext: 'AA==',
  signature: { algorithmHash: 'sha256', value: 'AA==', fingerprint: 'AA==' },
};
const GEN_TIME = new Date('2026-11-02T00:05:00.000Z');

const subtle = globalThis.crypto.subtle;
const keyPair = () =>
  subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify'],
  );
const nameOf = (cn: string) => [
  new pkijs.AttributeTypeAndValue({ type: '2.5.4.3', value: new asn1js.Utf8String({ value: cn }) }),
];
const pemOf = (certificate: pkijs.Certificate) =>
  `-----BEGIN CERTIFICATE-----\n${Buffer.from(certificate.toSchema().toBER()).toString('base64')}\n-----END CERTIFICATE-----`;

/** A certificate for `subject`, issued and signed by `issuer` (itself, for a root). */
const certify = async (
  subject: { cn: string; keys: CryptoKeyPair },
  issuer: { cn: string; keys: CryptoKeyPair },
  serial: number,
  extensions: pkijs.Extension[],
) => {
  const certificate = new pkijs.Certificate();
  certificate.version = 2;
  certificate.serialNumber = new asn1js.Integer({ value: serial });
  certificate.issuer.typesAndValues = nameOf(issuer.cn);
  certificate.subject.typesAndValues = nameOf(subject.cn);
  certificate.notBefore.value = new Date('2026-01-01T00:00:00.000Z');
  certificate.notAfter.value = new Date('2036-01-01T00:00:00.000Z');
  certificate.extensions = extensions;
  await certificate.subjectPublicKeyInfo.importKey(subject.keys.publicKey);
  await certificate.sign(issuer.keys.privateKey, 'SHA-256');
  return certificate;
};

/**
 * A test authority, as one is run: a root CA, and the authority's own
 * certificate it issues, for time stamping only. Their PEMs, and a way to
 * answer a request. `usage` gives that certificate another extended key
 * usage instead, or none (`null`), as a certificate not for time stamping has.
 */
const authority = async (
  name: string,
  usage: { purposes: string[]; critical: boolean } | null = {
    purposes: ['1.3.6.1.5.5.7.3.8'],
    critical: true,
  },
) => {
  const ca = { cn: `${name} Root`, keys: await keyPair() };
  const tsa = { cn: name, keys: await keyPair() };
  const basicConstraints = new pkijs.BasicConstraints({ cA: true });
  const root = await certify(ca, ca, 1, [
    new pkijs.Extension({
      extnID: '2.5.29.19',
      critical: true,
      extnValue: basicConstraints.toSchema().toBER(false),
      parsedValue: basicConstraints,
    }),
  ]);
  // Extended key usage: by default timeStamping, critical, as RFC 3161 requires of an authority.
  const keyUsage = usage && new pkijs.ExtKeyUsage({ keyPurposes: usage.purposes });
  const certificate = await certify(
    tsa,
    ca,
    7,
    usage && keyUsage
      ? [
          new pkijs.Extension({
            extnID: '2.5.29.37',
            critical: usage.critical,
            extnValue: keyUsage.toSchema().toBER(false),
            parsedValue: keyUsage,
          }),
        ]
      : [],
  );
  const keys = tsa.keys;
  const pem = pemOf(certificate);
  const rootPem = pemOf(root);

  /** A TimeStampResp granting a token over `sha256Hex`, as an authority answers. */
  const respond = async (sha256Hex: string): Promise<Uint8Array> => {
    const tstInfo = new pkijs.TSTInfo({
      version: 1,
      policy: '1.3.6.1.4.1.99999.1',
      messageImprint: new pkijs.MessageImprint({
        hashAlgorithm: new pkijs.AlgorithmIdentifier({ algorithmId: '2.16.840.1.101.3.4.2.1' }),
        hashedMessage: new asn1js.OctetString({ valueHex: Buffer.from(sha256Hex, 'hex') }),
      }),
      serialNumber: new asn1js.Integer({ value: 1 }),
      genTime: GEN_TIME,
    });
    const eContent = tstInfo.toSchema().toBER();
    const digest = await subtle.digest('SHA-256', eContent);
    const signedData = new pkijs.SignedData({
      version: 3,
      encapContentInfo: new pkijs.EncapsulatedContentInfo({
        eContentType: '1.2.840.113549.1.9.16.1.4',
        eContent: new asn1js.OctetString({ valueHex: eContent }),
      }),
      signerInfos: [
        new pkijs.SignerInfo({
          version: 1,
          sid: new pkijs.IssuerAndSerialNumber({
            issuer: certificate.issuer,
            serialNumber: certificate.serialNumber,
          }),
          signedAttrs: new pkijs.SignedAndUnsignedAttributes({
            type: 0,
            attributes: [
              new pkijs.Attribute({
                type: '1.2.840.113549.1.9.3',
                values: [new asn1js.ObjectIdentifier({ value: '1.2.840.113549.1.9.16.1.4' })],
              }),
              new pkijs.Attribute({
                type: '1.2.840.113549.1.9.4',
                values: [new asn1js.OctetString({ valueHex: digest })],
              }),
            ],
          }),
        }),
      ],
      certificates: [certificate],
    });
    await signedData.sign(keys.privateKey, 0, 'SHA-256');
    const token = new pkijs.ContentInfo({
      contentType: '1.2.840.113549.1.7.2',
      content: signedData.toSchema(true),
    });
    const response = new pkijs.TimeStampResp({
      status: new pkijs.PKIStatusInfo({ status: 0 }),
      timeStampToken: token,
    });
    return new Uint8Array(response.toSchema().toBER());
  };
  return { pem, rootPem, respond };
};

describe('a trusted timestamp on a statement', () => {
  it('is asked for by the SHA-256 of the cosignature only', async () => {
    const der = await timestampRequest(record, { nonce: 42 });
    const request = pkijs.TimeStampReq.fromBER(der);
    expect(request.certReq).toBe(true);
    expect(Buffer.from(request.messageImprint.hashedMessage.getValue()).toString('hex')).toBe(
      cosignatureSha256(record),
    );
  });

  it('checks: over this statement, signed, at its time, trusted when its root is given', async () => {
    const tsa = await authority('Test TSA');
    const token = await timestampTokenOf(await tsa.respond(cosignatureSha256(record)));
    const sha256 = cosignatureSha256(record);

    expect(await timestampFacts(token, sha256)).toEqual({
      imprintMatches: true,
      signatureValid: true,
      time: GEN_TIME.toISOString(),
      authority: 'CN=Test TSA',
      timestampingKeyUsage: true,
    });
    const trustedBy = async (pem: string) =>
      (await timestampFacts(token, sha256, { trustedRoots: [pem] })).trusted;
    expect(await trustedBy(tsa.rootPem)).toBe(true);
    // A platform may pin the authority's own certificate instead of its root.
    expect(await trustedBy(tsa.pem)).toBe(true);
  });

  it("is not trusted under another root, and is not this statement's when its imprint differs", async () => {
    const tsa = await authority('Test TSA');
    const other = await authority('Other TSA');
    const token = await timestampTokenOf(await tsa.respond('b'.repeat(64)));
    const facts = await timestampFacts(token, cosignatureSha256(record), {
      trustedRoots: [other.rootPem],
    });
    expect(facts).toMatchObject({ imprintMatches: false, signatureValid: true, trusted: false });
  });

  it('is not trusted when signed by a certificate under the root that is not for time stamping', async () => {
    const sha256 = cosignatureSha256(record);
    // A TLS server's certificate, an authority's with another usage beside, one not critical, and one with none.
    for (const usage of [
      { purposes: ['1.3.6.1.5.5.7.3.1'], critical: false },
      { purposes: ['1.3.6.1.5.5.7.3.8', '1.3.6.1.5.5.7.3.1'], critical: true },
      { purposes: ['1.3.6.1.5.5.7.3.8'], critical: false },
      null,
    ]) {
      const notAuthority = await authority('Test Server', usage);
      const token = await timestampTokenOf(await notAuthority.respond(sha256));
      for (const pem of [notAuthority.rootPem, notAuthority.pem]) {
        expect(await timestampFacts(token, sha256, { trustedRoots: [pem] })).toMatchObject({
          imprintMatches: true,
          signatureValid: true,
          timestampingKeyUsage: false,
          trusted: false,
        });
      }
    }
  });

  it('is unreadable, never an error, when the token is not one', async () => {
    expect(await timestampFacts('AAAA', cosignatureSha256(record))).toEqual({
      imprintMatches: false,
      signatureValid: false,
    });
  });

  it('is refused from a reply that grants none', async () => {
    const refusal = new pkijs.TimeStampResp({ status: new pkijs.PKIStatusInfo({ status: 2 }) });
    await expect(
      timestampTokenOf(new Uint8Array(refusal.toSchema().toBER())),
    ).rejects.toMatchObject({
      code: 'BTP_ERROR_VALIDATION',
    });
  });
});

describe('the timestamps beside cosignatures, as every server checks them on receipt', () => {
  const other: BTPCosignature = { ...record, signer: 'sam$guarantor.example' };
  const tsa = startTimestampAuthority('Receipt Test TSA');
  const now = Date.parse('2026-12-30T00:00:00.000Z');
  const stamped = async (cosignatures: BTPCosignature[], genTime = new Date(now)) => ({
    cosignatures,
    timestamps: await (await tsa).stamp(cosignatures, { genTime }),
  });

  it('takes one token per cosignature, by its SHA-256, and nothing without cosignatures', async () => {
    expect(
      await cosignatureTimestampsProblem(await stamped([record, other]), { now }),
    ).toBeUndefined();
    expect(await cosignatureTimestampsProblem({}, { now })).toBeUndefined();
  });

  it('refuses a missing, a second, an extra or a stray token', async () => {
    const both = await stamped([record, other]);
    const [first, second] = both.timestamps;
    const cases: [Parameters<typeof cosignatureTimestampsProblem>[0], string][] = [
      [{ cosignatures: [record] }, 'each cosignature carries its timestamp'],
      [
        { cosignatures: [record, other], timestamps: [first!] },
        "a cosignature's timestamp is missing",
      ],
      [{ cosignatures: [record], timestamps: [first!, first!] }, 'a cosignature has one timestamp'],
      [
        { cosignatures: [record], timestamps: [first!, second!] },
        'a timestamp is for a cosignature the artifact carries',
      ],
      [{ timestamps: [first!] }, 'timestamps are only beside cosignatures'],
    ];
    for (const [artifact, problem] of cases) {
      expect(await cosignatureTimestampsProblem(artifact, { now })).toBe(problem);
    }
  });

  it("refuses a token over another cosignature, not signed by its certificate, or not an authority's", async () => {
    const authority = await tsa;
    const sha256 = cosignatureSha256(record);
    const overOther = await authority.tokenOver(cosignatureSha256(other));
    expect(
      await cosignatureTimestampsProblem(
        { cosignatures: [record], timestamps: [{ cosignatureSha256: sha256, token: overOther }] },
        { now },
      ),
    ).toBe("a timestamp is over its cosignature's SHA-256");
    // Its signature's last byte changed: still a token, no longer signed by its certificate.
    const der = Buffer.from(await authority.tokenOver(sha256), 'base64');
    der[der.length - 1] ^= 0xff;
    expect(
      await cosignatureTimestampsProblem(
        {
          cosignatures: [record],
          timestamps: [{ cosignatureSha256: sha256, token: der.toString('base64') }],
        },
        { now },
      ),
    ).toBe('a timestamp is signed by the certificate it carries');
    const server = await startTimestampAuthority('Receipt Test Server', { timeStamping: false });
    expect(
      await cosignatureTimestampsProblem(
        { cosignatures: [record], timestamps: await server.stamp([record]) },
        { now: Date.now() },
      ),
    ).toBe("a timestamp is signed by a timestamp authority's certificate (RFC 3161 §2.3)");
    expect(
      await cosignatureTimestampsProblem(
        { cosignatures: [record], timestamps: [{ cosignatureSha256: sha256, token: 'AAAA' }] },
        { now },
      ),
    ).toBe("a timestamp is over its cosignature's SHA-256");
  });

  it("refuses a token dated after the receiver's clock and its time window, and takes one within it", async () => {
    const window = 300_000;
    const late = "a timestamp's time is no later than the receiver's clock and its time window";
    expect(
      await cosignatureTimestampsProblem(await stamped([record], new Date(now + window + 1_000)), {
        now,
      }),
    ).toBe(late);
    expect(
      await cosignatureTimestampsProblem(await stamped([record], new Date(now + window)), { now }),
    ).toBeUndefined();
    // A server's own window, when it sets one.
    expect(
      await cosignatureTimestampsProblem(await stamped([record], new Date(now + 120_000)), {
        now,
        maxSkewSeconds: 60,
      }),
    ).toBe(late);
    // Without `now`, the receiver's clock.
    expect(
      await cosignatureTimestampsProblem(await stamped([record], new Date(Date.now()))),
    ).toBeUndefined();
  });
});

describe('the timestamp beside an opened cosignature, against its statement', () => {
  const tsa = startTimestampAuthority('Opening Test TSA');
  const signedAt = '2026-12-02T10:00:00.000Z';
  const stampAt = async (offsetMs: number) =>
    (await tsa).stamp([record], { genTime: new Date(Date.parse(signedAt) + offsetMs) });

  it('takes a token dated after its statement was signed, or no earlier than the time window before', async () => {
    expect(
      await statementTimestampProblem(record, { signedAt }, await stampAt(60_000)),
    ).toBeUndefined();
    expect(
      await statementTimestampProblem(record, { signedAt }, await stampAt(-300_000)),
    ).toBeUndefined();
  });

  it('refuses one dated earlier, one missing, and one that cannot be read', async () => {
    const early =
      "a timestamp's time is no earlier than its statement's signedAt, less the time window";
    expect(await statementTimestampProblem(record, { signedAt }, await stampAt(-301_000))).toBe(
      early,
    );
    expect(
      await statementTimestampProblem(record, { signedAt }, await stampAt(-120_000), {
        maxSkewSeconds: 60,
      }),
    ).toBe(early);
    expect(await statementTimestampProblem(record, { signedAt }, undefined)).toBe(
      "a cosignature's timestamp is missing",
    );
    expect(
      await statementTimestampProblem(record, { signedAt }, [
        { cosignatureSha256: cosignatureSha256(record), token: 'AAAA' },
      ]),
    ).toBe(early);
  });
});
