// corrector.js - shows the learner a corrected version of what they typed, with short notes.
// No model: a word list, edit distance, accents learned from the game's own sentences, and a
// hand-written list of typical learner mistakes per language (data/<lang>.json, "correct").
//
//   const c = createCorrector(langData);
//   c.correct("can i has a cofee")
//   -> { text: "Can I have a coffee", changed: true, tokens: [...], notes: [...] }
//
// Layers, in order:
//   1. fixes     chat style and contractions: i -> I, dont -> don't, u -> you
//   2. spelling  unknown word one or two letters away from a known word: cofee -> coffee
//   3. accents   a word the game only ever writes with an accent: cafe -> café
//   4. patterns  typical mistakes: "can i has" -> "can I have", "para ti por" -> "por ti para"
//   5. questions (Spanish) ¿ at the start and an accent on the question word: que -> ¿Qué ...?

import { examplesOf } from './matcher.js';

/** Lowercase, no accents, letters and digits only: "Andén" -> "anden", "don't" -> "dont". */
export const bare = (w) => w.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
const hasAccent = (w) => w.normalize('NFD') !== w.normalize('NFC') || /[^\x00-\x7f]/.test(w);
const keepCase = (from, to) => (/^[A-ZÁÉÍÓÚÑ¿]/.test(from) && to ? to[0].toUpperCase() + to.slice(1) : to);

/** Words and the text between them, so commas and spaces survive a correction. */
function tokenize(text) {
  const re = /[\p{L}\p{N}']+/gu;
  const toks = [];
  let prefix = '', last = 0, m;
  while ((m = re.exec(text))) {
    const sep = text.slice(last, m.index);
    if (toks.length) toks[toks.length - 1].after = sep; else prefix = sep;
    toks.push({ w: m[0], after: '', was: null });
    last = re.lastIndex;
  }
  if (toks.length) toks[toks.length - 1].after = text.slice(last); else prefix = text;
  return { prefix, toks };
}

/** Optimal string alignment distance: edits, plus swapping two neighbouring letters. */
function distance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

/** Every sentence the game itself says or expects, in the language being learned. */
function corpusOf(data) {
  const lines = examplesOf(data).map((e) => e.text);
  // Lines are [target, translation] pairs. The menu's alternative spellings are left out on
  // purpose: they exist to understand typos ("capuccino"), not to teach them.
  const walk = (v) => {
    if (Array.isArray(v) && v.length === 2 && typeof v[0] === 'string') lines.push(v[0]);
    else if (v && typeof v === 'object' && !Array.isArray(v)) for (const [k, x] of Object.entries(v)) if (k !== 'menu') walk(x);
  };
  walk(data.npcs); walk(data.lines); walk(data.common); walk(data.objects);
  for (const item of data.npcs.barista?.menu?.items || []) lines.push(item.name);
  return lines;
}

export function createCorrector(data) {
  const cfg = data.correct || {};
  const keep = new Set((cfg.keepAccentless || []).map(bare));
  const freq = new Map();     // bare word -> how often the game uses it
  const forms = new Map();    // bare word -> Map(written form -> count)
  const learn = (w, n = 1) => {
    const b = bare(w);
    if (!b) return;
    freq.set(b, (freq.get(b) || 0) + n);
    const f = forms.get(b) || new Map();
    f.set(w.toLowerCase(), (f.get(w.toLowerCase()) || 0) + n);
    forms.set(b, f);
  };
  for (const line of corpusOf(data)) for (const t of tokenize(line).toks) learn(t.w, 3);
  for (const w of (cfg.vocab || '').split(/\s+/)) learn(w);
  const known = [...freq.keys()];

  // A word the game only ever writes one way, with an accent, gets that accent back.
  const accented = new Map();
  for (const [b, f] of forms) {
    const written = [...f.keys()];
    if (written.length === 1 && hasAccent(written[0]) && !keep.has(b)) accented.set(b, written[0]);
  }

  /** Is this probably a form of a word we know (a plural, a verb ending), so not a typo? */
  function familiar(b) {
    if (freq.has(b)) return true;
    for (const end of ['s', 'es', 'ed', 'ing', 'mos', 'n', 'is']) if (b.endsWith(end) && freq.has(b.slice(0, -end.length))) return true;
    // A Spanish infinitive of a verb we know a form of: mirar (mira, miro), comer (come).
    if (cfg.infinitives && /(ar|er|ir)$/.test(b) && b.length >= 4) {
      const stem = b.slice(0, -2);
      if (known.some((k) => k.startsWith(stem) && k.length <= stem.length + 3)) return true;
    }
    // Long words sharing all but the last three letters with a known word are another form of it
    // (compramos / comprar). Short words don't get this: "coffe" must still become "coffee".
    if (b.length < 7) return false;
    const stem = b.slice(0, b.length - 3);
    return known.some((k) => k.startsWith(stem));
  }

  function spell(b) {
    if (b.length < 4 || /\d/.test(b) || familiar(b)) return null;
    const max = b.length >= 9 ? 2 : 1;
    let best = null, tie = false;
    for (const k of known) {
      if (k[0] !== b[0] || Math.abs(k.length - b.length) > max) continue;
      const d = distance(b, k, max);
      if (d > max) continue;
      const score = d * 1000 - (freq.get(k) || 0);
      if (!best || score < best.score) { best = { k, score }; tie = false; } else if (score === best.score) tie = true;
    }
    if (!best || tie) return null;
    return [...forms.get(best.k).entries()].sort((x, y) => y[1] - x[1])[0][0];
  }

  // Patterns: "find" and "replace" are word lists. "^" = start of a sentence, "*" = any one word
  // (copied over), "~inf" = an infinitive (Spanish -ar/-er/-ir). "question": only in questions.
  const patterns = [...(cfg.patterns || []), ...genderPatterns(cfg.genders, cfg.genderNote)].map((p) => ({
    ...p,
    find: p.find.split(' '),
    replace: p.replace.split(' ').filter(Boolean),
  }));

  function correct(text) {
    const { prefix, toks } = tokenize(text);
    const notes = [];
    const note = (n) => { if (n && !notes.includes(n)) notes.push(n); };
    const change = (t, to, why) => {
      if (to === t.w || !to) return;
      t.was = t.was ?? t.w;
      t.w = keepCase(t.w, to);
      note(why);
    };

    for (const t of toks) {
      const b = bare(t.w);
      const fix = cfg.fixes?.[t.w.toLowerCase()] ?? cfg.fixes?.[b];
      if (fix) { change(t, fix.to, fix.note); continue; }
      const sp = spell(b);
      if (sp) { change(t, sp, `${sp}: spelling`); continue; }
      if (accented.has(b) && !hasAccent(t.w)) change(t, accented.get(b), `${accented.get(b)}: with an accent`);
    }

    let words = applyPatterns(toks, patterns, note);
    if (cfg.anRule) words = applyAnRule(words, note);
    let openQ = [];
    if (cfg.questionWords) openQ = spanishQuestions(words, prefix, cfg, note);
    if (cfg.yes) words = spanishYes(words, cfg.yes, note);

    const out = words.map((t, i) => ({ text: t.w, changed: t.was !== null && t.was !== t.w, was: t.was, after: t.after, openQ: openQ.includes(i) }));
    // Quietly start every sentence with a capital; that is not worth a note.
    out.forEach((t, i) => {
      const starts = i === 0 || /[.!?]/.test(out[i - 1].after);
      if (starts && /^[a-zà-ÿ]/.test(t.text)) t.text = t.text[0].toUpperCase() + t.text.slice(1);
    });
    const cleanPrefix = openQ.includes(0) ? prefix.replace('¿', '') : prefix;
    const str = cleanPrefix + out.map((t) => (t.openQ ? '¿' : '') + t.text + t.after).join('');
    return { text: str, prefix: cleanPrefix, tokens: out, notes, changed: out.some((t) => t.changed || t.openQ) };
  }

  return { correct };
}

function genderPatterns(genders = {}, note = '{noun}') {
  const out = [];
  for (const [b, [noun, g]] of Object.entries(genders)) {
    const [wrongA, rightA, wrongD, rightD] = g === 'm' ? ['una', 'un', 'la', 'el'] : ['un', 'una', 'el', 'la'];
    const why = note.replaceAll('{noun}', noun).replaceAll('{a}', rightA).replaceAll('{the}', rightD);
    out.push({ find: `${wrongA} ${b}`, replace: `${rightA} ${noun}`, note: why });
    out.push({ find: `${wrongD} ${b}`, replace: `${rightD} ${noun}`, note: why });
  }
  return out;
}

/** Find each pattern once, left to right, and splice in its replacement. */
function applyPatterns(toks, patterns, note) {
  let words = toks.map((t) => ({ ...t }));
  for (const p of patterns) {
    for (let i = 0; i < words.length; i++) {
      const m = matchAt(words, i, p);
      if (!m) continue;
      const span = words.slice(i, i + m.length);
      const caught = span.filter((_, k) => p.find.filter((f) => f !== '^')[k] === '*' || p.find.filter((f) => f !== '^')[k] === '~inf');
      let c = 0;
      const repl = p.replace.map((r, k) => {
        const orig = span[k];
        if (r === '*' || r === '~inf') { const t = caught[c++]; return { ...t }; }
        // Only the first word inherits a capital: "how i" -> "How do I", not "How Do I".
        const t = { w: k === 0 && orig ? keepCase(orig.w, r) : r, after: ' ', was: orig ? (orig.was ?? orig.w) : '' };
        if (orig && bare(orig.w) === bare(r) && orig.w.toLowerCase() === r.toLowerCase()) { t.w = orig.w; t.was = orig.was; }
        return t;
      });
      if (repl.length) repl[repl.length - 1].after = span[span.length - 1].after;
      words.splice(i, m.length, ...repl);
      note(p.note);
      i += repl.length - 1;
    }
  }
  return words;
}

function matchAt(words, i, p) {
  const find = p.find[0] === '^' ? p.find.slice(1) : p.find;
  if (p.find[0] === '^' && i > 0 && !/[.!?]/.test(words[i - 1].after)) return null;
  if (i + find.length > words.length) return null;
  for (let k = 0; k < find.length; k++) {
    const b = bare(words[i + k].w);
    if (find[k] === '*') continue;
    if (find[k] === '~inf') { if (!/(ar|er|ir)$/.test(b) || b.length < 4) return null; continue; }
    if (b !== bare(find[k])) return null;
  }
  if (p.question) {
    let j = i + find.length - 1;
    while (j < words.length - 1 && !/[.!?]/.test(words[j].after)) j++;
    if (!words[j].after.includes('?')) return null;
  }
  return { length: find.length };
}

/** English: "a" before a vowel sound becomes "an", and the other way round. */
function applyAnRule(words, note) {
  for (let i = 0; i < words.length - 1; i++) {
    const art = bare(words[i].w), next = bare(words[i + 1].w);
    const vowel = /^[aeio]/.test(next) || /^(hour|honest)/.test(next);
    const to = art === 'a' && vowel ? 'an' : art === 'an' && !vowel && !/^u/.test(next) ? 'a' : null;
    if (to) {
      words[i] = { ...words[i], was: words[i].was ?? words[i].w, w: keepCase(words[i].w, to) };
      note('a/an: "an" before a vowel sound (an apple, an espresso), "a" before others.');
    }
  }
  return words;
}

/**
 * "si" (if) vs "sí" (yes): an answer that opens with it - alone, before a comma, or before words
 * like "claro" or "gracias" - is a yes.
 */
function spanishYes(words, yes, note) {
  return words.map((t, i) => {
    const opens = i === 0 || /[.!?]/.test(words[i - 1].after);
    const alone = i === words.length - 1 || /[,.!?]/.test(t.after) || yes.before.includes(bare(words[i + 1].w));
    if (!opens || !alone || bare(t.w) !== bare(yes.from) || t.w.toLowerCase() === yes.to) return t;
    note(yes.note);
    return { ...t, was: t.was ?? t.w, w: keepCase(t.w, yes.to) };
  });
}

/** Spanish questions open with ¿, and a question word at the start takes its accent. */
function spanishQuestions(words, prefix, cfg, note) {
  const open = [];
  let start = 0;
  for (let i = 0; i < words.length; i++) {
    if (!/[.!?]/.test(words[i].after) && i < words.length - 1) continue;
    // The question opens at the start, or after a comma ("Hola, ¿qué tal?"), sometimes with a
    // preposition before the question word: ¿De qué andén...?
    const isQ = (p) => !!cfg.questionWords[bare(words[p].w)];
    const qAt = (p) => ((cfg.questionPrepositions || []).includes(bare(words[p].w)) && p < i ? p + 1 : p);
    let qs = start, q = qAt(start);                   // qs: where ¿ goes, q: the question word
    if (!isQ(q)) {
      for (let p = start + 1; p <= i; p++) {
        if (words[p - 1].after.includes(',') && isQ(qAt(p))) { qs = p; q = qAt(p); break; }
      }
    }
    const qword = cfg.questionWords[bare(words[q].w)];
    // "que tal estas" is a question even without "?"; "como" is left alone (it also means "I eat").
    // "que" only counts when a question follows ("que tal", "que precio"), not a wish ("que tengas...").
    const qb = bare(words[q].w), next = bare(words[q + 1]?.w || '');
    const implicit = qword && !/[.!]/.test(words[i].after) && !(cfg.notImplicit || []).includes(qb)
      && (qb !== 'que' || (cfg.queQuestionNext || []).includes(next));
    if (implicit && !words[i].after.includes('?')) words[i] = { ...words[i], after: words[i].after.replace(/\s*$/, '?') };
    if (words[i].after.includes('?')) {
      // Already an opening ¿ somewhere in this sentence ("Hola, ¿qué tal?")? Then leave it.
      const seps = [start === 0 ? prefix : words[start - 1].after, ...words.slice(start, i).map((w) => w.after)];
      if (!seps.some((s) => s.includes('¿'))) { open.push(qs); note(cfg.questionNote); }
      const first = words[q], acc = qword;
      if (acc && !hasAccent(first.w)) {
        words[q] = { ...first, was: first.was ?? first.w, w: keepCase(first.w, acc) };
        note(cfg.questionAccentNote);
      }
    }
    start = i + 1;
  }
  return open;
}
