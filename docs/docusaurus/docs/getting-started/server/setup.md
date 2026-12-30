---
title: Basic Server Setup
sidebar_label: Setup
---

# Basic Server Setup

Now that you have the prerequisites in place, let's create your first BTPS server. This guide will walk you through setting up a basic server that can receive and process BTPS messages.

## Project Structure

First, create your project directory and initialize it:

```bash
mkdir btps-server
cd btps-server
npm init -y
```

Update your `package.json` to use ES modules:

```json sketch
{
  "name": "btps-server",
  "version": "1.0.0",
  "type": "module",
  "scripts": {
    "dev": "nodemon --exec node --loader tsx src/index.ts",
    "build": "tsc",
    "start": "node dist/index.js"
  },
  "dependencies": {
    "@btps/sdk": "^1.2.0-rc.3.8"
  },
  "devDependencies": {
    "@types/node": "^24.0.0",
    "nodemon": "^3.0.0",
    "tsx": "^4.0.0",
    "typescript": "^5.0.0"
  }
}
```

## Install Dependencies

```bash
npm install
```

## Basic Server Implementation

Create `src/index.ts` with a minimal BTPS server:

```typescript
import { BtpsServer } from '@btps/sdk/server';
import { JsonTrustStore } from '@btps/sdk/trust';
import { readFileSync } from 'fs';
import { join } from 'path';

// Every artifact your platform sent or received, by its id: add to it as you send and receive.
const exchanged = new Map<string, { from: string; to: string }>();

// Since 1.2: whether an artifact passed between these two, in either direction.
// Without it the server accepts no lifecycle event (see below).
function isKnownArtifact({ artifactId, from, to }: { artifactId: string; from: string; to: string }) {
  const seen = exchanged.get(artifactId);
  if (!seen) return false;
  return (seen.from === from && seen.to === to) || (seen.from === to && seen.to === from);
}

// Initialize trust store for development
const trustStore = new JsonTrustStore({
  connection: join(process.cwd(), 'data', 'trust.json'),
  entityName: 'trusted_senders',
  isKnownArtifact,
});

// Server identity configuration (required)
const serverIdentity = {
  identity: 'admin$yourdomain.com',
  publicKey: readFileSync('./keys/your-server-identity-public.pem', 'utf8'),
  privateKey: readFileSync('./keys/your-server-identity-private.pem', 'utf8'),
  selector: 'btps1', // the selector your key is published under (required since 1.2)
};

// TLS configuration (required: BTPS only runs over TLS). For development, a
// self-signed certificate will do; senders then need its CA to connect.
const tlsOptions = {
  key: readFileSync('./keys/tls-key.pem', 'utf8'),
  cert: readFileSync('./keys/tls-cert.pem', 'utf8'),
};

// Create BTPS server
const server = new BtpsServer({
  serverIdentity,
  trustStore,
  port: 3443,
  tlsOptions,
  connectionTimeoutMs: 30000,
  maxArtifactSizeKb: 65536, // the largest artifact that can be accepted, in KB (since 1.2, default and minimum 64 MB)
  onError: (error) => {
    console.error('Server Error:', error.message);
  },
});

// Start the server
async function startServer() {
  try {
    await server.start();
    console.log('🚀 BTPS Server running on port 3443');
    console.log('📋 Protocol Version:', server.getProtocolVersion());
  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
}

// Graceful shutdown
process.on('SIGINT', () => {
  console.log('\n🛑 Shutting down server...');
  server.stop();
  process.exit(0);
});

process.on('SIGTERM', () => {
  console.log('\n🛑 Shutting down server...');
  server.stop();
  process.exit(0);
});

startServer();
```

**Events need `isKnownArtifact`.** A server accepts a `BTPS_EVENT` (such as a payment on an invoice) only when the trust store knows the artifact it is about. `JsonTrustStore` keeps trust records, not artifacts, so it answers with the `isKnownArtifact` callback you give it. Without one, the server accepts no events. The `Map` above is lost on restart: in production, answer from your database (see [Which artifacts your platform knows](./dataStorageSupport.md#which-artifacts-your-platform-knows)).

Every server setting's default and minimum, and the field limits every server enforces, are on [Limits](../../protocol/specifications/limits.md).

## Create Data Directory

```bash
mkdir data
```

This will store your trust records in `data/trust.json`.

## TLS Certificate

BTPS runs only over TLS, so the server always needs a certificate and its key (`tlsOptions`). For development, generate a self-signed one; for production, use a certificate from your CA:

```bash
# Create keys directory
mkdir -p keys

# Generate a self-signed certificate for development
openssl req -x509 -newkey rsa:4096 -keyout keys/tls-key.pem -out keys/tls-cert.pem -days 365 -nodes -subj "/C=US/ST=State/L=City/O=Organization/CN=localhost"
```

## TypeScript Configuration

Create `tsconfig.json`:

```json sketch
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "node",
    "esModuleInterop": true,
    "allowSyntheticDefaultImports": true,
    "strict": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "outDir": "./dist",
    "rootDir": "./src",
    "declaration": true,
    "declarationMap": true,
    "sourceMap": true
  },
  "include": ["src/**/*"],
  "exclude": ["node_modules", "dist"]
}
```

## Running the Server

### Development Mode

```bash
npm run dev
```

### Production Mode

```bash
npm run build
npm start
```

## Testing Your Server

Create a simple test client to verify your server is working:

```typescript
// test-client.ts
import { BtpsClient } from '@btps/sdk/client';

const client = new BtpsClient({
  to: 'admin$yourdomain.com', // Target server identity
  maxRetries: 3,
  retryDelayMs: 1000,
  connectTimeoutMs: 5000, // wait to connect: at least 5000 ms
  replyTimeoutMs: 20000, // wait for the answer: at least 10000 ms
  host: 'localhost', // For development - overrides DNS lookup
  port: 3443,
  btpMtsOptions: {
    rejectUnauthorized: false, // For self-signed certificates
  },
});

async function testConnection() {
  try {
    // Sends a PING control artifact, which every 1.1 and 1.2 server answers
    const { version, error } = await client.getServerVersion();

    if (error) {
      console.error('❌ Connection failed:', error.message);
    } else {
      console.log('✅ Connected to BTPS server, which speaks', version);
    }
  } catch (error) {
    console.error('❌ Failed to connect:', error);
  } finally {
    client.destroy();
  }
}

testConnection();
```

Run the test:

```bash
npx tsx test-client.ts
```

## Server Features

Your basic server now includes:

- **Server Identity**: Required identity configuration for signing responses
- **TLS Support**: Secure communication over port 3443
- **Trust Store**: JSON-based trust record storage
- **Identity Store**: Optional identity store for SaaS-managed users
- **Middleware Support**: Custom middleware for request processing
- **Error Handling**: Graceful error management
- **Graceful Shutdown**: Proper cleanup on exit
- **Protocol Version**: speaks BTPS 1.2.0, and takes 1.1 artifacts from 1.1 senders

## Environment Variables

Configure your server with environment variables:

```bash
# Server identity configuration
SERVER_IDENTITY=admin$yourdomain.com
SERVER_PUBLIC_KEY_PATH=./keys/your-server-identity-public.pem
SERVER_PRIVATE_KEY_PATH=./keys/your-server-identity-private.pem
SERVER_SELECTOR=btps1

# Server configuration
PORT=3443
TLS_KEY_PATH=./keys/tls-key.pem
TLS_CERT_PATH=./keys/tls-cert.pem
CONNECTION_TIMEOUT_MS=30000

# Trust store configuration
TRUST_STORE_PATH=./data/trust.json
TRUST_STORE_ENTITY=trusted_senders
```

Update your server to use environment variables:

```typescript
const server = new BtpsServer({
  serverIdentity: {
    identity: process.env.SERVER_IDENTITY || 'admin$yourdomain.com',
    publicKey: readFileSync(
      process.env.SERVER_PUBLIC_KEY_PATH || './keys/your-server-identity-public.pem',
      'utf8',
    ),
    privateKey: readFileSync(
      process.env.SERVER_PRIVATE_KEY_PATH || './keys/your-server-identity-private.pem',
      'utf8',
    ),
    selector: process.env.SERVER_SELECTOR || 'btps1', // the selector your key is published under
  },
  trustStore: new JsonTrustStore({
    connection: process.env.TRUST_STORE_PATH || './data/trust.json',
    entityName: process.env.TRUST_STORE_ENTITY || 'trusted_senders',
    isKnownArtifact, // as above
  }),
  port: parseInt(process.env.PORT || '3443'),
  tlsOptions: {
    key: readFileSync(process.env.TLS_KEY_PATH || './keys/tls-key.pem', 'utf8'),
    cert: readFileSync(process.env.TLS_CERT_PATH || './keys/tls-cert.pem', 'utf8'),
  },
  connectionTimeoutMs: parseInt(process.env.CONNECTION_TIMEOUT_MS || '30000'),
});
```

## Next Steps

Your basic server is now running! Next, you'll learn how to:

1. **[Configure Data Storage](./dataStorageSupport.md)** - Set up database-backed trust storage
2. **[Add Event Handlers](./eventHandlers.md)** - Handle incoming messages
3. **[Implement Authentication](./authenticationSupport.md)** - Add identity verification

## Troubleshooting

### Common Issues

**Port Already in Use**

```bash
# Error: EADDRINUSE: address already in use :::3443
# Solution: Change port or kill existing process
lsof -ti:3443 | xargs kill -9
```

**TLS Certificate Issues**

```bash
# Error: self signed certificate
# Solution: Set rejectUnauthorized: false for development
# For production, use proper CA-signed certificates
```

**Trust Store File Not Found**

```bash
# Error: ENOENT: no such file or directory
# Solution: Ensure data directory exists
mkdir -p data
```

**Module Import Errors**

```bash
# Error: Cannot use import statement outside a module
# Solution: Ensure "type": "module" in package.json
```
