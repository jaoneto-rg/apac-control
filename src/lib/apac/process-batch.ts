import type { PageResult } from './types';

export interface BatchProgress {
  currentFile: number;
  totalFiles: number;
  fileName: string;
  completedPages: number;
  totalPages: number;
}

export interface BatchFileError {
  fileName: string;
  message: string;
}

export interface BatchResult {
  pages: PageResult[];
  errors: BatchFileError[];
  duplicateFileNames: string[];
}

type PdfProcessor = (
  file: File,
  category: string,
  onProgress: (page: number, total: number) => void,
  fileData?: Uint8Array,
) => Promise<PageResult[]>;

function getSourceName(file: File): string {
  return (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
}

/** Processes one PDF at a time so page canvases and OCR state can be released between files. */
export async function processPdfBatch(
  files: File[],
  category: string,
  onProgress: (progress: BatchProgress) => void,
  processor?: PdfProcessor,
): Promise<BatchResult> {
  const pages: PageResult[] = [];
  const errors: BatchFileError[] = [];
  const duplicateFileNames: string[] = [];
  const processFile = processor ?? (await import('./process-pdf.ts')).processPdf;
  const seenHashes = new Set<string>();

  for (let index = 0; index < files.length; index += 1) {
    const file = files[index];
    try {
      const data = new Uint8Array(await file.arrayBuffer());
      let hash: string | null = null;
      if (globalThis.crypto?.subtle) {
        const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
        hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
      }
      if (hash && seenHashes.has(hash)) {
        duplicateFileNames.push(file.name);
        continue;
      }
      if (hash) seenHashes.add(hash);
      const filePages = await processFile(file, category, (completedPages, totalPages) => {
        onProgress({
          currentFile: index + 1,
          totalFiles: files.length,
          fileName: file.name,
          completedPages,
          totalPages,
        });
      }, data);
      pages.push(...filePages.map((page) => ({
        ...page,
        sourceFileName: getSourceName(file),
        sourceFileIndex: index,
      })));
    } catch {
      errors.push({ fileName: file.name, message: 'Não foi possível ler este PDF.' });
    }
  }

  const firstFileForApac = new Map<string, { index: number; name: string }>();
  const markedPages = pages.map((page) => {
    if (!page.apacNumber || page.sourceFileIndex === undefined) return page;
    const first = firstFileForApac.get(page.apacNumber);
    if (first && first.index !== page.sourceFileIndex) return { ...page, duplicateOf: first.name };
    firstFileForApac.set(page.apacNumber, { index: page.sourceFileIndex, name: page.sourceFileName ?? '' });
    return page;
  });

  return { pages: markedPages, errors, duplicateFileNames };
}
