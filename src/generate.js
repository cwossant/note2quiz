import nlp from 'compromise';

// Offline NLP + rule-based quiz generator (no external AI API required).
const stop = new Set(
  (
    'a an the this these those their theirs that when where which what who whom whose why how ' +
    'with from into through after before because also each every either neither both all any some no none not only ' +
    'about during while under over above across against along among around behind below beneath beside between beyond down except inside near off onto out outside past since toward until upon within without ' +
    'using often usually mostly always never sometimes really actually simply just even still already ' +
    'i me my mine myself we us our ours ourselves you your yours yourself yourselves ' +
    'he him his himself she her hers herself they them themselves it its itself one ones ' +
    'someone somebody anyone anybody everyone everybody nobody something anything everything nothing ' +
    'am is are was were be been being have has had having do does did doing ' +
    'will would shall should can could may might must ought need dare ' +
    'for and but nor yet so of as in to at on by or if then than such very more most much many few little several own same other another here there'
  ).split(' ')
);

const nonAnswerWords = new Set(
  (
    'helps help makes make allows allow uses use used creates create gives give takes take gets get shows show ' +
    'means mean refers refer defines define describes describe explains explain includes include involves involve ' +
    'provides provide offers offer occurs occur happens happen becomes become changes change turns turn moves move ' +
    'flows flow holds hold pulls pull limits limit consists consist focuses focus represents represent supports support ' +
    'enables enable requires require collects collect evaluates evaluate identifies identify analyzes analyze ' +
    'specifies specify illustrates illustrate examines examine synthesizes synthesize investigates investigate guides guide ' +
    'expected supposed important different various main basic primary secondary initial overall current existing prior established underlying recurring potential relevant appropriate effective efficient significant necessary essential specific common good better best bad worse worst ' +
    'new old high low large small first second third next last final ' +
    'week chapter lesson module unit section slide page part step topic topics overview summary introduction conclusion ' +
    'objectives agenda references example examples note notes title reader readers writer author student students learner learners teacher course class assignment activity ' +
    'information details detail things thing way ways type types form forms kind kinds level levels area areas'
  ).split(' ')
);

const predicateVerb = /\b(is|are|was|were|be|becomes?|means?|refers?|defines?|describes?|explains?|consists?|includes?|involves?|contains?|provides?|offers?|uses?|allows?|helps?|enables?|creates?|produces?|generates?|converts?|transforms?|stores?|transmits?|occurs?|happens?|determines?|shows?|requires?|focuses?|represents?|supports?|collects?|analyzes?|evaluates?|identifies?|organizes?|manages?|processes?|connects?|turns?|forms?|moves?|flows?|releases?|supplies?|limits?|drains?|holds?|pulls?|changes?|measures?|carries?|returns?|soaks?|reaches?|replaces?|improves?|examines?|specifies?|designs?|builds?|maintains?|tests?|ensures?|verifies?|integrates?|separates?|controls?|protects?|investigates?|synthesizes?|conducts?|performs?|tracks?|monitors?|validates?|executes?|implements?|calculates?|classifies?|categorizes?|distinguishes?|compares?|contrasts?|relates?|maps?|guides?)\b/i;

const boilerplateLine = /^(?:(?:page|slide|p\.?|fig\.?|figure|table)\s*\d+(?:\s*(?:of|\/)\s*\d+)?|\d+\s*\/\s*\d+|\d+|(?:week|module|lesson|unit|chapter|lecture|part|session)\s+\d*\s*[:\-–—]?.*|(?:prepared|submitted|presented|written|created)\s+by\b.*|(?:instructor|professor|lecturer|teacher|author|course|subject|section|semester|term|date|school|university|college|department|copyright)\s*:.*|©.*|all rights reserved.*|https?:\/\/\S+|www\.\S+|[\w.+-]+@[\w.-]+\.\w+|(?:thank you|thanks(?: for listening)?|questions\??|any questions\??|references|bibliography|table of contents|contents|learning objectives|objectives|agenda|overview|summary|conclusion|end of (?:presentation|lecture|slides?))[:.\s!]*)$/i;

const metaInstructionalSentence = /^(?:you|your|we|our|students?|learners?|in this (?:lesson|module|week|chapter|unit|course|section|activity))\b|\b(?:you are expected to|you will learn|you should|you must|you need to|what you have learned|your reader|your topic|in this assignment|after completing this)\b/i;

const imperativeOpener = /^(?:analyze|identify|explain|define|compare|contrast|describe|list|create|build|design|review|discuss|understand|evaluate|consider|check|make|use|take|keep|avoid|ensure|determine|select|choose|write|read|submit|complete|follow|prepare|apply|explore|examine|demonstrate|remember|note|see|refer|try|think|synthesize)\b/i;

const adverbExceptions = new Set(['supply', 'assembly', 'family', 'anomaly', 'monopoly', 'reply', 'ally']);
const weakAdjectiveOrPast = /(?:ed|able|ible|ful|less|ous|ive|ical|ic|ary|ory)$/i;
const blockedPosTags = new Set(['Pronoun', 'Determiner', 'Preposition', 'Conjunction', 'Adverb', 'Auxiliary', 'Modal', 'Copula', 'Value', 'QuestionWord']);

const pattern = /[\p{L}][\p{L}\p{N}’-]*/gu;

export function shuffle(values) {
  const result = [...values];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function isLikelyAdverb(word) {
  const lower = word.toLowerCase();
  return lower.length > 5 && lower.endsWith('ly') && !adverbExceptions.has(lower);
}

function isUsableTargetWord(word, tags = []) {
  const lower = word.toLowerCase();
  if (word.length < 3 || stop.has(lower) || nonAnswerWords.has(lower) || isLikelyAdverb(word)) return false;
  if (/^\d+$/.test(word)) return false;
  if (tags.some(tag => blockedPosTags.has(tag))) return false;
  return true;
}

function isLikelyHeading(line) {
  if (!line || /[.!?]$/.test(line)) return false;
  if (/^[\p{L}][\p{L}\p{N}\s'-]{2,45}:\s+\S+/u.test(line)) return false;
  const words = line.split(/\s+/);
  if (words.length <= 3) return true;
  if (!predicateVerb.test(line)) return true;
  const titleWords = words.filter(w => /^[A-Z0-9]/.test(w) || stop.has(w.toLowerCase()));
  if (words.length <= 10 && titleWords.length >= words.length - 1 && !/[:,;]/.test(line)) return true;
  return false;
}

// Reject administrative text even when a PDF extractor joins it to a body line.
const documentFurniture = /(?:\b(?:sources?|references?|credits?|bibliography|course manual|slide deck|lecture slides|code samples?)\s*:|^\s*(?:sources?|references?|credits?|bibliography)\b|\b(?:page|slide)\s+\d+\s*(?:of|\/)\s*\d+|\bcourse manual\b|\b(?:prepared|submitted|presented) by\b|©)/i;

function unsuitableContext(text) {
  return documentFurniture.test(text) || /[?]|_{2,}|\.{3,}/.test(text) ||
    /^(?:it|they|this|that|these|those|he|she|there|here)\b/i.test(text);
}

function isSubstantiveSentence(sentence) {
  if (sentence.length < 28 || sentence.length > 500) return false;
  if (unsuitableContext(sentence) || boilerplateLine.test(sentence)) return false;
  if (metaInstructionalSentence.test(sentence)) return false;
  if (/https?:\/\/|www\./i.test(sentence)) return false;
  const words = sentence.match(pattern) || [];
  if (words.length < 6) return false;
  if (imperativeOpener.test(sentence) && !/^(?:design|review|build)\s+(?:is|are|refers|means|involves|focuses)\b/i.test(sentence)) return false;
  const letters = (sentence.match(/[\p{L}]/gu) || []).length;
  if (letters / sentence.length < 0.55) return false;
  if (isLikelyHeading(sentence)) return false;

  const doc = nlp(sentence);
  const firstTerm = doc.json()[0]?.terms?.[0];
  if (firstTerm?.tags?.includes('Pronoun') && !/^(?:this|that|these|those)$/i.test(firstTerm.text)) return false;

  const colon = sentence.indexOf(':');
  if (colon >= 0) {
    const explanation = sentence.slice(colon + 1).trim();
    return colon <= 45 && explanation.split(/\s+/).length >= 5 &&
      (predicateVerb.test(explanation) || /^(?:a|an|the)\s/i.test(explanation));
  }
  return predicateVerb.test(sentence);
}

export function extractStudyDetails(text) {
  const rawLines = text.replace(/\r/g, '').split('\n');
  const blocks = [];
  for (const raw of rawLines) {
    let line = raw.replace(/\s+/g, ' ').replace(/\s+([.,;:!?])/g, '$1').trim();
    if (!line) continue;
    const isBullet = /^[•●▪◦▸‣\-*]\s+/.test(line) || /^\d+[.)]\s+/.test(line);
    line = line.replace(/^[•●▪◦▸‣\-*]+\s+/, '').replace(/^\d+[.)]\s+/, '').trim();
    if (!line || boilerplateLine.test(line) || documentFurniture.test(line)) continue;
    if (isLikelyHeading(line)) continue;

    const prev = blocks[blocks.length - 1];
    const shouldMerge =
      prev &&
      !isBullet &&
      !/[.!?]$/.test(prev) &&
      (predicateVerb.test(prev) || /[,;:\-–—]$/.test(prev) || /^[a-z(“"']/.test(line) || /\b(?:a|an|the|of|to|in|for|with|and|or|as|by|into|from|that|which)$/i.test(prev));

    if (shouldMerge) blocks[blocks.length - 1] = `${prev} ${line}`;
    else blocks.push(line);
  }

  const sentences = [];
  const seen = new Set();
  for (const block of blocks) {
    for (const part of block.split(/(?<=[.!?])\s+/)) {
      const sentence = part.replace(/\s+([.,;:!?])/g, '$1').trim();
      const key = sentence.toLowerCase();
      if (!seen.has(key) && isSubstantiveSentence(sentence)) {
        seen.add(key);
        sentences.push(sentence);
      }
    }
  }
  return sentences;
}

function getTermTags(quote) {
  const doc = nlp(quote);
  const terms = doc.json()[0]?.terms || [];
  const tagMap = new Map();
  for (const t of terms) {
    const clean = (t.text || '').replace(/[^\p{L}\p{N}’'-]/gu, '').toLowerCase();
    if (clean && !tagMap.has(clean)) tagMap.set(clean, t.tags || []);
  }
  return tagMap;
}

// A concept must be named as the subject of an explanation. Picking an
// arbitrary noun from the middle of a slide also picks up headings and credits.
function pickBlankTarget(quote) {
  const colon = quote.indexOf(':');
  const verb = predicateVerb.exec(quote);
  const boundary = colon >= 0 ? colon : verb?.index;
  if (!boundary || boundary > 60) return null;
  const subject = quote.slice(0, boundary).trim().replace(/^(?:a|an|the)\s+/i, '');
  const words = subject.split(/\s+/);
  if (words.length > 4 || !words.every(word => /^[\p{L}][\p{L}\p{N}’-]*$/u.test(word))) return null;
  if (words.some(word => !isUsableTargetWord(word))) return null;
  if (/\b(?:sources?|manual|slides?|credits?|references?|university|department|handout|syllabus|worksheet|materials?|contents|function|code samples?)\b/i.test(subject)) return null;
  const detail = quote.slice(boundary + (colon >= 0 ? 1 : verb[0].length));
  const content = (detail.match(pattern) || []).filter(w => isUsableTargetWord(w));
  if (new Set(content.map(w => w.toLowerCase())).size < 2) return null;
  return { term: subject, index: quote.indexOf(subject) };
}

export function usableReviewQuestion(q) {
  if (!q || typeof q.quote !== 'string' || typeof q.prompt !== 'string' || !q.key) return false;
  if (typeof q.key !== 'string' || !Array.isArray(q.options)) return false;
  if (q.edited) {
    if (!q.prompt.trim() || !q.key.trim()) return false;
    if (q.type === 2) return true;
    if (q.type === 3) return q.pairs?.length === 2 && q.pairs.every(Boolean) &&
      q.key.split(' / ').length === 2 && q.key.split(' / ').every(key => q.options.includes(key));
    return [0,1].includes(q.type) && q.options.length >= 2 && q.options.includes(q.key);
  }
  if (documentFurniture.test(q.quote) || documentFurniture.test(q.prompt)) return false;
  if (q.type === 3) {
    const keys = q.key.split(' / ');
    return Array.isArray(q.pairs) && q.pairs.length === 2 && keys.length === 2 &&
      q.pairs.every((clue,i) => typeof clue === 'string' && supportedBlank(clue,keys[i],q.quote));
  }
  if (!isSubstantiveSentence(q.quote) || !pickBlankTarget(q.quote)) return false;
  if (q.type === 1) {
    if (!['True','False'].includes(q.key)) return false;
    if (q.prompt === q.quote) return q.key === 'True';
    if (q.prompt.startsWith('According to the material, “') && q.prompt.includes('_____')) return true;
    return q.key === 'False' && typeof q.replacement === 'string' && q.prompt === replaceSubject(q.quote, q.replacement);
  }
  return [0,2].includes(q.type) && supportedBlank(q.prompt,q.key,q.quote);
}

function supportedBlank(clue, key, source) {
  if (clue.split('_____').length !== 2) return false;
  const statement = clue.replace('_____', () => key);
  return source.includes(statement) && isSubstantiveSentence(statement) &&
    pickBlankTarget(statement)?.term === key;
}

// Retakes can derive the same rationale from the stored evidence and key.
function explainClue(term, clue) {
  const detail = clue.slice(clue.indexOf('_____') + 5).trim().replace(/[.!?]+$/, '');
  if (detail.startsWith(':')) return term + ', defined in the notes as “' + detail.slice(1).trim() + '”';
  return term + ', which ' + detail;
}

export function flashcardQuestion(question) {
  if (question.type !== 1 || question.edited) return question;
  const target = pickBlankTarget(question.quote);
  return {...question, type: 2, key: target.term, prompt: replaceSubject(question.quote, '_____')};
}

export function explainAnswer(question) {
  if (question.edited) return 'Compare your answer with the source passage below.';
  if (question.type === 3) {
    const terms = question.key.split(' / ');
    const reasons = question.pairs.map((clue, i) => explainClue(terms[i], clue));
    return 'The first clue describes ' + reasons[0] + ', and the second describes ' + reasons[1] + '.';
  }
  if (question.type === 1) {
    const target = pickBlankTarget(question.quote);
    const clue = question.quote.slice(0, target.index) + '_____' + question.quote.slice(target.index + target.term.length);
    const proposed = question.prompt.match(/^According to the material, “([^”]+)”/)?.[1];
    const correction = question.key === 'False' && proposed ? 'the clue gives the function or definition of ' : 'the clue describes ';
    return question.key + ' because ' + correction + explainClue(target.term, clue) + '.';
  }
  return 'The clue describes ' + explainClue(question.key, question.prompt) + '.';
}

function replaceSubject(quote, replacement) {
  const {index,term} = pickBlankTarget(quote);
  return quote.slice(0,index) + replacement + quote.slice(index + term.length);
}

function matchCase(sample, target) {
  if (/^[A-Z]{2,}$/.test(target)) return sample;
  if (/^[A-Z]/.test(target) && /^[a-z]/.test(sample)) return sample[0].toUpperCase() + sample.slice(1);
  if (/^[a-z]/.test(target) && /^[A-Z]/.test(sample) && !/^[A-Z]{2,}$/.test(sample)) return sample[0].toLowerCase() + sample.slice(1);
  return sample;
}

export function localQuestions(text, count, formats) {
  const sections = typeof text === 'string' ? [{text}] : text;
  const sources = new Map();
  for (const section of sections) {
    for (const quote of extractStudyDetails(section.text)) {
      if (!sources.has(quote)) sources.set(quote, section.source);
    }
  }
  const sentences = [...sources.keys()];
  const freqMap = new Map();
  for (const s of sentences) {
    for (const w of s.match(pattern) || []) {
      const lower = w.toLowerCase();
      if (isUsableTargetWord(w)) freqMap.set(lower, (freqMap.get(lower) || 0) + 1);
    }
  }

  const facts = [];
  for (const quote of sentences) {
    const target = pickBlankTarget(quote);
    if (!target) continue;
    const { term, index } = target;
    const clue = quote.slice(0, index) + '_____' + quote.slice(index + term.length);
    const context = clue.replace('_____', '').match(pattern) || [];
    if (context.filter(w => !stop.has(w.toLowerCase())).length < 3) continue;
    if (context.some(w => w.toLowerCase() === term.toLowerCase())) continue;
    const definition = /^(?:[^:]{1,45}:|.{1,50}\b(?:is|are|means|refers to|consists of)\b)/i.test(quote);
    const priority = (definition ? 4 : 0) + Math.min(3, freqMap.get(term.toLowerCase()) || 0);
    facts.push({ quote, term, clue, priority });
  }

  const conceptPool = [];
  const conceptSeen = new Set();
  for (const f of facts) {
    const lower = f.term.toLowerCase();
    if (!conceptSeen.has(lower)) {
      conceptSeen.add(lower);
      conceptPool.push([lower, f.term]);
    }
  }

  const extraPool = [];
  for (const f of facts) {
    const tagMap = getTermTags(f.quote);
    for (const w of f.quote.match(pattern) || []) {
      const lower = w.toLowerCase();
      const tags = tagMap.get(lower) || [];
      if (isUsableTargetWord(w, tags) && !weakAdjectiveOrPast.test(w) && tags.includes('Noun') && !conceptSeen.has(lower)) {
        conceptSeen.add(lower);
        extraPool.push([lower, w]);
      }
    }
  }

  // One normalized prompt must reconstruct exactly one source-supported term.
  const answersByClue = new Map();
  const signature = clue => clue.toLowerCase().replace(/[^\p{L}\p{N}_]+/gu, ' ').trim();
  for (const fact of facts) {
    const id = signature(fact.clue);
    if (!answersByClue.has(id)) answersByClue.set(id, new Set());
    answersByClue.get(id).add(fact.term.toLowerCase());
  }
  const used = new Set();
  const rows = shuffle(facts).filter(fact => {
    const id = signature(fact.clue);
    if (answersByClue.get(id).size !== 1 || used.has(id)) return false;
    used.add(id);
    return true;
  }).sort((a,b) => b.priority - a.priority);
  const questions = [];

  for (let i = 0; i < rows.length; i++) {
    const fact = rows[i];
    const type = formats[questions.length % formats.length];
    const { term, clue, quote } = fact;
    const compatible = ([lower]) => lower !== term.toLowerCase() && !term.toLowerCase().includes(lower) && !lower.includes(term.toLowerCase());
    const primaryOthers = shuffle(conceptPool.filter(compatible).map(([, word]) => matchCase(word, term)));
    const fallbackOthers = shuffle(extraPool.filter(compatible).map(([, word]) => matchCase(word, term)));
    const others = [...primaryOthers, ...fallbackOthers];
    let q = { type, prompt: clue, quote, sources: [sources.get(quote)].filter(Boolean), key: term, options: [] };

    if (type === 0) {
      if (others.length < 3) continue;
      q.options = shuffle([term, ...others.slice(0, 3)]);
    } else if (type === 1) {
      const truth = Math.random() < 0.5 || !others.length;
      const replacement = truth ? term : others[0];
      q = { ...q, replacement, prompt: replaceSubject(quote, replacement), key: truth ? 'True' : 'False', options: ['True','False'] };
    } else if (type === 3) {
      let partner = null;
      for (let offset = 1; offset < rows.length; offset++) {
        const candidate = rows[(i + offset) % rows.length];
        if (candidate.term.toLowerCase() !== term.toLowerCase()) { partner = candidate; break; }
      }
      if (!partner) continue;
      q = {
        ...q,
        prompt: 'Match each statement to its missing term.',
        pairs: [clue, partner.clue],
        options: shuffle([term, partner.term]),
        key: [term, partner.term].join(' / '),
        sources: [...new Set([sources.get(quote), sources.get(partner.quote)].filter(Boolean))],
        quote: quote + ' ' + partner.quote
      };
    }
    if (!usableReviewQuestion(q)) continue;
    questions.push(q);
    if (questions.length === count) break;
  }

  if (!formats.every(t => questions.some(q => q.type === t))) {
    throw Error('Not enough detailed study facts were found (titles, instructions, and filler text were skipped). Add more study details or select fewer question types.');
  }
  return questions;
}
