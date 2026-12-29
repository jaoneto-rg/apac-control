import { PDFDocument } from 'pdf-lib';
import type { PageResult } from './types';

export function getPrintablePages(pages: PageResult[], establishment?: PageResult['establishment']): PageResult[] {
  return pages.filter((page) => page.kind === 'dispensacao' && !page.duplicateOf && (!establishment || page.establishment === establishment));
}

/** Copies original PDF pages into one file, preserving their vector content and page sizes. */
export async function createPrintPdf(files: File[], pages: PageResult[], establishment?: PageResult['establishment']): Promise<Uint8Array> {
  const printablePages = getPrintablePages(pages, establishment);
  if (!printablePages.length) throw new Error('Nenhuma página de dispensação está pronta para impressão.');

  const pageNumbersByFile = new Map<number, Set<number>>();
  for (const page of printablePages) {
    const sourceIndex = page.sourceFileIndex ?? 0;
    const pageNumbers = pageNumbersByFile.get(sourceIndex) ?? new Set<number>();
    pageNumbers.add(page.page - 1);
    pageNumbersByFile.set(sourceIndex, pageNumbers);
  }

  const output = await PDFDocument.create();
  for (const [sourceIndex, pageNumbers] of [...pageNumbersByFile.entries()].sort(([left], [right]) => left - right)) {
    const file = files[sourceIndex];
    if (!file) throw new Error('Um PDF de origem não está disponível nesta sessão.');
    const original = await PDFDocument.load(await file.arrayBuffer());
    const copied = await output.copyPages(original, [...pageNumbers].sort((left, right) => left - right));
    copied.forEach((page) => output.addPage(page));
  }
  return output.save();
}

export async function downloadPrintPdf(files: File[], pages: PageResult[]): Promise<void> {
  const bytes = await createPrintPdf(files, pages);
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  const blob = new Blob([buffer], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'APACs-para-impressao.pdf';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export async function openPrintPdf(files: File[], pages: PageResult[]): Promise<void> {
  const bytes = await createPrintPdf(files, pages);
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  const url = URL.createObjectURL(new Blob([buffer], { type: 'application/pdf' }));
  window.open(url, '_blank', 'noopener,noreferrer');
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
