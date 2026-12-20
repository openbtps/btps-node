/**
 * @license
 * Copyright (c) 2025 Bhupendra Tamang
 * Licensed under the Apache License, Version 2.0
 * https://www.apache.org/licenses/LICENSE-2.0
 */

/*
 * BTPS 1.2: a device asks again for a trust its user ended, naming it
 * (`renews`, that trust's request id) on the request's envelope.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { generateKeyPairSync } from 'crypto';
import { BtpsAgent } from './btpsAgent.js';
import { BtpsClient } from './btpsClient.js';

const receiverSpeaks = (version: string) =>
  vi
    .spyOn(BtpsClient.prototype, 'getServerVersion')
    .mockResolvedValue({ version, error: undefined });
beforeEach(() => {
  vi.restoreAllMocks();
  receiverSpeaks('1.2.0');
});

const keys = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});
const agent = () => {
  const device = new BtpsAgent({
    agent: { id: 'btps_ag_1', identityKey: keys.privateKey, identityCert: keys.publicKey },
    btpIdentity: 'billing$vendor.example',
    host: 'btps.vendor.example',
  });
  vi.spyOn(device, 'resolveBtpsHostDnsTxt').mockResolvedValue({
    hostname: 'localhost',
    port: 3443,
    selector: 'btps1',
    version: '1.2.0',
  });
  return device;
};
describe("a device's trust.request that renews the trust its user ended", () => {
  it('names that trust on the envelope, signed, stamped 1.2.0', async () => {
    const { payload, error } = await agent()['buildTransportArtifact']({
      actionType: 'trust.request',
      to: 'pay$client.example',
      document: {
        id: 'req-2',
        name: 'Acme Pty Ltd',
        email: 'billing@acme.example',
        reason: 'To send you invoices',
        phone: '+61 400 000 000',
      },
      options: {
        signature: { algorithmHash: 'sha256' },
        permissions: [{ name: 'send:invoice', required: true }],
        entityType: 'organisation',
        renews: 'req-1',
      },
    });
    expect(error).toBeUndefined();
    expect(payload).toMatchObject({ type: 'TRUST_REQ', version: '1.2.0', renews: 'req-1' });
  });

  it('leaves renews out for a 1.1 receiver, which refuses the request as already trusted', async () => {
    receiverSpeaks('1.1.0');
    const built = await agent()['buildTransportArtifact']({
      actionType: 'trust.request',
      to: 'pay$client.example',
      document: {
        id: 'req-2',
        name: 'Acme Pty Ltd',
        email: 'billing@acme.example',
        reason: 'To send you invoices',
        phone: '+61 400 000 000',
      },
      options: {
        signature: { algorithmHash: 'sha256' },
        permissions: [{ name: 'send:invoice', required: true }],
        entityType: 'organisation',
        renews: 'req-1',
      },
    });
    expect(built.payload).not.toHaveProperty('renews');
    expect(built.shaped?.leftOut).toContain('renews');
  });
});
