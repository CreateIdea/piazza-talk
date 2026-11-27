// matcher.js - turns what the player typed into an intent.
// Pure functions with no DOM, so the browser game and tools/eval.mjs share them.
//
// Three layers, cheapest first:
//   1. exact:      the sentence equals a written example (after normalising). No model needed.
//   2. embeddings: cosine similarity between the sentence vector and every example vector.
//   3. keywords:   word overlap with the examples. Used while the model downloads, or as the
//                  "no AI at all" mode, so you can compare the two.

/** Lowercase, drop accents and punctuation: "Quant'è?" -> "quant e". */
export function normalize(text) {
  return text
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const tokens = (text) => normalize(text).split(' ').filter(Boolean);

// Short, distinctive function words per language. Shared words (la, un, no) are left out on
// purpose, so a hit really says something about the language.
const STOPWORDS = {
  it: 'il gli sono ciao grazie vorrei dove quanto costa come sto stai ti per favore che cosa buongiorno sei della anche questo non ho prego scusa',
  en: 'the is are you what where how much please would like can have thanks thank hello hi i my does want this sorry good morning',
  es: 'el los es hola gracias quiero quisiera donde cuanto cuesta como estas por favor que tengo esta buenos dias perdon puedo teneis tenemos usted',
  nl: 'het een ik je wat waar hoeveel kost graag dank bedankt hallo wil mag niet ben jij goedemorgen alsjeblieft',
  de: 'der die das ein eine ist ich du was wo wie viel kostet bitte danke hallo mochte nicht bin guten morgen',
  fr: 'les une est je tu ou combien coute merci bonjour voudrais suis pas sil plait',
};
const STOPSETS = Object.fromEntries(Object.entries(STOPWORDS).map(([k, v]) => [k, new Set(v.split(' '))]));

/**
 * Guess the language of a short sentence from its function words.
 * Answers the language code, or null when there is no clear signal.
 */
export function detectLanguage(text) {
  const words = tokens(text);
  let best = null, bestHits = 0, second = 0;
  for (const [lang, set] of Object.entries(STOPSETS)) {
    const hits = words.filter((w) => set.has(w)).length;
    if (hits > bestHits) { second = bestHits; bestHits = hits; best = lang; }
    else if (hits > second) second = hits;
  }
  return bestHits > second ? best : null;
}

/** True when the player clearly wrote in another language than the one they are learning. */
export function isWrongLanguage(text, target) {
  const guess = detectLanguage(text);
  if (!guess || guess === target) return false;
  const targetHits = tokens(text).filter((w) => STOPSETS[target]?.has(w)).length;
  return targetHits === 0;
}

/** Layer 1: exact match against a written example. */
export function exactMatch(text, examples) {
  const n = normalize(text);
  const hit = examples.find((ex) => normalize(ex.text) === n);
  return hit ? { intent: hit.intent, score: 1, nearest: hit.text } : null;
}

/** Layer 3: word overlap (Dice coefficient) - the "no AI" matcher. */
export function keywordRank(text, examples) {
  const a = new Set(tokens(text));
  return bestPerIntent(examples, (ex) => {
    const b = new Set(tokens(ex.text));
    if (!a.size || !b.size) return 0;
    let both = 0;
    for (const w of a) if (b.has(w)) both++;
    return (2 * both) / (a.size + b.size);
  });
}

/** Layer 2: cosine similarity. Vectors are normalised, so the dot product is the cosine. */
export function vectorRank(vec, examples) {
  return bestPerIntent(examples, (ex) => {
    let s = 0;
    for (let i = 0; i < vec.length; i++) s += vec[i] * ex.vec[i];
    return s;
  });
}

/**
 * Hybrid: blend embedding and keyword scores per intent.
 * weight 0 = embeddings only. Small multilingual models give every sentence a fairly high
 * similarity, so the shared words help them tell intents apart (tools/tune.mjs measures this).
 */
export function hybridRank(vec, text, examples, weight) {
  const emb = vectorRank(vec, examples);
  if (!weight) return emb;
  const kw = new Map(keywordRank(text, examples).map((r) => [r.intent, r.score]));
  return emb
    .map((r) => ({ ...r, emb: r.score, kw: kw.get(r.intent) ?? 0, score: (1 - weight) * r.score + weight * (kw.get(r.intent) ?? 0) }))
    .sort((x, y) => y.score - x.score);
}

/** The intents an NPC can answer itself: the shared small talk plus its own replies. */
export function handledBy(langData, npc) {
  return new Set([...Object.keys(langData.common), 'greet', 'repeat', 'yes', ...Object.keys(langData.npcs[npc].replies)]);
}

function bestPerIntent(examples, scoreOf) {
  const best = new Map();
  for (const ex of examples) {
    const score = scoreOf(ex);
    const cur = best.get(ex.intent);
    if (!cur || score > cur.score) best.set(ex.intent, { intent: ex.intent, score, nearest: ex.text });
  }
  return [...best.values()].sort((x, y) => y.score - x.score);
}

/**
 * Pick the answer from a ranked list.
 *  - intents the current NPC can answer get a small context bonus
 *  - >= match   -> the NPC answers
 *  - >= clarify -> the NPC checks ("Do you want to know the price?")
 *  - below      -> not understood
 */
export function decide(ranked, { handled, bonus, thresholds }) {
  const scored = ranked
    .map((r) => ({ ...r, raw: r.score, score: r.score + (handled.has(r.intent) ? bonus : 0) }))
    .sort((x, y) => y.score - x.score);
  const top = scored[0];
  let kind = 'none';
  if (top && top.score >= thresholds.match) kind = 'match';
  else if (top && top.score >= thresholds.clarify) kind = 'clarify';
  return { kind, top, ranked: scored.slice(0, 4) };
}

/** Example vectors are stored as base64 Float32Array to keep the files small. */
export function decodeVector(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Float32Array(bytes.buffer);
}

/** Flatten a language file into [{intent, text}] - one row per written example. */
export function examplesOf(langData) {
  return Object.entries(langData.intents).flatMap(([intent, def]) =>
    def.examples.map((text) => ({ intent, text })));
}
