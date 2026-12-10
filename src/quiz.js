import { collectMaterial } from './materials.js';
import { openEditor } from './editor.js';
import { flashcardQuestion, shuffle, localQuestions, usableReviewQuestion, explainAnswer } from './generate.js';

const el = id => document.getElementById(id);
const sampleNotes = [
  "Water changes from liquid to vapor through evaporation.",
  "When vapor cools, condensation forms droplets.",
  "Precipitation returns water to the ground.",
  "Infiltration moves water into soil.",
  "Runoff flows across the ground into rivers.",
  "Plants release water vapor from their leaves through transpiration.",
  "The Sun supplies most of the energy for evaporation at the surface.",
  "Groundwater is water stored beneath the land surface.",
  "An aquifer is a layer of rock or sediment that stores and transmits groundwater.",
  "During sublimation, ice changes directly into water vapor.",
  "Deposition changes water vapor directly into ice.",
  "Melting turns snow or ice into liquid water.",
  "Freezing changes liquid water into ice.",
  "Pavement limits infiltration, so more rainfall becomes surface runoff.",
  "A watershed is an area of land that drains to a common outlet.",
  "Oceans hold most of Earth\u2019s water.",
  "Groundwater recharge occurs when water moves downward and reaches an aquifer.",
  "The water table is the upper surface of the saturated groundwater zone.",
  "Gravity pulls surface runoff downhill.",
  "Humidity describes the amount of water vapor in the air."
];
const types = ['Multiple choice','True or false','Fill in the blanks','Matching'];
const typeInputs = types.map((name,index) => {
 const label = document.createElement('label');
 const input = document.createElement('input');
 input.type = 'checkbox';
 input.checked = index === 0;
 label.append(input,' '+name);
 el('types').append(label);
 return input;
});
function validateSettings(){
 const count = typeInputs.filter(input => input.checked).length;
 typeInputs[0].setCustomValidity(count ? '' : 'Choose at least one question type.');
 el('length').setCustomValidity(el('length').valueAsNumber < count ? 'Choose at least one question per selected type.' : '');
}
el('options').oninput = validateSettings;
function clearMaterialError(){ el('material').setCustomValidity(''); }
el('material').oninput = clearMaterialError;
function updateRange() {
 clearMaterialError();
 el('range-label').hidden = ![...el('doc').files].some(file => /\.pdf$/i.test(file.name));
}
el('doc').onchange = updateRange;
el('sample').onclick = () => {
 el('material').value = sampleNotes.slice(0,5).join(' ');
 el('material').setCustomValidity('');
 const files = new DataTransfer();
 files.items.add(new File([sampleNotes.slice(5).join('\n')], 'water-cycle.txt', {type:'text/plain'}));
 el('doc').files = files.files;
 updateRange();
};
let sections = [], draftTitle;
el('materials').onsubmit = async event => {
 event.preventDefault();
 if (!el('material').value.trim() && el('doc').files.length === 0) {
  el('material').setCustomValidity('Paste notes or attach a study file to continue.');
  el('material').reportValidity();
  return;
 }
 const controls = [...el('materials').querySelectorAll('input,textarea,button')];
 controls.forEach(control => control.disabled = true);
 const status = value => { el('read-status').textContent = value; };
 try {
  status('Reading study material…');
  const files = [...el('doc').files];
  sections = await collectMaterial(el('material').value, files, status, {pageRange: el('page-range').value});
  draftTitle = buildQuizTitle(el('material').value, files);
  el('passages').replaceChildren();
  for (const section of sections) {
   const label = document.createElement('label');
   label.className = 'sheet';
   const input = document.createElement('textarea');
   input.value = section.text;
   input.oninput = () => {section.text = input.value;};
   label.append(section.source,input);
   el('passages').append(label);
  }
  status('');
  show('preview');
 } catch(error) {status(error.message);}
 finally {controls.forEach(control => control.disabled = false);}
};
el('preview-back').onclick = () => show('create');
el('options-open').onclick = () => {el('generation-status').textContent='';el('settings').showModal();};
el('cancel').onclick = () => el('settings').close();
const STORAGE_KEY = 'note2quiz:saved-quizzes';
const MAX_SAVED_QUIZZES = 20;

let questions = [], answers = [], page = 0, immediate = false, timer;
let currentQuiz = null, currentIsSubset = false;

function loadSavedQuizzes() {
 try {
  const raw = localStorage.getItem(STORAGE_KEY);
  const parsed = raw ? JSON.parse(raw) : [];
  if (!Array.isArray(parsed)) return [];
  return parsed.flatMap(item => {
   if (!Array.isArray(item?.questions)) return [];
   const valid = item.questions.filter(usableReviewQuestion);
   if (!valid.length) return [];
   if (valid.length === item.questions.length) return [item];
   // Historical scores and missed indices refer to the old question order.
   return [{...item, questions:valid, lastScore:null, missedIndices:[]}];
  });
 } catch { return []; }
}

function writeSavedQuizzes(list) {
 const items = list.slice(0, MAX_SAVED_QUIZZES);
 while (items.length) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(items)); return; }
  catch { items.pop(); }
 }
 try { localStorage.removeItem(STORAGE_KEY); } catch {}
}

function buildQuizTitle(notes, files) {
 if (files.length) {
  const base = files[0].name.replace(/\.[^.]+$/, '').trim() || files[0].name;
  return files.length > 1 ? `${base} (+${files.length - 1} more)` : base;
 }
 const line = notes.trim().split(/\r?\n/)[0]?.trim() || 'Practice quiz';
 return line.length > 64 ? line.slice(0, 61).trimEnd() + '…' : line;
}

function saveNewQuiz(entry) {
 const saved = [entry, ...loadSavedQuizzes().filter(item => item.id !== entry.id)];
 writeSavedQuizzes(saved);
 renderSavedQuizzes();
}

function updateSavedQuizResult(id, correct, total, missedIndices) {
 const saved = loadSavedQuizzes();
 const target = saved.find(item => item.id === id);
 if (!target) return;
 target.lastScore = { correct, total };
 target.missedIndices = missedIndices;
 target.lastTakenAt = Date.now();
 writeSavedQuizzes(saved);
 renderSavedQuizzes();
}

function deleteSavedQuiz(id) {
 writeSavedQuizzes(loadSavedQuizzes().filter(item => item.id !== id));
 renderSavedQuizzes();
}

function formatSavedDate(timestamp) {
 try {
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(timestamp));
 } catch { return ''; }
}

function renderSavedQuizzes() {
 const saved = loadSavedQuizzes();
 const container = el('saved');
 const list = el('saved-list');
 container.hidden = saved.length === 0;
 list.replaceChildren();
 const filter = el('subject-filter');
 const selected = filter.value;
 filter.replaceChildren(new Option('All subjects',''));
 for (const name of [...new Set(saved.map(item => item.subject).filter(Boolean))].sort()) filter.add(new Option(name,name));
 if ([...filter.options].some(option => option.value === selected)) filter.value = selected;
 filter.onchange = renderSavedQuizzes;
 saved.forEach(item => {
  if (filter.value && item.subject !== filter.value) return;
  const card = document.createElement('article');
  card.className = 'sheet';
  const heading = document.createElement('h3');
  heading.style.margin = '0 0 6px';
  heading.style.fontSize = '18px';
  heading.textContent = item.title || 'Practice quiz';
  const formatLabels = [...new Set(item.questions.map(q => types[q.type]).filter(Boolean))].join(', ');
  const parts = [
   `${item.questions.length} ${item.questions.length === 1 ? 'question' : 'questions'}`,
   item.subject, formatLabels,
   item.engine,
   item.lastScore ? `Last score: ${item.lastScore.correct}/${item.lastScore.total}` : null,
   item.createdAt ? formatSavedDate(item.createdAt) : null
  ].filter(Boolean);
  const meta = document.createElement('p');
  meta.className = 'saved-meta';
  meta.textContent = parts.join(' · ');
  const actions = document.createElement('div');
  actions.className = 'actions';
  const retakeBtn = document.createElement('button');
  retakeBtn.type = 'button';
  retakeBtn.className = 'primary';
  retakeBtn.textContent = 'Take again';
  retakeBtn.onclick = () => startQuiz(item);
  const edit = document.createElement('button');
  edit.textContent = 'Edit quiz';
  edit.onclick = () => editQuiz(item);
  const cards = document.createElement('button');
  cards.textContent = 'Flashcards';
  cards.onclick = () => studyCards(item);
  actions.append(retakeBtn,edit,cards);
  const missedCount = Array.isArray(item.missedIndices) ? item.missedIndices.length : 0;
  if (missedCount > 0) {
   const missedBtn = document.createElement('button');
   missedBtn.type = 'button';
   missedBtn.textContent = `Retry missed (${missedCount})`;
   missedBtn.onclick = () => startMissedQuiz(item, item.missedIndices);
   actions.append(missedBtn);
  }
  const removeBtn = document.createElement('button');
  removeBtn.type = 'button';
  removeBtn.textContent = 'Remove';
  removeBtn.onclick = () => deleteSavedQuiz(item.id);
  actions.append(removeBtn);
  card.append(heading, meta, actions);
  list.append(card);
 });
}

let countdown;
function startQuiz(quizEntry, requestedCount, subsetQuestions, firstAttempt = false) {
 currentQuiz = quizEntry;
 currentIsSubset = Boolean(subsetQuestions);
 const pool = subsetQuestions || quizEntry.questions;
 questions = (firstAttempt ? pool : shuffle(pool)).map(q => ({
  ...q, originalIndex: quizEntry.questions.indexOf(q), options: firstAttempt ? q.options : shuffle(q.options)
 }));
 answers = Array(questions.length).fill(null);
 page = 0;
 immediate = Boolean(quizEntry.immediate);
 const countNote = !subsetQuestions && requestedCount && questions.length < requestedCount ? ' available from this material' : '';
 const subsetNote = subsetQuestions ? ' (missed questions)' : '';
 el('engine').textContent = `${quizEntry.engine ? quizEntry.engine + ' · ' : ''}${questions.length} ${questions.length === 1 ? 'question' : 'questions'}${countNote}${subsetNote}`;
 show('quiz');
 el('clock').textContent = '';
 if (quizEntry.minutes) {
  const deadline = Date.now() + quizEntry.minutes * 60000;
  const tick = () => {
   const seconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
   el('clock').textContent = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2,'0');
   if (!seconds) finish(true);
  };
  countdown = setInterval(tick,250);
  tick();
 }
 draw();
}

function startMissedQuiz(quizEntry, missedIndices) {
 const subset = missedIndices.map(index => quizEntry.questions[index]).filter(Boolean);
 if (!subset.length) return;
 startQuiz(quizEntry, null, subset);
}

function show(id){
 clearTimeout(timer);
 clearInterval(countdown);
 for(const section of ['create','quiz','results','editor','preview','cards']) el(section).hidden = section !== id;
 if (id === 'create') renderSavedQuizzes();
}
let loading = false;
el('settings').addEventListener('cancel',event=>{if(loading) event.preventDefault();});
el('options').onsubmit = async event => {
 event.preventDefault();
 validateSettings();
 if(loading || !el('options').reportValidity()) return;
 const formats = types.map((_,i)=>i).filter(i=>typeInputs[i].checked);
 const count = el('length').valueAsNumber;
 const isImmediate = el('options').elements.timing.value === 'now';
 loading = true;
 const controls = [...el('options').querySelectorAll('input,button')];
 controls.forEach(control => control.disabled=true);
 try {
  el('generation-status').textContent='Generating questions…';
  await new Promise(resolve => setTimeout(resolve, 0));
  if (sections.reduce((sum, section) => sum + section.text.length, 0) > 100000) throw Error('Shorten the text to 100,000 characters.');
  const generated=localQuestions(sections, count, formats);
  const quizEntry = {
   id: (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : String(Date.now()),
   title: draftTitle,
   engine: 'Offline NLP',
   immediate: isImmediate,
   questions: generated,
   createdAt: Date.now()
  };
  el('settings').close();
  editQuiz(quizEntry, count);
  el('generation-status').textContent='';
 }catch(error){el('generation-status').textContent=error.message;}
 finally{loading=false;controls.forEach(control=>control.disabled=false);}
};
const normalize = value => value.trim().toLowerCase().replace(/\s+/g,' ');
function answerKey(q) {
 const key = document.createElement('span');
 key.className = 'answer-key';
 const label = document.createElement('span');
 label.textContent = q.pairs ? 'Correct matches' : 'Correct answer';
 key.append(label);
 const values = q.pairs ? q.pairs.map((pair,i) => pair+' — '+q.key.split(' / ')[i]) : [q.key];
 for (const value of values) {
  const strong = document.createElement('strong');
  strong.textContent = value;
  key.append(strong);
 }
 const explanation = document.createElement('span');
 explanation.className = 'explanation';
 explanation.textContent = explainAnswer(q);
 key.append(explanation);
 return key;
}
function draw(){
 clearTimeout(timer);
 const q = questions[page], answer = answers[page], choices = el('choices');
 el('count').textContent = (page+1)+' of '+questions.length+' · '+types[q.type];
 const progress = document.querySelector('progress');
 progress.max = questions.length;
 progress.value = page+1;
 el('question').textContent = q.prompt;
 choices.replaceChildren();
 if(q.type === 3){
  q.pairs.forEach((prompt,i)=>{
   const label = document.createElement('label'), select = document.createElement('select');
   select.required = true;
   select.add(new Option('Choose a match',''));
   q.options.forEach(term=>select.add(new Option(term,term)));
   select.value = answer?.parts[i] || '';
   label.append(prompt,document.createElement('br'),select);
   choices.append(label);
  });
 }else if(q.type === 2){
  const label = document.createElement('label'), input = document.createElement('input');
  input.id='entry'; input.required=true; input.placeholder='Type your answer'; input.value=answer?.value || '';
  label.append('Missing word or phrase',document.createElement('br'),input);choices.append(label);
 }else{
  q.options.forEach(option=>{
   const label=document.createElement('label'), radio=document.createElement('input');
   radio.type='radio'; radio.name='choice'; radio.value=option; radio.checked=answer?.value===option;
   radio.onchange=()=>record(option);
   label.append(radio,' '+option);choices.append(label);
  });
 }
 for(const field of choices.querySelectorAll('input,select')) field.disabled=!!answer;
 el('submitAnswer').hidden = !!answer || q.type < 2;
 const feedback = el('feedback');
 feedback.replaceChildren();
 if (answer && immediate) {
  feedback.append(answer.correct ? 'Correct.' : 'Incorrect.', answerKey(q), evidenceText(q));
 } else if (answer) feedback.textContent = 'Answer recorded.';
 el('next').hidden = !answer;
 el('next').textContent = page===questions.length-1?'Finish exam':'Next';
 el('skip').hidden = !!answer;
 el('back').disabled = page===0;
 el('question').focus();
}
function record(value,parts){
 answers[page]={value,parts,correct:normalize(value)===normalize(questions[page].key)};
 draw();
 if(el('auto').checked) timer=setTimeout(advance,immediate?3500:250);
}
el('response').onsubmit=event=>{
 event.preventDefault();
 if(answers[page]) return;
 if(questions[page].type===2){
  const input=el('entry');
  if(input.value.trim()) record(input.value.trim());
  else {input.setCustomValidity('Enter your answer.');input.reportValidity();input.oninput=()=>input.setCustomValidity('');}
 }else if(questions[page].type===3){
  const parts=Array.from(el('choices').querySelectorAll('select'),field=>field.value);
  record(parts.join(' / '),parts);
 }
};
function advance(){
 clearTimeout(timer);
 if(page+1<questions.length){page++;draw();return;}
 finish(false);
}
function finish(expired) {
 show('results');
 const correct=answers.filter(answer=>answer?.correct).length;
 const skipped=answers.filter(answer=>!answer).length;
 const missedIndices=questions.map((_,i)=>i).filter(i=>!answers[i]?.correct);
 const missedSubset=missedIndices.map(i=>currentQuiz.questions[questions[i].originalIndex]);
 if(!currentIsSubset && currentQuiz) updateSavedQuizResult(currentQuiz.id, correct, questions.length, missedIndices.map(i => questions[i].originalIndex));
 el('score').textContent=correct+' of '+questions.length+' correct';
 el('summary').textContent=(expired ? 'Time is up. ' : '')+skipped+' skipped. Review your answers below.';
 el('retake').textContent=currentIsSubset?'Retake full quiz':'Retake quiz';
 el('retake').onclick=()=>{if(currentQuiz) startQuiz(currentQuiz);};
 el('retry-missed').hidden=missedSubset.length===0;
 el('retry-missed').textContent='Retry missed ('+missedSubset.length+')';
 el('retry-missed').onclick=()=>{if(currentQuiz && missedSubset.length) startQuiz(currentQuiz, null, missedSubset);};
 el('review').replaceChildren();
 questions.forEach((q,i)=>{
  const article=document.createElement('article');
  article.className='sheet';
  const title=document.createElement('h2');
  title.textContent=(i+1)+'. '+q.prompt;
  article.append(title);
  const response = document.createElement('p');
  response.textContent = 'Your answer: '+(answers[i]?.value || 'Skipped');
  const evidence = document.createElement('blockquote');
  evidence.className = 'source';
  evidence.textContent = evidenceText(q);
  article.append(answerKey(q), response, evidence);
  el('review').append(article);
 });
 el('score').focus();
}
el('next').onclick=advance;
el('skip').onclick=advance;
el('auto').onchange=()=>{clearTimeout(timer);if(el('auto').checked && answers[page]) timer=setTimeout(advance,immediate?3500:250);};
el('back').onclick=()=>{page--;draw();};
el('exit').onclick=()=>{show('create');el('material').focus();};
el('again').onclick=()=>{show('create');el('material').focus();};
renderSavedQuizzes();

function evidenceText(q) {
 return [...(q.sources || []),q.quote].join(' — ');
}
function editQuiz(entry,count) {
 show('editor');
 openEditor(entry, count, (draft, start) => {
  saveNewQuiz(draft);
  if (start) startQuiz(draft, count, null, true);
  else show('create');
 }, () => show(count ? 'preview' : 'create'));
}
function studyCards(entry) {
 let index = 0;
 show('cards');
 function drawCard() {
  const q = flashcardQuestion(entry.questions[index]);
  el('card-count').textContent = entry.title + ' · ' + (index + 1) + ' of ' + entry.questions.length;
  el('card-front').textContent = q.pairs ? q.pairs.join(' / ') : q.prompt;
  el('card-answer').replaceChildren(answerKey(q), evidenceText(q));
  el('card-answer').hidden = true;
  el('flip').textContent = 'Show answer';
  el('card-prev').disabled = index === 0;
  el('card-next').disabled = index === entry.questions.length - 1;
 }
 el('flip').onclick = () => {
  const answer = el('card-answer');
  answer.hidden = !answer.hidden;
  el('flip').textContent = answer.hidden ? 'Show answer' : 'Hide answer';
 };
 el('card-prev').onclick = () => {index--; drawCard();};
 el('card-next').onclick = () => {index++; drawCard();};
 el('card-close').onclick = () => show('create');
 drawCard();
}
document.addEventListener('keydown', event => {
 if (el('quiz').hidden || event.repeat || event.altKey || event.ctrlKey || event.metaKey ||
     event.target.closest?.('input:not([type=radio]),select,textarea')) return;
 const option = /^[1-4]$/.test(event.key) && el('choices').querySelectorAll('input[type=radio]')[Number(event.key)-1];
 if (option && !option.disabled) {event.preventDefault();option.click();}
 if (event.key === 'Enter' && answers[page] && !event.target.closest?.('button')) {event.preventDefault();advance();}
});
function setTheme(dark) {
 document.documentElement.classList.toggle('dark', dark);
 el('theme').setAttribute('aria-pressed', String(dark));
}
try {setTheme(localStorage.getItem('note2quiz:theme') === 'dark');} catch {}
el('theme').onclick = () => {
 const dark = !document.documentElement.classList.contains('dark');
 setTheme(dark);
 try {localStorage.setItem('note2quiz:theme', dark ? 'dark' : 'light');} catch {}
};
