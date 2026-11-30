/**
 * @license
 * Copyright (c) 2025 Bhupendra Tamang
 * Licensed under the Apache License, Version 2.0
 * https://www.apache.org/licenses/LICENSE-2.0
 */

/*
 * Since 1.2: `documentsOnDisk`. A real server over a real connection (TCP, as the size-limit test
 * does: nothing here is about TLS) is sent signed, encrypted documents; what its handler is given,
 * and what is left behind, is what these cases are about.
 */

import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { EventEmitter } from 'events';
import tls from 'tls';
import { generateKeyPairSync, randomUUID } from 'crypto';
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';
import type { TLSSocket } from 'tls';
import { BtpsServer } from '../btpsServer.js';
import { AbstractTrustStore } from '../../core/trust/storage/AbstractTrustStore.js';
import type { BTPTrustRecord } from '../../core/trust/types.js';
import { encryptBtpPayload, signBtpPayload } from '../../core/crypto/index.js';
import { isDocumentOnDisk } from '../../core/utils/index.js';
import type {
  BTPDocumentOnDisk,
  BTPServerResponse,
  BTPTransporterArtifact,
} from '../../core/server/types.js';
import {
  DEFAULT_DOCUMENTS_ON_DISK_ABOVE_BYTES,
  MIN_DOCUMENTS_ON_DISK_ABOVE_BYTES,
  resolveDocumentsOnDisk,
} from '../libs/documentsOnDisk.js';

const keyPair = () =>
  generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

const SENDER = 'biller$remote.example.com';
const RECEIVER = 'payer$hosted.example.com';
const sender = keyPair();
const receiver = keyPair();

/** One accepted, encrypted trust from the sender to the receiver. */
class AcceptedTrustStore extends AbstractTrustStore<BTPTrustRecord> {
  constructor() {
    super({ connection: null, entityName: 'accepted' });
  }
  async getById(): Promise<BTPTrustRecord | undefined> {
    const now = new Date().toISOString();
    return {
      id: 'trust',
      senderId: SENDER,
      receiverId: RECEIVER,
      status: 'accepted',
      createdAt: now,
      decidedBy: RECEIVER,
      decidedAt: now,
      publicKeyBase64: '',
      publicKeyFingerprint: '',
      keyHistory: [],
      privacyType: 'encrypted',
    };
  }
  async getBySender() {
    return undefined;
  }
  async create(): Promise<BTPTrustRecord> {
    throw new Error('not implemented');
  }
  async update(): Promise<BTPTrustRecord> {
    throw new Error('not implemented');
  }
  async delete(): Promise<void> {
    throw new Error('not implemented');
  }
  async getAll(): Promise<BTPTrustRecord[]> {
    return [];
  }
  async isKnownArtifact(): Promise<boolean> {
    return false;
  }
}

/** A signed BTPS_DOC carrying an invoice encrypted to the receiver, with `padding` bytes of notes to make it as large as wanted. */
const signedLine = (padding: number): { line: string; ciphertext: string; id: string } => {
  const document = {
    type: 'invoice',
    title: 'On disk',
    id: randomUUID(),
    issuedAt: new Date().toISOString(),
    totalAmount: { amount: 100, currency: 'USD' },
    lineItems: {
      columns: ['description', 'amount'],
      rows: [{ description: 'x'.repeat(padding), amount: 100 }],
    },
  };
  const { data, encryption } = encryptBtpPayload(document, receiver.publicKey);
  const fields = {
    id: randomUUID(),
    issuedAt: new Date().toISOString(),
    version: '1.2.0',
    type: 'BTPS_DOC',
    document: data,
    from: SENDER,
    to: RECEIVER,
    selector: 'btps1',
    encryption,
  };
  const line = JSON.stringify({ ...fields, signature: signBtpPayload(fields, sender) });
  return { line, ciphertext: data as string, id: fields.id };
};

const sendLine = (port: number, line: string): Promise<BTPServerResponse> =>
  new Promise((resolve, reject) => {
    const client = net.connect(port, '127.0.0.1', () => {
      client.write(`${line}\n`);
    });
    let received = '';
    client.on('data', (data) => {
      received += data;
      const end = received.indexOf('\n');
      if (end !== -1) {
        resolve(JSON.parse(received.slice(0, end)) as BTPServerResponse);
        client.end();
      }
    });
    client.on('error', reject);
  });

describe('documentsOnDisk', () => {
  const dirs: string[] = [];
  const servers: net.Server[] = [];
  beforeEach(() => {
    // The TLS server is never started here: connections come in over TCP, straight to handleConnection.
    vi.spyOn(tls, 'createServer').mockImplementation(
      () =>
        Object.assign(new EventEmitter(), {
          listen: vi.fn(),
          close: vi.fn(),
        }) as unknown as tls.Server,
    );
  });
  afterEach(() => {
    vi.restoreAllMocks();
    for (const tcp of servers.splice(0)) tcp.close();
    for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  });

  const serve = async (aboveBytes: number) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'btps-on-disk-'));
    dirs.push(dir);
    const seen: {
      artifact: BTPTransporterArtifact;
      document: unknown;
      pieces?: string;
      existed: boolean;
    }[] = [];
    const btps = new BtpsServer({
      serverIdentity: { identity: RECEIVER, selector: 'btps1', ...receiver },
      trustStore: new AcceptedTrustStore(),
      tlsOptions: { key: 'test-key', cert: 'test-cert' },
      keyResolver: { resolvePublicKey: async () => sender.publicKey },
      documentsOnDisk: { aboveBytes, dir },
      connectionTimeoutMs: 2000,
    });
    btps.onIncomingArtifact('Transporter', async (artifact) => {
      const { document } = artifact;
      if (isDocumentOnDisk(document)) {
        let pieces = '';
        for await (const piece of document.pieces()) pieces += piece;
        seen.push({ artifact, document, pieces, existed: fs.existsSync(document.path) });
      } else {
        seen.push({ artifact, document, existed: false });
      }
    });
    const tcp = net.createServer((socket) =>
      btps['handleConnection'](socket as unknown as TLSSocket),
    );
    servers.push(tcp);
    await new Promise<void>((resolve) => tcp.listen(0, '127.0.0.1', resolve));
    const address = tcp.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    return { port, seen, dir };
  };

  it('hands the handler a document on disk, verified, and removes the file once answered', async () => {
    const { port, seen, dir } = await serve(MIN_DOCUMENTS_ON_DISK_ABOVE_BYTES);
    const { line, ciphertext, id } = signedLine(300_000);
    const answer = await sendLine(port, line);
    expect(answer.status.ok).toBe(true);
    expect(answer.reqId).toBe(id);
    expect(seen).toHaveLength(1);
    const [got] = seen;
    const document = got?.document as BTPDocumentOnDisk;
    expect(isDocumentOnDisk(document)).toBe(true);
    expect(document.base64).toBe(true);
    expect(document.byteLength).toBe(ciphertext.length);
    expect(document.length).toBe(ciphertext.length);
    expect(got?.pieces).toBe(ciphertext);
    expect(got?.existed).toBe(true);
    expect(got?.artifact.id).toBe(id);
    expect(got?.artifact.encryption).not.toBeNull();
    // Answered, so the file is gone, and nothing else was left in the directory.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(fs.existsSync(document.path)).toBe(false);
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it('hands a document within aboveBytes on as the string it is', async () => {
    const { port, seen, dir } = await serve(DEFAULT_DOCUMENTS_ON_DISK_ABOVE_BYTES);
    const { line, ciphertext } = signedLine(1000);
    const answer = await sendLine(port, line);
    expect(answer.status.ok).toBe(true);
    expect(seen[0]?.document).toBe(ciphertext);
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it('refuses a document on disk whose signature does not match it, as it refuses one in memory', async () => {
    const { port, seen } = await serve(MIN_DOCUMENTS_ON_DISK_ABOVE_BYTES);
    const { line, ciphertext } = signedLine(300_000);
    const changed = line.replace(
      ciphertext.slice(1000, 1008),
      ciphertext.slice(1000, 1008).split('').reverse().join(''),
    );
    expect(changed).not.toBe(line);
    const answer = await sendLine(port, changed);
    expect(answer.status.ok).toBe(false);
    expect(answer.status.code).toBe(401);
    expect(seen).toHaveLength(0);
  });

  it('takes several at once, each to its own file', async () => {
    const { port, seen, dir } = await serve(MIN_DOCUMENTS_ON_DISK_ABOVE_BYTES);
    const lines = [signedLine(200_000), signedLine(250_000), signedLine(300_000)];
    const answers = await Promise.all(lines.map(({ line }) => sendLine(port, line)));
    expect(answers.map((a) => a.status.ok)).toEqual([true, true, true]);
    expect(seen.map((got) => got.pieces).sort()).toEqual(lines.map((l) => l.ciphertext).sort());
    expect(new Set(seen.map((got) => (got.document as BTPDocumentOnDisk).path)).size).toBe(3);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it('removes the file of a document cut off by its connection closing', async () => {
    const { port, seen, dir } = await serve(MIN_DOCUMENTS_ON_DISK_ABOVE_BYTES);
    const { line } = signedLine(300_000);
    // Half the line, well into the document, then the connection is torn down without its end.
    const half = line.slice(0, Math.floor(line.length / 2));
    await new Promise<void>((resolve, reject) => {
      const client = net.connect(port, '127.0.0.1', () => {
        client.write(half, () => {
          setTimeout(() => {
            client.destroy();
            resolve();
          }, 100);
        });
      });
      client.on('error', reject);
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(seen).toHaveLength(0);
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it('resolves its options, warning about what it cannot use', () => {
    expect(resolveDocumentsOnDisk(undefined)).toBeUndefined();
    expect(resolveDocumentsOnDisk({})).toEqual({
      aboveBytes: DEFAULT_DOCUMENTS_ON_DISK_ABOVE_BYTES,
      dir: os.tmpdir(),
    });
    expect(resolveDocumentsOnDisk({ aboveBytes: 10, dir: '/x' })).toEqual({
      aboveBytes: MIN_DOCUMENTS_ON_DISK_ABOVE_BYTES,
      dir: '/x',
    });
    expect(resolveDocumentsOnDisk({ aboveBytes: 1.5 })).toEqual({
      aboveBytes: DEFAULT_DOCUMENTS_ON_DISK_ABOVE_BYTES,
      dir: os.tmpdir(),
    });
  });
});
