# Piazza Talk

A small pixel square where you practise a language by talking to the people in it. It's a playable demo of one idea: **natural conversation with game characters, without paying for an AI chat per player.**

**Play it:** https://createidea.github.io/piazza-talk/ (English) · [Spanish](https://createidea.github.io/piazza-talk/?lang=es)

## The idea

Language games that let you "talk to anyone" usually have two choices:

- **Dialogue menus:** cheap and predictable, but the player only clicks; they never produce the language.
- **A large language model per conversation:** the player types freely, but every sentence costs money, answers can go off-script, and the learner's level is hard to control.

This demo shows a third way:

1. **Every answer is written by hand**, per character, at the level you want.
2. **A tiny sentence-embedding model runs in the player's browser** and only works out *what the player meant* (`ask_price`, `order_coffee`, ...), not *what to say back*.
3. The game picks the written answer for that intent.

The player can type anything ("can i has coffee", "you got couches?", "how much money") and the character understands. The cost per player is zero: it's static files, and the model runs on the player's own device.

## What to try

- Talk to **Luca** (café), **Rosa** (furniture shop) and **Marco** (station). Type freely; you don't need the exact words.
- Ask Luca for a sofa: he sends you to Rosa. Characters know who can help.
- Type in the wrong language ("how much is it?" in Spanish mode). The character asks for Spanish and, because the Spanish model is multilingual, suggests the right sentence: *¿Cuánto es?*
- Say something vague: the character asks a check question ("Do you want to know the price?"), and you answer yes or no.
- Order any drink on Luca's menu ("a flat white", "otro cortado"): he repeats your order with its price, and tells you when he doesn't have something ("¿Un baraquito? Uy, eso no lo tenemos...").
- Tell Luca you have no money: he offers a deal (carry the chairs out and the coffee is on him). Say yes for a free coffee.
- Come back later: Luca remembers ("The usual coffee?"). Rosa won't sell you a sofa before you've picked one.
- Tap things in the square (the fountain, the cat, the clock) to hear and collect their names.
- Open **Under the hood** to see how each sentence was scored, and switch to *Words only, no model* to compare.

## How it works

| Step | Where |
|---|---|
| Intents, 5 to 8 example sentences each, and the written answers per character | `data/en.json`, `data/es.json` |
| One vector per example, precomputed with the same model the browser uses | `npm run vectors` → `data/vectors/` |
| Which model each language loads, and the tuned thresholds | `data/config.json` |
| Matching: exact match → embeddings blended with word overlap → match / check question / not understood | `js/matcher.js` |
| The model, in a Web Worker so the game never stutters | `js/embed-worker.js` |
| Conversation rules: memory, redirects, wrong language, suggestions | `js/main.js` |
| The square: drawing, walking (A* path finding), taps | `js/world.js` |

### One model per language, loaded only for that player

| Learning | Model | Download (once, then cached by the browser) |
|---|---|---|
| English | `Xenova/all-MiniLM-L6-v2` (English only) | 22 MB |
| Spanish | `Xenova/paraphrase-multilingual-MiniLM-L12-v2` (50+ languages) | 130 MB |

The models load through [transformers.js](https://github.com/huggingface/transformers.js) from a CDN, run on the CPU via WebAssembly, and need no server or GPU. Embedding one sentence takes a few milliseconds on a normal laptop.

### How well does it understand?

`npm run eval` runs learner sentences that are **not** in the examples (`tools/eval-cases.json`):

| | Hybrid (model + words) | Words only, no model |
|---|---|---|
| English | 90% | 69% |
| Spanish | 89% | 86% |

Small multilingual models give every sentence a fairly high similarity, so blending in plain word overlap matters a lot for Spanish (embeddings alone: 69%). `node tools/tune.mjs es` searches for the best blend and thresholds. The remaining misses show what to do next: add an example sentence for each miss (for example "price of the sofa?" to `ask_price`) and run `npm run vectors` again.

## Run it yourself

It's plain static files, no build step:

```
npx serve .            # or any static file server
```

To change the dialogue:

```
npm install
# edit data/en.json or data/es.json
npm run vectors        # recompute the example vectors
npm run eval           # check what is understood
```

To add a language: copy `data/es.json`, translate it, add the language to `data/config.json` (use the multilingual model), and add a few test sentences to `tools/eval-cases.json`.

## Ideas for a full game

- Characters with daily schedules and memories that change what they say (the demo has a small version: greetings and conditions).
- Information gaps: missions where you must understand an answer to continue (the train time, the platform, the price).
- Overheard conversations between characters as listening practice.
- Words as inventory: you can only ask for things you have learned the name of.
- Errands per level: A1 at the market, B1 at the town hall.
- Speech: the browser's speech synthesis already reads every line aloud; Chrome also offers speech input (the microphone button).

## Licence

MIT. Independent concept demo; not affiliated with any game or company.
