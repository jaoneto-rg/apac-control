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

test('extracts only a medication row quantity in the right-side table column', () => {
  const blocks = [{ paragraphs: [{ lines: [{ words: [
    { text: 'TIMOLOL', confidence: 93, bbox: { x0: 180, x1: 260, y0: 360, y1: 380 } },
    { text: '5', confidence: 94, bbox: { x0: 270, x1: 280, y0: 360, y1: 380 } },
    { text: 'MG/ML', confidence: 92, bbox: { x0: 290, x1: 350, y0: 360, y1: 380 } },
    { text: '1', confidence: 88, bbox: { x0: 850, x1: 860, y0: 362, y1: 382 } },
  ] }] }] }];
  assert.deepEqual(extractMedicationLines(blocks, 1000, 1000, 'glaucoma'), [{ name: 'TIMOLOL', quantity: 1, category: 'glaucoma' }]);
});

test('extracts an APAC number only when there is a plausible identifier', () => {
  assert.equal(extractApacNumber('Nº da APAC: 1234567890123'), '1234567890123');
  assert.equal(extractApacNumber('Número não identificado'), null);
});
