/**
 * @license
 * Copyright (c) 2025 Bhupendra Tamang
 * Licensed under the Apache License, Version 2.0
 * https://www.apache.org/licenses/LICENSE-2.0
 */

import {
  BTPErrorException,
  BTP_ERROR_RESOLVE_DNS,
  BTP_ERROR_SIG_VERIFICATION,
  BTP_ERROR_UNSUPPORTED_ENCRYPT,
  BTP_ERROR_VALIDATION,
  transformToBTPErrorException,
} from '@core/error/index.js';
import { BtpsClient } from './btpsClient.js';
import type {
  BTPAgentOptions,
  BTPClientResponse,
  BtpsAgentCommandOptions,
  BtpsAgentCommandParams,
  BtpsAgentDoc,
} from './types/index.js';
import type {
  AgentActionRequiringDocument,
  BTPAgentArtifact,
  BTPArtifactType,
  BTPDocType,
  BTPTransporterArtifact,
  BTPIdentityResDoc,
  AgentAction,
  BTPAgentDocument,
  BTPQueryResultEntry,
} from 'server/index.js';
import type {
  BTPCryptoArtifact,
  BTPCryptoResponse,
  BTPDecryptionKey,
  BTPEncryption,
  BTPSigningKey,
} from '@core/crypto/types.js';
import { BtpsAgentCommandCallSchema } from './libs/schema.js';
import { BtpEventSchema } from '@core/server/schemas/btpsDocsSchema.js';
import { BtpTransporterArtifactSchema } from '@core/server/schemas/artifacts/transporterSchema.js';
import { composeTrustRequestFor } from '@core/trust/shaping.js';
import type { BTPShaped } from '@core/server/types.js';
import { validate } from '@core/utils/validation.js';
import {
  AGENT_ACTIONS_REQUIRING_DOCUMENT,
  AGENT_TRANSPORTER_ACTIONS,
  artifactVersion,
} from '@core/server/constants/index.js';
import {
  decryptVerify,
  encryptBtpPayload,
  getFingerprintFromPem,
  signBtpPayload,
  signBtpPayloadWithSigner,
} from '@core/crypto/index.js';
import { randomUUID } from 'crypto';
import { isValidIdentity } from '@core/utils/index.js';
import { verifyTransporterSignature } from '@core/delegation/verifyTransporterSignature.js';
import { createDefaultKeyResolver } from '@core/crypto/keyResolver.js';

const mappedTransporterAction = AGENT_TRANSPORTER_ACTIONS;

export class BtpsAgent extends BtpsClient {
  private agentId: string;
  private readonly signingKey: BTPSigningKey;
  private readonly decryptionKey?: BTPDecryptionKey;

  constructor(agentOptions: BTPAgentOptions) {
    const { agent, btpIdentity, ...restOptions } = agentOptions;
    super({
      to: btpIdentity,
      ...restOptions,
    });

    if ('signer' in agent) {
      this.signingKey = agent.signer;
      this.decryptionKey = agent.decrypter;
    } else {
      this.signingKey = {
        publicKey: agent.identityCert,
        privateKey: agent.identityKey,
      };
      this.decryptionKey = agent.identityKey;
    }

    this.agentId = agent.id;

    const hasKey =
      'signer' in agent ? Boolean(agent.signer) : Boolean(agent.identityKey && agent.identityCert);
    if (!agent.id || !hasKey || !btpIdentity || !isValidIdentity(btpIdentity)) {
      throw new BTPErrorException({ message: 'Invalid agent or btpIdentity' });
    }
  }

  protected async getAgentArtifact(
    commandParams: BtpsAgentCommandParams,
  ): Promise<BTPCryptoResponse<BTPDocType>> {
    const { actionType, options, document: providedDocument } = commandParams;
    const agentArtifact: Partial<BTPAgentArtifact> = {
      action: actionType,
      agentId: this.agentId,
      to: commandParams.to,
    };

    const documentRequired = AGENT_ACTIONS_REQUIRING_DOCUMENT.includes(
      commandParams.actionType as AgentActionRequiringDocument,
    );

    if (documentRequired) {
      if (!providedDocument) {
        return await this.buildClientErrorResponse(
          new BTPErrorException(BTP_ERROR_VALIDATION, {
            cause: `Document is required for ${commandParams.actionType}`,
          }),
        );
      }
    }
    // If document is provided, add it to the agent artifact
    if (providedDocument) {
      agentArtifact.document = providedDocument as BTPAgentDocument;
    }

    // An agent artifact that carries a transporter artifact needs a server of that one's version.
    let carriedVersion: string | undefined;
    let shaped: BTPShaped | undefined;
    const needForTransport = Object.keys(mappedTransporterAction).includes(actionType);
    if (needForTransport) {
      const built = await this.buildTransportArtifact({
        ...commandParams,
        to: commandParams.to,
      });
      const { payload: transporterPayload, error: transporterError } = built;
      shaped = built.shaped;

      if (transporterError) {
        return await this.buildClientErrorResponse(transporterError);
      }
      if (transporterPayload) {
        agentArtifact.document = transporterPayload as BTPTransporterArtifact;
        carriedVersion = transporterPayload.version;
      }
    }

    const cryptoOptions = options ? { ...options } : undefined;
    /* If the action is auth.request, we don't need to encrypt the document as its authentication request */
    if (cryptoOptions && actionType === 'auth.request') {
      delete cryptoOptions.encryption;
    }

    agentArtifact.encryption = null;
    agentArtifact.id = randomUUID();
    agentArtifact.issuedAt = new Date().toISOString();
    agentArtifact.version = carriedVersion ?? artifactVersion({ document: agentArtifact.document });

    try {
      const signature =
        'sign' in this.signingKey
          ? await signBtpPayloadWithSigner(agentArtifact, this.signingKey)
          : signBtpPayload(agentArtifact, this.signingKey);
      agentArtifact.signature = signature;

      return {
        payload: agentArtifact as BTPCryptoArtifact<BTPDocType>,
        error: undefined,
        ...(shaped && { shaped }),
      };
    } catch (error) {
      return await this.buildClientErrorResponse(transformToBTPErrorException(error));
    }
  }

  protected async buildTransportArtifact(
    commandParams: BtpsAgentCommandParams,
  ): Promise<BTPCryptoResponse<BTPDocType>> {
    const { actionType, to } = commandParams;
    let { document, options } = commandParams;

    // Since 1.2: a trust request with permissions goes as its receiver's version allows.
    let shaped: BTPShaped | undefined;
    if (actionType === 'trust.request' && options?.permissions !== undefined) {
      const { permissions, given, entityType, change, renews } = options;
      const composed = await composeTrustRequestFor(
        to,
        { type: 'TRUST_REQ', document, permissions, given, entityType, change, renews },
        { versionFallback: options.versionFallback, btpMtsOptions: this.options.btpMtsOptions },
      );
      if (composed.error) return await this.buildClientErrorResponse(composed.error);
      if (composed.shaped) {
        shaped = composed.shaped;
        document = composed.payload.document as BtpsAgentDoc;
        options = {
          ...options,
          permissions: undefined,
          given: undefined,
          entityType: undefined,
          change: undefined,
          renews: undefined,
        };
      }
    }

    // Document validation is already handled by schema validation above
    // This check is redundant but kept for clarity
    if (!document) {
      return await this.buildClientErrorResponse(
        new BTPErrorException(BTP_ERROR_VALIDATION, {
          cause: `Document is required for ${actionType}`,
        }),
      );
    }
    if (options?.syncOf !== undefined && to.toLowerCase() !== this.options.to.toLowerCase()) {
      return await this.buildClientErrorResponse(
        new BTPErrorException(BTP_ERROR_VALIDATION, {
          cause: `A sync goes to the device's own address, ${this.options.to}, not ${to}`,
        }),
      );
    }
    // Get the selector for the to identity
    const receiverDnsTxt = options?.encryption
      ? (await this.resolveIdentity(to, this.options.to, this.decryptionKey)).response
      : await this.resolveBtpsHostDnsTxt(to);

    if (!receiverDnsTxt) {
      return await this.buildClientErrorResponse(
        new BTPErrorException(BTP_ERROR_RESOLVE_DNS, {
          cause: options?.encryption
            ? `Could not resolve identity or host and selector for: ${to}`
            : `Could not resolve host and selector for: ${to}`,
        }),
      );
    }

    let encryptedDocument: BtpsAgentDoc | string = document;
    let encryption: BTPEncryption | null = null;

    if (options?.encryption) {
      const { publicKey } = receiverDnsTxt as BTPIdentityResDoc & {
        hostname: string;
        port: number;
        version: string;
      };
      try {
        const { data, encryption: encryptionInfo } = encryptBtpPayload(
          document,
          publicKey,
          options.encryption,
        );
        encryptedDocument = data;
        encryption = encryptionInfo;
      } catch (error) {
        return await this.buildClientErrorResponse(
          new BTPErrorException(BTP_ERROR_UNSUPPORTED_ENCRYPT, {
            cause: `Failed to encrypt document for ${to}`,
            meta: {
              error: error,
            },
          }),
        );
      }
    }

    const artifactType = mappedTransporterAction[
      actionType as keyof typeof mappedTransporterAction
    ] as BTPArtifactType;

    // An event travels in an artifact with the event's own id.
    const event = artifactType === 'BTPS_EVENT' ? BtpEventSchema.safeParse(document) : undefined;

    // An artifact names the sender's own selector, the one its key is published at.
    const senderSelector = (await this.resolveBtpsHostDnsTxt(this.options.to))?.selector;
    if (!senderSelector) {
      return await this.buildClientErrorResponse(
        new BTPErrorException(BTP_ERROR_RESOLVE_DNS, {
          cause: `Could not resolve the selector of ${this.options.to}`,
        }),
      );
    }

    // Since 1.2: trust permissions, set on the envelope.
    const trustFields = {
      ...(options?.permissions !== undefined && { permissions: options.permissions }),
      ...(options?.entityType !== undefined && { entityType: options.entityType }),
      ...(options?.given !== undefined && { given: options.given }),
      ...(options?.change !== undefined && { change: options.change }),
      ...(options?.renews !== undefined && { renews: options.renews }),
      ...(options?.granted !== undefined && { granted: options.granted }),
    };

    const transporterArtifact: Omit<BTPTransporterArtifact, 'signature'> = {
      id: event?.success ? event.data.id : (options?.id ?? randomUUID()),
      issuedAt: new Date().toISOString(),
      // From the document as written, before it is encrypted.
      version: artifactVersion({
        type: artifactType,
        document,
        syncOf: options?.syncOf,
        documentType: options?.documentType,
        ...trustFields,
      }),
      type: artifactType,
      document: encryptedDocument as BTPDocType | string,
      from: this.options.to,
      to: to,
      selector: senderSelector,
      encryption: encryption,
      ...(options?.relatesTo !== undefined && { relatesTo: options.relatesTo }),
      ...(options?.syncOf !== undefined && { syncOf: options.syncOf }),
      ...(options?.documentType !== undefined && { documentType: options.documentType }),
      ...(options?.details !== undefined && { details: options.details }),
      ...(options?.cosignatures !== undefined && { cosignatures: options.cosignatures }),
      ...(options?.timestamps !== undefined && { timestamps: options.timestamps }),
      ...trustFields,
    };

    try {
      const signature =
        'sign' in this.signingKey
          ? await signBtpPayloadWithSigner(transporterArtifact, this.signingKey)
          : signBtpPayload(transporterArtifact, this.signingKey);

      // Since 1.2: a trust request or answer with permissions is checked as its
      // provider will check it (given what it asks, names, kinds) before it goes.
      if (Object.keys(trustFields).length > 0) {
        const checked = BtpTransporterArtifactSchema.safeParse({
          ...transporterArtifact,
          signature,
        });
        if (!checked.success) {
          return await this.buildClientErrorResponse(
            new BTPErrorException(BTP_ERROR_VALIDATION, {
              cause: checked.error.issues.map((issue) => issue.message).join('; '),
            }),
          );
        }
      }

      return {
        payload: {
          ...transporterArtifact,
          signature,
        } as BTPCryptoArtifact<BTPDocType>,
        error: undefined,
        ...(shaped && { shaped }),
      };
    } catch (error) {
      return this.buildClientErrorResponse(error as BTPErrorException);
    }
  }

  async command(
    actionType: AgentAction,
    identity: string,
    document?: BtpsAgentDoc,
    options?: BtpsAgentCommandOptions,
    timeoutMs?: number,
  ): Promise<BTPClientResponse> {
    // Validate command parameters using schema

    const commandParams: BtpsAgentCommandParams = {
      actionType: actionType,
      document,
      to: identity,
      options,
    };
    const validationResult = validate(BtpsAgentCommandCallSchema, commandParams);
    if (!validationResult.success) {
      const errorDetails = validationResult.error.issues
        .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
        .join(', ');

      return await this.buildClientErrorResponse(
        new BTPErrorException(BTP_ERROR_VALIDATION, {
          cause: `Command validation failed: ${errorDetails}`,
          meta: { validationErrors: validationResult.error.issues },
        }),
      );
    }

    const { payload, error, shaped } = await this.getAgentArtifact(commandParams);
    if (error) {
      return await this.buildClientErrorResponse(error);
    }

    const sent = await this.send(payload as BTPAgentArtifact, timeoutMs);
    return shaped ? { ...sent, shaped } : sent;
  }

  /**
   * Since 1.2: opens an encrypted query result with this device's own key,
   * through the `agentKey` its provider wrapped for it, and since 1.2 the
   * statements in its cosignatures through `agentKey.cosignatureKeys`. Who signed it is checked
   * as a server checks it on arrival (a delegation and its attestation too), and
   * the document as any decrypted one is.
   * @param entry - A query result entry with `agentKey`
   * @returns The artifact with its document decrypted, or the reason it could not be opened
   */
  async openResult(entry: BTPQueryResultEntry): Promise<BTPCryptoResponse<BTPDocType | string>> {
    const { artifact, agentKey } = entry;
    const refuse = (cause: string, error = BTP_ERROR_UNSUPPORTED_ENCRYPT) => ({
      payload: undefined,
      error: new BTPErrorException(error, { cause }),
    });
    if (!agentKey) return refuse('The result has no agentKey for this device');
    if (!this.decryptionKey) return refuse('This device holds no key to decrypt with');
    if (!('selector' in artifact) || (!artifact.encryption && !agentKey.cosignatureKeys)) {
      return refuse(
        'Only an encrypted transporter artifact, or one with cosignatures, is opened with an agentKey',
      );
    }

    const ownPublicKey =
      'sign' in this.signingKey
        ? (await this.signingKey.getPublicKey()).publicKey
        : this.signingKey.publicKey;
    if (getFingerprintFromPem(ownPublicKey) !== agentKey.fingerprint) {
      return refuse(
        `The agentKey is wrapped to the device key ${agentKey.fingerprint}, not the one this device holds: finish moving to the new key first`,
      );
    }

    try {
      // A sender's key not in DNS is asked of its host, as this device's identity, as a server asks it.
      const keyResolver =
        this.options.keyResolver ??
        createDefaultKeyResolver({ from: this.options.to, btpMtsOptions: this.options.btpMtsOptions });
      const signed = await verifyTransporterSignature(artifact, keyResolver);
      if (!signed.isValid || !signed.signerKey) {
        return {
          payload: undefined,
          error: signed.error ?? new BTPErrorException(BTP_ERROR_SIG_VERIFICATION),
        };
      }
      return await decryptVerify<BTPDocType | string>(
        signed.signerKey,
        { ...artifact },
        this.decryptionKey,
        agentKey.key,
        agentKey.cosignatureKeys,
      );
    } catch (error) {
      return { payload: undefined, error: transformToBTPErrorException(error) };
    }
  }

  destroy(soft: boolean = false) {
    if (soft) {
      super.end();
    } else {
      super.destroy();
    }
  }
}
