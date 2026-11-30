/**
 * @license
 * Copyright (c) 2025 Bhupendra Tamang
 * Licensed under the Apache License, Version 2.0
 * https://www.apache.org/licenses/LICENSE-2.0
 */

import { describe, it, expect } from 'vitest';
import { randomBytes } from 'crypto';
import { linePieces, BTP_LINE_PIECE_LENGTH } from './linePieces.js';
import { BTPErrorException } from '@core/error/index.js';

const joined = (value: unknown, size?: number) => [...linePieces(value, size)].join('');

describe("an artifact's line in pieces", () => {
  it('joins to exactly JSON.stringify of it and a newline, whatever it holds', () => {
    const long = randomBytes(3_000_000).toString('base64');
    const values: unknown[] = [
      {
        type: 'BTPS_DOC',
        document: long,
        encryption: { iv: 'abc', authTag: 'def' },
        to: 'bob$saas.test',
      },
      {
        nested: { deep: [1, 'two', null, true, { three: 3.5, minus: -0 }], empty: {}, none: [] },
        skipped: undefined,
        gone: () => 1,
        text: `quote " backslash \\ newline \n tab \t emoji 😀 ${'é'.repeat(70_000)} ${String.fromCharCode(0x2028)} end`,
      },
      [undefined, () => 1, Symbol('s'), 'kept', long.slice(0, 70_000)],
      {
        at: new Date('2026-11-30T00:00:00.000Z'),
        boxed: [new Number(1), new String('s'), new Boolean(false)],
      },
      'plain',
      42,
      null,
    ];
    for (const value of values) expect(joined(value)).toBe(`${JSON.stringify(value)}\n`);
  });

  it('never cuts a character outside the BMP in two at a slice’s end', () => {
    const size = 1000;
    const across = { text: `${'a'.repeat(size - 1)}😀${'b'.repeat(10)}` };
    expect(joined(across, size)).toBe(`${JSON.stringify(across)}\n`);
  });

  it('writes no piece longer than its size, so a large artifact is never one string', () => {
    const artifact = {
      id: 'big',
      document: randomBytes(6_000_000).toString('base64'),
      small: { a: 1, b: 'two' },
    };
    const pieces = [...linePieces(artifact)];
    expect(pieces.length).toBeGreaterThan(7);
    // A slice's JSON escapes nothing in base64; the gathered members around it are short.
    for (const piece of pieces)
      expect(piece.length).toBeLessThanOrEqual(BTP_LINE_PIECE_LENGTH + 64);
  });

  it('gathers small members into one piece, so a small artifact is written at once', () => {
    expect([...linePieces({ version: '1.2.0', action: 'PING', id: 'a' })]).toHaveLength(1);
  });

  it('refuses an artifact that contains itself, as an error the sender can read', () => {
    const looped: Record<string, unknown> = { id: 'loop' };
    looped.self = looped;
    expect(() => joined(looped)).toThrow(BTPErrorException);
  });
});
