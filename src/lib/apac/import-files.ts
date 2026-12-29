import { AsyncUnzipInflate, Unzip, UnzipInflate } from 'fflate';

const maxArchiveBytes = 250 * 1024 * 1024;
const maxExpandedBytes = 700 * 1024 * 1024;
const maxPdfFiles = 1000;

/** Expands selected ZIP archives locally and returns PDF blobs in archive order. */
export async function collectPdfFiles(selectedFiles: File[]): Promise<File[]> {
  const collected: File[] = [];

  for (const file of selectedFiles) {
    if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
      if (file.size > 0) collected.push(file);
      continue;
    }
    if (!/\.zip$/i.test(file.name) && file.type !== 'application/zip' && file.type !== 'application/x-zip-compressed') continue;
    if (file.size > maxArchiveBytes) throw new Error(`O arquivo ${file.name} excede o limite de 250 MB.`);

    collected.push(...await expandZip(file));
    if (collected.length > maxPdfFiles) throw new Error('O lote excede o limite de 1.000 PDFs. Divida os arquivos em lotes menores.');
  }

  if (!collected.length) throw new Error('Selecione PDFs ou arquivos ZIP que contenham PDFs.');
  return collected;
}

async function expandZip(archive: File): Promise<File[]> {
  const extracted: Array<{ name: string; bytes: Uint8Array }> = [];
  const pending: Promise<void>[] = [];
  let expandedBytes = 0;
  const unzip = new Unzip((entry) => {
    if (!/\.pdf$/i.test(entry.name) || entry.name.endsWith('/')) return;
    if (pending.length >= maxPdfFiles) throw new Error('O arquivo ZIP contém mais de 1.000 PDFs.');
    if (entry.originalSize !== undefined && expandedBytes + entry.originalSize > maxExpandedBytes) {
      throw new Error('O conteúdo do ZIP excede o limite de 700 MB descompactados.');
    }

    const chunks: Uint8Array[] = [];
    let size = 0;
    const extraction = new Promise<void>((resolve, reject) => {
      entry.ondata = (error, chunk, final) => {
        if (error) { reject(error); return; }
        size += chunk.length;
        expandedBytes += chunk.length;
        if (expandedBytes > maxExpandedBytes) { reject(new Error('O conteúdo do ZIP excede o limite de 700 MB descompactados.')); return; }
        chunks.push(chunk);
        if (final) {
          const bytes = new Uint8Array(size);
          let offset = 0;
          for (const part of chunks) { bytes.set(part, offset); offset += part.length; }
          extracted.push({ name: entry.name, bytes });
          resolve();
        }
      };
    });
    pending.push(extraction);
    entry.start();
  });
  unzip.register(typeof Worker === 'undefined' ? UnzipInflate : AsyncUnzipInflate);

  const bytes = new Uint8Array(await archive.arrayBuffer());
  const chunkSize = 1024 * 1024;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    unzip.push(bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length)), offset + chunkSize >= bytes.length);
  }
  if (!bytes.length) unzip.push(new Uint8Array(), true);

  const outcomes = await Promise.allSettled(pending);
  const failed = outcomes.find((outcome) => outcome.status === 'rejected');
  if (failed?.status === 'rejected') throw new Error(`Não foi possível abrir o ZIP ${archive.name}.`);
  if (!extracted.length) throw new Error(`O arquivo ${archive.name} não contém PDFs.`);
  return extracted.map(({ name, bytes: content }) => {
    const blobPart = new ArrayBuffer(content.byteLength);
    new Uint8Array(blobPart).set(content);
    return new File([blobPart], name, { type: 'application/pdf' });
  });
}
