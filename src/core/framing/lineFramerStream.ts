/**
 * @license
 * Copyright (c) 2025 Bhupendra Tamang
 * Licensed under the Apache License, Version 2.0
 * https://www.apache.org/licenses/LICENSE-2.0
 */

import { Transform } from 'stream';
import type { BTPLineFramer } from './types.js';

/** Since 1.2: what `lineFramerStream` does beside framing. */
export interface BTPLineFramerStreamOptions {
  /**
   * Called once, when a line passes the framer's limit. The stream goes on taking bytes and drops
   * them, so a peer still sending is not stopped in the middle, and the caller can answer and end
   * the connection gently.
   */
  onOverflow?: () => void;
  /**
   * Asked before the first byte of each line is taken, so every line that comes out was let in
   * first, in order. A promise holds the line's bytes, and so the connection, until it settles:
   * nothing more is read and TCP slows the peer. False refuses the line.
   */
  admit?: () => boolean | Promise<boolean>;
  /**
   * Called once, when `admit` refuses a line. As after an overflow, the stream goes on taking bytes
   * and drops them, and lets no more lines in.
   */
  onRefused?: () => void;
  /**
   * With `admit`: how fast a line, once let in, must arrive. It has `graceMs`, and a millisecond
   * more for every `minBytesPerSecond / 1000` bytes it has sent. Slower, and `onTooSlow` is called,
   * once, and nothing more is taken: a peer cannot hold a line's place by sending a byte at a time.
   */
  pace?: { graceMs: number; minBytesPerSecond: number; onTooSlow: () => void };
}

/**
 * Since 1.2: `framer` on a Node stream. Bytes are written to it; each line comes out as one object,
 * decoded as the framer decodes it. It never throws: a line too large is `onOverflow`'s to answer,
 * one refused `onRefused`'s. Use it with `stream.pipeline`, or pipe a socket into it.
 */
export function lineFramerStream<T>(
  framer: BTPLineFramer<T>,
  options: BTPLineFramerStreamOptions = {},
): Transform {
  const { admit } = options;
  let told = false;
  const tell = (): void => {
    if (told || !framer.overflowed) return;
    told = true;
    options.onOverflow?.();
  };
  // Whether the line being read was let in; once one is refused, or too slow, no more are.
  let open = false;
  let refused = false;

  // The line being read: when it was let in, how much of it has come, and when it is due.
  const { pace } = options;
  let startedAt = 0;
  let sent = 0;
  let due: NodeJS.Timeout | undefined;
  const stopClock = (): void => {
    clearTimeout(due);
    due = undefined;
  };
  const wind = (): void => {
    if (!pace) return;
    stopClock();
    const allowed = pace.graceMs + (sent * 1000) / pace.minBytesPerSecond;
    due = setTimeout(
      () => {
        due = undefined;
        // Not reading is this side's doing, never the peer's: its clock starts again.
        if (stream.isPaused() || stream.readableLength >= stream.readableHighWaterMark) {
          startedAt = Date.now();
          sent = 0;
          wind();
          return;
        }
        refused = true;
        pace.onTooSlow();
      },
      Math.max(0, startedAt + allowed - Date.now()),
    );
    due.unref();
  };

  /** `chunk` a line at a time, each line let in before its first byte reaches the framer. */
  const take = async (
    stream: Transform,
    chunk: Uint8Array,
    letIn: () => boolean | Promise<boolean>,
  ): Promise<void> => {
    let rest = chunk;
    while (rest.length > 0 && !refused && !framer.overflowed) {
      if (!open) {
        if (!(await letIn())) {
          refused = true;
          options.onRefused?.();
          return;
        }
        open = true;
        startedAt = Date.now();
        sent = 0;
      }
      const end = rest.indexOf(framer.delimiter);
      const piece = end === -1 ? rest : rest.subarray(0, end + 1);
      for (const line of framer.push(piece)) stream.push(line);
      tell();
      // Part of the line still being put elsewhere: nothing more is taken until it is.
      if (framer.drain) await framer.drain;
      if (end === -1) {
        sent += piece.length;
        if (framer.overflowed) stopClock();
        else wind();
        return;
      }
      stopClock();
      open = false;
      rest = rest.subarray(end + 1);
    }
  };

  const stream = new Transform({
    readableObjectMode: true,
    transform(chunk: Uint8Array, _encoding, callback) {
      if (!admit) {
        for (const line of framer.push(chunk)) this.push(line);
        tell();
        const { drain } = framer;
        if (drain) drain.then(() => callback(), callback);
        else callback();
        return;
      }
      take(this, chunk, admit).then(() => callback(), callback);
    },
    flush(callback) {
      stopClock();
      for (const line of framer.end()) this.push(line);
      callback();
    },
  });
  stream.on('close', stopClock);
  return stream;
}
