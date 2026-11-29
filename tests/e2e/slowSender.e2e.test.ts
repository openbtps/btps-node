/**
 * @license
 * Copyright (c) 2025 Bhupendra Tamang
 * Licensed under the Apache License, Version 2.0
 * https://www.apache.org/licenses/LICENSE-2.0
 */

// Journey: a peer that starts an artifact and then trickles it a byte at a time holds a place on
// the server (maxArtifactsInFlight). It is cut off once it falls behind the pace the server takes,
// and its place freed, so an honest sender waiting behind it is still delivered.

import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import tls from 'tls';
import {
  addUser,
  artifactFrom,
  deliver,
  letterDocument,
  recordTrust,
  senderTls,
  startProvider,
  type Provider,
  type User,
} from './harness.js';

vi.mock('dns/promises', async () => (await import('./zone.js')).dnsModule);
// The protocol's pace (30 s of grace, then 64 KB/s), shortened for the test: a second, then 1 KB/s.
vi.mock('../../src/server/libs/readPace.js', () => ({
  ARTIFACT_READ_GRACE_MS: 1000,
  MIN_ARTIFACT_BYTES_PER_SECOND: 1024,
}));

describe('a sender that trickles', () => {
  const hosts: Provider[] = [];
  let receiver: Provider;
  let vendor: User;
  let customer: User;

  beforeAll(async () => {
    const vendorHost = await startProvider('trickle-vendor.test');
    // One place, so a peer holding it would hold the whole server.
    receiver = await startProvider('trickle-receiver.test', {
      server: { maxArtifactsInFlight: 1 },
    });
    hosts.push(vendorHost, receiver);
    vendor = await addUser(vendorHost, 'billing');
    customer = await addUser(receiver, 'pay');
    await recordTrust(receiver.trustStore, vendor.identity, customer.identity, 'accepted');
    await recordTrust(vendorHost.trustStore, vendor.identity, customer.identity, 'accepted');
  });

  afterAll(() => hosts.forEach((host) => host.stop()));

  it(
    'is cut off and gives up its place, and the sender behind it is delivered',
    { timeout: 30_000 },
    async () => {
      // The trickler takes the only place with its first bytes, then sends one more every 300 ms.
      const slow = tls.connect({ ...senderTls, host: 'localhost', port: receiver.port });
      // What the server tells it as it cuts it off, and how long after it started.
      const told = new Promise<{ ms: number; answer: string }>((resolve) => {
        const started = performance.now();
        slow.once('data', (data) =>
          resolve({ ms: performance.now() - started, answer: String(data) }),
        );
      });
      slow.on('error', () => undefined);
      await new Promise((resolve) => slow.once('secureConnect', resolve));
      slow.write('{"version":"1.2.0","pad":"');
      const drip = setInterval(() => {
        if (!slow.destroyed) slow.write('a');
      }, 300);

      // An honest artifact, sent while the trickler holds the place: it waits, then arrives.
      await new Promise((resolve) => setTimeout(resolve, 200));
      const sent = await artifactFrom(vendor, customer.identity, 'BTPS_DOC', letterDocument());
      const started = performance.now();
      const { response, error } = await deliver(sent);
      const waited = performance.now() - started;
      clearInterval(drip);

      expect(error).toBeUndefined();
      expect(response?.status).toMatchObject({ ok: true, code: 200 });
      // It waited for the trickler to be cut off, about a second in, not for the trickler to finish.
      expect(waited).toBeLessThan(5000);
      expect(receiver.inbox.map((a) => a.id)).toContain(sent.id);
      // The trickler was told it timed out, about its grace in, and the server dropped it.
      const { ms, answer } = await told;
      expect(ms).toBeLessThan(5000);
      expect(JSON.parse(answer.split('\n')[0]!).status).toMatchObject({
        code: 408,
        error: 'BTP_ERROR_SOCKET_TIMEOUT',
      });
      slow.destroy();
    },
  );
});
