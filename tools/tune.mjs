// tune.mjs - try matcher setups against tools/eval-cases.json and print the best thresholds.
//
//   node tools/tune.mjs es Xenova/multilingual-e5-small "query: "
//
// Tries: raw text vs accent-stripped text, and blending the keyword score into the embedding
// score (weight 0 = embeddings only). For each setup it grid-searches the match/clarify
// thresholds and reports how many unseen sentences end up right.

import { pipeline } from '@huggingface/transformers';
import fs from 'node:fs';
import { decide, examplesOf, keywordRank, normalize, vectorRank } from '../js/matcher.js';

const root = new URL('..', import.meta.url);
const read = (p) => JSON.parse(fs.readFileSync(new URL(p, root), 'utf8'));
const [lang = 'es', modelId = read('data/config.json').models[lang].id, prefix = ''] = process.argv.slice(2);
const data = read(`data/${lang}.json`);
const cases = read('tools/eval-cases.json')[lang];
const embed = await pipeline('feature-extraction', modelId, { dtype: 'q8' });
const vecOf = async (t) => (await embed(prefix + t, { pooling: 'mean', normalize: true })).data;

const handled = (npc) => new Set([...Object.keys(data.common), 'greet', 'repeat', 'yes', ...Object.keys(data.npcs[npc].replies)]);

for (const strip of [false, true]) {
  const prep = (t) => (strip ? normalize(t) : t);
  const examples = [];
  for (const ex of examplesOf(data)) examples.push({ ...ex, vec: await vecOf(prep(ex.text)) });
  const inputs = [];
  for (const [text, npc, want] of cases) inputs.push({ text, npc, want, vec: await vecOf(prep(text)) });
  for (const w of [0, 0.3, 0.5]) {
    let best = { ok: -1 };
    for (let match = 0.4; match <= 0.95; match += 0.01) {
      for (let clarify = match - 0.25; clarify <= match; clarify += 0.01) {
        let ok = 0;
        for (const c of inputs) {
          const kw = new Map(keywordRank(c.text, examples).map((r) => [r.intent, r.score]));
          const ranked = vectorRank(c.vec, examples).map((r) => ({ ...r, score: (1 - w) * r.score + w * (kw.get(r.intent) ?? 0) }));
          const d = decide(ranked, { handled: handled(c.npc), bonus: 0.05, thresholds: { match, clarify } });
          if ((d.kind === 'none' ? 'none' : d.top.intent) === c.want) ok++;
        }
        if (ok > best.ok) best = { ok, match: +match.toFixed(2), clarify: +clarify.toFixed(2) };
      }
    }
    console.log(`${modelId} strip=${strip} keywordWeight=${w}: ${best.ok}/${inputs.length}  match=${best.match} clarify=${best.clarify}`);
  }
}
