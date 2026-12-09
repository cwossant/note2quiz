const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'bmp']);
const MAX_OCR_PDF_PAGES = 15;

function cleanPdfLine(line) {
  return line.replace(/\s+/g, ' ').replace(/\s+([.,;:!?])/g, '$1').trim();
}

function extractPdfPageLines(items) {
  const lines = [];
  let current = '';
  let lastY = null;
  for (const item of items) {
    const str = item.str || '';
    const y = Array.isArray(item.transform) ? item.transform[5] : null;
    if (lastY !== null && y !== null && Math.abs(y - lastY) > 2 && current.trim()) {
      lines.push(cleanPdfLine(current));
      current = '';
    }
    if (str) {
      if (current && !current.endsWith(' ') && !str.startsWith(' ')) current += ' ';
      current += str;
    }
    if (y !== null) lastY = y;
    if (item.hasEOL && current.trim()) {
      lines.push(cleanPdfLine(current));
      current = '';
    }
  }
  if (current.trim()) lines.push(cleanPdfLine(current));
  return lines.join('\n');
}

// Only compare page margins: a repeated definition in body text can still matter.
export function cleanPdfPages(pages) {
  const lines = pages.map(page => page.split('\n').map(cleanPdfLine).filter(Boolean));
  const signatures = new Map();
  const signature = line => line.toLowerCase().replace(/\d+/g, '#');
  for (const page of lines) {
    const edges = [...page.slice(0, 2), ...page.slice(-2)];
    for (const id of new Set(edges.map(signature))) signatures.set(id, (signatures.get(id) || 0) + 1);
  }
  return lines.map(page => page.filter((line, i) => {
    if (i >= 2 && i < page.length - 2) return true;
    return signatures.get(signature(line)) < 2 || /[.!?]$/.test(line);
  }).join('\n')).join('\n\n').trim();
}

async function runOcrOnSources(sources, onStatus) {
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('eng');
  const chunks = [];
  try {
    for (let i = 0; i < sources.length; i++) {
      if (onStatus && sources.length > 1) onStatus(`Scanning text with OCR (${i + 1} of ${sources.length})…`);
      const { data } = await worker.recognize(sources[i]);
      if (data?.text?.trim()) chunks.push(data.text.trim());
    }
  } finally {
    await worker.terminate();
  }
  return chunks.join('\n');
}

async function ocrPdfDocument(doc, onStatus) {
  const total = Math.min(doc.numPages, MAX_OCR_PDF_PAGES);
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('eng');
  const pages = [];
  try {
    for (let i = 1; i <= total; i++) {
      if (onStatus) onStatus(`Scanning PDF with OCR (page ${i} of ${total})…`);
      const page = await doc.getPage(i);
      const viewport = page.getViewport({ scale: 1.8 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const context = canvas.getContext('2d');
      await page.render({ canvasContext: context, viewport }).promise;
      const { data } = await worker.recognize(canvas);
      page.cleanup();
      canvas.width = 0;
      canvas.height = 0;
      if (data?.text?.trim()) pages.push(data.text.trim());
    }
  } finally {
    await worker.terminate();
  }
  return cleanPdfPages(pages);
}

async function readFile(file, onStatus) {
  const ext = file.name.split('.').pop().toLowerCase();
  if (ext === 'txt') return file.text();
  if (ext === 'docx') {
    const { default: mammoth } = await import('mammoth/mammoth.browser');
    const result = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
    return result.value;
  }
  if (IMAGE_EXTENSIONS.has(ext)) {
    if (onStatus) onStatus(`Reading ${file.name} with OCR…`);
    return runOcrOnSources([file], onStatus);
  }
  if (ext === 'pdf') {
    const pdf = await import('pdfjs-dist');
    const { default: worker } = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
    pdf.GlobalWorkerOptions.workerSrc = worker;
    const task = pdf.getDocument({ data: await file.arrayBuffer() });
    try {
      const doc = await task.promise;
      const pages = [];
      for (let i = 1; i <= doc.numPages; i++) {
        const page = await doc.getPage(i);
        const content = await page.getTextContent();
        pages.push(extractPdfPageLines(content.items));
        page.cleanup();
      }
      const extracted = cleanPdfPages(pages);
      if (extracted.length >= 20) return extracted;
      return await ocrPdfDocument(doc, onStatus);
    } finally {
      await task.destroy();
    }
  }
  throw Error('Choose a PDF, DOCX, TXT, or image file.');
}

export async function collectMaterial(notes, files, onStatus) {
  const parts = [notes.trim()];
  if (files.reduce((total, f) => total + f.size, 0) > 10 * 1024 * 1024) {
    throw Error('Choose files totaling 10 MB or less.');
  }
  for (const file of files) {
    let value;
    try { value = await readFile(file, onStatus); }
    catch (error) { throw Error(file.name + ' — ' + error.message); }
    if (!value.trim()) throw Error(file.name + ' contains no readable text. Paste the text from the document instead.');
    parts.push(value.trim());
  }
  const text = parts.filter(Boolean).join('\n\n');
  if (text.length > 100000) throw Error('Choose a shorter section of your material (up to 100,000 characters).');
  return text;
}
