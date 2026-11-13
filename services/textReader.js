// Stands in for Amazon Textract: reads the words inside a note.
// Locally: pdf-parse for PDFs, tesseract.js (OCR) for photos.
const { PDFParse } = require("pdf-parse");
const { createWorker } = require("tesseract.js");

let workerPromise;
function getOcrWorker() {
  // The first photo downloads the English language data once, then it is cached.
  if (!workerPromise) workerPromise = createWorker("eng");
  return workerPromise;
}

async function readText(buffer, mimeType) {
  if (mimeType === "application/pdf") {
    const parser = new PDFParse({ data: buffer });
    try {
      const result = await parser.getText();
      // pdf-parse adds "-- 1 of 3 --" page markers; drop them.
      return result.text.replace(/^-- \d+ of \d+ --$/gm, "").trim();
    } finally {
      await parser.destroy();
    }
  }
  if (mimeType.startsWith("image/")) {
    const worker = await getOcrWorker();
    const { data } = await worker.recognize(buffer);
    return data.text.trim();
  }
  return "";
}

module.exports = { readText };
