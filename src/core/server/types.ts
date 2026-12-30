/**
 * @license
 * Copyright (c) 2025 Bhupendra Tamang
 * Licensed under the Apache License, Version 2.0
 * https://www.apache.org/licenses/LICENSE-2.0
 */

import type { Readable } from 'stream';
import { BTPSignature, BTPEncryption } from '@core/crypto/types.js';
import {
  BTPCosignature,
  BTPCosignatureTimestamp,
  BTPDetailValues,
  BTPKeyChainRecord,
  BTPTrustReqDoc,
  BTPTrustResDoc,
} from '@core/trust/types.js';
import { BTPDocument } from '../../server/types.js';
import type { z } from 'zod';
import type { BtpAgreementEventSchema, BtpLifecycleEventSchema } from './schemas/btpsDocsSchema.js';
import {
  AGENT_ACTIONS,
  AGENT_ACTIONS_REQUIRING_DOCUMENT,
  DETAIL_PERMISSIONS,
  DOCUMENT_TYPES,
  ENTITY_TYPES,
  SEND_PERMISSIONS,
  TRANSPORTER_ACTIONS,
} from './constants/index.js';
import { CURRENCY_CODES } from './constants/currency.js';
import { BTPErrorException } from '@core/error/index.js';
import { IdentityPubKeyRecord } from '@core/storage/types.js';

export type BTPArtifactType = (typeof TRANSPORTER_ACTIONS)[number];
export type CurrencyCode = (typeof CURRENCY_CODES)[number];
export type AgentAction = (typeof AGENT_ACTIONS)[number];
export type AgentActionRequiringDocument = (typeof AGENT_ACTIONS_REQUIRING_DOCUMENT)[number];

/** A lifecycle event: what a `BTPS_EVENT` carries (paid, partially paid, disputed, refund, response). */
export type BTPLifecycleEvent = z.infer<typeof BtpLifecycleEventSchema>;

/** Since 1.2: an agreement's answer, or the statements its originator forwards, as a `BTPS_EVENT` carries them. */
export type BTPAgreementEvent = z.infer<typeof BtpAgreementEventSchema>;

/** Since 1.2: what a DETAILS_CHANGED or DETAILS_REQ carries: no values, an optional note. */
export type BTPDetailsNoteDoc = {
  message?: string | { format: 'text' | 'markdown'; content: string };
};

export type BTPDocType =
  | BTPDocument
  | BTPLifecycleEvent
  | BTPAgreementEvent
  | BTPTrustReqDoc
  | BTPTrustResDoc
  // Since 1.2: details refresh. A DETAILS_RES carries the values, by name.
  | BTPDetailsNoteDoc
  | BTPDetailValues;

export type BTPAttestation = {
  signedBy: string;
  issuedAt: string;
  signature: BTPSignature;
  selector: string;
};

export interface BTPDelegation {
  agentId: string;
  agentPubKey: string;
  signedBy: string; // Main identity, e.g., alice$saas.com
  signature: BTPSignature; // Signature of devicePubKey using main private key
  issuedAt: string; // ISO timestamp
  attestation?: BTPAttestation;
  selector: string;
}

export interface BTPAuthReqDoc {
  identity: string;
  authToken: string; // generated via generateUserToken
  publicKey: string; // device publicKey
  agentInfo?: Record<string, string | string[]>;
  /** On an auth.refresh that moves the device to a new key: that key's signature over keyProofPayload. */
  keyProof?: BTPSignature;
}

export interface BTPAuthResDoc {
  agentId: string;
  refreshToken: string;
  expiresAt: string; // ISO timestamp
  decryptBy: string; // Identity to decrypt by when decrypting the document
}

export interface BTPStringQueryFilter {
  like?: string;
  in?: string[];
  eq?: string;
  ne?: string;
  notIn?: [string];
  notLike?: string;
}

export interface BTPAgentQueryDoc {
  title?: BTPStringQueryFilter;
  from?: BTPStringQueryFilter;
  to?: BTPStringQueryFilter;
}
export interface BTPAgentQuery {
  since?: string; // ISO Format
  until?: string; // ISO Format
  limit?: number;
  cursor?: string; // Cursor to fetch next page
  query?: BTPAgentQueryDoc;
  sort?: 'asc' | 'desc'; // asc -> oldest to newest | desc -> newest to oldest
}

export interface BTPAgentMutation {
  id: string;
  document: BTPDocType;
}

export interface BTPAgentCreate {
  type: BTPArtifactType;
  document: BTPDocType;
}

export interface BTPIdsPayload {
  ids: string[];
}

export interface BTPGenericArtifact<T = string> {
  version: string;
  id: string; // Random Id
  document?: T;
  issuedAt: string;
  to: string;
  signature: BTPSignature;
}

export interface BTPControlArtifact
  extends Omit<BTPGenericArtifact, 'document' | 'signature' | 'to'> {
  action: 'QUIT' | 'PING';
}

export interface BTPIdentityLookupRequest
  extends Omit<BTPGenericArtifact, 'document' | 'signature' | 'to'> {
  identity: string;
  from: string;
  hostSelector: string;
  identitySelector?: string;
  /** Since 1.2, under 1.2.0 only: answer with the identity's key chain too */
  keyChain?: true;
}

export type BTPAgentDocument =
  | BTPTransporterArtifact
  | BTPAuthReqDoc
  | BTPAgentMutation
  | BTPAgentQuery
  | BTPIdsPayload
  | string;

export interface BTPAgentArtifact extends BTPGenericArtifact<BTPAgentDocument> {
  action: AgentAction;
  agentId: string;
  encryption: BTPEncryption | null;
}

/**
 * Since 1.2: an encrypted document a server wrote to a file as it arrived, in place of holding it in
 * memory (`BtpsServerOptions.documentsOnDisk`). Only a `document` that is a string, as an encrypted
 * one is, is ever written so; an unencrypted document is an object and arrives as it always did.
 * The file holds the string's text as UTF-8, which for an encrypted document is its base64, a byte
 * a character. The server removes the file once the artifact is answered: read it before then.
 */
export interface BTPDocumentOnDisk {
  readonly onDisk: true;
  /** The file holding the document's text. */
  readonly path: string;
  /** Bytes in the file. */
  readonly byteLength: number;
  /** The text's length, as `string.length` has it. */
  readonly length: number;
  /** Whether the text is base64 as an encrypted document is: its alphabet, in fours, padded at most twice. */
  readonly base64: boolean;
  /** The text a piece at a time, about 64 KiB each: what `verifySignatureStream` and `decryptBtpPayloadStream` take. */
  pieces(): AsyncIterable<string>;
  /** The file's bytes as a stream. */
  stream(): Readable;
  /** The whole text, read into memory. */
  text(): Promise<string>;
  /** Removes the file now, before the server would. Reading after this fails. */
  discard(): Promise<void>;
}

export interface BTPTransporterArtifact extends BTPGenericArtifact<BTPDocType | string> {
  /**
   * Its document. Since 1.2, on a server with `documentsOnDisk` set, an encrypted document past the
   * size set arrives as a `BTPDocumentOnDisk` in this place (`isDocumentOnDisk` tells it from the
   * string); the type stays as it was so that middleware written before compiles as it did.
   */
  document: BTPDocType | string;
  type: BTPArtifactType;
  from: string;
  encryption: BTPEncryption | null;
  delegation?: BTPDelegation;
  selector: string;
  /** On a BTPS_EVENT only: the id of the BTPS_DOC artifact that delivered the invoice it is about. */
  relatesTo?: string;
  /** Since 1.2, on a sync only (from equals to, inside a device's artifact.send): the send it copies. */
  syncOf?: BTPSyncOf;
  /** Since 1.2, on a TRUST_REQ: the permissions it asks for. */
  permissions?: BTPTrustPermissions;
  /** Since 1.2, on a TRUST_REQ with permissions and an accepted TRUST_RES: what owns the sender's address. */
  entityType?: BTPEntityType;
  /** Since 1.2, on a TRUST_REQ: the details the sender gives about itself, by name. */
  given?: BTPDetailPermission[];
  /** Since 1.2, on a TRUST_REQ: a change to an active trust, asking for the whole set now wanted. */
  change?: true;
  /**
   * Since 1.2, on a TRUST_REQ: the request id of the trust its sender ended on its own side and now
   * asks for again. Taken only while the receiver's record is active and keeps that `requestId`.
   */
  renews?: string;
  /** Since 1.2, on an accepted TRUST_RES: the permission names given. */
  granted?: BTPPermissionName[];
  /** Since 1.2, on a BTPS_DOC under a trust with permissions: the type of the document it carries. */
  documentType?: BTPDocumentType;
  /** Since 1.2, on a DETAILS_CHANGED, DETAILS_REQ or DETAILS_RES: the details it is about, by name. */
  details?: BTPDetailPermission[];
  /**
   * Since 1.2, on a BTPS_EVENT only: parties' signed statements about the document it relates to, outside its
   * encrypted document, in order. Every BTPS server checks each on receipt, without decrypting. An agreement's answer
   * carries exactly its own signer's; its originator's forwards carry those it forwards.
   */
  cosignatures?: BTPCosignature[];
  /**
   * Since 1.2, beside `cosignatures` and required with them: one RFC 3161 timestamp token per cosignature, matched by
   * its SHA-256 (cosignatureSha256), which the cosignature's sender's provider asked an authority for before sending
   * it. An originator forwards each with its cosignature exactly as received. Every BTPS server checks them on receipt.
   */
  timestamps?: BTPCosignatureTimestamp[];
}

export type BTPDocumentType = (typeof DOCUMENT_TYPES)[number];

/** Since 1.2: what a trust request leaves out when its receiver's server speaks 1.1. */
export type BTPShapedField =
  | 'permissions'
  | 'given'
  | 'entityType'
  | 'change'
  | 'renews'
  | 'own'
  | 'verification';

/**
 * Since 1.2: a trust request with permissions, sent as its 1.1 receiver allows:
 * the version it went as, and what it left out. Never silent: the trust it asks
 * for will carry no permissions.
 */
export type BTPShaped = { sentAs: string; leftOut: BTPShapedField[] };
export type BTPEntityType = (typeof ENTITY_TYPES)[number];
export type BTPSendPermission = (typeof SEND_PERMISSIONS)[number];
export type BTPDetailPermission = (typeof DETAIL_PERMISSIONS)[number];
export type BTPPermissionName = BTPSendPermission | BTPDetailPermission;

/** Since 1.2: one permission a trust request asks for. */
export interface BTPPermission {
  name: BTPPermissionName;
  required: boolean;
}

/**
 * Since 1.2: what a trust request asks for, signed and readable on its envelope.
 * One flat list, the prefix saying each name's kind: each name once, at least one `send:`.
 */
export type BTPTrustPermissions = BTPPermission[];

/** Since 1.2: the send a sync copies, by the sent artifact's id and the lowercase hex SHA-256 of its RFC 8785 form. */
export interface BTPSyncOf {
  id: string;
  sha256: string;
}

export type BTPArtifact =
  | BTPAgentArtifact
  | BTPTransporterArtifact
  | BTPIdentityLookupRequest
  | BTPControlArtifact;

export type BTPStatus = {
  ok: boolean;
  code: number; // 200 OK | 4xx: do not resend as is | 429 and 5xx: resend later
  message?: string;
  /** On an error, its BTPS code, e.g. 'BTP_ERROR_TRUST_EXPIRED' */
  error?: string;
  /** Since 1.2, on a 429 only: whole seconds to wait before sending again */
  retryAfter?: number;
  /** Since 1.2: the server ends the connection after this answer, so send nothing more on it */
  closing?: true;
};

export interface BTPQueryResultEntry<T = BTPTransporterArtifact | BTPDeliveryFailureArtifact> {
  artifact: T;
  meta?: {
    seen?: boolean;
    seenAt?: string;
    /** Since 1.2, on a sentbox result: what became of the send, by the provider's own record. */
    delivery?: BTPDelivery;
    [key: string]: unknown;
  };
  /** Since 1.2: the encrypted artifact's content key, wrapped again to the device that asked (`wrapForAgent`). */
  agentKey?: BTPAgentKey;
}

/**
 * Since 1.2: an encrypted artifact's AES content key wrapped with RSA-OAEP /
 * SHA-256 to a device's own key, so the device opens the document without the
 * identity's key. The artifact itself is untouched, so its signature still verifies.
 */
export interface BTPAgentKey {
  /** The wrapped content key, base64. Absent only for an unencrypted artifact whose cosignatures are wrapped. */
  key?: string;
  /**
   * Since 1.2: each cosignature's content key, wrapped to the same device key, by position; null for one the
   * identity is not a recipient of. The device opens the statements with them as `decryptVerify`'s `cosignatureKeys`.
   */
  cosignatureKeys?: (string | null)[];
  /** The fingerprint of the device key it is wrapped to, as the device's record holds it */
  fingerprint: string;
  /** When it was wrapped, as an ISO 8601 timestamp */
  wrappedAt: string;
}

/**
 * Since 1.2: a send's outcome as its sender's provider knows it, with no receipt
 * from the receiver. `code` is the BTPS error code of a failure.
 */
export interface BTPDelivery {
  status: 'pending' | 'delivered' | 'failed';
  code?: string;
  /** When it reached this status, as an ISO 8601 timestamp */
  at: string;
}

export interface BTPQueryResult<T = BTPTransporterArtifact | BTPDeliveryFailureArtifact> {
  results: BTPQueryResultEntry<T>[];
  cursor?: string;
  total?: number;
  hasNext?: boolean;
}

export interface BTPDeliveryFailureDoc {
  id: string; // Random Id
  reason: string; // Reason for failure
  failedAt: string; // ISO Format
  retryCount?: number; // Number of retries
  document?: BTPTransporterArtifact; // Document that failed to deliver
  errorLog?: BTPErrorException; // Error log
  recipient: string; // Recipient
  transportArtifactId: string; // Transport artifact id
  agentArtifactId?: string; // Agent artifact id
}

export interface BTPDeliveryFailureArtifact {
  id: string; // Random Id
  issuedAt: string; // ISO Format
  document: BTPDeliveryFailureDoc;
  type: 'BTP_DELIVERY_FAILURE';
  from: string;
  to: string;
}

export type BTPIdentityResDoc = Omit<IdentityPubKeyRecord, 'createdAt'> & {
  /** Since 1.2, in a 1.2.0 answer: the identity it answers for */
  identity?: string;
  /** Since 1.2, in a 1.2.0 answer to a lookup that asked: the identity's key chain, oldest first */
  keyChain?: BTPKeyChainRecord[];
  /** Since 1.2, with `keyChain`: how long, in seconds, its asker may keep it, its owner's host's say */
  maxCacheSeconds?: number;
};

/** "Created, with this id": the answer to a command that makes something, such as `draft.create`. */
export interface BTPCreatedResDoc {
  id: string;
}

export type BTPServerResDocs =
  | BTPAuthResDoc
  | BTPQueryResult
  | BTPIdentityResDoc
  | BTPCreatedResDoc
  | string;

export type BTPServerResponse<T = BTPServerResDocs> = {
  version: string;
  status: BTPStatus;
  id: string;
  issuedAt: string;
  type: 'btps_error' | 'btps_response';
  reqId?: string;
  document?: T;
  signature?: BTPSignature;
  encryption?: BTPEncryption;
  signedBy?: string;
  selector?: string;
};
