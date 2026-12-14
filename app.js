/* ─── App ──────────────────────────────────────────────────────────────── */

// Every book.lang value the app actually supports, with display name/icon.
// Was three separate `lang === "latin" ? X : lang === "greek" ? Y : Z`
// ternaries, each silently defaulting anything-not-latin-not-greek to
// "Oudengels" — correct back when Old English was the only third language,
// wrong the moment Middle Dutch and Dutch were added (they fell into the
// same default bucket). One source of truth instead.
const LANG_META = {
  latin: { label: "Latijn", labelEn: "Latin", icon: "\u{1F4DC}" },
  greek: { label: "Grieks", labelEn: "Greek", icon: "\u{1F525}" },
  old_english: { label: "Oudengels", labelEn: "Old English", icon: "\u{1F4D6}" },
  middle_dutch: { label: "Middelnederlands", labelEn: "Middle Dutch", icon: "\u{1F98A}" },
  dutch: { label: "Nederlands", labelEn: "Dutch", icon: "\u{1F4D6}" },
  danish: { label: "Deens", labelEn: "Danish", icon: "\u{1F4D6}" },
};
function langLabel(lang) {
  return LANG_META[lang]?.label || lang;
}
function langLabelEn(lang) {
  return LANG_META[lang]?.labelEn || lang;
}
function langIcon(lang) {
  return LANG_META[lang]?.icon || "\u{1F4D6}";
}

const state = {
  books: [],
  currentBookIndex: 0,
  currentChapterIndex: 0,
  currentPageIndex: 0,
  currentLineIndex: 0,
  readingMode: "continuous",
  totalPages: 1,
  libraryGroupKey: null,
  overviewBookIndex: null,
  completed: {},
  ownTextFormOpen: false,
  tryFirst: false,
  scansion: false,
  scansionPoetry: false,
  scansionTempo: "normal",
  scansionSound: true,
};

const GIST_FILE = "slovo_progress.json";
const SHARED_GIST_ID_KEY = "anmac_shared_gist_id_v1";
const SHARED_GITHUB_PAT_KEY = "anmac_shared_github_pat_v1";
const CHAPTER_INTRO_ANCHOR = "chapter-intro";
const CHAPTER_FOOTER_ANCHOR = "chapter-footer";
const READER_SCROLL_EDGE_EPSILON = 2;
let scrollSyncTimer;
let focusHeaderTimer;
let tooltipHideTimer;
let activeVocabularyCandidate;
let tabletTouchMedia;
let pendingPageEdge = null;
let resizeTimer;
let readerRenderGeneration = 0;
let readerPointerStart = null;
let oldEnglishLookupCache = {};
try {
  oldEnglishLookupCache = JSON.parse(localStorage.getItem(STORAGE_KEYS.OLD_ENGLISH_CACHE) || "{}") || {};
} catch {
  oldEnglishLookupCache = {};
}

const STORAGE_KEYS = {
  PROGRESS: "classics_book_progress",
  GIST_ID: "slovo_gist_id",
  GIST_FILE: "slovo_progress.json",
  VOCABULARY: "classics_personal_vocabulary",
  THEME: "classics_theme",
  OLD_ENGLISH_CACHE: "classics_old_english_toe_cache",
  COMPLETED: "classics_completed_v1",
  OWN_TEXTS: "classics_own_texts_v1",
  OWN_LATIN_CACHE: "classics_own_latin_cache_v1",
  TRY_FIRST: "classics_try_first",
  SCANSION: "classics_scansion",
  SCANSION_POETRY: "classics_scansion_poetry",
  SCANSION_TEMPO: "classics_scansion_tempo",
  SCHOOL_ROUTE: "classics_school_route"
};

document.addEventListener("DOMContentLoaded", async () => {
  state.books = BOOKS.map((book) => ({
    ...book,
    chapters: book.chapters.filter((chapter) => !chapter.isPreview),
  }));
  // Own texts go last, so the indices of the shared library never move.
  state.books.push(...loadOwnTexts().map(ownTextToBook));
  restoreOwnLatinCache();
  setupTryFirst();
  setupScansion();
  loadProgressFromStorage();
  loadCompletedFromStorage();
  loadVocabularyFromStorage();
  setupTheme();
  setupReadingMode();
  renderLibrary();
  setupFocusHeader();
  setupVocabulary();

  // Back button
  const backBtn = document.getElementById("back-btn");
  if (backBtn) {
    backBtn.addEventListener("click", () => {
      const inLibrary = document.getElementById("app-workspace").hasAttribute("hidden");
      if (inLibrary && state.overviewBookIndex !== null) {
        // unit overview -> group's book list
        state.overviewBookIndex = null;
        renderLibrary();
      } else if (inLibrary && state.libraryGroupKey) {
        state.libraryGroupKey = null;
        renderLibrary();
      } else {
        // reader -> unit overview for multi-chapter books, else group's list
        const book = state.books[state.currentBookIndex];
        if (book && book.chapters.length > 1) {
          state.overviewBookIndex = state.currentBookIndex;
        } else {
          state.overviewBookIndex = null;
        }
        const returnKey = state.libraryGroupKey === SCHOOL_ROUTE_KEY ? SCHOOL_ROUTE_KEY : null;
        showLibrary(returnKey || (book ? libraryGroupKey(book) : null));
      }
    });
  }

  // Chapter selector
  const chSelect = document.getElementById("chapter-select");
  if (chSelect) {
    chSelect.addEventListener("change", (e) => {
      state.currentChapterIndex = parseInt(e.target.value);
      state.currentPageIndex = 0;
      state.currentLineIndex = 0;
      pendingPageEdge = "first";
      renderChapter({ syncAfterPlacement: true });
    });
  }

  // Setup word hover/tap lookup
  setupWordHover();

  const readerPane = document.querySelector(".reader-pane");
  if (readerPane) {
    readerPane.addEventListener("scroll", syncPageFromScroll, { passive: true });
    readerPane.addEventListener("pointerdown", handleReaderPointerDown);
    readerPane.addEventListener("pointerup", handleReaderPointerUp);
    readerPane.addEventListener("pointercancel", handleReaderPointerCancel);
  }
  document.addEventListener("keydown", handleReaderKeydown);

  // Load from Gist
  await loadProgressFromGist();

  // Resize handler
  window.addEventListener("resize", () => {
    if (!isReaderOpen()) return;
    const anchorLineIndex = captureReadingAnchor();
    const renderGeneration = readerRenderGeneration;
    const bookIndex = state.currentBookIndex;
    const chapterIndex = state.currentChapterIndex;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (renderGeneration !== readerRenderGeneration ||
          bookIndex !== state.currentBookIndex ||
          chapterIndex !== state.currentChapterIndex) return;
      recalcPages({ anchorLineIndex });
    }, 120);
  });
});

/* ─── Theme ─────────────────────────────────────────────────────────────── */

function systemTheme() {
  return window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

function getThemeSetting() {
  return localStorage.getItem(STORAGE_KEYS.THEME) || "dark";
}

function applyTheme(setting) {
  const theme = setting === "auto" ? systemTheme() : setting;
  document.documentElement.setAttribute("data-theme", theme);
  const button = document.getElementById("theme-btn");
  if (button) {
    button.textContent = setting === "auto"
      ? `Auto · ${theme === "light" ? "Light" : "Dark"}`
      : setting.charAt(0).toUpperCase() + setting.slice(1);
  }
}

function setupTheme() {
  applyTheme(getThemeSetting());

  const media = window.matchMedia?.("(prefers-color-scheme: light)");
  media?.addEventListener?.("change", () => {
    if (getThemeSetting() === "auto") applyTheme("auto");
  });

  document.getElementById("theme-btn")?.addEventListener("click", () => {
    const next = ({ dark: "light", light: "auto", auto: "dark" })[getThemeSetting()] || "dark";
    localStorage.setItem(STORAGE_KEYS.THEME, next);
    applyTheme(next);
  });
}

/* ─── Tablet Reading Mode ───────────────────────────────────────────────── */

function isReaderOpen() {
  return document.body.classList.contains("reader-mode") &&
    !document.getElementById("app-workspace")?.hasAttribute("hidden");
}

function updateReadingModeControl(tabletTouch) {
  const button = document.getElementById("reading-mode-btn");
  if (!button) return;

  const paged = tabletTouch && state.readingMode === "paged";
  button.hidden = !tabletTouch;
  button.textContent = paged ? "Paged" : "Continuous";
  button.setAttribute("aria-pressed", String(paged));
}

function applyReadingMode(tabletTouch, anchorLineIndex = state.currentLineIndex) {
  const savedMode = ReaderPagination.savedMode(localStorage);
  const effectiveMode = ReaderPagination.effectiveMode({ tabletTouch, savedMode });
  state.readingMode = effectiveMode;

  document.body.classList.toggle("tablet-touch-reader", tabletTouch);
  document.body.classList.toggle("paged-reader", effectiveMode === "paged");
  updateReadingModeControl(tabletTouch);

  if (isReaderOpen()) recalcPages({ anchorLineIndex });
}

function unwrapReaderPages(wrapper) {
  if (!wrapper || !Array.from(wrapper.children).some((child) => child.classList?.contains("reader-page"))) {
    return;
  }

  const fragment = document.createDocumentFragment();
  Array.from(wrapper.children).forEach((child) => {
    if (child.classList?.contains("reader-page")) {
      while (child.firstChild) fragment.appendChild(child.firstChild);
    } else {
      fragment.appendChild(child);
    }
  });
  wrapper.replaceChildren(fragment);
}

function outerBlockHeight(block) {
  const style = window.getComputedStyle(block);
  return block.getBoundingClientRect().height +
    (parseFloat(style.marginTop) || 0) +
    (parseFloat(style.marginBottom) || 0);
}

function usablePageHeight(pane) {
  const style = window.getComputedStyle(pane);
  return pane.clientHeight -
    (parseFloat(style.paddingTop) || 0) -
    (parseFloat(style.paddingBottom) || 0);
}

function firstLineOnPage(page) {
  const row = page?.querySelector(".chunk-row[data-line-index]");
  const lineIndex = Number(row?.dataset.lineIndex);
  return Number.isFinite(lineIndex) ? lineIndex : null;
}

function captureReadingAnchor() {
  const pane = document.querySelector(".reader-pane");
  if (!pane) return state.currentLineIndex;

  if (state.readingMode === "paged") {
    const visiblePage = Array.from(document.querySelectorAll("#chunks-inner > .reader-page"))
      .find((page) => !page.hidden);
    const lineIndex = firstLineOnPage(visiblePage);
    if (lineIndex !== null) return lineIndex;
    if (visiblePage?.querySelector(".chapter-intro")) return CHAPTER_INTRO_ANCHOR;
    if (visiblePage?.querySelector(".chapter-complete-footer")) return CHAPTER_FOOTER_ANCHOR;
    return state.currentLineIndex;
  }

  const paneStyle = window.getComputedStyle(pane);
  const paneRect = pane.getBoundingClientRect();
  const paddingTop = parseFloat(paneStyle.paddingTop) || 0;
  const paddingBottom = parseFloat(paneStyle.paddingBottom) || 0;
  const paneTop = paneRect.top + paddingTop;
  const paneBottom = Number.isFinite(paneRect.bottom)
    ? paneRect.bottom - paddingBottom
    : paneTop + Math.max(0, pane.clientHeight - paddingTop - paddingBottom);
  const visibleInPane = (element) => {
    const rect = element?.getBoundingClientRect();
    const rectTop = Number.isFinite(rect?.top) ? rect.top : -Infinity;
    return Boolean(rect && rect.bottom > paneTop && rectTop < paneBottom);
  };
  const intro = document.querySelector("#chunks-inner .chapter-intro");
  const footer = document.querySelector("#chunks-inner .chapter-complete-footer");
  const introVisible = visibleInPane(intro);
  const footerVisible = visibleInPane(footer);
  const scrollHeight = Number.isFinite(pane.scrollHeight) && pane.scrollHeight > 0
    ? pane.scrollHeight
    : pane.clientHeight;
  const atTop = pane.scrollTop <= READER_SCROLL_EDGE_EPSILON;
  const atBottom = pane.scrollTop + pane.clientHeight >= scrollHeight - READER_SCROLL_EDGE_EPSILON;

  if (introVisible && atTop) return CHAPTER_INTRO_ANCHOR;
  if (footerVisible && atBottom) return CHAPTER_FOOTER_ANCHOR;

  const row = Array.from(document.querySelectorAll("#chunks-inner .chunk-row[data-line-index]"))
    .find((candidate) => visibleInPane(candidate));
  const lineIndex = Number(row?.dataset.lineIndex);
  if (Number.isFinite(lineIndex)) return lineIndex;

  if (introVisible) return CHAPTER_INTRO_ANCHOR;
  if (footerVisible) return CHAPTER_FOOTER_ANCHOR;
  return state.currentLineIndex;
}

function setupReadingMode() {
  tabletTouchMedia = window.matchMedia?.(ReaderPagination.TABLET_TOUCH_QUERY);
  applyReadingMode(Boolean(tabletTouchMedia?.matches));

  tabletTouchMedia?.addEventListener?.("change", (event) => {
    applyReadingMode(event.matches, captureReadingAnchor());
  });

  document.getElementById("reading-mode-btn")?.addEventListener("click", () => {
    if (!tabletTouchMedia?.matches) return;
    const nextMode = state.readingMode === "paged" ? "continuous" : "paged";
    ReaderPagination.persistMode(localStorage, nextMode);
    applyReadingMode(tabletTouchMedia.matches, captureReadingAnchor());
  });

  document.fonts?.ready?.then(() => {
    if (isReaderOpen()) applyReadingMode(Boolean(tabletTouchMedia?.matches), captureReadingAnchor());
  });
}

/* ─── Context Header / Focus Mode ───────────────────────────────────────── */

function updateHeaderContext() {
  const primary = document.getElementById("header-primary");
  const secondary = document.getElementById("header-secondary");
  if (!primary || !secondary) return;

  if (!document.body.classList.contains("reader-mode")) {
    const group = selectedLibraryGroup();
    primary.textContent = group?.label || "Library";
    secondary.textContent = group ? libraryGroupSummary(group) : "Latin · Greek · Dutch · Danish";
    return;
  }

  const book = state.books[state.currentBookIndex];
  const chapter = book?.chapters[state.currentChapterIndex];
  primary.textContent = `${book.author} · ${workDisplayTitle(book)}`;
  secondary.textContent = chapter?.title || `Section ${state.currentChapterIndex + 1}`;
}

function showFocusHeader(scheduleFade = true) {
  const header = document.querySelector(".app-header");
  if (!header) return;
  header.classList.remove("focus-hidden");
  clearTimeout(focusHeaderTimer);
  if (scheduleFade && document.body.classList.contains("reader-mode")) {
    focusHeaderTimer = setTimeout(() => header.classList.add("focus-hidden"), 5000);
  }
}

function setupFocusHeader() {
  const reveal = () => showFocusHeader();
  document.addEventListener("pointermove", reveal, { passive: true });
  document.addEventListener("touchstart", reveal, { passive: true });
  document.addEventListener("keydown", reveal);
  document.querySelector(".reader-pane")?.addEventListener("scroll", reveal, { passive: true });
  document.querySelector(".app-header")?.addEventListener("mouseenter", () => {
    clearTimeout(focusHeaderTimer);
  });
  document.querySelector(".app-header")?.addEventListener("mouseleave", reveal);
}

/* ─── Book Progress Persistence ─────────────────────────────────────────── */

function loadProgressFromStorage() {
  state.books.forEach((book, idx) => {
    const saved = localStorage.getItem(`book_${idx}_progress`);
    if (saved !== null) {
      book.chaptersRead = parseInt(saved);
    } else {
      book.chaptersRead = 0;
    }
  });
}

function saveProgressToStorage() {
  const book = state.books[state.currentBookIndex];
  const pct = Math.round(((state.currentChapterIndex + 1) / book.chapters.length) * 100);
  localStorage.setItem(`book_${state.currentBookIndex}_progress`, state.currentChapterIndex);
  return pct;
}

/* ─── Chapter Completion (per unit, keyed by stable book id) ─────────────── */

function loadCompletedFromStorage() {
  try {
    state.completed = JSON.parse(localStorage.getItem(STORAGE_KEYS.COMPLETED) || "{}") || {};
  } catch {
    state.completed = {};
  }
  // one-time migration from the old index-based "chapters read" counter
  if (!localStorage.getItem(STORAGE_KEYS.COMPLETED)) {
    state.books.forEach((book, idx) => {
      const saved = parseInt(localStorage.getItem(`book_${idx}_progress`) || "0");
      if (saved > 0 && !state.completed[book.id]) {
        state.completed[book.id] = Array.from({ length: Math.min(saved, book.chapters.length) }, (_, i) => i);
      }
    });
    saveCompletedToStorage();
  }
}

function saveCompletedToStorage() {
  localStorage.setItem(STORAGE_KEYS.COMPLETED, JSON.stringify(state.completed));
}

function completedChapterSet(book) {
  return new Set(state.completed[book.id] || []);
}

function isChapterCompleted(book, chapterIdx) {
  return completedChapterSet(book).has(chapterIdx);
}

function setChapterCompleted(book, chapterIdx, done) {
  const set = completedChapterSet(book);
  if (done) set.add(chapterIdx); else set.delete(chapterIdx);
  state.completed[book.id] = [...set].sort((a, b) => a - b);
  saveCompletedToStorage();
  syncProgressToGist().catch(err => console.log("Gist sync skipped:", err.message));
}

function firstUncompletedChapter(book) {
  const set = completedChapterSet(book);
  for (let i = 0; i < book.chapters.length; i++) {
    if (!set.has(i)) return i;
  }
  return 0;
}

/* ─── Library / Splash ───────────────────────────────────────────────────── */

function libraryGroupKey(book) {
  return book.collection ? `collection:${book.collection}` : `author:${book.author}`;
}

function libraryGroups(books) {
  const groups = new Map();
  books.forEach((book) => {
    const key = libraryGroupKey(book);
    if (!groups.has(key)) {
      groups.set(key, { key, label: book.collection || book.author, books: [] });
    }
    groups.get(key).books.push(book);
  });
  return [...groups.values()];
}

function libraryGroupSummary(group) {
  const languages = [...new Set(group.books.map((book) => langLabelEn(book.lang)))];
  const sections = group.books.reduce((total, book) => total + book.chapters.length, 0);
  return `${group.books.length} ${group.books.length === 1 ? "text" : "texts"} · ${languages.join(" · ")} · ${sections} ${sections === 1 ? "section" : "sections"}`;
}

function selectedLibraryGroup() {
  return libraryGroups(state.books).find((group) => group.key === state.libraryGroupKey) || null;
}

function showLibrary(groupKey = null) {
  state.libraryGroupKey = groupKey;
  const splash = document.getElementById("splash-screen");
  const workspace = document.getElementById("app-workspace");
  if (splash) splash.removeAttribute("hidden");
  if (workspace) workspace.setAttribute("hidden", "");
  document.body.classList.remove("reader-mode");
  updateScansionControl(null);
  showFocusHeader(false);

  // Save progress before returning to library
  if (state.currentBookIndex >= 0 && state.currentBookIndex < state.books.length) {
    saveProgressToStorage();
  }
  
  renderLibrary();
}

function renderLibrary() {
  const grid = document.getElementById("book-grid");
  if (!grid) return;
  grid.innerHTML = "";

  if (state.ownTextFormOpen) {
    renderOwnTextForm(grid);
    return;
  }

  if (state.overviewBookIndex !== null) {
    renderBookOverview(grid, state.overviewBookIndex);
    return;
  }

  const backBtn = document.getElementById("back-btn");
  if (backBtn) {
    backBtn.style.display = state.libraryGroupKey ? "block" : "none";
    backBtn.textContent = "← Library";
  }
  updateHeaderContext();

  if (state.libraryGroupKey === SCHOOL_ROUTE_KEY) {
    renderSchoolRoute(grid);
    return;
  }

  const group = selectedLibraryGroup();
  if (!group) {
    renderGroupLibrary(grid);
    return;
  }

  const heading = document.createElement("div");
  heading.className = "catalogue-heading";
  heading.innerHTML = `<h1>${group.label}</h1><p>${libraryGroupSummary(group)}</p>`;
  grid.appendChild(heading);

  group.books.forEach((book) => {
    const idx = state.books.indexOf(book);
    const card = document.createElement("div");
    card.className = "book-card";

    const totalCh = book.chapters.length;
    const completedCh = completedChapterSet(book).size;
    const pct = Math.round((completedCh / totalCh) * 100);
    const isDone = completedCh === totalCh;

    const bookLangIcon = langIcon(book.lang);
    const bookLangLabel = langLabel(book.lang);

    const displayTitle = workDisplayTitle(book);
    const shortTitle = book.shortTitle ? `<p class="book-short-title">${book.shortTitle}</p>` : "";
    const collectionAuthor = book.collection ? `<span>${book.author}</span>` : "";

    if (isDone) card.classList.add("book-done");
    card.innerHTML = `
      <div class="book-icon">${isDone ? "\u{1F3C6}" : bookLangIcon}</div>
      <h3>${displayTitle}</h3>
      ${shortTitle}
      <div class="book-meta">
        ${collectionAuthor}
        <span>${book.year < 0 ? Math.abs(book.year) + " v.Chr." : book.year}</span>
        <span>· ${completedCh}/${totalCh} ${totalCh !== 1 ? "delen" : "deel"}</span>
      </div>
      <div class="book-progress">
        <div class="progress-track">
          <div class="progress-bar" style="width: ${pct}%"></div>
        </div>
        <span class="progress-text">${isDone ? "✓" : pct + "%"}</span>
      </div>
      <div style="font-size: 0.7rem; color: var(--text-muted); margin-top: 4px;">
        ${bookLangLabel}
      </div>
    `;

    card.addEventListener("click", () => {
      if (book.chapters.length > 1) {
        state.overviewBookIndex = idx;
        renderLibrary();
      } else {
        selectBook(idx, 0);
      }
    });

    if (isOwnBook(book)) {
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "btn own-text-delete";
      remove.textContent = "Verwijderen";
      remove.addEventListener("click", (event) => {
        event.stopPropagation();
        if (!window.confirm(`“${book.title}” verwijderen van dit toestel?`)) return;
        deleteOwnText(book.id);
        if (!state.books.some(isOwnBook)) state.libraryGroupKey = null;
        renderLibrary();
      });
      card.appendChild(remove);
    }

    grid.appendChild(card);
  });

  if (group.label === OWN_COLLECTION) grid.appendChild(ownTextAddCard());
}

/* ─── Book Overview: unit grid with completion states ────────────────────── */

function chapterUnitLabel(book, ci) {
  const title = book.chapters[ci].title || `Deel ${ci + 1}`;
  return title;
}

function renderBookOverview(grid, idx) {
  const book = state.books[idx];
  const set = completedChapterSet(book);
  const totalCh = book.chapters.length;
  const pct = Math.round((set.size / totalCh) * 100);
  const nextIdx = firstUncompletedChapter(book);
  const allDone = set.size === totalCh;

  const backBtn = document.getElementById("back-btn");
  if (backBtn) {
    backBtn.style.display = "block";
    const group = libraryGroups(state.books).find((item) => item.key === libraryGroupKey(book));
    backBtn.textContent = `← ${group?.label || book.author}`;
  }
  updateHeaderContext();

  const heading = document.createElement("div");
  heading.className = "catalogue-heading overview-heading";
  heading.innerHTML = `
    <h1>${workDisplayTitle(book)}</h1>
    <p>${book.author} · ${totalCh} delen · ${langLabel(book.lang)}</p>
    <div class="overview-progress ${allDone ? "overview-progress-done" : ""}">
      <div class="progress-track"><div class="progress-bar" style="width: ${pct}%"></div></div>
      <span class="progress-text">${allDone ? "\u{1F3C6} Voltooid!" : `${set.size}/${totalCh} gelezen`}</span>
    </div>
  `;
  grid.appendChild(heading);

  const units = document.createElement("div");
  units.className = "unit-grid";
  book.chapters.forEach((ch, ci) => {
    const tile = document.createElement("div");
    const done = set.has(ci);
    const isNext = !done && ci === nextIdx && !allDone;
    tile.className = "unit-tile" + (done ? " unit-done" : "") + (isNext ? " unit-next" : "");
    const lineCount = ch.lines.length;
    tile.innerHTML = `
      <div class="unit-top">
        <span class="unit-num">${ci + 1}</span>
        <span class="unit-state">${done ? "✓" : isNext ? "▶" : ""}</span>
      </div>
      <span class="unit-title">${chapterUnitLabel(book, ci)}</span>
      <span class="unit-meta">${lineCount} ${lineCount === 1 ? "regel" : "regels"}${isNext ? " · verder lezen" : ""}</span>
    `;
    tile.addEventListener("click", () => selectBook(idx, ci));
    units.appendChild(tile);
  });
  grid.appendChild(units);
}

function renderGroupLibrary(grid) {
  grid.appendChild(schoolRouteCard());
  if (!state.books.some(isOwnBook)) grid.appendChild(ownTextAddCard());
  libraryGroups(state.books).forEach((group) => {
    const card = document.createElement("div");
    card.className = "book-card author-card";
    const languages = [...new Set(group.books.map((book) => langLabel(book.lang)))];
    const sections = group.books.reduce((total, book) => total + book.chapters.length, 0);

    card.innerHTML = `
      <div class="book-icon">${group.books[0].lang === "latin" ? "\u{1F4DC}" : group.books[0].lang === "greek" ? "\u{1F525}" : "\u{1F4D6}"}</div>
      <h3>${group.label}</h3>
      <p class="author-work-count">${group.books.length} ${group.books.length === 1 ? "text" : "texts"}</p>
      <div class="book-meta"><span>${languages.join(" · ")}</span><span>· ${sections} ${sections === 1 ? "section" : "sections"}</span></div>
    `;
    card.addEventListener("click", () => {
      state.libraryGroupKey = group.key;
      renderLibrary();
    });
    grid.appendChild(card);
  });
}

/* ─── Schoolroute ───────────────────────────────────────────────────────────
   A second view of the same books, filtered by curriculum metadata: which
   works matter for the Katholiek Onderwijs Vlaanderen (Sint-Lievens) or GO!
   (KLA) Latin and Greek courses, by stage. It describes an author's or
   genre's relevance, never a passage a teacher has assigned. The chosen
   filters stay on this device; completion data is untouched. */

const SCHOOL_ROUTE_KEY = "schoolroute";
const SCHOOL_PROFILES = [
  { value: "both", label: "Beide", networks: ["kov", "go"] },
  { value: "kov", label: "Sint-Lievens · Katholiek", networks: ["kov"] },
  { value: "go", label: "KLA · GO!", networks: ["go"] },
];
const SCHOOL_STAGES = [
  { value: "second-degree", label: "2de graad" },
  { value: "third-degree", label: "3de graad" },
];
const SCHOOL_LANGS = [
  { value: "latin", label: "Latijn" },
  { value: "greek", label: "Grieks" },
];
const SCHOOL_STATUS = {
  "required-author": "Verplichte auteur",
  "required-genre-example": "Voorbeeld voor verplicht genre",
  "supporting-text": "Aanvullende tekst",
};
const SCHOOL_STATUS_ORDER = ["required-author", "required-genre-example", "supporting-text"];
const SCHOOL_GENRES = {
  historiography: "geschiedschrijving",
  epic: "epiek",
  tragedy: "tragedie",
  rhetoric: "retorica",
  philosophy: "filosofie",
  myth: "mythologie",
  letter: "brief",
  didactic: "didactiek",
  lyric: "lyriek",
  "post-classical": "na-klassiek",
};

function loadSchoolRouteFilters() {
  const defaults = { profile: "both", stage: "second-degree", lang: "latin" };
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(STORAGE_KEYS.SCHOOL_ROUTE) || "{}") };
  } catch {
    return defaults;
  }
}

function saveSchoolRouteFilters(filters) {
  try {
    localStorage.setItem(STORAGE_KEYS.SCHOOL_ROUTE, JSON.stringify(filters));
  } catch {
    /* filters are a convenience; losing them is harmless */
  }
}

// Books relevant to the filters, each with its strongest matching status and
// the union of matching genres, ordered required author → genre → supporting.
function schoolRouteBooks(books, { profile, stage, lang }) {
  const networks = (SCHOOL_PROFILES.find((item) => item.value === profile) || SCHOOL_PROFILES[0]).networks;
  return books
    .filter((book) => book.lang === lang && Array.isArray(book.curriculum))
    .map((book) => {
      const entries = book.curriculum.filter((entry) => networks.includes(entry.network) && entry.stage === stage);
      if (!entries.length) return null;
      const rank = Math.min(...entries.map((entry) => SCHOOL_STATUS_ORDER.indexOf(entry.status)));
      const genres = [...new Set(entries.flatMap((entry) => entry.genres || []))];
      const networksHit = [...new Set(entries.map((entry) => entry.network))];
      return { book, status: SCHOOL_STATUS_ORDER[rank], genres, networks: networksHit };
    })
    .filter(Boolean)
    .sort((a, b) => SCHOOL_STATUS_ORDER.indexOf(a.status) - SCHOOL_STATUS_ORDER.indexOf(b.status) || a.book.year - b.book.year);
}

function schoolRouteCard() {
  const card = document.createElement("div");
  card.className = "book-card author-card school-route-card";
  const tagged = state.books.filter((book) => Array.isArray(book.curriculum)).length;
  card.innerHTML = `
    <div class="book-icon">\u{1F393}</div>
    <h3>Schoolroute</h3>
    <p class="author-work-count">${tagged} teksten voor Latijn en Grieks op school</p>
  `;
  card.addEventListener("click", () => {
    state.libraryGroupKey = SCHOOL_ROUTE_KEY;
    renderLibrary();
  });
  return card;
}

function schoolRouteSelect(name, options, value, onChange) {
  const label = document.createElement("label");
  label.className = "school-route-filter";
  const select = document.createElement("select");
  select.name = name;
  options.forEach((option) => {
    const el = document.createElement("option");
    el.value = option.value;
    el.textContent = option.label;
    select.appendChild(el);
  });
  select.value = value;
  select.addEventListener("change", () => onChange(select.value));
  label.appendChild(select);
  return label;
}

function renderSchoolRoute(grid) {
  const filters = loadSchoolRouteFilters();
  const update = (key) => (value) => {
    saveSchoolRouteFilters({ ...filters, [key]: value });
    renderLibrary();
  };

  const heading = document.createElement("div");
  heading.className = "catalogue-heading school-route-heading";
  heading.innerHTML = `<h1>Schoolroute</h1><p>Welke auteurs en genres het leerplan vraagt. Een tekst hier is geen opgelegde passage: de leerkracht kiest.</p>`;
  const controls = document.createElement("div");
  controls.className = "school-route-controls";
  controls.append(
    schoolRouteSelect("profile", SCHOOL_PROFILES, filters.profile, update("profile")),
    schoolRouteSelect("stage", SCHOOL_STAGES, filters.stage, update("stage")),
    schoolRouteSelect("lang", SCHOOL_LANGS, filters.lang, update("lang")),
  );
  heading.appendChild(controls);
  grid.appendChild(heading);

  const matches = schoolRouteBooks(state.books, filters);
  if (!matches.length) {
    const empty = document.createElement("p");
    empty.className = "school-route-empty";
    empty.textContent = "Nog geen teksten voor deze keuze.";
    grid.appendChild(empty);
    return;
  }

  matches.forEach(({ book, status, genres, networks }) => {
    const idx = state.books.indexOf(book);
    const total = book.chapters.length;
    const done = completedChapterSet(book).size;
    const pct = Math.round((done / total) * 100);
    const card = document.createElement("div");
    card.className = `book-card school-route-book school-status-${status}`;
    if (done === total) card.classList.add("book-done");
    const genreLabels = genres.map((genre) => SCHOOL_GENRES[genre] || genre).join(" · ");
    const networkLabel = filters.profile === "both" ? networks.map((n) => (n === "kov" ? "KOV" : "GO!")).join(" + ") : "";
    card.innerHTML = `
      <span class="school-status">${SCHOOL_STATUS[status]}</span>
      <h3>${workDisplayTitle(book)}</h3>
      <p class="book-short-title">${book.author}${networkLabel ? ` · ${networkLabel}` : ""}</p>
      <div class="book-meta"><span>${genreLabels}</span><span>· ${done}/${total} ${total !== 1 ? "delen" : "deel"}</span></div>
      <div class="book-progress">
        <div class="progress-track"><div class="progress-bar" style="width: ${pct}%"></div></div>
        <span class="progress-text">${done === total ? "✓" : pct + "%"}</span>
      </div>
    `;
    card.addEventListener("click", () => {
      if (book.chapters.length > 1) {
        state.overviewBookIndex = idx;
        renderLibrary();
      } else {
        selectBook(idx, 0);
      }
    });
    grid.appendChild(card);
  });
}

/* ─── Own texts ─────────────────────────────────────────────────────────────
   A pupil pastes the passage from her own schoolbook (on an iPad, Live Text
   copies it straight from a photo). It is kept in this browser only: never
   in the shared progress Gist, never published. Latin words the dictionary
   lacks are analysed on the device by Whitaker's Words (own-text-latin.js);
   Greek relies on the forms the library already knows. */

const OWN_COLLECTION = "Eigen teksten";
const OWN_ID_PREFIX = "own-";

function loadOwnTexts() {
  try {
    const texts = JSON.parse(localStorage.getItem(STORAGE_KEYS.OWN_TEXTS) || "[]");
    return Array.isArray(texts) ? texts : [];
  } catch {
    return [];
  }
}

function saveOwnTexts(texts) {
  localStorage.setItem(STORAGE_KEYS.OWN_TEXTS, JSON.stringify(texts));
}

const isOwnBook = (book) => Boolean(book?.own);

// Pasted text breaks lines where the page did, not where sentences end:
// rejoin it (mending hyphenated breaks), then cut at sentence ends. Verse
// keeps its lines. Greek also ends sentences with ; (question) and · .
function splitOwnText(text, lang, keepLines) {
  const clean = String(text || "").replace(/\r/g, "").trim();
  if (keepLines) return clean.split("\n").map((line) => line.trim()).filter(Boolean);
  const flowing = clean.replace(/-\n(?=\p{Ll})/gu, "").replace(/\s*\n\s*/g, " ");
  // A closing quote or bracket may follow the stop: clamat: "Porta saccos!" Sed …
  const ends = lang === "greek" ? /(?<=[.!?;·;]["”’»)]?)\s+/u : /(?<=[.!?]["”’»)]?)\s+/u;
  return flowing.split(ends).map((sentence) => sentence.trim()).filter(Boolean);
}

function ownTextToBook(text) {
  return {
    id: text.id,
    title: text.title,
    author: OWN_COLLECTION,
    collection: OWN_COLLECTION,
    lang: text.lang,
    year: new Date(text.createdAt).getFullYear(),
    shortTitle: "Alleen op dit toestel",
    own: true,
    chapters: [{
      title: text.title,
      startLine: 1,
      lines: splitOwnText(text.text, text.lang, text.keepLines),
      translationCreditLanguage: "Eigen tekst",
      translationCredit: "Alleen op dit toestel bewaard."
    }]
  };
}

function addOwnText({ title, lang, text, keepLines }) {
  const record = {
    id: `${OWN_ID_PREFIX}${Date.now().toString(36)}`,
    title: title.trim() || "Mijn tekst",
    lang,
    text,
    keepLines: Boolean(keepLines),
    createdAt: new Date().toISOString()
  };
  saveOwnTexts([...loadOwnTexts(), record]);
  state.books.push(ownTextToBook(record));
  return state.books.length - 1;
}

function deleteOwnText(id) {
  saveOwnTexts(loadOwnTexts().filter((text) => text.id !== id));
  const index = state.books.findIndex((book) => book.id === id);
  if (index < 0) return;
  state.books.splice(index, 1);
  delete state.completed[id];
  saveCompletedToStorage();
  if (state.currentBookIndex >= state.books.length) state.currentBookIndex = 0;
}

function restoreOwnLatinCache() {
  try {
    const cached = JSON.parse(localStorage.getItem(STORAGE_KEYS.OWN_LATIN_CACHE) || "{}");
    if (typeof LATIN_DICT !== "undefined") {
      for (const [key, entry] of Object.entries(cached)) if (!LATIN_DICT[key]) LATIN_DICT[key] = entry;
    }
  } catch {
    // A damaged cache only costs a re-analysis.
  }
}

function unknownWords(book) {
  const words = new Set();
  for (const line of book.chapters.flatMap((chapter) => chapter.lines)) {
    for (const part of line.split(/\s+/)) {
      const { word } = splitIntoWordAndPunctuation(part);
      if (/\p{L}/u.test(word) && !getDictionaryEntry(word, book.lang)) words.add(normaliseLookupKey(word));
    }
  }
  return [...words];
}

function wordCoverage(book) {
  let known = 0;
  let total = 0;
  for (const line of book.chapters.flatMap((chapter) => chapter.lines)) {
    for (const part of line.split(/\s+/)) {
      const { word } = splitIntoWordAndPunctuation(part);
      if (!/\p{L}/u.test(word)) continue;
      total += 1;
      if (getDictionaryEntry(word, book.lang)) known += 1;
    }
  }
  return { known, total };
}

function setOwnTextStatus(book, status) {
  const { known, total } = wordCoverage(book);
  book.chapters[0].translationCredit = `${status ? `${status} ` : ""}${known} van ${total} woorden aanklikbaar. Alleen op dit toestel bewaard.`;
}

// Analyse the Latin words the dictionaries lack, then redraw if still open.
async function completeOwnLatinText(bookIndex) {
  const book = state.books[bookIndex];
  if (!isOwnBook(book) || book.lang !== "latin") return;
  const missing = unknownWords(book);
  if (!missing.length) return;
  setOwnTextStatus(book, "Woorden worden geanalyseerd…");
  let analysed = {};
  try {
    const { analyseLatinWords } = await import("./own-text-latin.js");
    analysed = await analyseLatinWords(missing);
  } catch (error) {
    console.warn("Latin analysis unavailable:", error);
    setOwnTextStatus(book, "Analyse niet beschikbaar (offline?).");
  }
  Object.assign(LATIN_DICT, analysed);
  try {
    const cached = JSON.parse(localStorage.getItem(STORAGE_KEYS.OWN_LATIN_CACHE) || "{}");
    localStorage.setItem(STORAGE_KEYS.OWN_LATIN_CACHE, JSON.stringify({ ...cached, ...analysed }));
  } catch {
    // Storage full: the analysis still applies for this session.
  }
  setOwnTextStatus(book, "");
  if (state.currentBookIndex === bookIndex && isReaderOpen()) renderChapter();
}

function renderOwnTextForm(grid) {
  const form = document.createElement("form");
  form.className = "own-text-form";
  form.innerHTML = `
    <h2>Eigen tekst toevoegen</h2>
    <p class="own-text-hint">Plak de tekst uit je handboek. Op een iPad: houd je vinger op de tekst in een foto
      (Live Text), kies <em>Kopieer</em> en plak hier. De tekst blijft alleen op dit toestel.</p>
    <label>Titel <input name="title" maxlength="80" placeholder="bv. Les 7 — De Gallische oorlog"></label>
    <label>Taal
      <select name="lang">
        <option value="latin">Latijn — elk woord wordt geanalyseerd</option>
        <option value="greek">Grieks — alleen woorden die al in de bibliotheek staan</option>
      </select>
    </label>
    <label>Tekst <textarea name="text" rows="10" required placeholder="Gallia est omnis divisa in partes tres…"></textarea></label>
    <label class="own-text-check"><input type="checkbox" name="keepLines"> Poëzie: regels behouden</label>
    <div class="own-text-actions">
      <button type="submit" class="btn">Opslaan en lezen</button>
      <button type="button" class="btn own-text-cancel">Annuleren</button>
    </div>
  `;
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const data = new FormData(form);
    if (!String(data.get("text") || "").trim()) return;
    const index = addOwnText({
      title: String(data.get("title") || ""),
      lang: String(data.get("lang")),
      text: String(data.get("text")),
      keepLines: data.get("keepLines") === "on"
    });
    state.ownTextFormOpen = false;
    selectBook(index, 0);
  });
  form.querySelector(".own-text-cancel").addEventListener("click", () => {
    state.ownTextFormOpen = false;
    renderLibrary();
  });
  grid.appendChild(form);
  form.querySelector("textarea").focus();
}

function ownTextAddCard() {
  const card = document.createElement("div");
  card.className = "book-card author-card own-text-add";
  card.innerHTML = `
    <div class="book-icon">\u{270F}\u{FE0F}</div>
    <h3>Eigen tekst toevoegen</h3>
    <p class="author-work-count">Plak een tekst uit je handboek</p>
  `;
  card.addEventListener("click", () => {
    state.ownTextFormOpen = true;
    renderLibrary();
  });
  return card;
}

function workDisplayTitle(book) {
  const separators = [" — ", " - "];
  for (const separator of separators) {
    if (book.title.includes(separator)) return book.title.split(separator).slice(1).join(separator);
  }
  return book.title;
}

function selectBook(idx, chapterIndex, lineIndex = 0, { syncAfterPlacement = true } = {}) {
  const book = state.books[idx];
  const defaultChapterIndex = Number.isInteger(book.defaultChapterIndex)
    ? book.defaultChapterIndex
    : firstUncompletedChapter(book);

  state.currentBookIndex = idx;
  state.currentChapterIndex = Number.isInteger(chapterIndex) && book.chapters[chapterIndex]
    ? chapterIndex
    : defaultChapterIndex;
  state.currentPageIndex = 0;
  state.currentLineIndex = Number.isInteger(lineIndex) && lineIndex >= 0 ? lineIndex : 0;
  pendingPageEdge = null;

  const splash = document.getElementById("splash-screen");
  const workspace = document.getElementById("app-workspace");
  if (splash) splash.setAttribute("hidden", "");
  if (workspace) workspace.removeAttribute("hidden");
  document.body.classList.add("reader-mode");

  const backBtn = document.getElementById("back-btn");
  if (backBtn) {
    backBtn.style.display = "block";
    const group = libraryGroups(state.books).find((item) => item.key === libraryGroupKey(book));
    backBtn.textContent = book.chapters.length > 1 ? "← Overzicht" : `← ${group?.label || book.author}`;
  }

  // Populate chapter selector
  const chSelect = document.getElementById("chapter-select");
  if (chSelect) {
    chSelect.innerHTML = "";
    book.chapters.forEach((ch, ci) => {
      const opt = document.createElement("option");
      opt.value = ci;
      opt.textContent = ch.title || `Hoofdstuk ${ci + 1}`;
      chSelect.appendChild(opt);
    });
    chSelect.value = state.currentChapterIndex;
  }

  renderChapter({ syncAfterPlacement });
  updateHeaderContext();
  updateScansionControl(book);
  showFocusHeader();
  if (isOwnBook(book)) {
    setOwnTextStatus(book, "");
    completeOwnLatinText(idx);
  }
}

/* ─── Chapter Renderer ──────────────────────────────────────────────────── */

// Imported books ship their dependency parses as a separate file; fetch it on
// first open and re-render once the parses arrive. Reading never waits on it.
function loadBookSyntax(book) {
  return fetch(book.syntaxUrl)
    .then((response) => (response.ok ? response.json() : Promise.reject(new Error(`HTTP ${response.status}`))))
    .then((parses) => {
      parses.forEach((parse, index) => {
        if (parse && book.chapters[index]) book.chapters[index].syntax = parse;
      });
      return true;
    })
    .catch((error) => {
      console.warn(`Syntax for ${book.id} unavailable`, error);
      return false;
    });
}

function renderChapter({ syncAfterPlacement = false } = {}) {
  const renderGeneration = ++readerRenderGeneration;
  clearTimeout(resizeTimer);
  stopScansionPlayback();
  const book = state.books[state.currentBookIndex];
  const ch = book.chapters[state.currentChapterIndex];
  const bookIndex = state.currentBookIndex;
  const chapterIndex = state.currentChapterIndex;
  const content = document.getElementById("reader-content");
  if (!content) return;
  if (book.syntaxUrl && !book.syntaxLoad) {
    book.syntaxLoad = loadBookSyntax(book).then((loaded) => {
      if (loaded && state.books[state.currentBookIndex] === book && isReaderOpen()) renderChapter();
    });
  }
  updateHeaderContext();
  updateScansionControl(book);
  showFocusHeader();
  const scansionEnabled = Boolean(state.scansion && typeof LatinScansion !== "undefined" && LatinScansion.bookMeter(book));
  const startLine = Number.isInteger(ch.startLine) ? ch.startLine : 1;
  const translationTracks = [
    { language: "EN", lines: ch.translationEn },
    { language: "NL", lines: ch.translationNl },
  ];

  if (ch.translation) {
    translationTracks.push({
      language: ch.translationLanguage || "NL",
      lines: ch.translation,
    });
  }

  const usableTranslationTracks = translationTracks.filter((track) =>
    ch.lines.some((line, lineIdx) => {
      const translation = track.lines?.[lineIdx];
      return translation && translation.trim() !== line.trim();
    })
  );

  content.innerHTML = "";
  const wrapper = document.createElement("div");
  wrapper.id = "chunks-inner";
  content.appendChild(wrapper);

  const intro = document.createElement("section");
  intro.className = "chapter-intro";

  // Title row
  const titleRow = document.createElement("div");
  titleRow.className = "chapter-row-title chapter-banner";

  const kicker = document.createElement("p");
  kicker.className = "chapter-kicker";
  kicker.textContent = workDisplayTitle(book);
  titleRow.appendChild(kicker);

  const heading = document.createElement("h2");
  heading.textContent = ch.title || "Tekst";
  titleRow.appendChild(heading);

  const progress = document.createElement("p");
  progress.className = "chapter-progress";
  progress.textContent = `Chapter ${state.currentChapterIndex + 1} of ${book.chapters.length}`;
  titleRow.appendChild(progress);
  intro.appendChild(titleRow);

  if (ch.translationCredit) {
    const credit = document.createElement("p");
    credit.className = "translation-credit";
    credit.append(`${ch.translationCreditLanguage || "Vertaling"}: `);

    if (ch.translationUrl) {
      const link = document.createElement("a");
      link.href = ch.translationUrl;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = ch.translationCredit;
      credit.appendChild(link);
    } else {
      credit.append(ch.translationCredit);
    }

    intro.appendChild(credit);
  }

  wrapper.appendChild(intro);

  if (!usableTranslationTracks.length) {
    const notice = document.createElement("p");
    notice.className = "translation-notice";
    notice.textContent = "Vertaling nog niet beschikbaar.";
    wrapper.appendChild(notice);
  }

  // Render parallel lines
  ch.lines.forEach((line, lineIdx) => {
    const row = document.createElement("div");
    row.className = "chunk-row";
    row.dataset.lineIndex = String(lineIdx);
    const currentLineNumber = startLine + lineIdx;
    const speaker = ch.speakers?.find(({ start, end }) =>
      currentLineNumber >= start && currentLineNumber <= end
    );
    const previousSpeaker = ch.speakers?.find(({ start, end }) =>
      currentLineNumber - 1 >= start && currentLineNumber - 1 <= end
    );

    if (speaker && speaker.name !== previousSpeaker?.name) {
      const speakerLabel = document.createElement("div");
      speakerLabel.className = "speaker-label";
      speakerLabel.textContent = speaker.name;
      row.appendChild(speakerLabel);
    }

    const lineNumber = document.createElement("span");
    lineNumber.className = "line-number";
    // Verse whose source prints lyric passages as fewer, longer rows carries
    // its true line numbers; speaker ranges still count rows from startLine.
    lineNumber.textContent = ch.lineNumbers?.[lineIdx] ?? currentLineNumber;
    lineNumber.setAttribute("aria-hidden", "true");
    row.appendChild(lineNumber);

    // Original line with interactive word wrapping
    const lineMeter = scansionEnabled ? LatinScansion.lineMeter(book, ch, lineIdx) : null;
    const scansion = lineMeter ? LatinScansion.scanLine(line, lineMeter) : null;
    if (scansion) {
      row.dataset.meter = scansion.meter;
      const playBtn = document.createElement("button");
      playBtn.type = "button";
      playBtn.className = "line-play-btn";
      playBtn.textContent = "▶";
      playBtn.title = "Hear this verse's 2:1 quantitative rhythm";
      playBtn.setAttribute("aria-label", `Play rhythm for line ${currentLineNumber}`);
      playBtn.addEventListener("click", (event) => {
        event.stopPropagation();
        toggleLineScansionPlayback(row);
      });
      row.appendChild(playBtn);

      if (usableTranslationTracks.length) {
        const senseBtn = document.createElement("button");
        senseBtn.type = "button";
        senseBtn.className = "line-sense-btn";
        senseBtn.textContent = "sense";
        senseBtn.title = "Peek at this line's translation";
        senseBtn.setAttribute("aria-expanded", "false");
        senseBtn.addEventListener("click", (event) => {
          event.stopPropagation();
          const open = row.classList.toggle("peek-translation");
          senseBtn.setAttribute("aria-expanded", String(open));
        });
        row.appendChild(senseBtn);
      }
    }
    const origEl = document.createElement("div");
    origEl.className = "original-line";
    origEl.innerHTML = renderInteractiveLine(line, book.lang, ch.syntax?.[lineIdx], scansion);
    row.appendChild(origEl);

    if (scansion?.patternLabel) {
      const patternEl = document.createElement("div");
      patternEl.className = "scansion-pattern";
      const beatSpan = document.createElement("span");
      beatSpan.className = "scansion-beats";
      beatSpan.textContent = scansion.beatBar || scansion.patternLabel;
      patternEl.appendChild(beatSpan);
      if (scansion.rhythmFeel) {
        const feelSpan = document.createElement("span");
        feelSpan.className = "scansion-feel";
        const notes = [];
        if (scansion.hiatusCount > 0) notes.push("hiatus");
        if (scansion.patternLabel.includes("hypermetric")) notes.push("hypermetric");
        feelSpan.textContent = notes.length ? `${scansion.rhythmFeel} · ${notes.join(", ")}` : scansion.rhythmFeel;
        patternEl.appendChild(feelSpan);
      }
      row.appendChild(patternEl);
    }

    // Translation lines
    usableTranslationTracks.forEach((track) => {
      const transEl = document.createElement("div");
      transEl.className = `translation-line translation-${track.language.toLowerCase()}`;

      const label = document.createElement("span");
      label.className = "translation-language";
      label.textContent = track.language;
      transEl.appendChild(label);
      transEl.append(track.lines?.[lineIdx] || "");

      row.appendChild(transEl);
    });

    wrapper.appendChild(row);
  });

  wrapper.appendChild(buildCompletionFooter(book));

  // Recalc page dimensions only for the chapter this render produced.
  setTimeout(() => {
    if (renderGeneration !== readerRenderGeneration ||
        bookIndex !== state.currentBookIndex ||
        chapterIndex !== state.currentChapterIndex) return;
    // A fresh render starts scrolled to the top, so measuring the visible row
    // would always report the chapter start. Anchor on the requested line
    // (restored progress, an example jump) and measure only when there is none.
    recalcPages({ anchorLineIndex: state.currentLineIndex > 0 ? state.currentLineIndex : captureReadingAnchor() });
    if (syncAfterPlacement && renderGeneration === readerRenderGeneration &&
        bookIndex === state.currentBookIndex && chapterIndex === state.currentChapterIndex) {
      syncProgressToGist().catch(err => console.log("Gist sync skipped:", err.message));
    }
  }, 50);
}

/* ─── Chapter Completion Footer ─────────────────────────────────────────── */

function buildCompletionFooter(book) {
  const ci = state.currentChapterIndex;
  const footer = document.createElement("div");
  footer.className = "chapter-complete-footer";

  const render = () => {
    const done = isChapterCompleted(book, ci);
    const set = completedChapterSet(book);
    const allDone = set.size === book.chapters.length;
    const nextIdx = book.chapters.findIndex((_, i) => !set.has(i) && i !== ci);
    footer.innerHTML = "";

    const btn = document.createElement("button");
    btn.className = "btn complete-btn" + (done ? " complete-btn-done" : "");
    btn.textContent = done ? "✓ Gelezen" : "Markeer als gelezen";
    btn.addEventListener("click", () => {
      const nowDone = !isChapterCompleted(book, ci);
      setChapterCompleted(book, ci, nowDone);
      if (nowDone) {
        const allNow = completedChapterSet(book).size === book.chapters.length;
        launchConfetti(btn, allNow ? 180 : 70);
      }
      render();
    });
    footer.appendChild(btn);

    if (done && allDone) {
      const msg = document.createElement("span");
      msg.className = "complete-all-msg";
      msg.textContent = `\u{1F3C6} ${workDisplayTitle(book)} voltooid!`;
      footer.appendChild(msg);
    } else if (done && nextIdx >= 0) {
      const next = document.createElement("button");
      next.className = "btn next-chapter-btn";
      next.textContent = `Volgende: ${book.chapters[nextIdx].title || `Deel ${nextIdx + 1}`} →`;
      next.addEventListener("click", () => {
        state.currentChapterIndex = nextIdx;
        state.currentPageIndex = 0;
        state.currentLineIndex = 0;
        pendingPageEdge = "first";
        const chSelect = document.getElementById("chapter-select");
        if (chSelect) chSelect.value = nextIdx;
        renderChapter({ syncAfterPlacement: true });
        document.querySelector(".reader-pane")?.scrollTo({ top: 0 });
      });
      footer.appendChild(next);
    }
  };

  render();
  return footer;
}

/* ─── Confetti ──────────────────────────────────────────────────────────── */

let confettiCanvas = null;
let confettiParticles = [];
let confettiFrame = null;

function launchConfetti(originEl, count = 70) {
  if (!confettiCanvas) {
    confettiCanvas = document.createElement("canvas");
    confettiCanvas.className = "confetti-canvas";
    document.body.appendChild(confettiCanvas);
  }
  confettiCanvas.width = window.innerWidth;
  confettiCanvas.height = window.innerHeight;
  const rect = originEl.getBoundingClientRect();
  const ox = rect.left + rect.width / 2;
  const oy = rect.top + rect.height / 2;
  const colors = ["#f59e0b", "#6366f1", "#f3eada", "#e0592a", "#7cc47f"];
  for (let i = 0; i < count; i++) {
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.2;
    const speed = 5 + Math.random() * 9;
    confettiParticles.push({
      x: ox, y: oy,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      size: 4 + Math.random() * 5,
      color: colors[i % colors.length],
      rot: Math.random() * Math.PI,
      vr: (Math.random() - 0.5) * 0.3,
      opacity: 1,
    });
  }
  if (!confettiFrame) confettiFrame = requestAnimationFrame(confettiLoop);
}

function confettiLoop() {
  const ctx = confettiCanvas.getContext("2d");
  ctx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
  confettiParticles.forEach((p) => {
    p.x += p.vx;
    p.y += p.vy;
    p.vy += 0.25;
    p.vx *= 0.99;
    p.rot += p.vr;
    p.opacity -= 0.012;
  });
  confettiParticles = confettiParticles.filter((p) => p.opacity > 0 && p.y < confettiCanvas.height + 20);
  for (const p of confettiParticles) {
    ctx.save();
    ctx.globalAlpha = p.opacity;
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot);
    ctx.fillStyle = p.color;
    ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6);
    ctx.restore();
  }
  confettiFrame = confettiParticles.length ? requestAnimationFrame(confettiLoop) : null;
  if (!confettiFrame) {
    const ctx2 = confettiCanvas.getContext("2d");
    ctx2.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
  }
}

/* ─── Page Navigation ──────────────────────────────────────────────────────── */

function updatePageIndicator() {
  const indicator = document.getElementById("page-indicator");
  if (indicator) indicator.textContent = `${state.currentPageIndex + 1} / ${state.totalPages}`;
}

function lastLineInNodes(nodes) {
  for (let nodeIndex = nodes.length - 1; nodeIndex >= 0; nodeIndex -= 1) {
    const rows = Array.from(nodes[nodeIndex].querySelectorAll(".chunk-row[data-line-index]"));
    for (let rowIndex = rows.length - 1; rowIndex >= 0; rowIndex -= 1) {
      const lineIndex = Number(rows[rowIndex].dataset.lineIndex);
      if (Number.isInteger(lineIndex) && lineIndex >= 0) return lineIndex;
    }
  }
  return null;
}

function showPagedPage(index) {
  const pane = document.querySelector(".reader-pane");
  const pages = Array.from(document.querySelectorAll("#chunks-inner > .reader-page"));
  if (!pane || !pages.length) return;

  const targetIndex = Math.min(pages.length - 1, Math.max(0, Number(index) || 0));
  pages.forEach((page, pageIndex) => {
    page.hidden = pageIndex !== targetIndex;
  });

  state.currentPageIndex = targetIndex;
  const targetPage = pages[targetIndex];
  const lineIndex = firstLineOnPage(targetPage);
  if (lineIndex !== null) state.currentLineIndex = lineIndex;
  else if (targetPage.querySelector(".chapter-complete-footer") && !targetPage.querySelector(".chapter-intro")) {
    state.currentLineIndex = lastLineInNodes(pages.slice(0, targetIndex)) ?? 0;
  }
  pane.scrollTop = 0;
  updatePageIndicator();
}

function pageGroupsStartingAtAnchor(groups, anchorLineIndex, pageEdge = pendingPageEdge) {
  if (anchorLineIndex === CHAPTER_INTRO_ANCHOR || anchorLineIndex === CHAPTER_FOOTER_ANCHOR ||
      !Number.isInteger(anchorLineIndex) || anchorLineIndex <= 0 ||
      pageEdge === "first" || pageEdge === "last") {
    return groups;
  }

  const groupIndex = groups.findIndex((group) => group.some((block) => (
    block.classList?.contains("chunk-row") && Number(block.dataset?.lineIndex) === anchorLineIndex
  )));
  if (groupIndex < 0) return groups;

  const group = groups[groupIndex];
  const blockIndex = group.findIndex((block) => (
    block.classList?.contains("chunk-row") && Number(block.dataset?.lineIndex) === anchorLineIndex
  ));
  if (blockIndex <= 0) return groups;

  return [
    ...groups.slice(0, groupIndex),
    group.slice(0, blockIndex),
    group.slice(blockIndex),
    ...groups.slice(groupIndex + 1),
  ];
}

function composeReaderPages(anchorLineIndex = state.currentLineIndex) {
  const pane = document.querySelector(".reader-pane");
  const wrapper = document.getElementById("chunks-inner");
  if (!pane || !wrapper) return;

  unwrapReaderPages(wrapper);
  const pageHeight = usablePageHeight(pane);
  if (!Number.isFinite(pageHeight) || pageHeight <= 0) {
    throw new RangeError("usable page height must be positive");
  }

  const blocks = Array.from(wrapper.children);
  const heights = new Map(blocks.map((block) => [block, outerBlockHeight(block)]));
  const measure = (block) => heights.get(block);
  const packedGroups = ReaderPagination.packBlocks(blocks, pageHeight, measure);
  const groups = pageGroupsStartingAtAnchor(packedGroups, anchorLineIndex);
  try {
    const fragment = document.createDocumentFragment();

    groups.forEach((group, pageIndex) => {
      const page = document.createElement("section");
      page.className = "reader-page";
      page.dataset.pageIndex = String(pageIndex);
      page.style.height = `${pageHeight}px`;
      page.classList.toggle("reader-page-oversized", group.some((block) => measure(block) > pageHeight));
      group.forEach((block) => page.appendChild(block));
      fragment.appendChild(page);
    });
    wrapper.replaceChildren(fragment);
  } catch (error) {
    try {
      wrapper.replaceChildren(...blocks);
    } catch (_restoreError) {
      // Preserve the composition error for recalcPages to handle.
    }
    throw error;
  }

  state.totalPages = groups.length;
  const targetIndex = pendingPageEdge === "last"
    ? groups.length - 1
    : pendingPageEdge === "first"
      ? 0
      : anchorLineIndex === CHAPTER_INTRO_ANCHOR
        ? 0
        : anchorLineIndex === CHAPTER_FOOTER_ANCHOR
          ? groups.length - 1
          : ReaderPagination.pageIndexForLine(groups, anchorLineIndex);
  if (anchorLineIndex === CHAPTER_INTRO_ANCHOR) state.currentLineIndex = 0;
  pendingPageEdge = null;
  showPagedPage(targetIndex);
}

function recalcPages({ anchorLineIndex = captureReadingAnchor() } = {}) {
  const pane = document.querySelector(".reader-pane");
  const content = document.querySelector(".reader-content");
  const wrapper = document.getElementById("chunks-inner");
  if (!pane || !content || !wrapper) return;
  if (pane.clientHeight === 0 && state.readingMode !== "paged") return;

  if (state.readingMode === "paged") {
    try {
      composeReaderPages(anchorLineIndex);
      return;
    } catch (error) {
      console.warn("Paged reader unavailable; using continuous layout:", error);
      state.readingMode = "continuous";
      document.body.classList.remove("paged-reader");
      updateReadingModeControl(Boolean(tabletTouchMedia?.matches));
    }
  }

  unwrapReaderPages(wrapper);
  if (pane.clientHeight === 0) {
    state.totalPages = 1;
    state.currentPageIndex = 0;
    updatePageIndicator();
    return;
  }
  state.totalPages = Math.max(1, Math.ceil(content.scrollHeight / pane.clientHeight));
  const maxScrollTop = Math.max(0, content.scrollHeight - pane.clientHeight);
  const clampScrollTop = (value) => Math.min(maxScrollTop, Math.max(0, Number(value) || 0));
  const introAnchor = anchorLineIndex === CHAPTER_INTRO_ANCHOR;
  const footerAnchor = anchorLineIndex === CHAPTER_FOOTER_ANCHOR;
  const validAnchor = Number.isInteger(anchorLineIndex) && anchorLineIndex >= 0;
  const row = validAnchor
    ? wrapper.querySelector(`.chunk-row[data-line-index="${anchorLineIndex}"]`)
    : null;

  if (pendingPageEdge === "first") {
    pane.scrollTop = 0;
    pendingPageEdge = null;
  } else if (pendingPageEdge === "last") {
    pane.scrollTop = maxScrollTop;
    pendingPageEdge = null;
  } else if (introAnchor) {
    pane.scrollTop = 0;
  } else if (footerAnchor) {
    pane.scrollTop = maxScrollTop;
  } else {
    pane.scrollTop = clampScrollTop(row
      ? row.getBoundingClientRect().top - wrapper.getBoundingClientRect().top
      : pane.scrollTop);
  }

  if (introAnchor) {
    state.currentLineIndex = 0;
  } else if (footerAnchor) {
    state.currentLineIndex = lastLineInNodes([wrapper]) ?? 0;
  } else if (row) {
    state.currentLineIndex = anchorLineIndex;
  } else {
    const currentLineIsValid = Number.isInteger(state.currentLineIndex) && state.currentLineIndex >= 0 &&
      wrapper.querySelector(`.chunk-row[data-line-index="${state.currentLineIndex}"]`);
    if (!currentLineIsValid) {
      const paneTop = pane.getBoundingClientRect().top;
      const visibleRow = Array.from(wrapper.querySelectorAll(".chunk-row[data-line-index]"))
        .find((candidate) => candidate.getBoundingClientRect().bottom > paneTop);
      const visibleLineIndex = Number(visibleRow?.dataset.lineIndex);
      state.currentLineIndex = Number.isInteger(visibleLineIndex) && visibleLineIndex >= 0 ? visibleLineIndex : 0;
    }
  }
  state.currentPageIndex = Math.min(
    state.totalPages - 1,
    Math.max(0, Math.round(pane.scrollTop / pane.clientHeight))
  );
  updatePageIndicator();
}

function prevPage() {
  if (state.readingMode === "paged") {
    navigatePaged(-1);
    return;
  }
  if (state.currentPageIndex > 0) {
    state.currentPageIndex--;
    translatePane();
    syncProgressToGist().catch(err => console.log("Gist sync skipped:", err.message));
  }
}

function nextPage() {
  if (state.readingMode === "paged") {
    navigatePaged(1);
    return;
  }
  if (state.currentPageIndex < state.totalPages - 1) {
    state.currentPageIndex++;
    translatePane();
    syncProgressToGist().catch(err => console.log("Gist sync skipped:", err.message));
  }
}

function navigatePaged(direction) {
  const book = state.books[state.currentBookIndex];
  const decision = ReaderPagination.navigationDecision({
    direction,
    pageIndex: state.currentPageIndex,
    totalPages: state.totalPages,
    chapterIndex: state.currentChapterIndex,
    chapterCount: book?.chapters.length,
  });
  if (decision.type === "none") return;

  if (decision.type === "page") {
    showPagedPage(decision.pageIndex);
    syncProgressToGist().catch(err => console.log("Gist sync skipped:", err.message));
  } else {
    state.currentChapterIndex = decision.chapterIndex;
    state.currentPageIndex = 0;
    state.currentLineIndex = 0;
    pendingPageEdge = decision.edge;
    const chSelect = document.getElementById("chapter-select");
    if (chSelect) chSelect.value = decision.chapterIndex;
    renderChapter({ syncAfterPlacement: true });
  }
}

function translatePane() {
  const pane = document.querySelector(".reader-pane");
  if (!pane) return;

  if (state.readingMode === "paged") {
    showPagedPage(state.currentPageIndex);
    return;
  }

  pane.scrollTo({
    top: state.currentPageIndex * pane.clientHeight,
    behavior: "smooth"
  });
  updatePageIndicator();
}

function syncPageFromScroll() {
  if (state.readingMode === "paged") return;
  const pane = document.querySelector(".reader-pane");
  if (!pane || pane.clientHeight === 0) return;

  const pageIndex = Math.min(
    state.totalPages - 1,
    Math.max(0, Math.round(pane.scrollTop / pane.clientHeight))
  );
  const capturedAnchor = captureReadingAnchor();
  const lineIndex = Number.isInteger(capturedAnchor) && capturedAnchor >= 0
    ? capturedAnchor
    : state.currentLineIndex;

  if (pageIndex === state.currentPageIndex && lineIndex === state.currentLineIndex) return;
  state.currentPageIndex = pageIndex;
  state.currentLineIndex = lineIndex;
  updatePageIndicator();

  clearTimeout(scrollSyncTimer);
  scrollSyncTimer = setTimeout(() => {
    syncProgressToGist().catch(err => console.log("Gist sync skipped:", err.message));
  }, 500);
}

function handleReaderPointerDown(event) {
  if (event.pointerType !== "touch") return;
  if (event.isPrimary === false) {
    readerPointerStart = null;
    return;
  }
  readerPointerStart = {
    pointerId: event.pointerId,
    clientX: event.clientX,
    clientY: event.clientY,
  };
}

function handleReaderPointerCancel() {
  readerPointerStart = null;
}

function handleReaderPointerUp(event) {
  const pointerStart = readerPointerStart;
  readerPointerStart = null;
  if (event.pointerType !== "touch" || event.isPrimary === false || !pointerStart ||
      event.pointerId !== pointerStart.pointerId) return;
  const distance = Math.hypot(event.clientX - pointerStart.clientX, event.clientY - pointerStart.clientY);
  if (distance > 14) return;
  if (state.readingMode !== "paged") return;
  if (ReaderPagination.isInteractiveTarget(event.target)) return;
  if (window.getSelection?.()?.toString()) return;
  const rect = event.currentTarget.getBoundingClientRect();
  const direction = ReaderPagination.pageTurnDirection(event.clientX, rect.left, rect.width);
  if (direction < 0) prevPage();
  if (direction > 0) nextPage();
}

function handleReaderKeydown(event) {
  if (state.readingMode !== "paged") return;
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (ReaderPagination.isInteractiveTarget(event.target) || ReaderPagination.isInteractiveTarget(document.activeElement)) return;
  if (event.key === "ArrowLeft") {
    event.preventDefault();
    prevPage();
  } else if (event.key === "ArrowRight") {
    event.preventDefault();
    nextPage();
  }
}

/* ─── Word Lookup Helpers ───────────────────────────────────────────────── */

function stripDiacritics(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .normalize("NFC");
}

function normaliseLookupKey(value) {
  return stripDiacritics(value)
    .toLowerCase()
    .replace(/['\u2019]/g, "")
    .replace(/^[^\p{L}\p{M}]+|[^\p{L}\p{M}]+$/gu, "");
}

function getDictionaryEntry(rawWord, lang) {
  const original = String(rawWord || "")
    .toLowerCase()
    .replace(/^[^\p{L}\p{M}]+|[^\p{L}\p{M}]+$/gu, "");
  const normalised = normaliseLookupKey(rawWord);
  // Lazy: each dictionary is a global from its own script tag.
  const dict = {
    greek: () => GREEK_DICT,
    latin: () => LATIN_DICT,
    old_english: () => OLD_ENGLISH_DICT,
    middle_dutch: () => MIDDLE_DUTCH_DICT,
    dutch: () => DUTCH_DICT,
    danish: () => DANISH_DICT,
  }[lang]?.();
  if (!dict) return null;
  return dict[original] || dict[normalised] || null;
}

/* ─── Core vocabulary ─────────────────────────────────────────────────────
   Dickinson College Commentaries core lists (generated/core-vocabulary.js):
   the 1,000 most frequent Latin words and 500 Greek. The first-degree
   curricula ask for about 800 Latin and 250 Greek words; `target` holds those. */

function coreVocabulary(lang) {
  return typeof CORE_VOCAB === "undefined" ? null : CORE_VOCAB[lang] || null;
}

function coreRankFor(rawWord, lang) {
  const core = coreVocabulary(lang);
  if (!core) return null;
  const original = String(rawWord || "").toLowerCase().replace(/^[^\p{L}\p{M}]+|[^\p{L}\p{M}]+$/gu, "");
  return core.forms[original] || core.forms[normaliseLookupKey(rawWord)] || null;
}

function coreWord(lang, rank) {
  const found = coreVocabulary(lang)?.words.find(([wordRank]) => wordRank === rank);
  return found ? { rank: found[0], headword: found[1], en: found[2], nl: found[3] } : null;
}

function saveOldEnglishLookupCache() {
  localStorage.setItem(STORAGE_KEYS.OLD_ENGLISH_CACHE, JSON.stringify(oldEnglishLookupCache));
}

async function lookupOldEnglishTOE(rawWord) {
  const key = normaliseLookupKey(rawWord);
  if (!key) return null;
  if (oldEnglishLookupCache[key]) return oldEnglishLookupCache[key];

  const url = `https://oldenglishthesaurus.arts.gla.ac.uk/category-selection?word=${encodeURIComponent(rawWord)}`;
  const res = await fetch(url, { credentials: "omit" });
  if (!res.ok) return null;
  const html = await res.text();
  const match = html.match(/<h4 class="catList">Word results:<\/h4>([\s\S]*?)<div id="jump">/i) ||
                html.match(/<h4 class="catList">Word results:<\/h4>([\s\S]*?)<div id="footer">/i);
  if (!match) return null;
  const block = match[1];
  const item = block.match(/<p class="cat(?:Odd|Even)">[\s\S]*?<span class="small">([^<]+)<\/span>[\s\S]*?<b>([^<]+)<\/b>/i);
  if (!item) return null;
  const category = item[1].replace(/\s+/g, " ").trim();
  const label = item[2].replace(/\s+/g, " ").trim();
  const entry = {
    lemma: rawWord,
    def: `${category}: ${label}`,
    grammar: "TOE",
  };
  oldEnglishLookupCache[key] = entry;
  saveOldEnglishLookupCache();
  return entry;
}

function splitIntoWordAndPunctuation(token) {
  const match = String(token).match(/^(\P{L}*)([\p{L}\p{M}]+(?:['\u2019][\p{L}\p{M}]+)?)(\P{L}*)$/u);
  if (!match) {
    return { before: "", word: String(token), after: "" };
  }
  return { before: match[1], word: match[2], after: match[3] };
}

function htmlEscape(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/* ─── Dutch grammar terms ───────────────────────────────────────────────────
   The Flemish classics curricula (KOV and GO!) teach the valentiegrammatica
   in Dutch: onderwerp, lijdend voorwerp, bijwoordelijke bepaling, and so on.
   Parser relations, UD features, Whitaker's Words codes and treebank tags are
   rendered in those terms so the popup speaks the language of the classroom. */

const UD_FEATURES_NL = {
  Case: { Nom: "nominatief", Gen: "genitief", Dat: "datief", Acc: "accusatief", Abl: "ablatief", Voc: "vocatief", Loc: "locatief" },
  Number: { Sing: "enkelvoud", Plur: "meervoud", Dual: "dualis" },
  Gender: { Masc: "mannelijk", Fem: "vrouwelijk", Neut: "onzijdig", Com: "gemeenslachtig" },
  Mood: { Ind: "indicatief", Sub: "coniunctivus", Imp: "imperatief", Opt: "optativus" },
  Voice: { Act: "actief", Pass: "passief", Mid: "medium" },
  Degree: { Pos: "stellende trap", Cmp: "vergrotende trap", Sup: "overtreffende trap", Abs: "overtreffende trap" },
  Definite: { Def: "bepaald", Ind: "onbepaald" },
  PronType: { Prs: "persoonlijk", Dem: "aanwijzend", Rel: "betrekkelijk", Int: "vragend", Ind: "onbepaald", Rcp: "wederkerig" },
  Person: { 1: "1e persoon", 2: "2e persoon", 3: "3e persoon" }
};

function parseUdFeatures(morph) {
  return Object.fromEntries(String(morph || "").split("|").filter(Boolean).map((pair) => pair.split("=")));
}

function udTenseNl(features, lang) {
  const { Tense: tense, Aspect: aspect } = features;
  if (lang === "latin") {
    if (tense === "Pqp") return "plusquamperfectum";
    if (tense === "Fut") return aspect === "Perf" ? "futurum exactum" : "futurum";
    if (tense === "Past") return aspect === "Perf" ? "perfectum" : "imperfectum";
    if (tense === "Pres") return "praesens";
  }
  // Greek parses mark the aorist and the imperfect alike as Past; the
  // dictionary line above the syntax box names the exact tense.
  return { Pres: "praesens", Past: "verleden tijd", Fut: "futurum", Pqp: "plusquamperfectum" }[tense] || "";
}

function udVerbFormNl(features, lang) {
  const form = features.VerbForm;
  if (form === "Part") {
    if (lang === "latin" && features.Aspect === "Prosp") return "participium futurum / gerundivum";
    if (lang === "latin" && features.Aspect === "Perf") return "participium perfectum";
    if (lang === "latin" && features.Aspect === "Imp") return "participium praesens";
    return "participium";
  }
  return { Inf: "infinitief", Ger: "gerundium", Gdv: "gerundivum", Sup: "supinum" }[form] || "";
}

function syntaxMorphNl(morph, lang) {
  const features = parseUdFeatures(morph);
  const parts = [
    udVerbFormNl(features, lang),
    features.VerbForm === "Fin" || features.VerbForm === "Inf" || features.VerbForm === "Part" ? udTenseNl(features, lang) : "",
    ...["Voice", "Mood", "Person", "Case", "Number", "Gender", "Degree", "Definite", "PronType"]
      .map((name) => UD_FEATURES_NL[name][features[name]] || "")
  ];
  return parts.filter(Boolean).join(" · ");
}

const SYNTAX_ROLES_NL = {
  nsubj: "onderwerp", "nsubj:pass": "onderwerp (passieve zin)", csubj: "onderwerpszin",
  obj: "lijdend voorwerp", iobj: "meewerkend voorwerp", obl: "bijwoordelijke bepaling",
  "obl:agent": "bijwoordelijke bepaling met rol handelende persoon", "obl:arg": "voorwerp",
  advmod: "bijwoordelijke bepaling", advcl: "bijwoordelijke bijzin",
  amod: "bijvoeglijke bepaling", det: "bijvoeglijke bepaling (lidwoord of voornaamwoord)",
  nmod: "bijvoeglijke bepaling", acl: "bijvoeglijke bepaling (participium of bijzin)",
  "acl:relcl": "betrekkelijke bijzin", appos: "bijstelling", vocative: "aanspreking",
  ccomp: "voorwerpszin", xcomp: "aanvulling bij het werkwoord (infinitief)",
  cop: "koppelwerkwoord", aux: "hulpwerkwoord", "aux:pass": "hulpwerkwoord van het passief",
  conj: "nevengeschikt aan", cc: "nevenschikkend voegwoord", mark: "onderschikkend voegwoord",
  case: "voorzetsel", nummod: "telwoord", flat: "deel van een naam", "flat:name": "deel van een naam",
  parataxis: "nevengeschikte zin", discourse: "partikel", fixed: "vaste uitdrukking",
  compound: "deel van een samenstelling", expl: "formeel onderwerp", punct: "leesteken"
};

function syntaxRoleNl(role, morph) {
  const features = parseUdFeatures(morph);
  if (role === "root") {
    if (features.VerbForm === "Fin") return "gezegde (persoonsvorm)";
    if (features.Case) return "naamwoordelijk gezegde";
    return "kern van de zin";
  }
  // Accusativus cum infinitivo: the parser makes the accusative the subject of the infinitive.
  if ((role === "nsubj" || role === "nsubj:pass") && features.Case === "Acc") return "onderwerp van de infinitiefzin (a.c.i.)";
  if (role === "ccomp" && features.VerbForm === "Inf") return "infinitiefzin (a.c.i.)";
  const base = SYNTAX_ROLES_NL[role] || SYNTAX_ROLES_NL[String(role).split(":")[0]] || role || "zinsdeel";
  const caseName = UD_FEATURES_NL.Case[features.Case];
  if ((role === "obl" || role === "nmod" || role === "obl:arg") && caseName) return `${base} (${caseName})`;
  return base;
}

// Whitaker's Words codes (Latin) and treebank tags (Greek) in the dictionary's grammar line.
const LATIN_CODES_NL = {
  N: "zn.", ADJ: "bn.", V: "ww.", VPAR: "participium", PRON: "vnw.", ADV: "bw.", PREP: "vz.",
  CONJ: "vw.", INTERJ: "tw.", NUM: "telw.", SUPINE: "supinum", GERUND: "gerundium",
  TACKON: "aanhangsel", ENCLITIC: "aanhangsel", SUFFIX: "achtervoegsel", PREFIX: "voorvoegsel",
  NOM: "nominatief", GEN: "genitief", DAT: "datief", ACC: "accusatief", ABL: "ablatief", VOC: "vocatief", LOC: "locatief",
  S: "enkelvoud", P: "meervoud", M: "mannelijk", F: "vrouwelijk", C: "mannelijk/vrouwelijk",
  PRES: "praesens", IMPF: "imperfectum", FUT: "futurum", PERF: "perfectum", PLUP: "plusquamperfectum", FUTP: "futurum exactum",
  ACTIVE: "actief", PASSIVE: "passief", IND: "indicatief", SUB: "coniunctivus", IMP: "imperatief", INF: "infinitief",
  POS: "stellende trap", COMP: "vergrotende trap", SUPER: "overtreffende trap",
  CARD: "hoofdtelwoord", ORD: "rangtelwoord", DIST: "verdeelgetal", DEP: "deponens", INDECL: "onverbuigbaar",
  PPL: "", X: ""
};

const GREEK_TAGS_NL = {
  noun: "zn.", verb: "ww.", adj: "bn.", pron: "vnw.", adv: "bw.", prep: "vz.", conj: "vw.", article: "lidwoord",
  partic: "partikel", interj: "tw.", num: "telw.", sg: "enkelvoud", pl: "meervoud", dual: "dualis",
  masc: "mannelijk", fem: "vrouwelijk", neut: "onzijdig", common: "mannelijk/vrouwelijk",
  nom: "nominatief", gen: "genitief", dat: "datief", acc: "accusatief", voc: "vocatief",
  pres: "praesens", imperf: "imperfectum", aor: "aoristus", perf: "perfectum", plup: "plusquamperfectum", fut: "futurum",
  act: "actief", mid: "medium", pass: "passief", mp: "medium-passief",
  ind: "indicatief", subj: "coniunctivus", opt: "optativus", imperat: "imperatief", inf: "infinitief", part: "participium",
  "1st": "1e persoon", "2nd": "2e persoon", "3rd": "3e persoon", comp: "vergrotende trap", superl: "overtreffende trap",
  irreg: "onregelmatig"
};

const LATIN_CODE_SLOTS = {
  case: ["NOM", "GEN", "DAT", "ACC", "ABL", "VOC", "LOC"], number: ["S", "P"], gender: ["M", "F", "C"],
  tense: ["PRES", "IMPF", "FUT", "PERF", "PLUP", "FUTP"], voice: ["ACTIVE", "PASSIVE"],
  mood: ["IND", "SUB", "IMP", "INF"], degree: ["POS", "COMP", "SUPER"]
};

function latinSegmentNl(segment) {
  const tokens = segment.trim().split(/\s+/);
  const pos = tokens[0];
  if (!pos || !(pos in LATIN_CODES_NL)) return segment.trim();  // a free-text note
  const slot = { other: [] };
  // Codes come first; from the first word that is not a code, the rest is a note.
  // "DAT/ABL", "M/F": alternatives within one slot, when a form is ambiguous.
  const isCode = (token) => token.split("/").every((part) => part in LATIN_CODES_NL || part === "N");
  const noteStart = tokens.findIndex((token, index) => index > 0 && !/^\d$/.test(token) && !isCode(token));
  const codes = noteStart > 0 ? tokens.slice(1, noteStart) : tokens.slice(1);
  if (noteStart > 0) slot.note = tokens.slice(noteStart).join(" ");
  codes.forEach((token, index) => {
    if (/^\d$/.test(token)) {
      // Whitaker gives declension and variant first; for verbs, the person follows the mood.
      if (pos === "N" && index === 0 && token >= "1" && token <= "5") slot.decl = `${token}e declinatie`;
      else if (pos === "V" && index >= 2 && token >= "1" && token <= "3") slot.person = `${token}e persoon`;
      return;
    }
    if (token === "N" && pos !== "V") { slot.gender = "onzijdig"; return; }
    if (token.includes("/")) {
      const parts = token.split("/");
      const name = Object.keys(LATIN_CODE_SLOTS).find((key) => LATIN_CODE_SLOTS[key].includes(parts[0])) ||
        (parts.includes("N") && pos !== "V" ? "gender" : null);
      const dutch = parts.map((part) => (part === "N" && pos !== "V" ? "onzijdig" : LATIN_CODES_NL[part])).filter(Boolean).join("/");
      if (name) slot[name] = dutch; else slot.other.push(dutch);
      return;
    }
    const name = Object.keys(LATIN_CODE_SLOTS).find((key) => LATIN_CODE_SLOTS[key].includes(token));
    if (name) slot[name] = LATIN_CODES_NL[token];
    else if (token in LATIN_CODES_NL) slot.other.push(LATIN_CODES_NL[token]);
    else slot.other.push(token);
  });
  const join = (...parts) => parts.filter(Boolean).join(" ");
  let groups;
  if (pos === "V") {
    groups = [LATIN_CODES_NL.V, join(slot.mood, slot.tense, slot.voice), join(slot.person, slot.number)];
  } else if (pos === "VPAR") {
    const name = slot.tense === "futurum" && slot.voice === "passief" ? "gerundivum" : join("participium", slot.tense, slot.voice);
    groups = [name, join(slot.case, slot.number, slot.gender)];
  } else if (pos === "PREP") {
    groups = [join(LATIN_CODES_NL.PREP, slot.case ? `+ ${slot.case}` : "")];
  } else {
    groups = [LATIN_CODES_NL[pos], slot.decl, join(slot.case, slot.number, slot.gender), slot.degree];
  }
  return [...groups, ...slot.other, slot.note].filter(Boolean).join(" · ");
}

function latinGrammarNl(code) {
  // "+" joins a word and its enclitic (quae + ne); ";" separates alternative analyses.
  return String(code).replace(/\bproper name\b/g, "eigennaam").split(/\s*;\s*/)
    .map((analysis) => analysis.split(/\s*\+\s*/).map(latinSegmentNl).filter(Boolean).join(" + "))
    .filter(Boolean).join(" of ");
}

function dutchGrammar(grammar, lang) {
  if (!grammar) return "";
  if (lang === "latin") return latinGrammarNl(grammar);
  if (lang === "greek") {
    return String(grammar).split(/\s+/).map((tag) => (tag in GREEK_TAGS_NL ? GREEK_TAGS_NL[tag] : tag)).join(" ");
  }
  return grammar;
}

function syntaxPastel(group) {
  let hash = 0;
  for (const char of String(group || "")) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return `var(--syntax-pastel-${hash % 6})`;
}

// The parser splits punctuation (and sometimes clitics) into tokens of their
// own, so parses are matched to words by text, not by position.
const SYNTAX_LOOKAHEAD = 6;

function takeSyntaxToken(syntaxTokens, cursor, word) {
  if (!syntaxTokens) return null;
  const key = word.toLowerCase();
  const limit = Math.min(syntaxTokens.length, cursor.index + SYNTAX_LOOKAHEAD);
  for (let i = cursor.index; i < limit; i++) {
    if (String(syntaxTokens[i].word).toLowerCase() === key) {
      cursor.index = i + 1;
      return syntaxTokens[i];
    }
  }
  return null;
}

function takeScanWord(scanWords, cursor, word) {
  if (!scanWords || !word) return null;
  const cleaned = word.replace(/[\[\]]/g, "");
  const limit = Math.min(scanWords.length, cursor.index + 3);
  for (let i = cursor.index; i < limit; i++) {
    if (scanWords[i].word === cleaned || scanWords[i].word.toLowerCase() === cleaned.toLowerCase()) {
      cursor.index = i + 1;
      return scanWords[i];
    }
  }
  return null;
}

function renderSyllablesHtml(scanWord) {
  return scanWord.syllables.map((syl) => {
    const classes = ["syl"];
    if (syl.elided) classes.push("syl-elided");
    else if (syl.weight === "L") classes.push("syl-long");
    else if (syl.weight === "S") classes.push("syl-short");
    else classes.push("syl-anceps");
    if (syl.ictus) classes.push("syl-ictus");
    if (syl.footEnd) classes.push("syl-foot-end");
    if (syl.caesura) classes.push("syl-caesura");
    if (syl.hiatus) classes.push("syl-hiatus");
    const attrs = [
      `class="${classes.join(" ")}"`,
      `data-morae="${Number.isInteger(syl.morae) ? syl.morae : 0}"`,
      `data-foot="${Number.isInteger(syl.footIndex) ? syl.footIndex : -1}"`,
      `data-pos="${Number.isInteger(syl.posInFoot) ? syl.posInFoot : -1}"`,
    ];
    if (syl.caesura) attrs.push('data-caesura="1"');
    return `<span ${attrs.join(" ")}>${htmlEscape(syl.text)}</span>`;
  }).join("");
}

function renderInteractiveLine(line, lang, syntaxTokens = null, scansion = null) {
  const syntaxCursor = { index: 0 };
  const scanCursor = { index: 0 };
  const splitter = scansion ? /(\s+|&#\d+;|&mdash;|&ndash;|—|–)/ : /(\s+)/;
  return String(line).split(splitter).map((part) => {
    if (!part || /^\s+$/.test(part)) return part;
    if (scansion && /^(?:&#\d+;|&mdash;|&ndash;|—|–)$/.test(part)) {
      return /^&#150;|&ndash;|–$/.test(part) ? "–" : "—";
    }
    const { before, word, after } = splitIntoWordAndPunctuation(part);
    const entry = getDictionaryEntry(word, lang);
    const syntax = takeSyntaxToken(syntaxTokens, syntaxCursor, word);
    const scanWord = scansion ? takeScanWord(scansion.words, scanCursor, word) : null;
    const innerHtml = scanWord ? renderSyllablesHtml(scanWord) : htmlEscape(word);
    const safeWord = htmlEscape(word);
    if (!entry) return `${htmlEscape(before)}${innerHtml}${htmlEscape(after)}`;
    const safeLemma = htmlEscape(entry.lemma || entry.def);
    const safeEn = htmlEscape(entry.en || entry.def);
    const coreRank = coreRankFor(word, lang);
    const safeNl = htmlEscape(entry.nl || (coreRank && coreWord(lang, coreRank)?.nl) || "");
    const coreAttr = coreRank ? ` data-core-rank="${coreRank}"` : "";
    const safeGrammar = htmlEscape(dutchGrammar(entry.grammar, lang));
    const grammarCodeAttr = entry.grammar && dutchGrammar(entry.grammar, lang) !== entry.grammar ? ` data-grammar-code="${htmlEscape(entry.grammar)}"` : "";
    const syntaxAttrs = syntax ? ` data-syntax-role="${htmlEscape(syntax.role)}" data-syntax-head="${htmlEscape(syntax.head)}" data-syntax-morph="${htmlEscape(syntax.morph)}"${syntax.agreement ? ` data-syntax-agreement="${htmlEscape(syntax.agreement)}" style="--syntax-pastel:${syntaxPastel(syntax.agreement)}"` : ""}` : "";
    return `${before}<span class="dict-word" data-word="${safeWord}" data-lang="${lang}" data-lemma="${safeLemma}" data-en="${safeEn}" data-nl="${safeNl}" data-grammar="${safeGrammar}"${grammarCodeAttr}${coreAttr}${syntaxAttrs}>${innerHtml}</span>${after}`;
  }).join("");
}

/* ─── Word Hover & Tooltip ───────────────────────────────────────────────── */

function setupWordHover() {
  const activateWord = (wordSpan, prefixHtml = "") => {
    document.querySelectorAll(".dict-word.selected-word").forEach((selected) => {
      if (selected !== wordSpan) selected.classList.remove("selected-word");
    });
    wordSpan.classList.add("selected-word");
    if (state.tryFirst && wordSpan.dataset.checked !== "1") {
      showGuessPanel(wordSpan, (resultHtml) => {
        wordSpan.dataset.checked = "1";
        activateWord(wordSpan, resultHtml);
      });
      return;
    }

    const rawWord = wordSpan.getAttribute("data-word");
    const lemma = wordSpan.getAttribute("data-lemma");
    const en = wordSpan.getAttribute("data-en");
    const nl = wordSpan.getAttribute("data-nl");
    const grammar = wordSpan.getAttribute("data-grammar");
    const syntax = wordSpan.getAttribute("data-syntax-role") ? {
      role: wordSpan.getAttribute("data-syntax-role"),
      head: wordSpan.getAttribute("data-syntax-head"),
      morph: wordSpan.getAttribute("data-syntax-morph"),
      lang: wordSpan.getAttribute("data-lang")
    } : null;
    const lang = wordSpan.getAttribute("data-lang");
    activeVocabularyCandidate = vocabularyEntryFor(rawWord, lemma || rawWord, en, nl, grammar, lang);
    showTooltip(
      wordSpan,
      rawWord,
      lemma || rawWord,
      en,
      nl,
      grammar || "Grammatica onbekend",
      activeVocabularyCandidate,
      syntax,
      prefixHtml
    );

    if (!en && lang === "old_english") {
      lookupOldEnglishTOE(rawWord).then((entry) => {
        if (!entry) return;
        if (wordSpan.getAttribute("data-word") !== rawWord) return;
        wordSpan.setAttribute("data-lemma", entry.lemma || rawWord);
        wordSpan.setAttribute("data-en", entry.def || "");
        wordSpan.setAttribute("data-grammar", entry.grammar || "TOE");
        if (wordSpan.classList.contains("selected-word")) {
          activeVocabularyCandidate = vocabularyEntryFor(
            rawWord,
            entry.lemma || rawWord,
            entry.def || "",
            "",
            entry.grammar || "TOE",
            lang
          );
          showTooltip(
            wordSpan,
            rawWord,
            entry.lemma || rawWord,
            entry.def || "",
            "",
            entry.grammar || "TOE",
            activeVocabularyCandidate,
            syntax
          );
        }
      }).catch(() => {});
    }
  };

  document.addEventListener("mouseover", (e) => {
    if (state.tryFirst) return;  // in try-first mode only a deliberate tap opens a word
    const wordSpan = e.target.closest(".dict-word");
    if (!wordSpan) return;
    activateWord(wordSpan);
  });

  document.addEventListener("mouseout", (e) => {
    if (state.tryFirst) return;
    const wordSpan = e.target.closest(".dict-word");
    if (!wordSpan) return;
    if (e.relatedTarget?.closest?.("#word-tooltip")) return;
    wordSpan.classList.remove("selected-word");
    clearTimeout(tooltipHideTimer);
    tooltipHideTimer = setTimeout(hideTooltip, 180);
  });

  document.addEventListener("click", (e) => {
    const wordSpan = e.target.closest(".dict-word");
    if (wordSpan) {
      activateWord(wordSpan);
      return;
    }
    const hiddenTranslation = state.tryFirst && e.target.closest(".translation-line");
    if (hiddenTranslation) {
      hiddenTranslation.classList.toggle("revealed");
      return;
    }
    if (e.target.closest("#word-tooltip")) return;

    document.querySelectorAll(".dict-word.selected-word").forEach((selected) => {
      selected.classList.remove("selected-word");
    });
    hideTooltip();
  });

  document.getElementById("word-tooltip")?.addEventListener("mouseenter", () => clearTimeout(tooltipHideTimer));
  document.getElementById("word-tooltip")?.addEventListener("mouseleave", () => {
    if (!state.tryFirst) hideTooltip();  // a half-filled guess must survive a stray pointer
  });
}

/* ─── Try first ─────────────────────────────────────────────────────────────
   The curricula teach a reading method: predict, analyse the form yourself,
   then check. In try-first mode a tapped word asks for the pupil's own
   reading before it shows anything, then marks it against the dictionary and
   the parse; translations stay blurred until she taps them. */

const GUESS_FORMS = ["nominatief", "genitief", "datief", "accusatief", "ablatief", "vocatief",
  "persoonsvorm", "infinitief", "participium", "onverbuigbaar"];
const GUESS_NUMBERS = ["enkelvoud", "meervoud"];
const GUESS_ROLES = ["onderwerp", "lijdend voorwerp", "meewerkend voorwerp", "bijwoordelijke bepaling",
  "bijvoeglijke bepaling", "gezegde", "voorwerp"];
const INDECLINABLE = ["bw.", "vz.", "vw.", "tw.", "partikel"];

function guessFormMatches(form, analysis) {
  if (form === "persoonsvorm") return analysis.startsWith("ww.") && /indicatief|coniunctivus|imperatief|optativus/.test(analysis);
  if (form === "participium") return /participium|gerundivum/.test(analysis);
  if (form === "onverbuigbaar") return INDECLINABLE.some((pos) => analysis.startsWith(pos));
  return analysis.includes(form);
}

// grammarNl: the popup's Dutch grammar line, alternatives joined by " of ".
// Returns one row per answered question: ok true/false, and whether the form
// was ambiguous (several analyses, the guess fits one of them).
function checkGuess(guess, grammarNl, syntax = null) {
  const analyses = String(grammarNl || "").split(" of ").filter(Boolean);
  const rows = [];
  const judge = (label, value, matches, answer) => {
    if (!value) return;
    if (!analyses.length && label !== "Zinsdeel") return;
    const fits = label === "Zinsdeel" ? [matches(null)] : analyses.map(matches);
    rows.push({ label, value, ok: fits.some(Boolean), ambiguous: fits.length > 1 && fits.some(Boolean) && !fits.every(Boolean), answer });
  };
  judge("Vorm", guess.form, (analysis) => guessFormMatches(guess.form, analysis), grammarNl);
  judge("Getal", guess.number, (analysis) => analysis.includes(guess.number), grammarNl);
  if (syntax?.role) {
    const role = syntaxRoleNl(syntax.role, syntax.morph);
    judge("Zinsdeel", guess.role, () => role.includes(guess.role), role);
  }
  return rows;
}

function guessResultHtml(guess, rows) {
  const lines = rows.map(({ label, value, ok, ambiguous, answer }) => `
    <div class="guess-row ${ok ? "guess-ok" : "guess-wrong"}">
      ${ok ? "✓" : "✗"} ${label}: ${htmlEscape(value)}${ambiguous ? " (een van de mogelijkheden)" : ""}
      ${ok ? "" : `<span class="guess-answer">→ ${htmlEscape(answer)}</span>`}
    </div>`).join("");
  const meaning = guess.meaning ? `<div class="guess-row">Jouw betekenis: <em>${htmlEscape(guess.meaning)}</em> — vergelijk hieronder.</div>` : "";
  return lines || meaning ? `<div class="guess-result">${lines}${meaning}</div>` : "";
}

function guessOptions(values) {
  return `<option value="">—</option>${values.map((value) => `<option>${value}</option>`).join("")}`;
}

function showGuessPanel(wordSpan, reveal) {
  const tooltip = document.getElementById("word-tooltip");
  const content = document.getElementById("tooltip-content");
  if (!tooltip || !content) return;
  const syntax = wordSpan.getAttribute("data-syntax-role")
    ? { role: wordSpan.getAttribute("data-syntax-role"), morph: wordSpan.getAttribute("data-syntax-morph") }
    : null;
  content.innerHTML = `
    <form class="guess-panel">
      <div class="tooltip-header"><h4>${htmlEscape(wordSpan.getAttribute("data-word"))}</h4></div>
      <p class="guess-intro">Eerst zelf: wat denk je?</p>
      <label>Betekenis <input name="meaning" autocomplete="off"></label>
      <label>Vorm <select name="form">${guessOptions(GUESS_FORMS)}</select></label>
      <label>Getal <select name="number">${guessOptions(GUESS_NUMBERS)}</select></label>
      ${syntax ? `<label>Zinsdeel <select name="role">${guessOptions(GUESS_ROLES)}</select></label>` : ""}
      <div class="guess-actions">
        <button type="submit" class="btn">Controleer</button>
        <button type="button" class="btn guess-skip">Toon meteen</button>
      </div>
    </form>
  `;
  const form = content.querySelector("form");
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const guess = {
      meaning: String(data.get("meaning") || "").trim(),
      form: String(data.get("form") || ""),
      number: String(data.get("number") || ""),
      role: String(data.get("role") || "")
    };
    reveal(guessResultHtml(guess, checkGuess(guess, wordSpan.getAttribute("data-grammar"), syntax)));
  });
  form.querySelector(".guess-skip").addEventListener("click", () => reveal(""));
  tooltip.classList.remove("hidden");
  const rect = wordSpan.getBoundingClientRect();
  const box = tooltip.getBoundingClientRect();
  tooltip.style.left = `${Math.max(10, Math.min(rect.left + rect.width / 2 - box.width / 2, window.innerWidth - box.width - 10))}px`;
  tooltip.style.top = `${rect.top - box.height - 10 < 10 ? rect.bottom + 10 : rect.top - box.height - 10}px`;
}

function applyTryFirst(on) {
  state.tryFirst = on;
  document.body.classList.toggle("try-first", on);
  const button = document.getElementById("try-first-btn");
  if (button) {
    button.setAttribute("aria-pressed", String(on));
    button.textContent = on ? "Eerst zelf: aan" : "Eerst zelf";
  }
  document.querySelectorAll(".dict-word[data-checked]").forEach((word) => delete word.dataset.checked);
  hideTooltip();
}

function setupTryFirst() {
  let saved = false;
  try {
    saved = localStorage.getItem(STORAGE_KEYS.TRY_FIRST) === "1";
  } catch {
    // Private browsing: the mode simply starts off.
  }
  applyTryFirst(saved);
  document.getElementById("try-first-btn")?.addEventListener("click", () => {
    applyTryFirst(!state.tryFirst);
    try {
      localStorage.setItem(STORAGE_KEYS.TRY_FIRST, state.tryFirst ? "1" : "0");
    } catch {
      // Not remembered, still applied.
    }
  });
}

const SCANSION_TEMPOS = {
  slow: { label: "Slow", moraMs: 285 },
  normal: { label: "Normal", moraMs: 210 },
  brisk: { label: "Brisk", moraMs: 158 },
};
const SCANSION_TEMPO_ORDER = ["slow", "normal", "brisk"];
let scansionAudioCtx = null;
let scansionPlayState = { active: false, timers: [], row: null, continuous: false };

function ensureScansionAudio() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!scansionAudioCtx) scansionAudioCtx = new Ctx();
  if (scansionAudioCtx.state === "suspended") scansionAudioCtx.resume().catch(() => {});
  return scansionAudioCtx;
}

function pluckScansionNote(freq, durationSec, volume = 0.2) {
  if (!state.scansionSound) return;
  const ctx = ensureScansionAudio();
  if (!ctx) return;
  const now = ctx.currentTime;
  const osc1 = ctx.createOscillator();
  const osc2 = ctx.createOscillator();
  const filter = ctx.createBiquadFilter();
  const gain = ctx.createGain();
  const overtoneGain = ctx.createGain();

  osc1.type = "triangle";
  osc1.frequency.setValueAtTime(freq, now);
  osc2.type = "sine";
  osc2.frequency.setValueAtTime(freq * 2, now);
  overtoneGain.gain.setValueAtTime(0.16, now);

  filter.type = "lowpass";
  filter.frequency.setValueAtTime(1500, now);
  filter.frequency.exponentialRampToValueAtTime(360, now + Math.max(0.12, durationSec));

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(volume, now + 0.009);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + Math.max(0.14, durationSec * 1.15));

  osc1.connect(filter);
  osc2.connect(overtoneGain);
  overtoneGain.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);

  osc1.start(now);
  osc2.start(now);
  const stopAt = now + Math.max(0.18, durationSec * 1.25);
  osc1.stop(stopAt);
  osc2.stop(stopAt);
}

// D Dorian modal contour: warm downbeat pulse on feet 1-4, melodic lift on foot 5,
// resolving home cadence on foot 6 (and suspended central diaeresis in pentameter).
function scansionSyllableTone(foot, pos, morae, meter) {
  if (meter === "pentameter") {
    if (foot === 2) return { freq: 440.0, vol: 0.22 }; // A4 suspended at central diaeresis
    if (foot === 3) return pos === 0 ? { freq: 392.0, vol: 0.21 } : pos === 1 ? { freq: 349.23, vol: 0.13 } : { freq: 329.63, vol: 0.11 };
    if (foot === 4) return pos === 0 ? { freq: 349.23, vol: 0.2 } : pos === 1 ? { freq: 329.63, vol: 0.13 } : { freq: 293.66, vol: 0.12 };
    if (foot === 5) return { freq: 293.66, vol: 0.23 }; // D4 home
  } else {
    if (foot === 4) {
      if (pos === 0) return { freq: 440.0, vol: 0.22 }; // A4 cadence lift
      if (pos === 1) return { freq: 392.0, vol: 0.14 }; // G4
      return { freq: 349.23, vol: 0.12 };               // F4
    }
    if (foot === 5) {
      return pos === 0 ? { freq: 329.63, vol: 0.21 } : { freq: 293.66, vol: 0.24 }; // E4 -> D4 home
    }
  }
  if (pos === 0) return { freq: 293.66, vol: 0.23 };    // D4 warm foot pulse (ictus)
  if (morae >= 2) return { freq: 220.0, vol: 0.16 };    // A3 solemn spondee second beat
  return pos === 1 ? { freq: 349.23, vol: 0.13 } : { freq: 329.63, vol: 0.11 }; // F4 -> E4 dancing dactyl
}

function clearScansionActiveMarks() {
  document.querySelectorAll(".syl.syl-active").forEach((el) => el.classList.remove("syl-active"));
  document.querySelectorAll(".chunk-row.scansion-playing").forEach((el) => el.classList.remove("scansion-playing"));
  document.querySelectorAll(".line-play-btn.playing").forEach((btn) => {
    btn.classList.remove("playing");
    btn.textContent = "▶";
  });
}

function updateScansionPlayButtons() {
  const playBtn = document.getElementById("scansion-play-btn");
  if (playBtn) {
    playBtn.textContent = scansionPlayState.active ? "■ Stop" : "▶ Hear beat";
    playBtn.setAttribute("aria-pressed", String(scansionPlayState.active));
  }
}

function stopScansionPlayback() {
  scansionPlayState.timers.forEach((id) => clearTimeout(id));
  scansionPlayState = { active: false, timers: [], row: null, continuous: false };
  clearScansionActiveMarks();
  updateScansionPlayButtons();
}

function playScansionRow(row, { continuous = false } = {}) {
  if (!row) return;
  stopScansionPlayback();
  const syls = Array.from(row.querySelectorAll(".syl[data-morae]")).filter((el) => Number(el.dataset.morae) > 0);
  if (!syls.length) return;

  if (state.scansionSound) ensureScansionAudio();
  scansionPlayState = { active: true, timers: [], row, continuous };
  row.classList.add("scansion-playing");
  const lineBtn = row.querySelector(".line-play-btn");
  if (lineBtn) {
    lineBtn.classList.add("playing");
    lineBtn.textContent = "■";
  }
  updateScansionPlayButtons();

  // Keep active verse comfortably visible in continuous scroll mode
  if (state.readingMode !== "paged" && typeof row.scrollIntoView === "function") {
    row.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  const meter = row.dataset.meter || "hexameter";
  const moraMs = (SCANSION_TEMPOS[state.scansionTempo] || SCANSION_TEMPOS.normal).moraMs;
  let offsetMs = 20;

  syls.forEach((sylEl) => {
    const morae = Number(sylEl.dataset.morae) || 1;
    const foot = Number(sylEl.dataset.foot);
    const pos = Number(sylEl.dataset.pos);
    const isCaesura = sylEl.dataset.caesura === "1";
    const durMs = morae * moraMs;
    const startMs = offsetMs;
    const endMs = startMs + Math.max(60, durMs - 24);

    scansionPlayState.timers.push(setTimeout(() => {
      if (!scansionPlayState.active) return;
      document.querySelectorAll(".syl.syl-active").forEach((el) => el.classList.remove("syl-active"));
      sylEl.classList.add("syl-active");
      const { freq, vol } = scansionSyllableTone(foot, pos, morae, meter);
      pluckScansionNote(freq, durMs / 1000, vol);
    }, startMs));

    scansionPlayState.timers.push(setTimeout(() => {
      sylEl.classList.remove("syl-active");
    }, endMs));

    offsetMs += durMs + (isCaesura ? Math.round(moraMs * 0.48) : 0);
  });

  // Finish this line (or continue to the next verse in continuous mode)
  scansionPlayState.timers.push(setTimeout(() => {
    if (!scansionPlayState.active) return;
    if (continuous) {
      const allRows = Array.from(document.querySelectorAll("#chunks-inner .chunk-row[data-line-index]"));
      const idx = allRows.indexOf(row);
      const nextRow = idx >= 0 ? allRows[idx + 1] : null;
      if (nextRow) {
        if (state.readingMode === "paged") {
          const nextPageEl = nextRow.closest(".reader-page");
          if (nextPageEl && nextPageEl.hidden) {
            const pageIdx = Number(nextPageEl.dataset.pageIndex);
            if (Number.isInteger(pageIdx)) showPagedPage(pageIdx);
          }
        }
        playScansionRow(nextRow, { continuous: true });
        return;
      }
    }
    stopScansionPlayback();
  }, offsetMs + (continuous ? Math.round(moraMs * 1.6) : 160)));
}

function toggleLineScansionPlayback(row) {
  if (scansionPlayState.active && scansionPlayState.row === row && !scansionPlayState.continuous) {
    stopScansionPlayback();
  } else {
    playScansionRow(row, { continuous: false });
  }
}

function findFirstVisibleVerseRow() {
  if (state.readingMode === "paged") {
    const visiblePage = Array.from(document.querySelectorAll("#chunks-inner > .reader-page"))
      .find((page) => !page.hidden);
    return visiblePage?.querySelector(".chunk-row[data-line-index]") || null;
  }
  const anchor = captureReadingAnchor();
  if (Number.isInteger(anchor)) {
    const exact = document.querySelector(`#chunks-inner .chunk-row[data-line-index="${anchor}"]`);
    if (exact) return exact;
  }
  return document.querySelector("#chunks-inner .chunk-row[data-line-index]");
}

function updateScansionBarUI(active) {
  const bar = document.getElementById("scansion-bar");
  if (bar) bar.hidden = !active;
  const tempoBtn = document.getElementById("scansion-tempo-btn");
  if (tempoBtn) tempoBtn.textContent = (SCANSION_TEMPOS[state.scansionTempo] || SCANSION_TEMPOS.normal).label;
  const soundBtn = document.getElementById("scansion-sound-btn");
  if (soundBtn) {
    soundBtn.textContent = state.scansionSound ? "🔊 Lyre" : "🔇 Visual";
    soundBtn.setAttribute("aria-pressed", String(state.scansionSound));
  }
  const poetryBtn = document.getElementById("scansion-poetry-btn");
  if (poetryBtn) {
    poetryBtn.textContent = state.scansionPoetry ? "Verse only: on" : "Verse only";
    poetryBtn.setAttribute("aria-pressed", String(state.scansionPoetry));
  }
  if (active && state.scansionPoetry) document.body.classList.add("scansion-poetry");
  else document.body.classList.remove("scansion-poetry");
  updateScansionPlayButtons();
}

function updateScansionControl(book) {
  const button = document.getElementById("scansion-btn");
  const supported = Boolean(
    isReaderOpen() &&
    book &&
    typeof LatinScansion !== "undefined" &&
    LatinScansion.bookMeter(book)
  );
  const active = Boolean(state.scansion && supported);
  if (button) {
    button.hidden = !supported;
    button.setAttribute("aria-pressed", String(active));
    button.textContent = state.scansion ? "Scansion: on" : "Scansion";
  }
  if (active) document.body.classList.add("scansion-mode");
  else {
    document.body.classList.remove("scansion-mode");
    stopScansionPlayback();
  }
  updateScansionBarUI(active);
}

function applyScansion(on) {
  state.scansion = Boolean(on);
  const book = isReaderOpen() ? state.books[state.currentBookIndex] : null;
  updateScansionControl(book);
  if (isReaderOpen()) {
    const anchor = captureReadingAnchor();
    if (Number.isInteger(anchor) && anchor >= 0) state.currentLineIndex = anchor;
    renderChapter();
  }
}

function applyScansionPoetry(on) {
  state.scansionPoetry = Boolean(on);
  const book = isReaderOpen() ? state.books[state.currentBookIndex] : null;
  updateScansionControl(book);
  if (isReaderOpen()) {
    const anchor = captureReadingAnchor();
    recalcPages({ anchorLineIndex: anchor });
  }
}

function setupScansion() {
  let saved = false;
  let savedPoetry = false;
  let savedTempo = "normal";
  try {
    saved = localStorage.getItem(STORAGE_KEYS.SCANSION) === "1";
    savedPoetry = localStorage.getItem(STORAGE_KEYS.SCANSION_POETRY) === "1";
    const t = localStorage.getItem(STORAGE_KEYS.SCANSION_TEMPO);
    if (t && SCANSION_TEMPOS[t]) savedTempo = t;
  } catch {
    // Private browsing: modes start at defaults.
  }
  state.scansion = saved;
  state.scansionPoetry = savedPoetry;
  state.scansionTempo = savedTempo;
  updateScansionControl(null);
  document.getElementById("scansion-btn")?.addEventListener("click", () => {
    applyScansion(!state.scansion);
    try {
      localStorage.setItem(STORAGE_KEYS.SCANSION, state.scansion ? "1" : "0");
    } catch {
      // Not remembered, still applied.
    }
  });
  document.getElementById("scansion-play-btn")?.addEventListener("click", () => {
    if (scansionPlayState.active) {
      stopScansionPlayback();
      return;
    }
    const row = findFirstVisibleVerseRow();
    if (row) playScansionRow(row, { continuous: true });
  });
  document.getElementById("scansion-tempo-btn")?.addEventListener("click", () => {
    const idx = SCANSION_TEMPO_ORDER.indexOf(state.scansionTempo);
    state.scansionTempo = SCANSION_TEMPO_ORDER[(idx + 1) % SCANSION_TEMPO_ORDER.length];
    try {
      localStorage.setItem(STORAGE_KEYS.SCANSION_TEMPO, state.scansionTempo);
    } catch {}
    updateScansionBarUI(document.body.classList.contains("scansion-mode"));
  });
  document.getElementById("scansion-sound-btn")?.addEventListener("click", () => {
    state.scansionSound = !state.scansionSound;
    updateScansionBarUI(document.body.classList.contains("scansion-mode"));
  });
  document.getElementById("scansion-poetry-btn")?.addEventListener("click", () => {
    applyScansionPoetry(!state.scansionPoetry);
    try {
      localStorage.setItem(STORAGE_KEYS.SCANSION_POETRY, state.scansionPoetry ? "1" : "0");
    } catch {}
  });
}

function coreBadgeHtml(anchorEl) {
  const rank = Number(anchorEl.getAttribute("data-core-rank"));
  const core = coreVocabulary(anchorEl.getAttribute("data-lang"));
  if (!rank || !core) return "";
  const basic = rank <= core.target ? " · basiswoordenschat" : "";
  return `<div class="tooltip-core" title="Kernwoordenlijst Dickinson College Commentaries">Kernwoord #${rank}${basic}</div>`;
}

function syntaxBoxHtml(syntax) {
  const role = syntax.role ? `Zinsdeel: ${htmlEscape(syntaxRoleNl(syntax.role, syntax.morph))} <span class="syntax-code">(${htmlEscape(syntax.role)})</span>` : "";
  const head = syntax.head ? ` · hoort bij: ${htmlEscape(syntax.head)}` : "";
  const form = syntaxMorphNl(syntax.morph, syntax.lang);
  const morph = form ? `<br>Vorm: ${htmlEscape(form)}` : "";
  return `<div class="tooltip-syntax"${syntax.morph ? ` title="${htmlEscape(syntax.morph)}"` : ""}><strong>Zinsbouw</strong><br>${role}${head}${morph}</div>`;
}

function showTooltip(anchorEl, word, lemma, en, nl, grammar, vocabularyEntry, syntax = null, prefixHtml = "") {
  const tooltip = document.getElementById("word-tooltip");
  const content = document.getElementById("tooltip-content");
  if (!tooltip || !content) return;
  const saved = isVocabularyEntrySaved(vocabularyEntry);

  content.innerHTML = `
    ${prefixHtml}
    <div class="tooltip-header">
      <h4>${word}</h4>
    </div>
    <div class="tooltip-lemma">${lemma}</div>
    ${coreBadgeHtml(anchorEl)}
    <div class="tooltip-grammar"${anchorEl.getAttribute("data-grammar-code") ? ` title="${htmlEscape(anchorEl.getAttribute("data-grammar-code"))}"` : ""}>${htmlEscape(grammar)}</div>
    ${syntax ? syntaxBoxHtml(syntax) : ""}
    <div class="tooltip-definition">
      <div><strong>EN</strong> ${en || "Translation not found"}</div>
      <div><strong>NL</strong> ${nl || "Vertaling niet gevonden"}</div>
    </div>
    <div class="tooltip-examples" hidden></div>
    <div class="tooltip-actions">
      <button class="btn tooltip-save${saved ? " saved" : ""}" type="button">${saved ? "Saved" : "Save word"}</button>
    </div>
  `;
  content.querySelector(".tooltip-save")?.addEventListener("click", (event) => {
    event.stopPropagation();
    toggleVocabularyEntry(vocabularyEntry);
    showTooltip(anchorEl, word, lemma, en, nl, grammar, vocabularyEntry, syntax, prefixHtml);
  });

  tooltip.classList.remove("hidden");
  positionTooltip(tooltip, anchorEl);
  fillTooltipExamples(tooltip, anchorEl, ++tooltipGeneration);
}

function positionTooltip(tooltip, anchorEl) {
  const rect = anchorEl.getBoundingClientRect();
  const tooltipRect = tooltip.getBoundingClientRect();

  let left = rect.left + (rect.width / 2) - (tooltipRect.width / 2);
  let top = rect.top - tooltipRect.height - 10;

  if (top < 10) {
    top = rect.bottom + 10;
  }
  // An expanded examples list can make the popup taller than the space on
  // either side of the word: keep it on screen rather than beside the word.
  if (top + tooltipRect.height > window.innerHeight - 10) {
    top = Math.max(10, window.innerHeight - tooltipRect.height - 10);
  }

  if (left < 10) left = 10;
  if (left + tooltipRect.width > window.innerWidth - 10) {
    left = window.innerWidth - tooltipRect.width - 10;
  }

  tooltip.style.left = `${left}px`;
  tooltip.style.top = `${top}px`;
}

/* ─── Examples from the literature ────────────────────────────────────────
   The popup offers a few other places where the same lemma occurs, with the
   aligned translation when the line is short enough to match, and a jump to
   the passage. The index (scripts/build_examples.mjs) is fetched per language
   on first use; other works come first, and lines already read are marked,
   so a pupil meets the word again where she has seen it before. */

let tooltipGeneration = 0;
const exampleIndexes = {};
const EXAMPLE_LIMIT = 3;
const EXAMPLE_CONTEXT = 5;
const EXAMPLE_TRANSLATION_MAX_WORDS = 25;

function loadExampleIndex(lang) {
  const url = typeof EXAMPLE_FILES !== "undefined" ? EXAMPLE_FILES[lang] : null;
  if (!url) return Promise.resolve(null);
  exampleIndexes[lang] ||= fetch(url)
    .then((response) => (response.ok ? response.json() : null))
    .catch(() => null);
  return exampleIndexes[lang];
}

// here: { bookId, chapterIndex, lineIndex } of the word being read, or null.
function pickExamples(index, lemma, here, limit = EXAMPLE_LIMIT) {
  const refs = index?.lemmas?.[lemma] || [];
  return refs
    .map(([b, chapterIndex, lineIndex, wordIndex], order) => {
      const bookIdx = bookIndexById(index.books[b]);
      const book = state.books[bookIdx];
      const chapter = book?.chapters[chapterIndex];
      if (!chapter?.lines?.[lineIndex]) return null;
      const sameLine = here && book.id === here.bookId && chapterIndex === here.chapterIndex && lineIndex === here.lineIndex;
      if (sameLine) return null;
      const read = isChapterCompleted(book, chapterIndex);
      const otherWork = !here || book.id !== here.bookId;
      return { bookIdx, book, chapter, chapterIndex, lineIndex, wordIndex, read, score: (otherWork ? 2 : 0) + (read ? 1 : 0), order };
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, limit);
}

function exampleSnippetHtml(line, wordIndex) {
  const tokens = String(line).split(/\s+/).filter(Boolean);
  const start = Math.max(0, wordIndex - EXAMPLE_CONTEXT);
  const end = Math.min(tokens.length, wordIndex + EXAMPLE_CONTEXT + 1);
  const body = tokens.slice(start, end).map((token, i) => {
    if (start + i !== wordIndex) return htmlEscape(token);
    const { before, word, after } = splitIntoWordAndPunctuation(token);
    return `${htmlEscape(before)}<mark>${htmlEscape(word)}</mark>${htmlEscape(after)}`;
  }).join(" ");
  return `${start > 0 ? "… " : ""}${body}${end < tokens.length ? " …" : ""}`;
}

function exampleTranslation(chapter, lineIndex) {
  const words = String(chapter.lines[lineIndex]).split(/\s+/).filter(Boolean).length;
  if (words > EXAMPLE_TRANSLATION_MAX_WORDS) return "";
  return chapter.translationNl?.[lineIndex] || chapter.translationEn?.[lineIndex] || chapter.translation?.[lineIndex] || "";
}

function currentReadingPlace(anchorEl) {
  const row = anchorEl.closest?.(".chunk-row");
  const book = state.books[state.currentBookIndex];
  if (!row || !book || !isReaderOpen()) return null;
  return { bookId: book.id, chapterIndex: state.currentChapterIndex, lineIndex: Number(row.dataset.lineIndex) };
}

function fillTooltipExamples(tooltip, anchorEl, generation) {
  const box = tooltip.querySelector(".tooltip-examples");
  const lemma = anchorEl.getAttribute("data-lemma");
  const lang = anchorEl.getAttribute("data-lang");
  if (!box || !lemma || !lang) return;
  const here = currentReadingPlace(anchorEl);
  loadExampleIndex(lang).then((index) => {
    if (generation !== tooltipGeneration) return;
    const examples = pickExamples(index, lemma, here);
    if (!examples.length) return;
    box.innerHTML = `
      <button class="tooltip-examples-toggle" type="button" aria-expanded="false">Voorbeelden uit de teksten (${examples.length}) ▸</button>
      <ol class="tooltip-examples-list" hidden>
        ${examples.map((example, i) => {
          const translation = exampleTranslation(example.chapter, example.lineIndex);
          return `<li><button class="tooltip-example" type="button" data-example="${i}">
            <span class="example-source">${htmlEscape(example.book.author)} · ${htmlEscape(workDisplayTitle(example.book))}${example.read ? ' <span class="example-read">gelezen</span>' : ""}</span>
            <span class="example-place">${htmlEscape(example.chapter.title || "")}</span>
            <span class="example-text">${exampleSnippetHtml(example.chapter.lines[example.lineIndex], example.wordIndex)}</span>
            ${translation ? `<span class="example-translation">${htmlEscape(translation)}</span>` : ""}
          </button></li>`;
        }).join("")}
      </ol>`;
    box.hidden = false;
    positionTooltip(tooltip, anchorEl);
    const toggle = box.querySelector(".tooltip-examples-toggle");
    const list = box.querySelector(".tooltip-examples-list");
    toggle.addEventListener("click", (event) => {
      event.stopPropagation();
      list.hidden = !list.hidden;
      toggle.setAttribute("aria-expanded", String(!list.hidden));
      toggle.textContent = `Voorbeelden uit de teksten (${examples.length}) ${list.hidden ? "▸" : "▾"}`;
      positionTooltip(tooltip, anchorEl);
    });
    box.querySelectorAll(".tooltip-example").forEach((button) => {
      button.addEventListener("click", (event) => {
        event.stopPropagation();
        const example = examples[Number(button.dataset.example)];
        hideTooltip();
        state.overviewBookIndex = null;
        selectBook(example.bookIdx, example.chapterIndex, example.lineIndex);
      });
    });
  });
}

function hideTooltip() {
  clearTimeout(tooltipHideTimer);
  const tooltip = document.getElementById("word-tooltip");
  if (tooltip) {
    tooltip.classList.add("hidden");
  }
}

/* ─── Personal Vocabulary ───────────────────────────────────────────────── */

function loadVocabularyFromStorage() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEYS.VOCABULARY) || "[]");
    state.vocabulary = Array.isArray(saved) ? saved : [];
  } catch {
    state.vocabulary = [];
  }
  updateVocabularyUI();
}

function saveVocabularyToStorage() {
  localStorage.setItem(STORAGE_KEYS.VOCABULARY, JSON.stringify(state.vocabulary));
  updateVocabularyUI();
}

function vocabularyEntryFor(word, lemma, en, nl, grammar, lang) {
  const book = state.books[state.currentBookIndex];
  const chapter = book?.chapters[state.currentChapterIndex];
  return {
    id: `${lang}:${normaliseLookupKey(lemma)}`,
    word,
    lemma,
    en: en || "",
    nl: nl || "",
    grammar: grammar || "",
    lang,
    coreRank: coreRankFor(word, lang) || undefined,
    // Saved words sync to the shared Gist; an own text's title must not.
    author: isOwnBook(book) ? OWN_COLLECTION : book?.author || "",
    work: book && !isOwnBook(book) ? workDisplayTitle(book) : "",
    chapter: isOwnBook(book) ? "" : chapter?.title || "",
    addedAt: new Date().toISOString()
  };
}

function isVocabularyEntrySaved(entry) {
  return Boolean(entry && state.vocabulary?.some((saved) => saved.id === entry.id));
}

function toggleVocabularyEntry(entry) {
  if (!entry) return;
  const existingIndex = state.vocabulary.findIndex((saved) => saved.id === entry.id);
  if (existingIndex >= 0) {
    state.vocabulary.splice(existingIndex, 1);
  } else {
    state.vocabulary.unshift(entry);
  }
  saveVocabularyToStorage();
  syncProgressToGist().catch((err) => console.log("Gist sync skipped:", err.message));
}

function updateVocabularyUI() {
  const count = state.vocabulary?.length || 0;
  const countEl = document.getElementById("vocabulary-count");
  const summary = document.getElementById("vocabulary-summary");
  const list = document.getElementById("vocabulary-list");
  if (countEl) countEl.textContent = count;
  if (summary) summary.textContent = `${count} saved word${count === 1 ? "" : "s"}`;
  if (!list) return;

  const progress = coreProgressHtml();
  if (!count) {
    list.innerHTML = `${progress}<p class="vocabulary-empty">Select a word in any text and choose “Save word”.</p>`;
    return;
  }

  list.innerHTML = progress + state.vocabulary.map((entry) => `
    <article class="vocabulary-entry">
      <h3>${htmlEscape(entry.lemma || entry.word)} <span>${htmlEscape(entry.lang)}</span></h3>
      <p class="vocabulary-meaning">${htmlEscape(entry.en || entry.nl || "No translation")}</p>
      <p class="vocabulary-context">${htmlEscape([entry.author, entry.work, entry.chapter].filter(Boolean).join(" · "))}</p>
      <button class="btn vocabulary-remove" data-vocabulary-id="${htmlEscape(entry.id)}" aria-label="Remove ${htmlEscape(entry.lemma || entry.word)}">×</button>
    </article>
  `).join("");
}

const CORE_LANG_LABELS = { latin: "Latijn", greek: "Grieks" };
const CORE_NEXT_WORDS = 8;

// Saved words that belong to the core list, per language, with the next
// unsaved core words in frequency order: what to learn next.
function coreProgressHtml() {
  return Object.keys(CORE_LANG_LABELS).map((lang) => {
    const core = coreVocabulary(lang);
    if (!core) return "";
    const saved = new Set(state.vocabulary
      .filter((entry) => entry.lang === lang)
      .map((entry) => entry.coreRank || coreRankFor(entry.word, lang))
      .filter(Boolean));
    if (!saved.size && lang !== "latin") return "";
    const basic = [...saved].filter((rank) => rank <= core.target).length;
    const next = core.words.filter(([rank]) => !saved.has(rank)).slice(0, CORE_NEXT_WORDS);
    const percent = Math.round((100 * basic) / core.target);
    return `
      <section class="core-progress">
        <h3>Basiswoordenschat ${CORE_LANG_LABELS[lang]}: ${basic} / ${core.target}</h3>
        <div class="core-progress-bar"><span style="width:${percent}%"></span></div>
        <p class="core-progress-next">Volgende kernwoorden: ${next.map(([rank, headword, en, nl]) =>
          `<span title="${htmlEscape(en)}">${htmlEscape(headword.split(/[\s,]/)[0])} <em>${htmlEscape(nl || en)}</em></span>`).join(" · ")}</p>
      </section>`;
  }).join("");
}

function setVocabularyPanel(open) {
  document.getElementById("vocabulary-panel")?.classList.toggle("hidden", !open);
  document.getElementById("vocabulary-backdrop")?.classList.toggle("hidden", !open);
  if (open) {
    hideTooltip();
    showFocusHeader(false);
  }
}

function setupVocabulary() {
  document.getElementById("vocabulary-btn")?.addEventListener("click", () => setVocabularyPanel(true));
  document.getElementById("vocabulary-close")?.addEventListener("click", () => setVocabularyPanel(false));
  document.getElementById("vocabulary-backdrop")?.addEventListener("click", () => setVocabularyPanel(false));
  document.getElementById("vocabulary-list")?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-vocabulary-id]");
    if (!button) return;
    state.vocabulary = state.vocabulary.filter((entry) => entry.id !== button.dataset.vocabularyId);
    saveVocabularyToStorage();
    syncProgressToGist().catch((err) => console.log("Gist sync skipped:", err.message));
  });
  document.getElementById("export-vocabulary-csv")?.addEventListener("click", () => exportVocabulary("csv"));
  document.getElementById("export-vocabulary-json")?.addEventListener("click", () => exportVocabulary("json"));
}

function downloadTextFile(filename, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function exportVocabulary(format) {
  const entries = state.vocabulary || [];
  if (format === "json") {
    downloadTextFile("classics-vocabulary.json", JSON.stringify(entries, null, 2), "application/json");
    return;
  }

  const fields = ["word", "lemma", "lang", "grammar", "en", "nl", "author", "work", "chapter", "addedAt"];
  const csvCell = (value) => `"${String(value || "").replace(/"/g, '""')}"`;
  const rows = [fields.map(csvCell), ...entries.map((entry) => fields.map((field) => csvCell(entry[field])))];
  downloadTextFile("classics-vocabulary.csv", rows.map((row) => row.join(",")).join("\n"), "text/csv");
}

/* ─── Gist Sync ──────────────────────────────────────────────────────────── */

async function githubFetch(url, options = {}) {
  const pat = localStorage.getItem("slovo_github_pat");
  const calciferPat = localStorage.getItem("calcifer_github_pat");
  const sharedPat = localStorage.getItem(SHARED_GITHUB_PAT_KEY);
  const effectivePat = pat || calciferPat || sharedPat;
  if (!effectivePat) return null;

  const headers = {
    "Authorization": `token ${effectivePat}`,
    "Accept": "application/vnd.github.v3+json",
    ...options.headers
  };
  return fetch(url, { ...options, headers });
}

function validBookIndex(index) {
  return Number.isInteger(index) && index >= 0 && index < state.books.length;
}

function bookIndexById(id) {
  return typeof id === "string" && id
    ? state.books.findIndex((book) => book.id === id)
    : -1;
}

function bookIndexByTitle(title) {
  return typeof title === "string" && title
    ? state.books.findIndex((book) => book.title === title)
    : -1;
}

function resolveSavedBookIndex(savedBook, fallbackIndex) {
  const hasId = typeof savedBook?.id === "string" && savedBook.id;
  const hasTitle = typeof savedBook?.title === "string" && savedBook.title;
  const idIndex = bookIndexById(savedBook?.id);
  if (idIndex >= 0) return idIndex;
  const titleIndex = bookIndexByTitle(savedBook?.title);
  if (titleIndex >= 0) return titleIndex;
  return !hasId && !hasTitle && validBookIndex(fallbackIndex) ? fallbackIndex : -1;
}

function resolveCurrentBookIndex(cl) {
  const currentBookIdIndex = bookIndexById(cl.currentBookId);
  if (currentBookIdIndex >= 0) return currentBookIdIndex;
  const savedBook = Array.isArray(cl.books) && Number.isInteger(cl.currentBookIndex) && cl.currentBookIndex >= 0
    ? cl.books[cl.currentBookIndex]
    : null;
  const savedBookIndex = resolveSavedBookIndex(savedBook);
  if (savedBookIndex >= 0) return savedBookIndex;
  const hasStableSelectionKey = Boolean(cl.currentBookId || savedBook?.id || savedBook?.title);
  return !hasStableSelectionKey && validBookIndex(cl.currentBookIndex) ? cl.currentBookIndex : 0;
}

function restoredChaptersRead(value) {
  return Number.isInteger(value) && value >= 0 ? value : 0;
}

function restoreBookProgress(savedBooks) {
  if (!Array.isArray(savedBooks)) return;
  savedBooks.forEach((savedBook, index) => {
    const bookIndex = resolveSavedBookIndex(savedBook, index);
    if (bookIndex >= 0) state.books[bookIndex].chaptersRead = restoredChaptersRead(savedBook.chaptersRead);
  });
}

async function performProgressSync() {
  const gistId =
    localStorage.getItem("slovo_gist_id") ||
    localStorage.getItem(SHARED_GIST_ID_KEY);
  if (!gistId) return;

  let progressData = {};
  try {
    const res = await githubFetch(`https://api.github.com/gists/${gistId}`);
    if (res && res.ok) {
      const gist = await res.json();
      if (gist.files && gist.files[GIST_FILE]) {
        progressData = JSON.parse(gist.files[GIST_FILE].content);
      }
    }
  } catch (e) {
    console.warn("Could not read Gist contents:", e);
  }

  // Update classics progress. Own texts stay on this device: while one is
  // open, the shared position is left as it was.
  const previous = progressData.classics || {};
  const currentIsOwn = isOwnBook(state.books[state.currentBookIndex]);
  const position = currentIsOwn ? {
    currentBookId: previous.currentBookId,
    currentBookIndex: previous.currentBookIndex,
    currentChapterIndex: previous.currentChapterIndex,
    currentPageIndex: previous.currentPageIndex,
    currentLineIndex: previous.currentLineIndex
  } : {
    currentBookId: state.books[state.currentBookIndex]?.id,
    currentBookIndex: state.currentBookIndex,
    currentChapterIndex: state.currentChapterIndex,
    currentPageIndex: state.currentPageIndex,
    currentLineIndex: state.currentLineIndex
  };
  progressData.classics = {
    ...position,
    lastUpdated: new Date().toISOString(),
    vocabulary: state.vocabulary,
    completed: Object.fromEntries(Object.entries(state.completed).filter(([id]) => !id.startsWith(OWN_ID_PREFIX))),
    books: state.books.filter((book) => !isOwnBook(book)).map((book) => ({
      id: book.id,
      title: book.title,
      chaptersRead: book === state.books[state.currentBookIndex] ? state.currentChapterIndex : (book.chaptersRead || 0),
      chapters: book.chapters.length
    }))
  };

  try {
    const res = await githubFetch(`https://api.github.com/gists/${gistId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        description: "Slovo / Classics Reader reading progress",
        files: { [GIST_FILE]: { content: JSON.stringify(progressData, null, 2) } }
      })
    });
    if (res && !res.ok) {
      const errText = await res.text();
      console.warn(`Gist upload failed (${res.status}): ${errText}`);
    }
  } catch (e) {
    console.error("Gist sync failed:", e);
  }
}

let progressSyncRunning = false;
let progressSyncPending = false;
let progressSyncWaiters = [];

async function drainProgressSyncQueue() {
  while (progressSyncPending) {
    progressSyncPending = false;
    try {
      await performProgressSync();
    } catch (e) {
      console.error("Gist sync failed:", e);
    }
  }

  progressSyncRunning = false;
  const waiters = progressSyncWaiters;
  progressSyncWaiters = [];
  waiters.forEach((resolve) => resolve());
}

function syncProgressToGist() {
  progressSyncPending = true;
  const completion = new Promise((resolve) => progressSyncWaiters.push(resolve));
  if (!progressSyncRunning) {
    progressSyncRunning = true;
    void drainProgressSyncQueue();
  }
  return completion;
}

async function loadProgressFromGist() {
  let gistId =
    localStorage.getItem("slovo_gist_id") ||
    localStorage.getItem(SHARED_GIST_ID_KEY);
  let progressData = null;

  try {
    if (gistId) {
      const res = await githubFetch(`https://api.github.com/gists/${gistId}`);
      if (res && res.ok) {
        const gist = await res.json();
        if (gist.files && gist.files[GIST_FILE]) {
          progressData = JSON.parse(gist.files[GIST_FILE].content);
        }
      }
    } else {
      const res = await githubFetch("https://api.github.com/gists");
      if (res && res.ok) {
        const gists = await res.json();
        const found = gists.find(g => g.files && g.files[GIST_FILE]);
        if (found) {
          localStorage.setItem("slovo_gist_id", found.id);
          localStorage.setItem(SHARED_GIST_ID_KEY, found.id);
          progressData = JSON.parse(found.files[GIST_FILE].content);
        }
      }
    }
  } catch (e) {
    console.error("Failed to load progress from Gist:", e);
  }

  if (progressData && progressData.classics) {
    const cl = progressData.classics;
    if (cl.completed && typeof cl.completed === "object") {
      // merge: union of local and cloud completions per book
      for (const [bookId, chapters] of Object.entries(cl.completed)) {
        if (!Array.isArray(chapters)) continue;
        const merged = new Set([...(state.completed[bookId] || []), ...chapters]);
        state.completed[bookId] = [...merged].sort((a, b) => a - b);
      }
      saveCompletedToStorage();
    }
    if (Array.isArray(cl.vocabulary)) {
      const localEntries = new Map((state.vocabulary || []).map((entry) => [entry.id, entry]));
      cl.vocabulary.forEach((entry) => localEntries.set(entry.id, entry));
      state.vocabulary = [...localEntries.values()];
      saveVocabularyToStorage();
    }
    if (cl.currentBookId !== undefined || cl.currentBookIndex !== undefined) {
      const resolvedBookIndex = resolveCurrentBookIndex(cl);
      const savedPageIndex = Number.isInteger(cl.currentPageIndex) && cl.currentPageIndex >= 0
        ? cl.currentPageIndex
        : 0;
      const hasSemanticLineIndex = Number.isInteger(cl.currentLineIndex) && cl.currentLineIndex >= 0;
      const savedLineIndex = hasSemanticLineIndex ? cl.currentLineIndex : 0;
      state.currentBookIndex = resolvedBookIndex;
      state.currentChapterIndex = cl.currentChapterIndex || 0;
      state.currentPageIndex = savedPageIndex;
      state.currentLineIndex = savedLineIndex;

      // Restore progress to storage (per-book chaptersRead)
      restoreBookProgress(cl.books);

      // Persist restored chaptersRead to localStorage
      state.books.forEach((book, idx) => {
        localStorage.setItem("book_" + idx + "_progress", book.chaptersRead || 0);
      });

      // Older saved sessions point at the short preview (chapter 0).
      // Open the full chapter by default, while preserving later chapters.
      const savedChapterIndex = cl.currentChapterIndex > 0
        ? cl.currentChapterIndex
        : undefined;
      selectBook(resolvedBookIndex, savedChapterIndex, state.currentLineIndex, { syncAfterPlacement: false });

      // Recompose from a stable semantic anchor. Older continuous sessions retain
      // their viewport-page behavior because they have no line anchor.
      setTimeout(() => {
        state.currentPageIndex = savedPageIndex;
        recalcPages({ anchorLineIndex: state.currentLineIndex });
        if (!hasSemanticLineIndex && state.readingMode === "continuous") {
          state.currentPageIndex = savedPageIndex;
          translatePane();
        }
      }, 200);
    }
  }
}
