import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyDocument, extractEstablishment } from './classifier.ts';
import { normalizeMedicationName, parseQuantity } from './normalize.ts';
import { extractApacNumber, extractMedicationLines, findMedicationTableRegion } from './extractors.ts';
import { processPdfBatch } from './process-batch.ts';
import { buildPdfTextLayout } from './text-layer.ts';
import { consolidate } from './reports.ts';
import { createPrintPdf } from './print-pdf.ts';
import { PDFDocument } from 'pdf-lib';
import { zipSync, strToU8 } from 'fflate';
import { collectPdfFiles } from './import-files.ts';
import { processPdf } from './process-pdf.ts';

test('classifies only pages with dispensing title and quantity column', () => {
  assert.equal(classifyDocument('Dispensação\nQtde Dispensada\nMedicamento\nEstabelecimento\nN da APAC'), 'dispensacao');
  assert.equal(classifyDocument('DISPENSAGA\nMEDICAMENTO\nQIDE DISPENSADA\nN DA APAC'), 'dispensacao');
  assert.equal(classifyDocument('Avaliação\nQtde Dispensada'), 'avaliacao');
  assert.equal(classifyDocument('Dispensação'), 'nao_identificado');
  assert.equal(classifyDocument('Indeferimento'), 'indeferimento');
  assert.equal(classifyDocument('Processo administrativo'), 'outro_processo');
});

test('does not guess establishment when evidence is incomplete or conflicting', () => {
  assert.equal(extractEstablishment('CEAF MACRORREGIAO MACEIO'), 'CEAF MACRORREGIÃO MACEIÓ');
  assert.equal(extractEstablishment('CEAF MACEIO'), 'Estabelecimento não identificado');
  assert.equal(extractEstablishment('CEAF UNIDADE MACEIO CEAF MACRORREGIAO MACEIO'), 'Estabelecimento não identificado');
});

test('normalizes exact name variants and parses safe quantities', () => {
  assert.equal(normalizeMedicationName('Ácido  Fólico 10 mg'), 'ACIDO FOLICO 10 MG');
  assert.equal(parseQuantity('12,5'), 12.5);
  assert.equal(parseQuantity('12x'), null);
});

test('uses the Medicamento and Qtde Dispensada columns, excluding Procedimento and CID', () => {
  const word = (text: string, x: number, y: number, width = 35) => ({ text, confidence: 95, bbox: { x0: x, x1: x + width, y0: y, y1: y + 12 } });
  const blocks = [{ paragraphs: [{ lines: [
    { words: [word('Procedimento', 45, 300, 105), word('Medicamento', 285, 300, 90), word('CID', 610, 300, 28), word('Qtde', 840, 300, 40), word('Dispensada', 885, 300, 85)] },
    { words: [word('0604740018', 45, 350, 90), word('TIMOLOL', 165, 350, 65), word('5', 235, 350, 10), word('MG/ML', 250, 350, 45), word('SOL', 300, 350), word('OFT', 340, 350), word('(FR)', 380, 350), word('5', 420, 350, 10), word('ML', 435, 350), word('GRUPO', 470, 350, 52), word('2', 530, 350, 10), word('H40.1', 610, 350, 35), word('1', 930, 350, 10)] },
    { words: [word('0604650027', 45, 390, 90), word('LATANOPROSTA', 165, 390, 110), word('0,05', 280, 390, 35), word('MG/ML', 320, 390, 45), word('SOL', 370, 390), word('OFT', 410, 390), word('(FR)', 450, 390), word('2,5', 490, 390, 25), word('ML', 520, 390), word('GRUPO', 555, 390, 40), word('1', 600, 390, 10), word('H40.1', 610, 390, 35), word('1', 930, 390, 10)] },
  ] }] }];
  assert.deepEqual(extractMedicationLines(blocks, 1000, 1000, 'glaucoma'), [
    { name: 'TIMOLOL', quantity: 1, category: 'glaucoma', procedureCode: '0604740018', codeValidated: true },
    { name: 'LATANOPROSTA', quantity: 1, category: 'glaucoma', procedureCode: '0604650027', codeValidated: true },
  ]);
});

test('finds the medicine column when OCR misses neighboring table headers', () => {
  const word = (text: string, x: number, y: number, width = 35) => ({ text, confidence: 95, bbox: { x0: x, x1: x + width, y0: y, y1: y + 12 } });
  const blocks = [{ paragraphs: [{ lines: [
    { words: [word('Medicamento', 180, 300, 90), word('N°', 610, 300, 18), word('Lote', 632, 300, 35), word('Qtde', 850, 300, 40), word('Dispensada', 895, 300, 85)] },
    { words: [word('LATANOPROSTA', 180, 350, 110), word('0,05', 300, 350), word('MG/ML', 340, 350, 45), word('SOL', 390, 350), word('OFT', 430, 350), word('123', 610, 350), word('1', 930, 350, 10)] },
  ] }] }];
  assert.deepEqual(extractMedicationLines(blocks, 1000, 1000, 'glaucoma'), [
    { name: 'LATANOPROSTA', quantity: 1, category: 'glaucoma' },
  ]);
});

test('falls back to medicine and quantity positions when OCR misses the table header', () => {
  const word = (text: string, x: number, y: number, width = 35) => ({ text, confidence: 95, bbox: { x0: x, x1: x + width, y0: y, y1: y + 12 } });
  const blocks = [{ paragraphs: [{ lines: [
    { words: [word('TIMOLOL', 160, 560, 65), word('5', 230, 560, 10), word('MG/ML', 245, 560, 45), word('CID', 610, 560), word('H40.1', 650, 560), word('1', 930, 560, 10)] },
    { words: [word('LATANOPROSTA', 160, 600, 110), word('0,05', 280, 600), word('MG/ML', 320, 600, 45), word('CID', 610, 600), word('H40.1', 650, 600), word('1', 930, 600, 10)] },
  ] }] }];
  assert.deepEqual(extractMedicationLines(blocks, 1000, 1000, 'glaucoma'), [
    { name: 'TIMOLOL', quantity: 1, category: 'glaucoma' },
    { name: 'LATANOPROSTA', quantity: 1, category: 'glaucoma' },
  ]);
});

test('uses known medicine rows from OCR text when word coordinates are unusable', () => {
  const text = [
    'TIMOLOL 5 MG/ML SOL OFT (FR) 5 ML GRUPO 2 H40.1 2618120 NAO 30/04/2028 1',
    'LATANOPROSTA 0,05 MG/ML SOL OFT (FR) 2,5 ML GRUPO 1 H40.1 5N6483.1 NAO 30/06/2028 1',
    'CID H40.1',
  ].join('\n');
  assert.deepEqual(extractMedicationLines([], 1000, 1000, 'glaucoma', text), [
    { name: 'TIMOLOL', quantity: 1, category: 'glaucoma' },
    { name: 'LATANOPROSTA', quantity: 1, category: 'glaucoma' },
  ]);
});

test('corrects one-character OCR errors in the four target medicine names', () => {
  const text = [
    '0604740018 IIMOLOL 5 MG/ML SOL OFT (FR) 5 ML GRUPO 2 H40.1 2618120 NAO 30/04/2028 1',
    '0604650027 ATANOPROSTA 0,05 MG/ML SOL OFT (FR) 2,5 ML H40.1 5N6483.1 NAO 30/06/2028 1',
  ].join('\n');
  assert.deepEqual(extractMedicationLines([], 1000, 1000, 'glaucoma', text), [
    { name: 'TIMOLOL', quantity: 1, category: 'glaucoma', procedureCode: '0604740018', codeValidated: true },
    { name: 'LATANOPROSTA', quantity: 1, category: 'glaucoma', procedureCode: '0604650027', codeValidated: true },
  ]);
});

test('maps official procedure codes when the medicine name OCR is damaged', () => {
  const text = [
    '0604740018 IIMOLOL 5 MG/ML SOL OFT H40.1 2618120 NAO 30/04/2028 1',
    '0604650027 ATANOPROSTA 0,05 MG/ML SOL OFT H40.1 5N6483.1 NAO 30/06/2028 1',
    '0604670010 BRIMONIDINA 2 MG/ML SOL OFT H40.1 9876543 NAO 30/06/2028 1',
    '0604650035 TRAVOPROSTA 0,04 MG/ML SOL OFT H40.1 9876543 NAO 30/06/2028 1',
  ].join('\n');
  assert.deepEqual(extractMedicationLines([], 1000, 1000, 'glaucoma', text), [
    { name: 'TIMOLOL', quantity: 1, category: 'glaucoma', procedureCode: '0604740018', codeValidated: true },
    { name: 'LATANOPROSTA', quantity: 1, category: 'glaucoma', procedureCode: '0604650027', codeValidated: true },
    { name: 'BRIMONIDINA', quantity: 1, category: 'glaucoma', procedureCode: '0604670010', codeValidated: true },
    { name: 'TRAVOPROSTA', quantity: 1, category: 'glaucoma', procedureCode: '0604650035', codeValidated: true },
  ]);
});

test('flags a known procedure code whose medication name conflicts with the catalog', () => {
  const text = '0604740018 LATANOPROSTA 5 MG/ML H40.1 1234567 NAO 30/04/2028 1';
  const rows = extractMedicationLines([], 1000, 1000, 'glaucoma', text);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].procedureCode, '0604740018');
  assert.equal(rows[0].codeValidated, false);
});

test('does not total OCR garbage from a glaucoma table', () => {
  const word = (text: string, x: number, y: number, width = 35) => ({ text, confidence: 95, bbox: { x0: x, x1: x + width, y0: y, y1: y + 12 } });
  const blocks = [{ paragraphs: [{ lines: [
    { words: [word('Medicamento', 180, 300, 90), word('CID', 610, 300), word('Qtde', 850, 300, 40), word('Dispensada', 895, 300, 85)] },
    { words: [word('RANDOMXYZ', 180, 350, 90), word('H40.1', 610, 350), word('1', 930, 350, 10)] },
  ] }] }];
  assert.deepEqual(extractMedicationLines(blocks, 1000, 1000, 'geral', 'H40.1'), []);
});

test('separates known glaucoma medicines from general medicines in a combined report', () => {
  const word = (text: string, x: number, y: number, width = 35) => ({ text, confidence: 95, bbox: { x0: x, x1: x + width, y0: y, y1: y + 12 } });
  const blocks = [{ paragraphs: [{ lines: [
    { words: [word('Procedimento', 45, 300, 105), word('Medicamento', 285, 300, 90), word('CID', 610, 300, 28), word('Qtde', 840, 300, 40), word('Dispensada', 885, 300, 85)] },
    { words: [word('0604740018', 45, 350, 90), word('TIMOLOL', 165, 350, 65), word('5', 235, 350, 10), word('MG/ML', 250, 350, 45), word('SOL', 300, 350), word('1', 930, 350, 10)] },
    { words: [word('0999999999', 45, 390, 90), word('MEDICAMENTO', 165, 390, 85), word('GERAL', 255, 390, 45), word('1', 930, 390, 10)] },
  ] }] }];
  const rows = extractMedicationLines(blocks, 1000, 1000, 'nao_classificada');
  assert.deepEqual(rows.map((row) => row.category), ['glaucoma', 'geral']);
  assert.deepEqual(rows.map((row) => row.codeValidated), [true, false]);
  assert.deepEqual(rows.map((row) => row.procedureCode), ['0604740018', '0999999999']);
});

test('finds a table crop from its OCR header position', () => {
  const word = (text: string, x: number, y: number, width = 35) => ({ text, confidence: 95, bbox: { x0: x, x1: x + width, y0: y, y1: y + 12 } });
  const blocks = [{ paragraphs: [{ lines: [
    { words: [word('Procedimento', 45, 420, 105), word('Medicamento', 285, 420, 90), word('CID', 610, 420, 28), word('Qtde', 840, 420, 40), word('Dispensada', 885, 420, 85)] },
  ] }] }];
  const region = findMedicationTableRegion(blocks, 1000);
  assert.ok(region);
  assert.ok(region.y < 420);
  assert.ok(region.y + region.height > 420);
});

test('keeps processing a batch after an individual invalid PDF', async () => {
  const files = [
    new File(['not a PDF'], 'primeiro.pdf', { type: 'application/pdf' }),
    new File(['different bytes'], 'segundo.pdf', { type: 'application/pdf' }),
  ];
  const progress: number[] = [];
  const result = await processPdfBatch(files, 'Medicamentos em geral', (update) => progress.push(update.currentFile), async (file, _category, onPageProgress) => {
    if (file.name === 'primeiro.pdf') throw new Error('invalid PDF');
    onPageProgress(1, 1);
    return [{ page: 1, text: '', kind: 'nao_identificado', establishment: 'Estabelecimento não identificado', apacNumber: null, dispenser: null, medications: [], confidence: 'baixa', review: true, verified: false }];
  });
  assert.equal(result.pages.length, 1);
  assert.equal(result.pages[0].sourceFileName, 'segundo.pdf');
  assert.deepEqual(result.errors.map((error) => error.fileName), ['primeiro.pdf']);
  assert.deepEqual(progress, [2]);
});

test('skips identical files by hash and marks repeated APAC numbers for review', async () => {
  const files = [
    new File(['first PDF bytes'], 'first.pdf', { type: 'application/pdf' }),
    new File(['first PDF bytes'], 'same-copy.pdf', { type: 'application/pdf' }),
    new File(['other PDF bytes'], 'other.pdf', { type: 'application/pdf' }),
  ];
  const result = await processPdfBatch(files, 'Medicamentos em geral', () => undefined, async (_file, _category, _progress, bytes) => [
    { page: 1, text: '', kind: 'dispensacao', establishment: 'CEAF UNIDADE MACEIÓ', apacNumber: '1234567890123', dispenser: null, medications: [], confidence: 'alta', review: true, verified: false, sourceFileIndex: bytes?.[0] === 102 ? 0 : 2 },
  ]);
  assert.deepEqual(result.duplicateFileNames, ['same-copy.pdf']);
  assert.equal(result.pages.length, 2);
  assert.equal(result.pages[1].duplicateOf, 'first.pdf');
});

test('builds searchable PDF lines with word coordinates for table extraction', () => {
  const layout = buildPdfTextLayout([
    { str: 'Medicamento', transform: [10, 0, 0, 10, 180, 500], width: 52, height: 10 },
    { str: 'Qtde Dispensada', transform: [10, 0, 0, 10, 500, 500], width: 80, height: 10 },
    { str: '0604740018', transform: [10, 0, 0, 10, 20, 450], width: 54, height: 10 },
    { str: 'TIMOLOL 5 MG/ML', transform: [10, 0, 0, 10, 110, 450], width: 80, height: 10 },
    { str: '2', transform: [10, 0, 0, 10, 520, 450], width: 5, height: 10 },
  ], 600, 800);
  assert.match(layout.text, /MEDICAMENTO|Medicamento/);
  assert.equal(layout.blocks[0].paragraphs[0].lines.length, 2);
  assert.equal(layout.blocks[0].paragraphs[0].lines[1].words[0].bbox.x0, 20);
});

test('consolidates overall totals and keeps establishment detail separate', () => {
  const page = (establishment: 'CEAF MACRORREGIÃO MACEIÓ' | 'CEAF UNIDADE MACEIÓ', quantity: number, sourceFileIndex: number) => ({
    page: 1, text: '', kind: 'dispensacao' as const, establishment, apacNumber: `12345678901${sourceFileIndex}`, dispenser: null,
    medications: [{ name: 'TIMOLOL', quantity, category: 'geral' as const }], confidence: 'alta' as const, review: false, verified: false, sourceFileIndex,
  });
  const groups = consolidate([page('CEAF MACRORREGIÃO MACEIÓ', 15, 0), page('CEAF UNIDADE MACEIÓ', 12, 1)]);
  assert.equal(groups[0].establishment, 'CONTAGEM GERAL');
  assert.deepEqual(groups[0].items, [{ name: 'TIMOLOL', quantity: 27 }]);
  assert.deepEqual(groups.slice(1).map((group) => group.items[0].quantity), [15, 12]);
});

test('copies only dispensing pages and preserves their original dimensions', async () => {
  const original = await PDFDocument.create();
  original.addPage([400, 600]);
  original.addPage([600, 400]);
  const sourceBytes = await original.save();
  const sourceBuffer = new ArrayBuffer(sourceBytes.byteLength);
  new Uint8Array(sourceBuffer).set(sourceBytes);
  const source = new File([sourceBuffer], 'original.pdf', { type: 'application/pdf' });
  const pages = [
    { page: 1, text: '', kind: 'dispensacao' as const, establishment: 'CEAF UNIDADE MACEIÓ' as const, apacNumber: '1234567890123', dispenser: null, medications: [], confidence: 'alta' as const, review: false, verified: true, sourceFileIndex: 0 },
    { page: 2, text: '', kind: 'avaliacao' as const, establishment: 'Estabelecimento não identificado' as const, apacNumber: null, dispenser: null, medications: [], confidence: 'alta' as const, review: false, verified: true, sourceFileIndex: 0 },
  ];
  const mergedBytes = await createPrintPdf([source], pages);
  const merged = await PDFDocument.load(mergedBytes);
  assert.equal(merged.getPageCount(), 1);
  assert.deepEqual(merged.getPage(0).getSize(), { width: 400, height: 600 });
});

test('opens PDFs from ZIP locally and preserves their archive order', async () => {
  const archiveBytes = zipSync({ 'folder/one.pdf': strToU8('%PDF-one'), 'folder/two.pdf': strToU8('%PDF-two') });
  const archiveBuffer = new ArrayBuffer(archiveBytes.byteLength);
  new Uint8Array(archiveBuffer).set(archiveBytes);
  const archive = new File([archiveBuffer], 'samples.zip', { type: 'application/zip' });
  const files = await collectPdfFiles([archive]);
  assert.deepEqual(files.map((file) => file.name), ['folder/one.pdf', 'folder/two.pdf']);
  assert.equal(new TextDecoder().decode(await files[0].arrayBuffer()), '%PDF-one');
});

test('runs the real PDF.js pipeline on synthetic dispensing and evaluation PDFs without OCR', async () => {
  async function makePdf(kind: 'dispensacao' | 'avaliacao') {
    const pdf = await PDFDocument.create();
    const page = pdf.addPage([612, 792]);
    const font = await pdf.embedFont('Helvetica');
    const write = (value: string, x: number, y: number) => page.drawText(value, { x, y, size: 10, font });
    if (kind === 'avaliacao') {
      write('AVALIACAO DE SOLICITACAO', 40, 740);
      write('Documento sintetico de teste', 40, 700);
    } else {
      write('DISPENSACAO', 40, 740);
      write('CEAF UNIDADE MACEIO', 40, 710);
      write('N DA APAC: 1234567890123', 40, 680);
      write('Procedimento', 35, 420);
      write('Medicamento', 160, 420);
      write('CID', 400, 420);
      write('Qtde', 480, 420);
      write('Dispensada', 520, 420);
      write('0604740018', 35, 380);
      write('TIMOLOL 5 MG/ML', 160, 380);
      write('H40.1', 400, 380);
      write('12', 520, 380);
      write('RESPONSAVEL EXEMPLO', 40, 30);
    }
    const bytes = await pdf.save();
    const buffer = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(buffer).set(bytes);
    return new File([buffer], `${kind}.pdf`, { type: 'application/pdf' });
  }

  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { querySelectorAll: () => [] } });
  try {
    const dispensing = await processPdf(await makePdf('dispensacao'), 'Glaucoma', () => undefined);
    const evaluation = await processPdf(await makePdf('avaliacao'), 'Glaucoma', () => undefined);
    assert.equal(dispensing[0].kind, 'dispensacao');
    assert.equal(dispensing[0].establishment, 'CEAF UNIDADE MACEIÓ');
    assert.equal(dispensing[0].apacNumber, '1234567890123');
    assert.equal(dispensing[0].medications[0].quantity, 12);
    assert.equal(dispensing[0].review, false);
    assert.equal(evaluation[0].kind, 'avaliacao');
  } finally {
    if (previousDocument) Object.defineProperty(globalThis, 'document', previousDocument);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});

test('extracts an APAC number only when there is a plausible identifier', () => {
  assert.equal(extractApacNumber('Nº da APAC: 1234567890123'), '1234567890123');
  assert.equal(extractApacNumber('Número não identificado'), null);
});
