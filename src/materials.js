const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'bmp']);
const MAX_OCR_PIXELS = 8_000_000;

function cleanLine(line) {
  return line.replace(/\s+/g, ' ').replace(/\s+([.,;:!?])/g, '$1').trim();
}

export function parsePageRange(rangeText, totalPages) {
  if (!rangeText || !rangeText.trim()) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const pages = new Set();
  for (const rawPart of rangeText.replace(/[–—]/g, '-').split(',')) {
    const part = rawPart.trim();
    if (!part) continue;
    const single = part.match(/^(\d+)$/);
    const span = part.match(/^(\d+)\s*-\s*(\d+)$/);
    if (single) {
      const page = Number(single[1]);
      if (page < 1 || page > totalPages) throw Error(`Page ${page} is out of range (1–${totalPages}).`);
      pages.add(page);
    } else if (span) {
      const start = Number(span[1]);
      const end = Number(span[2]);
      if (start < 1 || end < start || end > totalPages) {
        throw Error(`Page range "${part}" is invalid for a ${totalPages}-page PDF.`);
      }
      for (let p = start; p <= end; p++) pages.add(p);
    } else {
      throw Error('Enter a valid page range (for example: 1-5 or 2, 4-6).');
    }
  }
  if (!pages.size) throw Error('Select at least one PDF page.');
  return [...pages].sort((a, b) => a - b);
}

function extractPdfPageLines(items) {
  const lines = [];
  let current = '';
  let lastY = null;
  for (const item of items) {
    const str = item.str || '';
    const y = Array.isArray(item.transform) ? item.transform[5] : null;
    if (lastY !== null && y !== null && Math.abs(y - lastY) > 2 && current.trim()) {
      lines.push(cleanLine(current));
      current = '';
    }
    if (str) {
      if (current && !current.endsWith(' ') && !str.startsWith(' ')) current += ' ';
      current += str;
    }
    if (y !== null) lastY = y;
    if (item.hasEOL && current.trim()) {
      lines.push(cleanLine(current));
      current = '';
    }
  }
  if (current.trim()) lines.push(cleanLine(current));
  // Lecture PDFs often put each visual line of one sentence in a separate text item.
  return lines.join('\n').replace(/([^.!?:\n])\n(?=[a-z])/g, '$1 ');
}

export function extractPptxSlideXml(xml) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  return [...doc.getElementsByTagNameNS('*', 'p')]
    .map(p => [...p.getElementsByTagNameNS('*', 't')].map(t => t.textContent).join(''))
    .map(cleanLine).filter(Boolean).join('\n');
}

async function readPptx(file) {
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  let slidePaths = Object.keys(zip.files)
    .filter(name => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((a, b) => {
      const numA = Number(a.match(/slide(\d+)\.xml$/i)?.[1] || 0);
      const numB = Number(b.match(/slide(\d+)\.xml$/i)?.[1] || 0);
      return numA - numB;
    });
  const manifest = zip.file('ppt/presentation.xml');
  const relationships = zip.file('ppt/_rels/presentation.xml.rels');
  if (manifest && relationships) {
    const parse = async entry => new DOMParser().parseFromString(await entry.async('string'), 'application/xml');
    const rels = await parse(relationships);
    const order = await parse(manifest);
    const paths = new Map([...rels.getElementsByTagNameNS('*','Relationship')].map(node =>
      [node.getAttribute('Id'), new URL(node.getAttribute('Target'), 'https://deck.local/ppt/presentation.xml').pathname.slice(1)]));
    slidePaths = [...order.getElementsByTagNameNS('*','sldId')].map(node =>
      paths.get([...node.attributes].find(attr => attr.localName === 'id' && attr.namespaceURI)?.value));
  }
  const slides = [];
  for (const [index,path] of slidePaths.entries()) {
    if (!zip.file(path)) throw Error('A slide referenced by this presentation is missing.');
    const xml = await zip.files[path].async('string');
    const slideText = extractPptxSlideXml(xml);
    if (slideText) slides.push({source: file.name + ' · Slide ' + (index+1), text: slideText});
  }
  return slides;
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

function mergePageText(nativeText, imageText) {
  const normalize = text => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const known = ' ' + normalize(nativeText) + ' ';
  const extra = imageText.split('\n').map(cleanLine).filter(line => {
    const words = normalize(line);
    return words && !known.includes(' ' + words + ' ');
  });
  return [nativeText, ...new Set(extra)].filter(Boolean).join('\n');
}

async function recognizePdfPage(page, worker, operationsFilter) {
  const base = page.getViewport({scale: 1});
  const scale = Math.min(3, Math.sqrt(MAX_OCR_PIXELS / (base.width * base.height)), 8192 / Math.max(base.width, base.height));
  const viewport = page.getViewport({scale});
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  try {
    await page.render({canvas, viewport, operationsFilter, background: 'white'}).promise;
    const {data} = await worker.recognize(canvas, {}, {blocks: true});
    if (!data.blocks) return data.text || '';
    return data.blocks.flatMap(block => block.paragraphs.map(paragraph =>
      paragraph.lines.filter(line => line.confidence >= 55).map(line => line.text.trim()).join(' ')
    )).filter(Boolean).join('\n');
  } finally {
    canvas.width = canvas.height = 0;
  }
}

async function readPdfPages(doc, pdf, fileName, pageRange, onStatus) {
  const {OPS} = pdf;
  const imageOps = new Set([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject,
    OPS.paintImageXObjectRepeat, OPS.paintImageMaskXObjectRepeat, OPS.paintInlineImageXObjectGroup, OPS.paintImageMaskXObjectGroup]);
  const textOps = new Set([OPS.showText, OPS.showSpacedText, OPS.nextLineShowText, OPS.nextLineSetSpacingShowText]);
  const sections = [];
  let worker;
  try {
    for (const number of parsePageRange(pageRange, doc.numPages)) {
      const page = await doc.getPage(number);
      try {
        const content = await page.getTextContent();
        let text = extractPdfPageLines(content.items);
        const sparse = text.length < 20;
        if (sparse || (await page.getOperatorList()).fnArray.some(op => imageOps.has(op))) {
          onStatus?.(`Reading images in ${fileName} · Page ${number} of ${doc.numPages}…`);
          if (!worker) {
            const {createWorker, PSM} = await import('tesseract.js');
            worker = await createWorker('eng');
            await worker.setParameters({tessedit_pageseg_mode: PSM.AUTO});
          }
          // Hide selectable text on mixed pages so it cannot crowd out small image labels.
          const filter = sparse ? undefined : (index, list) => !textOps.has(list.fnArray[index]);
          text = mergePageText(text, await recognizePdfPage(page, worker, filter));
        }
        if (text) sections.push({source: fileName + ' · Page ' + number, text});
      } finally {
        page.cleanup();
      }
    }
    return sections;
  } finally {
    if (worker) await worker.terminate();
  }
}

async function readFile(file, onStatus, pageRange) {
  const ext = file.name.split('.').pop().toLowerCase();
  if (ext === 'txt') return file.text();
  if (ext === 'docx') {
    const { default: mammoth } = await import('mammoth/mammoth.browser');
    const result = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
    return result.value;
  }
  if (ext === 'pptx') return readPptx(file);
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
      return await readPdfPages(doc, pdf, file.name, pageRange, onStatus);
    } finally {
      await task.destroy();
    }
  }
  throw Error('Choose a PDF, DOCX, PPTX, TXT, or image file.');
}

export async function collectMaterial(notes, files, onStatus, options = {}) {
  const parts = notes.trim() ? [{source: 'Pasted notes', text: notes.trim()}] : [];
  if (files.reduce((total, f) => total + f.size, 0) > 10 * 1024 * 1024) {
    throw Error('Choose files totaling 10 MB or less.');
  }
  for (const file of files) {
    let value;
    try { value = await readFile(file, onStatus, options.pageRange); }
    catch (error) { throw Error(file.name + ' — ' + error.message); }
    const sections = Array.isArray(value) ? value : [{source: file.name, text: value.trim()}];
    if (!sections.some(section => section.text)) throw Error(file.name + ' contains no readable text. Paste the text from the document instead.');
    parts.push(...sections);
  }
  const text = parts.map(part => part.text).join('\n\n');
  if (text.length > 100000) throw Error('Choose a shorter section of your material (up to 100,000 characters).');
  return parts;
}
