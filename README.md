# StudyStack

All your notes. One search away.

Upload your PDF notes, sort them by course, and search the words inside them.

COMP 3962 group project: Arshia Adamian, Indervir Grewal, Berenice Jean-Louis.

## Run it locally

You need [Node.js](https://nodejs.org) 20 or newer, and AWS credentials on your machine
(for example from `aws configure`) that can use the Cognito user pool, the `notes` and
`project` DynamoDB tables, and the S3 bucket.

```bash
npm install
npm start
```

Then open http://localhost:8080 and sign in.

- `npm run dev` restarts the server whenever you save a file.
- Use another port with `PORT=4000 npm start`.

## What it does

1. **Sign up / sign in** with your email (Amazon Cognito).
2. **Upload notes**: add a PDF (up to 20 MB) with a title and a course.
3. **Browse by course**: click a course chip to show only that course's notes.
4. **Search inside notes**: type a word to find every note that contains it. Matches are highlighted.
5. **Open or download** a note: its title links to the PDF on CloudFront.

Each user only sees their own notes.

## Architecture

```
Browser ──> Express server (app.js, runs on EC2)
              ├─ Amazon Cognito   sign up, sign in, check who is calling
              ├─ Amazon S3        stores the PDF files
              ├─ Amazon DynamoDB  stores each note's title, course, owner and text
              └─ pdf-parse        reads the text out of each PDF
Browser ──> Amazon CloudFront ──> S3   (PDF downloads skip the server)
```

| Service          | What it holds / does                                              | File                              |
| ---------------- | ----------------------------------------------------------------- | --------------------------------- |
| Amazon EC2       | Runs the Express server                                           | `app.js`                          |
| Amazon Cognito   | User accounts; the server verifies each request's ID token        | `aws_utilities/authentication.js` |
| Amazon S3        | PDFs, at `notes/<note id>.pdf` in a private bucket                | `aws_utilities/s3.js`             |
| Amazon CloudFront| Serves and caches the PDFs (the only way to read the bucket)      | `aws_utilities/s3.js`             |
| Amazon DynamoDB  | `project` table: one row per user. `notes` table: one row per note, with an `owner_email-uploaded_at-index` index to list a user's notes | `aws_utilities/dynamoDB.js` |
| (no AWS service) | `pdf-parse` reads the text inside each PDF                        | `services/textReader.js`          |

**Upload flow:** browser sends the PDF with the user's ID token → `app.js` checks the token with Cognito → reads the PDF's text → uploads the PDF to S3 → saves title, course, text, S3 key and owner in DynamoDB.

**Search flow:** `app.js` queries DynamoDB for the user's notes → keeps the ones whose title or text contains the word → returns each with its CloudFront link.

**Delete flow:** `app.js` checks the note belongs to the user → deletes the PDF from S3 → deletes the row from DynamoDB.

## API

| Method | Path              | What it does                                                |
| ------ | ----------------- | ----------------------------------------------------------- |
| POST   | `/api/notes`      | Upload a note (form fields: `file`, `title`, `course`)      |
| GET    | `/api/notes`      | List notes; filter with `?course=COMP%203962`, search `?q=word` |
| GET    | `/api/courses`    | List the courses that have notes                            |
| DELETE | `/api/notes/:id`  | Delete a note and its PDF                                   |

Every `/api/notes` and `/api/courses` request needs an `Authorization: Bearer <Cognito ID token>` header, and only sees the signed-in user's notes.
