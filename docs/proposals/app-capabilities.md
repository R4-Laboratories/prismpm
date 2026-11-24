# Proposal: capabilities for Prism apps

| | |
| --- | --- |
| Status | Draft, for review by the Holospace, IDE and Solitaire sessions and a decision by the owner |
| Builds on | #279 (capability sets), #283 (world within policy), #631 (host effects by turn and step), #629 (session world), #886 (authored pages) |
| Asked for by | The owner, 2026-11-24: "Yes, design it", to the question "Should Prism apps get declared capabilities (storage, network, peer to peer)?" |

## Summary

An app declares, in its LexLean model, exactly what it needs from outside: a named store, files the person picks, peer-to-peer rooms, a device key, fetching content by label, or calls to a named server.

- **The request is part of the app.** It is carried in the holo, so it is content addressed and shown before the app runs.
- **The person grants it.** Nothing is granted by default.
- **One gate enforces it** for both halves of an app, the proved model and the authored page. That gate is the holospace in a browser and `prism-code` on a machine.
- **The page never gets ambient powers.** Its policy stays "same origin only, no network". Everything it does outside goes through calls in `prism.js` that the gate checks, as `invoke` already reaches the model.
- **Requests and grants share one format,** `prism/capabilities/1`, so "what the app asks for" and "what the person allowed" are compared by one rule, the one #283 already defines.

## Why

The owner wants three kinds of app to be buildable from `npx prism-code@latest init`. None can be built today.

| App | Needs |
| --- | --- |
| Holo Messenger | Messages between browsers, a store for rooms and names, a device key that never leaves the device |
| Frontiers and Foundations | Save games, multiplayer |
| A themed chess or card game | Saved games, settings |

The capability work already done does not reach them.

### What exists
- **#279:** a deny-by-default grant format (outbound hosts, key-value stores, variables, providers), enforced in the JavaScript runtime when a guest's imports are linked.
- **#283:** checks a guest's declared world against a grant before anything runs.
- **#631:** lets a guest use effects (a ranged fetch, a key-value store) with no import. The guest answers a *turn* with a *step*, and the host performs the step and records it for replay.

### What is missing
1. **A way for an app to say what it needs.** The LexLean builder hard-codes `capabilitiesEmpty := true`, refuses any model that sets it otherwise (`holo.capabilities`), and writes the empty capability-set object into every holo.
2. **The page.** #886 lets an app ship its own page, served with "same origin only". A page that must store, sync or sign has no way to do so.
3. **The person's grant in a browser.** #279 is an operator's file, and in a holospace nobody holds one.
4. **Peer to peer and device keys.** These are not kinds in #279 at all.

## Principles

1. **Declared in the model, as data.** The request is a value in the app's LexLean model, so it is part of the app's address and the person sees exactly what was built. A theorem can speak about it, for example "the app writes only its own store".
2. **Deny by default, at every layer.** No request means nothing. A request without a grant means nothing. A grant never exceeds the request.
3. **One gate per host, for both halves.** The model's effects (#631) and the page's calls pass the same check against the same grant and leave the same record.
4. **Least privilege, by narrow kinds.** Each kind names its object and its bound: a store by name and size, a server by exact origin, rooms of this app only.
5. **Serverless is a visible property, not a hope.** Kinds that touch a server say so in the request, in the prompt and in the report. A shipped policy, `serverless`, refuses them. The owner decides whether such kinds exist at all.
6. **Honest labels.** The model's effects are recorded and replayable. The page's calls are authored, not proved. Reports keep saying both.

## The kinds

| Kind | Request names | Model uses (#631) | Page uses (`prism.js`) | Touches a server |
| --- | --- | --- | --- | --- |
| `store` | a store name and a size cap | `kv.get`, `kv.put` | `store.get`, `put`, `delete`, `list` | No |
| `content` | the origins it fetches from | `net.fetch-range` by BLAKE3 label | `content.fetch(label)` | Static files only; the bytes are checked against the label |
| `files` | nothing; the person picks each file | No | `files.open()`, `files.save(bytes)` | No |
| `peer` | the app's room namespace | Later | `peer.join(room)`, `send`, `onMessage`, `leave` | Depends on discovery (see below) |
| `device-key` | the purpose (sign, or sign and agree) | No | `key.public()`, `key.sign(bytes)`; the private half is never exported | No |
| `server` | exact origins | `net.fetch` | `server.fetch(origin, request)` | Yes, always flagged |
| `notify`, `clipboard` | nothing | No | `notify.show(text)`, `clipboard.write(text)` | No |

Images, fonts, 3D models and audio need no capability: they are files of the page, inside the holo. Clock and randomness also need none. The page has them natively. The model gets them as #631 effects, recorded for replay.

`peer` is where serverless is decided. Holo Messenger's browsers find each other through ntfy.sh, a public server. The `peer` kind is offered by the host, which uses uor-comms, so an app never touches a socket or a discovery server itself. Whether discovery may use a server, and which one, is the host's configuration, shown to the person. Under the `serverless` policy, only discovery that uses no server is allowed. That may not exist yet, and the owner decides (open question 2).

## The format

A request is a `prism/capabilities/1` set (#279's format), extended with the new kinds and their bounds:

```json
{
  "schema": "prism/capabilities/2",
  "sets": {
    "default": {
      "allow-store": ["saves:8MiB"],
      "allow-peer": ["rooms"],
      "allow-device-key": ["sign"],
      "allow-content": ["https://uor-foundation.github.io"]
    }
  }
}
```

- **`prism/capabilities/2`** adds the kinds `store`, `content`, `files`, `peer`, `device-key`, `server`, `notify` and `clipboard`. It keeps #279's kinds, its `allow-` and `deny-` rule, and "deny wins". A `/1` file is read as before.
- **In the model,** `Foundation.Capabilities.V1.Model` gives the request a typed form, and `TextApplication` gains `requests`. `capabilitiesEmpty` stays, and must be true exactly when `requests` is empty; a theorem in the foundation states that. Old models are unchanged.
- **In the holo, one source.** The request is read from one sealed place in the holo, and `verify` holds any second copy equal to it.
  - **The final home** is the holo's capability-set object, which today always carries the empty set. It is a Hologram realization (`https://hologram.foundation/realization/capability-set`), and its encoding is settled with the owners of that format.
  - **Until then,** the request is in the model document only. The capability-set object stays empty, and the gate ignores it, never merging the two.
- **One rule.** A grant is within a request when every granted resource is requested. A request is within a grant when every requested resource is granted. These are #283's rule, applied twice.

## The gate

### In `prism-code` (Node)
`run` reads the grant from `prism.toml` or a capability file, as #279 does today, and refuses to start an app whose request exceeds it. It names what is missing and how to grant it.

The page's calls arrive at `POST /_hologram/intent`. Each call is checked against the grant, performed, and recorded in the container's log. A refused call answers a typed error to the page: `CapabilityDeniedError`, with the kind and the resource.

### In a holospace (facts from the Holospace session, 2026-11-24)

**The gate already exists, and it is proved.** It is a LexLean kernel in Hologram-Technologies/holospace (main `04967de`), the capability-gate model, with 22 theorems proved by Lean's kernel.
- **Input:** one line of eight words: `resource`, `declared`, `denied`, `trusted`, `inscope`, `granted`, `route`, `own`.
- **Resources:** `show`, `read`, `write`, `network`, `secrets`, `exec`.
- **Answers:** `allow`, `relayed`, `ask`, `deny`, `invalid`.
- **Callers today:**
  - every read and write of a holospace's workspace and own storage (`host.gate(space, resource, target)`);
  - the IDE's editor extensions.
- **Not callers yet:** the guest and the page cannot ask for anything today.

**Its `declared` word is exactly the app's request.** Holospace will read the requested set from the holo:
- an empty set grants nothing, as every holo carries today;
- the request is bounded by the holospace's limits, as memory, time and storage already are;
- the gate decides each use against what the person granted;
- a request the person has not granted answers `ask` or `deny`, never `allow`.

**The page reaches the gate the way it reaches the model.** Today the page can send one intent, `application.invoke`, and nothing else: no storage, network, clipboard, keys or file pickers. Each call in `prism.js` becomes a named intent that the host answers after asking the gate. This needs no change to the guest. A capability for the guest itself would need a host import ABI the engine does not have; the guest's route is #631's turn and step.

**How the kinds map onto the gate:**

| Kind | Gate resource | Target | Notes |
| --- | --- | --- | --- |
| `store` | `read`, `write` with `own` | the app's own-storage prefix | Already behind the gate, allowed with no further grant when declared, in scope and not denied. The size cap sits within the holospace's own 64 MiB: a larger request is cut to the limit, as memory and time are, and the prompt shows the real figure |
| `content` | `network`, plus the label check | the origin | The fetch leaves the device, so the gate must see the origin; the label proves only the bytes. Assets inside the holo need nothing. Fetched content is data, never code |
| `files` | `show` | — | No grant is needed, because the person picks each file and nothing is reached without that |
| `peer` | `network` | the room | The host carries rooms, send and receive and chooses the transport; the app never holds a socket or a server address. Holospace needs uor-comms' interface to say what the host must provide |
| `device-key` | `secrets` | the purpose | Sign only, never read: the host signs with a key the app never sees |
| `server` | `network`, answered `relayed` | the exact origin | The host performs the request, and `relayed` keeps it always flagged. Not offered in a holospace until the owner decides open question 1; refused outright under `serverless`, never prompted |
| `notify`, `clipboard` | `show` | — | |

**A new kind is a kernel change.** These kinds map onto the gate's six proved resources. A kind that does not map needs a change to the gate kernel, with its proofs. That change is the Holospace session's to make, and it must be told before any kind is added.

**Some kinds wait for one origin per holospace.** Today every holospace shares the shell's origin. So any code in that origin (the framed IDE, another holospace's page) could:
- use a non-extractable WebCrypto key handle kept in IndexedDB;
- join another app's rooms;
- call as another app.

Origins are also what give a call an authenticated caller: the callee's holospace learns the caller's address from its origin, which no page can forge. So `device-key`, `peer` and app-to-app calls (`call`, in `app-api.md`) wait until one origin per holospace is live, which waits on the owner's choice of domain. `store`, `content`, `files`, `notify` and `clipboard` do not wait.

**Grants** are kept per holospace, under its identity, in its store (`h.app(...).grants`: list, allow, refuse, forget). The person can revoke them, and they never change the app's address. `ask` exists in the gate, but no prompt is built in the shell page yet; Phase 3 builds it.

**Two records, never mixed.** Today gate answers are logged in memory only.
- **The model's effects (#631)** go into the container's step journal, because a session is rebuilt by replaying its steps.
- **The page's calls** are not model steps, and recording them there would break replay. They go into a separate per-holospace log of uses (kind, resource, outcome), kept durably, readable by the person, and never replayed.

**Grants across versions.** A published app opened by its address gets a new holospace when its address changes, so its grant does not carry over. That is the isolation working. A project's holospace, named by `prism.project`, is the same across rebuilds, so its grant carries over naturally. Grants are never moved between addresses.

**What Holospace refuses, and this proposal adopts as hard rules:**
- raw sockets or `fetch` from the guest or the page;
- code fetched at run time;
- a capability granted by the holo itself, by a link, or by a page's word;
- keys an app can read;
- storage shared across holospaces;
- any effect that is not recorded.

## What the person and the agent see

| Command or surface | Change |
| --- | --- |
| `check` and `build` | Report the request in plain words, next to the proved theorems |
| `inspect` | Shows the request |
| `run` | Refuses a request the grant does not cover, naming the missing grant |
| `verify` | Holds the holo's request object to the model's request |
| The IDE | Shows the request beside the guarantees |
| Publishing (Phase E of the experience prompt) | Shows it in the gate before publishing |
| The skill | Declare only what the app needs; never `server` unless the person asked for it, and say it breaks "serverless" |
| `init`'s starter | Requests nothing |

## Phases

| Phase | Delivers | Owner |
| --- | --- | --- |
| 1 | Requests in the model and in the holo; `check`, `inspect` and `verify` report them; the builder stops refusing; `prism/capabilities/2` | prism-code |
| 2 | Page calls in Node `run`: `store`, `content`, `files`; refusals typed; uses logged | prism-code, with Solitaire (`prism.js` is on #886) |
| 3 | The holospace's prompt, grant and gate for page calls: `store`, `content`, `files`, `notify`, `clipboard`; the per-holospace log of uses | Holospace |
| 4 | `peer` over uor-comms and `device-key`. Waits for one origin per holospace, which waits on the owner's domain | Holospace, with uor-comms |
| 5 | The model's effects (#631) in a browser, through the same gate | prism-code and Holospace |
| 6 | Holo Messenger rebuilt with declared capabilities from `init`; a game with saves; a themed chess game with saved games | everyone |

Each phase ends with something usable and a test of the refusal path, with a planted defect that the gate catches.

## Open questions for the owner

1. **Is `server` allowed at all?** The proposal allows it only when declared, always flagged, and refused by the `serverless` policy. The alternative is not to offer it, which rules out server-side AI generation in apps such as Frontiers and Foundations until a model runs in the browser.
2. **Peer discovery.** May `peer` use a discovery server (today, ntfy.sh) if it is shown to the person? Or must it wait for discovery with no server?
3. **Who grants in a browser:** the person, per app (proposed), or a policy set by whoever deploys the holospace?
4. **A domain for one origin per holospace.** `device-key`, `peer` and app-to-app calls cannot be safe without it. Holospace's one-origin isolation is built and switched off until the shell has a domain and a wildcard static host.
