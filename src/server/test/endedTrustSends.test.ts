/**
 * @license
 * Copyright (c) 2025 Bhupendra Tamang
 * Licensed under the Apache License, Version 2.0
 * https://www.apache.org/licenses/LICENSE-2.0
 */

/*
 * BTPS 1.2: a device's own provider does not send on a trust the user's own
 * record holds as ended (revoked), whatever the receiver still holds.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'events';
import tls from 'tls';
import { BtpsServer } from '../btpsServer.js';
import JsonTrustStore from '@core/trust/storage/JsonTrustStore.js';
import { computeAgentTrustId, computeTrustId, type BTPTrustRecord } from '@core/trust/index.js';
import { getBTPKeyPair } from '@core/crypto/index.js';
import type { ProcessedArtifact } from '../types.js';

const vendor = 'billing$vendor.example';
const client = 'pay$client.example';
const agentId = 'btps_ag_1';

const record = (senderId: string, receiverId: string, overrides: Partial<BTPTrustRecord> = {}) => ({
  id: computeTrustId(senderId, receiverId),
  senderId,
  receiverId,
  status: 'accepted' as const,
  createdAt: '2026-01-01T00:00:00.000Z',
  decidedBy: receiverId,
  decidedAt: '2026-01-01T00:00:00.000Z',
  publicKeyBase64: 'key',
  publicKeyFingerprint: 'fp',
  keyHistory: [],
  privacyType: 'encrypted' as const,
  requestId: 'req-1',
  ...overrides,
});
const device = (action: 'artifact.send' | 'event.send', type: 'BTPS_DOC' | 'BTPS_EVENT') =>
  ({
    type: 'agent',
    respondNow: false,
    artifact: {
      version: '1.2.0',
      id: 'agent-1',
      issuedAt: new Date().toISOString(),
      action,
      agentId,
      to: client,
      signature: { algorithmHash: 'sha256', value: 'v', fingerprint: 'f' },
      encryption: null,
      document: {
        version: '1.2.0',
        id: 'sent-1',
        issuedAt: new Date().toISOString(),
        type,
        from: vendor,
        to: client,
        selector: 'btps1',
        signature: { algorithmHash: 'sha256', value: 'v', fingerprint: 'f' },
        encryption: null,
        document: 'ciphertext',
      },
    },
  }) as unknown as ProcessedArtifact;

describe("a device's send on a trust its user ended", () => {
  let server: BtpsServer;
  let store: JsonTrustStore;
  const deviceRecord = record(agentId, vendor, { id: computeAgentTrustId(agentId, vendor) });
  const holding = (...records: BTPTrustRecord[]) => {
    const byId = new Map(records.map((r) => [r.id, r]));
    store.getById = vi.fn(async (id: string) => byId.get(id));
  };

  beforeEach(() => {
    vi.spyOn(tls, 'createServer').mockReturnValue(new EventEmitter() as unknown as tls.Server);
    store = new JsonTrustStore({ connection: 'unused-trust-store.json' });
    server = new BtpsServer({
      serverIdentity: { identity: 'admin$vendor.example', ...getBTPKeyPair(), selector: 'btps1' },
      trustStore: store,
      tlsOptions: { key: 'unused', cert: 'unused' },
    });
  });

  afterEach(() => vi.restoreAllMocks());

  it("refuses a document on a trust the user's own record holds as revoked", async () => {
    holding(deviceRecord, record(vendor, client, { status: 'revoked' }));
    const result = await server['verifyTrust'](device('artifact.send', 'BTPS_DOC'));
    expect(result.isTrusted).toBe(false);
    expect(result.error?.code).toBe('BTP_ERROR_TRUST_REVOKED');
  });

  it('refuses an event when every trust between the two is ended, and lets one go over a trust still active', async () => {
    holding(deviceRecord, record(vendor, client, { status: 'revoked' }));
    const ended = await server['verifyTrust'](device('event.send', 'BTPS_EVENT'));
    expect(ended.error?.code).toBe('BTP_ERROR_TRUST_REVOKED');

    holding(deviceRecord, record(vendor, client, { status: 'revoked' }), record(client, vendor));
    const active = await server['verifyTrust'](device('event.send', 'BTPS_EVENT'));
    expect(active.isTrusted).toBe(true);
  });

  it('lets a document go on an active trust, as before', async () => {
    holding(deviceRecord, record(vendor, client));
    const result = await server['verifyTrust'](device('artifact.send', 'BTPS_DOC'));
    expect(result.isTrusted).toBe(true);
  });
});
