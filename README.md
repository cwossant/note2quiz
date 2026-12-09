# Note2Quiz

Create a practice test from pasted notes, PDFs, Word documents, text files, or images. Text extraction, OCR, question generation, and grading run in the browser. Saved quizzes stay in local storage.

Choose a question count and any combination of multiple choice, true or false, fill-in-the-blanks, and matching. Each answer includes the supporting statement from the study material. The generator may return fewer questions when the source has too few distinct facts.

## Run locally

Use Node.js 24.12 or later.

```sh
npm ci
npm run dev
```

Run `node --test` for the question-quality checks and `npm run build` for the production bundle. Deploy the generated `dist` directory to a static host.
