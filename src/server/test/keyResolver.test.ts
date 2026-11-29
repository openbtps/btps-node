/**
 * @license
 * Copyright (c) 2025 Bhupendra Tamang
 * Licensed under the Apache License, Version 2.0
 * https://www.apache.org/licenses/LICENSE-2.0
 */

/*
 * BTPS 1.2: one `keyResolver` option finds every key, so a provider can put
 * its own cache in front of it. It is asked for a key and what the key is for:
 * `verify` (a signature key) or `encrypt` (a receiver's key). Without it, each
 * lookup is today's: a signature key from DNS only, a receiver's key from DNS
 * and then the receiver's host.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveTxt } from 'dns/promises';
import { EventEmitter } from 'events';
import { generateKeyPairSync } from 'crypto';
import tls from 'tls';
import { BtpsServer } from '../btpsServer.js';
import { BtpsClient } from '../../client/btpsClient.js';
import JsonTrustStore from '@core/trust/storage/JsonTrustStore.js';
import { signBtpPayload } from '@core/crypto/index.js';
import { signEncrypt, type ReceiverKeyLookup } from '@core/crypto/signEncrypt.js';
import { createDefaultKeyResolver } from '@core/crypto/keyResolver.js';
import { BtpsDelegator } from '@core/delegation/BtpsDelegator.js';
import { pemToBase64 } from '@core/utils/index.js';
import type { BtpsServerOptions } from '../types.js';
import type { BTPInvoiceDoc, BTPServerResponse, BTPTransporterArtifact } from '../index.js';

vi.mock('dns/promises', () => ({ resolveTxt: vi.fn() }));
const dns = vi.mocked(resolveTxt);

const keyPair = () =>
  generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
const sender = keyPair();
const receiver = keyPair();
const issuedAt = new Date().toISOString();
const invoice: BTPInvoiceDoc = {
  type: 'invoice',
  title: 'October',
  id: 'INV-1',
  issuedAt,
  totalAmount: { amount: 150000, currency: 'AUD' },
  lineItems: { columns: ['Item', 'Amount'], rows: [{ Item: 'Website build', Amount: 150000 }] },
};

const signedArtifact = (): BTPTransporterArtifact => {
  const unsigned: Omit<BTPTransporterArtifact, 'signature'> = {
    version: '1.1.0',
    id: 'artifact-1',
    issuedAt,
    type: 'BTPS_DOC',
    from: 'alice$vendor.example',
    to: 'pay$client.example',
    selector: 'btps1',
    document: invoice,
    encryption: null,
  };
  return { ...unsigned, signature: signBtpPayload(unsigned, sender) };
};

const resolverReturning = (publicKey: string) => ({
  resolvePublicKey: vi.fn(async (_identity: string, _selector: string, _use: string) => publicKey),
});

const notFound = () => Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' });

describe('finding keys', () => {
  beforeEach(() => {
    vi.spyOn(tls, 'createServer').mockReturnValue(new EventEmitter() as unknown as tls.Server);
    dns.mockReset();
    dns.mockRejectedValue(notFound());
  });

  afterEach(() => vi.restoreAllMocks());

  const serverWith = (more: object = {}) => {
    const options: BtpsServerOptions = {
      serverIdentity: { identity: 'host$client.example', publicKey: 'pub', privateKey: 'priv', selector: 'btps1' },
      trustStore: new JsonTrustStore({ connection: 'unused-trust-store.json' }),
      tlsOptions: { key: 'test-key', cert: 'test-cert' },
      ...more,
    };
    return new BtpsServer(options);
  };

  it("a server finds a sender key in DNS, then, when DNS has none, asks the sender's host as itself", async () => {
    const resolveIdentity = vi
      .spyOn(BtpsClient.prototype, 'resolveIdentity')
      .mockResolvedValue({
        response: { publicKey: sender.publicKey, selector: 'btps1' },
      } as Awaited<ReturnType<BtpsClient['resolveIdentity']>>);
    const { isValid } = await serverWith()['verifySignature']({
      type: 'transporter',
      artifact: signedArtifact(),
    });

    expect(dns).toHaveBeenCalledWith('btps1._btps.identity.alice.vendor.example');
    expect(resolveIdentity).toHaveBeenCalledWith('alice$vendor.example', 'host$client.example', undefined, 'btps1');
    expect(isValid).toBe(true);
  });

  it("a server asks its keyResolver for the sender's signature key", async () => {
    const keyResolver = resolverReturning(sender.publicKey);
    const { isValid } = await serverWith({ keyResolver })['verifySignature']({
      type: 'transporter',
      artifact: signedArtifact(),
    });

    expect(keyResolver.resolvePublicKey).toHaveBeenCalledWith(
      'alice$vendor.example',
      'btps1',
      'verify',
    );
    expect(isValid).toBe(true);
    // No key from DNS: only, since 1.2, the sender's host record, to ask its host for a key chain.
    for (const [name] of dns.mock.calls) expect(name).toMatch(/^_btps\.host\./);
  });

  it("a client asks its keyResolver for the key of a server's signed answer", async () => {
    const keyResolver = resolverReturning(sender.publicKey);
    const options = { to: 'alice$vendor.example', keyResolver };
    const client = new BtpsClient(options);
    const unsigned: Omit<BTPServerResponse, 'signature'> = {
      version: '1.1.0',
      id: 'answer-1',
      issuedAt,
      type: 'btps_response',
      status: { ok: true, code: 200 },
      signedBy: 'server$vendor.example',
      selector: 'server1',
    };
    const { isValid } = await client['verifyServerMessage']({
      ...unsigned,
      signature: signBtpPayload(unsigned, sender),
    });
    client.destroy();

    expect(keyResolver.resolvePublicKey).toHaveBeenCalledWith(
      'server$vendor.example',
      'server1',
      'verify',
    );
    expect(isValid).toBe(true);
  });

  it("signEncrypt asks the keyResolver for the receiver's encryption key", async () => {
    // The receiver's host record is DNS's alone: it names the selector to ask for.
    dns.mockImplementation(async (name: string) => {
      if (name === '_btps.host.client.example')
        return [['v=1.1.0; u=btps.client.example; s=btps1']];
      throw notFound();
    });
    const keyResolver = resolverReturning(receiver.publicKey);
    const withResolver = { btpMtsOptions: {}, keyResolver };
    const lookup: ReceiverKeyLookup = withResolver;
    const { payload, error } = await signEncrypt(
      'pay$client.example',
      { accountName: 'alice', domainName: 'vendor.example', pemFiles: sender },
      {
        version: '1.1.0',
        type: 'BTPS_DOC',
        from: 'alice$vendor.example',
        to: 'pay$client.example',
        selector: 'btps1',
        document: invoice,
      },
      {
        signature: { algorithmHash: 'sha256' },
        encryption: { algorithm: 'aes-256-gcm', mode: 'standardEncrypt' },
      },
      lookup,
    );

    expect(error).toBeUndefined();
    expect(keyResolver.resolvePublicKey).toHaveBeenCalledWith(
      'pay$client.example',
      'btps1',
      'encrypt',
    );
    expect(payload?.encryption).not.toBeNull();
  });

  it("a client asks its keyResolver for a receiver's key before any key record, then answers with it", async () => {
    dns.mockImplementation(async (name: string) => {
      if (name === '_btps.host.client.example')
        return [['v=1.1.0; u=btps.client.example; s=btps1']];
      throw notFound();
    });
    const keyResolver = resolverReturning(receiver.publicKey);
    const client = new BtpsClient({ to: 'pay$client.example', keyResolver });

    const { response } = await client.resolveIdentity('pay$client.example', 'alice$vendor.example');
    client.destroy();

    expect(keyResolver.resolvePublicKey).toHaveBeenCalledWith(
      'pay$client.example',
      'btps1',
      'encrypt',
    );
    expect(response?.publicKey).toBe(receiver.publicKey);
    expect(dns).not.toHaveBeenCalledWith('btps1._btps.identity.pay.client.example');
  });

  it('a delegator asks its keyResolver for its own published key', async () => {
    dns.mockImplementation(async (name: string) => {
      if (name === '_btps.host.vendor.example')
        return [['v=1.1.0; u=btps.vendor.example; s=btps1']];
      throw notFound();
    });
    const keyResolver = resolverReturning(sender.publicKey);
    const delegator = new BtpsDelegator({
      identity: 'alice$vendor.example',
      privateKey: sender.privateKey,
      keyResolver,
      autoInit: false,
    });

    await delegator.init();

    expect(keyResolver.resolvePublicKey).toHaveBeenCalledWith(
      'alice$vendor.example',
      'btps1',
      'verify',
    );
  });
});

describe('the default key resolver', () => {
  beforeEach(() => {
    dns.mockReset();
    dns.mockRejectedValue(notFound());
  });

  afterEach(() => vi.restoreAllMocks());

  const hostAnswers = (answer: { publicKey?: string; selector?: string } | undefined) =>
    vi
      .spyOn(BtpsClient.prototype, 'resolveIdentity')
      .mockResolvedValue({ response: answer } as Awaited<
        ReturnType<BtpsClient['resolveIdentity']>
      >);

  it('finds a signature key in DNS first, and asks the host only for an identity DNS has no record of', async () => {
    dns.mockImplementation(async (name: string) => {
      if (name === 'btps1._btps.identity.alice.vendor.example')
        return [[`v=1.1.0; k=rsa; p=${pemToBase64(sender.publicKey)}`]];
      throw notFound();
    });
    const resolveIdentity = hostAnswers({ publicKey: receiver.publicKey, selector: 'btps1' });
    const resolver = createDefaultKeyResolver({ from: 'pay$client.example' });

    expect(await resolver.resolvePublicKey('alice$vendor.example', 'btps1', 'verify')).toBe(
      sender.publicKey.trim(),
    );
    expect(resolveIdentity).not.toHaveBeenCalled();
    // A hosted address, as a provider's many are: its key from its host, in the answer its operator signed.
    expect(await resolver.resolvePublicKey('bob$vendor.example', 'btps1', 'verify')).toBe(
      receiver.publicKey,
    );
    expect(resolveIdentity).toHaveBeenCalledWith('bob$vendor.example', 'pay$client.example', undefined, 'btps1');
  });

  it("takes a host's signature key only at the selector the signature names", async () => {
    hostAnswers({ publicKey: receiver.publicKey, selector: 'btps2' });
    const resolver = createDefaultKeyResolver({ from: 'pay$client.example' });

    expect(
      await resolver.resolvePublicKey('bob$vendor.example', 'btps1', 'verify'),
    ).toBeUndefined();
  });

  it('never takes a DNS failure for "no record": the host is not asked', async () => {
    dns.mockRejectedValue(Object.assign(new Error('queryTxt ETIMEOUT'), { code: 'ETIMEOUT' }));
    const resolveIdentity = hostAnswers({ publicKey: receiver.publicKey, selector: 'btps1' });
    const resolver = createDefaultKeyResolver({ from: 'pay$client.example' });

    for (const use of ['verify', 'encrypt'] as const) {
      await expect(resolver.resolvePublicKey('bob$vendor.example', 'btps1', use)).rejects.toThrow();
    }
    expect(resolveIdentity).not.toHaveBeenCalled();
  });

  it("asks the receiver's host for its key when DNS has none, as the sender, then closes", async () => {
    const resolveIdentity = vi
      .spyOn(BtpsClient.prototype, 'resolveIdentity')
      .mockResolvedValue({ response: { publicKey: receiver.publicKey } } as Awaited<
        ReturnType<BtpsClient['resolveIdentity']>
      >);
    const destroy = vi.spyOn(BtpsClient.prototype, 'destroy');
    const resolver = createDefaultKeyResolver({ from: 'alice$vendor.example' });

    expect(await resolver.resolvePublicKey('pay$client.example', 'btps1', 'encrypt')).toBe(
      receiver.publicKey,
    );
    expect(resolveIdentity).toHaveBeenCalledWith('pay$client.example', 'alice$vendor.example');
    expect(destroy).toHaveBeenCalledOnce();
  });

  it('closes the client even when the host lookup fails', async () => {
    vi.spyOn(BtpsClient.prototype, 'resolveIdentity').mockRejectedValue(new Error('no host'));
    const destroy = vi.spyOn(BtpsClient.prototype, 'destroy');
    const resolver = createDefaultKeyResolver({ from: 'alice$vendor.example' });

    await expect(
      resolver.resolvePublicKey('pay$client.example', 'btps1', 'encrypt'),
    ).rejects.toThrow('no host');
    expect(destroy).toHaveBeenCalledOnce();
  });

  it('finds a key in DNS only without an identity to ask its host as', async () => {
    const connect = vi.spyOn(tls, 'connect');

    for (const use of ['verify', 'encrypt'] as const) {
      expect(
        await createDefaultKeyResolver().resolvePublicKey('pay$client.example', 'btps1', use),
      ).toBeUndefined();
    }
    expect(connect).not.toHaveBeenCalled();
  });

  describe("since 1.2, an identity's key chain", () => {
    const chain = { status: 'chain' as const, records: [] };
    const serverWith = (more: object = {}) => {
      vi.spyOn(tls, 'createServer').mockReturnValue(new EventEmitter() as unknown as tls.Server);
      return new BtpsServer({
        serverIdentity: { identity: 'host$client.example', publicKey: 'pub', privateKey: 'priv', selector: 'btps1' },
        trustStore: new JsonTrustStore({ connection: 'unused-trust-store.json' }),
        tlsOptions: { key: 'test-key', cert: 'test-cert' },
        ...more,
      });
    };

    it("keeps the host's answer as long as its owner's host says, and never an answer that fails its checks", async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      try {
        const lookup = vi
          .spyOn(BtpsClient.prototype, 'lookupKeyChain')
          .mockResolvedValueOnce({ ...chain, maxCacheSeconds: 60 })
          .mockResolvedValueOnce({ status: 'invalid', reason: 'stale' })
          .mockResolvedValueOnce({ status: 'invalid', reason: 'stale' })
          .mockResolvedValue({ status: 'unavailable', reason: 'a 1.1 host' });
        const resolver = createDefaultKeyResolver({ from: 'host$client.example' });

        expect(await resolver.resolveKeyChain?.('alice$vendor.example')).toMatchObject(chain);
        expect(await resolver.resolveKeyChain?.('ALICE$vendor.example')).toMatchObject(chain);
        expect(lookup).toHaveBeenCalledTimes(1);
        expect(lookup).toHaveBeenCalledWith('alice$vendor.example', 'host$client.example');

        vi.setSystemTime(Date.now() + 61_000);
        expect((await resolver.resolveKeyChain?.('alice$vendor.example'))?.status).toBe('invalid');
        expect((await resolver.resolveKeyChain?.('alice$vendor.example'))?.status).toBe('invalid');
        expect((await resolver.resolveKeyChain?.('alice$vendor.example'))?.status).toBe(
          'unavailable',
        );
        expect((await resolver.resolveKeyChain?.('alice$vendor.example'))?.status).toBe(
          'unavailable',
        );
        expect(lookup).toHaveBeenCalledTimes(4);
      } finally {
        vi.useRealTimers();
      }
    });

    it('has no chain lookup without an identity to ask as, so a server given it asks itself', async () => {
      expect(createDefaultKeyResolver().resolveKeyChain).toBeUndefined();

      const lookup = vi.spyOn(BtpsClient.prototype, 'lookupKeyChain').mockResolvedValue(chain);
      await serverWith({ keyResolver: createDefaultKeyResolver() })['keyChains'].resolveKeyChain(
        'alice$vendor.example',
      );
      expect(lookup).toHaveBeenCalledWith('alice$vendor.example', 'host$client.example');
    });

    it("is asked of the server's keyResolver when it gives chains", async () => {
      const keyResolver = {
        ...resolverReturning(sender.publicKey),
        resolveKeyChain: vi.fn(async () => chain),
      };
      const { isValid } = await serverWith({ keyResolver })['verifySignature']({
        type: 'transporter',
        artifact: signedArtifact(),
      });

      expect(isValid).toBe(true);
      expect(keyResolver.resolveKeyChain).toHaveBeenCalledWith('alice$vendor.example');
    });

    it("keeps a chain no longer than the protocol's hour, whatever its owner's host says, and 5 minutes when it says none", async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      try {
        const lookup = vi
          .spyOn(BtpsClient.prototype, 'lookupKeyChain')
          .mockResolvedValue({ ...chain, maxCacheSeconds: 99_999 });
        const resolver = createDefaultKeyResolver({ from: 'host$client.example' });
        await resolver.resolveKeyChain?.('alice$vendor.example');
        vi.setSystemTime(Date.now() + 3_599_000);
        await resolver.resolveKeyChain?.('alice$vendor.example');
        expect(lookup).toHaveBeenCalledTimes(1);
        vi.setSystemTime(Date.now() + 2_000);
        await resolver.resolveKeyChain?.('alice$vendor.example');
        expect(lookup).toHaveBeenCalledTimes(2);

        lookup.mockResolvedValue(chain);
        await resolver.resolveKeyChain?.('bob$vendor.example');
        vi.setSystemTime(Date.now() + 301_000);
        await resolver.resolveKeyChain?.('bob$vendor.example');
        expect(lookup).toHaveBeenCalledTimes(4);
      } finally {
        vi.useRealTimers();
      }
    });

    it("takes how long others may keep its own identities' chains, and warns about a value it cannot use", () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      expect(serverWith()['keyChainCacheSeconds']).toBe(300);
      expect(serverWith({ keyChainCacheSeconds: 0 })['keyChainCacheSeconds']).toBe(0);
      expect(serverWith({ keyChainCacheSeconds: 90 })['keyChainCacheSeconds']).toBe(90);
      expect(serverWith({ keyChainCacheSeconds: -1 })['keyChainCacheSeconds']).toBe(300);
      expect(serverWith({ keyChainCacheSeconds: 7200 })['keyChainCacheSeconds']).toBe(3600);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('keyChainCacheSeconds -1'));
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('keyChainCacheSeconds 7200'));
    });
  });
});
