// eval.mjs - how well do the matchers understand learner sentences they have never seen?
//
//   npm run eval          (only the misses)
//   npm run eval -- -v    (every case)
//
// For every case in tools/eval-cases.json it runs the same decision code as the game, once with
// the hybrid embedding matcher and once with keywords only, and prints the accuracy. Use it after
// changing examples or thresholds in data/; tools/tune.mjs searches for better thresholds.

import { pipeline } from '@huggingface/transformers';
import fs from 'node:fs';
import { decide, decodeVector, exactMatch, handledBy, hybridRank, keywordRank } from '../js/matcher.js';
import { createCorrector } from '../js/corrector.js';

const root = new URL('..', import.meta.url);
const read = (p) => JSON.parse(fs.readFileSync(new URL(p, root), 'utf8'));
const config = read('data/config.json');
const cases = read('tools/eval-cases.json');
const verbose = process.argv.includes('-v');
const answer = (d) => (d.kind === 'none' ? 'none' : d.top.intent);

for (const lang of Object.keys(config.models)) {
  const model = config.models[lang];
  const tune = config.tuning[model.id];
  const data = read(`data/${lang}.json`);
  const examples = read(`data/vectors/${lang}.json`).items.map((it) => ({ ...it, vec: decodeVector(it.vec) }));
  const embed = await pipeline('feature-extraction', model.id, { dtype: config.dtype });
  const score = { emb: 0, direct: 0, kw: 0 };
  const corrector = createCorrector(data);
  for (const [typed, npc, want] of cases[lang]) {
    const text = corrector.correct(typed).text;   // the game matches on the corrected sentence
    const ctx = { handled: handledBy(data, npc), bonus: config.contextBonus };
    const exact = exactMatch(text, examples);
    const vec = (await embed(text, { pooling: 'mean', normalize: true })).data;
    const e = exact ? { kind: 'match', top: exact } : decide(hybridRank(vec, text, examples, tune.keywordWeight), { ...ctx, thresholds: tune });
    const k = exact ? { kind: 'match', top: exact } : decide(keywordRank(text, examples), { ...ctx, thresholds: config.tuning.keywords });
    // A check question on the right intent still counts: the NPC asks, the player says yes.
    if (answer(e) === want) score.emb++;
    if (answer(e) === want && (e.kind === 'match' || want === 'none')) score.direct++;
    if (answer(k) === want) score.kw++;
    if (verbose || answer(e) !== want) {
      const mark = answer(e) === want ? 'ok  ' : 'MISS';
      console.log(`${mark} [${lang}] "${text}" want=${want} got=${e.kind}:${e.top?.intent} ${(e.top?.raw ?? 1).toFixed(3)}  next=${e.ranked?.[1]?.intent}:${e.ranked?.[1]?.raw?.toFixed(3)}`);
    }
  }
  const n = cases[lang].length;
  const pct = (x) => `${Math.round((100 * x) / n)}%`;
  console.log(`\n${lang} (${model.id}), ${n} unseen sentences:`);
  console.log(`  hybrid embeddings: ${pct(score.emb)} understood (${pct(score.direct)} without a check question)`);
  console.log(`  keywords only:     ${pct(score.kw)} understood\n`);
}
