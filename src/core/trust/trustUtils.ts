/**
 * @license
 * Copyright (c) 2025 Bhupendra Tamang
 * Licensed under the Apache License, Version 2.0
 * https://www.apache.org/licenses/LICENSE-2.0
 */

import { createHash } from 'crypto';
import {
  BTP_ERROR_TRUST_ALREADY_ACTIVE,
  BTP_ERROR_TRUST_BLOCKED,
  BTP_ERROR_TRUST_NOT_ALLOWED,
  BTPErrorException,
} from '@core/error/index.js';
import { BTPTrustRecord } from './types.js';
import isEmpty from 'lodash/isEmpty.js';
import { AbstractTrustStore } from './storage/AbstractTrustStore.js';
import type { BTPPermissionName } from '@core/server/types.js';
import { trustGrantRefusal } from './permissions.js';

/**
 * Checks if a trust record is active.
 * Used in for artifact type other than TRUST_RES and TRUST_REQ
 * only allow message to be sent if trust record is active
 * @param trust - The trust record to check
 * @returns True if the trust record is active, false otherwise
 */
export const isTrustActive = (trust?: BTPTrustRecord): boolean => {
  if (isEmpty(trust)) return false;
  if (trust.status !== 'accepted') return false;
  if (trust.expiresAt && new Date(trust.expiresAt).getTime() < Date.now()) return false;
  return true;
};

/**
 * Validates a trust request.
 * Used in for artifact type TRUST_REQ
 * only allow message to be sent if trust record is not active
 * considers blocked and retryAfterDate as one can send new trust request after the retryAfterDate
 * Since 1.2, a change (`change: true`) is the one request an active trust takes,
 * one at a time: never while the receiver's record has a change pending, and
 * never without an active trust. Also since 1.2, a request may say it renews a
 * trust its sender ended (`renews`, that trust's request id): it is taken only
 * when the record is active and keeps that same `requestId`, so it works once
 * per trust; any other request with `renews` is refused, and a bare request on
 * an active trust stays refused (`BTP_ERROR_TRUST_ALREADY_ACTIVE`).
 * @param trust - The trust record to check
 * @param request - The request's envelope
 * @returns Object indicating validity and optional BTPS error
 */
export const validateTrustRequest = (
  trust?: BTPTrustRecord,
  request?: { change?: true; renews?: string },
): { isValid: boolean; error?: BTPErrorException } => {
  const notAllowed = (cause?: string) => ({
    isValid: false,
    error: new BTPErrorException(BTP_ERROR_TRUST_NOT_ALLOWED, cause ? { cause } : undefined),
  });
  const isActive = isTrustActive(trust);
  if (request?.change && request.renews !== undefined) {
    return notAllowed('a change renews nothing');
  }
  if (isActive && request?.change) {
    if (!trust?.permissions?.pendingChange) return { isValid: true, error: undefined };
    return notAllowed('a change is already pending on this trust');
  }
  if (request?.renews !== undefined) {
    // Since 1.2: a renewal names the active trust its sender ended, by that trust's request id.
    if (!isActive || !trust?.requestId || trust.requestId !== request.renews) {
      return notAllowed(`no active trust with request id ${request.renews} to renew`);
    }
  } else if (isActive) {
    return { isValid: false, error: new BTPErrorException(BTP_ERROR_TRUST_ALREADY_ACTIVE) };
  }
  if (request?.change) return notAllowed('a change is only to an active trust');

  if (trust?.status === 'blocked')
    return { isValid: false, error: new BTPErrorException(BTP_ERROR_TRUST_BLOCKED) };

  if (trust?.retryAfterDate && new Date(trust.retryAfterDate).getTime() > Date.now()) {
    return notAllowed();
  }

  return { isValid: true, error: undefined };
};

/**
 * Computes a globally unique, deterministic trust ID
 * for a given `from` and `to` identity pair using SHA-256.
 *
 * This ID is:
 * - Directional: `from:to` ≠ `to:from`
 * - Collision-resistant: suitable for billions of records
 * - Index-safe: 64-character hex string for database keys
 * - Human-debuggable: logs clearly as a hash
 *
 * @param from - Sender identity (e.g. "finance$company.com")
 * @param to - Receiver identity (e.g. "billing$vendor.org")
 * @returns 64-character hexadecimal SHA-256 hash of "from:to"
 */
export function computeTrustId(senderId: string, receiverId: string): string {
  const input = `${senderId}:${receiverId}`.toLowerCase(); // Ensure consistent direction-sensitive format
  const hash = createHash('sha256').update(input).digest('hex');
  return hash;
}

/**
 * The trust record id of a device (agent) registered for an identity. Device
 * records share the trust store with the records between two identities, so
 * their ids carry an `agent:` prefix that no identity can have (an identity has
 * no `:`): a lookup for a device can never find a record between two
 * identities, whatever `agentId` it is given.
 *
 * @param agentId - The device's agent id, as `createAgent` issued it
 * @param identity - The identity the device is registered for
 */
export function computeAgentTrustId(agentId: string, identity: string): string {
  return computeTrustId(`agent:${agentId}`, identity);
}

/**
 * Validates a TRUST_RES by checking if the response is authorized.
 * Ensures that only the original receiver of a trust request is allowed to respond.
 *
 * @param senderId - The identity sending the trust response (e.g., userB$domain)
 * @param receiverId - The identity receiving the trust response (e.g., userA$domain)
 * @param trustStore - The TrustStore instance
 * @param response - Since 1.2: the answer's envelope, whose `granted` is checked against the
 *   requester's record: every required name granted, and none it did not ask for
 * @returns Object indicating validity and optional BTPS error
 */
export async function validateTrustResponse(
  senderId: string, // The responder
  receiverId: string, // The original requester
  trustStore: AbstractTrustStore<BTPTrustRecord>,
  response: { granted?: readonly BTPPermissionName[] } = {},
): Promise<{ isValid: boolean; error?: BTPErrorException }> {
  const flippedId = computeTrustId(receiverId, senderId);
  const trustRecord = await trustStore.getById(flippedId);

  const buildError = (cause: string) => ({
    isValid: false,
    error: new BTPErrorException(BTP_ERROR_TRUST_NOT_ALLOWED, { cause }),
  });

  if (!trustRecord) {
    return buildError(`No pending trust request found from ${receiverId} to ${senderId}`);
  }

  // Since 1.2, an accepted trust also takes an answer to the change it has pending.
  const changePending = trustRecord.status === 'accepted' && trustRecord.permissions?.pendingChange;
  if (trustRecord.status !== 'pending' && !changePending) {
    return buildError(`Trust request from ${receiverId} to ${senderId} is not pending`);
  }

  if (trustRecord.receiverId !== senderId) {
    return buildError(`Only ${trustRecord.receiverId} can respond to this trust request`);
  }

  const refusal = trustGrantRefusal(response, trustRecord);
  if (refusal) {
    return {
      isValid: false,
      error: new BTPErrorException(refusal.error, { cause: refusal.problem }),
    };
  }

  return { isValid: true };
}

/**
 * Determines whether a trust request can be retried.
 * Applies to previously rejected, revoked, or pending trusts.
 *
 * @param trust - The trust record to check
 * @returns True if retry is allowed, false otherwise
 */
export function canRetryTrust(trust?: BTPTrustRecord): boolean {
  if (isEmpty(trust)) return true; // No prior trust → retry allowed

  if (trust.status === 'accepted' || trust.status === 'blocked') return false;

  if (trust.retryAfterDate) {
    const retryTime = new Date(trust.retryAfterDate).getTime();
    return retryTime <= Date.now(); // Only allow if retryAfterDate has passed
  }

  return true; // No block, no retry timer = allow
}
