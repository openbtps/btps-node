/**
 * @license
 * Copyright (c) 2025 Bhupendra Tamang
 * Licensed under the Apache License, Version 2.0
 * https://www.apache.org/licenses/LICENSE-2.0
 */

/*
 * Since 1.2: how long a key chain's owner lets the world keep its old key and its chain. The
 * owner decides each, within the protocol's most; a server never sets them for others, so the
 * same artifact is taken, or refused, the same way everywhere.
 */

/** How long a key rotated away as planned still signs when its rotation names no `oldKeyValidSeconds`: 1 day. */
export const DEFAULT_RETIRED_KEY_GRACE_SECONDS = 86_400;

/** The most a rotation's `oldKeyValidSeconds` may be: 7 days. */
export const MAX_OLD_KEY_VALID_SECONDS = 604_800;

/** How long a key chain may be kept from a cache when its owner's host says nothing (`maxCacheSeconds`): 5 minutes. */
export const DEFAULT_KEY_CHAIN_MAX_CACHE_SECONDS = 300;

/** The most an owner's host may let a key chain be kept: 1 hour. Also the longest a revoked key can still be taken. */
export const MAX_KEY_CHAIN_CACHE_SECONDS = 3_600;

/** `seconds` as an owner's host may give it: a whole number from 0 to the most; the default otherwise. */
export const keyChainCacheSecondsOf = (seconds: unknown): number =>
  typeof seconds === 'number' && Number.isInteger(seconds) && seconds >= 0
    ? Math.min(seconds, MAX_KEY_CHAIN_CACHE_SECONDS)
    : DEFAULT_KEY_CHAIN_MAX_CACHE_SECONDS;
