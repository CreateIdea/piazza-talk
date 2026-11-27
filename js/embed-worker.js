// embed-worker.js - runs the sentence-embedding model off the main thread.
//
// Messages in:   { type: 'init', model, dtype, version }   load the one model this player needs
//                { type: 'embed', id, text }                 turn a sentence into a vector
// Messages out:  { type: 'progress', loaded, total }          download progress (first visit only)
//                { type: 'ready', ms }                        model loaded (from the browser cache after the first visit)
//                { type: 'vector', id, vec }                  Float32Array, normalised
//                { type: 'error', message }

let embed = null;

self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'init') await init(data);
    if (data.type === 'embed') {
      const out = await embed(data.text, { pooling: 'mean', normalize: true });
      self.postMessage({ type: 'vector', id: data.id, vec: out.data });
    }
  } catch (err) {
    self.postMessage({ type: 'error', id: data.id, message: String(err?.message || err) });
  }
};

async function init({ model, dtype, version }) {
  const started = performance.now();
  // One pinned version, from a CDN. The library caches the model files in the browser
  // (Cache Storage), so a returning player downloads nothing.
  const { pipeline, env } = await import(`https://cdn.jsdelivr.net/npm/@huggingface/transformers@${version}`);
  env.allowLocalModels = false;
  const files = new Map();
  embed = await pipeline('feature-extraction', model, {
    dtype,
    device: 'wasm',
    progress_callback: (p) => {
      if (p.status !== 'progress' || !p.total) return;
      files.set(p.file, { loaded: p.loaded, total: p.total });
      let loaded = 0, total = 0;
      for (const f of files.values()) { loaded += f.loaded; total += f.total; }
      self.postMessage({ type: 'progress', loaded, total });
    },
  });
  await embed('warm up', { pooling: 'mean', normalize: true });
  self.postMessage({ type: 'ready', ms: Math.round(performance.now() - started) });
}
