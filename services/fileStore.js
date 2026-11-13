// Stands in for Amazon S3: keeps the note files (PDFs and images).
// Locally they are saved in the uploads/ folder.
const fs = require("fs/promises");
const path = require("path");
const crypto = require("crypto");

const UPLOAD_DIR = path.join(__dirname, "..", "uploads");

async function saveFile(buffer, originalName) {
  await fs.mkdir(UPLOAD_DIR, { recursive: true });
  const ext = path.extname(originalName).toLowerCase();
  const key = `${crypto.randomUUID()}${ext}`;
  await fs.writeFile(path.join(UPLOAD_DIR, key), buffer);
  return key;
}

function fileUrl(key) {
  return `/files/${encodeURIComponent(key)}`;
}

async function deleteFile(key) {
  await fs.rm(path.join(UPLOAD_DIR, key), { force: true });
}

module.exports = { UPLOAD_DIR, saveFile, fileUrl, deleteFile };
