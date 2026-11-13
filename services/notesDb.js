// Stands in for Amazon DynamoDB: keeps info about each note
// (title, course, file key, the text inside it). Locally it is one JSON file.
const fs = require("fs/promises");
const path = require("path");

const DB_FILE = path.join(__dirname, "..", "data", "notes.json");

async function readAll() {
  try {
    return JSON.parse(await fs.readFile(DB_FILE, "utf8"));
  } catch (err) {
    if (err.code === "ENOENT") return [];
    throw err;
  }
}

async function writeAll(notes) {
  await fs.mkdir(path.dirname(DB_FILE), { recursive: true });
  await fs.writeFile(DB_FILE, JSON.stringify(notes, null, 2));
}

async function putNote(note) {
  const notes = await readAll();
  notes.push(note);
  await writeAll(notes);
  return note;
}

async function getNote(id) {
  return (await readAll()).find((n) => n.id === id);
}

async function deleteNote(id) {
  const notes = await readAll();
  await writeAll(notes.filter((n) => n.id !== id));
}

// Filter by course and/or a word that appears in the title or the note's text.
async function findNotes({ course, q } = {}) {
  let notes = await readAll();
  if (course) notes = notes.filter((n) => n.course === course);
  if (q) {
    const needle = q.toLowerCase();
    notes = notes.filter(
      (n) =>
        n.title.toLowerCase().includes(needle) ||
        n.text.toLowerCase().includes(needle)
    );
  }
  return notes.sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
}

async function listCourses() {
  const courses = new Set((await readAll()).map((n) => n.course));
  return [...courses].sort();
}

module.exports = { putNote, getNote, deleteNote, findNotes, listCourses };
