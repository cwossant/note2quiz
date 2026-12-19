const el = id => document.getElementById(id);

function field(parent, caption, value, onChange) {
  const label = document.createElement('label');
  const input = document.createElement('input');
  input.required = true;
  input.value = value;
  input.oninput = () => {
    input.setCustomValidity(input.value.trim() ? '' : 'Enter some text.');
    onChange(input.value.trim());
  };
  label.append(caption, input);
  parent.append(label);
  return input;
}

function pageCoverage(questions) {
  const files = new Map();
  for (const question of questions) {
    for (const source of question.sources || []) {
      const match = /^(.*\.pdf) · Page (\d+)$/i.exec(source);
      if (!match) continue;
      const [, name, page] = match;
      if (!files.has(name)) files.set(name, new Set());
      files.get(name).add(Number(page));
    }
  }
  return Array.from(files, ([name, pages]) => {
    const numbers = [...pages].sort((a, b) => a - b);
    return name + ' · ' + (numbers.length === 1 ? 'page ' : 'pages ') + numbers.join(', ');
  }).join(' | ');
}

export function openEditor(entry, requestedCount, onSave, onCancel) {
  const draft = structuredClone(entry);
  el('quiz-name').value = draft.title;
  el('subject').value = draft.subject || '';
  el('minutes').value = draft.minutes || '';
  const list = el('edit-list');
  function render() {
    list.replaceChildren();
    el('edit-count').textContent = requestedCount && draft.questions.length < requestedCount
      ? draft.questions.length + ' questions available of ' + requestedCount + ' requested.'
      : draft.questions.length + ' questions';
    const coverage = el('page-coverage');
    coverage.textContent = pageCoverage(draft.questions);
    coverage.hidden = !coverage.textContent;
    draft.questions.forEach((q, index) => {
      const panel = document.createElement('details');
      panel.className = 'sheet';
      const title = document.createElement('summary');
      title.textContent = (index + 1) + '. ' + q.prompt;
      panel.append(title);
      const set = (key,value) => { q[key] = value; q.edited = true; };
      field(panel, 'Question', q.prompt, value => {
        set('prompt', value);
        title.textContent = (index + 1) + '. ' + value;
      });
      if (q.type === 0 || q.type === 1) {
        const select = document.createElement('select');
        const label = document.createElement('label');
        for (const option of q.options) select.add(new Option(option, option));
        select.value = q.key;
        select.onchange = () => set('key', select.value);
        if (q.type === 0) q.options.forEach((option, i) => {
          field(panel, 'Choice ' + (i+1), option, value => {
            const correct = select.selectedIndex;
            q.options[i] = value;
            select.options[i].text = select.options[i].value = value;
            set('key', q.options[correct]);
          });
        });
        label.append('Correct answer', select);
        panel.append(label);
      } else if (q.type === 2) {
        field(panel, 'Correct answer', q.key, value => set('key', value));
      } else {
        const keys = q.key.split(' / ');
        q.pairs.forEach((clue,i) => {
          field(panel, 'Clue ' + (i+1), clue, value => { q.pairs[i] = value; q.edited = true; });
          field(panel, 'Matching term', keys[i], value => {
            keys[i] = value;
            set('key', keys.join(' / '));
            q.options = [...keys];
          });
        });
      }
      const evidence = document.createElement('blockquote');
      evidence.textContent = [...(q.sources || []), q.quote].join(' — ');
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = 'Delete question';
      remove.disabled = draft.questions.length === 1;
      remove.onclick = () => { draft.questions.splice(index,1); render(); };
      panel.append(evidence,remove);
      list.append(panel);
    });
  }
  render();
  el('edit-form').onsubmit = event => {
    event.preventDefault();
    for (const [index,q] of draft.questions.entries()) {
      if (new Set(q.options.map(option => option.toLowerCase())).size !== q.options.length ||
          (q.type === 3 && q.key.split(' / ').length !== 2)) {
        const panel = list.children[index];
        panel.open = true;
        const input = panel.querySelector('input');
        input.setCustomValidity('Use distinct choices and avoid " / " inside matching terms.');
        input.reportValidity();
        input.setCustomValidity('');
        return;
      }
    }
    draft.title = el('quiz-name').value.trim() || 'Practice quiz';
    draft.subject = el('subject').value.trim();
    draft.minutes = el('minutes').valueAsNumber || 0;
    if (JSON.stringify(entry.questions) !== JSON.stringify(draft.questions)) {
      draft.lastScore = null;
      draft.missedIndices = [];
    }
    onSave(draft, event.submitter?.id !== 'save-only');
  };
  el('edit-cancel').onclick = onCancel;
}
