const LatinScansion = (() => {
  "use strict";

  const METER_BY_BOOK_ID = Object.freeze({
    "vergil-aeneis-1": "hexameter",
    "vergil-aeneis-curriculum": "hexameter",
    "ovid-met-1": "hexameter",
    "ovid-metamorphoses-curriculum": "hexameter",
    "ovid-hero-leander": "elegiac",
  });

  const MACRON_LONG = new Set("āēīōūȳĀĒĪŌŪȲ".split(""));
  const VOWEL_MAP = {
    "ā": "a", "ē": "e", "ī": "i", "ō": "o", "ū": "u", "ȳ": "y",
    "Ā": "a", "Ē": "e", "Ī": "i", "Ō": "o", "Ū": "u", "Ȳ": "y",
    "á": "a", "é": "e", "í": "i", "ó": "o", "ú": "u", "ý": "y",
    "ö": "o", "ë": "e", "ï": "i", "ä": "a", "ü": "u",
  };
  const IS_VOWEL_CHAR = (ch) => /[aeiouyāēīōūȳäëïöüáéíóúý]/i.test(ch);
  const MUTE_STOPS = new Set(["b", "c", "d", "f", "g", "p", "t"]);
  const LIQUIDS = new Set(["l", "r"]);
  const VOCALIC_INITIAL_I = /^(i[uū]l|i[oō]n|i[aā]p|i[aā]s|i[oō]l|i[oō]$|i[aā]mb|i[aā]sp|ili)/i;
  const COMPOUND_J_PREFIXES = /^(ab|ad|con|de|dis|e|ex|in|inter|ob|per|prae|pro|re|sub|super|trans)(i)[aeiouyāēīōūȳ]/i;
  const SYNIZESIS_STEMS = /(lavin|connub|conub|semian|semihom|dehinc|deerat|deer|deest|dees|aure|ferre|caerul|alveo|aenea|aerei|orphe|typhoe|eodem|eorum|eadem|fluv|ariet|abiet|pariet|genu|tenu|omn|precant|menesthe|balte|anteir)/i;

  const LEXICAL_WEIGHTS = {
    "a": 8, "e": 8, "de": 8, "pro": 8, "me": 8, "te": 8, "se": 8, "tu": 8,
    "qui": 8, "quae": 8, "quo": 8, "qua": 8, "ne": 4, "non": 8, "si": 8, "ni": 8,
    "o": 8, "hic": 4, "hac": 8, "hoc": 4, "do": 8, "da": 8, "das": 8, "sta": 8,
    "re": 8, "res": 8, "spe": 8, "spes": 8, "vi": 8, "vis": 8, "di": 8, "dis": 8,
    "nos": 8, "vos": 8, "his": 8, "has": 8, "hos": 8, "os": 4, "cor": -2,
    "et": -2, "in": -2, "ad": -2, "ab": -2, "ex": -2, "ut": -2, "per": -2, "sub": -2,
    "sed": -2, "nec": -2, "vel": -2, "at": -2, "ac": -2, "que": -8, "ve": -8,
    "ego": [-8, -6], "mihi": [-8, 0], "tibi": [-8, 0], "sibi": [-8, 0], "ubi": [-8, 0], "ibi": [-8, 0],
    "nisi": [-8, -6], "quasi": [-8, -6], "modo": [-8, -6], "cito": [-8, -6], "bene": [-8, -8], "male": [-8, -8],
    "ita": [-8, -8], "quia": [-8, -8], "enim": [-8, -2], "tamen": [-8, -2], "quidem": [-8, -2], "quoque": [-8, -8],
    "simul": [-8, -2], "prius": [-8, -4], "minus": [-8, -4], "magis": [-8, -4], "satis": [-8, -4], "nimis": [-8, -4],
    "super": [-8, -2], "apud": [-8, -2], "sine": [-8, -8], "itaque": [-8, -8, -8], "neque": [-8, -8], "atque": [4, -8],
    "namque": [4, -8], "undique": [4, -8, -8], "denique": [8, -8, -8],
    "olim": [8, -2], "iterum": [-8, -8, -2], "interim": [4, -8, -2],
    "interea": [4, -4, -8, 8], "praeterea": [8, -4, -8, 8], "propterea": [4, -4, -8, 8],
    "secum": [8, -2], "mecum": [8, -2], "tecum": [8, -2], "nobis": [8, 8], "vobis": [8, 8],
    "tota": [8, -4], "totus": [8, -4], "totum": [8, -2], "toti": [8, 8], "toto": [8, 8],
    "sola": [8, -4], "solus": [8, -4], "solum": [8, -2], "soli": [8, 8], "solo": [8, 8],
    "unus": [8, -4], "una": [8, -4], "unum": [8, -2], "uno": [8, 8], "uni": [8, 8],
    "alius": [-8, -8, -4], "alia": [-8, -8, -4], "alii": [-8, -8, 8], "alio": [-8, -8, 8],
    "deus": [-8, -4], "dei": [-8, 8], "deo": [-8, 8], "deum": [-8, -2], "dea": [-8, -6], "deae": [-8, 8],
    "meus": [-8, -4], "mea": [-8, -4], "meum": [-8, -2], "meo": [-8, 8], "mei": [-8, 8],
    "tuus": [-8, -4], "tua": [-8, -4], "tuum": [-8, -2], "tuo": [-8, 8], "tui": [-8, 8],
    "suus": [-8, -4], "sua": [-8, -4], "suum": [-8, -2], "suo": [-8, 8], "sui": [-8, 8],
    "mari": [-8, 8], "mare": [-8, -8], "aqua": [-8, -6], "aquae": [-8, 8], "aquas": [-8, 8],
    "caput": [-8, -2], "pater": [-8, -2], "patris": [-4, -4], "mater": [8, -2], "frater": [8, -2],
    "regina": [8, 8, -4], "regis": [8, -4], "regem": [8, -2], "regi": [8, 8], "reges": [8, 8],
    "divum": [8, -2], "divom": [8, -2], "divos": [8, 8], "divis": [8, 8], "diva": [8, -4],
    "homines": [-8, -8, 8], "hominum": [-8, -8, -2], "hominis": [-8, -8, -4], "homini": [-8, -8, 8],
    "anima": [-8, -8, -4], "animum": [-8, -8, -2], "animus": [-8, -8, -4], "animi": [-8, -8, 8], "animis": [-8, -8, 8],
    "oculos": [-8, -8, 8], "oculis": [-8, -8, 8], "oculi": [-8, -8, 8],
    "populus": [-8, -8, -4], "populi": [-8, -8, 8], "populo": [-8, -8, 8], "populos": [-8, -8, 8],
    "iuvenes": [-8, -8, 8], "iuvenis": [-8, -8, -4], "iuvenum": [-8, -8, -2],
    "subito": [-8, -8, 8], "rapidi": [-8, -8, 8], "rapidus": [-8, -8, -4], "rapidum": [-8, -8, -2],
    "labor": [-6, 4], "furore": [-8, 8, -8], "furor": [-8, -2], "dolor": [-8, -2], "amor": [-8, -2], "timor": [-8, -2],
    "amoris": [-8, 8, -4], "doloris": [-8, 8, -4], "laboris": [-8, 8, -4],
    "nubes": [8, 8], "nubibus": [8, -8, -4], "sedibus": [8, -8, -4], "sedes": [8, 8],
    "iter": [-8, -2], "genus": [-8, -4], "latus": [-6, -4], "litus": [8, -4], "litora": [8, -8, -8],
    "pecus": [-8, -4], "nemus": [-8, -4], "scelus": [-8, -4], "decus": [-8, -4],
    "manus": [-8, -4], "manu": [-8, 8], "manibus": [-8, -8, -4], "domus": [-8, -4], "domo": [-8, 8],
    "fides": [-8, 8], "fide": [-8, 8], "dies": [-6, 8], "diem": [-6, -2], "die": [-6, 8],
    "nihil": [-8, -2], "procul": [-8, -2], "semel": [-8, -2], "conclamant": [4, 8, 4],
    "italiam": [8, -8, -8, -4], "italia": [8, -8, -8, -4], "italiae": [8, -8, -8, 8], "italis": [8, -8, 8],
    "laviniaque": [8, 8, -8, -8, -8], "lavinia": [8, 8, -8, -8], "lavini": [8, 8, 8],
    "karthago": [8, 8, 8], "karthaginis": [8, 8, -8, -4],
    "iuno": [8, 8], "iunonis": [8, 8, -4], "venus": [-8, -4], "veneris": [-8, -8, -4],
    "dido": [8, 8], "didonis": [8, 8, -4], "anchises": [8, 8, 8], "anchisae": [8, 8, 8],
    "romam": [8, -2], "roma": [8, -4], "romae": [8, 8], "romanus": [8, 8, -4], "romana": [8, 8, -4], "romanam": [8, 8, -2],
    "libyae": [-8, -8, 8], "libyam": [-8, -8, -2], "tyria": [-8, -8, -4], "tyrios": [-8, -8, 8], "tyriis": [-8, -8, 8],
  };

  function bookMeter(book) {
    if (!book || book.lang !== "latin") return null;
    if (book.meter) return book.meter;
    if (METER_BY_BOOK_ID[book.id]) return METER_BY_BOOK_ID[book.id];
    if (/^vergil-aeneis-\d+$/.test(String(book.id || ""))) return "hexameter";
    return null;
  }

  function lineMeter(book, chapter, lineIndex) {
    const meter = bookMeter(book);
    if (!meter) return null;
    if (meter === "elegiac") {
      const startLine = Number.isInteger(chapter?.startLine) ? chapter.startLine : 1;
      return (startLine + lineIndex) % 2 === 1 ? "hexameter" : "pentameter";
    }
    return meter;
  }

  function baseChar(ch) {
    const low = ch.toLowerCase();
    return VOWEL_MAP[low] || low;
  }

  function decodeHtmlEntities(s) {
    const cp1252 = { 145: "‘", 146: "’", 147: "“", 148: "”", 150: "–", 151: "—" };
    return String(s || "")
      .replace(/&#(\d+);/g, (_, num) => cp1252[Number(num)] || String.fromCharCode(Number(num)))
      .replace(/&mdash;/g, "—")
      .replace(/&ndash;/g, "–")
      .replace(/&rsquo;/g, "’")
      .replace(/&lsquo;/g, "‘")
      .replace(/&rdquo;/g, "”")
      .replace(/&ldquo;/g, "“");
  }

  function tokenizeLine(line) {
    const cleaned = decodeHtmlEntities(line).replace(/[\[\]]/g, "");
    const parts = cleaned.split(/(\s+|—|–)/);
    const words = [];
    for (const part of parts) {
      if (!part || /^(\s+|—|–)+$/.test(part)) continue;
      const match = part.match(/^([^A-Za-zÀ-ÿāēīōūȳĀĒĪŌŪȲ]*)([A-Za-zÀ-ÿāēīōūȳĀĒĪŌŪȲ]+(?:['’][A-Za-zÀ-ÿāēīōūȳĀĒĪŌŪȲ]+)*)([^A-Za-zÀ-ÿāēīōūȳĀĒĪŌŪȲ]*)$/);
      if (!match) continue;
      words.push({ before: match[1], word: match[2], after: match[3] });
    }
    return words;
  }

  function analyzeWord(word, { synizesis = false, diaereticAer = false } = {}) {
    const chars = [...word];
    const lower = chars.map(baseChar);
    const wordBase = lower.join("");
    const n = lower.length;
    const isCons = new Array(n).fill(false);

    for (let i = 0; i < n; i++) {
      const ch = lower[i];
      if (!IS_VOWEL_CHAR(chars[i])) {
        isCons[i] = true;
        continue;
      }
      if (ch === "u") {
        const prev = i > 0 ? lower[i - 1] : "";
        const next = i + 1 < n ? lower[i + 1] : "";
        if (prev === "q" && IS_VOWEL_CHAR(next)) {
          isCons[i] = true;
        } else if (prev === "g" && i >= 2 && (lower[i - 2] === "n" || lower[i - 2] === "r") && IS_VOWEL_CHAR(next)) {
          isCons[i] = true; // ngu + vowel (sanguis, angues) and rgu + vowel (urguet, suburguet)
        } else if (prev === "s" && IS_VOWEL_CHAR(next) && /^(suad|suas|suav|suet|suesc|mansuet)/i.test(wordBase.slice(Math.max(0, i - 1)))) {
          isCons[i] = true;
        } else if (synizesis && i > 0 && isCons[i - 1] && i + 1 < n && IS_VOWEL_CHAR(chars[i + 1]) && /^(genu|tenu)/i.test(wordBase)) {
          isCons[i] = true;
        }
      } else if (ch === "i") {
        const nextIsV = i + 1 < n && IS_VOWEL_CHAR(chars[i + 1]);
        const prevIsV = i > 0 && !isCons[i - 1] && IS_VOWEL_CHAR(chars[i - 1]);
        if (i === 0 && nextIsV && !VOCALIC_INITIAL_I.test(wordBase)) {
          isCons[i] = true;
        } else if (nextIsV) {
          const m = wordBase.match(COMPOUND_J_PREFIXES);
          if (m && m[1].length === i) isCons[i] = true;
          else if (/^(bi|quadri|tri)iug/i.test(wordBase) && lower.slice(i, i + 3).join("") === "iug") isCons[i] = true;
          else if (/^traiect/i.test(wordBase) && i === 3) isCons[i] = true;
        }
        if (!isCons[i] && prevIsV && nextIsV && chars[i] !== "ï") {
          if (/^(mai|troi|cui|eiu|hui|aio|pei|iei|grai|thyi|aiax|aiac|harpyi|catei|tarpei)/i.test(wordBase)) {
            isCons[i] = true;
          }
        }
        if (synizesis && !isCons[i] && nextIsV && i > 0 && isCons[i - 1]) {
          if (/^(lavin|connub|conub|fluv|ariet|abiet|omn|genu|tenu|precant)/i.test(wordBase) && i >= n - 5) {
            isCons[i] = true;
          } else if (/^(semian|pariet)/i.test(wordBase) && i === 3) {
            isCons[i] = true;
          }
        }
      }
    }

    const nuclei = [];
    let i = 0;
    while (i < n) {
      if (isCons[i] || !IS_VOWEL_CHAR(chars[i])) {
        i++;
        continue;
      }
      const c1 = lower[i];
      const c2 = i + 1 < n && !isCons[i + 1] ? lower[i + 1] : "";
      const pair = c1 + c2;
      const hasDiaeresis = /[äëïöü]/i.test(chars[i + 1] || "");
      const hasMacron1 = MACRON_LONG.has(chars[i]);
      const hasMacron2 = i + 1 < n && MACRON_LONG.has(chars[i + 1]);
      let isDiph = false;
      if (!hasDiaeresis && !hasMacron1 && !hasMacron2 && c2) {
        if (pair === "ae" || pair === "au" || pair === "oe") {
          const isDiaereticAe =
            (i === 0 && /^(aer$|aerem$|aerio|aerii|aeneu)/i.test(wordBase)) ||
            (i === 0 && diaereticAer && /^(aera|aeris)$/i.test(wordBase)) ||
            /^(laert|danae|phaeth)/i.test(wordBase);
          if (!isDiaereticAe) isDiph = true;
        } else if (pair === "eu") {
          if (/^(heus?|ceu|seu|neu)$/i.test(wordBase) ||
              /^(eu|teuc|teut|leuc|orph|neuc|tydeu|ulix|achill|atreu|pentheu|nereu|proteu|tereu|orpheu|pel|theseu|ilioneu|mnestheu|cisseu|briareu|caeneu|rhoeteu|caphareu|aconteu|antheu|cretheu|menestheu)/i.test(wordBase)) {
            isDiph = true;
          }
          if ((i + 2 === n || wordBase.slice(i) === "eus" || wordBase.slice(i) === "eusque") &&
              /^(orph|atr|penth|ner|prot|ter|thes|tyd|ulix|achill|prometh|per|iph|mnesth|menesth|ilioneu|capaneu|ciss|briar|caen|rhoet|caphar|acont|anth|creth)/i.test(wordBase)) {
            isDiph = true;
          }
        } else if (pair === "ei" && (/^(ei$|hei|dein|deind|oilei|proin|ilionei|illionei|idomenei|nerei|mnesthei|anteir)/i.test(wordBase) || (synizesis && /^(dein|reic|eius|aurei|ferrei|aerei|baltei)/i.test(wordBase)))) {
          isDiph = true;
        } else if (pair === "ui" && (/^(cui|huic)$/i.test(wordBase) || /^cui(que|dam|libet|vis|quam|us)/i.test(wordBase))) {
          isDiph = true;
        } else if (synizesis && (pair === "ee" || pair === "ea" || pair === "eo" || pair === "ia" || pair === "io" || pair === "iu" || pair === "oa" || pair === "oi" || pair === "ua" || pair === "ue" || pair === "uo")) {
          if (/^(deerat|deer|deest|dees|aure|ferre|caerul|alveo|aenea|orphea|typhoea|semian|eodem|eorum|eadem|eo$|alio|anteamb|proin|menesthe)/i.test(wordBase)) {
            isDiph = true;
          }
        }
      }
      if (synizesis && /^dehinc$/i.test(wordBase) && c1 === "e" && lower[i + 1] === "h" && lower[i + 2] === "i") {
        nuclei.push({ start: i, end: i + 2, base: "ei", isDiph: true, hasMacron: false });
        i += 3;
        continue;
      }
      if (synizesis && /^semihom/i.test(wordBase) && c1 === "i" && lower[i + 1] === "h" && lower[i + 2] === "o") {
        nuclei.push({ start: i, end: i + 2, base: "io", isDiph: false, hasMacron: false });
        i += 3;
        continue;
      }
      if (isDiph) {
        const isPreVocalicPrae = pair === "ae" && i === 2 && /^prae[aeiouy]/i.test(wordBase);
        nuclei.push({ start: i, end: i + 1, base: pair, isDiph: true, correptable: isPreVocalicPrae, hasMacron: false });
        i += 2;
      } else {
        nuclei.push({ start: i, end: i, base: c1, isDiph: false, hasMacron: hasMacron1 });
        i += 1;
      }
    }

    // Split original word characters into display spans aligned 1:1 with nuclei
    const sylSlices = [];
    if (nuclei.length === 0) {
      return { word, chars, lower, wordBase, isCons, nuclei, sylSlices: [{ text: word, hasNucleus: false }] };
    }
    let sliceStart = 0;
    for (let k = 0; k < nuclei.length; k++) {
      if (k === nuclei.length - 1) {
        sylSlices.push({ text: chars.slice(sliceStart).join(""), hasNucleus: true });
        break;
      }
      const gapStart = nuclei[k].end + 1;
      const gapEnd = nuclei[k + 1].start;
      const gapLen = gapEnd - gapStart;
      let splitAt = gapEnd;
      if (gapLen === 0) {
        splitAt = gapEnd;
      } else if (gapLen === 1) {
        splitAt = gapStart;
      } else {
        // Check unsplit digraph onsets at the end of the consonant cluster
        const lastTwo = lower.slice(gapEnd - 2, gapEnd).join("");
        const lastThree = gapLen >= 3 ? lower.slice(gapEnd - 3, gapEnd).join("") : "";
        if (lastThree === "ngu" && isCons[gapEnd - 1]) {
          splitAt = gapEnd - 2; // split n | gu
        } else if (lastTwo === "qu" && isCons[gapEnd - 1]) {
          splitAt = gapEnd - 2;
        } else if (/^(ch|ph|th|rh)$/.test(lastTwo)) {
          splitAt = gapEnd - 2;
        } else if (MUTE_STOPS.has(lower[gapEnd - 2]) && LIQUIDS.has(lower[gapEnd - 1])) {
          splitAt = gapEnd - 2; // muta cum liquida stays together in onset (im-pro-vi-da, con-cla-mant)
        } else {
          splitAt = gapEnd - 1;
        }
      }
      sylSlices.push({ text: chars.slice(sliceStart, splitAt).join(""), hasNucleus: true });
      sliceStart = splitAt;
    }

    return { word, chars, lower, wordBase, isCons, nuclei, sylSlices };
  }

  function countConsonantsBetween(wordA, startCharIdx, wordB, endCharIdx, sameWord) {
    const consTokens = [];
    const collect = (w, from, to) => {
      for (let k = from; k < to; k++) {
        if (!w.isCons[k]) continue;
        const ch = w.lower[k];
        if (ch === "'" || ch === "’" || ch === "h") continue;
        if (ch === "x" || ch === "z") {
          consTokens.push({ ch: ch + "1", word: w });
          consTokens.push({ ch: ch + "2", word: w });
        } else if (ch === "q" && k + 1 < w.lower.length && w.lower[k + 1] === "u" && w.isCons[k + 1]) {
          consTokens.push({ ch: "qu", word: w });
          k++;
        } else if (ch === "g" && k + 1 < w.lower.length && w.lower[k + 1] === "u" && w.isCons[k + 1]) {
          consTokens.push({ ch: "gu", word: w });
          k++;
        } else if (ch === "s" && k + 1 < w.lower.length && w.lower[k + 1] === "u" && w.isCons[k + 1]) {
          consTokens.push({ ch: "su", word: w });
          k++;
        } else if ((ch === "c" || ch === "p" || ch === "t" || ch === "r") && k + 1 < w.lower.length && w.lower[k + 1] === "h") {
          consTokens.push({ ch: ch + "h", word: w });
          k++;
        } else if (ch === "i") {
          const isSingleCompoundJ = /^(bi|quadri|tri)iug/i.test(w.wordBase);
          if (k === 0 || isSingleCompoundJ || (k > 0 && w.isCons[k - 1])) {
            consTokens.push({ ch: "j", word: w });
          } else {
            consTokens.push({ ch: "j1", word: w });
            consTokens.push({ ch: "j2", word: w });
          }
        } else {
          consTokens.push({ ch, word: w });
        }
      }
    };
    if (sameWord) {
      collect(wordA, startCharIdx, endCharIdx);
    } else {
      collect(wordA, startCharIdx, wordA.lower.length);
      if (wordB) collect(wordB, 0, endCharIdx);
    }
    if (consTokens.length <= 1) return "light";
    if (consTokens.length >= 3) return "heavy";
    const c1 = consTokens[0].ch;
    const c2 = consTokens[1].ch;
    if (MUTE_STOPS.has(c1[0]) && LIQUIDS.has(c2) && consTokens[0].word === consTokens[1].word) {
      return "anceps";
    }
    // Initial z- (Zacynthos) or s+stop (Spes, smaragdus) at start of next word can leave preceding open vowel light
    if (!sameWord && consTokens[0].word === wordB && consTokens[1].word === wordB) {
      if (c1 === "z1" || (c1 === "s" && MUTE_STOPS.has(c2[0]))) return "anceps";
    }
    return "heavy";
  }

  function canElideWordEnd(w, nextW) {
    if (!nextW || !w.nuclei.length || !nextW.nuclei.length) return false;
    const nextStartsVowel =
      nextW.nuclei[0].start === 0 ||
      (nextW.lower[0] === "h" && nextW.nuclei[0].start === 1);
    if (!nextStartsVowel) return false;
    const lastNuc = w.nuclei[w.nuclei.length - 1];
    if (lastNuc.end === w.lower.length - 1) return true;
    if (lastNuc.end === w.lower.length - 2 && w.lower[w.lower.length - 1] === "m") return true;
    return false;
  }

  function computeSyllablePrior(w, ni, posWeight) {
    const wb = w.wordBase;
    const nSyl = w.nuclei.length;
    const isLast = ni === nSyl - 1;
    const isPenult = ni === nSyl - 2;
    let score = 0;

    if (LEXICAL_WEIGHTS[wb]) {
      const arr = LEXICAL_WEIGHTS[wb];
      if (typeof arr === "number") return arr;
      if (ni < arr.length) return arr[ni];
    }

    if (isLast && nSyl >= 2 && /(que|ve|ne)$/.test(wb) && !/^(bene|sine|mane|paene|plane|sane|iuvene|carne|igne|amne|fine|crine|ordine|nomine|carmine|flumine|lumine|numine|limine|semine|agmine|culmine|gramine|tegmine|fulmine|pectine|sanguine|inguine|cardine|margine|turbine|origine|imagine|caligine|ferrugine|robigne|virgine|homine|femine)$/.test(wb)) {
      score -= 6;
    }

    if (isLast) {
      if (/o$/.test(wb) && nSyl >= 2) score += 6;
      if (/(ibus|ubus)$/.test(wb)) score -= 7;
      else if (/(as|os)$/.test(wb) && nSyl >= 2) score += 6;
      else if (/(is|es)$/.test(wb) && nSyl >= 2) score += 2;
      if (/us$/.test(wb) && nSyl >= 2) score -= 4;
      if (/a$/.test(wb) && nSyl >= 2) score -= 2;
      if (/(isse|asse|esse|osse)$/.test(wb)) score -= 10;
      else if (/e$/.test(wb) && nSyl >= 2) score -= 4;
      if (/i$/.test(wb) && nSyl >= 2) score += 5;
      if (/u$/.test(wb) && nSyl >= 2) score += 6;
      if (/(at|et|it|nt|am|em|im|um)$/.test(wb)) score -= 2;
    }

    if (isPenult && nSyl >= 2) {
      if (/(arum|orum|erum)$/.test(wb)) score += 8;
      if (/(ibus|ubus)$/.test(wb)) score -= 8;
      if (/(ebus|abus)$/.test(wb)) score += 8;
      if (/(are|ari|ire|iri)$/.test(wb)) score += 8;
      if (/(abat|ebat|ibat|abant|ebant|ibant|abam|ebam|ibam|abor|ebor|abitur|ebitur|abunt|ebunt|abimus|ebimus)$/.test(wb)) score += 8;
      if (/(erunt|ere)$/.test(wb) && wb.length >= 6) score += 2;
      if (/(aturus|atura|aturum|aturi|aturae|aturis|aturos|aturas|iturus|itura|iturum|uturus|utura|uturum)$/.test(wb)) score += 8;
      if (/(atus|ata|atum|ati|atae|atis|atos|atas|eto|etis|itus|ita|itum|iti|itae|itis|itos|itas|utus|uta|utum|uti|utis)$/.test(wb)) score += 5;
      if (/(tatis|tate|tatem|tatum|tates|tutis|tute|tutem|tutum|tutes|ionis|ione|ionem|iones|ionum|ionibus)$/.test(wb)) score += 7;
      if (/(issimus|issima|issimum|issimi|issimae|issimis|issimos|issimas)$/.test(wb)) score -= 5;
      if (/(ulus|ula|ulum|uli|ulae|ulis|ulos|ulas|bilis|bile|biles|bili|bilia)$/.test(wb)) score -= 5;
    }

    if (ni === 0 && nSyl >= 2) {
      if (/^prae/.test(wb)) score += 8;
      else if (/^(de|se)[bcdfghlmnprstvw]/.test(wb) && !/^(deus|dea|dec|dedi|dem|deni|deri|des|dev|sed|sem|sen|sep|seq|ser|sev)/.test(wb)) score += 2;
      if (/^re[bcdfghlmnprstvw]/.test(wb)) score -= 3;
    }

    if (posWeight === "anceps") score -= 2;
    return score;
  }

  function buildLineSyllables(line, { synizesis = false, diaereticAer = false } = {}) {
    const tokens = tokenizeLine(line);
    const words = tokens.map((t) => ({ ...t, ...analyzeWord(t.word, { synizesis, diaereticAer }) }));
    const syls = [];
    for (let wi = 0; wi < words.length; wi++) {
      const w = words[wi];
      const nextW = wi + 1 < words.length ? words[wi + 1] : null;
      const elidable = canElideWordEnd(w, nextW);
      for (let ni = 0; ni < w.nuclei.length; ni++) {
        const nuc = w.nuclei[ni];
        const isLastNuc = ni === w.nuclei.length - 1;
        let posWeight = "light";
        if (ni + 1 < w.nuclei.length) {
          posWeight = countConsonantsBetween(w, nuc.end + 1, w, w.nuclei[ni + 1].start, true);
        } else if (nextW && nextW.nuclei.length > 0) {
          posWeight = countConsonantsBetween(w, nuc.end + 1, nextW, nextW.nuclei[0].start, false);
        } else if (isLastNuc) {
          posWeight = countConsonantsBetween(w, nuc.end + 1, null, 0, false);
        }
        let allowedWeights = new Set(["L", "S"]);
        if ((nuc.isDiph && !nuc.correptable) || nuc.hasMacron || posWeight === "heavy") {
          allowedWeights = new Set(["L"]);
        }
        const prior = computeSyllablePrior(w, ni, posWeight);
        const isHypermetric = (wi === words.length - 1 && isLastNuc && /(que|um|em|am|e|a|o)$/i.test(w.wordBase));
        syls.push({
          wi,
          ni,
          word: w.word,
          wordBase: w.wordBase,
          nuc,
          isLastInWord: isLastNuc,
          isLastInLine: wi === words.length - 1 && isLastNuc,
          hasPunctPause: isLastNuc && /[;:.?!]/.test(w.after),
          elidable: isLastNuc && elidable,
          isHypermetric,
          posWeight,
          allowedWeights,
          prior,
        });
      }
    }
    return { words, syls };
  }

  function solveMeter(syls, meter = "hexameter", { allowHiatus = false, allowSpondaic5 = false, allowHalfLine = false, allowHypermetric = false } = {}) {
    const n = syls.length;
    const results = [];
    const elidableIndices = [];
    for (let i = 0; i < n; i++) {
      if (syls[i].elidable || (allowHypermetric && syls[i].isHypermetric)) elidableIndices.push(i);
    }

    const elisionCombos = [];
    function genElisions(k, current, hiatuses) {
      if (k === elidableIndices.length) {
        elisionCombos.push({ elided: new Set(current), hiatuses });
        return;
      }
      const idx = elidableIndices[k];
      current.push(idx);
      genElisions(k + 1, current, hiatuses);
      current.pop();
      if (allowHiatus || syls[idx].hasPunctPause || (allowHypermetric && syls[idx].isHypermetric)) {
        genElisions(k + 1, current, hiatuses + (syls[idx].elidable ? 1 : 0));
      }
    }
    genElisions(0, [], 0);

    for (const combo of elisionCombos) {
      const active = [];
      for (let i = 0; i < n; i++) if (!combo.elided.has(i)) active.push(i);
      const m = active.length;
      const canBe = (s, w) => s.allowedWeights.has(w);

      if (meter === "hexameter") {
        const parseHex = (pos, footIdx, feet, wMap) => {
          if (results.length > 50) return;
          if (footIdx === 6) {
            if (pos === m) {
              results.push({ feet: [...feet], elided: combo.elided, weights: { ...wMap }, hiatuses: combo.hiatuses, halfLine: false });
            }
            return;
          }
          if (pos >= m) {
            if (allowHalfLine && footIdx >= 1) {
              results.push({ feet: [...feet], elided: combo.elided, weights: { ...wMap }, hiatuses: combo.hiatuses, halfLine: true });
            }
            return;
          }
          if (footIdx === 5) {
            if (pos + 2 === m && canBe(syls[active[pos]], "L")) {
              wMap[active[pos]] = "L";
              wMap[active[pos + 1]] = "X";
              feet.push({ type: "6", syls: [active[pos], active[pos + 1]] });
              parseHex(pos + 2, 6, feet, wMap);
              feet.pop();
            }
            return;
          }
          const rem = m - pos;
          const remFeet = 6 - footIdx;
          if (!allowHalfLine && (rem < remFeet * 2 || rem > remFeet * 2 + (remFeet - 1))) return;

          if (pos + 3 <= m && canBe(syls[active[pos]], "L") && canBe(syls[active[pos + 1]], "S") && canBe(syls[active[pos + 2]], "S")) {
            wMap[active[pos]] = "L";
            wMap[active[pos + 1]] = "S";
            wMap[active[pos + 2]] = "S";
            feet.push({ type: "D", syls: [active[pos], active[pos + 1], active[pos + 2]] });
            parseHex(pos + 3, footIdx + 1, feet, wMap);
            feet.pop();
          }
          if ((footIdx < 4 || allowSpondaic5) && pos + 2 <= m && canBe(syls[active[pos]], "L") && canBe(syls[active[pos + 1]], "L")) {
            wMap[active[pos]] = "L";
            wMap[active[pos + 1]] = "L";
            feet.push({ type: "S", syls: [active[pos], active[pos + 1]] });
            parseHex(pos + 2, footIdx + 1, feet, wMap);
            feet.pop();
          }
          if (allowHalfLine && pos + 1 === m && canBe(syls[active[pos]], "L")) {
            wMap[active[pos]] = "L";
            feet.push({ type: "H", syls: [active[pos]] });
            results.push({ feet: [...feet], elided: combo.elided, weights: { ...wMap }, hiatuses: combo.hiatuses, halfLine: true });
            feet.pop();
          }
        };
        parseHex(0, 0, [], {});
      } else if (meter === "pentameter") {
        const parsePent = (pos, slot, feet, wMap) => {
          if (results.length > 50) return;
          if (slot === 4) {
            if (pos + 4 === m && canBe(syls[active[pos]], "L") && canBe(syls[active[pos + 1]], "S") && canBe(syls[active[pos + 2]], "S")) {
              wMap[active[pos]] = "L";
              wMap[active[pos + 1]] = "S";
              wMap[active[pos + 2]] = "S";
              wMap[active[pos + 3]] = "X";
              feet.push({ type: "D", syls: [active[pos], active[pos + 1], active[pos + 2]] });
              feet.push({ type: "C2", syls: [active[pos + 3]] });
              results.push({ feet: [...feet], elided: combo.elided, weights: { ...wMap }, hiatuses: combo.hiatuses, halfLine: false });
              feet.pop();
              feet.pop();
            }
            return;
          }
          if (pos >= m) return;
          if (slot === 0 || slot === 1) {
            if (pos + 3 <= m && canBe(syls[active[pos]], "L") && canBe(syls[active[pos + 1]], "S") && canBe(syls[active[pos + 2]], "S")) {
              wMap[active[pos]] = "L";
              wMap[active[pos + 1]] = "S";
              wMap[active[pos + 2]] = "S";
              feet.push({ type: "D", syls: [active[pos], active[pos + 1], active[pos + 2]] });
              parsePent(pos + 3, slot + 1, feet, wMap);
              feet.pop();
            }
            if (pos + 2 <= m && canBe(syls[active[pos]], "L") && canBe(syls[active[pos + 1]], "L")) {
              wMap[active[pos]] = "L";
              wMap[active[pos + 1]] = "L";
              feet.push({ type: "S", syls: [active[pos], active[pos + 1]] });
              parsePent(pos + 2, slot + 1, feet, wMap);
              feet.pop();
            }
          } else if (slot === 2) {
            const s = syls[active[pos]];
            if (canBe(s, "L") && s.isLastInWord) {
              wMap[active[pos]] = "L";
              feet.push({ type: "C1", syls: [active[pos]] });
              parsePent(pos + 1, 3, feet, wMap);
              feet.pop();
            }
          } else if (slot === 3) {
            if (pos + 3 <= m && canBe(syls[active[pos]], "L") && canBe(syls[active[pos + 1]], "S") && canBe(syls[active[pos + 2]], "S")) {
              wMap[active[pos]] = "L";
              wMap[active[pos + 1]] = "S";
              wMap[active[pos + 2]] = "S";
              feet.push({ type: "D", syls: [active[pos], active[pos + 1], active[pos + 2]] });
              parsePent(pos + 3, 4, feet, wMap);
              feet.pop();
            }
          }
        };
        parsePent(0, 0, [], {});
      }
    }
    return results;
  }

  function scoreSolution(syls, sol, bonusPenalty = 0) {
    let score = -sol.hiatuses * 8 + bonusPenalty;
    for (const [idxStr, weight] of Object.entries(sol.weights)) {
      const idx = Number(idxStr);
      const p = syls[idx].prior;
      if (weight === "L") score += p;
      else if (weight === "S") score -= p;
    }
    if (sol.feet.length >= 3) {
      const foot3Longum = syls[sol.feet[2].syls[0]];
      if (foot3Longum?.isLastInWord) score += 1.5;
    }
    return score;
  }

  function pickPrincipalCaesura(syls, feet, meter) {
    if (meter === "pentameter" && feet.length >= 3) {
      const c1 = feet[2].syls[0];
      return Number.isInteger(c1) ? c1 : null;
    }
    if (feet.length < 3) return null;
    const isBreak = (sylIdx) => {
      if (!Number.isInteger(sylIdx)) return false;
      if (syls[sylIdx].isLastInWord) return true;
      // Word end falls immediately after an elided vowel? Actually word break is after the elided syllable,
      // not before it, so check if next syllable is elided at word end:
      if (sylIdx + 1 < syls.length && syls[sylIdx + 1].isLastInWord && !(sylIdx + 1 in syls)) return false;
      return false;
    };
    const f3Long = feet[2].syls[0];
    if (isBreak(f3Long)) return f3Long;
    if (feet[2].type === "D" && isBreak(feet[2].syls[1])) {
      // 3rd-foot trochaic caesura vs hephthemimeral (4th-foot longum)
      const f4Long = feet[3]?.syls[0];
      if (isBreak(f4Long) && syls[f4Long].hasPunctPause) return f4Long;
      return feet[2].syls[1];
    }
    if (feet[3] && isBreak(feet[3].syls[0])) return feet[3].syls[0];
    return null;
  }

  function scanLine(line, meter = "hexameter") {
    const hasKnownSynizesisWord = SYNIZESIS_STEMS.test(decodeHtmlEntities(line));
    const attempts = [
      [{ synizesis: false, diaereticAer: false }, {}, 0],
      [{ synizesis: false, diaereticAer: true }, {}, -2],
    ];
    if (hasKnownSynizesisWord) {
      attempts.push([{ synizesis: true, diaereticAer: false }, {}, -4]);
    }

    const candidates = [];
    for (const [buildOpts, solveOpts, penalty] of attempts) {
      const built = buildLineSyllables(line, buildOpts);
      const res = solveMeter(built.syls, meter, solveOpts);
      for (const sol of res) {
        candidates.push({ built, sol, score: scoreSolution(built.syls, sol, penalty) });
      }
    }

    if (!candidates.length) {
      const fallbacks = [
        [{ synizesis: false, diaereticAer: false }, { allowSpondaic5: true }, 0],
        [{ synizesis: true, diaereticAer: false }, {}, 0],
        [{ synizesis: true, diaereticAer: false }, { allowSpondaic5: true }, 0],
        [{ synizesis: false, diaereticAer: false }, { allowHypermetric: true }, 0],
        [{ synizesis: false, diaereticAer: false }, { allowHiatus: true }, 0],
        [{ synizesis: false, diaereticAer: false }, { allowHiatus: true, allowSpondaic5: true }, 0],
        [{ synizesis: true, diaereticAer: false }, { allowHiatus: true }, 0],
        [{ synizesis: true, diaereticAer: false }, { allowHiatus: true, allowSpondaic5: true }, 0],
        [{ synizesis: false, diaereticAer: false }, { allowHalfLine: true }, 0],
      ];
      for (const [buildOpts, solveOpts, penalty] of fallbacks) {
        const built = buildLineSyllables(line, buildOpts);
        const res = solveMeter(built.syls, meter, solveOpts);
        if (res.length) {
          for (const sol of res) {
            candidates.push({ built, sol, score: scoreSolution(built.syls, sol, penalty) });
          }
          break;
        }
      }
    }

    if (!candidates.length) return null;
    candidates.sort((a, b) => b.score - a.score);
    const { built, sol } = candidates[0];
    const caesuraSyl = pickPrincipalCaesura(built.syls, sol.feet, meter);
    const footEnds = new Set(sol.feet.map((foot) => foot.syls[foot.syls.length - 1]));
    const footMetaBySyl = new Map();
    sol.feet.forEach((foot, fi) => {
      foot.syls.forEach((sylIdx, posInFoot) => {
        footMetaBySyl.set(sylIdx, { footIndex: fi, posInFoot, footType: foot.type });
      });
    });

    // Map global syllable index to word + syllable-in-word
    const sylIndexByWord = new Map();
    built.syls.forEach((s, idx) => {
      if (!sylIndexByWord.has(s.wi)) sylIndexByWord.set(s.wi, []);
      sylIndexByWord.get(s.wi).push(idx);
    });

    const words = built.words.map((w, wi) => {
      const indices = sylIndexByWord.get(wi) || [];
      const syllables = w.sylSlices.map((slice, ni) => {
        if (!slice.hasNucleus || ni >= indices.length) {
          return {
            text: slice.text,
            weight: "X",
            morae: 0,
            ictus: false,
            footIndex: -1,
            posInFoot: -1,
            elided: false,
            hiatus: false,
            footEnd: false,
            caesura: false,
            hypermetric: false,
          };
        }
        const globalIdx = indices[ni];
        const sObj = built.syls[globalIdx];
        const elided = sol.elided.has(globalIdx);
        const weight = elided ? "E" : (sol.weights[globalIdx] || "X");
        const meta = footMetaBySyl.get(globalIdx);
        const ictus = !elided && Boolean(meta && meta.posInFoot === 0);
        const morae = elided ? 0 : (weight === "S" ? 1 : 2);
        const hiatus = !elided && sObj.elidable;
        const footEnd = !elided && footEnds.has(globalIdx) && !(sObj.isLastInLine && !sol.halfLine);
        const caesura = !elided && globalIdx === caesuraSyl;
        const hypermetric = elided && sObj.isHypermetric;
        return {
          text: slice.text,
          weight,
          morae,
          ictus,
          footIndex: meta ? meta.footIndex : -1,
          posInFoot: meta ? meta.posInFoot : -1,
          elided,
          hiatus,
          footEnd,
          caesura,
          hypermetric,
        };
      });
      return { before: w.before, word: w.word, after: w.after, syllables };
    });

    const rhythmFeel = describeRhythmFeel(sol.feet, meter, Boolean(sol.halfLine));
    const beatBar = sol.feet.map((f) => {
      if (f.type === "D") return "\u2013\u25E1\u25E1";
      if (f.type === "S") return "\u2013\u2013";
      if (f.type === "6") return "\u2013\u00D7";
      if (f.type === "C1") return "\u2013 \u2016";
      if (f.type === "C2") return "\u00D7";
      return "\u2013";
    }).join(" | ").replace(" \u2016 | ", " \u2016 ");

    let patternLabel = "";
    if (meter === "pentameter") {
      const firstHalf = sol.feet.slice(0, 2).map((f) => f.type).join("");
      patternLabel = `${firstHalf} \u2016 DD \u00B7 pent`;
    } else if (sol.halfLine) {
      patternLabel = `${sol.feet.map((f) => f.type).join("")} \u00B7 half-line`;
    } else {
      const firstFour = sol.feet.slice(0, 4).map((f) => f.type).join("");
      const fifth = sol.feet[4]?.type === "S" ? " \u00B7 spondaic 5th" : "";
      patternLabel = `${firstFour}${fifth}`;
    }
    const extras = [];
    if (sol.hiatuses > 0) extras.push("hiatus");
    if (built.syls.some((s, idx) => s.isHypermetric && sol.elided.has(idx))) {
      extras.push("hypermetric");
    }
    if (extras.length) patternLabel += ` \u00B7 ${extras.join(", ")}`;

    return {
      meter,
      halfLine: Boolean(sol.halfLine),
      feetPattern: sol.feet.map((f) => f.type).join(""),
      patternLabel,
      rhythmFeel,
      beatBar,
      elisionCount: sol.elided.size,
      hiatusCount: sol.hiatuses,
      words,
    };
  }

  function describeRhythmFeel(feet, meter, halfLine) {
    if (halfLine) return "unfinished half-line";
    if (meter === "pentameter") return "elegiac couplet close";
    const firstFour = feet.slice(0, 4).map((f) => f.type);
    const dCount = firstFour.filter((t) => t === "D").length;
    const pat = firstFour.join("");
    if (feet[4]?.type === "S") return "rare heavy 5th-foot cadence";
    if (dCount === 0) return "slow, monumental (all spondees)";
    if (dCount === 4) return "rapid, galloping (all dactyls)";
    if (dCount === 1) return "heavy, solemn";
    if (dCount === 3) return "brisk, flowing";
    if (pat === "DDSS") return "flowing opening \u2192 steady weight";
    if (pat === "SSDD") return "heavy start \u2192 gathering speed";
    return "balanced dactyl\u2013spondee sway";
  }

  return Object.freeze({
    METER_BY_BOOK_ID,
    bookMeter,
    lineMeter,
    scanLine,
  });
})();

globalThis.LatinScansion = LatinScansion;
