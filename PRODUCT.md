# Product direction

## Promise

Turn the material a student actually needs to study into focused practice, with explanations they can trace back to the source.

## First usable version

1. Sign in and create a subject or review set.
2. Paste notes or upload a text-based PDF, DOCX, or TXT file. Start with a 10 MB limit. Legacy `.doc`, scanned PDFs, and Google Docs links are later features; ask users to export those as DOCX or text-based PDF for now.
3. Preview and correct extracted text. Show a clear error when a document has no readable text.
4. Select topic, question count (5, 10, or 20), and difficulty.
5. Generate multiple-choice questions with one correct answer, explanations, and source page/section references. Let the user edit or remove questions before taking a test.
6. Take an untimed test, see results, and retry mistakes.

## Ideas to explore next

- Exam mode: timer and feedback only after submission.
- Study mode: immediate explanations and source excerpts.
- Weak-topic review: build the next quiz around missed concepts.
- Flashcards and spaced repetition from missed questions.
- Identification and short-answer questions with transparent scoring rubrics.
- English/Filipino explanation preferences without changing source meaning.
- OCR for scanned notes, followed by a text verification step.

## Architecture proposal

React + TypeScript + Vite frontend. Firebase Authentication for identity; Firestore for metadata, quiz sets, and attempt summaries. Consider Cloud Storage for source files once retention and billing requirements are decided. A trusted backend extracts/segments document text and calls the selected AI provider; keep provider secrets there.

Generated output must pass schema checks: valid answer indexes, distinct options, explanations, and references that point to actual extracted source segments. Treat uploaded document text as data, not instructions. Report insufficient material instead of filling gaps with invented facts. Apply per-user generation quotas and file-size limits.

Proposed records:

- users/{uid}/materials/{materialId}: title, type, extraction status, storage reference, creation time.
- users/{uid}/quizzes/{quizId}: material reference, settings, generation status.
- users/{uid}/quizzes/{quizId}/questions/{questionId}: prompt, options, correct answer, explanation, source reference.
- users/{uid}/attempts/{attemptId}: quiz reference, submitted answers, score, timestamps.

Keep large source text outside a single Firestore document. Save source chunks separately or in file storage. For a personal study tool, client-visible answers are acceptable; competitive assessment would need server-side grading and protected answer keys.

## Milestones

1. Foundation: local project, registered Firebase web app, environment configuration.
2. Authentication and per-user database rules; choose database region before provisioning.
3. Notes-to-quiz flow with a server-side generation API and one question type.
4. PDF/DOCX extraction, source-linked explanations, saved progress.
5. Mistake review, accessibility testing, and deployment.

## Decisions for the next session

Final product name and visual style; target learners and subjects; AI provider and spending cap; database region; whether source files are retained or deleted after extraction.
