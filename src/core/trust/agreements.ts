/**
 * @license
 * Copyright (c) 2025 Bhupendra Tamang
 * Licensed under the Apache License, Version 2.0
 * https://www.apache.org/licenses/LICENSE-2.0
 */

/*
 * Since 1.2: agreements are signed over their content, not their envelope.
 * Each signer gets its own copy, encrypted to it only, so what every copy has
 * in common is the content: its originator signs that, and each signer signs
 * a statement naming it. Both stay checkable however a copy travels.
 */

import crypto from 'crypto';
import { signBtpPayload, signBtpPayloadWithSigner, verifySignature } from '@core/crypto/index.js';
import { canonicalizeValue } from '@core/crypto/jcs.js';
import type { BTPSignature, PemKeys } from '@core/crypto/types.js';
import type { Signer } from '@core/crypto/signer-interface.js';
import type { z } from 'zod';
import type { BtpAgreementDocSchema } from '@core/server/schemas/btpsDocsSchema.js';
import type { BTPDelegation } from '@core/server/types.js';
import { sameIdentity } from '@core/server/schemas/helpers.js';
import { cosignatureSha256 } from './cosignatures.js';
import type {
  BTPAgreementAnswers,
  BTPAgreementRef,
  BTPAgreementStatement,
  BTPCosignature,
} from './types.js';

type BTPAgreementDoc = z.infer<typeof BtpAgreementDocSchema>;

/** A key to sign with: a PEM pair, or a Signer for a key held elsewhere. */
type SigningKey = { pemFiles: PemKeys } | { signer: Signer };

/** The public key of `identity` at `selector`, or undefined: from DNS, a store, or an evidence bundle. */
export type BTPKeyOf = (identity: string, selector: string) => string | undefined;

const sha256Of = (value: unknown) =>
  crypto.createHash('sha256').update(canonicalizeValue(value), 'utf8').digest('hex');

const sign = (payload: unknown, key: SigningKey): Promise<BTPSignature> =>
  'signer' in key
    ? signBtpPayloadWithSigner(payload, key.signer)
    : Promise.resolve(signBtpPayload(payload, key.pemFiles));

const isValid = (payload: unknown, signature: BTPSignature, key: string | undefined) =>
  key !== undefined && verifySignature(payload, signature, key).isValid;

/** Since 1.2: an agreement's content without its originator's signature, as its SHA-256 is taken over it. */
const contentOf = (agreement: object) =>
  Object.fromEntries(Object.entries(agreement).filter(([key]) => key !== 'originatorSignature'));

/** Since 1.2: the SHA-256, in lowercase hex, of an agreement's RFC 8785 form without `originatorSignature`. */
export const agreementContentSha256 = (agreement: object): string => sha256Of(contentOf(agreement));

/** Since 1.2: what names an agreement: its originator, its id and its content's SHA-256. */
export const agreementRef = (
  agreement: Pick<BTPAgreementDoc, 'id'>,
  originator: string,
): BTPAgreementRef => ({
  originator,
  id: agreement.id,
  contentSha256: agreementContentSha256(agreement),
});

/**
 * Since 1.2: an agreement signed by its originator, over the RFC 8785 form of
 * `{ originator, id, contentSha256 }`. Every signer's copy carries the same.
 */
export const signAgreement = async (
  content: Omit<BTPAgreementDoc, 'originatorSignature'>,
  by: { originator: string; selector: string } & SigningKey,
): Promise<BTPAgreementDoc> => ({
  ...content,
  originatorSignature: {
    selector: by.selector,
    signature: await sign(agreementRef(content, by.originator), by),
  },
});

/** Since 1.2: whether an agreement's `originatorSignature` is its originator's, over its own content. */
export const originatorSignatureValid = (
  agreement: BTPAgreementDoc,
  originator: string,
  keyOf: BTPKeyOf,
): boolean => {
  const { selector, signature } = agreement.originatorSignature;
  return isValid(agreementRef(agreement, originator), signature, keyOf(originator, selector));
};

/**
 * Since 1.2: why it is not `from`'s turn to answer, from the answers already
 * taken; or undefined. It needs only who sent the answer, so it reads the
 * envelope and never the statement: a listed signer who has not answered, and
 * in a sequential agreement the next one, with nothing after a decline.
 */
export const agreementTurnProblem = (
  from: string,
  held: BTPAgreementAnswers,
): string | undefined => {
  if (!held.signers.some((signer) => sameIdentity(signer, from))) {
    return 'only a listed signer answers';
  }
  if (held.answered.some(({ signer }) => sameIdentity(signer, from))) {
    return 'an answer is final: a signer answers once';
  }
  if (held.signingOrder === 'any') return undefined;
  if (held.answered.some(({ decision }) => decision === 'declined')) {
    return 'a declined ends a sequential agreement';
  }
  const next = held.signers[held.answered.length];
  if (next === undefined || !sameIdentity(next, from)) {
    return 'in a sequential agreement the signers answer in list order';
  }
  return undefined;
};

/**
 * Since 1.2: why an answer does not follow its agreement's signers and order,
 * from its sender, the `previous` its statement names, and the answers already
 * taken; or undefined: its turn (`agreementTurnProblem`), and `previous`, the
 * SHA-256 of the answer before it in a sequential agreement and absent in an
 * `any` one. `agreementStatementProblem` runs this on an opened statement.
 */
export const agreementOrderProblem = (
  answer: { from: string; previous?: string },
  held: BTPAgreementAnswers,
): string | undefined => {
  const { from, previous } = answer;
  const turn = agreementTurnProblem(from, held);
  if (turn) return turn;
  if (held.signingOrder === 'any') {
    return previous === undefined ? undefined : 'previous is only in a sequential agreement';
  }
  const last = held.answered[held.answered.length - 1];
  if (previous === last?.sha256) return undefined;
  return last
    ? 'previous is the SHA-256 of the cosignature before it'
    : 'the first statement names no previous';
};

const sameRef = (a: BTPAgreementRef, b: BTPAgreementRef) =>
  sameIdentity(a.originator, b.originator) && a.id === b.id && a.contentSha256 === b.contentSha256;

/** Since 1.2: a signer's entry in an agreement, by its address. */
const agreementSignerOf = (
  agreement: Pick<BTPAgreementDoc, 'acceptance'>,
  signer: string,
): BTPAgreementDoc['acceptance']['signers'][number] | undefined =>
  agreement.acceptance.signers.find(({ address }) => sameIdentity(address, signer));

/**
 * Since 1.2: whether `statement` is an email signer's (its entry in the agreement has an `email`) and does not
 * carry the signer's own `name`, which an email signer's answer, accepted or declined, always carries.
 */
const emailSignerUnnamed = (
  agreement: Pick<BTPAgreementDoc, 'acceptance'>,
  statement: Pick<BTPAgreementStatement, 'signer' | 'name'>,
): boolean =>
  agreementSignerOf(agreement, statement.signer)?.email !== undefined &&
  statement.name === undefined;

/**
 * Since 1.2: why an opened answer does not answer its agreement, or undefined:
 * the originator's platform's check, never the server's. `envelope` is the
 * answer's own `from` and `to`, `answer` its event and its cosignature with
 * the statement opened from it (decryptVerify's `cosigned`), `agreement` the
 * receiver's copy, and `earlier` the cosignatures already taken, in order,
 * each with its opened statement. The statement names this agreement and its
 * terms exactly, is its sender's own, is signed by the deadline, and follows
 * the signers' order. Since 1.2, an email signer's (one whose entry in
 * `acceptance.signers` has an `email`) carries its own `name`. Signatures are not part of this: the server checked
 * them on receipt (cosignaturesProblem).
 */
export const agreementStatementProblem = (
  envelope: { from: string; to: string },
  answer: {
    eventType: string;
    agreement: BTPAgreementRef;
    cosignature: BTPCosignature;
    statement: BTPAgreementStatement;
  },
  agreement: BTPAgreementDoc,
  earlier: readonly { cosignature: BTPCosignature; statement: BTPAgreementStatement }[],
): string | undefined => {
  const { statement } = answer;
  if (statement.decision !== answer.eventType) {
    return "an answer's eventType is its statement's decision";
  }
  if (!sameRef(answer.agreement, statement.agreement)) {
    return "the event's agreement is its statement's";
  }
  if (!sameRef(statement.agreement, agreementRef(agreement, envelope.to))) {
    return 'a statement names its own agreement: its originator, id and contentSha256';
  }
  if (!sameIdentity(envelope.from, statement.signer)) {
    return 'a statement is sent by its own signer';
  }
  const { by, terms, signers, signingOrder } = agreement.acceptance;
  if (statement.terms.length !== terms.length || statement.terms.some((t, i) => t !== terms[i])) {
    return "a statement repeats the agreement's terms exactly";
  }
  if (by !== undefined && Date.parse(statement.signedAt) > Date.parse(by)) {
    return 'signedAt is no later than acceptance.by';
  }
  if (emailSignerUnnamed(agreement, statement)) {
    return "an email signer's statement carries its name";
  }
  return agreementOrderProblem(
    { from: statement.signer, previous: statement.previous },
    {
      signers: signers.map(({ address }) => address),
      signingOrder,
      answered: earlier.map((before) => ({
        signer: before.statement.signer,
        decision: before.statement.decision,
        sha256: cosignatureSha256(before.cosignature),
      })),
    },
  );
};
