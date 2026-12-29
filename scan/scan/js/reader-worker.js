// Reads one line of handwriting on the device (TrOCR small, ONNX Runtime Web).
import * as ort from '../vendor/ort.wasm.bundle.min.mjs';

const LAYERS = 6, HEADS = 8, DIM = 32, SIZE = 384, EOS = 2, MAX = 28;
let enc, dec, vocab;

async function load(path) {
  const url = new URL('../' + path, import.meta.url).href;
  const hit = self.caches && await caches.match(url);
  const r = hit || await fetch(url);
  if (!r.ok) throw new Error('Missing ' + path);
  return r;
}
async function init(threads) {
  ort.env.wasm.numThreads = threads;
  ort.env.wasm.wasmBinary = await (await load('vendor/ort-wasm-simd-threaded.wasm')).arrayBuffer();
  const opt = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' };
  vocab = await (await load('model/vocab.json')).json();
  enc = await ort.InferenceSession.create(new Uint8Array(await (await load('model/encoder.onnx')).arrayBuffer()), opt);
  dec = await ort.InferenceSession.create(new Uint8Array(await (await load('model/decoder.onnx')).arrayBuffer()), opt);
}

function pixels({ g, w, h }) { // squash to a square, as the model was trained; box-average when shrinking
  const out = new Float32Array(3 * SIZE * SIZE), sx = w / SIZE, sy = h / SIZE;
  const axis = (n, s, len) => Array.from({ length: n }, (_, i) => {
    const r = Math.max(1, s), c = (i + 0.5) * s - 0.5, list = []; let t = 0;
    for (let k = Math.floor(c - r) + 1; k < c + r; k++) { const q = 1 - Math.abs(k - c) / r; if (q > 0) { list.push([Math.max(0, Math.min(len - 1, k)), q]); t += q; } }
    return list.map(([k, q]) => [k, q / t]);
  });
  const ax = axis(SIZE, sx, w), ay = axis(SIZE, sy, h), tmp = new Float32Array(SIZE * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < SIZE; x++) { let s = 0; for (const [k, q] of ax[x]) s += g[y * w + k] * q; tmp[y * SIZE + x] = s; }
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) { let s = 0; for (const [k, q] of ay[y]) s += tmp[k * SIZE + x] * q; const v = s / 127.5 - 1, p = y * SIZE + x; out[p] = out[p + SIZE * SIZE] = out[p + 2 * SIZE * SIZE] = v; }
  return new ort.Tensor('float32', out, [1, 3, SIZE, SIZE]);
}

async function read(img) {
  const e = await enc.run({ pixel_values: pixels(img) });
  const hidden = e.last_hidden_state || Object.values(e)[0];
  const feeds = { encoder_hidden_states: hidden }, empty = () => new ort.Tensor('float32', new Float32Array(0), [1, HEADS, 0, DIM]);
  for (let i = 0; i < LAYERS; i++) for (const a of ['decoder', 'encoder']) for (const k of ['key', 'value']) feeds[`past_key_values.${i}.${a}.${k}`] = empty();
  let id = EOS, lp = 0, n = 0; const ids = [];
  for (let step = 0; step < MAX; step++) {
    feeds.input_ids = new ort.Tensor('int64', BigInt64Array.from([BigInt(id)]), [1, 1]);
    feeds.use_cache_branch = new ort.Tensor('bool', Uint8Array.from([step ? 1 : 0]), [1]);
    const o = await dec.run(feeds), L = o.logits.data;
    let best = 0; for (let i = 1; i < L.length; i++) if (L[i] > L[best]) best = i;
    let z = 0; for (let i = 0; i < L.length; i++) z += Math.exp(L[i] - L[best]);
    lp -= Math.log(z); n++;
    if (best === EOS) break;
    ids.push(best); id = best;
    for (let i = 0; i < LAYERS; i++) for (const k of ['key', 'value']) {
      feeds[`past_key_values.${i}.decoder.${k}`] = o[`present.${i}.decoder.${k}`];
      if (!step) feeds[`past_key_values.${i}.encoder.${k}`] = o[`present.${i}.encoder.${k}`];
    }
  }
  return { text: ids.filter((i) => i > 3).map((i) => vocab[i] ?? '').join('').replace(/▁/g, ' ').trim(), conf: Math.exp(lp / Math.max(1, n)) };
}

let chain = Promise.resolve();
onmessage = ({ data }) => { chain = chain.then(async () => {
  try {
    if (data.type === 'init') { await init(data.threads); postMessage({ type: 'ready' }); } else postMessage({ type: 'result', id: data.id, ...(await read(data)) });
  } catch (err) { postMessage({ type: data.type === 'init' ? 'failed' : 'result', id: data.id, error: String(err?.message || err) }); }
}); };
