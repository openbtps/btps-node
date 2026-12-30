/**
 * @license
 * Copyright (c) 2025 Bhupendra Tamang
 * Licensed under the Apache License, Version 2.0
 * https://www.apache.org/licenses/LICENSE-2.0
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs/promises';
import { existsSync } from 'fs';
import path from 'path';
import { BTPTrustRecord } from '../types.js';
import os from 'os';
import JsonTrustStore, { type JsonTrustStoreOptions } from './JsonTrustStore.js';
import { computeTrustId } from '../index.js';

const TEST_FILE = path.join(__dirname, 'test-trust-store.json');

const receiverId = 'from$vendor.com';
const senderId = 'to$host.com';
const computedId = computeTrustId(senderId, receiverId);

const sampleRecord: BTPTrustRecord = {
  id: computedId,
  receiverId,
  senderId,
  status: 'accepted',
  createdAt: new Date().toISOString(),
  expiresAt: undefined,
  publicKeyBase64: 'test-key',
  publicKeyFingerprint: 'test-fingerprint',
  keyHistory: [],
  privacyType: 'unencrypted',
  decidedBy: 'admin@domain.com',
  decidedAt: new Date().toISOString(),
};

describe('JsonTrustStore (composite key)', () => {
  let store: JsonTrustStore;

  beforeEach(async () => {
    if (existsSync(TEST_FILE)) await fs.unlink(TEST_FILE);
    store = new JsonTrustStore({
      connection: TEST_FILE,
      entityName: 'trusted_sender',
    });
  });

  afterEach(async () => {
    await store.flushNow();
    if (existsSync(TEST_FILE)) await fs.unlink(TEST_FILE);
  });

  it('should create a new trust record', async () => {
    const { id, ...recordWithoutId } = sampleRecord;
    await store.create(recordWithoutId);
    const record = await store.getById(computedId);
    expect(record?.senderId).toBe(senderId);
    expect(record?.receiverId).toBe(receiverId);
  });

  it('should retrieve all records', async () => {
    const { id, ...recordWithoutId } = sampleRecord;
    await store.create(recordWithoutId);
    const records = await store.getAll();
    expect(records.length).toBe(1);
  });

  it('should filter records by receiverId', async () => {
    const { id, ...recordWithoutId } = sampleRecord;
    await store.create(recordWithoutId);
    await store.create({
      ...recordWithoutId,
      senderId: 'another$from.com',
      receiverId: 'to2$host.com',
    });

    const filtered = await store.getAll(receiverId);
    expect(filtered.length).toBe(1);
    expect(filtered[0].receiverId).toBe(receiverId);
  });

  it('should update an existing record', async () => {
    const { id, ...recordWithoutId } = sampleRecord;
    await store.create(recordWithoutId);
    await store.update(computedId, { status: 'revoked' });
    const updated = await store.getById(computedId);
    expect(updated?.status).toBe('revoked');
  });

  it('should delete a trust record', async () => {
    const { id, ...recordWithoutId } = sampleRecord;
    await store.create(recordWithoutId);
    await store.delete(computedId);
    const deleted = await store.getById(computedId);
    expect(deleted).toBeUndefined();
  });

  it('should flush and reload the trust store', async () => {
    const { id, ...recordWithoutId } = sampleRecord;
    await store.create(recordWithoutId);
    await store.flushAndReload();
    const reloaded = await store.getById(computedId);
    expect(reloaded?.senderId).toBe(senderId);
  });

  it('should handle locking and release file with flushed contents', async () => {
    const { id, ...recordWithoutId } = sampleRecord;
    await store.create(recordWithoutId);
    await store.flushNow();
    const content = await fs.readFile(TEST_FILE, 'utf8');
    expect(content).toContain(senderId);
    expect(content).toContain(receiverId);
    expect(content).toContain('test-key');
  });
});

describe('JsonTrustStore: whether an artifact is known (Since 1.2)', () => {
  const query = {
    artifactId: '0d1c2b3a-4f5e-4d6c-8b7a-9f8e7d6c5b4a',
    from: 'alice$a.test',
    to: 'bob$b.test',
  };
  // Each in the system's temporary directory, so none is left in the repository.
  const at = (name: string) => path.join(os.tmpdir(), `btps-${name}-${process.pid}.json`);

  it('knows of none without a callback', async () => {
    const store = new JsonTrustStore({ connection: at('known-none') });
    expect(await store.isKnownArtifact(query)).toBe(false);
  });

  it('answers with the callback it was given, which is asked exactly the query', async () => {
    const asked: unknown[] = [];
    const store = new JsonTrustStore({
      connection: at('known-callback'),
      isKnownArtifact: async (q) => {
        asked.push(q);
        return q.artifactId === query.artifactId && q.from === query.from && q.to === query.to;
      },
    });
    expect(await store.isKnownArtifact(query)).toBe(true);
    expect(await store.isKnownArtifact({ ...query, artifactId: 'another' })).toBe(false);
    expect(asked).toEqual([query, { ...query, artifactId: 'another' }]);
  });

  it('takes a callback that answers at once, as well as one that answers later', async () => {
    const store = new JsonTrustStore({ connection: at('known-sync'), isKnownArtifact: () => true });
    expect(await store.isKnownArtifact(query)).toBe(true);
  });

  it('knows of none when the callback throws, rejects, or answers anything but true', async () => {
    const answers: Array<JsonTrustStoreOptions['isKnownArtifact']> = [
      () => {
        throw new Error('database down');
      },
      () => Promise.reject(new Error('database down')),
      () => 'yes' as unknown as boolean,
      () => 1 as unknown as boolean,
    ];
    for (const [i, isKnownArtifact] of answers.entries()) {
      const store = new JsonTrustStore({ connection: at(`known-wrong-${i}`), isKnownArtifact });
      expect(await store.isKnownArtifact(query)).toBe(false);
    }
  });

  it('keeps the callback out of the records it writes', async () => {
    const file = at('known-file');
    if (existsSync(file)) await fs.unlink(file);
    const store = new JsonTrustStore({ connection: file, isKnownArtifact: () => true });
    await store.create({
      senderId: 'alice$a.test',
      receiverId: 'bob$b.test',
      status: 'accepted',
    } as never);
    await store.flushNow();
    expect(await fs.readFile(file, 'utf8')).not.toContain('isKnownArtifact');
    await fs.unlink(file);
  });
});
