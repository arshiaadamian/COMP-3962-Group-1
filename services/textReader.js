// Reads the words inside a PDF so they can be saved in DynamoDB and searched.
// Runs on our own server with the pdf-parse library (no AWS service needed).
const { PDFParse } = require("pdf-parse");

// Returns the PDF's text. Throws if the file isn't a real PDF.
async function readPdfText(pdfBuffer) {
  const parser = new PDFParse({ data: pdfBuffer });
  try {
    const result = await parser.getText();
    // pdf-parse adds "-- 1 of 3 --" page markers; drop them.
    return result.text.replace(/^-- \d+ of \d+ --$/gm, "").trim();
  } finally {
    await parser.destroy();
  }
}

module.exports = { readPdfText };
