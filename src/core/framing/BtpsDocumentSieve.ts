/**
 * @license
 * Copyright (c) 2025 Bhupendra Tamang
 * Licensed under the Apache License, Version 2.0
 * https://www.apache.org/licenses/LICENSE-2.0
 */

import { randomUUID } from 'crypto';
import type { BTPDocumentSink, BTPLineSieve, BTPSievedDocument, BTPSievedLine } from './types.js';

const QUOTE = 0x22;
const BACKSLASH = 0x5c;
const LEFT_BRACE = 0x7b;
const RIGHT_BRACE = 0x7d;
const LEFT_BRACKET = 0x5b;
const RIGHT_BRACKET = 0x5d;
const COLON = 0x3a;
const COMMA = 0x2c;
const EQUALS = 0x3d;

const DOCUMENT = new TextEncoder().encode('document');
/** A member name longer than this is not `document`, so its bytes are not kept. */
const LONGEST_NAME = DOCUMENT.length;

/** Which bytes are base64's alphabet or its padding. */
const BASE64 = new Uint8Array(256);
for (const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=')
  BASE64[c.charCodeAt(0)] = 1;

const EMPTY = new Uint8Array(0);

/** Since 1.2: what a `BtpsDocumentSieve` is given. */
export interface BTPDocumentSieveOptions {
  /** A `document` string of more bytes than this is taken out of its line; one of this many or fewer is held in it. */
  aboveBytes: number;
  /** Where the taken document goes: asked once, when a document passes `aboveBytes`. */
  open: () => BTPDocumentSink;
}

/**
 * Since 1.2, internal to the SDK: reads one line of JSON as its bytes come and takes its top-level
 * `document` out of it when that is a string of more than `aboveBytes`, so the framer never holds it.
 * The string's bytes go to a sink as they come, and a word stands in the line in their place
 * (`BTPSievedDocument.marker`). Everything else passes through unchanged, so a line without such a
 * document, a line that is not an object, and a line that is not JSON come out as they went in: it
 * takes nothing else out, decides nothing, and leaves `JSON.parse` to refuse what it refuses.
 *
 * Only the top-level member named `document` is read this way, written as `"document"` with no escape
 * (as every BTPS sender writes it). A `document` that is an object or an array, as an unencrypted
 * document is, passes through whole: this is for the encrypted document, which travels as one string.
 */
export class BtpsDocumentSieve implements BTPLineSieve<BTPSievedLine> {
  readonly #aboveBytes: number;
  readonly #open: () => BTPDocumentSink;

  // Where in the JSON the reader is.
  #depth = 0;
  #inString = false;
  #escaped = false;
  /** The line is an object (not an array, a scalar, or nothing yet). */
  #object = false;
  /** In the top-level object: the next string is a member's name. */
  #nameNext = true;
  /** The name being read, when it could still be `document`; null once it cannot. */
  #name: number[] | null = null;
  #readingName = false;
  /** The member whose value comes next is `document`. */
  #atDocument = false;

  // The document string being read.
  #candidate = false;
  #held: Uint8Array[] = [];
  #heldBytes = 0;
  #sink: BTPDocumentSink | undefined;
  #byteLength = 0;
  #sawEscape = false;
  #alphabet = true;
  #equals = 0;
  #afterEquals = false;
  #units = 0;
  #drain: Promise<void> | undefined;
  #document: BTPSievedDocument | undefined;
  #ended = false;

  constructor(options: BTPDocumentSieveOptions) {
    this.#aboveBytes = options.aboveBytes;
    this.#open = options.open;
  }

  get drain(): Promise<void> | undefined {
    return this.#drain;
  }

  take(piece: Uint8Array): Uint8Array {
    if (this.#ended) return EMPTY;
    const n = piece.length;
    // What the framer holds of this piece: runs of it passed through, and what stands in for a document.
    let out: Uint8Array[] | undefined;
    let passFrom = 0;
    const cut = (at: number) => {
      out ??= [];
      if (at > passFrom) out.push(piece.subarray(passFrom, at));
    };
    let i = 0;
    while (i < n) {
      if (this.#inString) {
        if (this.#candidate) {
          const end = this.#content(piece, i, n);
          if (end === n) {
            // The string goes on in the next piece: nothing of its content is held in the line.
            cut(i);
            passFrom = n;
            break;
          }
          // Closed: what stands in the line for the string, its quotes included.
          cut(i);
          out?.push(this.#close());
          passFrom = end + 1;
          i = end + 1;
          this.#inString = false;
          this.#candidate = false;
          continue;
        }
        i = this.#skipString(piece, i, n);
        continue;
      }
      const byte = piece[i] as number;
      switch (byte) {
        case QUOTE:
          this.#inString = true;
          this.#escaped = false;
          if (this.#depth === 1 && this.#object) {
            if (this.#nameNext) {
              this.#readingName = true;
              this.#name = [];
            } else if (this.#atDocument) {
              // The document is a string: its opening quote is not held; #close gives both quotes back.
              this.#candidate = true;
              this.#atDocument = false;
              cut(i);
              passFrom = i + 1;
            }
          }
          break;
        case LEFT_BRACE:
        case LEFT_BRACKET:
          this.#depth++;
          if (this.#depth === 1) {
            this.#object = byte === LEFT_BRACE;
            this.#nameNext = this.#object;
          }
          this.#atDocument = false;
          break;
        case RIGHT_BRACE:
        case RIGHT_BRACKET:
          this.#depth--;
          break;
        case COLON:
          if (this.#depth === 1) this.#nameNext = false;
          break;
        case COMMA:
          if (this.#depth === 1) {
            this.#nameNext = true;
            this.#atDocument = false;
          }
          break;
        default:
          // Whitespace, or part of a number or a literal: not a string, so not a document.
          if (this.#depth === 1 && !this.#nameNext && byte > 0x20) this.#atDocument = false;
      }
      i++;
    }
    if (out === undefined) return piece;
    if (passFrom < n) out.push(piece.subarray(passFrom, n));
    return out.length === 1 ? (out[0] as Uint8Array) : joined(out);
  }

  end(): BTPSievedLine {
    if (this.#ended) return {};
    this.#ended = true;
    if (this.#candidate) {
      // The line ended inside its document string: not JSON. The framer's line is refused as such.
      this.#sink?.abort();
      this.#held = [];
      return {};
    }
    return this.#document ? { document: this.#document } : {};
  }

  abort(): void {
    if (this.#ended) return;
    this.#ended = true;
    this.#sink?.abort();
    this.#document?.sink.abort();
    this.#held = [];
  }

  /**
   * A string that is not the document, from `i`: its bytes to its closing quote, skipped; a member's
   * name of the top-level object gathered while it could be `document`. Where to go on from.
   */
  #skipString(piece: Uint8Array, i: number, n: number): number {
    while (i < n) {
      const byte = piece[i] as number;
      if (this.#escaped) {
        this.#escaped = false;
        this.#name = null;
      } else if (byte === BACKSLASH) {
        this.#escaped = true;
        this.#name = null;
      } else if (byte === QUOTE) {
        this.#inString = false;
        if (this.#readingName) {
          this.#readingName = false;
          this.#atDocument = this.#name !== null && sameBytes(this.#name, DOCUMENT);
          this.#name = null;
        }
        return i + 1;
      } else if (this.#name !== null) {
        if (this.#name.length < LONGEST_NAME) this.#name.push(byte);
        else this.#name = null;
      }
      i++;
    }
    return n;
  }

  /**
   * The document string's content from `i`: as far as its closing quote, or the end of the piece.
   * Held, or written to the sink once it has passed `aboveBytes`. Where the closing quote is, or `n`.
   */
  #content(piece: Uint8Array, i: number, n: number): number {
    let end = i;
    let escaped = this.#escaped;
    let alphabet = this.#alphabet;
    let equals = this.#equals;
    let afterEquals = this.#afterEquals;
    let units = this.#units;
    for (; end < n; end++) {
      const byte = piece[end] as number;
      if (escaped) {
        escaped = false;
      } else if (byte === BACKSLASH) {
        escaped = true;
        this.#sawEscape = true;
      } else if (byte === QUOTE) {
        break;
      }
      if (BASE64[byte] === 0) alphabet = false;
      else if (byte === EQUALS) equals++;
      else if (equals > 0) afterEquals = true;
      if (byte < 0x80 || (byte & 0xc0) !== 0x80) units += byte >= 0xf0 ? 2 : 1;
    }
    this.#escaped = escaped;
    this.#alphabet = alphabet;
    this.#equals = equals;
    this.#afterEquals = afterEquals;
    this.#units = units;
    if (end > i) this.#put(piece.subarray(i, end));
    return end;
  }

  /** Content bytes: held while the string may yet be small, written to the sink once it is not. */
  #put(bytes: Uint8Array): void {
    this.#byteLength += bytes.length;
    if (this.#sink) {
      this.#write(bytes);
      return;
    }
    if (this.#byteLength <= this.#aboveBytes) {
      this.#held.push(new Uint8Array(bytes));
      this.#heldBytes += bytes.length;
      return;
    }
    this.#sink = this.#open();
    for (const held of this.#held) this.#write(held);
    this.#held = [];
    this.#heldBytes = 0;
    this.#write(bytes);
  }

  #write(bytes: Uint8Array): void {
    const sink = this.#sink as BTPDocumentSink;
    if (!sink.write(bytes) && this.#drain === undefined) {
      this.#drain = sink.drain().finally(() => {
        this.#drain = undefined;
      });
    }
  }

  /** The document string closed: what stands in the line for it, quotes included. */
  #close(): Uint8Array {
    const sink = this.#sink;
    if (sink === undefined) {
      // Never passed aboveBytes: held in the line as it was.
      const small = new Uint8Array(this.#heldBytes + 2);
      small[0] = QUOTE;
      let at = 1;
      for (const held of this.#held) {
        small.set(held, at);
        at += held.length;
      }
      small[at] = QUOTE;
      this.#held = [];
      this.#heldBytes = 0;
      return small;
    }
    const marker = `btps-document-on-disk-${randomUUID()}`;
    const written = sink.end();
    // A sink that fails is told to whoever awaits `written`; nothing is unhandled meanwhile.
    written.catch(() => undefined);
    this.#document = {
      marker,
      sink,
      written,
      byteLength: this.#byteLength,
      escaped: this.#sawEscape,
      base64:
        !this.#sawEscape &&
        this.#alphabet &&
        !this.#afterEquals &&
        this.#equals <= 2 &&
        this.#byteLength > 0 &&
        this.#byteLength % 4 === 0,
      length: this.#sawEscape ? 0 : this.#units,
    };
    this.#sink = undefined;
    return new TextEncoder().encode(`"${marker}"`);
  }
}

const sameBytes = (a: readonly number[], b: Uint8Array): boolean =>
  a.length === b.length && a.every((byte, i) => byte === b[i]);

const joined = (parts: readonly Uint8Array[]): Uint8Array => {
  const line = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    line.set(part, at);
    at += part.length;
  }
  return line;
};
