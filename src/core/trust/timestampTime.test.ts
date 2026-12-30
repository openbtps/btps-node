/**
 * @license
 * Copyright (c) 2025 Bhupendra Tamang
 * Licensed under the Apache License, Version 2.0
 * https://www.apache.org/licenses/LICENSE-2.0
 */

/*
 * Since 1.2: a token's time, read from its bytes where a statement is opened, is the time the certificate library
 * reads; anything that is not a token has none; and what decrypts a document (the crypto entry) carries no
 * certificate library, so an app's bundler, which packs every import, does not pack it either.
 */
import { describe, expect, it } from 'vitest';
import { build } from 'esbuild';
import path from 'path';
import { timestampFacts } from './timestamps.js';
import { timestampTokenTime } from './timestampTime.js';
import { startTimestampAuthority } from '../../../tests/timestampAuthority.js';

const sha256 = 'a'.repeat(64);

describe("a timestamp token's time", () => {
  it('is the time the certificate library reads, to the millisecond', async () => {
    const tsa = await startTimestampAuthority('Time Test TSA');
    for (const genTime of [
      new Date('2026-12-30T07:41:05.000Z'),
      new Date('2027-01-01T00:00:00.123Z'),
      new Date('1999-12-31T23:59:59.999Z'),
    ]) {
      const token = await tsa.tokenOver(sha256, { genTime });
      const read = timestampTokenTime(token);
      expect(read).toBe((await timestampFacts(token, sha256)).time);
      expect(read).toBe(genTime.toISOString());
    }
  });

  it('is none for anything that is not a token', async () => {
    const tsa = await startTimestampAuthority('Time Test TSA');
    const token = await tsa.tokenOver(sha256);
    const bytes = Buffer.from(token, 'base64');
    for (const wrong of [
      '',
      'AAAA',
      Buffer.from('not a token').toString('base64'),
      bytes.subarray(0, bytes.length >> 1).toString('base64'),
      Buffer.from([0x30, 0x84, 0xff, 0xff, 0xff, 0xff]).toString('base64'),
    ]) {
      expect(timestampTokenTime(wrong)).toBeUndefined();
    }
  });
});

describe('what decrypts a document', () => {
  it('carries no certificate library: the crypto entry, bundled as an app would, includes neither pkijs nor asn1js', async () => {
    const root = path.resolve(__dirname, '../../..');
    const result = await build({
      entryPoints: [path.join(root, 'src/core/crypto/index.ts')],
      bundle: true,
      write: false,
      metafile: true,
      platform: 'node',
      format: 'esm',
      logLevel: 'silent',
      tsconfig: path.join(root, 'tsconfig.json'),
    });
    const inputs = Object.keys(result.metafile.inputs);
    expect(inputs.some((input) => input.includes('src/core/crypto/decryptVerify.ts'))).toBe(true);
    expect(inputs.filter((input) => /node_modules\/(pkijs|asn1js)\//.test(input))).toEqual([]);
  });
});
