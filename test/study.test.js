// @vitest-environment jsdom
import {test, expect, vi} from 'vitest';
import {readFileSync} from 'node:fs';
import JSZip from 'jszip';
import {parsePageRange, collectMaterial} from '../src/materials.js';
import {extractStudyDetails,localQuestions,usableReviewQuestion} from '../src/generate.js';

const first = 'Evaporation converts liquid water into atmospheric vapor.';
const second = 'Condensation changes water vapor into liquid droplets.';
const third = 'Gravity pulls surface runoff downhill toward rivers.';

test('page selection retains document order and rejects invalid ranges', () => {
  expect(parsePageRange('4, 2–4, 1',5)).toEqual([1,2,3,4]);
  expect(parsePageRange('',2)).toEqual([1,2]);
  for (const range of ['0','3-2','6','all']) expect(() => parsePageRange(range,5)).toThrow();
});

test('PowerPoint citations follow presentation order and stay with the evidence', async () => {
  const zip = new JSZip();
  zip.file('ppt/presentation.xml','<p:sldIdLst xmlns:p="test" xmlns:r="rel"><p:sldId id="404" r:id="b"/><p:sldId id="200" r:id="a"/></p:sldIdLst>');
  zip.file('ppt/_rels/presentation.xml.rels','<Relationships><Relationship Id="a" Target="slides/slide1.xml"/><Relationship Id="b" Target="slides/slide8.xml"/></Relationships>');
  for (const [number,text] of [[1,first],[8,second]]) {
    zip.file('ppt/slides/slide'+number+'.xml','<a:p xmlns:a="drawing"><a:r><a:t>'+text+'</a:t></a:r></a:p>');
  }
  const bytes = await zip.generateAsync({type:'arraybuffer'});
  const sections = await collectMaterial('',[{name:'Water.pptx',size:bytes.byteLength,arrayBuffer:async()=>bytes}]);
  expect(sections).toEqual([{source:'Water.pptx · Slide 1',text:second},{source:'Water.pptx · Slide 2',text:first}]);
  const questions = localQuestions(sections,2,[2]);
  for (const q of questions) expect(q.sources).toEqual([sections.find(s => s.text === q.quote).source]);
});

test('slide headings and instructions stay out of direct true/false questions', () => {
  const text = ['MODULE 3: WATER','Learning Objectives','• '+first,'Page 2 of 10',second].join('\n');
  expect(extractStudyDetails(text)).toEqual([first,second]);
  for (const random of [0.1,0.9]) {
    const spy = vi.spyOn(Math,'random').mockReturnValue(random);
    try {
      const questions = localQuestions(text,2,[1]);
      expect(questions).toHaveLength(2);
      for (const q of questions) {
        expect(usableReviewQuestion(q)).toBeTruthy();
        expect(q.prompt).not.toContain('_____');
        expect(q.key).toBe(random < 0.5 ? 'True':'False');
        expect(q.prompt === q.quote).toBe(q.key === 'True');
      }
    } finally {spy.mockRestore();}
  }
});

test('materials open quiz options directly and edited questions survive save, retake, timed scoring and flashcard review', async () => {
  document.body.innerHTML = readFileSync('index.html','utf8');
  const id = name => document.getElementById(name);
  id('settings').showModal = () => id('settings').open = true;
  id('settings').close = () => id('settings').open = false;
  await import('../src/quiz.js');
  id('material').value = [first,second,third].join('\n');
  await id('materials').onsubmit(new Event('submit'));
  expect(id('settings').open).toBe(true);
  await id('options').onsubmit(new Event('submit'));
  const panels = id('edit-list').querySelectorAll('details');
  expect(panels).toHaveLength(3);
  expect(id('edit-list').textContent).toContain(third);
  panels[2].querySelector('button').click();
  const prompt = id('edit-list').querySelector('input');
  prompt.value = 'Which concept fits the evidence?';
  prompt.dispatchEvent(new Event('input'));
  id('quiz-name').value = 'Water review';
  id('subject').value = 'Science';
  id('minutes').value = '1';
  id('edit-form').requestSubmit();
  expect(id('question').textContent).toBe(prompt.value);
  id('exit').click();
  const saved = () => JSON.parse(localStorage.getItem('note2quiz:saved-quizzes'))[0];
  expect(saved().questions).toHaveLength(2);
  expect(saved().subject).toBe('Science');
  const action = label => [...id('saved-list').querySelectorAll('button')].find(b => b.textContent === label);
  action('Flashcards').click();
  id('flip').click();
  expect(id('card-answer').hidden).toBe(false);
  id('card-next').click();
  expect(id('card-answer').hidden).toBe(true);
  id('card-close').click();
  vi.useFakeTimers();
  const spy = vi.spyOn(Math,'random').mockReturnValue(0);
  try {
    action('Take again').click();
    const q = saved().questions[1];
    expect(id('question').textContent).toBe(q.prompt);
    const radios = [...id('choices').querySelectorAll('input')];
    document.dispatchEvent(new KeyboardEvent('keydown',{key:String(radios.findIndex(i=>i.value === q.key)+1),bubbles:true}));
    id('next').click();
    vi.advanceTimersByTime(60000);
    expect(id('score').textContent).toBe('1 of 2 correct');
    expect(id('retry-missed').matches('.primary:not([hidden])')).toBe(true);
    expect(id('retake').classList.contains('primary')).toBe(false);
    expect(saved().missedIndices).toEqual([0]);
    id('again').click();
    action('Retry missed (1)').click();
    expect(id('question').textContent).toBe(saved().questions[0].prompt);
    const correct = saved().questions[0].key;
    [...id('choices').querySelectorAll('input')].find(input => input.value === correct).click();
    id('next').click();
    expect(id('retake').classList.contains('primary')).toBe(true);
    expect(id('retry-missed').hidden).toBe(true);
  } finally {spy.mockRestore();vi.useRealTimers();}
});

test('page coverage groups citations by PDF and updates when a question is deleted', async () => {
  document.body.innerHTML = readFileSync('index.html','utf8');
  const {openEditor} = await import('../src/editor.js');
  const question = {type:2, prompt:'_____', key:'Water', quote:first, options:[]};
  openEditor({title:'Water', questions:[
    {...question, sources:['A.pdf · Page 12','A.pdf · Page 2']},
    {...question, sources:['A.pdf · Page 2','B.pdf · Page 1']},
    question
  ]});
  const coverage = document.getElementById('page-coverage');
  expect(coverage.textContent).toBe('A.pdf · pages 2, 12 | B.pdf · page 1');
  document.querySelector('#edit-list button').click();
  expect(coverage.textContent).toBe('A.pdf · page 2 | B.pdf · page 1');
  document.querySelector('#edit-list button').click();
  expect(coverage.hidden).toBe(true);
});
