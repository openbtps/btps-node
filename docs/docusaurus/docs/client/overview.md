---
title: BTPS Client SDK Overview
sidebar_label: Overview
---

# BTPS Client SDK Overview

The **BTPS Client SDK** (`BtpsClient`) enables you to send secure, trust-based billing and business documents using the BTPS protocol. It abstracts away the complexity of DNS-based recipient resolution, cryptographic signing, encryption, and secure delivery over TLS, providing a simple API for sending BTPS artifacts.

## What is BtpsClient?

- A high-level client for creating Agents and Transporter for BTPS protocol messages (trust requests, trust responses, invoices, and more)
- Handles DNS discovery, public key resolution, and protocol compliance
- Sends artifacts you have signed (and encrypted) with `signEncrypt`; `BtpsAgent` signs its own commands
- Manages TLS connections, retries, and error handling
- Provides event-driven connection management

## Core Features

- **Secure message delivery**: All messages are signed and (optionally) encrypted end-to-end
- **DNS-based recipient resolution**: Looks up recipient server and public key via DNS
- **Automatic retries**: Retries a failed connection after `retryDelayMs`, up to `maxRetries`
- **Concurrent sends**: Up to `maxQueue` sends wait for their answers on one connection; one more is answered at once with an error
- **Comprehensive error handling**: Categorizes and surfaces connection, protocol, and application errors
- **Simple API**: Call `send()` with your artifact; the client connects, and reconnects, on its own
- **Since 1.2**: asks a server which version it speaks (`getServerVersion`), can require every answer to be signed by its provider (`requireSignedBy`), and finds keys through a `keyResolver` in place of DNS when given one

## Protocol Flow

```mermaid
graph TD
  S["signEncrypt (your code)"] -- "Signed artifact" --> A["BtpsClient (Sender)"]
  A -- "DNS TXT lookup of _btps.host" --> B["BTPS Server (Receiver)"]
  A -- "Validate and queue" --> C["TLS Message Send"]
  C -- "Artifact Delivered" --> B
  B -- "Response" --> A
```

- **Step 1:** Your code encrypts and signs the document with `signEncrypt`; `BtpsClient` does not sign or encrypt
- **Step 2:** Client looks up the recipient's BTPS server (host and selector) in the `_btps.host` DNS record
- **Step 3:** Client checks the artifact's shape and sends it over a secure TLS connection, as one JSON line. Since 1.2 it writes the line in pieces of about 1 MiB, so a large artifact is not held a second time to be sent ([The sender's memory](../protocol/specifications/limits.md#large-documents))
- **Step 4:** Server verifies, processes, and responds

## Use Cases

- Constructing Agent and Transporter for BTPS protocol which are used in:
  - Sending trust requests to establish relationships
  - Sending invoices, bills, or business documents securely
  - Automating billing workflows in SaaS, fintech, and enterprise apps
  - Integrating with existing accounting or ERP systems

---

Continue to [Setup](./setup.md) to get started, or see [Examples](./examples.md) for advanced usage patterns.
