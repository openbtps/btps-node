/**
 * @license
 * Copyright (c) 2025 Bhupendra Tamang
 * Licensed under the Apache License, Version 2.0
 * https://www.apache.org/licenses/LICENSE-2.0
 */

import { describe, expect, it } from 'vitest';
import { BTPS_FIELD_LIMITS } from './limits.js';
import { BTPS_FIELD_LIMITS as fromRoot } from '../../../index.js';
import { BTPS_FIELD_LIMITS as fromBoundView } from '../schemas/boundView.js';

describe('BTPS_FIELD_LIMITS', () => {
  it('is exported from the root and from @btps/sdk/boundview, the same numbers', () => {
    expect(fromRoot).toBe(BTPS_FIELD_LIMITS);
    expect(fromBoundView).toBe(BTPS_FIELD_LIMITS);
    expect(fromBoundView).toEqual(fromRoot);
  });

  it("holds a BoundView to rc.3.8's limits: a long invoice over about 30 pages", () => {
    expect(BTPS_FIELD_LIMITS.boundView).toMatchObject({
      json: 1_572_864,
      pageHeight: 40_000,
      position: 40_000,
      elements: 10_000,
      textElements: 5_000,
      breaks: 100,
    });
  });
});
