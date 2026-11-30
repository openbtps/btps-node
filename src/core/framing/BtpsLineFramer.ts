/**
 * @license
 * Copyright (c) 2025 Bhupendra Tamang
 * Licensed under the Apache License, Version 2.0
 * https://www.apache.org/licenses/LICENSE-2.0
 */

import { BTPErrorException } from '@core/error/index.js';
import { BTP_ERROR_UNKNOWN } from '@core/error/constant.js';
import type { BTPLineFramer, BTPLineFramerOptions, BTPLineSieve } from './types.js';

const NEWLINE = 0x0a;
const CARRIAGE_RETURN = 0x0d;
const UTF8 = new TextDecoder('utf-8');

/** Only the SDK makes a framer, so options it cannot use are the SDK's own mistake, never a sender's. */
const refuse = (detail: string): BTPErrorException =>
  new BTPErrorException({
    ...BTP_ERROR_UNKNOWN,
    message: `Line framer options are not usable: ${detail}`,
  });

/** A line's bytes as UTF-8 text, a carriage return before the newline taken off, as BTPS sends them. */
export const utf8Line = (line: Uint8Array): string =>
  UTF8.decode(line[line.length - 1] === CARRIAGE_RETURN ? line.subarray(0, -1) : line);

/**
 * Since 1.2, internal to the SDK: cuts bytes into lines, in time and memory that grow with the
 * line, not its square. What the server and the client read each connection with, in place of
 * split2; not exported.
 *
 * The bytes of a line not yet ended are kept as the pieces they came in. Only each new piece is
 * searched for the delimiter, and a line's pieces are joined once, when it ends. A line that passes
 * `maxLineBytes` is never joined: from then on nothing more is kept or returned until `reset()`, so
 * a peer cannot make it hold more than the limit. No I/O and no stream: it works wherever bytes are
 * (`lineFramerStream` puts one on a Node stream).
 *
 * With a `sieve`, each line's bytes pass through a sieve of its own before they are held, and the
 * framer holds what the sieve gives back: a part of the line can be put elsewhere as it comes
 * (`BtpsDocumentSieve` writes a large document to a file), and `maxLineBytes` still counts every byte.
 */
export class BtpsLineFramer<T, S = undefined> implements BTPLineFramer<T> {
  readonly #decode: (line: Uint8Array, sieved: S) => T;
  readonly #maxLineBytes: number;
  readonly #delimiter: number;
  readonly #sieve: (() => BTPLineSieve<S>) | undefined;
  #pieces: Uint8Array[] = [];
  /** Bytes held, the pieces' sum. */
  #held = 0;
  /** Bytes of the line so far, held or sieved away. */
  #size = 0;
  #overflowed = false;
  #lineSieve: BTPLineSieve<S> | undefined;

  /** A framer whose lines are UTF-8 text, a carriage return before the newline taken off, as BTPS sends them. */
  static utf8(
    options: Omit<BTPLineFramerOptions<string>, 'decode' | 'delimiter' | 'sieve'> = {},
  ): BtpsLineFramer<string> {
    return new BtpsLineFramer<string>({ ...options, decode: utf8Line });
  }

  constructor(options: BTPLineFramerOptions<T, S>) {
    const { decode, maxLineBytes = Number.POSITIVE_INFINITY, delimiter = NEWLINE, sieve } = options;
    if (typeof decode !== 'function') throw refuse('decode must be a function');
    if (
      maxLineBytes !== Number.POSITIVE_INFINITY &&
      (!Number.isSafeInteger(maxLineBytes) || maxLineBytes < 1)
    ) {
      throw refuse('maxLineBytes must be a whole number above 0');
    }
    if (!Number.isInteger(delimiter) || delimiter < 0 || delimiter > 0xff)
      throw refuse('delimiter must be one byte');
    if (sieve !== undefined && typeof sieve !== 'function')
      throw refuse('sieve must be a function');
    this.#decode = decode;
    this.#maxLineBytes = maxLineBytes;
    this.#delimiter = delimiter;
    this.#sieve = sieve;
  }

  get bufferedBytes(): number {
    return this.#size;
  }

  get overflowed(): boolean {
    return this.#overflowed;
  }

  get delimiter(): number {
    return this.#delimiter;
  }

  get drain(): Promise<void> | undefined {
    return this.#lineSieve?.drain;
  }

  push(chunk: Uint8Array): readonly T[] {
    if (this.#overflowed) return [];
    const lines: T[] = [];
    let from = 0;
    for (
      let end = chunk.indexOf(this.#delimiter);
      end !== -1;
      end = chunk.indexOf(this.#delimiter, from)
    ) {
      if (!this.#hold(chunk.subarray(from, end))) return lines;
      lines.push(this.#take());
      from = end + 1;
    }
    this.#hold(chunk.subarray(from));
    return lines;
  }

  end(): readonly T[] {
    if (this.#overflowed || this.#size === 0) {
      this.reset();
      return [];
    }
    const last = this.#take();
    return [last];
  }

  reset(): void {
    this.#lineSieve?.abort();
    this.#lineSieve = undefined;
    this.#pieces = [];
    this.#held = 0;
    this.#size = 0;
    this.#overflowed = false;
  }

  /**
   * Keeps a copy of `piece` as part of the line not yet ended, so a caller may reuse what it gave; false, keeping
   * nothing more, once that passes the limit.
   */
  #hold(piece: Uint8Array): boolean {
    if (this.#size + piece.length > this.#maxLineBytes) {
      this.#lineSieve?.abort();
      this.#lineSieve = undefined;
      this.#pieces = [];
      this.#held = 0;
      this.#size = 0;
      this.#overflowed = true;
      return false;
    }
    if (piece.length === 0) return true;
    this.#size += piece.length;
    if (this.#sieve) {
      this.#lineSieve ??= this.#sieve();
      piece = this.#lineSieve.take(piece);
      if (piece.length === 0) return true;
    }
    this.#pieces.push(new Uint8Array(piece));
    this.#held += piece.length;
    return true;
  }

  /** The line held, joined once and decoded; nothing is held after it. */
  #take(): T {
    const line =
      this.#pieces.length === 1
        ? (this.#pieces[0] as Uint8Array)
        : joined(this.#pieces, this.#held);
    // A line of nothing (an empty line, or every byte sieved away) still has a sieve to end.
    const sieve = this.#lineSieve ?? this.#sieve?.();
    this.#lineSieve = undefined;
    this.#pieces = [];
    this.#held = 0;
    this.#size = 0;
    return this.#decode(line, (sieve ? sieve.end() : undefined) as S);
  }
}

/** `pieces` as one array of `size` bytes. */
const joined = (pieces: readonly Uint8Array[], size: number): Uint8Array => {
  const line = new Uint8Array(size);
  let at = 0;
  for (const piece of pieces) {
    line.set(piece, at);
    at += piece.length;
  }
  return line;
};
