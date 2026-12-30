/**
 * @license
 * Copyright (c) 2025 Bhupendra Tamang
 * Licensed under the Apache License, Version 2.0
 * https://www.apache.org/licenses/LICENSE-2.0
 */

/*
 * BTPS 1.2: an agreement's answer, as a device sends it: an agreement_event on
 * event.send, which stamps the artifact 1.2.0. Its envelope says nothing about
 * the agreement; the server checks only that the event is self-consistent.
 */

import { describe, expect, it } from 'vitest';
import { generateKeyPairSync } from 'crypto';
import { cosign, cosignatureSha256 } from '../../trust/cosignatures.js';
import { BTPS_FIELD_LIMITS } from '../constants/limits.js';
import { BtpsAgentCommandCallSchema } from '../../../client/libs/schema.js';
import { artifactVersion } from '../constants/index.js';
import { decryptedDocumentProblem } from './helpers.js';
import { BtpTransporterArtifactSchema } from './artifacts/transporterSchema.js';

const SHA = 'a'.repeat(64);
const agreement = { originator: 'loans$bank.example', id: 'AGR-1', contentSha256: SHA };
// Its statement is not in it but outside, as the artifact's cosignature.
const answer = {
  type: 'agreement_event',
  id: '5d6e7f80-9102-4a3b-8c4d-5e6f708192a3',
  occurredAt: '2026-11-02T00:00:00.000Z',
  eventType: 'accepted',
  agreement,
};

const keys = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});
const cosignatureOf = (signer: string) =>
  cosign({
    statement: {
      agreement,
      terms: [SHA],
      signer,
      artifactId: answer.id,
      decision: 'accepted',
      signedAt: '2026-11-02T00:00:00.000Z',
    },
    recipients: [agreement.originator, signer].map((identity) => ({
      identity,
      publicKey: keys.publicKey,
    })),
    by: { pemFiles: keys },
  });
// A token's shape only: what it holds is checked on receipt (cosignatureTimestampsProblem).
const stamp = (cosignatureSha256: string, token = 'MIIB') => ({ cosignatureSha256, token });

describe("an agreement's answer, sent by a device", () => {
  it('goes on event.send, naming the copy it answers', () => {
    const sent = BtpsAgentCommandCallSchema.safeParse({
      actionType: 'event.send',
      to: 'loans$bank.example',
      document: answer,
      options: { relatesTo: 'agreement-copy' },
    });
    expect(sent.success).toBe(true);
  });

  it('stamps its artifact 1.2.0 by its document', () => {
    expect(artifactVersion({ type: 'BTPS_EVENT', document: answer })).toBe('1.2.0');
  });

  it('carries cosignatures as any sender may, its own or those an originator forwards, on event.send only', async () => {
    const own = await cosignatureOf('alice$client.example');
    const forwarded = [own, await cosignatureOf('sam$client.example')];
    const command = (actionType: string, cosignatures: unknown[]) =>
      BtpsAgentCommandCallSchema.safeParse({
        actionType,
        to: 'loans$bank.example',
        document: answer,
        options: {
          relatesTo: 'agreement-copy',
          cosignatures,
          timestamps: cosignatures.map((one) => stamp(cosignatureSha256(one as never))),
        },
      }).success;

    expect(command('event.send', [own])).toBe(true);
    expect(command('event.send', forwarded)).toBe(true);
    expect(command('artifact.send', [own])).toBe(false);
  });

  it('refuses cosignatures without one timestamp token for each', async () => {
    const own = await cosignatureOf('alice$client.example');
    const other = await cosignatureOf('sam$client.example');
    const command = (options: Record<string, unknown>) =>
      BtpsAgentCommandCallSchema.safeParse({
        actionType: 'event.send',
        to: 'loans$bank.example',
        document: answer,
        options: { relatesTo: 'agreement-copy', ...options },
      }).success;
    expect(command({ cosignatures: [own] })).toBe(false);
    expect(
      command({ cosignatures: [own, other], timestamps: [stamp(cosignatureSha256(own))] }),
    ).toBe(false);
  });

  it('carries a timestamp token beside each cosignature, on event.send and beside cosignatures only', async () => {
    const own = await cosignatureOf('alice$client.example');
    const command = (actionType: string, options: Record<string, unknown>) =>
      BtpsAgentCommandCallSchema.safeParse({
        actionType,
        to: 'loans$bank.example',
        document: answer,
        options: { relatesTo: 'agreement-copy', ...options },
      }).success;
    const timestamps = [stamp(cosignatureSha256(own))];
    expect(command('event.send', { cosignatures: [own], timestamps })).toBe(true);
    expect(command('event.send', { timestamps })).toBe(false);
    expect(command('artifact.send', { cosignatures: [own], timestamps })).toBe(false);
  });

  it('stamps an encrypted artifact with cosignatures or timestamps 1.2.0, by its envelope', () => {
    expect(artifactVersion({ type: 'BTPS_EVENT', document: 'ciphertext', cosignatures: [] })).toBe(
      '1.2.0',
    );
    expect(artifactVersion({ type: 'BTPS_EVENT', document: 'ciphertext', timestamps: [] })).toBe(
      '1.2.0',
    );
  });
});

describe("an agreement's event and the artifact carrying it", () => {
  const envelope = {
    version: '1.2.0',
    issuedAt: '2026-11-02T00:00:00.000Z',
    id: answer.id,
    type: 'BTPS_EVENT',
    from: 'alice$client.example',
    to: 'loans$bank.example',
    selector: 'btps1',
    relatesTo: 'agreement-copy',
    signature: { algorithmHash: 'sha256', value: 'AA==', fingerprint: 'AA==' },
    encryption: null,
  };

  it('travels under its own id, between its originator and a signer', () => {
    expect(decryptedDocumentProblem(answer, envelope)).toBeUndefined();
    expect(BtpTransporterArtifactSchema.safeParse({ ...envelope, document: answer }).success).toBe(
      true,
    );
  });

  it('carries timestamps beside its cosignatures only, in a 1.2.0 artifact, each token base64 within its limit', async () => {
    const own = await cosignatureOf('alice$client.example');
    const sha256 = cosignatureSha256(own);
    const artifact = (more: Record<string, unknown>) =>
      BtpTransporterArtifactSchema.safeParse({
        ...envelope,
        document: answer,
        cosignatures: [own],
        ...more,
      });
    const limit = BTPS_FIELD_LIMITS.agreement.timestampTokenChars;
    expect(artifact({ timestamps: [stamp(sha256)] }).success).toBe(true);
    expect(artifact({ timestamps: [stamp(sha256, 'A'.repeat(limit))] }).success).toBe(true);
    // Missing is not a shape problem: it is refused on receipt, with BTP_ERROR_COSIGNATURE_TIMESTAMP.
    expect(artifact({}).success).toBe(true);
    const refused: [Record<string, unknown>, string][] = [
      [{ timestamps: [stamp(sha256, 'A'.repeat(limit + 1))] }, 'token'],
      [{ timestamps: [stamp(sha256, 'not base64!')] }, 'token'],
      [{ timestamps: [stamp(sha256, '')] }, 'token'],
      [{ timestamps: [stamp('A'.repeat(64))] }, 'cosignatureSha256'],
      [{ timestamps: Array.from({ length: 21 }, () => stamp(sha256)) }, 'timestamps'],
      [{ timestamps: [stamp(sha256)], cosignatures: undefined }, 'timestamps'],
      [{ timestamps: [{ ...stamp(sha256), time: 'now' }] }, 'timestamps'],
    ];
    for (const [more, at] of refused) {
      const result = artifact(more);
      expect(result.success).toBe(false);
      expect(result.error?.issues[0]?.path).toContain(at);
    }
    const under11 = BtpTransporterArtifactSchema.safeParse({
      ...envelope,
      version: '1.1.0',
      document: answer,
      cosignatures: [own],
      timestamps: [stamp(sha256)],
    });
    expect(under11.error?.issues.map(({ message }) => message)).toContain(
      'timestamps are only in a 1.2.0 artifact',
    );
  });

  it('is refused, opened or readable, under another id or between two others', () => {
    const elsewhere = { ...envelope, to: 'loans$other.example' };
    expect(decryptedDocumentProblem(answer, { ...envelope, id: 'other' })).toMatch(/id/);
    expect(decryptedDocumentProblem(answer, elsewhere)).toMatch(/originator/);
    expect(BtpTransporterArtifactSchema.safeParse({ ...elsewhere, document: answer }).success).toBe(
      false,
    );
  });
});
