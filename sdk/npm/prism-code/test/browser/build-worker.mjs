// A test, not part of the package: in a browser worker, a model is built by the package's own build
// (src/journey/build-core.mjs), the functions `prism_build` runs in Node: LexLean as WebAssembly checks it and takes
// its semantic snapshot, and its holo is built with nothing compiled. LexLean is admitted through the build's ports
// (src/journey/toolchain.mjs): fetched, decoded, hashed and compiled as it arrives, kept, and read back from the
// store. When the runner pins Lean's kernel, its three files are admitted the same way, the kernel is opened in this
// worker (src/journey/prove-core.mjs), and every theorem of the model is judged by it before anything is built.
// When the Holospace shell is served beside it, the holo is then kept in the shell's store, a changed byte is
// planted there, and the holo is opened through the shell's own path. No server takes part beyond serving these files.
//
// Message in: { names: [...] }. Messages out: one row per name, then { done: true }.
import { buildFromFiles } from '/prism-code/journey/build-core.mjs';
import { admitModule, memoryStore } from '/prism-code/journey/toolchain.mjs';
import { kernelProver, openKernelFrom } from '/prism-code/journey/prove-core.mjs';
import { EVALUATOR_GUEST } from '/prism-code/journey/model-guest.mjs';

const now = () => performance.now();
const ms = (from) => Math.round(now() - from);
const bytesOf = async (url) => new Uint8Array(await (await fetch(url)).arrayBuffer());
const fromBase64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

let ready = null;
async function start() {
  const pins = await (await fetch('/pins.json')).json();
  const pin = { kappa: pins.lexlean, url: '/lexlean.wasm.gz', encoding: 'gzip' };
  const get = (url) => fetch(url);
  // LexLean is admitted once and held once. It is 19 MB, and every module compiled from it and every copy of its
  // bytes is memory a page does not get back soon, so this worker keeps neither a second module nor the bytes.
  const fetched = await admitModule(pin, { fetch: get });
  // The store path and a planted wrong label, shown on the evaluator guest, which is 22 KB: fetched and kept, read
  // back from the store with no fetch to fall back on, and refused under a label that is not its own.
  const small = { kappa: EVALUATOR_GUEST.kappa, url: `/prism-code/journey/${EVALUATOR_GUEST.file}`, encoding: 'identity' };
  const keeping = memoryStore();
  const first = await admitModule(small, { store: keeping, fetch: get });
  const kept = await admitModule(small, { store: keeping });
  let planted;
  try { await admitModule({ ...small, kappa: `blake3:${'0'.repeat(64)}` }, { fetch: get }); planted = 'ADMITTED'; } catch (error) { planted = `refused: ${error.code}`; }
  const evaluator = await bytesOf(small.url);
  // Lean's kernel, from its loader, its bytes and its base library, each admitted by its label. Planted: the loader
  // asked for under another label, with the other two already kept and nothing to fetch from, opens no kernel.
  let prove = null;
  let kernel = null;
  if (pins.kernel) {
    const t = now();
    const files = memoryStore();
    const k = await openKernelFrom(pins.kernel, { store: files, fetch: get });
    const openMs = ms(t);
    let wrong;
    try { await openKernelFrom({ ...pins.kernel, loader: { ...pins.kernel.loader, kappa: `blake3:${'0'.repeat(64)}` } }, { store: files }); wrong = 'OPENED'; } catch (error) { wrong = `refused: ${error.code}`; }
    prove = kernelProver(k);
    kernel = { openMs, resumed: k.resumed, wrongLabel: wrong, ok: wrong === 'refused: kernel.unavailable' };
  }
  let shell = null;
  if (pins.shell) {
    const [kernel, open, shellStore] = await Promise.all([import('/shell/kernel.mjs'), import('/shell/open.mjs'), import('/shell/store.mjs')]);
    const kernels = await kernel.openKernels({ holoBytes: await bytesOf('/shell/kernels/holospace-kernel.holo'), pin: pins.shell });
    const backing = await shellStore.bestBacking();
    shell = { kernels, open, store: shellStore, backing, kept: shellStore.openStore(backing, kernels) };
  }
  return { lexlean: fetched.module, evaluator, prove, shell, start: { kernel, fetchHashCompileMs: fetched.ms, from: [first.from, kept.from], wrongLabel: planted, streamed: typeof WebAssembly.compileStreaming === 'function', backing: shell?.backing.kind ?? null, ok: fetched.from === 'fetch' && first.from === 'fetch' && kept.from === 'store' && planted === 'refused: lexlean.wasm-mismatch' && (kernel === null || kernel.ok) } };
}

async function one(name, { lexlean, evaluator, prove, shell }) {
  const listed = await (await fetch(`/projects/${name}.json`)).json();
  const files = new Map(Object.entries(listed.files).map(([path, text]) => [path, fromBase64(text)]));
  const stages = [];
  const result = await buildFromFiles({ files, lexlean, evaluator, prove, onStage: (stage) => stages.push([stage, Math.round(now())]) });
  if (!result.ok) return { name, ok: false, stage: result.stage, error: result.message, theorems: result.theorems };
  const statuses = {};
  for (const t of result.theorems ?? []) statuses[t.status] = (statuses[t.status] ?? 0) + 1;
  const proveMs = prove ? stages.find(([s]) => s === 'build')[1] - stages.find(([s]) => s === 'prove')[1] : null;
  const built = result.holo;
  // One build per app: every run of LexLean is an 86 MB instance, and that proving changes no byte of the holo is
  // shown by the label being the one Node gives with no prover (`sameAsNode`), and in test/prove-core.test.mjs.
  const row = { name, ok: true, buildMs: result.ms, holoBytes: built.bytes.length, label: built.label, vectors: result.vectors, compared: result.compared, proved: result.proved, theorems: statuses, proveMs, expected: listed.expected, sameAsNode: built.label === listed.expected };
  row.ok = row.ok && row.sameAsNode && (prove === null || (result.proved === true && result.theorems.length > 0 && result.theorems.every((t) => t.status === 'proved')));
  if (shell) {
    // Kept under its BLAKE3 label, read back, and read again after one byte of it is changed where it is kept.
    const t3 = now();
    const put = await shell.kept.putBlob(built.bytes);
    const back = await shell.kept.getBlob(put.label);
    const stored = { label: put.label, readBack: back !== null && same(back, built.bytes), ms: ms(t3) };
    const changed = built.bytes.slice();
    changed[changed.length >> 1] ^= 1;
    await shell.backing.put(shell.store.blobPath(put.label), changed);
    let after;
    try { const got = await shell.kept.getBlob(put.label); after = got === null ? 'refused' : same(got, built.bytes) ? 'the true bytes' : 'THE CHANGED BYTES'; } catch (error) { after = `refused: ${error.code ?? error.message}`; }
    stored.changedByte = after;
    await shell.backing.delete(shell.store.blobPath(put.label));
    const t4 = now();
    const opened = await shell.open.openApp(built.bytes, shell.kernels);
    const vector = listed.vector ? { request: fromBase64(listed.vector.request), response: fromBase64(listed.vector.response) } : null;
    const answered = opened.dispatch && vector ? same(new Uint8Array(await opened.dispatch(vector.request)), vector.response) : null;
    row.shell = { stored, verdict: opened.verdict, facts: opened.facts, answersItsVector: answered, hasView: Boolean(opened.view), openMs: ms(t4) };
    row.ok = row.ok && stored.readBack && after.startsWith('refused') && opened.verdict === 'verified' && answered === true;
  }
  return row;
}

onmessage = async ({ data }) => {
  try {
    ready ??= start();
    const context = await ready;
    postMessage({ start: context.start });
    if (!context.start.ok) postMessage({ row: { name: '(toolchain)', ok: false, error: JSON.stringify(context.start) } });
    for (const name of data.names) {
      try { postMessage({ row: await one(name, context) }); } catch (error) { postMessage({ row: { name, ok: false, error: String(error?.message ?? error) } }); }
    }
  } catch (error) {
    postMessage({ row: { name: '(start)', ok: false, error: String(error?.message ?? error) } });
  }
  postMessage({ done: true });
};
