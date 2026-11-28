// StudyStack server: upload PDF notes, sort them by course, search the words inside them.
//
// How the pieces fit together:
//   Browser  ──>  this Express server (EC2)
//                   ├─ Amazon Cognito   sign up / sign in, and checking who is calling  (aws_utilities/authentication.js)
//                   ├─ Amazon S3        stores the PDF files                              (aws_utilities/s3.js)
//                   ├─ Amazon DynamoDB  stores each note's title, course, owner and text  (aws_utilities/dynamoDB.js)
//                   └─ pdf-parse        reads the text out of each PDF                    (services/textReader.js)
//   Browser  ──>  Amazon CloudFront  ──>  S3   (downloading a PDF never goes through this server)
const express = require("express");
const multer = require("multer");
const path = require("path");
const crypto = require("crypto");

const { readPdfText } = require("./services/textReader");
const { signUp, confirmSignUp, signIn, verifyIdToken } = require("./aws_utilities/authentication");
const { createRowInDynamoDb, createNote, getNote, listNotes, deleteNote } = require("./aws_utilities/dynamoDB");
const { addObjectToS3, deleteObjectFromS3, getCloudFrontUrl } = require("./aws_utilities/s3");

const PORT = process.env.PORT || 8080;
const PDF_MIME_TYPE = "application/pdf";
const MAX_PDF_SIZE_BYTES = 20 * 1024 * 1024; // 20 MB

// multer reads the uploaded file into memory (req.file.buffer) so we can
// read its text and send it to S3. Only PDFs are accepted.
const uploadPdf = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_PDF_SIZE_BYTES },
  fileFilter: (req, file, callback) => {
    if (file.mimetype === PDF_MIME_TYPE) callback(null, true);
    else callback(new Error("Only PDF files are allowed."));
  },
});

const app = express();
app.use(express.static(path.join(__dirname, "public"))); // the web pages in public/
app.use(express.json());

// ---- Helpers ------------------------------------------------------------------

// Every notes route needs a signed-in user. After sign in, the browser sends its
// Cognito ID token as "Authorization: Bearer <token>". We check with Cognito that
// the token is real and not expired, then put the user's email on req.userEmail.
async function requireUser(req, res, next) {
  const authHeader = req.get("Authorization") || "";
  const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  if (!idToken) return res.status(401).json({ error: "Sign in to see your notes." });
  try {
    const tokenClaims = await verifyIdToken(idToken);
    req.userEmail = tokenClaims.email;
    next();
  } catch {
    res.status(401).json({ error: "Your session has expired. Sign in again." });
  }
}

// What the browser gets for each note: the note plus its CloudFront download link.
function toResponse(note) {
  return { ...note, url: getCloudFrontUrl(note.fileKey) };
}

// Keep only notes in `course` and/or notes whose title or text contains `searchWord`.
function filterNotes(notes, course, searchWord) {
  if (course) notes = notes.filter((note) => note.course === course);
  if (searchWord) {
    const word = searchWord.toLowerCase();
    notes = notes.filter(
      (note) => note.title.toLowerCase().includes(word) || note.text.toLowerCase().includes(word)
    );
  }
  return notes;
}

// ---- Notes --------------------------------------------------------------------

// Upload a note: read the PDF's text, store the PDF in S3, then save its info in DynamoDB.
app.post("/api/notes", requireUser, uploadPdf.single("file"), async (req, res, next) => {
  try {
    const pdf = req.file;
    if (!pdf) return res.status(400).json({ error: "Choose a PDF to upload." });
    const course = (req.body.course || "").trim().toUpperCase();
    if (!course) return res.status(400).json({ error: "Enter a course, like COMP 3962." });
    const title = (req.body.title || "").trim() || pdf.originalname;

    // 1. Read the text first: if this isn't a real PDF we stop before touching AWS.
    let pdfText;
    try {
      pdfText = await readPdfText(pdf.buffer);
    } catch {
      return res.status(400).json({ error: "That file isn't a readable PDF." });
    }

    // 2. Store the PDF in S3. The note's id doubles as the file's name in the bucket.
    const noteId = crypto.randomUUID();
    const fileKey = `notes/${noteId}.pdf`;
    await addObjectToS3(fileKey, pdf.buffer, PDF_MIME_TYPE, pdf.originalname);

    // 3. Save the note's info in DynamoDB. If that fails, remove the PDF from S3
    //    so we don't leave a file behind that no note points to.
    let note;
    try {
      note = await createNote(
        noteId,
        title,
        course,
        pdf.originalname,
        PDF_MIME_TYPE,
        new Date().toISOString(),
        fileKey,
        pdfText,
        req.userEmail
      );
    } catch (error) {
      await deleteObjectFromS3(fileKey);
      throw error;
    }

    res.status(201).json(toResponse(note));
  } catch (error) {
    next(error);
  }
});

// List the user's notes, optionally filtered by ?course= and/or searched by ?q=
app.get("/api/notes", requireUser, async (req, res, next) => {
  try {
    const allNotes = await listNotes(req.userEmail);
    const matchingNotes = filterNotes(allNotes, req.query.course, req.query.q);
    res.json(matchingNotes.map(toResponse));
  } catch (error) {
    next(error);
  }
});

// The user's courses (every course that has at least one of their notes).
app.get("/api/courses", requireUser, async (req, res, next) => {
  try {
    const allNotes = await listNotes(req.userEmail);
    const courses = new Set(allNotes.map((note) => note.course));
    res.json([...courses].sort());
  } catch (error) {
    next(error);
  }
});

// Delete a note: remove its PDF from S3 and its info from DynamoDB.
app.delete("/api/notes/:id", requireUser, async (req, res, next) => {
  try {
    const note = await getNote(req.params.id, req.userEmail); // null if it isn't theirs
    if (!note) return res.status(404).json({ error: "Note not found." });
    await deleteObjectFromS3(note.fileKey);
    await deleteNote(note.id, req.userEmail);
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});

// ---- Sign up / sign in (Cognito) ------------------------------------------------

app.post("/api/aws/signup",  async(req, res) => {
  const {email, password, confirmed_password} = req.body

  if(password !== confirmed_password){
    return res.status(400).json({error: "Passwords do not match"})
  }

  try{
    const response = await signUp(email, password);
    res.json({message: "Check your email for a code to confirm your sign up", response})
  } catch(error){
    res.status(400).json({error: error.name});
  }
})

app.post("/api/aws/confirm_code", async(req, res) => {
  const {email, confirmation_code} = req.body

  try{
    const response = await confirmSignUp(email, confirmation_code)
    res.json({message: "Sign up completes.", response})
  }catch(error){
    res.status(400).json({error: error.name})
  }
})

app.post("/api/aws/signin", async(req, res)=>{
  const {email, password} = req.body

  try{
    const response = await signIn(email, password)
    res.json({message: "Login successful", response})
  } catch(error){
    res.status(400).json({error: error.name, error_message: error.message})
  }
})

app.post("/api/aws/dynamoDB/putItem", async(req, res) => {
  const {email} = req.body;

  try{
    const response = await createRowInDynamoDb(email);
    res.json({message: "Item successfully created in DynamoDB under the 'project' table", response})
  } catch(error){
    res.status(400).json({error: error.name, error_message: error.message})
  }
})

// Any error passed to next(error) above ends up here.
app.use((error, req, res, next) => {
  console.error(error);
  res.status(400).json({ error: error.message || "Something went wrong." });
});

app.listen(PORT, () => {
  console.log(`StudyStack running at http://localhost:${PORT}`);
});
