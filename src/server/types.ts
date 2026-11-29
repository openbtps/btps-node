/**
 * @license
 * Copyright (c) 2025 Bhupendra Tamang
 * Licensed under the Apache License, Version 2.0
 * https://www.apache.org/licenses/LICENSE-2.0
 */

import { TlsOptions, TLSSocket } from 'tls';

import { BTPTrustRecord } from '@core/trust/index.js';
import { AbstractTrustStore } from '@core/trust/storage/AbstractTrustStore.js';
import {
  BTPAgentArtifact,
  BTPControlArtifact,
  BTPIdentityLookupRequest,
  BTPServerResponse,
  BTPTransporterArtifact,
  CurrencyCode,
} from '@core/server/types.js';
import { BTPError } from '@core/error/types.js';
import { BTPErrorException } from '@core/error/index.js';
import { BTPIdentityRecord } from '@core/storage/types.js';
import { AbstractIdentityStore } from '@core/storage/AbstractIdentityStore.js';
import type { Signer } from '@core/crypto/signer-interface.js';
import type { BtpsKeyResolver } from '@core/crypto/keyResolver.js';
import type { BTPAttachmentLimits } from '@core/server/schemas/attachmentLimits.js';
import type { z } from 'zod';
import type {
  BtpAgreementDocSchema,
  BtpLetterDocSchema,
  BtpPayslipDocSchema,
} from '@core/server/schemas/btpsDocsSchema.js';
import type { BTPBoundView } from '@core/server/schemas/boundViewSchema.js';
import type { BTPBoundViewResult } from '@core/server/schemas/boundViewChecks.js';
import type { BTPEntityType } from '@core/server/types.js';

export interface BtpsTlsOptions extends TlsOptions {
  cert: string;
  key: string;
}

export interface BtpsServerOptions {
  /**
   * The server's own key, as a PEM key pair or a Signer holding it elsewhere (a KMS).
   * `selector` (since 1.2) is the selector its key is published under; `signAnswers` needs it.
   */
  serverIdentity:
    | {
        identity: string;
        publicKey: string;
        privateKey: string;
        selector?: string;
      }
    | {
        identity: string;
        signer: Signer;
        selector?: string;
      };
  /**
   * Since 1.2: sign every answer, errors included, as `serverIdentity` under its `selector`, so a
   * device that requires its server's signature (`requireSignedBy`) can read it. Off by default.
   * `serverIdentity` is the domain's operator, which signs identity-lookup answers too: one key pair.
   */
  signAnswers?: boolean;
  /**
   * Since 1.2: finds every key this server checks a signature with (a sender's, a delegator's,
   * an attestor's), so a provider can cache them. Without it, each is looked up in DNS, as before.
   */
  keyResolver?: BtpsKeyResolver;
  trustStore: AbstractTrustStore<BTPTrustRecord>;
  tlsOptions: BtpsTlsOptions;
  identityStore?: AbstractIdentityStore<BTPIdentityRecord>;
  port?: number;
  onError?: (err: BTPErrorException) => void;

  /** Closes a connection after this long with no request being handled, in ms. Default 30000; no minimum. A connection is never closed while one of its requests is handled. */
  connectionTimeoutMs?: number;
  middlewarePath?: string; // Path to btps.middleware.mjs file
  /** The largest artifact this server can accept, in KB (1 KB = 1024 bytes). Since 1.2, default and minimum 65536 (64 MB): every 1.2 server takes that much (1.1: default 5120, minimum 1024). */
  maxArtifactSizeKb?: number;
  /** How far an artifact's issuedAt may be from this server's clock, in seconds, either way. Default 300 (5 minutes), minimum 60. */
  maxArtifactAgeSeconds?: number;
  /** How many requests one connection may have handled at once; at the limit the server stops reading it until one finishes. A request is handled until its answer is written. Default 32, minimum 1. */
  maxInFlightPerConnection?: number;
  /**
   * Since 1.2: how many artifacts the whole server may read and handle at once, over every
   * connection. An artifact takes a place from its first byte until it is answered; one that finds
   * none waits (see `maxArtifactsWaiting`) with nothing of it read, so it costs no memory. A whole
   * number above 0. Default 2: two artifacts of the 64 MB every server takes need about 380 MB.
   * Size it by memory: about three times the largest artifact for each place. Raise it for more
   * small artifacts at once, as a place is held until its artifact is answered, whatever its size.
   */
  maxArtifactsInFlight?: number;
  /**
   * Since 1.2: how many artifacts may wait for a place (`maxArtifactsInFlight`), in order of
   * arrival, held back by TCP. The next one past it is answered `BTP_ERROR_TEMPORARILY_UNAVAILABLE`
   * (503) and its connection ends gently, for its sender to send again later. Default 100, minimum 0
   * (none waits).
   */
  maxArtifactsWaiting?: number;
  /**
   * Since 1.2: how long an artifact, once it has a place, may take to arrive before its pace counts,
   * in ms. Default 30000, minimum 1000. See `minArtifactBytesPerSecond`.
   */
  artifactReadGraceMs?: number;
  /**
   * Since 1.2: the slowest an artifact may arrive once its grace is spent: it has
   * `artifactReadGraceMs`, and a millisecond more for every `minArtifactBytesPerSecond / 1000` bytes
   * it has sent. Slower, and its connection is closed and its place freed, so a peer cannot hold a
   * place by sending a byte at a time. Time the server itself stops reading is never counted.
   * Default 65536 (64 KB/s), minimum 1024.
   */
  minArtifactBytesPerSecond?: number;
  /**
   * Since 1.2: how many attachments a document this server reads may carry: one number for every
   * type, or one per type (`{ letter: 100, agreement: 100 }`), the rest at 20. Default 20 of each,
   * minimum 20 (every receiver takes that many, so a sender within it is never refused), at most
   * 1000. Past it, the artifact is answered `BTP_ERROR_VALIDATION`. Only an unencrypted document
   * can be counted here: an encrypted one is counted where it is opened, with `decryptVerify`'s
   * `maxAttachments`. To send fewer, a provider holds its own documents to it (`signEncrypt`).
   */
  maxAttachments?: BTPAttachmentLimits;
  /** Since 1.2: how many lines in a row one connection may send that this server cannot read; it answers the last and ends the connection. Default 10, minimum 1. */
  maxConsecutiveInvalidLines?: number;
  /** Since 1.2: how long, in seconds, a key its identity rotated away from as planned still signs for this server. Default 86400 (1 day). A key rotated with immediate expiry gets none. */
  retiredKeyGraceSeconds?: number;
  /**
   * Since 1.2: the longest, in seconds, this server trusts an identity's key chain from a cache,
   * and so the longest a revoked key can still be taken. Default 300. Used by the server's own
   * lookups; a `keyResolver` with `resolveKeyChain` keeps its own cache, and must honour it.
   */
  keyChainMaxCacheSeconds?: number;
  /**
   * Since 1.2: whether one of this server's own identities is a person or an organisation, as
   * its platform knows it; undefined when it does not say. A person asking an organisation for
   * details gives nothing in return; every other request gives what it asks for. Without this
   * option every receiver is held to be a person, so every request gives what it asks for.
   */
  entityTypeOf?: (
    identity: string,
  ) => BTPEntityType | undefined | Promise<BTPEntityType | undefined>;
}

/** Since 1.2: a details request arrived: who asked whom for which details, and when. */
export interface BTPDetailsRequestedInfo {
  from: string;
  to: string;
  names: string[];
  /** ISO 8601 */
  at: string;
}

/** Since 1.2: a device's details response was taken to be sent: who gave whom which details, and when. */
export type BTPDetailsSharedInfo = BTPDetailsRequestedInfo;

/** Since 1.2: what `BtpsServer.on(…)` tells its listeners. */
export type BtpsServerEvents = {
  detailsRequested: (info: BTPDetailsRequestedInfo) => void;
  detailsShared: (info: BTPDetailsSharedInfo) => void;
};

// Middleware Types
export type Phase = 'before' | 'after';
export type Step =
  | 'parsing'
  | 'signatureVerification'
  | 'trustVerification'
  | 'onArtifact'
  | 'onError';

export interface MiddlewareConfig {
  name?: string;
  enabled?: boolean;
  options?: Record<string, unknown>;
}

export interface MiddlewareContext {
  dependencies: {
    trustStore: AbstractTrustStore<BTPTrustRecord>;
    identityStore?: AbstractIdentityStore<BTPIdentityRecord>;
    // Add other dependencies as needed
  };
  config: Record<string, unknown>;
  serverInstance: unknown; // Will be BtpsServer type
  currentTime: string;
}

export type BtpsErrorAction = 'destroy' | 'end';
export interface BTPContext {
  socket: TLSSocket;
  startTime: string;
  remoteAddress: string;
  rawPacket?: string;
  sendRes?: (res: BTPServerResponse) => void;
  sendError?: (err: BTPError, action?: BtpsErrorAction) => void;
}

export type SetRequired<T, K extends keyof T> = Omit<T, K> & Required<Pick<T, K>>;

export type ArtifactResCtx = {
  sendRes: Required<BTPContext>['sendRes'];
  sendError: Required<BTPContext>['sendError'];
};

// Type helper to determine if artifact should be present
// Only in parsing phase (before/after) is artifact optional
// In all other phases/steps, artifact is required
//
type HasArtifact<_P extends Phase, S extends Step> = S extends 'parsing' ? false : true;
type HasReqId<_P extends Phase, S extends Step> = S extends 'parsing' ? false : true;

// Type helper to determine if isValid should be present
type HasIsValid<P extends Phase, S extends Step> = P extends 'after'
  ? S extends 'signatureVerification' | 'trustVerification' | 'onArtifact'
    ? true
    : false
  : S extends 'trustVerification' | 'onArtifact'
    ? true
    : false;

// Type helper to determine if isTrusted should be present
type HasIsTrusted<P extends Phase, S extends Step> = P extends 'after'
  ? S extends 'trustVerification' | 'onArtifact'
    ? true
    : false
  : S extends 'onArtifact'
    ? true
    : false;

// Type helper to determine if error should be present
type HasError<_P extends Phase, _S extends Step> = false; // Error is always optional

// Type helper to determine if rawPacket should be present
type HasRawPacket<P extends Phase, S extends Step> = S extends 'parsing'
  ? P extends 'before'
    ? false
    : true
  : false;

type HasIdentity<P extends Phase, S extends Step> = S extends 'parsing'
  ? P extends 'before'
    ? false
    : true
  : true;

// Utility type to add respondNow only for 'agent'. Since 1.2, a readable
// document's BoundView comes checked: whether it may be shown.
type WithRespondNow<K extends string, T> = K extends 'agent'
  ? { artifact: T; type: K; respondNow: boolean }
  : K extends 'transporter'
    ? { artifact: T; type: K; boundView?: BTPBoundViewResult }
    : { artifact: T; type: K };

// Mapped type for strict correlation between 'type' and 'artifact'
type ArtifactMap = {
  transporter: BTPTransporterArtifact;
  agent: BTPAgentArtifact;
  identityLookup: BTPIdentityLookupRequest;
  control: BTPControlArtifact;
};

// Mapped type for processed artifacts (subset)
type ProcessedArtifactMap = {
  transporter: BTPTransporterArtifact;
  agent: BTPAgentArtifact;
};

export type PreProcessedArtifact = {
  [K in keyof ArtifactMap]: WithRespondNow<K, ArtifactMap[K]>;
}[keyof ArtifactMap];

export type ProcessedArtifact = {
  [K in keyof ProcessedArtifactMap]: WithRespondNow<K, ProcessedArtifactMap[K]>;
}[keyof ProcessedArtifactMap];

// Helper type for conditional artifact data
// Only before parsing gets PreProcessedArtifact, all others get ProcessedArtifact
// Used in BTPRequestCtx and BTPResponseCtx
type ArtifactDataType<_P extends Phase, S extends Step> = S extends 'parsing'
  ? PreProcessedArtifact
  : ProcessedArtifact;

// Conditional request context based on phase and step
export type BTPRequestCtx<P extends Phase = Phase, S extends Step = Step> = Omit<
  BTPContext,
  'sendRes' | 'sendError'
> &
  (HasRawPacket<P, S> extends true ? { rawPacket: string } : { rawPacket?: string }) &
  (HasArtifact<P, S> extends true
    ? { data: ArtifactDataType<P, S> }
    : { data?: ArtifactDataType<P, S> }) &
  (HasIsValid<P, S> extends true ? { isValid: boolean } : { isValid?: boolean }) &
  (HasIsTrusted<P, S> extends true ? { isTrusted: boolean } : { isTrusted?: boolean }) &
  (HasError<P, S> extends true ? { error: BTPErrorException } : { error?: BTPErrorException }) &
  (HasIdentity<P, S> extends true
    ? { getIdentity: () => { to: string; from: string } }
    : { getIdentity: () => { to?: string; from?: string } }) & {
    // Allow middleware to add custom properties
    [key: string]: unknown;
  };

// Conditional response context based on phase and step
export type BTPResponseCtx<P extends Phase = Phase, S extends Step = Step> = SetRequired<
  BTPContext,
  'sendRes' | 'sendError'
> &
  (HasReqId<P, S> extends true ? { reqId: string } : { reqId?: string }) &
  (HasArtifact<P, S> extends true
    ? { data: ArtifactDataType<P, S> }
    : { data?: ArtifactDataType<P, S> }) & {
    responseSent: boolean;
    // Allow middleware to add custom properties
    [key: string]: unknown;
  };

export type Next = () => Promise<void> | void;

// Generic middleware handler with precise typing
export type MiddlewareHandler<P extends Phase = Phase, S extends Step = Step> = (
  req: BTPRequestCtx<P, S>,
  res: BTPResponseCtx<P, S>,
  next: Next,
  context?: MiddlewareContext,
) => Promise<void> | void;

export interface MiddlewareDefinition<P extends Phase = Phase, S extends Step = Step> {
  phase: P;
  step: S;
  priority?: number; // Lower numbers execute first
  config?: MiddlewareConfig;
  handler: MiddlewareHandler<P, S>;
}

// Type for arrays of middleware definitions with proper typing
export type MiddlewareDefinitionArray = Array<
  | MiddlewareDefinition<'before', 'parsing'>
  | MiddlewareDefinition<'after', 'parsing'>
  | MiddlewareDefinition<'before', 'signatureVerification'>
  | MiddlewareDefinition<'after', 'signatureVerification'>
  | MiddlewareDefinition<'before', 'trustVerification'>
  | MiddlewareDefinition<'after', 'trustVerification'>
  | MiddlewareDefinition<'before', 'onArtifact'>
  | MiddlewareDefinition<'after', 'onArtifact'>
  | MiddlewareDefinition<'before', 'onError'>
  | MiddlewareDefinition<'after', 'onError'>
>;

export interface MiddlewareModule {
  middleware: MiddlewareDefinitionArray;
  onServerStart?: () => Promise<void> | void;
  onServerStop?: () => Promise<void> | void;
  onResponseSent?: (response: BTPServerResponse) => Promise<void> | void;
}

// Legacy types for backward compatibility
export type Middleware<T, U> = (req: T, res: U, next: Next) => Promise<void>;

export interface BTPAttachment {
  content: string; // base64
  type: 'application/pdf' | 'image/jpeg' | 'image/png';
  filename?: string;
  size: number; // bytes, as the sender states
  sha256: string; // lowercase hex, as the sender states
}

/** A link to another signed document: `correction_of`, `credits`, `instalment_of`, `follows`, or a prefixed code. */
export interface BTPDocReference {
  type: string;
  from: string;
  id: string;
  sha256: string; // lowercase hex
}

export interface BTPInvoiceDoc {
  type: 'invoice';
  title: string;
  id: string; // the invoice number, unique per sender
  issuedAt: string; // ISO format
  dueAt?: string; // ISO format
  totalAmount: {
    amount: number; // integer minor units: 12345 is 123.45
    currency: CurrencyCode; // e.g. 'AUD', 'USD', etc.
  };
  /** Since 1.2: the total before tax, and the tax, in the currency of `totalAmount` */
  subtotalAmount?: BTPInvoiceDoc['totalAmount'];
  taxAmount?: BTPInvoiceDoc['totalAmount'];
  lineItems: {
    columns: string[]; // must include at minimum: ['Description', 'Amount']
    roles?: Record<string, BTPLineRole>; // since 1.2: column to what it holds, each role once at most
    rows: Array<Record<string, string | number>>; // money cells in integer minor units
  };
  issuer?: {
    name: string;
    email?: string;
    phone?: string;
    address?: string;
    identifiers?: Record<string, string>; // namespaced, e.g. { 'au:abn': '51824753556' }
  };
  /** Since 1.2: who the document is for, as the sender names them */
  recipient?: { name: string };
  paymentLink?: {
    linkText: string;
    url: string; // should be HTTPS
  };
  description?: BTPNote; // a note with a format since 1.2; a plain string as in 1.1
  /** Since 1.2: a discount on the whole invoice, before tax */
  discount?: BTPDiscount;
  attachments?: BTPAttachment[];
  references?: BTPDocReference[];
  template?: BTPTemplate;
  /** Since 1.2: its BoundView, a signed canvas whose facts are drawn from these fields */
  boundView?: BTPBoundView;
  metadata?: Record<string, unknown>; // the sending platform's own data
}

/**
 * A person's note. Since 1.2 it says how it is written, `text` or `markdown`
 * (CommonMark, raw HTML off), as a letter's body does; a 1.1 note is a plain
 * string, read as `text`.
 */
export type BTPNote = string | { format: 'text' | 'markdown'; content: string };

/** Since 1.2: a discount before tax, an amount in minor units of the currency or whole basis points (1 to 10000). */
export type BTPDiscount = { amount: number } | { percent: number };

/** A template by name, with free data: the 1.1 form, in any version. A receiver draws nothing from it. */
export interface BTPTemplate {
  name: string;
  data: Record<string, unknown>;
}

/** Since 1.2: what a line-item column holds. */
export type BTPLineRole =
  | 'description'
  | 'quantity'
  | 'unitPrice'
  | 'discount'
  | 'tax'
  | 'lineTotal';

/** Since 1.2: a letter's or an agreement's sign-off. Decoration: it proves no agreement. */
export type BTPSignatory = NonNullable<BTPLetterDoc['signatory']>;

export type {
  BTPBoundView,
  BTPBoundViewElement,
  BTPBoundViewFont,
} from '@core/server/schemas/boundViewSchema.js';

/** Proof of a payment: the invoice without what asks for payment, plus `payment`. */
export interface BTPReceiptDoc
  extends Omit<BTPInvoiceDoc, 'type' | 'dueAt' | 'paymentLink' | 'lineItems'> {
  type: 'receipt';
  lineItems?: BTPInvoiceDoc['lineItems'];
  payment: {
    amount: BTPInvoiceDoc['totalAmount']; // less than totalAmount on a partial receipt
    paidAt: string; // ISO format
    method?: string; // `card`, `bank_transfer`, `cash`, or a prefixed code
    reference?: string;
  };
}

/** A payslip: earnings, deductions, contributions and leave, each named by an open code. */
export type BTPPayslipDoc = z.infer<typeof BtpPayslipDocSchema>;

/** A letter: a title and one body, `text` or `markdown`. */
export type BTPLetterDoc = z.infer<typeof BtpLetterDocSchema>;

/** Since 1.2: an agreement, a letter that asks its signers to accept it. */
export type BTPAgreementDoc = z.infer<typeof BtpAgreementDocSchema>;

/** What a `BTPS_DOC` carries. */
export type BTPDocument =
  | BTPInvoiceDoc
  | BTPReceiptDoc
  | BTPPayslipDoc
  | BTPLetterDoc
  | BTPAgreementDoc;
