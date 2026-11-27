// test-corrector.mjs - what does the corrector make of real learner sentences?
//   node tools/test-corrector.mjs
// Each case: [typed, expected corrected text]. Fails loudly, so it doubles as a regression test.

import fs from 'node:fs';
import { createCorrector } from '../js/corrector.js';

const cases = {
  en: [
    ['can i has a cofee', 'Can I have a coffee'],
    ['i not understand', "I don't understand"],
    ['how i go to beach?', 'How do I go to the beach?'],
    ['you have beds?', 'Do you have beds?'],
    ['what you name', "What's your name"],
    ['i want go to marina', 'I want to go to marina'],
    ['a espresso please', 'An espresso please'],
    ['i search a sofa', "I'm looking for a sofa"],
    ['dont have money', "Don't have money"],
    ['how r u', 'How are you'],
    ['you got couches?', 'You got couches?'],
    ['I would like a coffee, please.', 'I would like a coffee, please.'],
    ['the blue one', 'The blue one'],
    ['which platform does the train leave from?', 'Which platform does the train leave from?'],
  ],
  es: [
    ['No tengo dinero. Que puedes hacer para ti por pagar por mi cafe?', 'No tengo dinero. ¿Qué puedo hacer por ti para pagar por mi café?'],
    ['Quiero un baraquito por favor', 'Quiero un barraquito por favor'],
    ['cuanto cuesta el cafe?', '¿Cuánto cuesta el café?'],
    ['donde es el baño?', '¿Dónde está el baño?'],
    ['como tu llamas?', '¿Cómo te llamas?'],
    ['mucho gracias', 'Muchas gracias'],
    ['una cafe con leche', 'Un café con leche'],
    ['teneis camas?', '¿Tenéis camas?'],
    ['de que anden sale?', '¿De qué andén sale?'],
    ['un capuccino', 'Un capuchino'],
    ['yo gusto el sofa azul', 'Me gusta el sofá azul'],
    ['quiero comprar un sillon', 'Quiero comprar un sillón'],
    ['Vale, un cortado entonces', 'Vale, un cortado entonces'],
    ['compramos dos billetes', 'Compramos dos billetes'],
    ['¿Cuánto es?', '¿Cuánto es?'],
    ['hola buenas', 'Hola buenas'],
    ['Hola, ¿qué tal?', 'Hola, ¿qué tal?'],
    ['que tal estas', '¿Qué tal estás?'],
    ['solo mirar', 'Solo mirar'],
    ['como pan', 'Como pan'],
    ['hola, que tal estas', 'Hola, ¿qué tal estás?'],
    ['si', 'Sí'],
    ['quiero estas sillas', 'Quiero estas sillas'],
    ['como estas?', '¿Cómo estás?'],
    ['si, claro', 'Sí, claro'],
    ['si quieres, vamos', 'Si quieres, vamos'],
    ['perdona, donde esta el baño?', 'Perdona, ¿dónde está el baño?'],
    ['que tengas un buen dia', 'Que tengas un buen día'],
    ['no tengo dinero. que puedo hacer?', 'No tengo dinero. ¿Qué puedo hacer?'],
  ],
};

let fails = 0;
for (const [lang, list] of Object.entries(cases)) {
  const data = JSON.parse(fs.readFileSync(new URL(`../data/${lang}.json`, import.meta.url), 'utf8'));
  const c = createCorrector(data);
  for (const [typed, want] of list) {
    const r = c.correct(typed);
    const ok = r.text === want;
    if (!ok) fails++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} [${lang}] ${typed}\n       -> ${r.text}${ok ? '' : `\n  wanted ${want}`}${r.notes.length ? `\n       notes: ${r.notes.join(' | ')}` : ''}`);
  }
}
console.log(fails ? `\n${fails} failing` : '\nall good');
process.exitCode = fails ? 1 : 0;
