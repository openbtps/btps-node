/**
 * @license
 * Copyright (c) 2025 Bhupendra Tamang
 * Licensed under the Apache License, Version 2.0
 * https://www.apache.org/licenses/LICENSE-2.0
 */

import { describe, expect, it } from 'vitest';
import { BtpsDocumentSieve } from './BtpsDocumentSieve.js';
import { BtpsLineFramer } from './BtpsLineFramer.js';
import type { BTPDocumentSink, BTPSievedLine } from './types.js';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** A sink that remembers what it was given. */
class MemorySink implements BTPDocumentSink {
  parts: Uint8Array[] = [];
  ended = false;
  aborted = false;
  /** How many writes return false before one returns true, to test draining. */
  refuse = 0;
  drains = 0;
  write(bytes: Uint8Array): boolean {
    this.parts.push(new Uint8Array(bytes));
    if (this.refuse > 0) {
      this.refuse--;
      return false;
    }
    return true;
  }
  drain(): Promise<void> {
    this.drains++;
    return Promise.resolve();
  }
  end(): Promise<void> {
    this.ended = true;
    return Promise.resolve();
  }
  abort(): void {
    this.aborted = true;
  }
  get text(): string {
    return decoder.decode(joined(this.parts));
  }
}

const joined = (parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};

/** `text` through a sieve in pieces of `sizes` (the last size repeats), the held bytes and the sinks opened. */
const sieved = (
  text: string,
  sizes: number[] = [text.length],
  aboveBytes = 32,
): { held: string; sinks: MemorySink[]; result: BTPSievedLine } => {
  const sinks: MemorySink[] = [];
  const sieve = new BtpsDocumentSieve({
    aboveBytes,
    open: () => {
      const sink = new MemorySink();
      sinks.push(sink);
      return sink;
    },
  });
  const bytes = encoder.encode(text);
  const held: Uint8Array[] = [];
  let at = 0;
  let i = 0;
  while (at < bytes.length) {
    const size = sizes[Math.min(i++, sizes.length - 1)] as number;
    held.push(new Uint8Array(sieve.take(bytes.subarray(at, at + size))));
    at += size;
  }
  return { held: decoder.decode(joined(held)), sinks, result: sieve.end() };
};

/** Base64 text of about `n` characters (a multiple of 4), no padding. */
const base64 = (n: number): string =>
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
    .repeat(Math.ceil(n / 64))
    .slice(0, n - (n % 4));

describe('BtpsDocumentSieve', () => {
  it('passes a line without a document through unchanged', () => {
    const line = '{"id":"1","type":"BTPS_DOC","from":"a$b.c"}';
    const { held, sinks, result } = sieved(line, [1, 3, 5]);
    expect(held).toBe(line);
    expect(sinks).toHaveLength(0);
    expect(result).toEqual({});
  });

  it('holds a document string no larger than aboveBytes in the line as it was', () => {
    const line = `{"document":"${base64(32)}","id":"1"}`;
    const { held, sinks, result } = sieved(line, [7]);
    expect(held).toBe(line);
    expect(sinks).toHaveLength(0);
    expect(result).toEqual({});
  });

  it('takes a document string past aboveBytes out of the line and into the sink, in any piece sizes', () => {
    const document = base64(100_000);
    const line = `{"id":"1", "document" : "${document}", "to":"x$y.z","n":[1,2,{"document":"inner"}]}`;
    for (const sizes of [[1], [7, 13], [65_536], [line.length]]) {
      const { held, sinks, result } = sieved(line, sizes);
      expect(sinks).toHaveLength(1);
      const sink = sinks[0] as MemorySink;
      expect(sink.text).toBe(document);
      expect(sink.ended).toBe(true);
      expect(sink.aborted).toBe(false);
      const taken = result.document;
      expect(taken).toBeDefined();
      expect(taken?.byteLength).toBe(document.length);
      expect(taken?.length).toBe(document.length);
      expect(taken?.base64).toBe(true);
      expect(taken?.escaped).toBe(false);
      expect(taken?.sink).toBe(sink);
      const parsed = JSON.parse(held) as Record<string, unknown>;
      expect(parsed.document).toBe(taken?.marker);
      expect(parsed.id).toBe('1');
      expect(parsed.to).toBe('x$y.z');
      expect(parsed.n).toEqual([1, 2, { document: 'inner' }]);
      expect(held).toBe(line.replace(document, taken?.marker as string));
    }
  });

  it('leaves a document that is an object, and a nested member named document, alone', () => {
    const inner = base64(200);
    const line = `{"document":{"type":"invoice","document":"${inner}"},"meta":{"document":"${inner}"}}`;
    const { held, sinks, result } = sieved(line, [5]);
    expect(held).toBe(line);
    expect(sinks).toHaveLength(0);
    expect(result).toEqual({});
  });

  it('leaves an array, a scalar and text that is not JSON alone', () => {
    for (const line of [
      `["document","${base64(200)}"]`,
      '"document"',
      `document: ${base64(200)}`,
      '',
    ]) {
      const { held, sinks, result } = sieved(line, [3]);
      expect(held).toBe(line);
      expect(sinks).toHaveLength(0);
      expect(result).toEqual({});
    }
  });

  it('says when the document had an escape in it, or is not base64', () => {
    const escaped = `${base64(60)}\\"${base64(60)}`;
    const one = sieved(`{"document":"${escaped}"}`, [9]);
    expect(one.sinks[0]?.text).toBe(escaped);
    expect(one.result.document?.escaped).toBe(true);
    expect(one.result.document?.base64).toBe(false);
    expect(one.result.document?.byteLength).toBe(encoder.encode(escaped).length);

    const text = `hello ${'é'.repeat(50)} 😀 ${base64(20)}`;
    const two = sieved(`{"document":"${text}"}`, [4]);
    expect(two.sinks[0]?.text).toBe(text);
    expect(two.result.document?.escaped).toBe(false);
    expect(two.result.document?.base64).toBe(false);
    expect(two.result.document?.length).toBe(text.length);
    expect(two.result.document?.byteLength).toBe(encoder.encode(text).length);

    // Padding in the middle, or odd length, is not base64.
    expect(sieved(`{"document":"${base64(40)}==${base64(40)}"}`).result.document?.base64).toBe(
      false,
    );
    expect(sieved(`{"document":"${base64(40)}A"}`).result.document?.base64).toBe(false);
    expect(sieved(`{"document":"${base64(40).slice(0, 38)}=="}`).result.document?.base64).toBe(
      true,
    );
  });

  it('counts every byte of the document, and a backslash at the end of a piece', () => {
    const document = `${base64(40)}\\\\${base64(40)}`;
    const line = `{"document":"${document}"}`;
    const cut = line.indexOf('\\') + 1;
    const { sinks, result } = sieved(line, [cut, line.length - cut]);
    expect(sinks[0]?.text).toBe(document);
    expect(result.document?.escaped).toBe(true);
  });

  it('waits for the sink to drain when it asks', () => {
    const sinks: MemorySink[] = [];
    const sieve = new BtpsDocumentSieve({
      aboveBytes: 32,
      open: () => {
        const sink = new MemorySink();
        sink.refuse = 1;
        sinks.push(sink);
        return sink;
      },
    });
    expect(sieve.drain).toBeUndefined();
    sieve.take(encoder.encode(`{"document":"${base64(100)}`));
    expect(sieve.drain).toBeInstanceOf(Promise);
    expect(sinks[0]?.drains).toBe(1);
  });

  it('aborts the sink when the line is dropped, or ends inside the document', () => {
    const sinks: MemorySink[] = [];
    const open = () => {
      const sink = new MemorySink();
      sinks.push(sink);
      return sink;
    };
    const dropped = new BtpsDocumentSieve({ aboveBytes: 32, open });
    dropped.take(encoder.encode(`{"document":"${base64(100)}`));
    dropped.abort();
    expect(sinks[0]?.aborted).toBe(true);

    const unended = new BtpsDocumentSieve({ aboveBytes: 32, open });
    unended.take(encoder.encode(`{"document":"${base64(100)}`));
    expect(unended.end()).toEqual({});
    expect(sinks[1]?.aborted).toBe(true);

    const ended = new BtpsDocumentSieve({ aboveBytes: 32, open });
    ended.take(encoder.encode(`{"document":"${base64(100)}"}`));
    const result = ended.end();
    expect(result.document?.sink).toBe(sinks[2]);
    ended.abort();
    expect(sinks[2]?.aborted).toBe(false);
  });

  it('frames lines with a sieve each, and counts a sieved document against maxLineBytes', () => {
    const sinks: MemorySink[] = [];
    const framer = new BtpsLineFramer<{ text: string; sieved: BTPSievedLine }, BTPSievedLine>({
      maxLineBytes: 1000,
      decode: (line, sieved) => ({ text: decoder.decode(line), sieved }),
      sieve: () =>
        new BtpsDocumentSieve({
          aboveBytes: 32,
          open: () => {
            const sink = new MemorySink();
            sinks.push(sink);
            return sink;
          },
        }),
    });
    const a = base64(400);
    const b = base64(100);
    const lines = framer.push(
      encoder.encode(`{"document":"${a}","id":1}\n{"id":2}\n{"document":"${b}"}\n`),
    );
    expect(lines).toHaveLength(3);
    expect(sinks).toHaveLength(2);
    expect(sinks[0]?.text).toBe(a);
    expect(sinks[1]?.text).toBe(b);
    expect(JSON.parse(lines[0]?.text as string).document).toBe(lines[0]?.sieved.document?.marker);
    expect(lines[1]?.text).toBe('{"id":2}');
    expect(lines[1]?.sieved).toEqual({});
    expect(framer.bufferedBytes).toBe(0);

    // Over the limit even though most of it went to the sink: the line is dropped and its sink aborted.
    framer.push(encoder.encode(`{"document":"${base64(600)}`));
    expect(sinks).toHaveLength(3);
    expect(framer.bufferedBytes).toBe(613);
    framer.push(encoder.encode(`${base64(600)}"}\n`));
    expect(framer.overflowed).toBe(true);
    expect(sinks[2]?.aborted).toBe(true);
  });
});
