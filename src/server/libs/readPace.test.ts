/**
 * @license
 * Copyright (c) 2025 Bhupendra Tamang
 * Licensed under the Apache License, Version 2.0
 * https://www.apache.org/licenses/LICENSE-2.0
 */

import { describe, expect, it } from 'vitest';
import { ARTIFACT_READ_GRACE_MS, MIN_ARTIFACT_BYTES_PER_SECOND } from './readPace.js';

describe('the read pace, since 1.2', () => {
  it('is the protocol’s, the same at every server: 30 seconds of grace, then 64 KB/s', () => {
    expect([ARTIFACT_READ_GRACE_MS, MIN_ARTIFACT_BYTES_PER_SECOND]).toEqual([30_000, 65_536]);
  });
});
