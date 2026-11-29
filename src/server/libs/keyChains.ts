/**
 * @license
 * Copyright (c) 2025 Bhupendra Tamang
 * Licensed under the Apache License, Version 2.0
 * https://www.apache.org/licenses/LICENSE-2.0
 */

import {
  DEFAULT_KEY_CHAIN_MAX_CACHE_SECONDS,
  DEFAULT_RETIRED_KEY_GRACE_SECONDS,
  MAX_KEY_CHAIN_CACHE_SECONDS,
  MAX_OLD_KEY_VALID_SECONDS,
} from '@core/trust/keyChainTimes.js';

export {
  DEFAULT_KEY_CHAIN_MAX_CACHE_SECONDS,
  DEFAULT_RETIRED_KEY_GRACE_SECONDS,
  MAX_KEY_CHAIN_CACHE_SECONDS,
  MAX_OLD_KEY_VALID_SECONDS,
};

/**
 * Since 1.2: how long others may keep this server's identities' key chains, in seconds, which it
 * says on every answer that carries one (`maxCacheSeconds`): the most a revocation of its own
 * keys takes to reach them. A value it cannot use never stops the server: it is warned about and
 * replaced by the default (when not a whole number of 0 or more) or the most.
 */
export const resolveKeyChainCacheSeconds = (configured: number | undefined): number => {
  if (configured === undefined) return DEFAULT_KEY_CHAIN_MAX_CACHE_SECONDS;
  if (!Number.isInteger(configured) || configured < 0) {
    console.warn(
      `[BtpsServer] keyChainCacheSeconds ${configured} is not a whole number of seconds; using the default ${DEFAULT_KEY_CHAIN_MAX_CACHE_SECONDS}`,
    );
    return DEFAULT_KEY_CHAIN_MAX_CACHE_SECONDS;
  }
  if (configured > MAX_KEY_CHAIN_CACHE_SECONDS) {
    console.warn(
      `[BtpsServer] keyChainCacheSeconds ${configured} is above the most, ${MAX_KEY_CHAIN_CACHE_SECONDS}; using ${MAX_KEY_CHAIN_CACHE_SECONDS}`,
    );
    return MAX_KEY_CHAIN_CACHE_SECONDS;
  }
  return configured;
};
