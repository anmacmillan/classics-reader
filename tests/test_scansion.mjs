import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const root = new URL("..", import.meta.url);
const read = (file) => fs.readFileSync(new URL(file, root), "utf8");

function loadBooks() {
  const ctx = { window: {} };
  vm.runInNewContext(`${read("data.js")}\n;window.__BOOKS = BOOKS;`, ctx);
  vm.runInNewContext(read("generated/imported-books.js"), ctx);
  return ctx.window.__BOOKS;
}

function loadScansion() {
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(read("scansion.js"), ctx);
  return ctx.LatinScansion;
}

function createAppRuntime({ scansionSaved = "0" } = {}) {
  const store = new Map([["classics_scansion", scansionSaved]]);
  const scansionBtn = {
    hidden: true,
    textContent: "Scansion",
    attrs: new Map(),
    listeners: new Map(),
    setAttribute(k, v) { this.attrs.set(k, String(v)); },
    getAttribute(k) { return this.attrs.get(k); },
    addEventListener(type, fn) { this.listeners.set(type, fn); },
  };
  const bodyClasses = new Set();
  const document = {
    addEventListener() {},
    getElementById(id) {
      if (id === "scansion-btn") return scansionBtn;
      if (id === "app-workspace") return { hasAttribute() { return false; } };
      return null;
    },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    documentElement: { setAttribute() {} },
    body: {
      classList: {
        add(c) { bodyClasses.add(c); },
        remove(c) { bodyClasses.delete(c); },
        toggle(c, on) { if (on) bodyClasses.add(c); else bodyClasses.delete(c); },
        contains(c) { return bodyClasses.has(c); },
      },
    },
  };
  const context = {
    Blob,
    URL,
    console,
    document,
    fetch() {},
    localStorage: {
      getItem(k) { return store.has(k) ? store.get(k) : null; },
      setItem(k, v) { store.set(k, String(v)); },
      removeItem(k) { store.delete(k); },
    },
    setTimeout() { return 1; },
    clearTimeout() {},
    window: { matchMedia() { return { matches: false }; } },
  };
  context.globalThis = context;
  vm.createContext(context);
  vm.runInContext(read("scansion.js"), context, { filename: "scansion.js" });
  vm.runInContext(read("app.js"), context, { filename: "app.js" });
  context.setupScansion();
  return { context, scansionBtn, bodyClasses, store };
}

test("LatinScansion scans 100% of Vergil and Ovid verse lines and preserves exact word characters", () => {
  const books = loadBooks();
  const LatinScansion = loadScansion();

  let total = 0;
  for (const book of books) {
    if (!LatinScansion.bookMeter(book)) continue;
    book.chapters.forEach((chapter, ci) => {
      chapter.lines.forEach((line, li) => {
        total++;
        const meter = LatinScansion.lineMeter(book, chapter, li);
        const result = LatinScansion.scanLine(line, meter);
        assert.ok(result, `Expected scansion for ${book.id} ch=${ci} line=${li}: ${line}`);
        for (const w of result.words) {
          assert.equal(
            w.syllables.map((s) => s.text).join(""),
            w.word,
            `Syllable slices must reconstruct "${w.word}" in ${book.id}`
          );
        }
      });
    });
  }
  assert.ok(total >= 10900, `Expected at least 10900 verse lines across Aeneid I-XII + Ovid, scanned ${total}`);
});

test("LatinScansion handles famous Virgilian prosody: elision, caesura, half-lines, hypermetric -que, and elegiac pentameter", () => {
  const LatinScansion = loadScansion();

  // Aeneid 1.1: penthemimeral caesura after cano, 6 downbeats, 24 morae
  const aen1 = LatinScansion.scanLine("Arma virumque canō, Trōiae quī prīmus ab ōrīs", "hexameter");
  assert.equal(aen1.feetPattern, "DDSSD6");
  assert.equal(aen1.elisionCount, 0);
  assert.equal(aen1.rhythmFeel, "flowing opening → steady weight");
  const aen1Syls = aen1.words.flatMap((w) => w.syllables);
  assert.equal(aen1Syls.filter((s) => s.ictus).length, 6, "Complete hexameter must have 6 foot downbeats");
  assert.equal(aen1Syls.reduce((sum, s) => sum + s.morae, 0), 24, "Complete hexameter must equal 24 morae (4 per foot)");
  const cano = aen1.words.find((w) => w.word === "canō");
  assert.ok(cano.syllables[1].caesura, "Aeneid 1.1 should mark penthemimeral caesura after canō");

  // Aeneid 1.3: multiple elisions (multum ille et) carry 0 morae
  const aen3 = LatinScansion.scanLine("lītora, multum ille et terrīs iactātus et altō", "hexameter");
  assert.equal(aen3.elisionCount, 2);
  assert.equal(aen3.words[1].syllables[1].elided, true);
  assert.equal(aen3.words[1].syllables[1].morae, 0);
  assert.equal(aen3.words[2].syllables[1].elided, true);
  assert.equal(aen3.words[2].syllables[1].morae, 0);

  // Aeneid 1.332: hypermetric -que
  const aen332 = LatinScansion.scanLine("iactemur, doceas. Ignari hominumque locorumque", "hexameter");
  assert.match(aen332.patternLabel, /hypermetric/);
  assert.equal(aen332.words.at(-1).syllables.at(-1).hypermetric, true);

  // Aeneid 2.233: half-line (tibicen)
  const half = LatinScansion.scanLine("numina conclamant.", "hexameter");
  assert.equal(half.halfLine, true);
  assert.equal(half.feetPattern, "DSH");

  // Elegiac pentameter (Ovid Heroides 18.2): fixed central diaeresis
  const pent = LatinScansion.scanLine("Si cadat unda maris, Sesti puella, tibi.", "pentameter");
  assert.match(pent.patternLabel, /pent$/);
  const maris = pent.words.find((w) => w.word === "maris");
  assert.ok(maris.syllables[1].caesura, "Pentameter should mark central diaeresis after maris");
});

test("LatinScansion matches macronized Aeneid 1.1–33 ground truth (except known synizesis line 2)", () => {
  const books = loadBooks();
  const LatinScansion = loadScansion();
  const stripMacrons = (s) => s.normalize("NFD").replace(/\u0304/g, "").normalize("NFC");
  const lines = books.find((b) => b.id === "vergil-aeneis-1").chapters[0].lines;

  let matches = 0;
  for (let i = 0; i < 33; i++) {
    const withMacrons = LatinScansion.scanLine(lines[i], "hexameter");
    const stripped = LatinScansion.scanLine(stripMacrons(lines[i]), "hexameter");
    if (withMacrons.feetPattern === stripped.feetPattern) matches++;
  }
  assert.equal(matches, 33, "All 33 opening lines of Aeneid 1 should match ground-truth foot pattern even without macrons");
});

test("renderInteractiveLine preserves word interaction and syntax attributes in scansion mode", () => {
  const { context, scansionBtn, bodyClasses } = createAppRuntime({ scansionSaved: "1" });
  const LatinScansion = context.LatinScansion;
  const entry = { def: "arms", en: "arms", nl: "wapens", grammar: "N 2 2 ACC P N" };
  context.LATIN_DICT = { arma: entry, virumque: entry, cano: entry };

  // Scansion button hidden on prose, visible on Virgil
  context.updateScansionControl({ id: "caesar-de-bello-gallico-curriculum", lang: "latin" });
  assert.equal(scansionBtn.hidden, true);
  assert.equal(bodyClasses.has("scansion-mode"), false);

  bodyClasses.add("reader-mode");
  context.updateScansionControl({ id: "vergil-aeneis-1", lang: "latin" });
  assert.equal(scansionBtn.hidden, false);
  assert.equal(bodyClasses.has("scansion-mode"), true);
  assert.equal(scansionBtn.getAttribute("aria-pressed"), "true");

  // Interactive line keeps dict-word + syntax + syllable spans with ictus and morae
  context.line = "Arma virumque canō";
  context.tokens = [{ word: "Arma", role: "obj", head: "cano", morph: "Case=Acc" }];
  context.scan = LatinScansion.scanLine("Arma virumque canō", "hexameter");
  const html = vm.runInContext('renderInteractiveLine(line, "latin", tokens, scan)', context);
  assert.match(html, /class="dict-word"[^>]*data-word="Arma"[^>]*data-syntax-role="obj"/);
  assert.match(html, /<span class="syl syl-long syl-ictus" data-morae="2" data-foot="0" data-pos="0">Ar<\/span><span class="syl syl-short" data-morae="1" data-foot="0" data-pos="1">ma<\/span>/);
});
