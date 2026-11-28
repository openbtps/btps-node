/**
 * @license
 * Copyright (c) 2025 Bhupendra Tamang
 * Licensed under the Apache License, Version 2.0
 * https://www.apache.org/licenses/LICENSE-2.0
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_ARTIFACT_READ_GRACE_MS,
  DEFAULT_MIN_ARTIFACT_BYTES_PER_SECOND,
  resolveReadPace,
} from './readPace.js';

describe('resolveReadPace', () => {
  afterEach(() => vi.restoreAllMocks());

  it('is 30 seconds of grace and 64 KB/s when nothing is set, and a usable value as given', () => {
    expect(resolveReadPace(undefined, undefined)).toEqual({
      graceMs: DEFAULT_ARTIFACT_READ_GRACE_MS,
      minBytesPerSecond: DEFAULT_MIN_ARTIFACT_BYTES_PER_SECOND,
    });
    expect([DEFAULT_ARTIFACT_READ_GRACE_MS, DEFAULT_MIN_ARTIFACT_BYTES_PER_SECOND]).toEqual([
      30000, 65536,
    ]);
    expect(resolveReadPace(5000, 2048)).toEqual({ graceMs: 5000, minBytesPerSecond: 2048 });
  });

  it('warns and uses the least for a value below it, and the default for one not whole', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(resolveReadPace(10, 1)).toEqual({ graceMs: 1000, minBytesPerSecond: 1024 });
    expect(resolveReadPace(1.5, Number.NaN)).toEqual({
      graceMs: DEFAULT_ARTIFACT_READ_GRACE_MS,
      minBytesPerSecond: DEFAULT_MIN_ARTIFACT_BYTES_PER_SECOND,
    });
    expect(warn).toHaveBeenCalledTimes(4);
  });
});
