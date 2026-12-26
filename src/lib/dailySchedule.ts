/** 2026-01-01 is expedition #1. Numbers keep counting up; they never restart in a new year. */
const EPOCH_UTC = Date.UTC(2026, 0, 1);
const DAY_MS = 86_400_000;

/**
 * The daily schedule, in eras. Each era has a fixed roster, so adding species
 * to the catalogue changes no day of any era that already exists.
 *
 * TO ADD SPECIES TO THE DAILY: append an era whose `fromDay` is in the future
 * and lists the new roster. Never edit an existing era: past days would change
 * and players' saved results would stop matching.
 */
export const DAILY_ERAS: ReadonlyArray<{ fromDay: number; roster: readonly string[] }> = [
  {
    fromDay: 1,
    // prettier-ignore
    roster: [
      "african-bush-elephant", "american-bison", "andean-condor", "apollo-butterfly", "atlantic-bluefin-tuna",
      "atlantic-puffin", "axolotl", "aye-aye", "bald-eagle", "bearded-vulture",
      "bengal-tiger", "blue-whale", "bornean-orangutan", "california-condor", "capybara",
      "cheetah", "chimpanzee", "chinese-giant-salamander", "darwins-frog", "dugong",
      "electric-eel", "emperor-penguin", "ethiopian-wolf", "european-bison", "european-eel",
      "fire-salamander", "fossa", "galapagos-giant-tortoise", "giant-anteater", "giant-oceanic-manta-ray",
      "giant-panda", "gila-monster", "golden-poison-frog", "gray-wolf", "great-white-shark",
      "greater-flamingo", "green-anaconda", "green-sea-turtle", "greenland-shark", "harpy-eagle",
      "hellbender", "hoatzin", "iberian-lynx", "jaguar", "kakapo",
      "kea", "king-cobra", "king-penguin", "koala", "komodo-dragon",
      "leatherback-sea-turtle", "magnificent-frigatebird", "maned-wolf", "marine-iguana", "monarch-butterfly",
      "mountain-gorilla", "musk-ox", "narwhal", "nile-crocodile", "north-island-brown-kiwi",
      "ocean-sunfish", "okapi", "olm", "panamanian-golden-frog", "panther-chameleon",
      "peregrine-falcon", "periodical-cicada", "platypus", "polar-bear", "quokka",
      "red-eyed-tree-frog", "red-kangaroo", "red-panda", "resplendent-quetzal", "richmond-birdwing",
      "ring-tailed-lemur", "rosalia-longicorn", "rusty-patched-bumblebee", "saiga-antelope", "saltwater-crocodile",
      "scarlet-macaw", "sea-otter", "secretary-bird", "shoebill", "sloth-bear",
      "snow-leopard", "snowy-owl", "southern-cassowary", "spectacled-bear", "sunda-pangolin",
      "superb-lyrebird", "tasmanian-devil", "thorny-devil", "toco-toucan", "tuatara",
      "walrus", "wandering-albatross", "western-capercaillie", "whale-shark", "wild-yak",
    ],
  },
];

/** Local (not UTC) calendar date as "YYYY-MM-DD": the puzzle changes at the player's own midnight. */
export function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function dayNumberFor(dateKey: string): number {
  const [y, m, d] = dateKey.split("-").map(Number);
  return Math.max(1, Math.round((Date.UTC(y, m - 1, d) - EPOCH_UTC) / DAY_MS) + 1);
}

/** Small deterministic PRNG (mulberry32): same seed, same sequence. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seededShuffle(length: number, seed: number): number[] {
  const rand = mulberry32(seed);
  const order = Array.from({ length }, (_, i) => i);
  for (let i = order.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

/** Every species of an era appears once per cycle, in an order seeded by the cycle number. */
export function dailySpeciesId(dayNumber: number, eras = DAILY_ERAS): string {
  const era = [...eras].reverse().find((e) => e.fromDay <= dayNumber) ?? eras[0];
  const offset = Math.max(0, dayNumber - era.fromDay);
  const cycle = Math.floor(offset / era.roster.length);
  return era.roster[seededShuffle(era.roster.length, cycle)[offset % era.roster.length]];
}

export function msToLocalMidnight(from: Date): number {
  return new Date(from.getFullYear(), from.getMonth(), from.getDate() + 1).getTime() - from.getTime();
}
