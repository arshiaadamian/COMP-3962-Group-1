// StudyStack: upload notes, sort them by course, search the words inside them.
// This is the local version. Each file in services/ stands in for one AWS service
// (fileStore = S3, notesDb = DynamoDB, textReader = Textract); this file is what
// will run on EC2.
const express = require("express");
const multer = require("multer");
const path = require("path");
const crypto = require("crypto");

const fileStore = require("./services/fileStore");
const notesDb = require("./services/notesDb");
const { readText } = require("./services/textReader");
const { signUp, confirmSignUp, signIn } = require("./aws_utilities/authentication");


const PORT = process.env.PORT || 8080;
const ALLOWED_TYPES = ["application/pdf", "image/png", "image/jpeg", "image/webp"];

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (ALLOWED_TYPES.includes(file.mimetype)) cb(null, true);
    else cb(new Error("Only PDF, PNG, JPG or WEBP files are allowed."));
  },
});


const app = express();
app.use(express.static(path.join(__dirname, "public")));
app.use("/files", express.static(fileStore.UPLOAD_DIR));

function toResponse(note) {
  return { ...note, url: fileStore.fileUrl(note.fileKey) };
}

app.use(express.json())

// Upload a note: save the file, read its text, save its info.
app.post("/api/notes", upload.single("file"), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: "Choose a file to upload." });
    const course = (req.body.course || "").trim().toUpperCase();
    if (!course) return res.status(400).json({ error: "Enter a course, like COMP 3962." });
    const title = (req.body.title || "").trim() || req.file.originalname;

    const fileKey = await fileStore.saveFile(req.file.buffer, req.file.originalname);
    const text = await readText(req.file.buffer, req.file.mimetype);

    const note = await notesDb.putNote({
      id: crypto.randomUUID(),
      title,
      course,
      fileKey,
      fileName: req.file.originalname,
      mimeType: req.file.mimetype,
      text,
      uploadedAt: new Date().toISOString(),
    });
    res.status(201).json(toResponse(note));
  } catch (err) {
    next(err);
  }
});

// List notes, optionally filtered by ?course= and/or searched by ?q=
app.get("/api/notes", async (req, res, next) => {
  try {
    const notes = await notesDb.findNotes({ course: req.query.course, q: req.query.q });
    res.json(notes.map(toResponse));
  } catch (err) {
    next(err);
  }
});

app.get("/api/courses", async (req, res, next) => {
  try {
    res.json(await notesDb.listCourses());
  } catch (err) {
    next(err);
  }
});

app.delete("/api/notes/:id", async (req, res, next) => {
  try {
    const note = await notesDb.getNote(req.params.id);
    if (!note) return res.status(404).json({ error: "Note not found." });
    await fileStore.deleteFile(note.fileKey);
    await notesDb.deleteNote(note.id);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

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

app.use((err, req, res, next) => {
  console.error(err);
  res.status(400).json({ error: err.message || "Something went wrong." });
});

app.listen(PORT, () => {
  console.log(`StudyStack running at http://localhost:${PORT}`);
});
