// Tannie Bets, who flies the aeroplane and knows the coast. Every fact she gives is from research/places.json or research/wildlife.json.
import { ll } from './geo.js';
import { angleDelta } from './shared.js';
import { byId } from './subjects.js';
// [name shown on the map and in the sky, latitude, longitude, line outbound, line homebound]; null: she keeps quiet
export const PLACES = [
  ['Stellenbosch Airfield', -33.9806, 18.8219, null, 'There is the runway. Seven hundred and sixty metres long and sixteen wide. Plenty, if you mean it.'],
  ['Strand', -34.118, 18.827, 'False Bay. The Strand just means the beach. The sun is still coming over the mountains behind us, so give your eyes a minute.', null],
  ['Strand jetty', -34.1189, 18.8273, 'That broken line in the water was the old jetty. Built in 1934. The City took most of it down a few years ago.', null],
  ['Gordon\'s Bay', -34.1655, 18.858, 'See the white anchor on the mountain? Everybody thinks GB is for Gordon\'s Bay. It is for the General Botha, the training college. Cadets packed those stones in 1949.', null],
  ['Clarence Drive', -34.2235, 18.837, 'Clarence Drive. Italian prisoners of war finished this road, and I still think it is the prettiest one in the country.', 'And there is the road again, with the sun on it now. This is the side to photograph it from.'],
  ['Kogel Bay', -34.236, 18.855, 'Kogel Bay. Look behind the breakers, there will be surfers. There are always surfers.', null],
  ['Rooiels', -34.300, 18.812, 'Rooiels. It is named after the red alder. The birders come here for one small bird, the rockjumper, and go home happy.', null],
  ['Pringle Bay', -34.349, 18.822, null, 'Pringle Bay. My sister lives there. She will be on the stoep with her coffee, pretending not to listen for us.'],
  ['Cape Hangklip', -34.3865, 18.829, 'Hangklip, the hanging rock. Runaway slaves hid in the caves up there. This corner is where False Bay ends and the big water starts.', 'The Hangklip light. They poured that whole tower in one go, seven days without stopping. 1960.'],
  ['Stony Point', -34.3738, 18.8938, 'Stony Point. That smell is penguins. There are not many left, so be kind to them, they have had a hard few years.', 'Stony Point again. Before the penguins it was a whaling station. I prefer the new management.'],
  ['Betty\'s Bay', -34.360, 18.92, null, null],
  ['Kleinmond', -34.342, 19.03, 'Kleinmond. The little mouth. The river comes down brown as rooibos from the fynbos.', null],
  ['Bot River lagoon', -34.352, 19.10, 'Look inland now, over my side. The lagoon. There is a herd of wild horses here, more than a hundred years, and nobody knows where they came from.', null],
  ['Hawston', -34.392, 19.122, null, null],
  ['Onrus', -34.420, 19.178, 'Onrus. It means restless. Listen to that sea and you will know why.', null],
  ['Hermanus', -34.4215, 19.2436, 'Hermanus. In winter there are so many whales here that they have a man with a kelp horn to tell you where to look. At Christmas you are on your own.', 'The Old Harbour, there under the cliffs. It has been a museum since 1972. Zoom in on the little boats.'],
  ['Grotto Beach', -34.41, 19.30, 'Grotto. Here the sand starts, and it does not stop until De Kelders.', null],
  ['Walker Bay', -34.49, 19.357, 'Die Plaat. Sand as far as you can see, and nobody on it. If something big swims close in along here, you will see it as a shadow first.', 'The southern rights should be far down south by now. But every year one mother is late. Keep an eye on the pale water.'],
  ['De Kelders', -34.555, 19.355, 'De Kelders, the cellars. People have been sheltering in the caves under those cliffs for more than sixty thousand years.', null],
  ['Gansbaai', -34.583, 19.342, 'Gansbaai harbour. If the boats are going out, the gulls will tell you.', null],
  ['Danger Point', -34.6305, 19.2965, 'Danger Point. The Birkenhead struck a rock just out there in 1852. The soldiers stood in their ranks on deck so that the women and children could get to the boats.', 'That patch of white water is the Birkenhead rock. I always waggle the wings here. You will forgive me.'],
  ['Dyer Island', -34.6835, 19.4164, 'Dyer Island on your right, and the lower rock behind it is Geyser. Sixty thousand seals. On a still day you smell it before you see it.', 'Geyser Rock, right side. The channel in between was the great white capital of the world, until two orcas moved in and the sharks moved out.'],
  ['Pearly Beach', -34.664, 19.50, 'Pearly Beach. From here on the coast gets lonely. I like it lonely.', null],
  ['Quoin Point', -34.783, 19.64, 'Quoin Point. Ships have been finding this place by accident for centuries.', null],
  ['Brandfontein', -34.7649, 19.8723, 'Nothing here but dunes, stubble and blue cranes. Look inland for pale grey birds that walk as if they own the farm.', 'I had a strange thing here once, in weather like this. A ship where the radar said no ship. Never mind. Eat a rusk.'],
  ['The Meisho Maru', -34.8285, 19.984, 'There, on the rocks. The Meisho Maru. A Japanese trawler, 1982. All seventeen men walked home. Every winter there is a little less of her.', 'Last look at the old trawler. The bow is all that is left.'],
  ['Cape Agulhas', -34.8292, 20.0093, 'This is it. The bottom of Africa. Two oceans, and the light was first lit in 1849. In the beginning they burned the fat from sheep tails.', 'That round thing on the shore is the map of Africa they built at the very tip. You can walk from Cairo to here in half a minute.'],
  ['Struisbaai', -34.798, 20.058, 'Struisbaai harbour. The little wooden boats are chukkies. And there is a stingray here called Parrie who knows more people than I do.', null],
  ['De Mond', -34.716, 20.116, 'De Mond. Look at those colours. I have flown over this river mouth a thousand times and it has never once looked the same.', null],
  ['Waenhuiskrans', -34.678, 20.238, null, 'In that cliff is the cave, Waenhuiskrans. Big enough to turn an ox-wagon in, the old people say. You can only get in at low tide.'],
  ['Arniston', -34.665, 20.234, 'Arniston. The white houses are Kassiesbaai. Fishermen\'s cottages, some of them two hundred years old. This is as far as we go. I will take us round over the dunes.', null],
];
// What lies on her side, for when the photographer's own window has nothing but water: [latitude, longitude, leg, line]
const HERS = [
  [-34.0385, 18.8694, 0, 'My side, the Helderberg. It means clear mountain, and this morning it is.'],
  [-34.1874, 18.8529, 0, 'Behind that ridge on my side lies the Steenbras Dam. Cape Town has been drinking from it since 1921.'],
  [-34.3425, 18.8288, 0, 'Pringle Bay on my side, named after an admiral. He would not know it now.'],
  [-34.3454, 18.9331, 0, 'My side, two kloofs with the botanical garden in between. The red disas flower up there now, next to the waterfalls.'],
  [-34.3375, 18.9927, 0, 'The Palmiet, over on my side. Black tea with white sand round it.'],
  [-34.4183, 19.3423, 0, 'On my side you would see the Klein River lagoon. More than eight kilometres of it, all the way down from Stanford.'],
  [-34.6025, 19.4177, 0, 'Little lagoon on my side, Uilenkraal. Thousands of terns come in to sleep there in summer.'],
  [-34.7542, 19.6136, 0, 'Buffeljags on my side. A few roofs, a few boats, abalone. That is the whole town.'],
  [-34.7187, 19.9836, 0, 'That big shallow water on my side is Soetendalsvlei. Named after a Dutch ship that was wrecked here in 1673.'],
  [-34.700, 20.10, 1, 'Nothing on my side but water. The next land is ice.'],
  [-34.735, 19.70, 1, 'My side is open sea. You take the coast, and I will watch for spouts.'],
  [-34.36, 18.99, 1, 'Only swell on my side. It has come a long way to get here.'],
];
const CLOCK = ['twelve', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven'];
export function createPilot({ flight, ui, sound, cockpit, items, game }) {
  const spots = []; for (const [name, lat, lon, out, back] of PLACES) { const { x, z } = ll(lat, lon), a = flight.nearest(x, z, 0, flight.TURN), b = flight.nearest(x, z, flight.TURN + 1000, flight.LEN); spots.push({ name, x, z, line: out, s: a.s, d: a.d, leg: 0 }, { name, x, z, line: back, s: b.s, d: b.d, leg: 1 }); } spots.sort((a, b) => a.s - b.s);
  const hers = HERS.map(([lat, lon, leg, line]) => { const { x, z } = ll(lat, lon); return { line, s: flight.nearest(x, z, leg ? flight.TURN + 1000 : 0, leg ? flight.LEN : flight.TURN).s }; });
  const dull = () => !items.some(it => byId[it.id] && it.dist < 1500 && (it.visible ?? 1) > .2 && where(it.center).h > 0 && where(it.center).h < 6); // nothing in the photographer's own window
  let mySide = 0, queue = [], busy = 0, quiet = 0, last = 0, place = ''; const called = new Map(), heard = game.heard;
  const say = (text, { urgent = false, key, hold } = {}) => { if (key) { if (heard[key]) return; heard[key] = 1; } if (hold) text = { text, hold }; if (urgent) { queue = [text]; busy = Math.min(busy, .25); } else if (queue.length < 2) queue.push(text); };
  function talk(q) { const text = q.text || q, sec = q.hold || 2.4 + text.length * .052; busy = sec + .9; quiet = 0; ui.say(text, sec); sound.radio?.(sec); cockpit?.speak?.(sec); }
  const where = c => { const dx = c.x - flight.pos.x, dz = c.z - flight.pos.z, a = -angleDelta(flight.heading, Math.atan2(-dx, -dz)), h = Math.round(((a + Math.PI * 2) % (Math.PI * 2)) / (Math.PI / 6)) % 12; return { h, d: Math.hypot(dx, dz) }; };
  const COLD = { brydes_whale: 'Whale!', humpback_whale: 'Whale! A humpback.', southern_right_whale: 'No. It cannot be. A southern right, with a calf!', common_dolphin: 'Dolphins! Hundreds of them.', humpback_dolphin: 'Small group of dolphins, close in by the breakers.', great_white_shark: 'Big shadow in the shallows. That is no bronzie.', bronze_whaler: 'Sharks, over the sand. Bronze whalers.', ocean_sunfish: 'Something flat and silver on the surface. A sunfish!', short_tail_stingray: 'Stingray, over the white sand.', cape_fur_seal: 'Seals.', african_penguin: 'Penguins.', botriver_horse: 'The horses! At the water.', chacma_baboon: 'Baboons on the rocks.', cape_gannet: 'Gannets diving! That means fish.', cape_cormorant: 'Cormorants, a whole string of them, low.', african_oystercatcher: 'Two black birds with red bills. Oystercatchers.', great_white_pelican: 'Pelicans! At our height.', greater_flamingo: 'Flamingos in the shallows.', blue_crane: 'Blue cranes, in the stubble.', surfer: 'Surfers.', beach_morning: 'People on the beach. They always wave.', fishing_boat: 'Fishing boat.', passing_boat: 'A boat.' };
  function lookout() { // calls what is close, not yet in the notebook, and in sight
    let best = null, bw = 0; for (const it of items) { const s = byId[it.id]; if (!s || !COLD[it.id] || (it.visible ?? 1) < .2 || !(it.dist < 1500)) continue; const n = called.get(it) || -1e9; if (game.time - n < 240) continue; const p = game.photos[it.id], w = (p ? .25 : 1) * (it.special ? 1.6 : 1) * (.5 + s.level * .3) * (1 - it.dist / 1800); if (w > bw && !(p && p.stars > 3)) { bw = w; best = it; } }
    if (!best || bw < .12) return; const k = where(best.center); if (k.h === 6) return; called.set(best, game.time); for (const o of items) if (o.id === best.id && o.center.distanceTo(best.center) < 2500) called.set(o, game.time); const m = Math.max(100, Math.round(k.d / 100) * 100); talk(`${best.call || COLD[best.id]} ${CLOCK[k.h][0].toUpperCase() + CLOCK[k.h].slice(1)} o'clock, ${m >= 1000 ? 'about a kilometre' : m + ' metres'}.${k.h > 6 && k.h < 12 ? mySide++ % 3 ? ' My side.' : ' My side. Shoot past me, or let me circle and you have it in your own window.' : ''}`); game.spotted = best;
  }
  return {
    say, spots, where, get place() { return place; },
    hint() { const left = Object.values(byId).filter(s => s.kind !== 'secret' && s.kind !== 'extra' && !game.photos[s.id]); if (!left.length) return talk('The notebook is full. Now we fly for pleasure.'); const s = left.map(s => { const near = items.filter(i => i.id === s.id).map(i => { const n = flight.nearest(i.center.x, i.center.z, flight.s, flight.LEN); return n.d < 3500 ? n.s - flight.s : 1e9; }); return [s, Math.min(1e9, ...near)]; }).sort((a, b) => a[1] - b[1])[0]; talk(s[1] < 1e8 ? `Still missing: ${s[0].name.replace(/^The /, 'the ')}. Try ${s[0].where}. ${s[1] < 3000 ? 'We are nearly there.' : `About ${Math.round(s[1] / 1000)} kilometres from here.`}` : s[0].kind === 'places' ? `We have passed ${s[0].name.replace(/^The /, 'the ')} for today. There is always another flight.` : `That was the last chance today for this one: ${s[0].name}. There is always another flight.`); },
    update(dt) {
      busy -= dt; quiet += dt; const s = flight.s; let near = null; for (const p of spots) if (Math.abs(p.s - s) < 1600 && (!near || Math.abs(p.s - s) < Math.abs(near.s - s))) near = p; if (near && near.name !== place) { place = near.name; if (flight.airborne) ui.place(place); } else if (!near) { let b = null; for (const p of spots) if (p.leg === (flight.outward ? 0 : 1) && (!b || Math.abs(p.s - s) < Math.abs(b.s - s))) b = p; if (b && Math.abs(b.s - s) > 4000 && b.name !== place) place = b.name; }
      for (const p of spots) if (p.line && s > p.s - (1300 + flight.speed * 3) && last <= p.s - (1300 + flight.speed * 3) && s - last < 5000) say(p.line, { key: p.leg + p.name }); last = s;
      if (busy > 0) return; if (queue.length) return talk(queue.shift()); if (game.mode === 'fly' && quiet > 3.5 && flight.airborne) lookout();
      if (busy <= 0 && game.mode === 'fly' && quiet > 5 && flight.airborne && !flight.orbit) for (const h of hers) if (s > h.s - 1200 && s < h.s + 2600 && !heard[h.line.slice(0, 24)] && dull()) { heard[h.line.slice(0, 24)] = 1; return talk(h.line); }
    },
    jumped() { last = flight.s; queue = []; busy = 0; ui.hush(); game.spotted = null; }, reset() { called.clear(); queue = []; busy = 0; last = flight.s; },
  };
}
