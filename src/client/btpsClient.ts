/**
 * @license
 * Copyright (c) 2025 Bhupendra Tamang
 * Licensed under the Apache License, Version 2.0
 * https://www.apache.org/licenses/LICENSE-2.0
 */

import tls, { type TLSSocket } from 'tls';
import { EventEmitter } from 'events';
import {
  BtpsLineFramer,
  lineFramerStream,
  linePieces,
  linePiecesWithDocument,
} from '@core/framing/index.js';
import {
  getBtpAddressParts,
  getDnsIdentityParts,
  getHostAndSelector,
  isBtpsAgentArtifact,
  isBtpsTransportArtifact,
  isValidIdentity,
  resolvePublicKey,
} from '@core/utils/index.js';
import {
  BTPClientOptions,
  BTPClientResponse,
  BTPDocumentPieces,
  BtpsClientEvents,
  BtpsHostDnsTxt,
  BTPSRetryInfo,
  ConnectionStates,
  TypedEventEmitter,
  UpdateBTPClientOptions,
} from './types/index.js';
import {
  BTP_ERROR_CONNECTION_CLOSED,
  BTP_ERROR_CONNECTION_ENDED,
  BTP_ERROR_IDENTITY,
  BTP_ERROR_IDENTITY_NOT_FOUND,
  BTP_ERROR_RESOLVE_DNS,
  BTP_ERROR_RESOLVE_PUBKEY,
  BTP_ERROR_SIG_VERIFICATION,
  BTP_ERROR_SOCKET_TIMEOUT,
  BTP_ERROR_TIMEOUT,
  BTP_ERROR_VALIDATION,
  BTP_ERROR_VERSION_UNSUPPORTED,
  BTPErrorException,
  transformToBTPErrorException,
} from '@core/error/index.js';
import type {
  BTPArtifact,
  BTPControlArtifact,
  BTPIdentityLookupRequest,
  BTPIdentityResDoc,
  BTPServerResponse,
} from '@core/server/types.js';
import {
  BTP_PROTOCOL_VERSION,
  DEFAULT_MAX_ARTIFACT_AGE_SECONDS,
  MIN_SUPPORTED_VERSION,
  artifactVersion,
  isVersionBelow,
} from '@core/server/constants/index.js';
import { randomUUID } from 'crypto';
import isEmpty from 'lodash/isEmpty.js';
import { BTPCryptoResponse, BTPDecryptionKey, VerifyEncryptedPayload } from '@core/crypto/types.js';
import { decryptVerify } from '@core/crypto/decryptVerify.js';
import { assertStrictJson } from '@core/crypto/jcs.js';
import { validate } from '@core/utils/validation.js';
import { BtpArtifactServerSchema } from '@core/server/schemas/artifacts/artifacts.js';
import { sameIdentity } from '@core/server/schemas/helpers.js';
import type { BTPKeyChainLookup } from '@core/trust/types.js';
import {
  DEFAULT_CONNECT_TIMEOUT_MS,
  DEFAULT_REPLY_TIMEOUT_MS,
  KEY_CHAIN_REPLY_TIMEOUT_MS,
  MIN_CONNECT_TIMEOUT_MS,
  MIN_REPLY_TIMEOUT_MS,
  resolveTimeoutMs,
} from './libs/timeouts.js';

type SocketResult =
  | { socket: TLSSocket; error: undefined }
  | { socket: undefined; error: BTPErrorException };

/** Settles once `socket` can take more, or has closed: a write waiting for room never waits for ever. */
const drainedOrClosed = (socket: TLSSocket): Promise<void> =>
  new Promise((resolve) => {
    const done = () => {
      socket.off('drain', done);
      socket.off('close', done);
      resolve();
    };
    socket.once('drain', done);
    socket.once('close', done);
  });

export class BtpsClient {
  protected socket?: TLSSocket;
  protected emitter: EventEmitter = new EventEmitter();
  protected retries = 0;
  protected states: ConnectionStates = {
    isConnecting: false,
    isConnected: false,
    isDraining: false,
    isDestroyed: false,
    shouldRetry: true,
  };
  protected queue = new Map<
    string,
    {
      artifact: BTPArtifact;
      resolve: (v: BTPClientResponse) => void;
      timeout: NodeJS.Timeout;
      /** The connection it was written to: only that connection's end can answer it. */
      socket?: TLSSocket;
    }
  >();
  /** The connection being made, which every send waiting for one shares. */
  protected connecting?: Promise<SocketResult>;
  /** Each connection's lines being written, one after another: one line's pieces never fall between another's. */
  protected writing = new WeakMap<TLSSocket, Promise<void>>();
  /** Lines being read: a connection that ends waits for them, so an answer that came first is not lost. */
  protected reading = new Set<Promise<void>>();

  protected connectTimeoutMs: number;
  protected replyTimeoutMs: number;

  constructor(protected options: BTPClientOptions) {
    const { to } = this.options;
    // Validate to identity
    if (!to || !isValidIdentity(to)) {
      throw new BTPErrorException(BTP_ERROR_IDENTITY, {
        cause: 'Invalid to identity',
      });
    }
    this.connectTimeoutMs = resolveTimeoutMs(
      'connectTimeoutMs',
      options.connectTimeoutMs,
      MIN_CONNECT_TIMEOUT_MS,
      DEFAULT_CONNECT_TIMEOUT_MS,
    );
    this.replyTimeoutMs = resolveTimeoutMs(
      'replyTimeoutMs',
      options.replyTimeoutMs,
      MIN_REPLY_TIMEOUT_MS,
      DEFAULT_REPLY_TIMEOUT_MS,
    );
  }

  /**
   * The open connection, or a new one. A connection the server has ended, or
   * that failed, is never written to again: the next send makes a new one.
   * Sends that arrive while one is being made wait for that one.
   */
  protected async getSocket(): Promise<SocketResult> {
    if (this.socket && this.isOpen(this.socket)) {
      // A server that ends a connection does so just after its last answer: that end is let in first.
      await new Promise((resolve) => setImmediate(resolve));
    }
    const current = this.socket;
    if (current && this.isOpen(current)) return { socket: current, error: undefined };
    if (current) {
      this.socket = undefined;
      current.destroy();
    }
    this.connecting ??= this.connect().finally(() => {
      this.connecting = undefined;
    });
    return this.connecting;
  }

  protected isOpen(socket: TLSSocket): boolean {
    return this.states.isConnected && !socket.destroyed && !socket.writableEnded;
  }

  /** Connects, trying again `maxRetries` times, `retryDelayMs` apart, when a try fails in a way worth retrying. */
  protected async connect(): Promise<SocketResult> {
    this.states.isConnecting = true;
    // Each new connection has its own tries: what an earlier one was told does not stop this one.
    this.retries = 0;
    this.states.shouldRetry = true;
    for (;;) {
      const result = await this.connectOnce();
      if (result.socket && this.states.isDestroyed) {
        // Destroyed while connecting: what was made is not kept.
        result.socket.destroy();
        this.socket = undefined;
        return {
          socket: undefined,
          error: new BTPErrorException({ message: 'BtpsClient instance is destroyed' }),
        };
      }
      if (result.socket) return result;
      const info = this.getRetryInfo(result.error);
      this.emitError({ ...info, error: result.error });
      if (!info.willRetry) {
        this.states.isConnecting = false;
        return result;
      }
      this.retries++;
      await new Promise((resolve) => setTimeout(resolve, this.options.retryDelayMs ?? 1000));
    }
  }

  protected async connectOnce(): Promise<SocketResult> {
    const btpHostDnsConfig = await this.resolveBtpsHostDnsTxt(this.options.to);
    if (!btpHostDnsConfig) {
      const error = new BTPErrorException({
        message: `DNS resolution failed for ${this.options.to}`,
      });
      return { socket: undefined, error };
    }

    const { hostname, port } = btpHostDnsConfig;

    const tlsOptions = {
      ...this.options.btpMtsOptions,
      host: hostname,
      port: port,
    };

    return new Promise((resolve) => {
      let settled = false;
      // A receiver that is down costs a sender only this long per attempt.
      const connectTimer = setTimeout(() => {
        sock.destroy(
          new BTPErrorException(BTP_ERROR_SOCKET_TIMEOUT, {
            cause: `could not connect within ${this.connectTimeoutMs} ms`,
          }),
        );
      }, this.connectTimeoutMs);
      const sock = tls.connect(tlsOptions, () => {
        clearTimeout(connectTimer);
        settled = true;
        this.states.isConnected = true;
        this.states.isConnecting = false;
        sock.ref(); // keep process alive on connect

        this.socket = sock;
        this.emitter.emit('connected', {
          identity: this.options.to,
          retries: this.retries,
          states: this.states,
          socket: sock,
        });
        resolve({ socket: sock, error: undefined });
      });
      // A connection that fails before it is made answers this try, not the client.
      const failed = (err: unknown) => {
        clearTimeout(connectTimer);
        if (settled) return;
        settled = true;
        resolve({ socket: undefined, error: transformToBTPErrorException(err) });
      };
      sock.once('error', failed);
      sock.once('close', () =>
        failed(
          new BTPErrorException(BTP_ERROR_CONNECTION_CLOSED, { cause: 'closed while connecting' }),
        ),
      );
      this.attachListeners(sock);
      const idleMs = this.options.connectionTimeoutMs;
      if (idleMs) {
        // An idle connection is closed, never one with an artifact waiting for
        // its answer; the client stays usable and reconnects on the next send.
        sock.setTimeout(idleMs, () => {
          if (this.queue.size > 0) {
            sock.setTimeout(idleMs);
            return;
          }
          this.end();
        });
      }
    });
  }

  /**
   * A connection's events concern that connection: the sends written to it,
   * and the client's state only while it is the current one. An older
   * connection closing late leaves a newer one alone.
   */
  protected attachListeners(socket: TLSSocket) {
    // Each answer is one line, cut in time that grows with the line (BtpsLineFramer). No limit: a
    // server's answer may carry what an agent fetches.
    socket
      .pipe(lineFramerStream(BtpsLineFramer.utf8()))
      .on('data', (line: string) => void this.onData(line, socket));

    // Nothing more can arrive on it: once the lines already received are read, what still waits on it fails.
    const over = (error: BTPErrorException) => {
      if (this.socket === socket) {
        this.states.isConnected = false;
        this.states.isConnecting = false;
      }
      void Promise.allSettled([...this.reading]).then(() => this.failSendsOn(socket, error));
    };

    socket.on('error', (err: unknown) => {
      const error = transformToBTPErrorException(err);
      // Before it was made, the try that made it reports it (connectOnce).
      if (this.socket === socket) this.emitError({ ...this.getRetryInfo(error), error });
      over(error);
    });

    socket.on('end', () => {
      const error = new BTPErrorException(BTP_ERROR_CONNECTION_ENDED);
      if (this.socket === socket) this.emitter.emit('end', { ...this.getRetryInfo(), error });
      over(error);
    });

    socket.on('close', () => {
      const error = new BTPErrorException(BTP_ERROR_CONNECTION_CLOSED, {
        cause: 'connection closed',
      });
      if (this.socket === socket) {
        this.emitter.emit('end', { ...this.getRetryInfo(error), error });
        this.socket = undefined;
      }
      over(error);
    });
  }

  /** Answers every send written to `socket` that is still waiting, with `error`. */
  protected failSendsOn(socket: TLSSocket, error: BTPErrorException) {
    for (const [id, pending] of this.queue) {
      if (pending.socket !== socket) continue;
      clearTimeout(pending.timeout);
      this.queue.delete(id);
      pending.resolve({ response: undefined, error });
    }
    this.unrefSocketIfNoQueue();
  }

  protected async onData(line: string, socket?: TLSSocket) {
    const read = this.readLine(line, socket);
    this.reading.add(read);
    try {
      await read;
    } finally {
      this.reading.delete(read);
    }
  }

  protected async readLine(line: string, socket?: TLSSocket) {
    if (!line.trim()) return;

    try {
      assertStrictJson(line);
      const msg: BTPServerResponse = JSON.parse(line);
      this.states.shouldRetry = false;
      const { isValid: validSignature, error } = await this.verifyServerMessage(msg);
      // Since 1.2: the server ends this connection after this answer, so nothing
      // more is written to it and the next send makes a new one. Only an answer
      // this client takes says so: with requireSignedBy, one signed as required.
      if (validSignature && msg?.status?.closing === true && socket && this.socket === socket) {
        this.states.isConnected = false;
      }
      // An error the server could not tie to a request, such as a line it
      // could not parse, has no reqId: while one send is waiting, it is that one's.
      const reqId =
        msg?.reqId ??
        (msg?.type === 'btps_error' && this.queue.size === 1
          ? this.queue.keys().next().value
          : undefined);
      if (reqId && this.queue.has(reqId)) {
        const pendingMsg = { ...this.queue.get(reqId)! };
        const { resolve, timeout } = pendingMsg;
        this.queue.delete(reqId);
        clearTimeout(timeout);
        resolve({
          response: validSignature ? msg : undefined,
          error: !validSignature ? error : this.versionRefusal(msg),
        });
        this.unrefSocketIfNoQueue();
      } else {
        this.emitter.emit('message', { response: msg, validSignature, error });
      }
    } catch (e) {
      const err = new SyntaxError(`Invalid JSON: ${e}`);
      this.states.shouldRetry = false;
      this.emitError({ error: err, ...this.getRetryInfo(err) });
    }
  }

  /**
   * Unref the socket when there are no pending requests to allow process termination
   */
  protected unrefSocketIfNoQueue() {
    if (this.queue.size === 0 && this.socket && !this.socket.destroyed) {
      this.socket.unref();
    }
  }

  /**
   * Cleanup the queue
   * @param resolveError - The error to resolve
   */
  protected cleanupQueue(resolveError?: BTPErrorException) {
    if (this.queue.size === 0) return;
    for (const [_id, qItem] of this.queue) {
      clearTimeout(qItem.timeout);
      if (resolveError) {
        qItem.resolve({
          response: undefined,
          error: resolveError,
        });
      }
    }
    this.queue.clear();
  }

  /**
   * Hands an error to the client's 'error' listeners, or logs it when there are
   * none: an 'error' event nobody listens to throws inside the SDK.
   */
  protected emitError(errorInfo: BTPSRetryInfo & { error: Error }): void {
    if (this.emitter.listenerCount('error') === 0) {
      console.error('[BtpsClient]::Unhandled error:', errorInfo);
    } else {
      this.emitter.emit('error', errorInfo);
    }
  }

  /**
   * Get the retry info
   * @param forError - The error to get the retry info
   * @returns The retry info
   */
  protected getRetryInfo(forError?: unknown): BTPSRetryInfo {
    const maxRetries = this.options.maxRetries ?? 5;
    let willRetry = this.retries < maxRetries;

    if (
      this.states.isDestroyed ||
      forError instanceof SyntaxError ||
      this.isNonRetryableError(forError) ||
      !this.states.shouldRetry
    ) {
      willRetry = false;
    }

    return {
      willRetry,
      retriesLeft: willRetry ? maxRetries - this.retries - 1 : 0,
      attempt: this.retries,
    };
  }

  /**
   * Build the client error response
   * @param error - The error to build the response
   * @returns The client error response
   */
  buildClientErrorResponse<T>(
    error: BTPErrorException,
    responseProp: string = 'response',
  ): Promise<T> {
    return Promise.resolve({ [responseProp]: undefined, error } as T);
  }

  /**
   * Update the client options
   * @param options - The options to update
   */
  update(options: UpdateBTPClientOptions): void {
    const {
      maxRetries,
      retryDelayMs,
      connectTimeoutMs,
      replyTimeoutMs,
      connectionTimeoutMs,
      maxQueue,
    } = options;
    this.options.maxRetries = maxRetries ?? this.options.maxRetries;
    this.options.retryDelayMs = retryDelayMs ?? this.options.retryDelayMs;
    if (connectTimeoutMs !== undefined) {
      this.connectTimeoutMs = resolveTimeoutMs(
        'connectTimeoutMs',
        connectTimeoutMs,
        MIN_CONNECT_TIMEOUT_MS,
        DEFAULT_CONNECT_TIMEOUT_MS,
      );
    }
    if (replyTimeoutMs !== undefined) {
      this.replyTimeoutMs = resolveTimeoutMs(
        'replyTimeoutMs',
        replyTimeoutMs,
        MIN_REPLY_TIMEOUT_MS,
        DEFAULT_REPLY_TIMEOUT_MS,
      );
    }
    this.options.connectionTimeoutMs = connectionTimeoutMs ?? this.options.connectionTimeoutMs;
    this.options.maxQueue = maxQueue ?? this.options.maxQueue;
  }

  /**
   * Get the connection states
   * @returns The connection states
   */
  getConnectionStates(): ConnectionStates {
    return this.states;
  }

  /**
   * Resolve the btp host and dns config
   * @param receiverId - The identity of the receiver
   * @returns The btp host and dns config
   */
  resolveBtpsHostDnsTxt(receiverId: string): Promise<BtpsHostDnsTxt | undefined> {
    return new Promise((resolve) => {
      if (this.options?.host) {
        const addressParts = getBtpAddressParts(this.options.host);
        const hostname = addressParts?.hostname ?? this.options.host;
        const port = addressParts?.port
          ? parseInt(addressParts.port, 10)
          : (this.options?.port ?? 3443); // default port for btps
        // If host is provided, use it
        resolve({
          hostname,
          selector: this.options?.hostSelector ?? 'btps1',
          version: this.options?.version ?? BTP_PROTOCOL_VERSION,
          port,
          ...(this.options?.hostOperator ? { operator: this.options.hostOperator } : {}),
        });
        return;
      }

      getHostAndSelector(receiverId)
        .then((btpConfig) => {
          if (!btpConfig) {
            resolve(undefined);
            return;
          }

          const addressParts = getBtpAddressParts(btpConfig.host);
          if (!addressParts) {
            resolve(undefined);
            return;
          }

          const hostname = addressParts.hostname;
          const port = addressParts?.port ? parseInt(addressParts.port, 10) : 3443; // default port for btps

          resolve({
            hostname,
            port,
            selector: btpConfig.selector,
            version: btpConfig.version,
            ...(btpConfig.operator ? { operator: btpConfig.operator } : {}),
          });
        })
        .catch(() => {
          resolve(undefined);
        });
    });
  }

  protected processResolveOnError(
    artifactId: string,
    error: BTPErrorException,
    resolveOnError?: {
      resolve: (v: BTPClientResponse) => void;
      timeout: NodeJS.Timeout;
    },
  ): void {
    const { resolve, timeout } = resolveOnError ?? {};

    if (resolve) {
      resolve({ response: undefined, error });
    } else {
      this.emitError({ error, ...this.getRetryInfo(error) });
    }
    if (timeout) clearTimeout(timeout);
    if (this.queue.has(artifactId)) this.queue.delete(artifactId);
    // Unref socket if no more pending requests
    this.unrefSocketIfNoQueue();
  }

  /**
   * Send the artifact to the server
   * @param artifact - The artifact to send
   */
  protected sendArtifact(
    artifact: BTPArtifact,
    resolveOnError?: {
      resolve: (v: BTPClientResponse) => void;
      timeout: NodeJS.Timeout;
    },
    documentPieces?: BTPDocumentPieces,
  ): void {
    const { isValid, error } = this.validateArtifact(artifact);
    if (!isValid) {
      this.processResolveOnError(artifact.id, error, resolveOnError);
      return;
    }

    if (
      this.socket?.destroyed ||
      this.socket?.writableEnded ||
      !this.states.isConnected ||
      this.states.isDestroyed ||
      this.states.isConnecting
    ) {
      this.processResolveOnError(
        artifact.id,
        new BTPErrorException(BTP_ERROR_CONNECTION_CLOSED, {
          cause: 'connection closed',
        }),
        resolveOnError,
      );
      return;
    }

    const socket = this.socket;
    if (!socket) return;
    // Written after the lines before it on this connection, a piece at a time (writeLine). One that cannot be
    // written is this send's error; the connection's own end answers every send written to it as before.
    const written = (this.writing.get(socket) ?? Promise.resolve())
      .then(() => this.writeLine(socket, artifact, documentPieces))
      .catch((error: unknown) => {
        this.processResolveOnError(
          artifact.id,
          transformToBTPErrorException(error),
          resolveOnError,
        );
      });
    this.writing.set(socket, written);
  }

  /**
   * One artifact's line, `JSON.stringify(artifact) + '\n'`, written a piece at a time (linePieces), each waiting while
   * the connection's buffer is full: an artifact carrying tens of megabytes is never made into one string, nor one
   * buffer, to be sent. The bytes written are the same. With `documentPieces`, an encrypted artifact's document is written
   * from its text in pieces (linePiecesWithDocument), never held whole. A line that fails once some of it is written
   * ends its connection, so a receiver never reads it as a whole line; every send written to it is answered so.
   */
  protected async writeLine(
    socket: TLSSocket,
    artifact: BTPArtifact,
    documentPieces?: BTPDocumentPieces,
  ): Promise<void> {
    const pieces = documentPieces
      ? linePiecesWithDocument(
          artifact as unknown as Record<string, unknown>,
          documentPieces.pieces(),
        )
      : linePieces(artifact);
    let written = false;
    try {
      for await (const piece of pieces) {
        if (socket.destroyed || socket.writableEnded) {
          throw new BTPErrorException(BTP_ERROR_CONNECTION_CLOSED, {
            cause: 'connection closed',
          });
        }
        written = true;
        if (!socket.write(piece)) await drainedOrClosed(socket);
      }
    } catch (error) {
      if (written && !socket.destroyed) socket.destroy();
      throw error;
    }
  }

  /**
   * Dispatch the artifact to the server
   * @param job - The job to dispatch
   *
   */
  protected async dispatch(job: {
    artifact: BTPArtifact;
    resolve: (v: BTPClientResponse) => void;
    timeoutMs: number;
    documentPieces?: BTPDocumentPieces;
  }) {
    // Ensure socket
    const { artifact, resolve, timeoutMs, documentPieces } = job;
    const id = artifact.id;
    const timeout = setTimeout(() => {
      if (this.queue.has(id)) this.queue.delete(id);
      resolve({
        response: undefined,
        error: new BTPErrorException(BTP_ERROR_TIMEOUT, {
          cause: `timeout waiting for response reqId=${id}`,
        }),
      });
      // Unref socket if no more pending requests
      this.unrefSocketIfNoQueue();
    }, timeoutMs);

    this.queue.set(id, { artifact, resolve, timeout });

    // Every send waiting for the same connection is given the same answer: each settles its own.
    const { socket, error } = await this.getSocket();
    const pending = this.queue.get(id);
    // Timed out, or the client was destroyed, while connecting.
    if (!pending) return;

    if (error) {
      this.queue.delete(id);
      clearTimeout(timeout);
      resolve({
        response: undefined,
        error,
      });
      // Unref socket if no more pending requests
      this.unrefSocketIfNoQueue();
      return;
    }

    // Keep process alive while there are pending requests
    socket.ref();
    pending.socket = socket;
    this.sendArtifact(artifact, { resolve, timeout }, documentPieces);
  }

  /**
   * Check if the error is non-retryable
   * @param err - The error to check
   * @returns True if the error is non-retryable, false otherwise
   */
  protected isNonRetryableError(err: unknown): boolean {
    const message = ((err as BTPErrorException)?.message ?? '').toLowerCase();
    const nonRetrayableError = [
      'client disconnected after inactivity',
      'already connecting',
      'dns resolution failed',
      'invalid identity',
      'invalid btpaddress',
      'invalid hostname',
      'invalid artifact',
      'unsupported protocol',
      'signature verification failed',
      'destroyed',
    ];
    return nonRetrayableError.some((m) => message.includes(m));
  }

  /** A signature key: from the keyResolver when one is given, else from DNS, as without one. */
  protected signatureKey(identity: string, selector: string): Promise<string | undefined> {
    return this.options.keyResolver
      ? this.options.keyResolver.resolvePublicKey(identity, selector, 'verify')
      : resolvePublicKey(identity, selector);
  }

  protected async verifyServerMessage(
    msg: BTPServerResponse,
  ): Promise<{ isValid: true; error: undefined } | { isValid: false; error: BTPErrorException }> {
    const { signature, signedBy, selector } = msg;
    // A client that requires its server's signature takes no answer but one signed by that
    // signer under that selector, and refuses any other before it looks up a key.
    const required = this.options.requireSignedBy;
    // An identity compares without case, as everywhere in BTPS; a selector exactly.
    const isRequiredSigner =
      signedBy?.toLowerCase() === required?.identity.toLowerCase() &&
      selector === required?.selector;
    if (required && (!signature || !isRequiredSigner)) {
      return {
        isValid: false,
        error: new BTPErrorException(BTP_ERROR_SIG_VERIFICATION, {
          cause: signature
            ? `the answer is signed by ${signedBy} under ${selector}, not by ${required.identity} under ${required.selector}`
            : `the answer is not signed, and ${required.identity} must sign every answer`,
        }),
      };
    }
    /* If the message is not signed, no need to decrypt and verify as it is system message */
    if (!msg.signature) {
      return {
        isValid: true,
        error: undefined,
      };
    }

    if (signature && signedBy && selector) {
      let senderPubPem: string | undefined;
      let error: BTPErrorException | undefined;
      try {
        senderPubPem = await this.signatureKey(signedBy, selector);
        if (!senderPubPem) {
          error = new BTPErrorException(BTP_ERROR_SIG_VERIFICATION, {
            cause: `Failed to resolve public key for identity: ${signedBy} and selector: ${selector}`,
            meta: msg,
          });
        }
      } catch (err) {
        error = transformToBTPErrorException(err, {
          cause: `Failed to resolve public key for identity: ${signedBy} and selector: ${selector}`,
          meta: { msg },
        });
      }

      if (error) {
        return {
          isValid: false,
          error,
        };
      }

      // Verified as signed: adding a field it was not signed with would fail it.
      const { error: decryptError } = await this.decryptVerifyArtifact(
        msg as VerifyEncryptedPayload<BTPServerResponse>,
        senderPubPem!,
      );

      if (decryptError) {
        return {
          isValid: false,
          error: decryptError,
        };
      }

      return {
        isValid: true,
        error: undefined,
      };
    }

    return {
      isValid: false,
      error: new BTPErrorException(BTP_ERROR_VALIDATION, {
        cause: 'Message is either not signed or does not have signedBy',
        meta: msg,
      }),
    };
  }

  protected validateArtifact(
    artifact: BTPArtifact,
  ): { isValid: true; error: undefined } | { isValid: false; error: BTPErrorException } {
    const validationResult = validate(BtpArtifactServerSchema, artifact);
    if (!validationResult.success) {
      return {
        isValid: false,
        error: new BTPErrorException(BTP_ERROR_VALIDATION, {
          cause: 'Invalid artifact',
          meta: validationResult.error.issues.reduce(
            (acc, issue) => {
              acc[issue.path.join('.')] = issue.message;
              return acc;
            },
            {} as Record<string, string>,
          ),
        }),
      };
    }
    const understamped = this.understamped(artifact);
    if (understamped) {
      return {
        isValid: false,
        error: new BTPErrorException(BTP_ERROR_VALIDATION, { cause: understamped }),
      };
    }
    return { isValid: true, error: undefined };
  }

  /**
   * Why an artifact is stamped lower than it needs, or undefined. One that uses
   * what 1.2 adds under 1.1.0 would be read by a 1.1 receiver as something
   * else, and an agent artifact needs its server to speak what it carries.
   */
  protected understamped(artifact: BTPArtifact): string | undefined {
    const carried = isBtpsAgentArtifact(artifact) ? artifact.document : undefined;
    const transporter = isBtpsTransportArtifact(carried) ? carried : artifact;
    if (!isBtpsTransportArtifact(transporter)) return undefined;
    const needed = artifactVersion({ ...transporter });
    if (isVersionBelow(transporter.version, needed)) {
      return `stamped ${transporter.version}, but it uses what ${needed} adds`;
    }
    if (transporter !== artifact && isVersionBelow(artifact.version, transporter.version)) {
      return `an agent artifact stamped ${artifact.version} carries one stamped ${transporter.version}`;
    }
    return undefined;
  }

  /**
   * A receiver's refusal of the artifact's version, as an error naming the
   * version the receiver speaks (the version of its answer), so a sender can
   * decide what to send it instead. Undefined for any other answer.
   */
  protected versionRefusal(msg: BTPServerResponse): BTPErrorException | undefined {
    if (msg.type !== 'btps_error' || msg.status?.error !== BTP_ERROR_VERSION_UNSUPPORTED.code) {
      return undefined;
    }
    return new BTPErrorException(BTP_ERROR_VERSION_UNSUPPORTED, {
      cause: msg.status.message,
      meta: { receiverVersion: msg.version },
    });
  }

  /**
   * The protocol version the server speaks, from its answer to a PING. The
   * PING is stamped 1.1.0, so every 1.1 and 1.2 server answers it.
   */
  async getServerVersion(): Promise<
    { version: string; error: undefined } | { version: undefined; error: BTPErrorException }
  > {
    const ping: BTPControlArtifact = {
      version: MIN_SUPPORTED_VERSION,
      id: randomUUID(),
      issuedAt: new Date().toISOString(),
      action: 'PING',
    };
    const { response, error } = await this.send(ping);
    if (response?.version) return { version: response.version, error: undefined };
    return {
      version: undefined,
      error: error ?? new BTPErrorException(BTP_ERROR_VALIDATION, { cause: 'no answer to PING' }),
    };
  }

  /**
   * Send the artifact to the server
   * @param artifact - The artifact to send
   * @param timeoutMs - How long to wait for the answer, in ms: the client's `replyTimeoutMs` by default, never below 10000
   * @param documentPieces - Since 1.2: an encrypted artifact's document as its text in pieces, written in its place and never
   * held whole; the artifact's own `document` is then the empty string
   * @returns The response from the server
   */
  async send(
    artifact: BTPArtifact,
    timeoutMs?: number,
    documentPieces?: BTPDocumentPieces,
  ): Promise<BTPClientResponse> {
    timeoutMs =
      timeoutMs === undefined
        ? this.replyTimeoutMs
        : resolveTimeoutMs('replyTimeoutMs', timeoutMs, MIN_REPLY_TIMEOUT_MS, this.replyTimeoutMs);
    if (this.states.isDestroyed) {
      return this.buildClientErrorResponse(
        new BTPErrorException({ message: 'BtpsClient instance is destroyed' }),
        'response',
      );
    }

    const { isValid, error } = this.validateArtifact(artifact);
    if (!isValid) {
      return this.buildClientErrorResponse(error, 'response');
    }
    const record = artifact as unknown as Record<string, unknown>;
    if (documentPieces && (!record.encryption || record.document !== '')) {
      return this.buildClientErrorResponse(
        new BTPErrorException(BTP_ERROR_VALIDATION, {
          cause:
            'a document in pieces is an encrypted one, its artifact carrying the empty string in its place',
        }),
        'response',
      );
    }

    // Ensure id exists for correlation
    const id = artifact.id ?? randomUUID();
    artifact.id = id;
    artifact.issuedAt = artifact.issuedAt ?? new Date().toISOString();

    return await new Promise<BTPClientResponse>((resolve) => {
      const job = { artifact, resolve, timeoutMs, documentPieces };

      if (this.queue.size < (this.options.maxQueue ?? 100)) {
        void this.dispatch(job);
      } else {
        resolve({
          response: undefined,
          error: new BTPErrorException(
            {
              message: 'request queue full. Please try again later or increase maxQueue',
            },
            { meta: { maxQueue: this.options.maxQueue ?? 100 } },
          ),
        });
      }
    });
  }

  /**
   * Decrypt and verify the artifact
   * @param artifact - The artifact to decrypt and verify
   * @param senderPubPem - The public key of the sender
   * @returns The decrypted and verified artifact
   */
  decryptVerifyArtifact = async <T = Record<string, unknown>>(
    artifact: VerifyEncryptedPayload<T>,
    senderPubPem: string,
    receiverKey?: BTPDecryptionKey,
  ): Promise<BTPCryptoResponse<T>> => {
    return await decryptVerify(senderPubPem, artifact, receiverKey);
  };

  /**
   * Resolve the identity
   * @param identity - The identity to resolve
   * @param from - The from identity
   * @param receiverKey - The receiver's private key, or a Decrypter holding it
   * @param identitySelector - Since 1.2: the identity's key at this selector, not its current one, as a signature
   * names its key (one made before a rotation names the key it was made with)
   * @returns The resolved identity
   */
  async resolveIdentity(
    identity: string,
    from: string,
    receiverKey?: BTPDecryptionKey,
    identitySelector?: string,
  ): Promise<
    | {
        response: BTPIdentityResDoc & {
          hostname: string;
          port: number;
          version: string;
          /** When the host answered: the protocol version its server speaks, from its signed answer. */
          serverVersion?: string;
        };
        error: undefined;
      }
    | {
        response: undefined;
        error: BTPErrorException;
      }
  > {
    if (!isValidIdentity(identity) || !isValidIdentity(from)) {
      return await this.buildClientErrorResponse(
        new BTPErrorException(BTP_ERROR_IDENTITY, {
          cause: `invalid identity: ${identity} or ${from}`,
        }),
      );
    }

    /* Resolve the btp host and dns config */
    const btpHostDnsConfig = await this.resolveBtpsHostDnsTxt(identity);

    if (!btpHostDnsConfig) {
      return await this.buildClientErrorResponse(
        new BTPErrorException(BTP_ERROR_RESOLVE_DNS, {
          cause: `DNS resolution failed for ${identity}`,
        }),
      );
    }

    const { selector: hostSelector, hostname, port, version } = btpHostDnsConfig;
    // The identity's key at the selector asked for, or at the domain's own.
    const selector = identitySelector ?? hostSelector;

    if (isEmpty(hostname) || !hostname) {
      return await this.buildClientErrorResponse(
        new BTPErrorException({ message: `invalid hostname: ${hostname}` }),
      );
    }

    try {
      // Since 1.2: a keyResolver is asked first, in place of DNS; the host is still asked after it.
      const resolved = await this.options.keyResolver?.resolvePublicKey(
        identity,
        selector,
        'encrypt',
      );
      if (resolved) {
        return {
          response: { keyType: 'rsa', publicKey: resolved, selector, version, hostname, port },
          error: undefined,
        };
      }
      /* try resolving the identity from the host dns config */
      const dnsIdentityParts = this.options.keyResolver
        ? undefined
        : await getDnsIdentityParts(identity, selector);
      /* If the identity is resolved from the dns config, return the identity */
      if (dnsIdentityParts && typeof dnsIdentityParts === 'object') {
        const { key, version, pem } = dnsIdentityParts;
        return {
          response: {
            keyType: key as 'rsa',
            publicKey: pem,
            selector,
            version,
            hostname,
            port,
          },
          error: undefined,
        };
      }

      /* Not in DNS: ask the address's host. Only the domain's operator (`op`)
       * may answer for its addresses, so the answer must be signed by it. */
      const { operator } = btpHostDnsConfig;
      if (!operator) {
        return await this.buildClientErrorResponse(
          new BTPErrorException(BTP_ERROR_IDENTITY_NOT_FOUND, {
            cause: `${identity} has no key in DNS, and its domain declares no operator to answer for it`,
          }),
        );
      }
      // The operator's key is what its host's answers are checked with: it is DNS's alone, never vouched for by itself.
      if (sameIdentity(identity, operator)) {
        return await this.buildClientErrorResponse(
          new BTPErrorException(BTP_ERROR_IDENTITY_NOT_FOUND, {
            cause: `${identity} is its domain's operator, whose key is found in DNS only`,
          }),
        );
      }

      // Since 1.2, a 1.2.0 lookup, so the answer names its identity and is
      // checked as this lookup's. A 1.1 host refuses its version, and is asked
      // again as 1.1 asks.
      const host = { hostname, port, selector: hostSelector, operator, identitySelector };
      let asked = await this.askHost(identity, from, host, BTP_PROTOCOL_VERSION, receiverKey);
      if (asked.kind === 'refused' && asked.code === BTP_ERROR_VERSION_UNSUPPORTED.code) {
        asked = await this.askHost(identity, from, host, MIN_SUPPORTED_VERSION, receiverKey);
      }
      if (asked.kind !== 'answer') return await this.buildClientErrorResponse(asked.error);
      return {
        response: {
          ...asked.document,
          hostname,
          port,
          version,
          serverVersion: asked.serverVersion,
        },
        error: undefined,
      };
    } catch (error) {
      return await this.buildClientErrorResponse(transformToBTPErrorException(error));
    }
  }

  /**
   * Since 1.2: `identity`'s key chain, from its host: the operator's signed
   * answer to a 1.2.0 lookup that asks for it, checked as `askHost` checks
   * it. A host that cannot be reached, or answers with an error (a 1.1 host
   * refuses the lookup), gives no chain: `unavailable`, and the identity's
   * keys are checked by DNS. An answer that fails its checks is `invalid`.
   *
   * It is asked for on an arrival, which waits for it, so the host gets the
   * client's connect timeout and then `replyTimeoutMs` (default
   * KEY_CHAIN_REPLY_TIMEOUT_MS, 5 seconds) to answer, not the send's.
   */
  async lookupKeyChain(
    identity: string,
    from: string,
    options: { replyTimeoutMs?: number } = {},
  ): Promise<BTPKeyChainLookup> {
    if (!isValidIdentity(identity)) {
      return { status: 'invalid', reason: `invalid identity: ${identity}` };
    }
    // An asker that is no address cannot ask: no chain to be had, never a refusal.
    if (!isValidIdentity(from)) {
      return { status: 'unavailable', reason: `cannot ask as ${from}: not an address` };
    }
    let dns: BtpsHostDnsTxt | undefined;
    try {
      dns = await this.resolveBtpsHostDnsTxt(identity);
    } catch (error) {
      return { status: 'unavailable', reason: transformToBTPErrorException(error).message };
    }
    if (!dns?.hostname || !dns.operator) {
      return { status: 'unavailable', reason: `${identity}'s domain names no host or operator` };
    }
    const { hostname, port, selector, operator } = dns;
    const asked = await this.askHost(
      identity,
      from,
      { hostname, port, selector, operator },
      BTP_PROTOCOL_VERSION,
      undefined,
      true,
      {
        connectMs: this.connectTimeoutMs,
        replyMs: options.replyTimeoutMs ?? KEY_CHAIN_REPLY_TIMEOUT_MS,
      },
    );
    if (asked.kind === 'answer') {
      const { keyChain, maxCacheSeconds } = asked.document;
      return {
        status: 'chain',
        records: keyChain ?? [],
        answer: asked.response,
        ...(maxCacheSeconds !== undefined && { maxCacheSeconds }),
      };
    }
    const { message, cause } = asked.error;
    const reason = typeof cause === 'string' ? `${message}: ${cause}` : message;
    return asked.kind === 'failed'
      ? { status: 'invalid', reason }
      : { status: 'unavailable', reason };
  }

  /**
   * Asks `identity`'s host, as its domain's operator answers: one lookup over
   * its own connection, taken only when signed by `host.operator`. Since 1.2,
   * a 1.2.0 lookup's answer must be this lookup's (`reqId`), fresh (`issuedAt`
   * within the default maxArtifactAgeSeconds), about this identity, and carry
   * the key chain when asked. The host gets `timeouts.connectMs` to take the
   * connection and `timeouts.replyMs` to answer: the client's own, unless given.
   */
  private askHost(
    identity: string,
    from: string,
    host: {
      hostname: string;
      port: number;
      selector: string;
      operator: string;
      identitySelector?: string;
    },
    lookupVersion: string,
    receiverKey?: BTPDecryptionKey,
    keyChain?: true,
    timeouts = { connectMs: this.connectTimeoutMs, replyMs: this.replyTimeoutMs },
  ): Promise<
    | {
        kind: 'answer';
        document: BTPIdentityResDoc;
        serverVersion: string;
        response: BTPServerResponse;
      }
    // The host answered with an error; `code` is its BTPS code.
    | { kind: 'refused'; error: BTPErrorException; code?: string }
    // The answer came, and fails its checks.
    | { kind: 'failed'; error: BTPErrorException }
    // No answer: the host could not be reached, or closed, or took too long.
    | { kind: 'unreachable'; error: BTPErrorException }
  > {
    const { hostname, port, selector, operator } = host;
    type Asked = Awaited<ReturnType<BtpsClient['askHost']>>;
    return new Promise((resolve) => {
      const socket = tls.connect({ ...this.options.btpMtsOptions, host: hostname, port });
      // The connection closes once there is an answer, and not before.
      let settled = false;
      const settle = (value: Asked) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        socket.destroy();
        resolve(value);
      };
      const fail = (error: BTPErrorException) => settle({ kind: 'failed', error });
      // The connect timeout until connected, then the reply timeout.
      const giveUp = (what: string, ms: number) =>
        setTimeout(
          () =>
            settle({
              kind: 'unreachable',
              error: new BTPErrorException(BTP_ERROR_TIMEOUT, {
                cause: `${hostname} did not ${what} within ${ms} ms`,
              }),
            }),
          ms,
        );
      let timer = giveUp('take the connection', timeouts.connectMs);
      let connected = false;
      const replying = () => {
        if (connected) return;
        connected = true;
        clearTimeout(timer);
        timer = giveUp('answer the lookup', timeouts.replyMs);
      };
      socket.once('connect', replying);
      socket.once('secureConnect', replying);

      const identityLookupRequest: BTPIdentityLookupRequest = {
        identity,
        from,
        hostSelector: selector,
        ...(host.identitySelector !== undefined && { identitySelector: host.identitySelector }),
        version: lookupVersion,
        id: randomUUID(),
        issuedAt: new Date().toISOString(),
        ...(keyChain && { keyChain }),
      };
      socket.write(JSON.stringify(identityLookupRequest) + '\n');

      let received = '';
      // Once the whole answer is read, the host closing the connection no longer fails the lookup.
      let answerRead = false;
      socket.on('data', async (chunk) => {
        received += chunk.toString();
        const end = received.indexOf('\n');
        if (end === -1) return;
        socket.removeAllListeners('data');
        answerRead = true;
        try {
          await verifyAnswer(received.slice(0, end));
        } catch (error) {
          fail(transformToBTPErrorException(error));
        }
      });

      const verifyAnswer = async (line: string) => {
        let msg: BTPServerResponse;
        try {
          assertStrictJson(line);
          msg = JSON.parse(line);
        } catch (error) {
          fail(new BTPErrorException(BTP_ERROR_VALIDATION, { cause: error }));
          return;
        }
        const { signature, signedBy, selector: signedWith, type, status } = msg;

        if (type === 'btps_error' || !status.ok) {
          settle({
            kind: 'refused',
            code: status?.error,
            error: new BTPErrorException(BTP_ERROR_IDENTITY_NOT_FOUND, {
              cause: `Server returned error for identity: ${identity}`,
              meta: msg,
            }),
          });
          return;
        }

        /* resolving the identity from the server must be signed and have signedBy and selector */
        if (!signature || !signedBy || !signedWith) {
          fail(
            new BTPErrorException(BTP_ERROR_VALIDATION, {
              cause: 'Message is not signed or does not have signedBy',
              meta: msg,
            }),
          );
          return;
        }

        if (signedBy !== operator) {
          fail(
            new BTPErrorException(BTP_ERROR_SIG_VERIFICATION, {
              cause: `The answer is signed by ${signedBy}, not by ${operator}, the operator of ${identity}'s domain`,
            }),
          );
          return;
        }

        const hostPubPem = await this.signatureKey(signedBy, signedWith);
        if (!hostPubPem) {
          fail(
            new BTPErrorException(BTP_ERROR_RESOLVE_PUBKEY, {
              cause: `SignedBy is present but public key is not found for identity: ${signedBy} and selector: ${signedWith}`,
              meta: msg,
            }),
          );
          return;
        }

        // Verified as signed: adding a field it was not signed with would fail it.
        const { payload: decryptedPayload, error: decryptError } = await this.decryptVerifyArtifact(
          msg as VerifyEncryptedPayload<BTPServerResponse>,
          hostPubPem,
          receiverKey,
        );

        if (decryptError) {
          fail(decryptError);
          return;
        }

        const { document } = (decryptedPayload as BTPServerResponse) || {};
        if (!document) {
          fail(
            new BTPErrorException(BTP_ERROR_VALIDATION, {
              cause: 'document is not present in the message',
              meta: msg,
            }),
          );
          return;
        }

        const answered = document as BTPIdentityResDoc;
        if (!isVersionBelow(lookupVersion, '1.2.0')) {
          const age = Math.abs(Date.now() - Date.parse(msg.issuedAt));
          const problem =
            msg.reqId !== identityLookupRequest.id
              ? 'it answers another lookup'
              : !(age <= DEFAULT_MAX_ARTIFACT_AGE_SECONDS * 1000)
                ? 'it is not fresh'
                : answered.identity === undefined || !sameIdentity(answered.identity, identity)
                  ? `it does not name ${identity}`
                  : keyChain && !Array.isArray(answered.keyChain)
                    ? 'it carries no key chain'
                    : undefined;
          if (problem) {
            fail(
              new BTPErrorException(BTP_ERROR_VALIDATION, {
                cause: `The answer to the lookup of ${identity} is refused: ${problem}`,
              }),
            );
            return;
          }
        }

        settle({ kind: 'answer', document: answered, serverVersion: msg.version, response: msg });
      };
      socket.on('error', (err) => {
        if (!answerRead) settle({ kind: 'unreachable', error: transformToBTPErrorException(err) });
      });
      socket.on('close', () => {
        if (!answerRead)
          settle({
            kind: 'unreachable',
            error: new BTPErrorException(BTP_ERROR_CONNECTION_CLOSED, {
              cause: 'connection closed',
            }),
          });
      });
    });
  }

  /**
   * Add a listener to the client
   * @param event - The event to listen to
   * @param listener - The listener to add
   * @returns The client instance
   */
  on: TypedEventEmitter<BtpsClientEvents>['on'] = (event, listener) => {
    this.emitter.on(event, listener);
    return this;
  };

  /**
   * Remove a listener from the client
   * @param event - The event to remove the listener from
   * @param listener - The listener to remove
   * @returns The client instance
   */
  off: TypedEventEmitter<BtpsClientEvents>['off'] = (event, listener) => {
    this.emitter.off(event, listener);
    return this;
  };

  /**
   * Cleanup the listeners
   */
  removeAllListeners() {
    this.emitter.removeAllListeners();
  }

  /**
   * Get the protocol version
   * @returns The protocol version
   */
  getProtocolVersion(): string {
    return BTP_PROTOCOL_VERSION;
  }

  /**
   * End the connection
   */
  end(): void {
    this.states.isConnecting = false;
    this.states.isConnected = false;
    this.socket?.end();
    this.socket = undefined;
  }

  /**
   * Destroy the client
   */
  destroy(): void {
    this.states.isConnecting = false;
    this.states.isConnected = false;
    this.states.isDestroyed = true;
    this.states.shouldRetry = false;
    this.removeAllListeners();
    this.socket?.destroy();
    // Every send still waiting is answered, so none waits forever.
    this.cleanupQueue(
      new BTPErrorException(BTP_ERROR_CONNECTION_CLOSED, { cause: 'client destroyed' }),
    );
  }
}
