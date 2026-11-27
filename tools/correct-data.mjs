// correct-data.mjs - writes the "correct" section (spelling, accents, typical mistakes) into
// data/en.json and data/es.json. Edit the lists here and run:  node tools/correct-data.mjs
// Notes are in English, the language of the game's interface.

import fs from 'node:fs';

const chat = 'Chat style; in a sentence, write it out.';

const en = {
  anRule: true,
  vocab: `a an the and or but if then so to of in on at for with from by about into over after before up down out off again here there
    where when what which who whose why how this that these those it its me my mine you your yours he him his she her hers we us our they them their
    is am are was were be been being do does did done have has had having can could will would shall should may might must not no yes yeah yep nope
    ok okay please thanks thank sorry hello hi hiya hey bye goodbye cheers morning afternoon evening night day today tomorrow yesterday time now later
    soon well good great fine nice kind bad big small large little more less much many some any every all one two three four five ten twenty first next
    last another other same coffee tea latte cappuccino espresso chocolate hot cold milk sugar water juice croissant pastry cake sandwich breakfast
    eat drink food sweet cup mug glass table chair bed lamp wardrobe sofa couch furniture blue green red white black colour color price cost money cash
    card wallet purse pay paid buy bought sell sold shop store want like love need help get got give gave take took make made go going went come came
    look looking looked see saw watch hear say said tell told speak talk understand understood know knew think repeat slowly slow fast quick ticket
    train station platform leave arrive late early stop sea beach town village square street road left right straight near far bathroom toilet restroom
    way name called just only also very really too enough maybe sure exactly wrong agree learn english spanish language word people person friend house
    home live work job carry instead forgot forget remember return single cheap cheaper expensive browsing around something anything nothing everything
    would like likes wants needs gets goes comes looks says thinks knows works lives takes makes gives buys pays sells has does doing having
    getting coming making taking giving buying paying selling saying thinking working living trying try tried ask asked asking answer can't
    don't doesn't didn't isn't aren't wasn't won't I'm I've I'd you're it's what's where's that's there's let's here's mister miss madam sir`,
  fixes: {
    i: { to: 'I', note: 'Always write "I" as a capital letter.' },
    im: { to: "I'm", note: "I'm = I am." },
    ive: { to: "I've", note: "I've = I have." },
    dont: { to: "don't", note: "don't, can't, isn't: with an apostrophe." },
    cant: { to: "can't", note: "don't, can't, isn't: with an apostrophe." },
    doesnt: { to: "doesn't", note: "don't, can't, isn't: with an apostrophe." },
    didnt: { to: "didn't", note: "don't, can't, isn't: with an apostrophe." },
    isnt: { to: "isn't", note: "don't, can't, isn't: with an apostrophe." },
    whats: { to: "what's", note: "what's = what is." },
    wheres: { to: "where's", note: "where's = where is." },
    thats: { to: "that's", note: "that's = that is." },
    u: { to: 'you', note: chat },
    r: { to: 'are', note: chat },
    ur: { to: 'your', note: chat },
    pls: { to: 'please', note: chat },
    plz: { to: 'please', note: chat },
    thx: { to: 'thanks', note: chat },
    wanna: { to: 'want to', note: '"wanna" is spoken English; write "want to".' },
  },
  patterns: [
    { find: 'can i has', replace: 'can I have', note: 'After "can", use the base form: can I have.' },
    { find: 'i has', replace: 'I have', note: 'I have, you have; only he, she and it take "has".' },
    { find: 'he have', replace: 'he has', note: 'He, she and it take "has".' },
    { find: 'she have', replace: 'she has', note: 'He, she and it take "has".' },
    { find: 'it have', replace: 'it has', note: 'He, she and it take "has".' },
    { find: 'i am agree', replace: 'I agree', note: '"Agree" is a verb: I agree (not I am agree).' },
    { find: 'i not *', replace: "I don't *", note: "Make a negative with don't: I don't understand." },
    { find: 'how i *', replace: 'how do I *', note: 'Questions need "do": How do I get there?' },
    { find: 'where i can', replace: 'where can I', note: 'In a question, the verb comes first: Where can I...?' },
    { find: 'what you name', replace: "what's your name", note: "What's your name? (your = belonging to you)." },
    { find: 'what is you name', replace: 'what is your name', note: 'your = belonging to you; you = the person.' },
    { find: 'what is cost', replace: 'what does it cost', note: 'Questions need "does": What does it cost?' },
    { find: 'how much it cost', replace: 'how much does it cost', note: 'Questions need "does": How much does it cost?' },
    { find: '^ you have', replace: 'do you have', question: true, note: 'Questions need "do": Do you have...?' },
    { find: '^ you sell', replace: 'do you sell', question: true, note: 'Questions need "do": Do you sell...?' },
    { find: 'want go', replace: 'want to go', note: 'want to + verb: I want to go.' },
    { find: 'i search', replace: "I'm looking for", note: 'In a shop you are "looking for" something; "search" is for something hidden.' },
    { find: 'more slow', replace: 'more slowly', note: 'How you speak: slowly (an adverb).' },
    { find: 'more cheap', replace: 'cheaper', note: 'Short adjectives add -er: cheaper, bigger.' },
    { find: 'when train', replace: 'when does the train', note: 'Questions need "does": When does the train leave?' },
    { find: 'to beach', replace: 'to the beach', note: 'Places like these take "the": the beach, the station.' },
    { find: 'to station', replace: 'to the station', note: 'Places like these take "the": the beach, the station.' },
  ],
};

const es = {
  vocab: `a al algo alguien allí aquí ahí amigo amiga ahora agua adiós ayuda ayudar ayudo ayer bien bueno buena buenos buenas baño barato barata
    barraquito billete bocadillo cada café calle cama caro cara carta cartera casa caliente cerca cerveza chocolate claro coche comer comprar compro
    compra con contigo cortado cosa costa cuesta cuál cuándo cuánto cuánta cómo dar de del decir derecha desayuno después día días dinero dónde dos
    dulce el él ella ellos en encima entonces es esa ese eso esta este esto está están estación estoy estás euro favor fin fuente gato gracias grande
    gusta gustaría hablar hace hacer hambre hasta hay hola hora hoy idea ida ir izquierda la las le leche lejos libre llamo llamas llama llevar llevo
    lo los luego mañana mar más me mesa mi mí mucho mucha muchas muchos muy nada necesito ni no noche nombre nos nosotros nuevo nunca o otra otro
    pagar pago pan para parada pasa pequeño perdón perdona pero perro plaza playa poco poder por porque porfa precio primero próximo pueblo puede
    puedes puedo pues que qué quería querer quiero quién rápido retraso salir sale salida se sed sí si siempre siento silla sillón sin sobre sofá
    solo son soy su sus también tarde tarjeta te té tenemos tener tengo tenéis tiene tienes tienda tiempo todo todos tomar trabajar trabajo tren tres
    tu tú un una uno unos usted vale vamos vaso venir ver verde azul rojo blanco negro vez viaje vino voy vuelta y ya yo zumo andén bastante
    bienvenido bonito cansado cansada comprendo entiendo cruasán dame cuenta servicio terraza lámpara armario mueble muebles dormir semana gente señor
    señora marina expreso capuchino tostada galleta postre menú efectivo cambio ok oye guay genial perfecto encantado sacar limpiar podría podemos
    sabe sabes sé mismo así acuerdo cosas favor ninguno algún alguna gusto gustan pido pides pone pones ponme quisiera tomas tomamos
    queremos quieres quiere vas va vamos van tenemos tienen hago haces hacemos puedo puedes pueden digo dices dice sé sabemos vengo vienes viene
    salgo sales llega llegan necesitas necesita compras compran pagas paga vivo vives vive hablo hablas habla como comes come bebo bebes bebe
    busco buscas busca miro miras mira llamo encanta gracias hermano hermana madre padre hijo hija niño niña hotel museo ciudad mundo ahora
    momento minuto rato aquí allá cerca lejos encima debajo dentro fuera mañana porfavor`,
  keepAccentless: ['esta', 'estas', 'este', 'estos', 'el', 'tu', 'mi', 'si', 'se', 'te', 'de', 'mas', 'solo', 'que', 'como', 'donde', 'cuando', 'cuanto', 'quien', 'cual', 'aun', 'ano', 'compro', 'pago', 'llego', 'hable', 'tomo', 'saco', 'llevo', 'ayudo'],
  fixes: {
    q: { to: 'que', note: chat },
    k: { to: 'que', note: chat },
    xq: { to: 'porque', note: chat },
    pq: { to: 'porque', note: chat },
    tb: { to: 'también', note: chat },
  },
  infinitives: true,
  yes: { from: 'si', to: 'sí', before: ['claro', 'gracias', 'vale', 'por', 'perfecto', 'senor', 'senora', 'eso', 'exacto', 'quiero', 'porfa'], note: 'sí (yes) has an accent; si without one means if.' },
  notImplicit: ['como'],
  queQuestionNext: ['tal', 'precio', 'hora', 'es', 'hay', 'tienes', 'teneis', 'tiene', 'quieres', 'puedo', 'anden', 'haces', 'pasa', 'cuesta', 'vale', 'tren', 'dia'],
  questionPrepositions: ['de', 'a', 'en', 'por', 'para', 'con', 'desde', 'hasta'],
  questionWords: { que: 'qué', como: 'cómo', donde: 'dónde', adonde: 'adónde', cuanto: 'cuánto', cuanta: 'cuánta', cuantos: 'cuántos', cuantas: 'cuántas', cuando: 'cuándo', quien: 'quién', quienes: 'quiénes', cual: 'cuál', cuales: 'cuáles' },
  questionNote: 'Spanish questions also open with ¿: ¿Cuánto cuesta?',
  questionAccentNote: 'Question words take an accent: qué, cómo, dónde, cuánto, cuándo.',
  genderNote: '{noun}: {the} {noun}, {a} {noun}.',
  genders: {
    cafe: ['café', 'm'], chocolate: ['chocolate', 'm'], cortado: ['cortado', 'm'], capuchino: ['capuchino', 'm'], cruasan: ['cruasán', 'm'],
    sofa: ['sofá', 'm'], billete: ['billete', 'm'], tren: ['tren', 'm'], bano: ['baño', 'm'], dinero: ['dinero', 'm'], anden: ['andén', 'm'],
    cama: ['cama', 'f'], mesa: ['mesa', 'f'], silla: ['silla', 'f'], lampara: ['lámpara', 'f'], playa: ['playa', 'f'], estacion: ['estación', 'f'],
    tienda: ['tienda', 'f'], plaza: ['plaza', 'f'], cartera: ['cartera', 'f'], tarjeta: ['tarjeta', 'f'], fuente: ['fuente', 'f'], leche: ['leche', 'f'],
  },
  patterns: [
    { find: 'puedes hacer para ti', replace: 'puedo hacer por ti', note: 'puedo = I can, puedes = you can. Hacer algo por alguien = do something for someone.' },
    { find: 'puedes hacer por ti', replace: 'puedo hacer por ti', note: 'puedo = I can, puedes = you can.' },
    { find: 'para ti por', replace: 'por ti para', note: 'por ti = for you (for your sake); para + verb = in order to.' },
    { find: 'por ~inf', replace: 'para ~inf', note: 'para + verb = in order to: para pagar, para comprar.' },
    { find: 'yo gusto', replace: 'me gusta', note: 'gustar works the other way round: me gusta = it pleases me.' },
    { find: 'yo gusta', replace: 'me gusta', note: 'gustar works the other way round: me gusta = it pleases me.' },
    { find: 'soy de acuerdo', replace: 'estoy de acuerdo', note: 'estar de acuerdo = to agree.' },
    { find: 'soy bien', replace: 'estoy bien', note: 'estar for how you are: estoy bien, estoy cansado.' },
    { find: 'soy cansado', replace: 'estoy cansado', note: 'estar for how you are: estoy bien, estoy cansado.' },
    { find: 'soy cansada', replace: 'estoy cansada', note: 'estar for how you are: estoy bien, estoy cansada.' },
    { find: 'estoy hambre', replace: 'tengo hambre', note: 'Hunger and thirst use tener: tengo hambre, tengo sed.' },
    { find: 'donde es', replace: 'dónde está', note: 'estar for where something is: ¿Dónde está?' },
    { find: 'donde esta', replace: 'dónde está', note: 'está (is) has an accent; esta without one means this.' },
    { find: 'donde estan', replace: 'dónde están', note: 'están (are) has an accent.' },
    { find: 'tal estas', replace: 'tal estás', note: 'estás (you are) has an accent; estas without one means these.' },
    { find: 'como estas', replace: 'cómo estás', note: 'estás (you are) has an accent; estas without one means these.' },
    { find: 'como esta', replace: 'cómo está', note: 'está (is) has an accent; esta without one means this.' },
    { find: 'mucho gracias', replace: 'muchas gracias', note: '"gracias" is feminine plural: muchas gracias.' },
    { find: 'muchos gracias', replace: 'muchas gracias', note: '"gracias" is feminine plural: muchas gracias.' },
    { find: 'buenos tardes', replace: 'buenas tardes', note: 'buenas tardes, buenas noches, but buenos días.' },
    { find: 'buenos noches', replace: 'buenas noches', note: 'buenas tardes, buenas noches, but buenos días.' },
    { find: 'buenas dias', replace: 'buenos días', note: 'buenas tardes, buenas noches, but buenos días.' },
    { find: 'como tu llamas', replace: 'cómo te llamas', note: 'llamarse: me llamo, te llamas (te, not tu).' },
    { find: 'como se llamas', replace: 'cómo te llamas', note: 'llamarse: me llamo, te llamas, se llama.' },
    { find: 'a el', replace: 'al', note: 'a + el = al.' },
    { find: 'de el', replace: 'del', note: 'de + el = del.' },
  ],
};

for (const [lang, correct] of Object.entries({ en, es })) {
  correct.vocab = correct.vocab.replace(/\s+/g, ' ').trim();
  const file = new URL(`../data/${lang}.json`, import.meta.url);
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  data.correct = correct;
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
  console.log(`${lang}: ${correct.vocab.split(' ').length} words, ${correct.patterns.length} patterns`);
}
