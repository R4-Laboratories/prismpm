# Proposal: one canonical API endpoint for every Prism app

| | |
| --- | --- |
| Status | Draft, for review by the Holospace, IDE and Solitaire sessions and a decision by the owner |
| Builds on | `app-capabilities.md` (this folder), #278 (the WIT world), `prism-code generate`, #886 (authored pages) |
| Asked for by | The owner, 2026-11-24 |

The owner's words, which this proposal answers:
- "shall we give every prism app OpenAPI compatible single API endpoint? to make it seamless, canonical and secure to connect with other apps or services"
- "make sure its single canonical API endpoint for every prism app. Open API compatible"
- "this will also be used for prism app monetisation, if the creator chooses to do so"
- "as always we aim to abstract complexity and deliver simplicity"
- "make sure its written in lexlean, making it formally verified"

Callers named: other Prism apps, outside services, AI agents and tools.

## Summary

Every Prism app has exactly one API endpoint. It is the same for every app, it is described by an OpenAPI 3.1 document, and everything it does is written in LexLean and proved by Lean's kernel. That covers:
- reading a call;
- checking who may make it;
- charging for it, if the creator wants;
- answering it.

What the creator writes is only their app's model:
- **Its operations,** for example chess's `move` and `legal-moves`.
- **If they want to be paid, a price per operation** or a plan.

Everything else is derived: the endpoint, its OpenAPI description, its access rules, its metering and its typed errors. The host only carries bytes in and out. It decides nothing.

```
POST /api            one endpoint, every app, every caller
GET  /api            the OpenAPI 3.1 description of that endpoint
```

A call is one JSON body: `{ "operation": "move", "input": { ... } }`. An answer is `{ "output": { ... } }`, or a typed error `{ "error": { "code": ..., "message": ... } }`. In the OpenAPI document, the one `POST /api` operation has a request body of `oneOf` the app's operations, discriminated by `operation`. Standard tools, code generators and agents read that without anything Prism-specific.

## Why one endpoint, and why in LexLean

- **Canonical.** One shape for every app, so a caller who has called one Prism app knows how to call them all. Today each app has its own private text format.
- **Simple for the creator.** They state operations, and the platform does the rest. There are no routes to write, no server, no gateway and no billing code.
- **Secure because proved.**
  - **Access:** "a call is answered only if the caller is allowed" is a theorem.
  - **Payment:** "a paid operation never answers without a valid entitlement" is a theorem, and so is "every answered call is metered once".
  - **Encoding:** "decoding an encoded value gives the value" is a theorem, so the encoding cannot be the weak point.
- **One gate, one record.** The host passes every call to the proved API layer, which decides and records. The holospace's capability gate (already a proved LexLean kernel) decides whether the caller may reach the app at all.

## What is written in LexLean

A new foundation package, proved once and used by every app:

| Module | States and proves |
| --- | --- |
| `Foundation.Api.V1.Model` | Operations, requests, responses and typed errors as data; the single call and answer envelope |
| `Foundation.Api.V1.Json` | The JSON encoding of those structures. Proved: decoding an encoded value gives it back, and malformed input is refused with a typed error, never a wrong value |
| `Foundation.Api.V1.Access` | Who may call which operation: the app's own page, other apps by address, outside callers, agents. Proved: an operation not exposed to a caller is never answered for it |
| `Foundation.Api.V1.Pricing` | Optional. Free, a price per call, or plans with quotas. Proved: a paid operation answers only with a valid entitlement; each answered call is metered exactly once; a refused call is never charged |
| `Foundation.Api.V1.Describe` | The OpenAPI document, written by a LexLean function from the app's operations, so the description cannot drift from what the app does |

The app's own entry stays `Bytes -> Bytes`. The API layer wraps the app's model:

```
endpoint call = decode, then check access, then check entitlement, then the app's operation, then meter, then encode
```

This is one LexLean function, proved, and the app's operation inside it is the creator's own proved model. An app that states no operations gets one operation, `invoke`, with a text body, so every existing app has the endpoint unchanged.

## What the builder writes

From the model, with no hand-written file:
- **`openapi.json`,** an object of the holo, from `Foundation.Api.V1.Describe`. It contains:
  - the single endpoint, with its request and response schemas and typed errors;
  - the acceptance vectors as examples;
  - the price per operation, when the creator set one;
  - `x-prism-address`, the app's BLAKE3 address;
  - `x-prism-guarantees`, the proved theorems in plain words, the API layer's own and the app's;
  - `x-prism-tested`, what the examples cover.
- **`prism-code generate --lang openapi`** writes the same document. The JS, Rust and Python clients are generated from it.

## The same endpoint, reached three ways

| Caller | How | Server |
| --- | --- | --- |
| Another Prism app | `call(address, operation, input)` in `prism.js` (or a #631 effect for a model). The holospace opens the callee in its own sandbox and passes the call to its endpoint | None |
| An outside service | `POST /api` over HTTP, when someone hosts the app (`prism-code run`, or a deployment). Hosting is explicit and never on by default | The host |
| An AI agent | Reads `GET /api` (or `openapi.json` from the holo) and calls the hosted route. A tool list, one tool per exposed operation with its guarantees, is derived from the same document. There is no channel yet for an agent to reach a page inside a browser, so agents use the hosted route until one is designed | The host |

**App-to-app calls wait for one origin per holospace.** An authenticated caller comes from its origin, which no page can forge. On today's shared origin, one app could call as another. So the first route waits on the owner's choice of domain (`app-capabilities.md`).

**Calls into an app that keeps a session.** Such a call changes the callee's state.
- The callee's step journal records the caller's steps, so the callee's session still replays.
- The caller's grant names the callee's address, so a rebuilt callee, which has a new address, needs the grant again.

## Security

- **Reaching an app is a capability** (`app-capabilities.md`):
  - offering the endpoint to anyone but the app's own page is `expose`;
  - calling another app is `call`;
  - the person grants both;
  - the holospace's gate decides each use.
- **Inside the endpoint, the API layer decides,** proved: access, entitlement, metering.
- **The contract is pinned.** A caller names the app's address, and a changed app is a new address.
- **Every call and its outcome is recorded** in the container's journal, so a session can be replayed. The metering record is the journal.

## Monetisation, if the creator chooses

- **Declared in the model.** The creator sets a price per operation, or plans with quotas. It is part of the app's address, so a caller always knows what a call costs before making it.
- **Entitlements.** A paid call carries an entitlement: a signed statement that the caller paid for a plan or a number of calls.
  - The proved layer checks the entitlement's signature, its scope (this app's address and plan) and its remaining quota, then answers and meters.
  - Verification uses a key the host holds (`device-key` / `secrets`), never one the app can read.
- **What stays outside, and needs the owner's decision.** Taking the money itself, card or crypto, and issuing the entitlement requires a payment provider. That is a server in all but name. This proposal does not hide it. The provider is outside every app and every holospace, its signing key is pinned, and the proved layer only verifies what it signs. Which provider, and whether it may be a server, is open question 1.

## Phases

| Phase | Delivers |
| --- | --- |
| 1 | `Foundation.Api.V1` Model and Json, with the proved round trip; the endpoint in `prism-code run` (`POST /api`, `GET /api`); `openapi.json` in the holo; `generate --lang openapi` |
| 2 | Access, proved; `expose` and `call` in the capability format and the gate (with `app-capabilities.md`, phase 1) |
| 3 | App-to-app calls in holospaces (Holospace); waits for one origin per holospace |
| 4 | Pricing and entitlements, proved; metering in the journal; the price shown in the IDE, the publish gate and the description |
| 5 | Agent tool descriptions; an agent calling chess's `move` and reading its guarantees; a paid operation called with and without an entitlement |

## Open questions for the owner

1. **Payments.** Which payment provider issues entitlements, and may it be a server outside the app? Without one, monetisation can verify and meter but cannot take money.
2. **Exposure by default.** Should a new app from `init` expose its endpoint to its own page only (proposed), or also to other apps?
3. **Agent tools.** Should `prism-code` also write an MCP-style tool file? A static file fits the standalone specification; a server would not.
4. **The path.** `POST /api` and `GET /api` are proposed. `/_hologram/intent` stays underneath as the transport, for compatibility.
