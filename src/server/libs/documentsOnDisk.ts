/**
 * @license
 * Copyright (c) 2025 Bhupendra Tamang
 * Licensed under the Apache License, Version 2.0
 * https://www.apache.org/licenses/LICENSE-2.0
 */

/*
 * Since 1.2: an encrypted document written to a file as it arrives, in place of being held in memory
 * (`BtpsServerOptions.documentsOnDisk`). `BtpsDocumentSieve` takes the document's bytes out of the
 * line as they come and gives them to a sink made here, a file; what the server hands its middleware
 * and handlers is a `BTPDocumentOnDisk` that reads that file a piece at a time.
 */

import { randomUUID } from 'crypto';
import fs from 'fs';
import { once } from 'events';
import os from 'os';
import path from 'path';
import type { BTPDocumentSink, BTPSievedDocument } from '@core/framing/types.js';
import type { BTPDocumentOnDisk } from '@core/server/types.js';

/** A `document` string of more bytes than this is written to disk unless the server says otherwise: 1 MiB. */
export const DEFAULT_DOCUMENTS_ON_DISK_ABOVE_BYTES = 1 << 20;
/** The least a server may set `aboveBytes` to: 4 KiB. Below it, every trust request would go to disk for nothing. */
export const MIN_DOCUMENTS_ON_DISK_ABOVE_BYTES = 4096;
/**
 * How much of the file one piece of its text is, and how much the file's streams buffer: 64 KiB. V8 keeps a string
 * or a buffer past about 128 KB in its large-object space, freed only by a full collection, so pieces of 1 MiB piled up
 * between collections (measured 2026-11-30: four 50 MB artifacts at once held about 90 MB of dead buffers at their
 * peak); pieces this size are young-generation garbage, collected cheaply.
 */
const PIECE_BYTES = 1 << 16;

/** Since 1.2: `BtpsServerOptions.documentsOnDisk`. */
export interface BTPDocumentsOnDiskOptions {
  /** A `document` string of more bytes than this goes to disk. Default 1 MiB, minimum 4096. */
  aboveBytes?: number;
  /** The directory the files are written to. Default: the system's temporary directory. */
  dir?: string;
}

export interface BTPDocumentsOnDisk {
  aboveBytes: number;
  dir: string;
}

/**
 * What the server uses: nothing when the option is not given, so nothing changes for a server that
 * has not asked. A value it cannot use never stops the server: it is warned about and replaced.
 */
export const resolveDocumentsOnDisk = (
  configured: BTPDocumentsOnDiskOptions | undefined,
): BTPDocumentsOnDisk | undefined => {
  if (configured === undefined) return undefined;
  let aboveBytes = configured.aboveBytes ?? DEFAULT_DOCUMENTS_ON_DISK_ABOVE_BYTES;
  if (!Number.isInteger(aboveBytes)) {
    console.warn(
      `[BtpsServer] documentsOnDisk.aboveBytes ${aboveBytes} is not a whole number; using the default ${DEFAULT_DOCUMENTS_ON_DISK_ABOVE_BYTES}`,
    );
    aboveBytes = DEFAULT_DOCUMENTS_ON_DISK_ABOVE_BYTES;
  } else if (aboveBytes < MIN_DOCUMENTS_ON_DISK_ABOVE_BYTES) {
    console.warn(
      `[BtpsServer] documentsOnDisk.aboveBytes ${aboveBytes} is below the minimum ${MIN_DOCUMENTS_ON_DISK_ABOVE_BYTES}; using ${MIN_DOCUMENTS_ON_DISK_ABOVE_BYTES}`,
    );
    aboveBytes = MIN_DOCUMENTS_ON_DISK_ABOVE_BYTES;
  }
  let dir = configured.dir ?? os.tmpdir();
  if (typeof dir !== 'string' || dir === '') {
    console.warn(`[BtpsServer] documentsOnDisk.dir is not a path; using the temporary directory`);
    dir = os.tmpdir();
  }
  return { aboveBytes, dir };
};

/** The sink `BtpsDocumentSieve` writes a document to: a new file under `dir`, read by nobody else. */
export interface BTPDocumentFileSink extends BTPDocumentSink {
  readonly path: string;
}

/**
 * A file for one document, written as its bytes come. Its name is random, and it is made only if it
 * does not exist. Removed by `abort`, or by the `BTPDocumentOnDisk` made of it once the artifact is
 * answered.
 */
export const fileDocumentSink = (dir: string): BTPDocumentFileSink => {
  const file = path.join(dir, `btps-document-${randomUUID()}`);
  const out = fs.createWriteStream(file, { flags: 'wx', mode: 0o600, highWaterMark: PIECE_BYTES });
  let failed: Error | undefined;
  out.on('error', (error) => {
    failed = error;
  });
  return {
    path: file,
    write: (bytes) => (failed ? true : out.write(bytes)),
    drain: () =>
      failed
        ? Promise.resolve()
        : once(out, 'drain').then(
            () => undefined,
            () => undefined,
          ),
    end: () =>
      new Promise<void>((resolve, reject) => {
        out.end(() => {
          if (failed) reject(failed);
          else resolve();
        });
        // `end`'s callback does not run after a failure.
        out.once('error', reject);
      }),
    abort: () => {
      out.destroy();
      fs.rm(file, { force: true }, () => undefined);
    },
  };
};

/** The document the sieve took out of a line, as the server hands it on. */
export const documentOnDisk = (sieved: BTPSievedDocument, file: string): BTPDocumentOnDisk => ({
  onDisk: true,
  path: file,
  byteLength: sieved.byteLength,
  length: sieved.length,
  base64: sieved.base64,
  pieces: () => textPieces(file),
  stream: () => fs.createReadStream(file, { highWaterMark: PIECE_BYTES }),
  text: () => fs.promises.readFile(file, 'utf8'),
  discard: () => fs.promises.rm(file, { force: true }),
});

/**
 * A file's text in pieces of about PIECE_BYTES, never cutting a character. Read into one buffer used again for every
 * piece: a read stream would allocate a buffer a piece, and the file is read more than once for each artifact (its
 * signature, then whatever its handler does), so that garbage is not made at all.
 */
async function* textPieces(file: string): AsyncGenerator<string> {
  const decoder = new TextDecoder('utf-8');
  const buffer = Buffer.allocUnsafe(PIECE_BYTES);
  const handle = await fs.promises.open(file, 'r');
  try {
    for (;;) {
      const { bytesRead } = await handle.read(buffer, 0, PIECE_BYTES, null);
      if (bytesRead === 0) break;
      const text = decoder.decode(buffer.subarray(0, bytesRead), { stream: true });
      if (text.length > 0) yield text;
    }
  } finally {
    await handle.close();
  }
  const rest = decoder.decode();
  if (rest.length > 0) yield rest;
}

/**
 * A sieved document whose text had an escape in it, so its bytes are JSON rather than the text: read
 * back whole and decoded as `JSON.parse` would have, which is what the server did before. Never an
 * encrypted document's, which is base64.
 */
export const escapedDocumentText = async (file: string): Promise<string> => {
  const raw = await fs.promises.readFile(file, 'utf8');
  return JSON.parse(`"${raw}"`) as string;
};
