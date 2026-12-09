import test from 'node:test';
import assert from 'node:assert/strict';
import {localQuestions, usableReviewQuestion} from '../src/generate.js';

const footer = 'Source: National University CCIT — Mobile Programming Course Manual (Modules 1–3) & Week 3–5 Flutter UI Slides Page 16 of 19';
const facts = [
  'Evaporation converts liquid water into atmospheric vapor.',
  'Condensation changes water vapor into liquid droplets.',
  'Infiltration moves water into soil beneath the surface.',
  'Precipitation returns water from clouds to the ground.',
  'Gravity pulls surface runoff downhill toward rivers.'
];

test('rejects the actual PDF footer on generation and saved retakes', () => {
  assert.throws(() => localQuestions(footer,80,[0]), /study facts/);
  assert.equal(usableReviewQuestion({type:0,prompt:footer.replace('Source','_____'),quote:footer,key:'Source'}),false);
});

test('an oversized request yields only grounded concept questions with keys', () => {
  const quiz=localQuestions([footer,...facts,footer].join('\n'),80,[0,1,2,3]);
  assert.equal(quiz.length,facts.length);
  assert.deepEqual(new Set(quiz.map(q=>q.type)),new Set([0,1,2,3]));
  assert(quiz.every(q=>usableReviewQuestion(q) && !q.quote.includes('Page 16')));
  for(const q of quiz.filter(q=>q.type===0 || q.type===2)) assert(facts.includes(q.prompt.replace('_____',q.key)));
});

test('two concepts described by the same clue cannot become separate answers', () => {
  assert.throws(()=>localQuestions('Alpha stores energy inside the sealed chamber. Beta stores energy inside the sealed chamber.',2,[2]),/study facts/);
});
