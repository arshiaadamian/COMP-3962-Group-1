const form = document.getElementById("upload-form");
const uploadBtn = document.getElementById("upload-btn");
const uploadStatus = document.getElementById("upload-status");
const searchInput = document.getElementById("search");
const courseFilter = document.getElementById("course-filter");
const courseList = document.getElementById("course-list");
const results = document.getElementById("results");
const resultCount = document.getElementById("result-count");
const matchNav = document.getElementById("match-nav");
const matchPos = document.getElementById("match-pos");
const noteFilter = document.getElementById("note-filter");
const scopeEl = document.getElementById("scope");
const uploadDialog = document.getElementById("upload-dialog");
const toast = document.getElementById("toast");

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

// fetch() for our own API: sends the ID token so the server knows whose notes these
// are, and goes back to the sign-in page if the token is missing or expired.
async function api(url, options = {}) {
  const headers = { ...options.headers, Authorization: `Bearer ${sessionStorage.getItem("idToken") || ""}` };
  const res = await fetch(url, { ...options, headers });
  if (res.status === 401) {
    sessionStorage.removeItem("idToken");
    sessionStorage.removeItem("accessToken");
    location.replace("auth.html");
    throw new Error("Signed out");
  }
  return res;
}

const CONTEXT = 70; // characters shown on each side of a match

let activeCourse = "";
let activeNote = ""; // id of the single note being searched, or "" for the whole course
let currentQuery = "";
let marks = [];      // every visible highlighted match, in page order
let current = -1;    // index into marks
const openFullText = new Set(); // ids of notes showing their full text

// Courses whose notes are collapsed. Remembered in this browser between visits.
const collapsed = new Set();
try {
  JSON.parse(localStorage.getItem("collapsedCourses") || "[]").forEach((c) => collapsed.add(c));
} catch {}
function saveCollapsed() {
  try { localStorage.setItem("collapsedCourses", JSON.stringify([...collapsed])); } catch {}
}

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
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

function renderNote(n, q) {
  const flat = flatten(n.text);
  const hits = q ? findOccurrences(flat, q) : [];
  const titleHits = q ? findOccurrences(n.title, q).length : 0;
  const total = hits.length + titleHits;
  const showFull = openFullText.has(n.id);

  let body;
  if (showFull) {
    body = `<div class="full-text">${n.text.trim() ? highlight(n.text.trim(), q) : "No text found in this note."}</div>`;
  } else if (hits.length) {
    body = `<ol class="occurrences">${hits
      .map((i, k) => `<li><span class="occ-num">${k + 1}</span><span>${occurrenceSnippet(flat, i, q)}</span></li>`)
      .join("")}</ol>`;
  } else {
    const preview = flat ? flat.slice(0, 180) + (flat.length > 180 ? "…" : "") : "No text found in this note.";
    body = `<p class="snippet">${escapeHtml(preview)}</p>`;
  }

  return `
    <li class="note" data-id="${n.id}">
      <div class="note-head">
        <a class="note-title" href="${n.url}" target="_blank" rel="noopener">${highlight(n.title, q)}</a>
        <span class="note-meta">
          ${q ? `<span class="count">${total === 1 ? "1 match" : `${total} matches`}</span>` : ""}
          <span class="badge">${escapeHtml(n.course)}</span>
          ${new Date(n.uploadedAt).toLocaleDateString()}
          ${activeNote === n.id ? "" : `<button type="button" class="only-btn" data-id="${n.id}" data-course="${escapeHtml(n.course)}" aria-label="Search only in ${escapeHtml(n.title)}">Search</button>`}
          <button type="button" class="delete" data-id="${n.id}" aria-label="Delete ${escapeHtml(n.title)}">Delete</button>
        </span>
      </div>
      ${body}
      ${flat ? `<button type="button" class="link-btn toggle-full" data-id="${n.id}">${showFull ? "Show matches only" : "Show full text"}</button>` : ""}
    </li>`;
}

function renderGroup(course, notes, q) {
  const isCollapsed = collapsed.has(course);
  let matchCount = 0;
  if (q) {
    for (const n of notes) matchCount += findOccurrences(flatten(n.text), q).length + findOccurrences(n.title, q).length;
  }
  const summary = [notes.length === 1 ? "1 note" : `${notes.length} notes`];
  if (q) summary.push(matchCount === 1 ? "1 match" : `${matchCount} matches`);
  return `
    <li class="group${isCollapsed ? " collapsed" : ""}">
      <button type="button" class="group-head" data-course="${escapeHtml(course)}" aria-expanded="${!isCollapsed}">
        <svg class="chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
        <span class="group-name">${escapeHtml(course)}</span>
        <span class="group-summary">${summary.join(" · ")}</span>
      </button>
      <ul class="group-notes"${isCollapsed ? " hidden" : ""}>${notes.map((n) => renderNote(n, q)).join("")}</ul>
    </li>`;
}

// Gather the visible matches and keep the "2 of 5" stepper in sync.
function collectMarks(keepPosition) {
  marks = [...results.querySelectorAll(".group:not(.collapsed) mark")];
  if (!marks.length) {
    current = -1;
    matchNav.hidden = true;
    return;
  }
  matchNav.hidden = false;
  if (!keepPosition || current >= marks.length) current = -1;
  updateMatchPos();
}

function updateMatchPos() {
  marks.forEach((m) => m.classList.remove("current"));
  if (current >= 0) marks[current].classList.add("current");
  matchPos.textContent = current >= 0 ? `${current + 1} of ${marks.length}` : `${marks.length} matches`;
}

function step(delta) {
  if (!marks.length) return;
  current = current < 0 ? (delta > 0 ? 0 : marks.length - 1) : (current + delta + marks.length) % marks.length;
  updateMatchPos();
  marks[current].scrollIntoView({ behavior: "smooth", block: "center" });
}

async function loadCourses() {
  const courses = await (await api("/api/courses")).json();
  courseList.innerHTML = courses.map((c) => `<option value="${escapeHtml(c)}">`).join("");
  if (activeCourse && !courses.includes(activeCourse)) activeCourse = "";
  courseFilter.innerHTML = ["", ...courses]
    .map((c) => `<button type="button" class="chip${c === activeCourse ? " active" : ""}" data-course="${escapeHtml(c)}">${c ? escapeHtml(c) : "All courses"}</button>`)
    .join("");
}

let lastNotes = [];
function render(keepPosition = false) {
  const q = currentQuery;
  resultCount.textContent = lastNotes.length === 1 ? "1 note" : `${lastNotes.length} notes`;
  if (!lastNotes.length) {
    results.innerHTML = `<li class="note muted">${q ? (activeNote ? "This note doesn't contain that word." : "No notes contain that word yet.") : "No notes yet. Use + Add note to upload one."}</li>`;
  } else {
    const groups = new Map();
    for (const n of lastNotes) {
      if (!groups.has(n.course)) groups.set(n.course, []);
      groups.get(n.course).push(n);
    }
    results.innerHTML = [...groups.keys()].sort().map((course) => renderGroup(course, groups.get(course), q)).join("");
  }
  collectMarks(keepPosition);
}

async function loadNotes() {
  currentQuery = searchInput.value.trim();
  const params = new URLSearchParams();
  if (currentQuery) params.set("q", currentQuery);
  if (activeCourse) params.set("course", activeCourse);
  lastNotes = await (await api(`/api/notes?${params}`)).json();
  if (activeNote) lastNotes = lastNotes.filter((n) => n.id === activeNote);
  render();
}

// Second row of chips: one per note in the selected course.
async function loadNoteChips() {
  if (!activeCourse) {
    noteFilter.hidden = true;
    noteFilter.innerHTML = "";
    activeNote = "";
  } else {
    const notes = await (await api(`/api/notes?course=${encodeURIComponent(activeCourse)}`)).json();
    if (activeNote && !notes.some((n) => n.id === activeNote)) activeNote = "";
    noteFilter.innerHTML =
      `<button type="button" class="chip${activeNote ? "" : " active"}" data-id="">All notes in ${escapeHtml(activeCourse)}</button>` +
      notes
        .map((n) => `<button type="button" class="chip${n.id === activeNote ? " active" : ""}" data-id="${n.id}" data-title="${escapeHtml(n.title)}">${escapeHtml(n.title)}</button>`)
        .join("");
    noteFilter.hidden = false;
  }
  renderScope();
}

function renderScope() {
  if (!activeCourse) {
    scopeEl.hidden = true;
    return;
  }
  const chip = activeNote && noteFilter.querySelector(`.chip[data-id="${activeNote}"]`);
  const noteTitle = chip ? chip.dataset.title : "";
  scopeEl.innerHTML =
    `Searching in: <span class="scope-path">${escapeHtml(activeCourse)}` +
    (noteTitle ? `<span class="sep">›</span>${escapeHtml(noteTitle)}` : "") +
    `</span><button type="button" class="scope-clear" aria-label="${noteTitle ? "Search the whole course" : "Search all courses"}">&times;</button>`;
  scopeEl.hidden = false;
}

async function setScope(course, noteId = "") {
  activeCourse = course;
  activeNote = noteId;
  if (noteId) {
    openFullText.add(noteId); // a single note opens in its full-text view
    collapsed.delete(course);
    saveCollapsed();
  }
  await loadCourses();
  await loadNoteChips();
  await loadNotes();
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  uploadBtn.disabled = true;
  uploadStatus.className = "status";
  uploadStatus.textContent = "Uploading and reading the text…";
  try {
    const res = await api("/api/notes", { method: "POST", body: new FormData(form) });
    const body = await res.json();
    if (!res.ok) throw new Error(body.error);
    form.reset();
    uploadStatus.textContent = "";
    uploadDialog.close();
    showToast(`Saved "${body.title}" to ${body.course}.`);
    await loadCourses();
    await loadNoteChips();
    await loadNotes();
  } catch (err) {
    uploadStatus.className = "status error";
    uploadStatus.textContent = err.message;
  } finally {
    uploadBtn.disabled = false;
  }
});

// Upload pop-up. Escape closes a <dialog> on its own.
function openUpload() {
  uploadStatus.className = "status";
  uploadStatus.textContent = "";
  uploadDialog.showModal();
}
document.getElementById("open-upload").addEventListener("click", openUpload);
document.getElementById("close-upload").addEventListener("click", () => uploadDialog.close());
document.getElementById("cancel-upload").addEventListener("click", () => uploadDialog.close());
// Clicking the dark area outside the pop-up also closes it.
uploadDialog.addEventListener("click", (e) => {
  if (e.target !== uploadDialog) return;
  const r = uploadDialog.getBoundingClientRect();
  const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  if (!inside) uploadDialog.close();
});

let toastTimer;
function showToast(message) {
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toast.hidden = true), 3500);
}

let searchTimer;
searchInput.addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(loadNotes, 200);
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

courseFilter.addEventListener("click", (e) => {
  const chip = e.target.closest(".chip");
  if (!chip) return;
  setScope(chip.dataset.course);
});

noteFilter.addEventListener("click", (e) => {
  const chip = e.target.closest(".chip");
  if (chip) setScope(activeCourse, chip.dataset.id);
});

// × goes up one level: note → whole course → all courses.
scopeEl.addEventListener("click", (e) => {
  if (!e.target.closest(".scope-clear")) return;
  if (activeNote) setScope(activeCourse);
  else setScope("");
});

results.addEventListener("click", async (e) => {
  const head = e.target.closest(".group-head");
  if (head) {
    const course = head.dataset.course;
    collapsed.has(course) ? collapsed.delete(course) : collapsed.add(course);
    saveCollapsed();
    render();
    return;
  }
  const only = e.target.closest(".only-btn");
  if (only) {
    setScope(only.dataset.course, only.dataset.id);
    searchInput.focus();
    return;
  }
  const toggle = e.target.closest(".toggle-full");
  if (toggle) {
    const id = toggle.dataset.id;
    openFullText.has(id) ? openFullText.delete(id) : openFullText.add(id);
    render();
    return;
  }
  const del = e.target.closest(".delete");
  if (!del || !confirm("Delete this note?")) return;
  await api(`/api/notes/${del.dataset.id}`, { method: "DELETE" });
  await loadCourses();
  await loadNoteChips();
  await loadNotes();
});

loadCourses();
loadNotes();
