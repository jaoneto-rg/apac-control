import type { PageResult } from './types';
import { classifyDocument, extractEstablishment } from './classifier.ts';
import { extractApacNumber, extractDispenser, extractMedicationLines, findMedicationTableRegion } from './extractors.ts';
import { buildPdfTextLayout } from './text-layer.ts';

export async function processPdf(file: File, category: string, onProgress: (page: number, total: number) => void, fileData?: Uint8Array): Promise<PageResult[]> {
  document.querySelectorAll('canvas[style*="z-index:999999"]').forEach((canvas) => canvas.remove());
  document.title = 'APAC Control';
  const pdfjs = typeof window === 'undefined'
    ? await import('pdfjs-dist/legacy/build/pdf.mjs')
    : await import('pdfjs-dist');
  if (typeof window !== 'undefined') {
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
  }
  const data = fileData ?? new Uint8Array(await file.arrayBuffer());
  const loadingTask = pdfjs.getDocument({ data });
  const pdf = await loadingTask.promise;
  const { createWorker, PSM } = await import('tesseract.js');
  let worker: Awaited<ReturnType<typeof createWorker>> | undefined;
  const results: PageResult[] = [];
  try {
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      let page: Awaited<ReturnType<typeof pdf.getPage>> | undefined;
      let canvas: HTMLCanvasElement | undefined;
      try {
        page = await pdf.getPage(pageNumber);
        const viewport = page.getViewport({ scale: 1.8 });
        const textContent = await page.getTextContent();
        const native = buildPdfTextLayout(textContent.items, viewport.width, viewport.height, 1.8);
        const nativeKind = classifyDocument(native.text);
        const nativeTextUsable = native.text.replace(/\s/g, '').length >= 45 && nativeKind !== 'nao_identificado';
        if (nativeTextUsable) {
          const establishment = nativeKind === 'dispensacao' ? extractEstablishment(native.text) : 'Estabelecimento não identificado';
          const medicationCategory = category === 'Glaucoma' ? 'glaucoma' : category === 'Medicamentos em geral' ? 'geral' : 'nao_classificada';
          const medications = nativeKind === 'dispensacao'
            ? extractMedicationLines(native.blocks, viewport.width, viewport.height, medicationCategory, native.text)
            : [];
          const dispenser = nativeKind === 'dispensacao' ? extractDispenser(native.blocks, viewport.height) : null;
          const needsOcr = nativeKind === 'dispensacao' && (
            establishment === 'Estabelecimento não identificado' || !dispenser || !medications.length || medications.some((line) => line.quantity === null || line.codeValidated !== true)
          );
          if (!needsOcr) {
            results.push({
              page: pageNumber,
              text: '',
              kind: nativeKind,
              establishment,
              apacNumber: nativeKind === 'dispensacao' ? extractApacNumber(native.text) : null,
              dispenser,
              medications,
              confidence: 'alta',
              review: false,
              verified: false,
            });
            continue;
          }
        }
        canvas = document.createElement('canvas');
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Não foi possível preparar a imagem da página.');
        await page.render({ canvas, canvasContext: context, viewport }).promise;
        worker ??= await createWorker('por', 1, {
          workerPath: '/assets/tesseract/worker.min.js',
          langPath: '/assets/tesseract/lang',
          // Use the single-file WASM bundle. The split loader resolves its .wasm beside the worker URL.
          corePath: '/assets/tesseract/tesseract-core-lstm.wasm.js',
          gzip: true,
        });
        const recognized = await worker.recognize(canvas, {}, { blocks: true });
        const text = recognized.data.text;
        const kind = classifyDocument(text);
        const establishment = kind === 'dispensacao' ? extractEstablishment(text) : 'Estabelecimento não identificado';
        const medicationCategory = category === 'Glaucoma' ? 'glaucoma' : category === 'Medicamentos em geral' ? 'geral' : 'nao_classificada';
        let medications: ReturnType<typeof extractMedicationLines> = [];
        if (kind === 'dispensacao') {
          let medicineBlocks = recognized.data.blocks;
          let medicineText = text;
          let medicineWidth = canvas.width;
          let medicineHeight = canvas.height;
          let tableCanvas: HTMLCanvasElement | undefined;
          try {
            // APAC identity fields elsewhere on the page confuse medication
            // matching. OCR the table band separately so its last numeric
            // cell is the dispensed amount and CID/lot values stay distinct.
            tableCanvas = document.createElement('canvas');
            const cropX = Math.floor(canvas.width * 0.04);
            const tableRegion = findMedicationTableRegion(recognized.data.blocks, canvas.height);
            const cropY = Math.floor(tableRegion?.y ?? canvas.height * 0.34);
            const cropWidth = Math.ceil(canvas.width * 0.92);
            const cropHeight = Math.min(Math.ceil(tableRegion?.height ?? canvas.height * 0.14), canvas.height - cropY);
            const cropScale = 4;
            tableCanvas.width = cropWidth * cropScale;
            tableCanvas.height = cropHeight * cropScale;
            medicineWidth = tableCanvas.width;
            medicineHeight = tableCanvas.height;
            const tableContext = tableCanvas.getContext('2d');
            if (tableContext) {
              tableContext.drawImage(canvas, cropX, cropY, cropWidth, cropHeight, 0, 0, tableCanvas.width, tableCanvas.height);
              try {
                await worker.setParameters({
                  tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
                  preserve_interword_spaces: '1',
                  load_system_dawg: '0',
                  load_freq_dawg: '0',
                  tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 ./,()-:',
                });
                const tableOcr = await worker.recognize(tableCanvas, {}, { blocks: true });
                medicineBlocks = tableOcr.data.blocks;
                medicineText = tableOcr.data.text;
              } finally {
                await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO, preserve_interword_spaces: '0', load_system_dawg: '1', load_freq_dawg: '1', tessedit_char_whitelist: '' });
              }
            }
          } catch {
            // The full-page OCR remains available if a table crop cannot run.
          } finally {
            if (tableCanvas) { tableCanvas.width = 0; tableCanvas.height = 0; }
          }
          medications = extractMedicationLines(medicineBlocks, medicineWidth, medicineHeight, medicationCategory, medicineText);
        }
        const dispenser = kind === 'dispensacao' ? extractDispenser(recognized.data.blocks, canvas.height) : null;
        results.push({
          page: pageNumber, text: '', kind, establishment,
          apacNumber: kind === 'dispensacao' ? extractApacNumber(text) : null,
          dispenser, medications, confidence: recognized.data.confidence >= 75 ? 'alta' : 'baixa',
          review: kind === 'nao_identificado' || recognized.data.confidence < 75 || (kind === 'dispensacao' && (establishment === 'Estabelecimento não identificado' || !dispenser || !medications.length || medications.some((line) => line.quantity === null || line.codeValidated !== true))),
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
