/**
 * @license
 * Copyright (c) 2025 Bhupendra Tamang
 * Licensed under the Apache License, Version 2.0
 * https://www.apache.org/licenses/LICENSE-2.0
 */

// agreementStatementProblem: the originator's platform's check of an opened
// answer against its agreement and the answers already taken. Signatures are
// the server's (cosignaturesProblem, cosignatures.test.ts), so these
// cosignatures are signed for real but only their content is in question.

import { describe, expect, it } from 'vitest';
import { generateKeyPairSync, randomUUID } from 'crypto';
import { agreementRef, agreementStatementProblem, signAgreement } from './agreements.js';
import { cosign, cosignatureSha256 } from './cosignatures.js';
import type { BTPAgreementStatement } from './types.js';
import type { BTPAgreementDoc } from '../../server/types.js';

const keyPair = () =>
  generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
const BANK = 'loans$bank.example';
const ALICE = 'alice$client.example';
const SAM = 'sam$guarantor.example';
const keys: Record<string, ReturnType<typeof keyPair>> = {
  [BANK]: keyPair(),
  [ALICE]: keyPair(),
  [SAM]: keyPair(),
};
const TERM = 'a'.repeat(64);

const agreementFor = (acceptance: Partial<BTPAgreementDoc['acceptance']> = {}) =>
  signAgreement(
    {
      type: 'agreement',
      title: 'Home loan',
      id: 'AGR-1',
      salt: 'MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=',
      issuedAt: '2026-11-01T00:00:00.000Z',
      body: { format: 'text', content: 'A loan.' },
      acceptance: {
        terms: [TERM],
        signers: [{ address: ALICE }, { address: SAM }],
        signingOrder: 'sequential',
        by: '2026-11-30T00:00:00.000Z',
        ...acceptance,
      },
    },
    { originator: BANK, selector: 'btps1', pemFiles: keys[BANK]! },
  );

/** An answer from `signer` to the bank: its event, its cosignature, and the statement decryptVerify opened from it. */
const answer = async (
  agreement: BTPAgreementDoc,
  signer: typeof ALICE | typeof SAM,
  more: Partial<BTPAgreementStatement> = {},
) => {
  const statement: BTPAgreementStatement = {
    agreement: agreementRef(agreement, BANK),
    terms: [TERM],
    signer,
    artifactId: randomUUID(),
    decision: 'accepted',
    signedAt: '2026-11-02T00:00:00.000Z',
    ...more,
  };
  const cosignature = await cosign({
    statement,
    recipients: [BANK, ALICE, SAM].map((identity) => ({
      identity,
      publicKey: keys[identity]!.publicKey,
    })),
    by: { selector: 'btps1', pemFiles: keys[signer]! },
  });
  return {
    envelope: { from: signer, to: BANK },
    event: {
      eventType: statement.decision,
      agreement: statement.agreement,
      cosignature,
      statement,
    },
  };
};

describe('agreementStatementProblem', () => {
  it('takes the first signer’s answer, and the next one’s naming it', async () => {
    const agreement = await agreementFor();
    const first = await answer(agreement, ALICE);
    expect(agreementStatementProblem(first.envelope, first.event, agreement, [])).toBeUndefined();

    const second = await answer(agreement, SAM, {
      previous: cosignatureSha256(first.event.cosignature),
    });
    expect(
      agreementStatementProblem(second.envelope, second.event, agreement, [first.event]),
    ).toBeUndefined();
  });

  it("refuses an eventType that is not its statement's decision", async () => {
    const agreement = await agreementFor();
    const { envelope, event } = await answer(agreement, ALICE);
    expect(
      agreementStatementProblem(envelope, { ...event, eventType: 'declined' }, agreement, []),
    ).toBe("an answer's eventType is its statement's decision");
  });

  it("refuses an event naming another agreement than its statement's", async () => {
    const agreement = await agreementFor();
    const { envelope, event } = await answer(agreement, ALICE);
    expect(
      agreementStatementProblem(
        envelope,
        { ...event, agreement: { ...event.agreement, id: 'AGR-2' } },
        agreement,
        [],
      ),
    ).toBe("the event's agreement is its statement's");
  });

  it('refuses a statement about another agreement, or another version of this one', async () => {
    const agreement = await agreementFor();
    const other = await agreementFor({ by: '2026-12-31T00:00:00.000Z' });
    const { envelope, event } = await answer(other, ALICE);
    expect(agreementStatementProblem(envelope, event, agreement, [])).toBe(
      'a statement names its own agreement: its originator, id and contentSha256',
    );
  });

  it('refuses a statement sent by anyone but its signer', async () => {
    const agreement = await agreementFor();
    const { envelope, event } = await answer(agreement, ALICE);
    expect(agreementStatementProblem({ ...envelope, from: SAM }, event, agreement, [])).toBe(
      'a statement is sent by its own signer',
    );
  });

  it("refuses a statement that does not repeat the agreement's terms exactly", async () => {
    const agreement = await agreementFor();
    const fewer = await answer(agreement, ALICE, { terms: [] });
    const changed = await answer(agreement, ALICE, { terms: ['b'.repeat(64)] });
    const why = "a statement repeats the agreement's terms exactly";
    expect(agreementStatementProblem(fewer.envelope, fewer.event, agreement, [])).toBe(why);
    expect(agreementStatementProblem(changed.envelope, changed.event, agreement, [])).toBe(why);
  });

  it('refuses a statement signed after the deadline, and takes one with no deadline', async () => {
    const late = { signedAt: '2026-12-01T00:00:00.000Z' };
    const withDeadline = await agreementFor();
    const answered = await answer(withDeadline, ALICE, late);
    expect(agreementStatementProblem(answered.envelope, answered.event, withDeadline, [])).toBe(
      'signedAt is no later than acceptance.by',
    );

    const noDeadline = await agreementFor({ by: undefined });
    const open = await answer(noDeadline, ALICE, late);
    expect(agreementStatementProblem(open.envelope, open.event, noDeadline, [])).toBeUndefined();
  });

  it("refuses an email signer's answer, accepted or declined, that does not carry its own name", async () => {
    const agreement = await agreementFor({
      signers: [
        { address: ALICE, name: 'Alice Ng', email: 'alice@client.example' },
        { address: SAM },
      ],
    });
    const why = "an email signer's statement carries its name";
    for (const decision of ['accepted', 'declined'] as const) {
      const unnamed = await answer(agreement, ALICE, { decision });
      expect(agreementStatementProblem(unnamed.envelope, unnamed.event, agreement, [])).toBe(why);
      const named = await answer(agreement, ALICE, { decision, name: 'Alice Ng' });
      expect(agreementStatementProblem(named.envelope, named.event, agreement, [])).toBeUndefined();
    }
  });

  it('takes an account signer’s answer with or without a name, whether or not its entry names it', async () => {
    const agreement = await agreementFor({
      signers: [{ address: ALICE, name: 'Alice Ng' }, { address: SAM }],
    });
    for (const more of [{}, { name: 'Alice Ng' }]) {
      const { envelope, event } = await answer(agreement, ALICE, more);
      expect(agreementStatementProblem(envelope, event, agreement, [])).toBeUndefined();
    }
  });

  it('refuses an answer out of turn, by the order of the answers taken', async () => {
    const agreement = await agreementFor();
    const { envelope, event } = await answer(agreement, SAM);
    expect(agreementStatementProblem(envelope, event, agreement, [])).toBeDefined();
  });
});
