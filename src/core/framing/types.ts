/**
 * @license
 * Copyright (c) 2025 Bhupendra Tamang
 * Licensed under the Apache License, Version 2.0
 * https://www.apache.org/licenses/LICENSE-2.0
 */

/**
 * Since 1.2, internal to the SDK: what cuts a stream of bytes into lines, one artifact to a line.
 * `lineFramerStream` takes any implementation of it; the server and the client use `BtpsLineFramer`.
 */
export interface BTPLineFramer<T> {
  /**
   * Takes the next bytes. Returns every line they complete, in order, without its delimiter.
   * Once a line passes the limit, returns the lines before it and nothing more until `reset()`
   * (or `end()`, which resets).
   */
  push(chunk: Uint8Array): readonly T[];
  /** The input has ended: the last line, when it had no delimiter after it; then it starts afresh, as `reset()`. */
  end(): readonly T[];
  /** Forgets what it holds and starts afresh, as for a new connection. */
  reset(): void;
  /** Bytes held of the line not yet ended. */
  readonly bufferedBytes: number;
  /** Whether a line has passed the limit since the last `reset()`. */
  readonly overflowed: boolean;
  /** The byte that ends a line. */
  readonly delimiter: number;
  /**
   * Bytes taken but not yet put where they go (a sieve writing a line's part elsewhere): the caller
   * waits for it before pushing more, so TCP slows the peer. Undefined when nothing waits.
   */
  readonly drain?: Promise<void> | undefined;
}

/**
 * Since 1.2: takes part of a line out as it is read, so the framer never holds it. Made once for
 * each line (`BTPLineFramerOptions.sieve`); given the line's bytes in the pieces they come, in
 * order; told once when the line ends or is dropped. `BtpsDocumentSieve` is the one the server uses.
 */
export interface BTPLineSieve<S> {
  /** Takes the next bytes of the line. Returns what the framer holds of them: as many, fewer, or a stand-in. */
  take(piece: Uint8Array): Uint8Array;
  /** The line ended: what the sieve made of it. Nothing more is taken. */
  end(): S;
  /** The line is dropped (over the limit, or the framer reset): what the sieve took is let go. */
  abort(): void;
  /** As `BTPLineFramer.drain`: bytes taken and still being put where they go. */
  readonly drain?: Promise<void> | undefined;
}

/**
 * Since 1.2: where a document sieved out of a line goes, as its bytes come (`BtpsDocumentSieve`). The
 * server gives one for each document, a file; the framing itself does no I/O.
 */
export interface BTPDocumentSink {
  /** The next bytes of the document, as they were on the wire inside its JSON string. False: wait for `drain()` before more. */
  write(bytes: Uint8Array): boolean;
  /** Settles once `write` may go on after it returned false. */
  drain(): Promise<void>;
  /** No more bytes: settles once everything written is where it goes. */
  end(): Promise<void>;
  /** The line was dropped before it ended: what was written is let go. */
  abort(): void;
}

/** Since 1.2: a line's `document` that `BtpsDocumentSieve` took out of it, and where it went. */
export interface BTPSievedDocument {
  /** The word that stands in the line where the document was: `JSON.parse(line).document === marker`. */
  marker: string;
  sink: BTPDocumentSink;
  /** Settles when the sink has everything, or fails as the sink failed. */
  written: Promise<void>;
  /** Bytes of the document's text as it was on the wire, inside its quotes. */
  byteLength: number;
  /**
   * Whether a backslash escape appeared in it: then the bytes are JSON, not the text itself, and are
   * decoded as `JSON.parse('"' + bytes + '"')` would. Never for an encrypted document, which is base64.
   */
  escaped: boolean;
  /** Whether the text is base64 as an encrypted document is: its alphabet, in fours, padded at most twice. */
  base64: boolean;
  /** The text's length in UTF-16 code units, as `string.length` has it; 0 when `escaped`. */
  length: number;
}

/** Since 1.2: what `BtpsDocumentSieve` made of a line: its document, when it took one out. */
export interface BTPSievedLine {
  document?: BTPSievedDocument;
}

/** Since 1.2: how a `BtpsLineFramer` frames, and what it makes of each line. */
export interface BTPLineFramerOptions<T, S = undefined> {
  /**
   * What a line's bytes become. Called once for each line, with its delimiter taken off, and, with
   * a `sieve`, what that line's sieve made of it.
   */
  decode: (line: Uint8Array, sieved: S) => T;
  /** The most bytes one line may hold, its delimiter not counted. A whole number above 0; no limit when not given. */
  maxLineBytes?: number;
  /** The byte that ends a line: 0x0a (`\n`) when not given. */
  delimiter?: number;
  /** A sieve for each line: part of a line is taken out as it comes, and the framer holds the rest. */
  sieve?: () => BTPLineSieve<S>;
}
