/**
 * @license
 * Copyright (c) 2025 Bhupendra Tamang
 * Licensed under the Apache License, Version 2.0
 * https://www.apache.org/licenses/LICENSE-2.0
 */

import { BTPTrustRecord } from '../types.js';
import { AbstractTrustStore, computeTrustId } from '../index.js';
import { BTPErrorException } from '@core/error/index.js';
import { StorageStoreOptions } from '@core/storage/types.js';
import { JsonStorageStore } from '@core/storage/JsonStorageStore.js';

/** Since 1.2: what `isKnownArtifact` is asked: whether an artifact with this id passed between these two identities. */
export type BTPKnownArtifactQuery = { artifactId: string; from: string; to: string };

/**
 * Since 1.2: a JsonTrustStore's options. `isKnownArtifact` answers the store's own question from wherever the
 * platform keeps the artifacts it sent and received: this store keeps trust records, not artifacts.
 */
export interface JsonTrustStoreOptions extends StorageStoreOptions {
  isKnownArtifact?: (query: BTPKnownArtifactQuery) => boolean | Promise<boolean>;
}

/**
 * JSON-based TrustStore for self-hosted environments.
 * Uses a Map internally for fast lookup and persists trust records to a single JSON file.
 * Supports multi-tenant BTPS inboxes by indexing records by to Identity + from Identity.
 */
class JsonTrustStore
  extends JsonStorageStore<BTPTrustRecord>
  implements AbstractTrustStore<BTPTrustRecord>
{
  private readonly knownArtifact?: JsonTrustStoreOptions['isKnownArtifact'];

  constructor(options: JsonTrustStoreOptions) {
    const { isKnownArtifact, ...storage } = options;
    super(storage);
    this.knownArtifact = isKnownArtifact;
  }

  /**
   * Creates a new trust record. Fails if one already exists for to/from.
   */
  async create(record: Omit<BTPTrustRecord, 'id'>, computedId?: string): Promise<BTPTrustRecord> {
    if ('id' in record) {
      throw new BTPErrorException({
        code: 'INVALID_CONFIG',
        message: 'Record passed to create() must not include an id',
      });
    }

    const id = computedId ?? computeTrustId(record.senderId, record.receiverId);
    if (await this.getById(id)) {
      throw new BTPErrorException({
        code: 'INVALID_CONFIG',
        message: `Record already exists for ${record.senderId} → ${record.receiverId}`,
      });
    }

    const newRecord = { id, ...record };

    this.recordMap.set(id, newRecord);
    this.dirty = true;
    this.writeDebounced();
    return newRecord;
  }

  /**
   * Returns all trust records, optionally filtered by to.
   */
  async getAll(receiverId?: string): Promise<BTPTrustRecord[]> {
    if (!this.loaded) await this.init();
    await this.reloadIfChanged();
    const all = [...this.recordMap.values()] as BTPTrustRecord[];
    return receiverId ? all.filter((r) => r.receiverId === receiverId) : all;
  }

  /**
   * This store keeps trust records only, not artifacts. Since 1.2 it answers with the `isKnownArtifact` callback it
   * was given, from wherever the platform keeps the artifacts it sent and received. Without one, or when the
   * callback throws or answers anything but true, it knows of none: a server using it then accepts no `BTPS_EVENT`,
   * and no `DETAILS_RES`.
   */
  async isKnownArtifact(query: BTPKnownArtifactQuery): Promise<boolean> {
    if (!this.knownArtifact) return false;
    try {
      return (await this.knownArtifact(query)) === true;
    } catch {
      return false;
    }
  }
}

export default JsonTrustStore;
