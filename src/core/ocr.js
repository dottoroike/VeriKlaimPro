import { renderPdfPagesToImages } from './pdf.js';

// OCR Lokal di Browser menggunakan Tesseract.js (Lazy-loaded saat dibutuhkan)
// Memungkinkan berkas scan gambar / PDF scan diekstrak ke teks secara lokal,
// lalu disensor PII sebelum masuk mesin 52 BAK maupun Gemini API.

export async function runLocalOcr({ rawPdfFile, attachments = [], pageTexts = [], maxPages = 6, onProgress }) {
  const { createWorker } = await import('tesseract.js');
  const notify = (msg) => { if (typeof onProgress === 'function') onProgress(msg); };

  let images = [];
  if (rawPdfFile) {
    notify('Merender halaman PDF scan menjadi gambar...');
    images = await renderPdfPagesToImages(rawPdfFile, maxPages, 1.6, 0.85, pageTexts);
  } else if (attachments.length > 0) {
    images = attachments.map((att, idx) => ({
      pageNumber: att.pageNumber || idx + 1,
      dataUrl: att.dataUrl || `data:${att.mimeType || 'image/jpeg'};base64,${att.data}`
    }));
  }

  if (!images.length) {
    throw new Error('Tidak ada berkas PDF scan atau foto untuk diproses OCR.');
  }

  notify('Memuat mesin OCR lokal (Bahasa Indonesia + Inggris)...');
  const worker = await createWorker('ind+eng', 1, {
    logger: (m) => {
      if (m.status === 'recognizing text' && typeof m.progress === 'number') {
        notify(`OCR berjalan: ${Math.round(m.progress * 100)}%`);
      }
    }
  });

  const extractedPages = [];
  try {
    for (let i = 0; i < images.length; i++) {
      const img = images[i];
      notify(`Membaca teks halaman ${img.pageNumber} (${i + 1}/${images.length})...`);
      const { data } = await worker.recognize(img.dataUrl);
      const cleanText = String(data.text || '').trim();
      extractedPages.push(`=== HALAMAN ${img.pageNumber} (OCR LOKAL) ===\n${cleanText}`);
    }
  } finally {
    await worker.terminate();
  }

  return {
    text: extractedPages.join('\n\n'),
    pageTexts: extractedPages,
    pagesProcessed: images.length
  };
}
