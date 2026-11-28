// StudyStack main page: sidebar of courses, a grid of note cards, search inside
// the notes, and a reading view. All data comes from the server's /api routes.

// ---- Page elements -----------------------------------------------------------
const sidebar = document.getElementById("sidebar");
const sidebarScrim = document.getElementById("sidebar-scrim");
const openSidebarBtn = document.getElementById("open-sidebar");
const navAll = document.getElementById("nav-all");
const allCountEl = document.getElementById("all-count");
const courseNav = document.getElementById("course-nav");

const searchInput = document.getElementById("search");
const pageTitle = document.getElementById("page-title");
const resultCount = document.getElementById("result-count");
const courseFilter = document.getElementById("course-filter");
const noteFilter = document.getElementById("note-filter");
const scopeEl = document.getElementById("scope");
const matchNav = document.getElementById("match-nav");
const matchPos = document.getElementById("match-pos");
const results = document.getElementById("results");

const reader = document.getElementById("reader");
const readerBody = document.getElementById("reader-body");
const readerMode = document.getElementById("reader-mode");
const readerMatchNav = document.getElementById("reader-match-nav");
const readerMatchPos = document.getElementById("reader-match-pos");
const readerOpenPdf = document.getElementById("reader-open-pdf");

const uploadDialog = document.getElementById("upload-dialog");
const form = document.getElementById("upload-form");
const fileInput = document.getElementById("file-input");
const dropzone = document.getElementById("dropzone");
const dropzoneText = document.getElementById("dropzone-text");
const dropzoneHint = document.getElementById("dropzone-hint");
const uploadBtn = document.getElementById("upload-btn");
const uploadStatus = document.getElementById("upload-status");
const courseList = document.getElementById("course-list");

const confirmDialog = document.getElementById("confirm-dialog");
const toast = document.getElementById("toast");
const topbar = document.querySelector(".topbar");
const loadBar = document.getElementById("load-bar");
const sideIndicator = document.getElementById("side-indicator");
const uploadLabel = uploadBtn.querySelector(".btn-label");

// ---- Signed-in user ---------------------------------------------------------
// auth.js saves the Cognito ID token in sessionStorage after sign in. Its middle
// part is base64url JSON with the user's claims (email, sub, ...).
function readIdToken() {
  try {
    const token = sessionStorage.getItem("idToken");
    if (!token) return null;
    const b64 = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}

const user = readIdToken();
// Notes belong to a user, so without a sign-in there is nothing to show.
if (!user) location.replace("auth.html");
document.getElementById("user-email").textContent = user ? user.email : "Not signed in";
document.getElementById("user-email").title = user ? user.email : "";
document.getElementById("user-avatar").textContent = user && user.email ? user.email[0].toUpperCase() : "?";

function signOut() {
  try {
    sessionStorage.removeItem("idToken");
    sessionStorage.removeItem("accessToken");
  } catch {}
  location.replace("auth.html");
}
document.getElementById("sign-out").addEventListener("click", signOut);

// fetch() for our own API: sends the ID token so the server knows whose notes these
// are, and goes back to the sign-in page if the token is missing or expired.
async function api(url, options = {}) {
  // Slow requests show the thin loading bar; the upload button shows its own progress instead.
  const showsLoadBar = !uploadDialog.open;
  if (showsLoadBar) loadingStarted();
  try {
    const headers = { ...options.headers, Authorization: `Bearer ${sessionStorage.getItem("idToken") || ""}` };
    const res = await fetch(url, { ...options, headers });
    if (res.status === 401) {
      signOut();
      throw new Error("Signed out");
    }
    return res;
  } finally {
    if (showsLoadBar) loadingEnded();
  }
}

// ---- Thin loading bar ------------------------------------------------------------
// Appears only when a request takes longer than 300ms: it runs to about 70%, then
// finishes and fades out when the request comes back. Fast requests never show it.
let pendingRequests = 0;
let loadBarTimer = null;
let loadBarHideTimer = null;
let loadBarShown = false;

function loadingStarted() {
  pendingRequests++;
  if (pendingRequests === 1 && !loadBarShown) loadBarTimer = setTimeout(showLoadBar, 300);
}

function loadingEnded() {
  pendingRequests = Math.max(0, pendingRequests - 1);
  if (pendingRequests) return;
  clearTimeout(loadBarTimer);
  loadBarTimer = null;
  if (loadBarShown) finishLoadBar();
}

function showLoadBar() {
  loadBarTimer = null;
  loadBarShown = true;
  clearTimeout(loadBarHideTimer);
  loadBar.className = "load-bar";
  loadBar.hidden = false;
  void loadBar.offsetWidth; // start from 0 every time
  loadBar.classList.add("running");
}

function finishLoadBar() {
  loadBar.classList.add("done");
  clearTimeout(loadBarHideTimer);
  loadBarHideTimer = setTimeout(() => {
    loadBar.hidden = true;
    loadBar.className = "load-bar";
    loadBarShown = false;
  }, 450);
}

// ---- State --------------------------------------------------------------------
const CONTEXT = 70;          // characters shown on each side of a match
const SNIPPETS_PER_CARD = 3; // matches shown on a card; the rest are in the reading view

let allNotes = [];       // every note the user has (for the sidebar counts and note chips)
let courses = [];        // course names
let lastNotes = [];      // notes that match the current course/search
let activeCourse = "";
let activeNote = "";     // id of the single note being searched, or "" for the whole course
let currentQuery = "";
let marks = [];          // every visible highlighted match, in page order
let current = -1;        // index into marks
let readerNoteId = "";   // note open in the reading view, or ""
let readerShowMatches = false; // reading view: "Matches only" instead of full text
let firstLoad = true;
let totalMatches = 0;    // every match in lastNotes (cards only show some of them)

// Motion: cards rise in one after another when you open a view (not while you type),
// and a note you just uploaded glows once.
const content = document.querySelector(".content");
let animateNextRender = false;
let justAddedId = "";
let sweptQuery = ""; // the search whose highlights were last drawn in

// ---- Motion helpers ----------------------------------------------------------------
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const motionOK = () => !reducedMotion.matches;
const canTransition = () => Boolean(document.startViewTransition) && motionOK();
if (document.startViewTransition) document.documentElement.classList.add("has-vt");

// View Transitions: the browser snapshots the page, we update the DOM, then it animates
// every named element (cards, course headers, the reading view) from its old place to
// its new one. Without the API, or with reduced motion, the DOM just updates.
// `after` runs once the animation is over.
let transitionCount = 0;
function withTransition(update, after) {
  if (!canTransition()) {
    update();
    if (after) after();
    return Promise.resolve();
  }
  const id = ++transitionCount;
  document.documentElement.classList.add("vt-local"); // turns on the names in style.css
  const transition = document.startViewTransition(update);
  transition.ready.catch(() => {});
  transition.finished.catch(() => {}).then(() => {
    if (after) after();
    if (id === transitionCount) document.documentElement.classList.remove("vt-local");
  });
  return transition.updateCallbackDone.catch((err) => console.error(err));
}

// Numbers that tick: each word that changed rolls up and out as the new one rolls in.
function tick(el, text) {
  const previous = el.dataset.value ?? el.textContent;
  if (previous === text) return;
  el.dataset.value = text;
  if (!motionOK() || !previous) {
    el.textContent = text;
    return;
  }
  const before = previous.split(" ");
  el.innerHTML = text
    .split(" ")
    .map((word, i) =>
      word === before[i]
        ? escapeHtml(word)
        : `<span class="tick"><span class="tick-out" aria-hidden="true">${escapeHtml(before[i] || "")}</span><span class="tick-in">${escapeHtml(word)}</span></span>`
    )
    .join(" ");
  clearTimeout(el.tickTimer);
  el.tickTimer = setTimeout(() => {
    if (el.dataset.value === text) el.textContent = text;
  }, 260);
}

// A small sideways shake that says "that didn't work".
function shake(el) {
  if (!motionOK() || !el.animate) return;
  const x = (px) => ({ transform: `translateX(${px}px)` });
  el.animate([x(0), x(-4), x(4), x(-4), x(4), x(-4), x(4), x(0)], { duration: 320, easing: "ease-in-out" });
}

// Cross-fade a button label to new text (old slides up and out, new slides in).
function swapLabel(label, text, instant = false) {
  label.dataset.target = text;
  if (label.textContent === text) return;
  if (instant || !motionOK() || !label.animate) {
    label.getAnimations().forEach((a) => a.cancel());
    label.textContent = text;
    return;
  }
  label
    .animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(-4px)" }], { duration: 120, easing: "ease-in" })
    .finished.then(() => {
      label.textContent = label.dataset.target;
      label.animate([{ opacity: 0, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }], { duration: 180, easing: "cubic-bezier(0.16, 1, 0.3, 1)" });
    })
    .catch(() => {});
}

// The highlighter: when a new search appears, the first marks are drawn in left to right.
function sweepHighlights(q) {
  if (!q) {
    sweptQuery = "";
    return;
  }
  if (q === sweptQuery) return;
  sweptQuery = q;
  if (!motionOK()) return;
  marks.slice(0, 10).forEach((m, i) => {
    m.style.setProperty("--d", `${i * 35}ms`);
    m.classList.add("sweep");
  });
}

// The selected sidebar row has a pill behind it that slides to the next selected row.
function placeIndicator() {
  const active = sidebar.querySelector(".side-link.active");
  if (!active) {
    sideIndicator.hidden = true;
    return;
  }
  const firstTime = sideIndicator.hidden || !sideIndicator.dataset.placed;
  sideIndicator.hidden = false;
  sideIndicator.classList.toggle("instant", firstTime);
  sideIndicator.style.transform = `translateY(${active.offsetTop}px)`;
  sideIndicator.style.height = `${active.offsetHeight}px`;
  sideIndicator.dataset.placed = "1";
}

// Courses whose notes are collapsed. Remembered in this browser between visits.
const collapsed = new Set();
try {
  JSON.parse(localStorage.getItem("collapsedCourses") || "[]").forEach((c) => collapsed.add(c));
} catch {}
function saveCollapsed() {
  try { localStorage.setItem("collapsedCourses", JSON.stringify([...collapsed])); } catch {}
}

// ---- Text helpers -------------------------------------------------------------
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Escape text and wrap every match of q in <mark>.
function highlight(text, q) {
  if (!q) return escapeHtml(text);
  const re = new RegExp(escapeRegex(q), "gi");
  let out = "";
  let last = 0;
  for (const m of text.matchAll(re)) {
    out += escapeHtml(text.slice(last, m.index)) + `<mark>${escapeHtml(m[0])}</mark>`;
    last = m.index + m[0].length;
  }
  return out + escapeHtml(text.slice(last));
}

function flatten(text) {
  return text.replace(/\s+/g, " ").trim();
}

// Start positions of every match of q in text.
function findOccurrences(text, q) {
  const re = new RegExp(escapeRegex(q), "gi");
  return [...text.matchAll(re)].map((m) => m.index);
}

// One short snippet per occurrence, with only that occurrence highlighted.
function occurrenceSnippet(text, index, q) {
  const start = Math.max(0, index - CONTEXT);
  const end = Math.min(text.length, index + q.length + CONTEXT);
  return (
    (start > 0 ? "…" : "") +
    escapeHtml(text.slice(start, index)) +
    `<mark>${escapeHtml(text.slice(index, index + q.length))}</mark>` +
    escapeHtml(text.slice(index + q.length, end)) +
    (end < text.length ? "…" : "")
  );
}

function plural(n, word) {
  return `${n} ${word}${n === 1 ? "" : (word.endsWith("h") ? "es" : "s")}`;
}

function formatDate(iso) {
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function hashText(text) {
  let hash = 0;
  for (const ch of text) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return hash;
}

// Each course gets one of six soft colours, picked from its name so it never changes.
const COURSE_COLOURS = ["blue", "purple", "pink", "orange", "green", "teal"];
function courseColour(course) {
  return `var(--c-${COURSE_COLOURS[hashText(course) % COURSE_COLOURS.length]})`;
}

function courseBadge(course) {
  return `<span class="badge" style="--course:${courseColour(course)}"><span class="dot"></span>${escapeHtml(course)}</span>`;
}

// ---- Icons ----------------------------------------------------------------------
const icon = {
  open: `<svg viewBox="0 0 24 24" aria-hidden="true"><path class="arrow" d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/></svg>`,
  search: `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/></svg>`,
  more: `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5.5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="18.5" cy="12" r="1.3"/></svg>`,
  trash: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V5h4v2M7 7l1 12a1.5 1.5 0 0 0 1.5 1.4h5A1.5 1.5 0 0 0 16 19l1-12"/></svg>`,
  read: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H10a2 2 0 0 1 2 2v14a2 2 0 0 0-2-2H5.5A1.5 1.5 0 0 1 4 16.5zM20 5.5A1.5 1.5 0 0 0 18.5 4H14a2 2 0 0 0-2 2v14a2 2 0 0 1 2-2h4.5a1.5 1.5 0 0 0 1.5-1.5z"/></svg>`,
  chevron: `<svg class="chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>`,
};

// ---- Note cards -----------------------------------------------------------------
function renderCard(n, q) {
  const flat = flatten(n.text);
  const hits = q ? findOccurrences(flat, q) : [];
  const titleHits = q ? findOccurrences(n.title, q).length : 0;
  const total = hits.length + titleHits;

  let body;
  if (hits.length) {
    const shown = hits.slice(0, SNIPPETS_PER_CARD);
    body = `<ol class="card-snippets">${shown.map((i) => `<li>${occurrenceSnippet(flat, i, q)}</li>`).join("")}</ol>`;
    if (hits.length > shown.length) {
      body += `<button type="button" class="more-matches" data-action="read" data-id="${n.id}">+ ${plural(hits.length - shown.length, "more match")} in this note</button>`;
    }
  } else if (flat) {
    body = `<p class="card-preview">${escapeHtml(flat.slice(0, 420))}</p>`;
  } else {
    body = `<p class="card-preview card-preview-empty">No text found in this PDF.</p>`;
  }

  return `
    <article class="note-card" data-id="${n.id}" style="--course:${courseColour(n.course)}; --vt-name:note-${n.id}">
      <div class="card-meta">
        ${courseBadge(n.course)}
        <span class="card-date">${formatDate(n.uploadedAt)}</span>
      </div>
      <h3 class="card-title"><button type="button" data-action="read" data-id="${n.id}">${highlight(n.title, q)}</button></h3>
      <div class="card-body">${body}</div>
      <div class="card-foot">
        ${q ? `<span class="match-count">${plural(total, "match")}</span>` : `<span class="card-file" title="${escapeHtml(n.fileName)}">${escapeHtml(n.fileName)}</span>`}
        <div class="card-actions">
          <a class="icon-btn icon-btn-sm" href="${escapeHtml(n.url)}" target="_blank" rel="noopener" aria-label="Open PDF of ${escapeHtml(n.title)}" title="Open PDF">${icon.open}</a>
          ${activeNote === n.id ? "" : `<button type="button" class="icon-btn icon-btn-sm" data-action="only" data-id="${n.id}" data-course="${escapeHtml(n.course)}" aria-label="Search only in ${escapeHtml(n.title)}" title="Search in this note">${icon.search}</button>`}
          <div class="menu-wrap">
            <button type="button" class="icon-btn icon-btn-sm" data-action="menu" aria-haspopup="true" aria-expanded="false" aria-label="More actions for ${escapeHtml(n.title)}" title="More">${icon.more}</button>
            <div class="menu" role="menu" hidden>
              <button type="button" role="menuitem" data-action="read" data-id="${n.id}">${icon.read}Read note</button>
              <a role="menuitem" href="${escapeHtml(n.url)}" target="_blank" rel="noopener">${icon.open}Open PDF</a>
              <button type="button" role="menuitem" class="danger" data-action="delete" data-id="${n.id}">${icon.trash}Delete</button>
            </div>
          </div>
        </div>
      </div>
    </article>`;
}

function renderGroup(course, notes, q) {
  const isCollapsed = collapsed.has(course);
  let matchCount = 0;
  if (q) {
    for (const n of notes) matchCount += findOccurrences(flatten(n.text), q).length + findOccurrences(n.title, q).length;
  }
  const summary = [plural(notes.length, "note")];
  if (q) summary.push(plural(matchCount, "match"));
  return `
    <section class="group${isCollapsed ? " collapsed" : ""}">
      <button type="button" class="group-head" data-course="${escapeHtml(course)}" aria-expanded="${!isCollapsed}" style="--vt-name:group-${hashText(course).toString(36)}">
        ${icon.chevron}
        <span class="dot" style="--course:${courseColour(course)}"></span>
        <span class="group-name">${escapeHtml(course)}</span>
        <span class="group-summary">${summary.join(" · ")}</span>
      </button>
      <div class="group-body"${isCollapsed ? " inert" : ""}>
        <div class="card-grid">${notes.map((n) => renderCard(n, q)).join("")}</div>
      </div>
    </section>`;
}

function renderSkeletons(count = 6) {
  const card = `
    <div class="note-card skeleton" aria-hidden="true">
      <div class="sk sk-badge"></div>
      <div class="sk sk-title"></div>
      <div class="sk sk-line"></div><div class="sk sk-line"></div><div class="sk sk-line short"></div>
    </div>`;
  results.innerHTML = `<div class="card-grid">${card.repeat(count)}</div>`;
  results.setAttribute("aria-busy", "true");
}

const emptyArt = `
  <svg class="empty-art" viewBox="0 0 120 96" aria-hidden="true">
    <rect class="sheet s3" x="30" y="14" width="60" height="72" rx="8" transform="rotate(-8 60 50)"/>
    <rect class="sheet s2" x="30" y="14" width="60" height="72" rx="8" transform="rotate(5 60 50)"/>
    <rect class="sheet s1" x="30" y="12" width="60" height="72" rx="8"/>
    <path class="lines" d="M42 32h36M42 42h36M42 52h24"/>
  </svg>`;

function renderEmpty() {
  const q = currentQuery;
  if (q) {
    const where = activeNote ? "This note doesn't" : activeCourse ? `No notes in ${escapeHtml(activeCourse)}` : "No notes";
    results.innerHTML = `
      <div class="empty">
        ${emptyArt}
        <h2 class="empty-title">${where} mention “${escapeHtml(q)}”</h2>
        <p class="empty-text">Check the spelling or try a shorter word.</p>
        <button type="button" class="btn btn-secondary" data-action="clear-search">Clear search</button>
      </div>`;
  } else {
    results.innerHTML = `
      <div class="empty">
        ${emptyArt}
        <h2 class="empty-title">Your stack is empty</h2>
        <p class="empty-text">Upload a PDF of your notes and StudyStack will read it, so you can search every word later.</p>
        <button type="button" class="btn btn-primary" data-action="upload">Add your first note</button>
      </div>`;
  }
}

// Draw the notes that match the current course/search.
function render() {
  const q = currentQuery;
  // On first load the skeleton cards fade out over the real ones instead of vanishing.
  const leavingSkeleton = results.getAttribute("aria-busy") === "true" && motionOK() ? results.firstElementChild : null;
  results.removeAttribute("aria-busy");
  pageTitle.textContent = activeCourse || "All notes";

  totalMatches = 0;
  if (q) {
    for (const n of lastNotes) totalMatches += findOccurrences(flatten(n.text), q).length + findOccurrences(n.title, q).length;
    tick(resultCount, `${plural(lastNotes.length, "note")} · ${plural(totalMatches, "match")}`);
  } else {
    tick(resultCount, plural(lastNotes.length, "note"));
  }

  if (!lastNotes.length) {
    renderEmpty();
  } else if (activeCourse) {
    results.innerHTML = `<div class="card-grid">${lastNotes.map((n) => renderCard(n, q)).join("")}</div>`;
  } else {
    // "All notes": one section per course.
    const groups = new Map();
    for (const n of lastNotes) {
      if (!groups.has(n.course)) groups.set(n.course, []);
      groups.get(n.course).push(n);
    }
    results.innerHTML = [...groups.keys()].sort().map((course) => renderGroup(course, groups.get(course), q)).join("");
  }

  // Entrance (first load only): each card gets its place in line (--i) so they rise in a
  // short cascade. Later changes glide with a view transition instead.
  content.classList.remove("enter");
  if (animateNextRender) {
    results.querySelectorAll(".note-card").forEach((card, i) => card.style.setProperty("--i", Math.min(i, 10)));
    void content.offsetWidth; // restart the animation
    content.classList.add("enter");
  }
  animateNextRender = false;
  if (leavingSkeleton) {
    leavingSkeleton.classList.add("skeleton-leaving");
    results.prepend(leavingSkeleton);
    setTimeout(() => leavingSkeleton.remove(), 260);
  }
  if (justAddedId) {
    const added = results.querySelector(`.note-card[data-id="${justAddedId}"]`);
    if (added) added.classList.add("just-added");
    justAddedId = "";
  }

  if (readerNoteId) renderReader();
  collectMarks();
  sweepHighlights(q);
}

// ---- Matches and the "2 of 5" stepper ------------------------------------------
// Matches are stepped through in the reading view when it is open, otherwise on the page.
function markRoot() {
  return readerNoteId ? readerBody : results;
}

function collectMarks() {
  marks = [...markRoot().querySelectorAll("mark")].filter((m) => !m.closest(".collapsed"));
  current = -1;
  updateMatchPos();
}

function updateMatchPos() {
  const nav = readerNoteId ? readerMatchNav : matchNav;
  const pos = readerNoteId ? readerMatchPos : matchPos;
  matchNav.hidden = true;
  readerMatchNav.hidden = true;
  if (!marks.length) return;
  nav.hidden = false;
  marks.forEach((m) => m.classList.remove("current"));
  if (current >= 0) marks[current].classList.add("current");
  // Cards show a few snippets each, so on the page there can be fewer marks than matches.
  const partial = !readerNoteId && marks.length < totalMatches;
  if (current >= 0) tick(pos, `${current + 1} of ${marks.length}${partial ? " shown" : ""}`);
  else tick(pos, partial ? `${marks.length} of ${totalMatches} shown` : plural(marks.length, "match"));
}

function step(delta) {
  if (!marks.length) return;
  current = current < 0 ? (delta > 0 ? 0 : marks.length - 1) : (current + delta + marks.length) % marks.length;
  updateMatchPos();
  marks[current].scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
}

// ---- Sidebar, chips and scope ----------------------------------------------------
function renderLibrary() {
  const counts = new Map();
  for (const n of allNotes) counts.set(n.course, (counts.get(n.course) || 0) + 1);

  allCountEl.textContent = allNotes.length || "";
  navAll.classList.toggle("active", !activeCourse);
  navAll.setAttribute("aria-current", activeCourse ? "false" : "page");

  courseNav.innerHTML = courses.length
    ? courses
        .map((c) => `
          <button type="button" class="side-link${c === activeCourse ? " active" : ""}" data-course="${escapeHtml(c)}" aria-current="${c === activeCourse ? "page" : "false"}">
            <span class="dot" style="--course:${courseColour(c)}"></span>
            <span class="side-label">${escapeHtml(c)}</span>
            <span class="side-count">${counts.get(c) || 0}</span>
          </button>`)
        .join("")
    : `<p class="side-empty">Courses appear here when you add a note.</p>`;

  courseList.innerHTML = courses.map((c) => `<option value="${escapeHtml(c)}">`).join("");

  // Small screens: the same course filter as chips.
  courseFilter.innerHTML = courses.length
    ? ["", ...courses]
        .map((c) => `<button type="button" class="chip${c === activeCourse ? " active" : ""}" data-course="${escapeHtml(c)}">${c ? `<span class="dot" style="--course:${courseColour(c)}"></span>${escapeHtml(c)}` : "All"}</button>`)
        .join("")
    : "";

  // Note chips: one per note in the selected course.
  if (!activeCourse) {
    noteFilter.hidden = true;
    noteFilter.innerHTML = "";
  } else {
    const notesInCourse = allNotes.filter((n) => n.course === activeCourse);
    noteFilter.innerHTML =
      `<button type="button" class="chip${activeNote ? "" : " active"}" data-id="">All notes in ${escapeHtml(activeCourse)}</button>` +
      notesInCourse
        .map((n) => `<button type="button" class="chip${n.id === activeNote ? " active" : ""}" data-id="${n.id}" data-title="${escapeHtml(n.title)}">${escapeHtml(n.title)}</button>`)
        .join("");
    noteFilter.hidden = false;
  }
  renderScope();
  placeIndicator();
}

function renderScope() {
  if (!activeCourse) {
    scopeEl.hidden = true;
    return;
  }
  const note = activeNote && allNotes.find((n) => n.id === activeNote);
  scopeEl.innerHTML =
    `<span class="scope-label">Searching in:</span> <span class="scope-path">${escapeHtml(activeCourse)}` +
    (note ? ` <span class="sep">›</span> ${escapeHtml(note.title)}` : "") +
    `</span> <button type="button" class="scope-clear" aria-label="${note ? "Search the whole course" : "Search all courses"}">` +
    `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>`;
  scopeEl.hidden = false;
}

// ---- Loading data ------------------------------------------------------------------
// The user's courses and all their notes (for the sidebar, counts and note chips).
async function loadLibrary() {
  const [courseRes, notesRes] = await Promise.all([api("/api/courses"), api("/api/notes")]);
  courses = await courseRes.json();
  allNotes = await notesRes.json();
  if (activeCourse && !courses.includes(activeCourse)) activeCourse = "";
  if (activeNote && !allNotes.some((n) => n.id === activeNote && n.course === activeCourse)) activeNote = "";
  if (readerNoteId && !allNotes.some((n) => n.id === readerNoteId)) closeReader();
  renderLibrary();
}

// The notes that match the current course and search word.
async function loadNotes() {
  currentQuery = searchInput.value.trim();
  const params = new URLSearchParams();
  if (currentQuery) params.set("q", currentQuery);
  if (activeCourse) params.set("course", activeCourse);
  lastNotes = await (await api(`/api/notes?${params}`)).json();
  if (activeNote) lastNotes = lastNotes.filter((n) => n.id === activeNote);
  // First load uses the entrance cascade; every later change glides.
  if (animateNextRender || results.getAttribute("aria-busy") === "true") render();
  else await withTransition(render);
}

async function refresh({ skeleton = false, animate = false } = {}) {
  if (skeleton) renderSkeletons();
  animateNextRender = animate;
  try {
    await loadLibrary();
    await loadNotes();
  } catch (err) {
    if (err.message !== "Signed out") showToast("Couldn't load your notes. Check your connection and try again.", true);
  }
}

// Change what's shown: a course ("" = all notes), optionally one note in it.
async function setScope(course, noteId = "") {
  activeCourse = course;
  activeNote = noteId;
  if (noteId) {
    collapsed.delete(course);
    saveCollapsed();
  }
  closeSidebar();
  renderLibrary();
  await refresh();
  if (noteId) await openReader(noteId);
}

// ---- Reading view -----------------------------------------------------------------
function renderReader(animate = false, morph = false) {
  const note = allNotes.find((n) => n.id === readerNoteId) || lastNotes.find((n) => n.id === readerNoteId);
  if (!note) return closeReader();
  const q = currentQuery;
  const text = note.text.trim();
  const flat = flatten(note.text);
  const hits = q ? findOccurrences(flat, q) : [];

  readerMode.hidden = !q;
  const showMatches = q && readerShowMatches;
  readerMode.querySelectorAll(".seg-btn").forEach((b) => {
    const on = (b.dataset.mode === "matches") === Boolean(showMatches);
    b.classList.toggle("active", on);
    b.setAttribute("aria-pressed", String(on));
  });
  readerOpenPdf.href = note.url;

  let body;
  if (!text) {
    body = `<p class="reader-empty">No text found in this PDF. Open the PDF to read it.</p>`;
  } else if (showMatches) {
    body = hits.length
      ? `<ol class="reader-matches">${hits.map((i, k) => `<li><span class="occ-num">${k + 1}</span><span>${occurrenceSnippet(flat, i, q)}</span></li>`).join("")}</ol>`
      : `<p class="reader-empty">This note doesn't mention “${escapeHtml(q)}”.</p>`;
  } else {
    body = `<div class="reader-text">${highlight(text, q)}</div>`;
  }

  readerBody.innerHTML = `
    <header class="reader-head">
      <h2 id="reader-title" class="reader-title">${highlight(note.title, q)}</h2>
      <p class="reader-meta">${courseBadge(note.course)}<span>${formatDate(note.uploadedAt)}</span><span class="reader-file">${escapeHtml(note.fileName)}</span></p>
    </header>
    ${body}`;
  readerBody.classList.remove("enter");
  readerBody.classList.toggle("morph", morph); // the title arrives by morphing, so it doesn't fade
  if (animate) {
    void readerBody.offsetWidth;
    readerBody.classList.add("enter");
  }
}

let readerOpener = null; // element to return focus to when the reader closes

// The card's title, if it can be seen (it is the start or end point of the title morph).
function visibleCardTitle(id) {
  const title = results.querySelector(`.note-card[data-id="${id}"] .card-title`);
  return title && title.getClientRects().length && !title.closest(".collapsed") ? title : null;
}

async function openReader(id) {
  const wasOpen = Boolean(readerNoteId);
  if (!wasOpen) readerOpener = document.activeElement;
  // Shared-element morph: the card title and the reader title get the same
  // view-transition-name, so the browser flies one into the other.
  const cardTitle = !wasOpen && canTransition() ? visibleCardTitle(id) : null;
  if (cardTitle) cardTitle.style.viewTransitionName = "note-title";

  const update = () => {
    if (cardTitle) cardTitle.style.viewTransitionName = "";
    readerNoteId = id;
    readerShowMatches = false;
    renderReader(true, Boolean(cardTitle));
    reader.hidden = false;
    document.body.classList.add("reading");
    results.querySelectorAll(".note-card.is-open").forEach((c) => c.classList.remove("is-open"));
    const card = results.querySelector(`.note-card[data-id="${id}"]`);
    if (card) card.classList.add("is-open");
    reader.scrollTop = 0;
    readerBody.scrollTop = 0;
    collectMarks();
  };
  if (wasOpen) update();
  else await withTransition(update);
  if (!wasOpen && document.activeElement !== searchInput) document.getElementById("close-reader").focus();
}

// Closing from the × or Escape plays the morph in reverse (reader title → card title).
function closeReaderAnimated() {
  if (!readerNoteId) return Promise.resolve();
  const cardTitle = canTransition() ? visibleCardTitle(readerNoteId) : null;
  return withTransition(
    () => {
      closeReader();
      if (cardTitle) cardTitle.style.viewTransitionName = "note-title";
    },
    () => {
      if (cardTitle) cardTitle.style.viewTransitionName = "";
    }
  );
}

function closeReader() {
  if (!readerNoteId) return;
  readerNoteId = "";
  reader.hidden = true;
  document.body.classList.remove("reading");
  results.querySelectorAll(".note-card.is-open").forEach((c) => c.classList.remove("is-open"));
  collectMarks();
  if (readerOpener && document.contains(readerOpener)) readerOpener.focus();
  readerOpener = null;
}

document.getElementById("close-reader").addEventListener("click", async () => {
  // Closing a note you were searching inside goes back to the whole course.
  const leaveNoteScope = activeNote && activeNote === readerNoteId;
  await closeReaderAnimated();
  if (leaveNoteScope) setScope(activeCourse);
});
readerMode.addEventListener("click", (e) => {
  const btn = e.target.closest(".seg-btn");
  if (!btn) return;
  readerShowMatches = btn.dataset.mode === "matches";
  renderReader();
  collectMarks();
});
document.getElementById("reader-prev").addEventListener("click", () => step(-1));

// ---- Resizable reading view ----------------------------------------------------------------
// Drag the left edge: left makes the panel wider, right makes it narrower. The width is
// kept in --reader-w (the cards beside it make room using the same variable) and
// remembered in this browser. Double-click the edge to go back to the default width.
const readerResize = document.getElementById("reader-resize");
const READER_MIN_WIDTH = 380;
const KEY_STEP = 32;
let readerWidth = null; // the user's width in px, or null for the default

try {
  const saved = parseInt(localStorage.getItem("readerWidth"), 10);
  if (saved > 0) readerWidth = saved;
} catch {}

// Leave at least 300px for the cards next to the panel.
function readerMaxWidth() {
  const sidebarWidth = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--sidebar-w")) || 248;
  return Math.max(READER_MIN_WIDTH, window.innerWidth - sidebarWidth - 300);
}

function clampReaderWidth(px) {
  return Math.round(Math.min(readerMaxWidth(), Math.max(READER_MIN_WIDTH, px)));
}

function applyReaderWidth() {
  if (readerWidth === null) document.documentElement.style.removeProperty("--reader-w");
  else document.documentElement.style.setProperty("--reader-w", `${clampReaderWidth(readerWidth)}px`);
  syncResizeLabel();
}

function syncResizeLabel() {
  readerResize.setAttribute("aria-valuemin", String(READER_MIN_WIDTH));
  readerResize.setAttribute("aria-valuemax", String(Math.round(readerMaxWidth())));
  const width = reader.getBoundingClientRect().width;
  if (width) readerResize.setAttribute("aria-valuenow", String(Math.round(width)));
}

function saveReaderWidth() {
  try {
    if (readerWidth === null) localStorage.removeItem("readerWidth");
    else localStorage.setItem("readerWidth", String(readerWidth));
  } catch {}
}

let resizeDrag = null; // { startX, startWidth } while dragging
readerResize.addEventListener("pointerdown", (e) => {
  if (e.button !== 0) return;
  e.preventDefault();
  readerResize.setPointerCapture(e.pointerId);
  resizeDrag = { startX: e.clientX, startWidth: reader.getBoundingClientRect().width };
  document.documentElement.classList.add("resizing-reader");
});
readerResize.addEventListener("pointermove", (e) => {
  if (!resizeDrag) return;
  // The panel is on the right, so moving the pointer left makes it wider.
  readerWidth = clampReaderWidth(resizeDrag.startWidth + (resizeDrag.startX - e.clientX));
  applyReaderWidth();
});
function endResize() {
  if (!resizeDrag) return;
  resizeDrag = null;
  document.documentElement.classList.remove("resizing-reader");
  saveReaderWidth();
}
readerResize.addEventListener("pointerup", endResize);
readerResize.addEventListener("pointercancel", endResize);
readerResize.addEventListener("dblclick", () => {
  readerWidth = null;
  applyReaderWidth();
  saveReaderWidth();
});
readerResize.addEventListener("keydown", (e) => {
  const width = reader.getBoundingClientRect().width;
  const next = { ArrowLeft: width + KEY_STEP, ArrowRight: width - KEY_STEP, Home: READER_MIN_WIDTH, End: readerMaxWidth() }[e.key];
  if (next === undefined) return;
  e.preventDefault();
  readerWidth = clampReaderWidth(next);
  applyReaderWidth();
  saveReaderWidth();
});
readerResize.addEventListener("focus", syncResizeLabel);
window.addEventListener("resize", applyReaderWidth);
applyReaderWidth();
document.getElementById("reader-next").addEventListener("click", () => step(1));

// ---- Upload dialog -----------------------------------------------------------------
function setDropzoneFile(file) {
  if (file) {
    dropzone.classList.add("has-file");
    dropzoneText.innerHTML = `<strong>${escapeHtml(file.name)}</strong>`;
    const size = file.size < 1024 * 1024 ? `${Math.max(1, Math.round(file.size / 1024))} KB` : `${(file.size / 1024 / 1024).toFixed(1)} MB`;
    dropzoneHint.textContent = `${size} · click to choose another`;
  } else {
    dropzone.classList.remove("has-file");
    dropzoneText.innerHTML = `<strong>Drop a PDF here</strong> or <span class="fake-link">browse</span>`;
    dropzoneHint.textContent = "Up to 20 MB";
  }
}

function setUploadStatus(message, isError = false) {
  uploadStatus.textContent = message;
  uploadStatus.classList.toggle("error", isError);
}

function openUpload() {
  setUploadStatus("");
  closeSidebar();
  uploadDialog.showModal();
}

function closeUpload() {
  uploadDialog.close();
}

uploadDialog.addEventListener("close", () => {
  if (!uploadBtn.disabled) {
    form.reset();
    setDropzoneFile(null);
    setUploadStatus("");
  }
});

fileInput.addEventListener("change", () => {
  setDropzoneFile(fileInput.files[0]);
  setUploadStatus("");
});

// Dropping a file puts it into the same <input type="file"> that gets uploaded.
["dragenter", "dragover"].forEach((type) =>
  dropzone.addEventListener(type, (e) => {
    e.preventDefault();
    dropzone.classList.add("dragging");
  })
);
["dragleave", "dragend"].forEach((type) => dropzone.addEventListener(type, () => dropzone.classList.remove("dragging")));
dropzone.addEventListener("drop", (e) => {
  e.preventDefault();
  dropzone.classList.remove("dragging");
  const file = e.dataTransfer.files[0];
  if (!file) return;
  if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
    setUploadStatus("That file isn't a PDF. Only PDF files can be uploaded.", true);
    return;
  }
  const files = new DataTransfer();
  files.items.add(file);
  fileInput.files = files.files;
  setDropzoneFile(file);
  setUploadStatus("");
});

// The Upload button becomes a slim progress bar while the note uploads and is read.
// The label says "Uploading…" first, then "Reading your note…" (pdf-parse takes a moment).
let uploadPhaseTimer;
function setUploading(busy) {
  uploadBtn.disabled = busy;
  uploadBtn.classList.toggle("loading", busy);
  uploadBtn.classList.remove("done");
  clearTimeout(uploadPhaseTimer);
  swapLabel(uploadLabel, busy ? "Uploading…" : "Upload", !busy);
  if (busy) uploadPhaseTimer = setTimeout(() => swapLabel(uploadLabel, "Reading your note…"), 900);
  form.querySelectorAll("input").forEach((el) => (el.disabled = busy));
  document.getElementById("cancel-upload").disabled = busy;
}

// Success: the bar completes and a checkmark draws itself before the dialog closes.
function showUploadDone() {
  clearTimeout(uploadPhaseTimer);
  uploadBtn.classList.remove("loading");
  uploadBtn.classList.add("done");
  return new Promise((done) => setTimeout(done, motionOK() ? 700 : 200));
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!fileInput.files.length) return setUploadStatus("Choose a PDF to upload.", true);
  if (!form.course.value.trim()) {
    form.course.focus();
    return setUploadStatus("Enter a course, like COMP 3962.", true);
  }
  setUploadStatus("");
  // FormData is built before the inputs are disabled (disabled inputs aren't sent).
  const formData = new FormData(form);
  setUploading(true);
  try {
    const res = await api("/api/notes", { method: "POST", body: formData });
    const body = await res.json();
    if (!res.ok) throw new Error(body.error);
    await showUploadDone();
    setUploading(false);
    closeUpload();
    showToast(`Saved “${body.title}” to ${body.course}.`);
    justAddedId = body.id;
    await refresh();
  } catch (err) {
    setUploading(false);
    if (err.message !== "Signed out") {
      setUploadStatus(err.message || "Upload failed. Try again.", true);
      shake(uploadDialog);
    }
  }
});

document.getElementById("open-upload").addEventListener("click", openUpload);
document.getElementById("open-upload-mobile").addEventListener("click", openUpload);
document.getElementById("close-upload").addEventListener("click", closeUpload);
document.getElementById("cancel-upload").addEventListener("click", closeUpload);
// Don't let Escape close the dialog halfway through an upload.
uploadDialog.addEventListener("cancel", (e) => {
  if (uploadBtn.disabled) e.preventDefault();
});
// Clicking the blurred area outside a dialog closes it.
for (const dialog of [uploadDialog, confirmDialog]) {
  dialog.addEventListener("click", (e) => {
    if (e.target !== dialog || uploadBtn.disabled) return;
    const r = dialog.getBoundingClientRect();
    const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    if (!inside) dialog.close();
  });
}

// ---- Delete confirmation ------------------------------------------------------------
// Resolves true if the user clicks Delete, false if they cancel.
function confirmDelete(title) {
  document.getElementById("confirm-text").textContent =
    `“${title}” and its PDF will be removed from your stack. You can't undo this.`;
  confirmDialog.showModal();
  document.getElementById("confirm-cancel").focus();
  return new Promise((resolve) => {
    const done = (answer) => {
      confirmDialog.removeEventListener("close", onClose);
      resolve(answer);
    };
    const onClose = () => done(confirmDialog.returnValue === "delete");
    confirmDialog.returnValue = "";
    confirmDialog.addEventListener("close", onClose);
  });
}
document.getElementById("confirm-cancel").addEventListener("click", () => confirmDialog.close());
document.getElementById("confirm-ok").addEventListener("click", () => confirmDialog.close("delete"));

async function deleteNote(id) {
  const note = allNotes.find((n) => n.id === id);
  if (!note || !(await confirmDelete(note.title))) return;
  try {
    const res = await api(`/api/notes/${id}`, { method: "DELETE" });
    if (!res.ok) throw new Error();
    if (readerNoteId === id) closeReader();
    showToast(`Deleted “${note.title}”.`);
    await refresh();
  } catch (err) {
    if (err.message !== "Signed out") showToast("Couldn't delete that note. Try again.", true);
  }
}

// ---- Card "⋯" menus -------------------------------------------------------------------
function closeMenus(except) {
  document.querySelectorAll(".menu:not([hidden])").forEach((menu) => {
    if (menu === except) return;
    menu.hidden = true;
    menu.closest(".note-card")?.classList.remove("menu-open");
    menu.previousElementSibling.setAttribute("aria-expanded", "false");
  });
}

function toggleMenu(button) {
  const menu = button.nextElementSibling;
  const open = menu.hidden;
  closeMenus(menu);
  menu.hidden = !open;
  button.setAttribute("aria-expanded", String(open));
  button.closest(".note-card").classList.toggle("menu-open", open);
  if (open) menu.querySelector("[role=menuitem]").focus();
}

document.addEventListener("click", (e) => {
  if (!e.target.closest(".menu-wrap")) closeMenus();
});

// ---- Toast ------------------------------------------------------------------------------
let toastTimer;
function showToast(message, isError = false) {
  toast.textContent = message;
  toast.classList.toggle("error", isError);
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toast.hidden = true), 3500);
}

// ---- Mobile sidebar drawer ---------------------------------------------------------------
function openSidebar() {
  sidebar.classList.add("open");
  sidebarScrim.hidden = false;
  openSidebarBtn.setAttribute("aria-expanded", "true");
  document.getElementById("close-sidebar").focus();
}
function closeSidebar() {
  if (!sidebar.classList.contains("open")) return;
  sidebar.classList.remove("open");
  sidebarScrim.hidden = true;
  openSidebarBtn.setAttribute("aria-expanded", "false");
}
openSidebarBtn.addEventListener("click", openSidebar);
document.getElementById("close-sidebar").addEventListener("click", () => {
  closeSidebar();
  openSidebarBtn.focus();
});
sidebarScrim.addEventListener("click", closeSidebar);

// ---- Search ------------------------------------------------------------------------------
let searchTimer;
searchInput.addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    readerShowMatches = false;
    loadNotes().catch(() => {});
  }, 200);
});
// Enter = next match, Shift+Enter = previous match.
searchInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    step(e.shiftKey ? -1 : 1);
  }
});
document.getElementById("prev-match").addEventListener("click", () => step(-1));
document.getElementById("next-match").addEventListener("click", () => step(1));

// ⌘K / Ctrl+K focuses the search; Escape closes whatever is on top.
const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
document.getElementById("search-shortcut").textContent = isMac ? "⌘K" : "Ctrl K";
document.addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    closeSidebar();
    searchInput.focus();
    searchInput.select();
    return;
  }
  if (e.key !== "Escape" || uploadDialog.open || confirmDialog.open) return;
  if (document.querySelector(".menu:not([hidden])")) {
    const menuButton = document.querySelector(".menu:not([hidden])").previousElementSibling;
    closeMenus();
    menuButton.focus();
  } else if (sidebar.classList.contains("open")) {
    closeSidebar();
    openSidebarBtn.focus();
  } else if (readerNoteId) {
    document.getElementById("close-reader").click();
  }
});

// ---- Clicks in the sidebar, chips, scope and cards ------------------------------------------
function onCourseClick(e) {
  const link = e.target.closest("[data-course]");
  if (link) setScope(link.dataset.course);
}
navAll.addEventListener("click", onCourseClick);
courseNav.addEventListener("click", onCourseClick);
courseFilter.addEventListener("click", onCourseClick);

noteFilter.addEventListener("click", (e) => {
  const chip = e.target.closest(".chip");
  if (!chip) return;
  if (chip.dataset.id) setScope(activeCourse, chip.dataset.id);
  else {
    if (activeNote) closeReader();
    setScope(activeCourse);
  }
});

// × goes up one level: note → whole course → all courses.
scopeEl.addEventListener("click", (e) => {
  if (!e.target.closest(".scope-clear")) return;
  if (activeNote) {
    closeReader();
    setScope(activeCourse);
  } else setScope("");
});

results.addEventListener("click", (e) => {
  const head = e.target.closest(".group-head");
  if (head) {
    const course = head.dataset.course;
    const group = head.closest(".group");
    const body = group.querySelector(".group-body");
    const isCollapsed = !collapsed.has(course);
    isCollapsed ? collapsed.add(course) : collapsed.delete(course);
    saveCollapsed();
    // Clip the cards only while the section slides open or shut.
    group.classList.add("animating");
    setTimeout(() => group.classList.remove("animating"), 360); // the slide takes 320ms
    group.classList.toggle("collapsed", isCollapsed);
    head.setAttribute("aria-expanded", String(!isCollapsed));
    body.inert = isCollapsed;
    collectMarks();
    return;
  }

  const actionEl = e.target.closest("[data-action]");
  const action = actionEl && actionEl.dataset.action;
  if (action === "menu") return toggleMenu(actionEl);
  if (action === "delete") {
    closeMenus();
    return deleteNote(actionEl.dataset.id);
  }
  if (action === "only") {
    setScope(actionEl.dataset.course, actionEl.dataset.id).then(() => searchInput.focus());
    return;
  }
  if (action === "read") {
    closeMenus();
    return openReader(actionEl.dataset.id);
  }
  if (action === "upload") return openUpload();
  if (action === "clear-search") {
    searchInput.value = "";
    loadNotes();
    searchInput.focus();
    return;
  }

  // A click anywhere else on a card (not a link or button) opens the reading view.
  const card = e.target.closest(".note-card:not(.skeleton)");
  if (card && !e.target.closest("a, button, .menu")) openReader(card.dataset.id);
});

// A soft light follows the pointer across the card under it (mouse and trackpad only).
results.addEventListener("pointermove", (e) => {
  if (e.pointerType !== "mouse") return;
  const card = e.target.closest(".note-card:not(.skeleton)");
  if (!card) return;
  const r = card.getBoundingClientRect();
  card.style.setProperty("--mx", `${e.clientX - r.left}px`);
  card.style.setProperty("--my", `${e.clientY - r.top}px`);
});

// The top bar gets its hairline and blur once content scrolls under it. A 1px sentinel
// sits at the top of the page; when it leaves the screen, the page has scrolled.
if ("IntersectionObserver" in window) {
  new IntersectionObserver(([entry]) => topbar.classList.toggle("scrolled", !entry.isIntersecting)).observe(
    document.getElementById("top-sentinel")
  );
}

// ---- Start ---------------------------------------------------------------------------------
if (user) {
  refresh({ skeleton: true, animate: true }).finally(() => (firstLoad = false));
}
