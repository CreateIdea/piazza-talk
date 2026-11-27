// build-vectors.mjs - precompute one vector per written example, per language.
//
//   npm install
//   npm run vectors            (all languages)
//   npm run vectors -- it es   (only these)
//
// Run it again after you change any example sentence in data/<lang>.json. The browser then only
// has to embed what the player types (one sentence), not all ~150 examples at start-up.
// The browser must use the same model and dtype as this script, or the vectors don't line up.

import { pipeline } from '@huggingface/transformers';
import fs from 'node:fs';
import { examplesOf } from '../js/matcher.js';

const root = new URL('..', import.meta.url);
const config = JSON.parse(fs.readFileSync(new URL('data/config.json', root), 'utf8'));
const langs = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(config.models);

const pipes = new Map();
async function embedderFor(modelId) {
  if (!pipes.has(modelId)) pipes.set(modelId, await pipeline('feature-extraction', modelId, { dtype: config.dtype }));
  return pipes.get(modelId);
}

for (const lang of langs) {
  const model = config.models[lang];
  const data = JSON.parse(fs.readFileSync(new URL(`data/${lang}.json`, root), 'utf8'));
  const embed = await embedderFor(model.id);
  const items = [];
  for (const ex of examplesOf(data)) {
    const out = await embed(ex.text, { pooling: 'mean', normalize: true });
    const vec = Float32Array.from(out.data);
    items.push({ intent: ex.intent, text: ex.text, vec: Buffer.from(vec.buffer).toString('base64') });
  }
  const file = { lang, model: model.id, dtype: config.dtype, dim: items[0] ? Buffer.from(items[0].vec, 'base64').length / 4 : 0, items };
  fs.writeFileSync(new URL(`data/vectors/${lang}.json`, root), JSON.stringify(file));
  console.log(`${lang}: ${items.length} examples, ${file.dim} dims, model ${model.id}`);
}
