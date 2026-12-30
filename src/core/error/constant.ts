/**
 * @license
 * Copyright (c) 2025 Bhupendra Tamang
 * Licensed under the Apache License, Version 2.0
 * https://www.apache.org/licenses/LICENSE-2.0
 */

import { BTPError } from './types.js';

export const BTP_ERROR_SOCKET_CLOSED: BTPError = {
  code: 'BTP_ERROR_SOCKET_CLOSED',
  message: 'Socket already closed',
};

export const BTP_ERROR_IDENTITY: BTPError = {
  code: 'BTP_ERROR_IDENTITY',
  message: 'BTPS identity is expected in the format username$domain.',
  status: 400,
};

export const BTP_ERROR_IDENTITY_NOT_FOUND: BTPError = {
  code: 'BTP_ERROR_IDENTITY_NOT_FOUND',
  message: 'Identity not found',
  status: 404,
};

export const BTP_ERROR_TRUST_NON_EXISTENT: BTPError = {
  code: 'BTP_ERROR_TRUST_NON_EXISTENT',
  message: 'BTPS trust record does not exist',
  status: 403,
};

export const BTPS_ERROR_ACTION_TYPE: BTPError = {
  code: 'BTPS_ERROR_ACTION_TYPE',
  message: 'BTPS action type is not valid',
  status: 400,
};

export const BTP_ERROR_TRUST_BLOCKED: BTPError = {
  code: 'BTP_ERROR_TRUST_BLOCKED',
  message: 'BTPS trust request is not allowed. Contact receiver',
  status: 403,
};

export const BTP_ERROR_TRUST_NOT_ALLOWED: BTPError = {
  code: 'BTP_ERROR_TRUST_NOT_ALLOWED',
  message: 'BTPS trust request is not allowed at this time. Contact receiver',
  status: 403,
};

/**
 * An expired trust record gets its own distinct response `message` on the
 * wire, separate from BTP_ERROR_TRUST_NOT_ALLOWED. This distinction lives
 * only in the response body text - sendBtpsError's `typeof error.code ===
 * 'number' ? error.code : 500` fallback means the numeric `status.code` is
 * 500 for this and every other application error today.
 */
export const BTP_ERROR_TRUST_EXPIRED: BTPError = {
  code: 'BTP_ERROR_TRUST_EXPIRED',
  message: 'BTPS trust record has expired',
  status: 403,
};

/**
 * The precise, server-side-only reason for a revoked trust record.
 * On the wire this collapses onto BTP_ERROR_TRUST_NOT_ALLOWED -
 * same response `message`, same `status.code` - so a revoked sender cannot
 * distinguish their refusal from a never-trusted one.
 */
export const BTP_ERROR_TRUST_REVOKED: BTPError = {
  code: 'BTP_ERROR_TRUST_REVOKED',
  message: 'BTPS trust record has been revoked',
  status: 403,
};

export const BTP_ERROR_TRUST_ALREADY_ACTIVE: BTPError = {
  code: 'BTP_ERROR_TRUST_ALREADY_ACTIVE',
  message: 'BTPS trust record already exist. Request invalid',
  status: 409,
};

export const BTP_ERROR_EVENT_UNRELATED: BTPError = {
  code: 'BTP_ERROR_EVENT_UNRELATED',
  message: 'Event does not relate to an artifact exchanged between its parties',
  status: 400,
};

/**
 * Since 1.2: a `withdrawn` or `follows` from the invoice's issuer, a
 * `withdrawn` that does not take back the payer's own open proposal about the
 * same invoice, or a `follows` that names no `withdrawn` about it. It
 * concerns the sender's own events, so the sender is told which.
 */
export const BTP_ERROR_EVENT_CHAIN: BTPError = {
  code: 'BTP_ERROR_EVENT_CHAIN',
  message: 'Event names an earlier event it cannot follow or withdraw',
  status: 400,
};

/**
 * Since 1.2: an agreement's answer that is not its sender's turn: from someone
 * who is not a signer, a second answer, out of turn, or after a decline.
 * Raised by the platform's own check in flight (`agreementOrderCheck`
 * middleware), never by the server, with the broken rule in its message.
 */
export const BTP_ERROR_AGREEMENT_ORDER: BTPError = {
  code: 'BTP_ERROR_AGREEMENT_ORDER',
  message: "Answer is not its sender's turn",
  status: 400,
};

/**
 * Since 1.2: a cosignature on the artifact has no RFC 3161 timestamp token beside it, has more than one, or its
 * token does not hold: not over that cosignature's SHA-256, not signed by the certificate it carries, not a
 * timestamp authority's certificate, or dated after the receiver's clock and its time window. Also a token beside
 * no cosignature.
 */
export const BTP_ERROR_COSIGNATURE_TIMESTAMP: BTPError = {
  code: 'BTP_ERROR_COSIGNATURE_TIMESTAMP',
  message: "A cosignature's timestamp is missing or invalid",
  status: 400,
};

export const BTP_ERROR_RESOLVE_DNS: BTPError = {
  code: 'BTP_ERROR_RESOLVE_DNS',
  message: 'No valid DNS record found',
};

export const BTP_ERROR_RESOLVE_PUBKEY: BTPError = {
  code: 'BTP_ERROR_RESOLVE_PUBKEY',
  message: 'No valid public-key found',
  status: 401,
};

export const BTP_ERROR_RATE_LIMITER: BTPError = {
  code: 'BTP_ERROR_RATE_LIMITER',
  message: 'Too many request than its allowed',
  status: 429,
};

export const BTP_ERROR_INVALID_ACTION: BTPError = {
  code: 'BTP_ERROR_INVALID_ACTION',
  message: 'Invalid action',
  status: 400,
};

export const BTP_ERROR_INVALID_JSON = {
  code: 'BTP_ERROR_INVALID_JSON',
  message: 'Invalid JSON format',
  status: 400,
};

export const BTP_ERROR_VALIDATION = {
  code: 'BTP_ERROR_VALIDATION',
  message: 'BTPS artifact validation failed',
  status: 400,
};

export const BTP_ERROR_SIG_MISMATCH: BTPError = {
  code: 'BTP_ERROR_SIG_MISMATCH',
  message: 'fingerprint mis-match',
  status: 401,
};

export const BTP_ERROR_SIG_VERIFICATION: BTPError = {
  code: 'BTP_ERROR_SIG_VERIFICATION',
  message: 'Signature verification failed',
  status: 401,
};

export const BTP_ERROR_CANONICAL_JSON: BTPError = {
  code: 'BTP_ERROR_CANONICAL_JSON',
  message: 'Payload cannot be canonicalized (RFC 8785)',
  status: 400,
};

export const BTP_ERROR_DELEGATION_SIG_VERIFICATION: BTPError = {
  code: 'BTP_ERROR_DELEGATION_SIG_VERIFICATION',
  message: 'Delegation signature verification failed',
  status: 401,
};

export const BTP_ERROR_ATTESTATION_VERIFICATION: BTPError = {
  code: 'BTP_ERROR_ATTESTATION_VERIFICATION',
  message: 'Attestation verification failed',
  status: 401,
};

export const BTP_ERROR_DELEGATION_INVALID: BTPError = {
  code: 'BTP_ERROR_DELEGATION_INVALID',
  message: 'Delegation is invalid',
  status: 401,
};

export const BTP_ERROR_UNSUPPORTED_ENCRYPT: BTPError = {
  code: 'BTP_ERROR_UNSUPPORTED_ENCRYPT',
  message: 'Unsupported encryption algorithm',
  status: 400,
};

export const BTP_ERROR_DECRYPTION_UNINTENDED: BTPError = {
  code: 'BTP_ERROR_DECRYPTION_UNINTENDED',
  message: 'Decryption failed: Message was not intended for this receiver.',
};

export const BTP_ERROR_UNKNOWN: BTPError = {
  code: 'BTP_UNKNOWN_ERROR',
  message: 'Unknown error',
  status: 500,
};

export const BTP_ERROR_AGENT_ID: BTPError = {
  code: 'BTP_ERROR_AGENT_ID',
  message: 'An agent id names a registered device, not an identity',
  status: 403,
};

/** Since 1.2: a sync that did not come from a device of its own address. */
export const BTP_ERROR_SYNC_NOT_ALLOWED: BTPError = {
  code: 'BTP_ERROR_SYNC_NOT_ALLOWED',
  message: "A sync comes only from a device of its own address, inside that device's artifact.send",
  status: 403,
};

/** Since 1.2: something a trust's permissions do not cover, such as a name the request never asked for. */
export const BTP_ERROR_PERMISSION: BTPError = {
  code: 'BTP_ERROR_PERMISSION',
  message: 'This trust does not permit it',
  status: 403,
};

/** Since 1.2: a trust answer that leaves out a required permission, or one that cannot be checked. */
export const BTP_ERROR_PERMISSION_REQUIRED: BTPError = {
  code: 'BTP_ERROR_PERMISSION_REQUIRED',
  message: 'The answer does not grant every permission the request requires',
  status: 403,
};

/** Since 1.2: a document whose type is not the documentType its envelope names. */
export const BTP_ERROR_DOCUMENT_TYPE_MISMATCH: BTPError = {
  code: 'BTP_ERROR_DOCUMENT_TYPE_MISMATCH',
  message: 'The document is not the type its envelope names',
  status: 400,
};

/** Since 1.2: a details refresh naming a detail its receiver or answerer does not hold by the trust. */
export const BTP_ERROR_DETAILS_NOT_HELD: BTPError = {
  code: 'BTP_ERROR_DETAILS_NOT_HELD',
  message: 'That detail is not held by this trust',
  status: 403,
};

/** Since 1.2: a details request over the limit the provider sets; its meta says when to ask again. */
export const BTP_ERROR_DETAILS_RATE_LIMITED: BTPError = {
  code: 'BTP_ERROR_DETAILS_RATE_LIMITED',
  message: 'Too many details requests on this trust. Ask again later',
  status: 429,
};

export const BTP_ERROR_KEY_ROTATION_PROOF: BTPError = {
  code: 'BTP_ERROR_KEY_ROTATION_PROOF',
  message: 'A new device key needs a proof signed by that key',
  status: 401,
};

/** Since 1.2: the device key is older than the server's maxKeyAgeMs. */
export const BTP_ERROR_KEY_TOO_OLD: BTPError = {
  code: 'BTP_ERROR_KEY_TOO_OLD',
  message: 'This device key is older than the server allows. Move to a new key first',
  status: 401,
};

/**
 * Since 1.2: signed by a key its identity rotated away from, planned, longer
 * ago than its owner's grace (the rotation's oldKeyValidSeconds, or 1 day).
 * A stale key: sign again with the current one.
 */
export const BTP_ERROR_KEY_RETIRED: BTPError = {
  code: 'BTP_ERROR_KEY_RETIRED',
  message: 'The key that signed this is retired. Sign with the current key',
  status: 401,
};

/**
 * Since 1.2: signed by a key its identity rotated away from with immediate
 * expiry, or expired: compromised or lost. A security incident, not a stale key.
 */
export const BTP_ERROR_KEY_REVOKED: BTPError = {
  code: 'BTP_ERROR_KEY_REVOKED',
  message: 'The key that signed this is revoked: it may be in other hands',
  status: 401,
};

export const BTP_ERROR_ARTIFACT_TIME_WINDOW: BTPError = {
  code: 'BTP_ERROR_ARTIFACT_TIME_WINDOW',
  message: 'Artifact was not issued within the time window of this server',
  status: 400,
};

export const BTP_ERROR_ARTIFACT_TOO_LARGE: BTPError = {
  code: 'BTP_ERROR_ARTIFACT_TOO_LARGE',
  message: 'Artifact exceeds the size limit of this server',
  status: 413,
};

export const BTP_ERROR_VERSION_UNSUPPORTED: BTPError = {
  code: 'BTP_ERROR_VERSION_UNSUPPORTED',
  message: 'This server does not support the artifact protocol version',
  status: 400,
};

export const BTP_ERROR_PRIVACY_TYPE: BTPError = {
  code: 'BTP_ERROR_PRIVACY_TYPE',
  message: 'Artifact does not use the encryption its trust requires',
  status: 400,
};

export const BTP_ERROR_ARTIFACT_NOT_ACCEPTED: BTPError = {
  code: 'BTP_ERROR_ARTIFACT_NOT_ACCEPTED',
  message: 'This server does not accept this kind of artifact',
  status: 503,
};

/** For a store (trust, identity) to throw when it is briefly unreachable: the sender may send again later. */
export const BTP_ERROR_TEMPORARILY_UNAVAILABLE: BTPError = {
  code: 'BTP_ERROR_TEMPORARILY_UNAVAILABLE',
  message: 'The server cannot take this artifact right now. Send it again later',
  status: 503,
};

export const BTP_ERROR_SOCKET_TIMEOUT: BTPError = {
  code: 'BTP_ERROR_SOCKET_TIMEOUT',
  message: 'Socket timeout. Connection closed',
  status: 408,
};

export const BTP_ERROR_AUTHENTICATION_INVALID: BTPError = {
  code: 'BTP_ERROR_AUTHENTICATION_INVALID',
  message: 'Authentication failed',
  status: 401,
};

export const BTP_ERROR_TIMEOUT: BTPError = {
  code: 'BTP_ERROR_TIMEOUT',
  message: 'Timeout',
};

export const BTP_ERROR_CONNECTION_CLOSED: BTPError = {
  code: 'BTP_ERROR_CONNECTION_CLOSED',
  message: 'Connection closed',
};

export const BTP_ERROR_CONNECTION_ENDED: BTPError = {
  code: 'BTP_ERROR_CONNECTION_ENDED',
  message: 'Connection ended',
};
