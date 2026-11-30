/**
 * @license
 * Copyright (c) 2025 Bhupendra Tamang
 * Licensed under the Apache License, Version 2.0
 * https://www.apache.org/licenses/LICENSE-2.0
 */

import { randomUUID } from 'crypto';
import { BTPErrorException } from '@core/error/index.js';
import { BTP_ERROR_VALIDATION } from '@core/error/constant.js';

/** How long a piece of a line is at most, in UTF-16 code units, unless one member name is longer. */
export const BTP_LINE_PIECE_LENGTH = 1 << 20;

/** What JSON.stringify leaves out of an object, and writes in an array as null. */
const omitted = (value: unknown): boolean =>
  value === undefined || typeof value === 'function' || typeof value === 'symbol';

/** Written by JSON.stringify as it is, never member by member: a value with toJSON, a primitive, a boxed one. */
const whole = (value: unknown): boolean =>
  value === null ||
  typeof value !== 'object' ||
  typeof (value as { toJSON?: unknown }).toJSON === 'function' ||
  value instanceof Number ||
  value instanceof String ||
  value instanceof Boolean;

/** A string as JSON, a slice at a time, never between the two halves of a character outside the BMP. */
function* stringPieces(text: string, size: number): Generator<string> {
  if (text.length <= size) {
    yield JSON.stringify(text);
    return;
  }
  yield '"';
  for (let at = 0; at < text.length; ) {
    let end = Math.min(at + size, text.length);
    const last = text.charCodeAt(end - 1);
    if (end < text.length && last >= 0xd800 && last <= 0xdbff) end--;
    yield JSON.stringify(text.slice(at, end)).slice(1, -1);
    at = end;
  }
  yield '"';
}

/** `value` as JSON.stringify writes it, in pieces: each string in slices of itself, never one text of the whole. */
function* jsonPieces(value: unknown, size: number, seen: Set<object>): Generator<string> {
  if (typeof value === 'string') {
    yield* stringPieces(value, size);
    return;
  }
  if (whole(value)) {
    yield JSON.stringify(value);
    return;
  }
  const container = value as object;
  if (seen.has(container)) {
    throw new BTPErrorException(BTP_ERROR_VALIDATION, {
      cause: 'an artifact cannot contain itself',
    });
  }
  seen.add(container);
  if (Array.isArray(container)) {
    yield '[';
    for (const [index, item] of container.entries()) {
      if (index > 0) yield ',';
      if (omitted(item)) yield 'null';
      else yield* jsonPieces(item, size, seen);
    }
    yield ']';
  } else {
    yield '{';
    let first = true;
    for (const [name, item] of Object.entries(container)) {
      if (omitted(item)) continue;
      yield `${first ? '' : ','}${JSON.stringify(name)}:`;
      first = false;
      yield* jsonPieces(item, size, seen);
    }
    yield '}';
  }
  seen.delete(container);
}

/**
 * One artifact's line, `JSON.stringify(artifact) + '\n'`, in pieces of about `size` UTF-16 code units: small members
 * gathered into one piece, a long string cut into slices of itself. The pieces join to exactly that line; no more of
 * it is ever text at once than one piece, so an artifact carrying tens of megabytes is never held twice to be sent.
 */
export function* linePieces(
  artifact: unknown,
  size: number = BTP_LINE_PIECE_LENGTH,
): Generator<string> {
  let gathered = '';
  for (const piece of jsonPieces(artifact, size, new Set())) {
    if (gathered.length > 0 && gathered.length + piece.length > size) {
      yield gathered;
      gathered = '';
    }
    gathered += piece;
  }
  yield `${gathered}\n`;
}

/** A piece of base64 text: what an encrypted document is made of. */
const BASE64_PIECE = /^[A-Za-z0-9+/]*={0,2}$/;

/**
 * An encrypted artifact's line with its `document` written from `document`, its text in pieces (as
 * encryptBtpPayloadStream gives it, or as read back from where it was kept): the same line as linePieces of the
 * artifact with that text as its document, never holding the text whole. Each piece must be base64, with padding only
 * at its very end; anything else throws a `BTPErrorException` before it is written.
 */
export async function* linePiecesWithDocument(
  artifact: Record<string, unknown>,
  document: AsyncIterable<string> | Iterable<string>,
  size: number = BTP_LINE_PIECE_LENGTH,
): AsyncGenerator<string> {
  const word = `document-${randomUUID()}`;
  const [before, after] = [...linePieces({ ...artifact, document: word }, Number.MAX_SAFE_INTEGER)]
    .join('')
    .split(`"${word}"`);
  if (before === undefined || after === undefined) {
    throw new BTPErrorException(BTP_ERROR_VALIDATION, {
      cause: 'the document has no place in its line',
    });
  }
  yield `${before}"`;
  let padded = false;
  for await (const piece of document) {
    if (piece.length === 0) continue;
    if (padded || !BASE64_PIECE.test(piece)) {
      throw new BTPErrorException(BTP_ERROR_VALIDATION, {
        cause: 'an encrypted document is base64 text',
      });
    }
    if (piece.endsWith('=')) padded = true;
    for (let at = 0; at < piece.length; at += size) yield piece.slice(at, at + size);
  }
  yield `"${after}`;
}
