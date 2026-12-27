import type { PageResult } from './types';
import { classifyDocument, extractEstablishment } from './classifier';
import { extractApacNumber, extractDispenser, extractMedicationLines } from './extractors';

export async function processPdf(file: File, category: string, onProgress: (page: number, total: number) => void): Promise<PageResult[]> {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
  const data = new Uint8Array(await file.arrayBuffer());
  const loadingTask = pdfjs.getDocument({ data });
  const pdf = await loadingTask.promise;
  const { createWorker } = await import('tesseract.js');
  let worker: Awaited<ReturnType<typeof createWorker>> | undefined;
  const results: PageResult[] = [];
  try {
    worker = await createWorker('por', 1, {
      workerPath: '/assets/tesseract/worker.min.js',
      langPath: '/assets/tesseract/lang',
      corePath: '/assets/tesseract/tesseract-core-lstm.js',
      gzip: true,
    });
    const ocrWorker = worker;
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      let page: Awaited<ReturnType<typeof pdf.getPage>> | undefined;
      let canvas: HTMLCanvasElement | undefined;
      try {
        page = await pdf.getPage(pageNumber);
        const viewport = page.getViewport({ scale: 1.8 });
        canvas = document.createElement('canvas');
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Não foi possível preparar a imagem da página.');
        await page.render({ canvas, canvasContext: context, viewport }).promise;
        const recognized = await ocrWorker.recognize(canvas, {}, { blocks: true });
        const text = recognized.data.text;
        const kind = classifyDocument(text);
        const establishment = kind === 'dispensacao' ? extractEstablishment(text) : 'Estabelecimento não identificado';
        const medicationCategory = category === 'Glaucoma' ? 'glaucoma' : category === 'Medicamentos em geral' ? 'geral' : 'nao_classificada';
        const medications = kind === 'dispensacao'
          ? extractMedicationLines(recognized.data.blocks, canvas.width, canvas.height, medicationCategory)
          : [];
        const dispenser = kind === 'dispensacao' ? extractDispenser(recognized.data.blocks, canvas.height) : null;
        results.push({
          page: pageNumber, text, kind, establishment,
          apacNumber: kind === 'dispensacao' ? extractApacNumber(text) : null,
          dispenser, medications, confidence: recognized.data.confidence >= 75 ? 'alta' : 'baixa',
          review: kind === 'nao_identificado' || recognized.data.confidence < 75 || (kind === 'dispensacao' && (establishment === 'Estabelecimento não identificado' || !dispenser || !medications.length || medications.some((line) => line.quantity === null))),
          verified: false,
        });
      } catch {
        results.push({ page: pageNumber, text: '', kind: 'nao_identificado', establishment: 'Estabelecimento não identificado', apacNumber: null, dispenser: null, medications: [], confidence: 'baixa', review: true, verified: false });
      } finally {
        if (canvas) { canvas.width = 0; canvas.height = 0; }
        page?.cleanup();
        onProgress(pageNumber, pdf.numPages);
      }
    }
  } finally {
    await worker?.terminate();
    await loadingTask.destroy();
  }
  return results;
}
