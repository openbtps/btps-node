/**
 * @license
 * Copyright (c) 2025 Bhupendra Tamang
 * Licensed under the Apache License, Version 2.0
 * https://www.apache.org/licenses/LICENSE-2.0
 */

// Journey: an agreement, end to end. A bank sends a loan agreement to two
// signers, in turn. Each answers with a cosignature: its statement
// encrypted once to every party, then signed. The receiving server checks
// every cosignature in flight, without decrypting, and refuses a forged one;
// the bank's platform checks each answer's turn (agreementOrderCheck): an
// answer out of turn is refused, each in turn is taken, and the bank tells
// both it is complete, forwarding every cosignature unchanged, which each
// signer opens to exactly what was signed. Either party then builds the
// evidence bundle, which checks offline, from the command line too, with the
// trusted timestamp each cosignature travelled with. Since 1.2 every
// cosignature travels with its RFC 3161 token, which the answering provider
// asks an authority for before sending, and which every server checks.

import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { spawnSync } from 'child_process';
import { randomUUID } from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { agreementRef, signAgreement } from '../../src/core/trust/agreements.js';
import { cosign, cosignatureSha256 } from '../../src/core/trust/cosignatures.js';
import {
  buildEvidenceBundle,
  verifyEvidenceBundle,
  type BTPEvidenceBundle,
} from '../../src/core/trust/evidence.js';
import { timestampRequest, timestampTokenOf } from '../../src/core/trust/timestamps.js';
import { agreementOrderCheck } from '../../src/server/libs/agreementOrderCheck.js';
import {
  BTP_ERROR_AGREEMENT_ORDER,
  BTP_ERROR_COSIGNATURE_TIMESTAMP,
} from '../../src/core/error/index.js';
import type {
  BTPAgreementAnswers,
  BTPAgreementStatement,
  BTPCosignature,
  BTPCosignatureTimestamp,
} from '../../src/core/trust/types.js';
import type { BTPTransporterArtifact } from '../../src/core/server/types.js';
import type { MiddlewareDefinition } from '../../src/server/types.js';
import {
  addUser,
  artifactFrom,
  deliver,
  open,
  recordTrust,
  startProvider,
  type Provider,
  type User,
} from './harness.js';
import { startTimestampAuthority } from '../timestampAuthority.js';

vi.mock('dns/promises', async () => (await import('./zone.js')).dnsModule);

const vectorAgreement = (
  JSON.parse(
    fs.readFileSync(path.resolve(__dirname, '../../test/vectors/agreements.vectors.json'), 'utf8'),
  ) as { documents: { name: string; expect: string; document: Record<string, unknown> }[] }
).documents.find((c) => c.name === 'agreement' && c.expect === 'accept')!.document;

describe('journey: an agreement, signed in turn, and its evidence', () => {
  let bankHost: Provider;
  let clientHost: Provider;
  let bank: User;
  let alice: User;
  let sam: User;
  let agreement: Awaited<ReturnType<typeof signAgreement>>;
  const copies = new Map<string, BTPTransporterArtifact>(); // copy id → the copy sent
  const answered: BTPAgreementAnswers['answered'] = [];
  const cosignatures: BTPCosignature[] = [];
  const statements: BTPAgreementStatement[] = [];
  const timestamps: BTPCosignatureTimestamp[] = [];
  let authority: Awaited<ReturnType<typeof startTimestampAuthority>>;

  beforeAll(async () => {
    authority = await startTimestampAuthority('Test TSA');
    bankHost = await startProvider('bank.test');
    clientHost = await startProvider('client.test');
    bank = await addUser(bankHost, 'loans');
    alice = await addUser(clientHost, 'alice');
    sam = await addUser(clientHost, 'sam');
    for (const signer of [alice, sam]) {
      // Each signer granted the bank send:agreement; the bank holds its own record too.
      await recordTrust(clientHost.trustStore, bank.identity, signer.identity, 'accepted', {
        permissions: {
          requested: [{ name: 'send:agreement', required: true }],
          granted: ['send:agreement'],
          detailsHeld: [],
          detailsShared: [],
        },
      });
      await recordTrust(bankHost.trustStore, bank.identity, signer.identity, 'accepted');
    }
    const { originatorSignature: _unsigned, ...content } = vectorAgreement;
    agreement = await signAgreement(
      {
        ...content,
        acceptance: {
          ...(content.acceptance as object),
          signers: [{ address: alice.identity }, { address: sam.identity }],
          signingOrder: 'sequential',
          by: new Date(Date.now() + 86_400_000).toISOString(),
        },
      } as Parameters<typeof signAgreement>[0],
      { originator: bank.identity, selector: bank.selector, pemFiles: bank.keys },
    );
    // The bank's platform answers its own middleware from what it sent and took.
    bankHost.use([
      agreementOrderCheck({
        answers: async ({ relatesTo, originator }) =>
          copies.has(relatesTo) && originator === bank.identity
            ? {
                signers: [alice.identity, sam.identity],
                signingOrder: 'sequential',
                answered,
              }
            : undefined,
      }) as MiddlewareDefinition,
    ]);
  });

  afterAll(() => {
    bankHost.stop();
    clientHost.stop();
  });

  const answer = async (
    signer: User,
    previous?: string,
    signedBy: User = signer,
    stamped = true,
  ) => {
    const copy = [...copies.values()].find((sent) => sent.to === signer.identity)!;
    const viewed = new Date().toISOString();
    const id = randomUUID();
    const statement: BTPAgreementStatement = {
      agreement: agreementRef(agreement, bank.identity),
      terms: (agreement.acceptance as { terms: string[] }).terms,
      signer: signer.identity,
      artifactId: id,
      decision: 'accepted',
      signedAt: new Date().toISOString(),
      ...(previous && { previous }),
      // Each signer's own signature, inside what it signs: typed, or drawn.
      visualSignature:
        signer === alice
          ? { type: 'typed', text: 'Alice Ng' }
          : { type: 'drawn', strokes: [[40, 200, 120, 80, 260, 210, 400, 90]] },
      // And its consent to sign electronically, when it viewed the agreement, and where from.
      consent: { electronic: true, disclosureSha256: 'd'.repeat(64), at: viewed },
      viewedAt: viewed,
      viewedFrom: { ip: '203.0.113.7', device: { os: 'macOS', browser: 'Chrome' } },
      signedFrom: { ip: '203.0.113.7', userAgent: 'Mozilla/5.0 (Macintosh) Chrome/132' },
    };
    // Encrypted once to the bank and every signer, then signed: by its signer's key, or, forged, by another's.
    const cosignature = await cosign({
      statement,
      recipients: [bank, alice, sam].map((user) => ({
        identity: user.identity,
        publicKey: user.keys.publicKey,
      })),
      by: { selector: signer.selector, pemFiles: signedBy.keys },
    });
    // Its provider asks the authority for the cosignature's token before it sends it: only its SHA-256 leaves.
    expect((await timestampRequest(cosignature)).length).toBeGreaterThan(0);
    const sha256 = cosignatureSha256(cosignature);
    const timestamp = {
      cosignatureSha256: sha256,
      token: await timestampTokenOf(await authority.respond(sha256)),
    };
    const event = await artifactFrom(
      signer,
      bank.identity,
      'BTPS_EVENT',
      {
        type: 'agreement_event',
        id,
        occurredAt: new Date().toISOString(),
        eventType: 'accepted',
        agreement: agreementRef(agreement, bank.identity),
      },
      {
        extra: {
          id,
          relatesTo: copy.id,
          cosignatures: [cosignature],
          ...(stamped && { timestamps: [timestamp] }),
        },
      },
    );
    return { cosignature, statement, timestamp, response: (await deliver(event)).response };
  };

  it('sends each signer its copy, under the send:agreement it granted', async () => {
    for (const signer of [alice, sam]) {
      const copy = await artifactFrom(bank, signer.identity, 'BTPS_DOC', agreement, {
        extra: { documentType: 'agreement' },
      });
      expect((await deliver(copy)).response?.status).toMatchObject({ ok: true, code: 200 });
      copies.set(copy.id, copy);
      // The bank's platform records what it sent, so an answer naming it relates.
      bankHost.trustStore.remember(copy);

      const arrived = clientHost.inbox.find((a) => a.id === copy.id)!;
      const { payload, error } = await open<BTPTransporterArtifact>(signer, arrived);
      expect(error).toBeUndefined();
      expect(payload?.document).toEqual(agreement);
    }
  });

  it("refuses a cosignature that is not its signer's, in flight, without opening anything", async () => {
    const { response } = await answer(alice, undefined, sam);

    expect(response?.status).toMatchObject({ ok: false });
  });

  it('refuses an answer without its timestamp, in flight, without opening it', async () => {
    const { response } = await answer(alice, undefined, alice, false);

    expect(response?.status).toMatchObject({
      ok: false,
      code: 400,
      error: BTP_ERROR_COSIGNATURE_TIMESTAMP.code,
    });
  });

  it('refuses an answer out of turn, in flight, without opening it', async () => {
    const { response } = await answer(sam);

    expect(response?.status).toMatchObject({
      ok: false,
      code: 400,
      error: BTP_ERROR_AGREEMENT_ORDER.code,
    });
  });

  it('takes each answer in its turn, the second naming the first', async () => {
    const first = await answer(alice);
    expect(first.response?.status).toMatchObject({ ok: true, code: 200 });
    cosignatures.push(first.cosignature);
    statements.push(first.statement);
    timestamps.push(first.timestamp);
    answered.push({
      signer: alice.identity,
      decision: 'accepted',
      sha256: cosignatureSha256(first.cosignature),
    });

    const second = await answer(sam, cosignatureSha256(first.cosignature));
    expect(second.response?.status).toMatchObject({ ok: true, code: 200 });
    cosignatures.push(second.cosignature);
    statements.push(second.statement);
    timestamps.push(second.timestamp);
    answered.push({
      signer: sam.identity,
      decision: 'accepted',
      sha256: cosignatureSha256(second.cosignature),
    });

    // A signer who has answered is refused a second answer.
    expect((await answer(alice)).response?.status).toMatchObject({
      ok: false,
      error: BTP_ERROR_AGREEMENT_ORDER.code,
    });
  });

  const completeFor = async (signer: User, forwarded: BTPCosignatureTimestamp[]) => {
    const id = randomUUID();
    return artifactFrom(
      bank,
      signer.identity,
      'BTPS_EVENT',
      {
        type: 'agreement_event',
        id,
        occurredAt: new Date().toISOString(),
        eventType: 'agreement_complete',
        agreement: agreementRef(agreement, bank.identity),
      },
      {
        extra: {
          id,
          relatesTo: [...copies.keys()].find((k) => copies.get(k)?.to === signer.identity),
          cosignatures,
          timestamps: forwarded,
        },
      },
    );
  };

  it('refuses a forward missing one of the timestamps it received', async () => {
    const complete = await completeFor(alice, timestamps.slice(0, 1));
    clientHost.trustStore.remember(copies.get(complete.relatesTo!)!);
    expect((await deliver(complete)).response?.status).toMatchObject({
      ok: false,
      error: BTP_ERROR_COSIGNATURE_TIMESTAMP.code,
    });
  });

  it('tells each signer the agreement is complete, forwarding every cosignature and its timestamp, which each opens to what was signed', async () => {
    for (const signer of [alice, sam]) {
      // Each token exactly as it was received.
      const complete = await completeFor(signer, timestamps);
      clientHost.trustStore.remember(copies.get(complete.relatesTo!)!);
      expect((await deliver(complete)).response?.status).toMatchObject({ ok: true, code: 200 });

      const arrived = clientHost.inbox.find((a) => a.id === complete.id)!;
      const opened = await open(signer, arrived);
      expect(opened.error).toBeUndefined();
      expect(opened.cosigned).toEqual(statements);
    }
  });

  describe('its evidence', () => {
    const keyOf = (identity: string) =>
      [bank, alice, sam].find((user) => user.identity === identity)?.keys.publicKey;
    let bundle: BTPEvidenceBundle;

    beforeAll(() => {
      // Every token that travelled beside the cosignatures, as received.
      bundle = buildEvidenceBundle(
        { originator: bank.identity, agreement, cosignatures, statements, timestamps },
        keyOf,
      );
    });

    it('checks offline: the content, the originator, each statement in turn, complete', async () => {
      const facts = await verifyEvidenceBundle(JSON.parse(JSON.stringify(bundle)));

      expect(facts).toMatchObject({
        originatorSignatureValid: true,
        termsAttached: true,
        complete: true,
      });
      for (const statement of facts.statements) {
        expect(statement).toMatchObject({
          signatureValid: true,
          keyKind: 'identity',
          statementMatches: true,
          agreementMatches: true,
          termsMatch: true,
          withinDeadline: true,
          inOrder: true,
        });
      }
    });

    it('checks from the command line, exiting 0 when complete, 1 when changed, 2 when it is no bundle', () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'btps-evidence-'));
      const write = (name: string, value: unknown) => {
        const file = path.join(dir, name);
        fs.writeFileSync(file, JSON.stringify(value));
        return file;
      };
      const changed = { ...bundle, agreement: { ...bundle.agreement, title: 'Another loan' } };
      // The bin as shipped: it imports @btps/sdk/trust, the built package (test:e2e builds it).
      const cli = path.resolve(__dirname, '../../bin/verify-evidence-bundle.mjs');
      const run = (file: string) => {
        const { status, stdout, stderr } = spawnSync(process.execPath, [cli, file], {
          encoding: 'utf8',
        });
        return { status, output: `${stdout}${stderr}` };
      };

      for (const [file, value, status] of [
        ['complete.json', bundle, 0],
        ['changed.json', changed, 1],
        ['nothing.json', { format: 'something-else' }, 2],
      ] as const) {
        const result = run(write(file, value));
        expect(result.status, result.output).toBe(status);
        // Each token's authority, by its certificate's subject.
        if (status === 0)
          expect(result.output).toContain('by CN=Test TSA: over this statement yes');
      }
      fs.rmSync(dir, { recursive: true, force: true });
    });

    it('reports the trusted timestamp each cosignature travelled with, and leaves complete as it was', async () => {
      expect(bundle.timestamps).toEqual(timestamps);
      const facts = await verifyEvidenceBundle(bundle, {
        trustedTimestampRoots: [authority.rootPem],
      });

      expect(facts.complete).toBe(true);
      for (const statement of facts.statements) {
        expect(statement.timestamp).toMatchObject({
          imprintMatches: true,
          signatureValid: true,
          timestampingKeyUsage: true,
          authority: 'CN=Test TSA',
          trusted: true,
        });
      }
    });
  });
});
