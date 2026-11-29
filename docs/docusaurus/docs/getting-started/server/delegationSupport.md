---
title: Delegation Support
description: Learn how to create delegations for agent artifacts in your BTPS server to make them verifiable by receiving servers.
sidebar_label: Delegation Support
slug: supporting-delegation
---

# Supporting Delegation

BTPS delegation enables your server to create verifiable artifacts for agents (devices/applications) that don't have public keys published to DNS. When agents send artifacts, your SaaS platform needs to create delegations so receiving servers can verify the artifacts.

## Understanding Delegation in BTPS Server

BTPS delegation provides:

- **Agent Support**: Allow agents without DNS-published keys to send verifiable messages
- **SaaS Domain Users**: Direct delegation for users under your SaaS domain
- **Custom Domain Users**: Delegation with attestation for users with custom domains
- **Automatic Verification**: Built-in delegation verification for incoming artifacts

For detailed delegation concepts, see [Delegation Overview](../../protocol/delegation/overview.md).

## Setting Up Delegation in Your Server

### Step 1: Configure BtpsDelegator

```typescript
// src/index.ts
import { BtpsServer } from '@btps/sdk/server';
import { BtpsDelegator } from '@btps/sdk/delegation';
import { JsonTrustStore } from '@btps/sdk/trust';
import { readFileSync } from 'fs';

const server = new BtpsServer({
  tlsOptions: {
    key: readFileSync('./keys/tls-key.pem', 'utf8'),
    cert: readFileSync('./keys/tls-cert.pem', 'utf8'),
  },
  port: 3443,
  serverIdentity: {
    identity: 'admin$yourdomain.com',
    publicKey: readFileSync('./keys/public.pem', 'utf8'),
    privateKey: readFileSync('./keys/private.pem', 'utf8'),
    selector: 'btps1', // the selector your key is published under
  },
  trustStore: new JsonTrustStore({
    connection: './trust.json',
    entityName: 'trusted_senders',
  }),
  middlewarePath: './btps.middleware.mjs',
});

// Create delegator for your SaaS platform: your domain's operator (op= in _btps.host),
// the only identity a receiver takes a delegation or attestation from for your domain
const delegator = new BtpsDelegator({
  identity: 'admin$yourdomain.com', // Your operator identity
  privateKey: process.env.SAAS_PRIVATE_KEY, // Your operator's private key
});

// The delegator auto-initializes by default
// For testing, you can disable auto-initialization:
// const delegator = new BtpsDelegator({
//   identity: 'admin$yourdomain.com',
//   privateKey: process.env.SAAS_PRIVATE_KEY,
//   autoInit: false
// });
// await delegator.init();

// The delegator verifies your identity by:
// 1. Looking up your DNS TXT record
// 2. Resolving your public key
// 3. Verifying your private key matches the public key
// 4. Setting the selector from DNS
```

### Step 2: Handle Agent Artifacts and Create Delegations

```typescript
// Handle incoming artifacts from agents
server.onIncomingArtifact('Agent', async (artifact, resCtx) => {
  if (artifact.respondNow) {
    // Handle immediate responses
    return handleImmediateResponse(artifact, resCtx, server);
  }

  // For non-immediate artifacts, create delegation and send
  return handleDelegatedArtifact(artifact, resCtx, delegator, server);
});

// Handle incoming artifacts from other BTPS parties
server.onIncomingArtifact('Transporter', async (artifact) => {
  // Delegation verification is automatically handled by the server
  console.log('Processing delegated artifact:', artifact.id);

  if (artifact.delegation) {
    console.log('Delegated by:', artifact.delegation.signedBy);
    console.log('Agent ID:', artifact.delegation.agentId);
  }
});
```

## Delegation Creation Handlers

### Step 3: Implement Delegation Creation

```typescript
import { base64ToPem } from '@btps/sdk';
import { computeAgentTrustId } from '@btps/sdk/trust';

// Handle artifacts that need delegation
async function handleDelegatedArtifact(artifact, resCtx, delegator, server) {
  const { agentId } = artifact;
  // The agent artifact's document is the transporter artifact the device built and signed
  const transporterArtifact = artifact.document;
  // The user the device acts for: the artifact's sender
  const user = transporterArtifact.from;

  try {
    // The device's public key, from the trust record its authentication created
    const device = await trustStore.getById(computeAgentTrustId(agentId, user));
    const agentPubKey = base64ToPem(device.publicKeyBase64);

    // Is the user on your domain, or on a custom domain of its own?
    const isCustomDomain = getUserSettings(user); // saved when the user set up a custom domain

    /* You can also use the following if your system didn't record whether the user has a custom domain */
    // const isCustomDomainFallBack = parseIdentity(user)?.domainName !== 'yourdomain.com'

    let delegatedArtifact;

    if (isCustomDomain) {
      // Custom domain user: the user's own key signs the delegation, and your operator attests
      const userKeyPair = await getUserKeyPair(user);
      if (!userKeyPair) {
        throw new Error(`User key pair not found for ${user}`);
      }

      delegatedArtifact = await delegator.delegateArtifact(
        agentId,
        agentPubKey,
        transporterArtifact,
        {
          identity: user,
          keyPair: userKeyPair,
        },
      );
    } else {
      // SaaS domain user - direct delegation
      delegatedArtifact = await delegator.delegateArtifact(
        agentId,
        agentPubKey,
        transporterArtifact,
      );
    }

    // Send the delegated artifact to the recipient now, with your transporter
    await sendDelegatedArtifact(delegatedArtifact);

    // Send success response to agent
    return resCtx.sendRes({
      ...server.prepareBtpsResponse(
        {
          ok: true,
          message: 'Artifact delegated and sent successfully',
          code: 200,
        },
        artifact.id,
      ),
      type: 'btps_response',
    });
  } catch (error) {
    console.error('Delegation failed:', error);
    return resCtx.sendError(BTP_ERROR_DELEGATION_INVALID);
  }
}

// Helper function to get user's key pair (implement based on your storage)
async function getUserKeyPair(userIdentity) {
  // Retrieve from your user database/storage
  // This should be stored securely during user authentication
  return {
    privateKey: 'user-private-key-pem',
    publicKey: 'user-public-key-pem',
  };
}

// Helper function to determine user type
function getUserSettings(userIdentity) {
  // Implement based on your user database
  // Return true for custom domain users, false for SaaS domain users
  return userIdentity.includes('enterprise.com'); // Example logic
}

// Send delegated artifact to recipient, with the one transporter your server keeps
async function sendDelegatedArtifact(delegatedArtifact) {
  const result = await transporter.transport(delegatedArtifact.to, delegatedArtifact);
  if (result.error) throw result.error;
}
```

This sends the artifact before answering the device. To answer at once instead, put the delegated artifact on your outbox and let a background worker deliver it, as [Transporter Integration](./transporterSupport.md) shows; answer the device that it is queued.

## Delegation Structure Examples

### SaaS Domain User Delegation

```typescript
// Result for alice$yourdomain.com
{
  "version": "1.1.0",
  "issuedAt": "2025-01-15T10:30:00Z",
  "id": "msg_123",
  "type": "BTPS_DOC",
  "from": "alice$yourdomain.com",
  "to": "bob$client.com",
  "document": { /* original document */ },
  "signature": { /* agent signature */ },
  "encryption": { /* original encryption */ },
  "delegation": {
    "agentId": "device_mobile_iphone15_20250115_103000",
    "agentPubKey": "-----BEGIN PUBLIC KEY-----\n...\n-----END PUBLIC KEY-----",
    "signedBy": "admin$yourdomain.com", // your operator signs the delegation
    "issuedAt": "2025-01-15T10:30:00Z",
    "selector": "btps1",
    "signature": {
      "algorithmHash": "sha256",
      "value": "delegation_signature",
      "fingerprint": "delegator_fingerprint"
    }
    // No attestation needed for SaaS domain users
  }
}
```

### Custom Domain User Delegation

```typescript
// Result for alice$enterprise.com
{
  "version": "1.1.0",
  "issuedAt": "2025-01-15T10:30:00Z",
  "id": "msg_123",
  "type": "BTPS_DOC",
  "from": "alice$enterprise.com",
  "to": "bob$client.com",
  "document": { /* original document */ },
  "signature": { /* agent signature */ },
  "encryption": { /* original encryption */ },
  "delegation": {
    "agentId": "device_enterprise_laptop_20250115_103000",
    "agentPubKey": "-----BEGIN PUBLIC KEY-----\n...\n-----END PUBLIC KEY-----",
    "signedBy": "alice$enterprise.com", // User signs delegation. SaaS signs on behalf of user
    "issuedAt": "2025-01-15T10:30:00Z",
    "selector": "btps1",
    "signature": {
      "algorithmHash": "sha256",
      "value": "delegation_signature",
      "fingerprint": "delegator_fingerprint"
    },
    "attestation": {
      "issuedAt": "2025-01-15T10:30:00Z",
      "signedBy": "admin$yourdomain.com", // your operator attests
      "selector": "btps1",
      "signature": {
        "algorithmHash": "sha256",
        "value": "attestation_signature",
        "fingerprint": "attestor_fingerprint"
      }
    }
  }
}
```

## Error Handling

### Delegation Creation Errors

```typescript
// Handle delegation creation errors
async function handleDelegatedArtifact(artifact, resCtx, delegator, server) {
  try {
    // ... delegation creation code ...
  } catch (error) {
    console.error('Delegation failed:', error);

    // Handle specific error types
    if (error.message.includes('User key pair not found')) {
      return resCtx.sendError(BTP_ERROR_DELEGATION_INVALID);
    }

    if (error instanceof BTPErrorException) {
      return resCtx.sendError(error);
    }

    return resCtx.sendError(BTP_ERROR_DELEGATION_INVALID);
  }
}
```

## Environment Configuration

### Environment Variables

```bash
# SaaS Platform Configuration
SAAS_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----"
SAAS_IDENTITY="admin$yourdomain.com" # your operator (op= in _btps.host)

# User Key Storage (implement secure storage)
USER_KEY_STORAGE_TYPE="database" # or "file", "vault", etc.
USER_KEY_ENCRYPTION_KEY="encryption-key-for-user-keys"
```

## Testing Delegation

### Test Delegation Creation

Each test object is an agent artifact as your handler receives it: its `document` is the transporter artifact the device built and signed.

```typescript
// Test SaaS domain user delegation: alice's address is on your domain
const saasUserCommand = {
  action: 'artifact.send',
  agentId: 'btps_ag_f1e29dbd-bebe-482a-b4ac-ba4508960b28', // from the device's authentication
  to: 'bob$client.com',
  respondNow: false,
  document: {
    type: 'BTPS_DOC',
    from: 'alice$yourdomain.com',
    to: 'bob$client.com',
    document: '...', // the encrypted invoice
    signature: {
      /* the device's signature */
    },
    // ...the rest of the signed transporter artifact
  },
};

// Test custom domain user delegation: alice's address is on her own domain
const customUserCommand = {
  ...saasUserCommand,
  agentId: 'btps_ag_6a1c0f3e-2d4b-4e8a-9b7c-5d3e2f1a0b9c',
  document: { ...saasUserCommand.document, from: 'alice$enterprise.com' },
};

await handleDelegatedArtifact(saasUserCommand, resCtx, delegator, server);
await handleDelegatedArtifact(customUserCommand, resCtx, delegator, server);
```

## Key Integration Points

### Delegation Features

- **Agent Support**: Create delegations for agents without DNS-published keys
- **User Type Detection**: Automatically detect SaaS vs custom domain users
- **Attestation Handling**: Provide attestation for custom domain users
- **Secure Key Storage**: Store user key pairs securely for custom domain users

### Delegation Flow

1. **Agent Sends Artifact**: Agent sends artifact to your server
2. **User Type Detection**: Determine if user is SaaS or custom domain
3. **Delegation Creation**: Use `delegator.delegateArtifact()` with appropriate parameters
4. **Artifact Sending**: Send delegated artifact to recipient
5. **Response to Agent**: Send success/error response to agent

## Next Steps

With delegation support configured, you can now:

1. **[Forwarding Artifact](./forwardingArtifact.md)** - Handle document processing
2. **[Add Transporter Support](./transporterSupport.md)** - Send artifacts to other parties
3. **[Add Authentication Support](./authenticationSupport.md)** - Handle user authentication

## See Also

- [Delegation Overview](../../protocol/delegation/overview.md)
- [BTPS Delegator](../../protocol/delegation/btpsDelegator.md)
- [Delegation Specification](../../protocol/delegation/specification.md)
- [Delegation Flow](../../protocol/delegation/delegationFlow.md)
- [Delegation Verification](../../protocol/delegation/verificationProcess.md)
- [Delegation Best Practices](../../protocol/delegation/bestPractices.md)
- [Delegation Revocation](../../protocol/delegation/revocation.md)
- [Event Handlers](./eventHandlers.md)
- [Middleware Integration](./middlewares.md)
- [Server Setup](./setup.md)
