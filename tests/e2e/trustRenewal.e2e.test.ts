/**
 * @license
 * Copyright (c) 2025 Bhupendra Tamang
 * Licensed under the Apache License, Version 2.0
 * https://www.apache.org/licenses/LICENSE-2.0
 */

// Journey (since 1.2): a requester ended a trust on its own side and asks again.
// A bare request on the trust its receiver still holds as active is refused; one
// naming the ended trust (`renews`) is taken once, as a new pending request.

import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { computeTrustId } from '../../src/core/trust/index.js';
import { BTP_ERROR_TRUST_NOT_ALLOWED } from '../../src/core/error/index.js';
import {
  addUser,
  artifactFrom,
  deliver,
  recordTrust,
  startProvider,
  type Provider,
} from './harness.js';

vi.mock('dns/promises', async () => (await import('./zone.js')).dnsModule);

describe('journey: renewing a trust the requester ended', () => {
  let vendorHost: Provider;
  let clientHost: Provider;

  beforeAll(async () => {
    vendorHost = await startProvider('vendor-renew.test');
    clientHost = await startProvider('client-renew.test');
  });

  afterAll(() => {
    vendorHost.stop();
    clientHost.stop();
  });

  it('refuses a bare request, takes one renewal, and refuses it again', async () => {
    const vendor = await addUser(vendorHost, 'billing');
    const client = await addUser(clientHost, 'pay');
    const trustId = computeTrustId(vendor.identity, client.identity);
    await recordTrust(clientHost.trustStore, vendor.identity, client.identity, 'accepted', {
      requestId: 'req-1',
    });
    const request = (id: string, renews?: string) =>
      artifactFrom(
        vendor,
        client.identity,
        'TRUST_REQ',
        {
          id,
          name: 'Vendor Pty Ltd',
          email: 'billing@vendor.test',
          reason: 'Invoices',
          phone: '+61400000000',
        },
        {
          extra: {
            permissions: [{ name: 'send:invoice', required: true }],
            entityType: 'organisation',
            given: [],
            ...(renews && { renews }),
          },
        },
      );

    const bare = await deliver(await request('req-2'));
    expect(bare.response?.status).toMatchObject({
      code: 403,
      error: BTP_ERROR_TRUST_NOT_ALLOWED.code,
    });

    const renewed = await deliver(await request('req-2', 'req-1'));
    expect(renewed.response?.status).toMatchObject({ ok: true, code: 200 });
    expect((await clientHost.trustStore.getById(trustId))?.status).toBe('pending');

    const again = await deliver(await request('req-3', 'req-1'));
    expect(again.response?.status).toMatchObject({ code: 403 });
  });
});
