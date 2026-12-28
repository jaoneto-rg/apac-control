import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyDocument, extractEstablishment } from './classifier.ts';
import { normalizeMedicationName, parseQuantity } from './normalize.ts';
import { extractApacNumber, extractMedicationLines } from './extractors.ts';

test('classifies only pages with dispensing title and quantity column', () => {
  assert.equal(classifyDocument('Dispensação\nQtde Dispensada\nMedicamento\nEstabelecimento\nN da APAC'), 'dispensacao');
  assert.equal(classifyDocument('DISPENSAGA\nMEDICAMENTO\nQIDE DISPENSADA\nN DA APAC'), 'dispensacao');
  assert.equal(classifyDocument('Avaliação\nQtde Dispensada'), 'avaliacao');
  assert.equal(classifyDocument('Dispensação'), 'nao_identificado');
  assert.equal(classifyDocument('Indeferimento'), 'indeferimento');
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
    { words: [word('0604670010', 45, 350, 90), word('TIMOLOL', 165, 350, 65), word('5', 235, 350, 10), word('MG/ML', 250, 350, 45), word('SOL', 300, 350), word('OFT', 340, 350), word('(FR)', 380, 350), word('5', 420, 350, 10), word('ML', 435, 350), word('GRUPO', 470, 350, 52), word('2', 530, 350, 10), word('H40.1', 610, 350, 35), word('1', 930, 350, 10)] },
    { words: [word('0604650027', 45, 390, 90), word('LATANOPROSTA', 165, 390, 110), word('0,05', 280, 390, 35), word('MG/ML', 320, 390, 45), word('SOL', 370, 390), word('OFT', 410, 390), word('(FR)', 450, 390), word('2,5', 490, 390, 25), word('ML', 520, 390), word('GRUPO', 555, 390, 40), word('1', 600, 390, 10), word('H40.1', 610, 390, 35), word('1', 930, 390, 10)] },
  ] }] }];
  assert.deepEqual(extractMedicationLines(blocks, 1000, 1000, 'glaucoma'), [
    { name: 'TIMOLOL', quantity: 1, category: 'glaucoma' },
    { name: 'LATANOPROSTA', quantity: 1, category: 'glaucoma' },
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
    { name: 'TIMOLOL', quantity: 1, category: 'glaucoma' },
    { name: 'LATANOPROSTA', quantity: 1, category: 'glaucoma' },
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
    { name: 'TIMOLOL', quantity: 1, category: 'glaucoma' },
    { name: 'LATANOPROSTA', quantity: 1, category: 'glaucoma' },
    { name: 'BRIMONIDINA', quantity: 1, category: 'glaucoma' },
    { name: 'TRAVOPROSTA', quantity: 1, category: 'glaucoma' },
  ]);
});

test('does not total OCR garbage from a glaucoma table', () => {
  const word = (text: string, x: number, y: number, width = 35) => ({ text, confidence: 95, bbox: { x0: x, x1: x + width, y0: y, y1: y + 12 } });
  const blocks = [{ paragraphs: [{ lines: [
    { words: [word('Medicamento', 180, 300, 90), word('CID', 610, 300), word('Qtde', 850, 300, 40), word('Dispensada', 895, 300, 85)] },
    { words: [word('RANDOMXYZ', 180, 350, 90), word('H40.1', 610, 350), word('1', 930, 350, 10)] },
  ] }] }];
  assert.deepEqual(extractMedicationLines(blocks, 1000, 1000, 'geral', 'H40.1'), []);
});

test('extracts an APAC number only when there is a plausible identifier', () => {
  assert.equal(extractApacNumber('Nº da APAC: 1234567890123'), '1234567890123');
  assert.equal(extractApacNumber('Número não identificado'), null);
});
