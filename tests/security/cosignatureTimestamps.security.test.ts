/**
 * @license
 * Copyright (c) 2025 Bhupendra Tamang
 * Licensed under the Apache License, Version 2.0
 * https://www.apache.org/licenses/LICENSE-2.0
 */

// Since 1.2 every cosignature travels with its RFC 3161 token, and a receiving
// server checks each on receipt, without decrypting. A sender cannot slip one
// past it: a token reused from another cosignature, one signed by a
// certificate that is no timestamp authority's, one dated ahead of the
// receiver's clock, one tampered with, or one too many are each refused with
// BTP_ERROR_COSIGNATURE_TIMESTAMP, and the answer goes no further.

import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'crypto';
import { cosign, cosignatureSha256 } from '../../src/core/trust/cosignatures.js';
import { BTP_ERROR_COSIGNATURE_TIMESTAMP } from '../../src/core/error/index.js';
import type { BTPCosignature, BTPCosignatureTimestamp } from '../../src/core/trust/types.js';
import {
  addUser,
  artifactFrom,
  deliver,
  recordTrust,
  startProvider,
  type Provider,
  type User,
} from '../e2e/harness.js';
import { startTimestampAuthority } from '../timestampAuthority.js';

vi.mock('dns/promises', async () => (await import('../e2e/zone.js')).dnsModule);

describe('timestamps beside cosignatures, forged or misplaced', () => {
  let signerHost: Provider;
  let bankHost: Provider;
  let alice: User;
  let bank: User;
  let authority: Awaited<ReturnType<typeof startTimestampAuthority>>;
  let tlsServer: Awaited<ReturnType<typeof startTimestampAuthority>>;

  beforeAll(async () => {
    authority = await startTimestampAuthority('Security TSA');
    tlsServer = await startTimestampAuthority('Security TLS Server', { timeStamping: false });
    signerHost = await startProvider('signer.test');
    bankHost = await startProvider('bank.test');
    alice = await addUser(signerHost, 'alice');
    bank = await addUser(bankHost, 'loans');
    await recordTrust(bankHost.trustStore, alice.identity, bank.identity, 'accepted');
  });

  afterAll(() => {
    signerHost.stop();
    bankHost.stop();
  });

  /** Alice's answer to the bank, with `timestampsOf` its cosignature's timestamps, delivered. */
  const answer = async (
    timestampsOf: (cosignature: BTPCosignature) => Promise<BTPCosignatureTimestamp[]>,
  ) => {
    const id = randomUUID();
    const relatesTo = randomUUID();
    bankHost.trustStore.remember({ id: relatesTo, from: alice.identity, to: bank.identity });
    const ref = { originator: bank.identity, id: 'AGR-TS', contentSha256: 'c'.repeat(64) };
    const cosignature = await cosign({
      statement: {
        agreement: ref,
        terms: [],
        signer: alice.identity,
        artifactId: id,
        decision: 'accepted',
        signedAt: new Date().toISOString(),
      },
      recipients: [alice, bank].map((user) => ({
        identity: user.identity,
        publicKey: user.keys.publicKey,
      })),
      by: { selector: alice.selector, pemFiles: alice.keys },
    });
    const event = await artifactFrom(
      alice,
      bank.identity,
      'BTPS_EVENT',
      {
        type: 'agreement_event',
        id,
        occurredAt: new Date().toISOString(),
        eventType: 'accepted',
        agreement: ref,
      },
      {
        extra: {
          id,
          relatesTo,
          cosignatures: [cosignature],
          timestamps: await timestampsOf(cosignature),
        },
      },
    );
    const before = bankHost.inbox.length;
    const { response } = await deliver(event);
    return { status: response?.status, kept: bankHost.inbox.length > before };
  };

  const refused = {
    ok: false,
    code: 400,
    error: BTP_ERROR_COSIGNATURE_TIMESTAMP.code,
  };

  it("takes an answer with its own authority's token", async () => {
    const { status, kept } = await answer((cosignature) => authority.stamp([cosignature]));
    expect(status).toMatchObject({ ok: true, code: 200 });
    expect(kept).toBe(true);
  });

  it("refuses a token reused from another cosignature, under this one's hash", async () => {
    const other = await authority.tokenOver('e'.repeat(64));
    const { status, kept } = await answer(async (cosignature) => [
      { cosignatureSha256: cosignatureSha256(cosignature), token: other },
    ]);
    expect(status).toMatchObject(refused);
    expect(kept).toBe(false);
  });

  it("refuses a token signed by a certificate that is not a timestamp authority's", async () => {
    const { status } = await answer((cosignature) => tlsServer.stamp([cosignature]));
    expect(status).toMatchObject(refused);
  });

  it("refuses a token dated ahead of the receiver's clock and its window", async () => {
    const { status } = await answer((cosignature) =>
      authority.stamp([cosignature], { genTime: new Date(Date.now() + 3_600_000) }),
    );
    expect(status).toMatchObject(refused);
  });

  it('refuses a token changed after it was signed, and a token beside nothing', async () => {
    const tampered = await answer(async (cosignature) => {
      const [stamp] = await authority.stamp([cosignature]);
      const der = Buffer.from(stamp!.token, 'base64');
      der[der.length - 1] ^= 0xff;
      return [{ ...stamp!, token: der.toString('base64') }];
    });
    expect(tampered.status).toMatchObject(refused);

    const extra = await answer(async (cosignature) => [
      ...(await authority.stamp([cosignature])),
      { cosignatureSha256: 'e'.repeat(64), token: await authority.tokenOver('e'.repeat(64)) },
    ]);
    expect(extra.status).toMatchObject(refused);
  });
});
