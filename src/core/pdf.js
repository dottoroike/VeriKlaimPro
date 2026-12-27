import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { splitTextIntoPages } from './utils.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export const MAX_NATIVE_PDF_BYTES = 14 * 1024 * 1024;

export function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || '');
      resolve(res.includes(',') ? res.split(',')[1] : res);
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export async function extractPdfTextWithLines(file) {
  const ab = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: ab }).promise;
  const pageTexts = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const tc = await page.getTextContent();
    const linesMap = {};
    tc.items.forEach((it) => {
      if (!it.str || !it.str.trim()) return;
      const y = Math.round((it.transform[5] || 0) / 4) * 4;
      if (!linesMap[y]) linesMap[y] = [];
      linesMap[y].push({ x: it.transform[4] || 0, s: it.str });
    });
    const ys = Object.keys(linesMap).map(Number).sort((a, b) => b - a);
    const lines = ys
      .map((y) =>
        linesMap[y]
          .sort((a, b) => a.x - b.x)
          .map((o) => o.s)
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim()
      )
      .filter(Boolean);
    pageTexts.push(`=== HALAMAN ${p} ===\n${lines.join('\n')}`);
  }
  const joined = pageTexts.join('\n\n');
  const avgChars = pdf.numPages > 0
    ? joined.replace(/===\s*HALAMAN\s+\d+\s*===/g, '').trim().length / pdf.numPages
    : 0;
  return { text: joined, numPages: pdf.numPages, pageTexts, isScanned: avgChars < 45 };
}

export function selectRepresentativePageNumbers(numPages, maxPages, pageTexts) {
  if (numPages <= maxPages) {
    return Array.from({ length: numPages }, (_, i) => i + 1);
  }
  const priorityKw = /laporan\s*operasi|radiologi|ekg|usg|implant|stiker|resume|tagihan|rincian|sep|laboratorium/i;
  const picked = new Set([1, 2, numPages]);
  (pageTexts || []).forEach((txt, idx) => {
    if (picked.size < maxPages && priorityKw.test(txt)) picked.add(idx + 1);
  });
  for (let p = 3; p <= numPages && picked.size < maxPages; p++) picked.add(p);
  return Array.from(picked).sort((a, b) => a - b);
}

export async function renderPdfPagesToImages(file, maxPages = 8, scale = 1.25, quality = 0.72, pageTexts = []) {
  if (!file) return [];
  const ab = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: ab }).promise;
  const pages = selectRepresentativePageNumbers(pdf.numPages, maxPages, pageTexts);
  const imgs = [];
  for (const p of pages) {
    const page = await pdf.getPage(p);
    const vp = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = vp.width;
    canvas.height = vp.height;
    await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    imgs.push({ mimeType: 'image/jpeg', data: dataUrl.split(',')[1], dataUrl, pageNumber: p });
  }
  return imgs;
}

export async function loadPdfDocument(file) {
  const ab = await file.arrayBuffer();
  return pdfjsLib.getDocument({ data: ab }).promise;
}

export async function processSingleFile(file) {
  const name = file.name || 'berkas';
  const mime = (file.type || '').toLowerCase();
  const lowerName = name.toLowerCase();

  if (mime === 'application/pdf' || lowerName.endsWith('.pdf')) {
    const extracted = await extractPdfTextWithLines(file);
    let base64 = '';
    if (file.size <= MAX_NATIVE_PDF_BYTES) {
      try { base64 = await fileToBase64(file); } catch {}
    }
    return {
      fileName: name,
      text: extracted.text,
      numPages: extracted.numPages,
      pageTexts: extracted.pageTexts,
      isScanned: extracted.isScanned,
      rawPdfFile: file,
      pdfBase64: base64,
      attachments: []
    };
  }

  if (mime.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(lowerName)) {
    const b64 = await fileToBase64(file);
    return {
      fileName: name,
      text: `[Dokumen Foto/Scan: ${name}]`,
      numPages: 1,
      pageTexts: [`[Dokumen Foto/Scan: ${name}]`],
      isScanned: true,
      rawPdfFile: null,
      pdfBase64: '',
      attachments: [{ mimeType: mime || 'image/jpeg', data: b64, dataUrl: `data:${mime || 'image/jpeg'};base64,${b64}`, pageNumber: 1 }]
    };
  }

  const txt = await file.text();
  const pages = splitTextIntoPages(txt);
  return {
    fileName: name,
    text: txt,
    numPages: pages.length,
    pageTexts: pages,
    isScanned: false,
    rawPdfFile: null,
    pdfBase64: '',
    attachments: []
  };
}
