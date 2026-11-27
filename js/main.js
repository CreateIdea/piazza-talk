// main.js - loads one language, runs the square and the conversations.
//
// Flow for every sentence the player sends:
//   wrong language?  -> "In English, please!" (+ the right sentence, when the model is multilingual)
//   exact example?   -> answer straight away, no model needed
//   otherwise        -> embed the sentence in the worker, rank intents (hybrid), decide:
//                       match -> answer | clarify -> check question | none -> "Sorry?"
// What the NPC answers is always written text from data/<lang>.json. Nothing is generated.

import { World } from './world.js';
import * as M from './matcher.js';
import { createCorrector } from './corrector.js';

const $ = (sel) => document.querySelector(sel);
const fetchJSON = async (url) => (await fetch(url)).json();

const params = new URLSearchParams(location.search);
const config = await fetchJSON('data/config.json');
const lang = config.models[params.get('lang')] ? params.get('lang') : 'en';
const model = config.models[lang];
const tune = config.tuning[model.id];
const [data, vectorFile] = await Promise.all([fetchJSON(`data/${lang}.json`), fetchJSON(`data/vectors/${lang}.json`)]);
const corrector = createCorrector(data);
const examples = vectorFile.items.map((it) => ({ intent: it.intent, text: it.text, vec: M.decodeVector(it.vec) }));

// ---------- saved progress (only in this browser) ----------
const STORE_KEY = `piazza-talk:${lang}`;
const saved = (() => { try { return JSON.parse(localStorage.getItem(STORE_KEY)) || {}; } catch { return {}; } })();
const state = { flags: saved.flags || {}, done: saved.done || [], words: saved.words || [] };
const save = () => { try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch { /* private mode */ } };

const chat = { npc: null, pending: null, last: null, fails: 0 };
let mode = 'hybrid';
let voiceOn = true;

// ---------- the model worker ----------
const worker = new Worker(new URL('./embed-worker.js', import.meta.url), { type: 'module' });
const waiting = new Map();
let modelState = 'loading', nextId = 1;
worker.onmessage = ({ data: msg }) => {
  if (msg.type === 'progress') showProgress(msg.loaded / msg.total, msg.total);
  if (msg.type === 'ready') { modelState = 'ready'; showModelReady(msg.ms); }
  if (msg.type === 'vector') { waiting.get(msg.id)?.(msg.vec); waiting.delete(msg.id); }
  if (msg.type === 'error') {
    if (msg.id) { waiting.get(msg.id)?.(null); waiting.delete(msg.id); }
    else { modelState = 'error'; $('#modelState').textContent = `Could not load the model (${msg.message}). Keywords only.`; }
  }
};
worker.postMessage({ type: 'init', model: model.id, dtype: config.dtype, version: config.transformers });
const embed = (text) => new Promise((resolve) => { const id = nextId++; waiting.set(id, resolve); worker.postMessage({ type: 'embed', id, text }); });

// ---------- the square ----------
const world = new World($('#world'), { signs: data.signs, onArrive: openChat, onObject: meetWord });
world.labelFor = (id) => data.objects[id]?.[0] ?? id;
// Keep the canvas the same shape as the space it has, so it always fills the window.
new ResizeObserver(([entry]) => world.resize(entry.contentRect.width, entry.contentRect.height)).observe($('.stage'));
const hour = new Date().getHours();
world.setNight(hour >= 21 || hour < 6 ? 1 : hour >= 19 || hour < 7 ? 0.5 : 0);
let last = performance.now();
(function frame(now) {
  world.update(Math.min(0.05, (now - last) / 1000));
  last = now;
  world.draw();
  requestAnimationFrame(frame);
})(last);

// ---------- templates ----------
function trainTime() {
  const d = new Date(Date.now() + 10 * 60000);
  d.setMinutes(Math.ceil(d.getMinutes() / 5) * 5);
  return d.toTimeString().slice(0, 5);
}
/** Fill {name}, {time}, {item}, {price} and {word}. Index 1 is the translation, with its own item names. */
function fill(line, npcId, extra = {}) {
  const npc = data.npcs[npcId];
  const vars = (i) => ({
    name: npc.name,
    time: data.lines.time[i].replace('{time}', trainTime()),
    word: extra.word,
    item: i ? extra.item?.tr : extra.item?.name,
    price: i ? extra.item?.price_tr : extra.item?.price,
  });
  return line.map((s, i) => s.replace(/\{(\w+)\}/g, (m, k) => vars(i)[k] ?? m));
}

/**
 * Which drink did the player ask for? Answers { item } for a menu item (the longest name that
 * appears wins, so "café con leche" beats "café"), { unknown: word } for something after
 * "un/a/an" that isn't on the menu ("un baraquito"), or the first item when nothing is named.
 */
function pickItem(menu, text) {
  const padded = ` ${M.normalize(text)} `;
  let best = null;
  for (const item of menu.items) {
    for (const alias of [item.name, ...item.also]) {
      const a = M.normalize(alias);
      if (padded.includes(` ${a} `) && (!best || a.length > best.len)) best = { item, len: a.length };
    }
  }
  if (best) return { item: best.item, named: true };
  const words = M.tokens(text);
  for (let i = 0; i < words.length; i++) {
    if (!menu.articles.includes(words[i])) continue;
    let j = i + 1;
    while (j < words.length && menu.skip.includes(words[j])) j++;
    if (j < words.length && words[j] !== 'favor' && words[j] !== 'please') return { unknown: words[j] };
  }
  return { item: menu.items.find((it) => /^(cafe|coffee)$/.test(M.normalize(it.name))) || menu.items[0] };
}

// ---------- conversation ----------
function openChat(npcId) {
  if (chat.npc === npcId) { $('#say').focus(); return; }
  chat.npc = npcId; chat.pending = null; chat.fails = 0;
  const npc = data.npcs[npcId];
  $('#chatWho').textContent = npc.name;
  $('#chatWhere').textContent = data.signs[{ barista: 'cafe', shop: 'shop', clerk: 'station' }[npcId]];
  $('#log').replaceChildren();
  $('#chat').classList.add('talking');
  $('#say').disabled = false; $('#send').disabled = false;
  micStatus('');
  npcSays(greeting(npcId));
  if (!state.flags[`met_${npcId}`]) { state.flags[`met_${npcId}`] = true; save(); }
  suggest([]);
  $('#say').focus({ preventScroll: true });
}

function greeting(npcId) {
  const g = data.npcs[npcId].greet;
  const regular = { barista: 'coffee', shop: 'sofa_bought', clerk: 'ticket' }[npcId];
  if (state.flags[regular]) return g.regular;
  return state.flags[`met_${npcId}`] ? g.again : g.first;
}

async function handleSentence(typed) {
  // Show the learner a corrected version, and understand that corrected version: a fixed typo
  // ("cofee") or accent ("cafe") also helps the matcher.
  const fix = M.isWrongLanguage(typed, lang) ? { text: typed, changed: false } : corrector.correct(typed);
  playerSays(typed, fix);
  const text = fix.text;
  const npcId = chat.npc;
  const handled = M.handledBy(data, npcId);
  const ctx = { handled, bonus: config.contextBonus };

  if (M.isWrongLanguage(typed, lang)) {
    const note = { kind: 'wrong', label: 'Wrong language' };
    let hint = null;
    if (model.multilingual && modelState === 'ready') {
      // A multilingual model puts "how much is it?" next to "¿Cuánto cuesta?", so the NPC can help.
      const vec = await embed(text);
      const top = vec && M.vectorRank(vec, examples)[0];
      if (top && top.score > 0.6) { hint = top.nearest; note.ranked = [top]; }
    }
    showAnalysis(note);
    npcSays(data.lines.wrongLanguage);
    if (hint) suggest([hint], data.lines.tryThis[0]);
    return;
  }

  let decision;
  const exact = M.exactMatch(text, examples);
  if (exact) decision = { kind: 'match', top: { ...exact, raw: 1 }, ranked: [{ ...exact, raw: 1 }], method: 'exact' };
  else if (mode === 'hybrid' && modelState === 'ready') {
    const vec = await embed(text);
    decision = vec
      ? { ...M.decide(M.hybridRank(vec, text, examples, tune.keywordWeight), { ...ctx, thresholds: tune }), method: 'hybrid' }
      : { ...M.decide(M.keywordRank(text, examples), { ...ctx, thresholds: config.tuning.keywords }), method: 'keywords' };
  } else {
    decision = { ...M.decide(M.keywordRank(text, examples), { ...ctx, thresholds: config.tuning.keywords }), method: modelState === 'ready' ? 'keywords' : 'keywords (model still loading)' };
  }
  decision = menuOrder(decision, text, npcId);
  showAnalysis(decision);

  if (chat.pending && decision.kind === 'match' && (decision.top.intent === 'yes' || decision.top.intent === 'no')) {
    const { intent, text: earlier } = chat.pending; chat.pending = null;
    if (decision.top.intent === 'yes') respond(intent, earlier);
    else npcSays(data.common.no);
    return;
  }
  chat.pending = null;
  if (decision.kind === 'match') {
    if (worthRecasting(decision, text)) alsoSay(decision.top.nearest);
    respond(decision.top.intent, text);
  } else if (decision.kind === 'clarify') {
    chat.pending = { intent: decision.top.intent, text };
    npcSays(data.intents[decision.top.intent].clarify);
    suggest([data.intents.yes.examples[0], data.intents.no.examples[0]]);
  } else {
    chat.fails++;
    npcSays(data.lines.notUnderstood);
    if (chat.fails >= 2) suggest(ideasFor(npcId), data.lines.tryThis[0]);
  }
}

/**
 * Naming something from this person's menu ("Vale, un cortado entonces", "otro té") is an order,
 * unless the sentence clearly asks something else about it (the price, paying).
 */
const MENU_QUESTIONS = new Set(['ask_price', 'no_money', 'ask_pastry', 'ask_toilet']);
function menuOrder(decision, text, npcId) {
  const npc = data.npcs[npcId];
  const order = Object.keys(npc.replies).find((i) => npc.replies[i].menu);
  if (!npc.menu || !order || !pickItem(npc.menu, text).named) return decision;
  if (decision.kind === 'match' && (decision.top.intent === order || MENU_QUESTIONS.has(decision.top.intent))) return decision;
  if (chat.pending && decision.kind === 'match' && ['yes', 'no'].includes(decision.top.intent) && !/^(vale|ok|okay|si|yes)\b/.test(M.normalize(text))) return decision;
  const top = { intent: order, score: 1, raw: 1, nearest: text };
  return { kind: 'match', top, ranked: [top, ...(decision.ranked || []).filter((r) => r.intent !== order).slice(0, 3)], method: 'menu word' };
}

/**
 * Show "Another way to say it" only when it is the same request in other words: the embedding
 * must be close, and never for answers that depend on a detail (which drink) the example lacks.
 */
function worthRecasting(decision, text) {
  const top = decision.top;
  if (decision.method === 'exact' || top.emb === undefined) return false;
  if (data.npcs[chat.npc].replies[top.intent]?.menu) return false;
  if (M.normalize(top.nearest) === M.normalize(text)) return false;
  return top.emb >= (model.multilingual ? 0.8 : 0.7) && top.raw < 0.95;
}

function respond(intent, text = '') {
  const npcId = chat.npc, npc = data.npcs[npcId];
  chat.fails = 0;
  suggest([]);
  if (intent === 'greet') npcSays(greeting(npcId));
  else if (intent === 'repeat') { if (chat.last) npcSays(chat.last, 0.7); }
  else if (intent === 'yes') npcSays(data.lines.noPending);
  else if (intent === 'help') { npcSays(data.common.help, 0.8); suggest(ideasFor(npcId)); }
  else if (npc.replies[intent]) {
    const r = npc.replies[intent];
    if (r.needs && !state.flags[r.needs]) { npcSays(r.otherwise); save(); return; }
    const extra = {};
    if (r.menu && npc.menu) {
      const pick = pickItem(npc.menu, text);
      if (pick.unknown) { npcSays(fill(npc.menu.unknown, npcId, { word: pick.unknown })); return; }
      extra.item = pick.item;
    }
    // A second time gets a different line, so people don't sound like a recording.
    // With a menu, "another" only fits when it's the same drink as last time.
    const repeat = r.set && state.flags[r.set] && (!extra.item || state.flags[`${r.set}_item`] === extra.item.name);
    npcSays(fill(r.again && repeat ? r.again : r.say, npcId, extra));
    if (r.set) state.flags[r.set] = true;
    if (extra.item) state.flags[`${r.set}_item`] = extra.item.name;
    if (r.offer) {
      // The person proposes something; a "yes" or "no" from the player settles it.
      chat.pending = { intent: r.offer, text };
      suggest([data.intents.yes.examples[0], data.intents.no.examples[0]]);
    }
  } else if (data.common[intent]) npcSays(fill(data.common[intent], npcId));
  else {
    // Someone else in the square can answer this: send the player there.
    const other = Object.entries(data.npcs).find(([, n]) => n.replies[intent]);
    if (other) npcSays(data.lines.redirect.map((s) => s.replace('{npc}', other[1].name).replace('{where}', other[1].where)));
    else npcSays(data.lines.notUnderstood);
  }
  completeMission(npcId, intent);
  save();
}

function ideasFor(npcId) {
  return Object.keys(data.npcs[npcId].replies).filter((i) => data.intents[i]).slice(0, 3).map((i) => data.intents[i].examples[0]);
}

function completeMission(npcId, intent) {
  data.missions.forEach((m, i) => {
    if (m.npc === npcId && m.intent === intent && !state.done.includes(i)) {
      state.done.push(i);
      renderMissions(i);
    }
  });
}

function meetWord(id) {
  const word = data.objects[id];
  if (!word) return;
  speak(word[0]);
  if (!state.words.includes(id)) { state.words.push(id); save(); renderWords(); }
}

// ---------- rendering ----------
function npcSays(line, rate = 1) {
  chat.last = line;
  const row = el('div', 'msg npc');
  const text = el('p', 'said', line[0]);
  const tr = el('button', 'tr', line[1]);
  tr.type = 'button';
  tr.title = 'Show translation';
  tr.addEventListener('click', () => tr.classList.toggle('shown'));
  const play = el('button', 'listen', '');
  play.type = 'button';
  play.setAttribute('aria-label', 'Play this line');
  play.addEventListener('click', () => speak(line[0], rate));
  row.append(el('span', 'who', data.npcs[chat.npc].name), text, tr, play);
  $('#log').append(row);
  $('#log').scrollTop = $('#log').scrollHeight;
  if (voiceOn) speak(line[0], rate);
}

function playerSays(text, fix) {
  const row = el('div', 'msg me');
  row.append(el('p', 'said', text));
  if (fix?.changed) {
    // The corrected sentence, with every changed word marked; hover shows what was typed.
    const p = el('p', 'fix');
    p.append(el('span', 'lbl', 'Better: '), fix.prefix);
    for (const t of fix.tokens) {
      if (t.openQ) p.append(el('mark', '', '¿'));
      if (t.changed) {
        const m = el('mark', '', t.text);
        if (t.was) m.title = `you wrote: ${t.was}`;
        p.append(m);
      } else p.append(t.text);
      p.append(t.after);
    }
    row.append(p);
    if (fix.notes.length) {
      const ul = el('ul', 'notes');
      for (const n of fix.notes) ul.append(el('li', '', n));
      row.append(ul);
    }
  }
  $('#log').append(row);
}

function alsoSay(text) {
  const rows = $('#log').querySelectorAll('.msg.me');
  rows[rows.length - 1]?.append(el('p', 'also', `Another way to say it: ${text}`));
}

function suggest(lines, label = '') {
  const box = $('#suggest');
  box.replaceChildren();
  if (!lines.length) return;
  if (label) box.append(el('span', 'hint', label));
  for (const s of lines) {
    const b = el('button', 'chip', s);
    b.type = 'button';
    b.addEventListener('click', () => { $('#say').value = s; $('#say').focus(); });
    box.append(b);
  }
}

const DECISION_LABEL = { match: 'Understood', clarify: 'Not sure: asks a check question', none: 'Not understood', wrong: 'Wrong language' };
function showAnalysis(d) {
  const box = $('#analysis');
  box.replaceChildren();
  const th = d.method === 'hybrid' ? tune : config.tuning.keywords;
  box.append(el('p', `verdict ${d.kind}`, `${DECISION_LABEL[d.kind] || d.label}${d.method ? ` · ${d.method}` : ''}`));
  const list = el('ol', 'bars');
  for (const r of (d.ranked || []).slice(0, 4)) {
    const li = el('li');
    const pct = Math.max(0, Math.min(1, r.score ?? r.raw)) * 100;
    const bar = el('span', 'bar');
    bar.style.setProperty('--w', `${pct}%`);
    bar.style.setProperty('--m', `${th.match * 100}%`);
    bar.style.setProperty('--c', `${th.clarify * 100}%`);
    const detail = r.emb !== undefined ? `embedding ${r.emb.toFixed(2)} · words ${r.kw.toFixed(2)}` : '';
    li.append(el('span', 'intent', r.intent), el('span', 'score', (r.score ?? r.raw).toFixed(2)), bar, el('span', 'near', `nearest: "${r.nearest}" ${detail}`));
    list.append(li);
  }
  box.append(list);
}

function renderMissions(justDone = -1) {
  const ul = $('#missions');
  ul.replaceChildren();
  data.missions.forEach((m, i) => {
    const li = el('li', state.done.includes(i) ? 'done' : '', m.text);
    if (i === justDone) li.classList.add('pop');
    ul.append(li);
  });
  $('#missionCount').textContent = `${state.done.length}/${data.missions.length}`;
}

function renderWords() {
  const ul = $('#words');
  ul.replaceChildren();
  if (!state.words.length) { ul.append(el('li', 'empty', 'Tap things in the square (the fountain, the cat, the clock) to learn their names.')); return; }
  for (const id of state.words) {
    const li = el('li');
    li.append(el('b', '', data.objects[id][0]), el('span', '', data.objects[id][1]));
    ul.append(li);
  }
}

function showProgress(frac, total) {
  $('#modelBar').style.setProperty('--w', `${Math.round(frac * 100)}%`);
  $('#modelState').textContent = `Downloading once: ${Math.round(frac * 100)}% of ${Math.round(total / 1048576)} MB`;
}
function showModelReady(ms) {
  $('#modelBar').style.setProperty('--w', '100%');
  $('#modelBox').classList.add('ready');
  $('#modelState').textContent = `Ready in ${(ms / 1000).toFixed(1)} s. Cached in this browser for next time.`;
}

function el(tag, cls = '', text = '') {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

// ---------- speech ----------
function speak(text, rate = 1) {
  if (!('speechSynthesis' in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = data.speech;
  u.rate = rate;
  const voice = speechSynthesis.getVoices().find((v) => v.lang.replace('_', '-').startsWith(data.speech.slice(0, 2)));
  if (voice) u.voice = voice;
  speechSynthesis.speak(u);
}

// Speech input uses the browser's own recognition (Chrome, Edge and Safari send the audio to
// their own servers). Every way it can fail gets a plain message plus the browser's error code.
const MIC_ERRORS = {
  'not-allowed': 'The microphone is blocked for this page. Click the icon left of the address, allow the microphone, and try again.',
  'service-not-allowed': 'This browser does not allow speech recognition here. Try Chrome or Edge, or type instead.',
  'audio-capture': 'No microphone was found. Check that one is connected and not used by another app.',
  'no-speech': "I didn't hear anything. Click the microphone and start speaking right away. Still nothing? Your browser may be using another microphone: click the icon left of the address and pick the right one (Bluetooth headsets often need a second before they listen).",
  network: 'Speech recognition could not reach its server. It needs internet, and some browsers (like Brave) switch it off. Try Chrome or Edge.',
  'language-not-supported': `This browser can't recognise ${data.name} speech.`,
  aborted: 'Listening was stopped.',
};
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const mic = $('#mic');
let listening = null;
function micStatus(text, kind = '') {
  const s = $('#micStatus');
  s.textContent = text;
  s.className = `mic-status ${kind}`;
  s.hidden = !text;
}
if (Recognition) {
  mic.hidden = false;
  mic.addEventListener('click', () => {
    if (listening) { listening.stop(); return; }
    if (!chat.npc) { micStatus('Walk up to someone first, then talk.', 'warn'); return; }
    let rec;
    try {
      rec = new Recognition();
      rec.lang = data.speech;
      rec.interimResults = true;
      rec.maxAlternatives = 1;
    } catch (err) {
      micStatus(`Speech input could not start (${err.name || err}). You can type instead.`, 'error');
      return;
    }
    let heard = '', failed = false;
    rec.onstart = () => { listening = rec; mic.classList.add('on'); micStatus(`Listening (${data.speech})… speak now. Click again to stop.`); };
    rec.onresult = (e) => {
      heard = [...e.results].map((r) => r[0].transcript).join(' ');
      $('#say').value = heard;
    };
    rec.onerror = (e) => {
      failed = true;
      console.warn('speech recognition error', e.error, e.message);
      micStatus(`${MIC_ERRORS[e.error] || 'Speech input failed.'} (error: ${e.error}${e.message ? `, ${e.message}` : ''})`, 'error');
    };
    rec.onend = () => {
      listening = null;
      mic.classList.remove('on');
      if (failed) return;
      if (heard.trim()) { micStatus(''); $('#form').requestSubmit(); }
      else micStatus(MIC_ERRORS['no-speech'], 'warn');
    };
    try { rec.start(); } catch (err) { micStatus(`Speech input could not start (${err.name || err}).`, 'error'); }
  });
} else {
  // Show the button anyway, so people know why there is no speech input in this browser.
  mic.hidden = false;
  mic.classList.add('off');
  mic.addEventListener('click', () => micStatus('This browser has no speech recognition (Firefox, for example). Try Chrome, Edge or Safari, or type instead.', 'warn'));
}

// ---------- page wiring ----------
$('#lang').value = lang;
$('#lang').addEventListener('change', (e) => { location.search = `?lang=${e.target.value}`; });
$('#modelName').textContent = model.id;
$('#modelSize').textContent = `${model.download}, ${model.multilingual ? 'multilingual' : 'English only'}`;
$('#langName').textContent = data.name;
$('#mode').addEventListener('change', (e) => { mode = e.target.value; });
$('#voice').addEventListener('change', (e) => { voiceOn = e.target.checked; if (!voiceOn) speechSynthesis?.cancel(); });
$('#reset').addEventListener('click', () => {
  state.flags = {}; state.done = []; state.words = [];
  save(); renderMissions(); renderWords();
  chat.npc = null;
  $('#chat').classList.remove('talking');
  $('#log').replaceChildren();
});
$('#form').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = $('#say').value.trim();
  if (!text || !chat.npc) return;
  $('#say').value = '';
  handleSentence(text);
});
for (const b of document.querySelectorAll('[data-talk]')) {
  b.addEventListener('click', () => {
    const n = world.npc(b.dataset.talk);
    world.walkTo(n.x, n.y + 18, n.id);
  });
}
const tabs = [...document.querySelectorAll('[role="tab"]')];
for (const tab of tabs) {
  tab.addEventListener('click', () => {
    for (const t of tabs) {
      const on = t === tab;
      t.setAttribute('aria-selected', String(on));
      document.getElementById(t.getAttribute('aria-controls')).hidden = !on;
    }
  });
}
renderMissions();
renderWords();
