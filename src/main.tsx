import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import { auth, firebaseConfigured } from './lib/firebase';
import './style.css';

function App() {
  const [message, setMessage] = useState(firebaseConfigured ? 'Firebase SDK configured. Sign in to verify Authentication.' : 'Firebase configuration is pending.');
  const [busy, setBusy] = useState(false);
  async function checkConnection() {
    if (!auth) return;
    setBusy(true);
    try {
      const result = await signInWithPopup(auth, new GoogleAuthProvider());
      setMessage(`Authentication verified for ${result.user.displayName || 'your account'}.`);
      await signOut(auth);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not verify Authentication.');
    } finally { setBusy(false); }
  }
  return <main>
    <header><a href="/" className="brand">Note2Quiz<span>Early foundation</span></a></header>
    <section className="hero"><p className="eyebrow">YOUR NOTES. YOUR NEXT CHALLENGE.</p><h1>Study less randomly.<br/><em>Practice with purpose.</em></h1><p className="intro">A space to turn your course materials into practice tests, understand your mistakes, and build confidence.</p></section>
    <section className="steps" aria-label="Planned workflow">
      <article><span>01 / BRING YOUR MATERIAL</span><h2>Start with what you know.</h2><p>Upload a PDF or DOCX, or paste your notes. Review the extracted text before generating questions.</p></article>
      <article><span>02 / MAKE IT A CHALLENGE</span><h2>Practice your way.</h2><p>Choose a topic, question count, and difficulty. Start with multiple-choice questions.</p></article>
      <article><span>03 / CLOSE THE GAPS</span><h2>Learn from every answer.</h2><p>See explanations and source references, then retry the questions you missed.</p></article>
    </section>
    <section className="setup"><div><p className="eyebrow">PROJECT SETUP</p><h2>Firebase connection</h2><p role="status">{message}</p><small>Uploads and quiz generation are planned; they are not implemented yet.</small></div><button disabled={!firebaseConfigured || busy} onClick={checkConnection}>{busy ? 'Checking…' : 'Verify with Google'}</button></section>
    <footer>Note2Quiz · Your notes. Your practice. Your progress.</footer>
  </main>;
}
createRoot(document.getElementById('root')!).render(<StrictMode><App/></StrictMode>);
