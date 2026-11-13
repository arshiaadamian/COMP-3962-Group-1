# StudyStack

All your notes. One search away.

Upload your notes (PDFs or photos), sort them by course, and search the words inside them, even handwriting.

COMP 3962 group project: Arshia Adamian, Indervir Grewal, Berenice Jean-Louis.

## Run it locally

You need [Node.js](https://nodejs.org) 20 or newer.

```bash
npm install
npm start
```

Then open http://localhost:3000.

- `npm run dev` restarts the server whenever you save a file.
- Use another port with `PORT=4000 npm start`.
- The first time you upload a photo, the OCR library downloads its English language data (about 10 MB), so that upload takes a little longer.

## What it does

1. **Upload notes**: add a PDF or a photo (PNG, JPG or WEBP, up to 20 MB) with a title and a course.
2. **Browse by course**: click a course chip to show only that course's notes.
3. **Search inside notes**: type a word to find every note that contains it. Matches are highlighted.

## How the code maps to AWS

The local version swaps each AWS service for a local stand-in, one file per service, so moving to AWS means replacing one file at a time:

| Proposal (AWS)  | Local stand-in                                   | File                      |
| --------------- | ------------------------------------------------ | ------------------------- |
| Amazon EC2      | Express server on your laptop                    | `app.js`                  |
| Amazon S3       | Files saved in `uploads/`                        | `services/fileStore.js`   |
| Amazon DynamoDB | Note info saved in `data/notes.json`             | `services/notesDb.js`     |
| Amazon Textract | `pdf-parse` for PDFs, `tesseract.js` for photos  | `services/textReader.js`  |

Upload flow: student uploads a note → `app.js` receives it → `fileStore` saves the file → `textReader` reads the text → `notesDb` saves the text and course.

Search flow: `app.js` asks `notesDb` which notes contain the word, then links to each file through `fileStore`.

`uploads/` and `data/` are local only and are not committed (see `.gitignore`).

## API

| Method | Path              | What it does                                                |
| ------ | ----------------- | ----------------------------------------------------------- |
| POST   | `/api/notes`      | Upload a note (form fields: `file`, `title`, `course`)      |
| GET    | `/api/notes`      | List notes; filter with `?course=COMP%203962`, search `?q=word` |
| GET    | `/api/courses`    | List all courses that have notes                            |
| DELETE | `/api/notes/:id`  | Delete a note and its file                                  |
