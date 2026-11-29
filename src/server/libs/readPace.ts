/**
 * @license
 * Copyright (c) 2025 Bhupendra Tamang
 * Licensed under the Apache License, Version 2.0
 * https://www.apache.org/licenses/LICENSE-2.0
 */

/** Since 1.2: how long an artifact has to arrive, once let in, before its pace counts, unless the server sets `artifactReadGraceMs`. */
export const DEFAULT_ARTIFACT_READ_GRACE_MS = 30000;

/** Since 1.2: the slowest an artifact may arrive once its grace is spent, unless the server sets `minArtifactBytesPerSecond`: 64 KB/s. */
export const DEFAULT_MIN_ARTIFACT_BYTES_PER_SECOND = 65536;

/** The least either may be set to: a second of grace, and 1 KB/s. */
const MIN_GRACE_MS = 1000;
const MIN_BYTES_PER_SECOND = 1024;

/**
 * The pace a server holds an artifact to once it has a place (`maxArtifactsInFlight`): its grace,
 * and a millisecond more for every `minBytesPerSecond / 1000` bytes it has sent. A peer that sends
 * slower is cut off and its place freed, so it cannot hold one by trickling a byte at a time. A
 * value the server cannot use never stops it: it is warned about and replaced by the default (when
 * not a whole number) or the least.
 */
export const resolveReadPace = (
  graceMs: number | undefined,
  minBytesPerSecond: number | undefined,
): { graceMs: number; minBytesPerSecond: number } => {
  const usable = (value: number | undefined, name: string, fallback: number, least: number) => {
    if (value === undefined) return fallback;
    if (!Number.isInteger(value)) {
      console.warn(
        `[BtpsServer] ${name} ${value} is not a whole number; using the default ${fallback}`,
      );
      return fallback;
    }
    if (value < least) {
      console.warn(`[BtpsServer] ${name} ${value} is below the minimum ${least}; using ${least}`);
      return least;
    }
    return value;
  };
  return {
    graceMs: usable(graceMs, 'artifactReadGraceMs', DEFAULT_ARTIFACT_READ_GRACE_MS, MIN_GRACE_MS),
    minBytesPerSecond: usable(
      minBytesPerSecond,
      'minArtifactBytesPerSecond',
      DEFAULT_MIN_ARTIFACT_BYTES_PER_SECOND,
      MIN_BYTES_PER_SECOND,
    ),
  };
};
