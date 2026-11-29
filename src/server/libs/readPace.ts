/**
 * @license
 * Copyright (c) 2025 Bhupendra Tamang
 * Licensed under the Apache License, Version 2.0
 * https://www.apache.org/licenses/LICENSE-2.0
 */

/*
 * Since 1.2: the pace every server holds an artifact to once it has a place (`maxArtifactsInFlight`):
 * its grace, and a millisecond more for every `MIN_ARTIFACT_BYTES_PER_SECOND / 1000` bytes it has
 * sent. A peer that sends slower is cut off and its place freed, so it cannot hold one by trickling
 * a byte at a time. Fixed by the protocol, not a server's to set: a sender has to know how slow it
 * may be, the same at every server.
 */

/** How long an artifact has to arrive, once it has a place, before its pace counts: 30 seconds. */
export const ARTIFACT_READ_GRACE_MS = 30_000;

/** The slowest an artifact may arrive once its grace is spent: 64 KB/s. */
export const MIN_ARTIFACT_BYTES_PER_SECOND = 65_536;
