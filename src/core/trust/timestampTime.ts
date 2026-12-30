/**
 * @license
 * Copyright (c) 2025 Bhupendra Tamang
 * Licensed under the Apache License, Version 2.0
 * https://www.apache.org/licenses/LICENSE-2.0
 */

/*
 * Since 1.2: the time of an RFC 3161 timestamp token, read from its bytes alone, for where a cosignature's statement
 * is opened (decryptVerify). Only the time is read here: the token's signature, its imprint and its authority are
 * checked on receipt (cosignatureTimestampsProblem, timestamps.ts), with a certificate library that this module never
 * loads, so that what decrypts a document carries none of it (an app's bundler packs every import, loaded or not).
 */
import { DEFAULT_MAX_ARTIFACT_AGE_SECONDS } from '@core/server/constants/btps-protocol.js';
import { cosignatureSha256 } from './cosignatures.js';
import type { BTPAgreementStatement, BTPCosignature, BTPCosignatureTimestamp } from './types.js';

/** One DER element: its tag, where its content starts and where it ends. */
interface Element {
  tag: number;
  start: number;
  end: number;
}

/** The DER element at `at` in `der`, within `limit`; undefined when it is not one. */
const elementAt = (der: Uint8Array, at: number, limit: number): Element | undefined => {
  if (at + 2 > limit) return undefined;
  const tag = der[at] ?? -1;
  let length = der[at + 1] ?? 0;
  let start = at + 2;
  if (length & 0x80) {
    const bytes = length & 0x7f;
    if (bytes === 0 || bytes > 4 || start + bytes > limit) return undefined;
    length = 0;
    for (let i = 0; i < bytes; i += 1) length = length * 256 + (der[start + i] ?? 0);
    start += bytes;
  }
  const end = start + length;
  return end <= limit ? { tag, start, end } : undefined;
};

/** The elements directly inside `parent`, in order; undefined when one is not well formed. */
const childrenOf = (der: Uint8Array, parent: Element): Element[] | undefined => {
  const children: Element[] = [];
  for (let at = parent.start; at < parent.end; ) {
    const child = elementAt(der, at, parent.end);
    if (!child) return undefined;
    children.push(child);
    at = child.end;
  }
  return children;
};

const SEQUENCE = 0x30;
const CONTEXT_0 = 0xa0;
const OCTET_STRING = 0x04;
/** An OCTET STRING in BER's constructed form: the content is its inner OCTET STRINGs, one after another. */
const OCTET_STRING_CONSTRUCTED = 0x24;
const OBJECT_IDENTIFIER = 0x06;
const GENERALIZED_TIME = 0x18;
/** id-ct-TSTInfo, 1.2.840.113549.1.9.16.1.4, as DER content. */
const TST_INFO = '2a864886f70d0109100104';

const hexOf = (der: Uint8Array, element: Element): string =>
  Array.from(der.subarray(element.start, element.end), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');

/** An OCTET STRING's content, in either form (DER's primitive, or BER's constructed); undefined if not one. */
const octetsOf = (der: Uint8Array, element: Element | undefined): Uint8Array | undefined => {
  if (element?.tag === OCTET_STRING) return der.subarray(element.start, element.end);
  if (element?.tag !== OCTET_STRING_CONSTRUCTED) return undefined;
  const parts = childrenOf(der, element)?.map((part) => octetsOf(der, part));
  if (!parts || parts.some((part) => part === undefined)) return undefined;
  return Uint8Array.from(Buffer.concat(parts as Uint8Array[]));
};

/** A GeneralizedTime's text (RFC 3161 §2.4.2: YYYYMMDDhhmmss[.s…]Z) as an RFC 3339 time; undefined if not one. */
const timeOf = (text: string): string | undefined => {
  const parts = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\.\d+)?Z$/.exec(text);
  if (!parts) return undefined;
  const [, year, month, day, hour, minute, second, fraction = ''] = parts;
  const time = new Date(`${year}-${month}-${day}T${hour}:${minute}:${second}${fraction}Z`);
  return Number.isNaN(time.getTime()) ? undefined : time.toISOString();
};

/**
 * Since 1.2: the time (genTime) a timestamp token, base64, says it was made, as an RFC 3339 time; undefined when the
 * token is not one. Its signature is not checked here: see timestampFacts.
 */
export const timestampTokenTime = (token: string): string | undefined => {
  const der = Uint8Array.from(Buffer.from(token, 'base64'));
  const contentInfo = elementAt(der, 0, der.length);
  if (contentInfo?.tag !== SEQUENCE) return undefined;
  // ContentInfo: contentType, [0] SignedData.
  const [, explicit] = childrenOf(der, contentInfo) ?? [];
  const [signedData] = explicit?.tag === CONTEXT_0 ? (childrenOf(der, explicit) ?? []) : [];
  if (signedData?.tag !== SEQUENCE) return undefined;
  // SignedData: version, digestAlgorithms, encapContentInfo, …
  const [, , encap] = childrenOf(der, signedData) ?? [];
  if (encap?.tag !== SEQUENCE) return undefined;
  // EncapsulatedContentInfo: eContentType, [0] eContent (an OCTET STRING holding the TSTInfo).
  const [contentType, eContent] = childrenOf(der, encap) ?? [];
  if (contentType?.tag !== OBJECT_IDENTIFIER || hexOf(der, contentType) !== TST_INFO)
    return undefined;
  const [octets] = eContent?.tag === CONTEXT_0 ? (childrenOf(der, eContent) ?? []) : [];
  const content = octetsOf(der, octets);
  if (!content) return undefined;
  const tstInfo = elementAt(content, 0, content.length);
  if (tstInfo?.tag !== SEQUENCE) return undefined;
  // TSTInfo: version, policy, messageImprint, serialNumber, genTime, …
  const [, , , , genTime] = childrenOf(content, tstInfo) ?? [];
  if (genTime?.tag !== GENERALIZED_TIME) return undefined;
  return timeOf(Buffer.from(content.subarray(genTime.start, genTime.end)).toString('latin1'));
};

/**
 * Since 1.2: why the timestamp beside an opened cosignature does not fit its statement, or undefined, where the
 * statement is opened (decryptVerify): its token, from `timestamps`, is there, and its time is no earlier than the
 * statement's `signedAt` less `maxSkewSeconds` (`DEFAULT_MAX_ARTIFACT_AGE_SECONDS` unless given). The token's own
 * rules are checked on receipt (cosignatureTimestampsProblem).
 */
export const statementTimestampProblem = async (
  cosignature: BTPCosignature,
  statement: Pick<BTPAgreementStatement, 'signedAt'>,
  timestamps: readonly BTPCosignatureTimestamp[] | undefined,
  options: { maxSkewSeconds?: number } = {},
): Promise<string | undefined> => {
  const sha256 = cosignatureSha256(cosignature);
  const token = timestamps?.find(({ cosignatureSha256: named }) => named === sha256)?.token;
  if (token === undefined) return "a cosignature's timestamp is missing";
  const time = timestampTokenTime(token);
  const earliest =
    Date.parse(statement.signedAt) -
    (options.maxSkewSeconds ?? DEFAULT_MAX_ARTIFACT_AGE_SECONDS) * 1000;
  if (time === undefined || !(Date.parse(time) >= earliest)) {
    return "a timestamp's time is no earlier than its statement's signedAt, less the time window";
  }
  return undefined;
};
