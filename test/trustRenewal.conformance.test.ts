/**
 * @license
 * Copyright (c) 2025 Bhupendra Tamang
 * Licensed under the Apache License, Version 2.0
 * https://www.apache.org/licenses/LICENSE-2.0
 */

/*
 * BTPS 1.2 conformance: renewing a trust its requester ended on its own side,
 * one rule to a test. Two providers, each a BtpsServer with its own trust store
 * and the platform's own handler, which records a request as pending under its
 * id (`requestId`): the server itself writes nothing. Every artifact is signed
 * with keys made here and goes through the server's whole pipeline: parsing,
 * signature, time window, trust, handlers, answer.
 *
 * - a bare TRUST_REQ on a trust the receiver holds as active is refused,
 *   BTP_ERROR_TRUST_ALREADY_ACTIVE: the shield against repeated asking;
 * - one that renews it (`renews`, the ended trust's request id) is taken once,
 *   flagged `renewsActiveTrust`, and recorded pending under the new id;
 * - its repeat is refused, and so is one naming another id, or a record that
 *   keeps no request id;
 * - a receiver's retryAfterDate still holds;
 * - a pair whose receiver still holds the trust as active recovers: the
 *   renewal is accepted and the trust works again.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'events';
import tls, { type TLSSocket } from 'tls';
import { BtpsServer } from '../src/server/btpsServer.js';
import { AbstractTrustStore } from '@core/trust/storage/AbstractTrustStore.js';
import { computeTrustId, type BTPTrustRecord } from '@core/trust/index.js';
import { getBTPKeyPair, signBtpPayload } from '@core/crypto/index.js';
import { artifactVersion } from '@core/server/constants/index.js';
import type {
  BTPArtifactType,
  BTPServerResponse,
  BTPTransporterArtifact,
} from '@core/server/types.js';
import type { BTPRequestCtx, BTPResponseCtx } from '../src/server/types.js';

vi.mock('dns/promises', () => ({
  resolveTxt: vi.fn(async () => {
    throw Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' });
  }),
}));

const vendor = { identity: 'billing$vendor.example', keys: getBTPKeyPair() };
const client = { identity: 'pay$client.example', keys: getBTPKeyPair() };
type Party = typeof vendor;
const keyOf: Record<string, string> = {
  [vendor.identity]: vendor.keys.publicKey,
  [client.identity]: client.keys.publicKey,
};

/** A platform's trust store, in memory. */
class PlatformTrustStore extends AbstractTrustStore<BTPTrustRecord> {
  private readonly records = new Map<string, BTPTrustRecord>();
  async getById(id: string) {
    const found = this.records.get(id);
    return found && { ...found };
  }
  async create(record: Omit<BTPTrustRecord, 'id'>, id = '') {
    this.records.set(id, { ...record, id });
    return { ...record, id };
  }
  async update(id: string, patch: Partial<BTPTrustRecord>) {
    const updated = { ...this.records.get(id)!, ...patch };
    this.records.set(id, updated);
    return updated;
  }
  async delete(id: string) {
    this.records.delete(id);
  }
  async getAll() {
    return [...this.records.values()];
  }
  async isKnownArtifact() {
    return true;
  }
}

const record = async (
  store: PlatformTrustStore,
  senderId: string,
  receiverId: string,
  status: BTPTrustRecord['status'],
  extra: Partial<BTPTrustRecord> = {},
) => {
  const id = computeTrustId(senderId, receiverId);
  const fields: Omit<BTPTrustRecord, 'id'> = {
    senderId,
    receiverId,
    status,
    createdAt: new Date().toISOString(),
    decidedBy: receiverId,
    decidedAt: '2026-01-01T00:00:00.000Z',
    publicKeyBase64: '',
    publicKeyFingerprint: '',
    keyHistory: [],
    privacyType: 'mixed',
    ...extra,
  };
  if (await store.getById(id)) return store.update(id, fields);
  return store.create(fields, id);
};

/** A provider: a server, its store, and the platform's handler, which records what was renewed. */
const provider = (name: string) => {
  const trustStore = new PlatformTrustStore({ connection: undefined });
  const server = new BtpsServer({
    serverIdentity: { identity: `admin$${name}.example`, ...getBTPKeyPair(), selector: 'btps1' },
    trustStore,
    tlsOptions: { key: 'unused', cert: 'unused' },
    keyResolver: { resolvePublicKey: async (identity: string) => keyOf[identity] },
  });
  const renewals: string[] = [];
  server.onIncomingArtifact('Transporter', async (artifact, _boundView, arrival) => {
    if (arrival?.renewsActiveTrust) renewals.push(artifact.id);
    if (artifact.type === 'TRUST_REQ') {
      // A new request, a renewal too: pending, under the new request's id.
      const doc = artifact.document as { id: string };
      await record(trustStore, artifact.from, artifact.to, 'pending', { requestId: doc.id });
    }
    if (artifact.type === 'TRUST_RES') {
      const { decision } = artifact.document as { decision: BTPTrustRecord['status'] };
      await trustStore.update(computeTrustId(artifact.to, artifact.from), { status: decision });
    }
  });
  return { server, trustStore, renewals };
};

let sequence = 0;
const signed = (
  from: Party,
  to: Party,
  type: BTPArtifactType,
  document: unknown,
  extra: Record<string, unknown> = {},
): BTPTransporterArtifact => {
  const unsigned = {
    version: artifactVersion({ type, document, ...extra }),
    id: `artifact-${++sequence}`,
    issuedAt: new Date().toISOString(),
    type,
    from: from.identity,
    to: to.identity,
    selector: 'btps1',
    encryption: null,
    document,
    ...extra,
  };
  return { ...unsigned, signature: signBtpPayload(unsigned, from.keys) } as BTPTransporterArtifact;
};

/** The server's whole pipeline for one line: what it answers, and the exact reason it keeps. */
const send = async (to: ReturnType<typeof provider>, artifact: BTPTransporterArtifact) => {
  const written: string[] = [];
  const socket = {
    destroyed: false,
    writableEnded: false,
    writable: true,
    write: vi.fn((line: string) => written.push(line) > 0),
    destroy: vi.fn(),
    end: vi.fn(),
  } as unknown as TLSSocket;
  const parsed = to.server['_parseAndValidateArtifact'](JSON.stringify(artifact));
  if (parsed.error || !parsed.data)
    return { refused: parsed.error, answer: undefined, reason: undefined };
  const ctx = {
    socket,
    startTime: new Date().toISOString(),
    remoteAddress: '127.0.0.1',
    data: parsed.data,
  };
  const reqCtx = { ...ctx } as unknown as BTPRequestCtx<'before', 'signatureVerification'>;
  const resCtx = {
    ...ctx,
    reqId: artifact.id,
    responseSent: false,
    sendRes: () => {},
    sendError: () => {},
  } as unknown as BTPResponseCtx<'before', 'signatureVerification'>;
  await to.server['executeRequestPipeline'](reqCtx, resCtx);
  const answer = JSON.parse(written[0] ?? 'null') as BTPServerResponse;
  return { refused: undefined, answer, reason: reqCtx.error?.code };
};

const trustRequest = (id: string) => ({
  id,
  name: 'Vendor Pty Ltd',
  email: 'billing@vendor.example',
  reason: 'Invoices',
  phone: '+61400000000',
});
/** A request that renews the trust its sender ended, naming that trust's request id: a 1.2.0 request. */
const renewal = (id: string, renews: string) =>
  signed(vendor, client, 'TRUST_REQ', trustRequest(id), {
    permissions: [{ name: 'send:invoice', required: true }],
    entityType: 'organisation',
    renews,
  });
const invoice = {
  type: 'invoice',
  title: 'December',
  id: 'INV-1',
  issuedAt: new Date().toISOString(),
  totalAmount: { amount: 1000, currency: 'AUD' },
  lineItems: { columns: ['Item', 'Amount'], rows: [{ Item: 'Work', Amount: 1000 }] },
};

describe('conformance: renewing a trust its requester ended', () => {
  // The vendor asked; the client accepted. Each side keeps the trust as id(vendor → client).
  let vendorSide: ReturnType<typeof provider>;
  let clientSide: ReturnType<typeof provider>;
  const trustId = computeTrustId(vendor.identity, client.identity);

  beforeEach(async () => {
    vi.spyOn(tls, 'createServer').mockReturnValue(new EventEmitter() as unknown as tls.Server);
    vendorSide = provider('vendor');
    clientSide = provider('client');
    for (const side of [vendorSide, clientSide]) {
      await record(side.trustStore, vendor.identity, client.identity, 'accepted', {
        requestId: 'req-1',
      });
    }
  });

  afterEach(() => vi.restoreAllMocks());

  it('refuses a bare TRUST_REQ on a trust the receiver holds as active: BTP_ERROR_TRUST_ALREADY_ACTIVE', async () => {
    const { answer, reason } = await send(
      clientSide,
      signed(vendor, client, 'TRUST_REQ', trustRequest('req-2')),
    );

    expect(answer?.status.ok).toBe(false);
    expect(reason).toBe('BTP_ERROR_TRUST_ALREADY_ACTIVE');
    expect((await clientSide.trustStore.getById(trustId))?.status).toBe('accepted');
  });

  it('takes a renewal naming the active trust once: pending under the new request, flagged to the handler', async () => {
    const request = renewal('req-2', 'req-1');
    const { answer, reason } = await send(clientSide, request);

    expect(answer?.status).toMatchObject({ ok: true, code: 200 });
    expect(reason).toBeUndefined();
    expect(clientSide.renewals).toEqual([request.id]);
    expect(await clientSide.trustStore.getById(trustId)).toMatchObject({
      status: 'pending',
      requestId: 'req-2',
    });
  });

  it('refuses its repeat: the old request id no longer matches', async () => {
    await send(clientSide, renewal('req-2', 'req-1'));

    const again = await send(clientSide, renewal('req-3', 'req-1'));

    expect(again.answer?.status.ok).toBe(false);
    expect(again.reason).toBe('BTP_ERROR_TRUST_NOT_ALLOWED');
    expect(clientSide.renewals).toHaveLength(1);
    expect((await clientSide.trustStore.getById(trustId))?.requestId).toBe('req-2');
  });

  it('refuses a renewal naming another request id', async () => {
    const { answer } = await send(clientSide, renewal('req-2', 'req-0'));

    expect(answer?.status.ok).toBe(false);
    expect((await clientSide.trustStore.getById(trustId))?.status).toBe('accepted');
    expect(clientSide.renewals).toEqual([]);
  });

  it('refuses a renewal of a record that keeps no request id: that pair waits for expiry', async () => {
    await clientSide.trustStore.update(trustId, { requestId: undefined });

    const { answer } = await send(clientSide, renewal('req-2', 'req-1'));

    expect(answer?.status.ok).toBe(false);
  });

  it("still honours a receiver's retryAfterDate on a renewal", async () => {
    await clientSide.trustStore.update(trustId, {
      retryAfterDate: new Date(Date.now() + 86_400_000).toISOString(),
    });

    const { answer } = await send(clientSide, renewal('req-2', 'req-1'));

    expect(answer?.status.ok).toBe(false);
  });

  it('recovers a pair whose receiver still holds the trust: renewed, accepted, and the trust works', async () => {
    // The vendor ended the trust on its own side; the client's provider was never told.
    await vendorSide.trustStore.update(trustId, { status: 'revoked' });
    expect(
      (await send(clientSide, signed(vendor, client, 'TRUST_REQ', trustRequest('req-2')))).answer
        ?.status.ok,
    ).toBe(false);

    // The vendor asks again, naming the trust it ended; its own side records the request as pending.
    await record(vendorSide.trustStore, vendor.identity, client.identity, 'pending', {
      requestId: 'req-2',
    });
    expect((await send(clientSide, renewal('req-2', 'req-1'))).answer?.status.ok).toBe(true);
    expect(await clientSide.trustStore.getById(trustId)).toMatchObject({
      status: 'pending',
      requestId: 'req-2',
    });

    // The client accepts: its own record, then its answer to the vendor.
    await clientSide.trustStore.update(trustId, {
      status: 'accepted',
      decidedAt: new Date().toISOString(),
    });
    const accepted = signed(client, vendor, 'TRUST_RES', {
      id: 'req-2',
      decision: 'accepted',
      decidedAt: new Date().toISOString(),
      decidedBy: 'Client',
    });
    expect((await send(vendorSide, accepted)).answer?.status.ok).toBe(true);
    expect((await vendorSide.trustStore.getById(trustId))?.status).toBe('accepted');

    // The trust works again.
    expect(
      (await send(clientSide, signed(vendor, client, 'BTPS_DOC', invoice))).answer?.status.ok,
    ).toBe(true);
  });
});
