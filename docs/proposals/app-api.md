# Proposal: one canonical API for every Prism app

| | |
| --- | --- |
| Status | Draft, for review by the Holospace, IDE and Solitaire sessions and a decision by the owner |
| Builds on | `app-capabilities.md` (this folder), #278 (the WIT world), `prism-code generate`, #886 (authored pages) |
| Asked for by | The owner, 2026-11-24: "shall we give every prism app OpenAPI compatible single API endpoint? to make it seamless, canonical and secure to connect with other apps or services". Callers named: other Prism apps, outside services, AI agents and tools |

## Summary

Every Prism app already has exactly one entry: bytes in, bytes out, judged by the proved model (`dispatch`, served as `POST /_hologram/intent`). This proposal keeps that one entry and makes it canonical, typed and described:

1. **Typed.** The model states its operations as LexLean data: each request and its response, with their fields. The builder derives a JSON encoding from them.
2. **Described.** The builder writes an OpenAPI 3.1 document for the app from the model, and nobody edits it. It includes the operations, their schemas, examples taken from the acceptance vectors, the refusals as typed errors, and the proved guarantees.
3. **Carried in the holo** and content addressed, so a caller pins the exact contract by the app's BLAKE3 address.
4. **The same operation reachable three ways,** one per caller the owner named:

| Caller | How they reach the app | Server involved |
| --- | --- | --- |
| Another Prism app | Calls by the app's address; the holospace routes the call between the two sandboxes in the browser | None |
| An outside service | HTTP, `POST /api/{operation}`, when someone hosts the app (`prism-code run`, or a deployment) | The host |
| An AI agent | Reads the same OpenAPI document (and a tool description derived from it) and calls through either route | Depends on the route |

5. **Secure by the capability design.** Offering the API is a declared capability (`expose`). Calling another app is a declared capability (`call`). Both are granted by the person and checked at the one gate. Every answer still comes from the proved model.

## Why

- **Canonical.** Today a caller must know an app's private text format, for example "moves separated by spaces". Typed operations derived from the model give every app the same shape and every caller the same way in.
- **Seamless.** OpenAPI is what tools, gateways, code generators and agents already read. `prism-code generate` already writes typed clients from a holo; OpenAPI extends that to every language and tool.
- **Secure.** Without capabilities, any page or service that can reach an app can call it. With `expose` and `call`, the person decides who may call what, and a call is never more than a request to the proved model.
- **An edge no comparable tool has.** An API whose behaviour is proved, whose examples are replayed, and whose contract is pinned by content address. The description states the guarantees, so an agent can rely on them.

## The model's side

A new foundation module, `Foundation.Api.V1.Model`, lets an app state:
- **Operations:** a name, a summary, the request structure and the response structure. Fields are Nat, Int, Bool, String, Bytes, lists and options of these, and nested structures.
- **Refusals:** typed errors, each with a code, its text and the operation it belongs to. These are the R5 refusals the template contract already requires.
- **Which operations are exposed,** and to whom: other apps, outside callers, or both. This feeds the `expose` request.

The guest stays `Bytes -> Bytes`.
- **The encoding:** a request is the operation's name and its JSON body. An answer is the JSON result, or a typed error.
- **Where it is proved:** the encoding is LexLean data and functions in the foundation, so its round trip is a theorem (decoding an encoded value gives the value), not an assumption.
- **Old apps.** An app that states no operations keeps its text entry exactly as today. The description then has one operation, `invoke`, with a text body.

## What the builder writes

`openapi.json`, an object of the holo:
- **Schemas:** one per operation, with each operation's request and response and their JSON schemas.
- **Responses:** each refusal as a typed error response.
- **Examples:** the acceptance vectors as request and response examples.
- **`info.version`:** the app's version.
- **`x-prism-address`:** the BLAKE3 address of the holo.
- **`x-prism-guarantees`:** the proved theorems in plain words, each marked "proved by Lean's kernel".
- **`x-prism-tested`:** what the examples cover.

`prism-code generate --lang openapi` writes the same document from a holo. The existing `--lang js`, `rust` and `python` clients are generated from it.

## The three routes

### Other Prism apps
The page or model of app A calls app B by B's address: `call(address, operation, body)` in `prism.js`, or a #631 effect for the model.
- **Routing:** the holospace opens B in its own sandbox, judged as any holo is, and routes the call.
- **Isolation:** neither app sees the other's storage.
- **No server:** none is involved.
- **Permissions:** A must declare `call` for B's address (or B's API by name and version), B must declare `expose`, and the person grants both.

### Outside services
When an app is hosted, `prism-code run` serves:
- `GET /openapi.json`;
- `POST /api/{operation}`;
- the existing `POST /_hologram/intent` route, kept for compatibility.

Hosting is explicit and never on by default. Running it is the host's decision and shows as "uses a server" under the `serverless` policy.

### AI agents
- **The same OpenAPI document,** plus a derived tool list, one tool per exposed operation, with its schema and its guarantees in the description.
- **An agent connected to a holospace** calls through the app-to-app route, as an app with a `call` grant would.
- **An agent connected over HTTP** calls the hosted route.

## Security

- **Deny by default.** No `expose` means the app has no API to anyone but its own page. No `call` means an app reaches no other app.
- **Every call passes the gate:** the right operation, within the request size, and the caller granted. A refused call answers a typed `CapabilityDeniedError`.
- **Every answer is the proved model's.** Nothing in the API path computes outside the model.
- **The contract is pinned.** A caller names the app's address, and a changed app is a new address, so a caller never silently gets a different contract.

## Phases

| Phase | Delivers |
| --- | --- |
| 1 | `Foundation.Api.V1.Model`, typed operations and the proved JSON round trip; the builder writes `openapi.json`; `generate --lang openapi` |
| 2 | Hosted routes in `prism-code run`: `GET /openapi.json` and `POST /api/{operation}` |
| 3 | `expose` and `call` in the capability format and the gate (with `app-capabilities.md`, phase 1) |
| 4 | App-to-app calls in holospaces (Holospace) |
| 5 | Agent tool descriptions; an agent calling a chess app's `move` operation and reading its guarantees |

## Open questions for the owner

1. **The path and the format.** `POST /api/{operation}` with a JSON body is proposed. Should the existing `/_hologram/intent` remain the transport underneath (proposed: yes, for compatibility)?
2. **Exposure by default.** Should a new app from `init` expose its operations to its own page only (proposed), or also to other apps?
3. **Agent tools.** Should `prism-code` also write an MCP-style tool description? The standalone specification removed `prism-code`'s own MCP server; a static file an agent reads does not conflict with that, but an MCP server would.
