import { normalizeMedicationName, parseQuantity } from './normalize.ts';
import type { MedicationLine } from './types.ts';

interface OcrWord {
  text: string;
  confidence: number;
  bbox: { x0: number; x1: number; y0: number; y1: number };
}
interface OcrLine { words: OcrWord[]; }
interface OcrBlock { paragraphs?: Array<{ lines?: OcrLine[] }>; }

const NON_NAME_TOKENS = new Set(['SOL', 'SOLUCAO', 'OFT', 'FR', 'ML', 'MG', 'MCG', 'GRUPO', 'GR', 'COMPRIMIDO', 'CAPSULA']);

function getLines(blocks: unknown): OcrLine[] {
  if (!Array.isArray(blocks)) return [];
  return (blocks as OcrBlock[]).flatMap((block) => block.paragraphs ?? []).flatMap((paragraph) => paragraph.lines ?? []);
}

function medicationName(words: OcrWord[], width: number): string {
  const fieldWords = words.filter((word) => word.bbox.x0 / width >= 0.15 && word.bbox.x0 / width <= 0.53).map((word) => word.text);
  const tokens: string[] = [];
  for (const word of fieldWords) {
    for (const token of word.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').match(/[A-Z0-9]+/g) ?? []) {
      if (/\d/.test(token) || NON_NAME_TOKENS.has(token)) return tokens.join(' ');
      tokens.push(token);
    }
  }
  return tokens.join(' ');
}

export function extractMedicationLines(blocks: unknown, width: number, height: number, category: MedicationLine['category']): MedicationLine[] {
  const results: MedicationLine[] = [];
  for (const line of getLines(blocks)) {
    if (!line.words.length) continue;
    const centerY = line.words.reduce((sum, word) => sum + (word.bbox.y0 + word.bbox.y1) / 2, 0) / line.words.length;
    const yRatio = centerY / height;
    if (yRatio < 0.33 || yRatio > 0.44) continue;
    const name = medicationName(line.words, width);
    if (name.length < 3 || /^(MEDICAMENTO|PROCEDIMENTO|OBSERVACAO|MEDICAMENTOS)$/.test(name)) continue;
    const quantityWord = line.words.find((word) => word.bbox.x0 / width >= 0.82 && word.bbox.x0 / width <= 0.97);
    const quantity = quantityWord ? parseQuantity(quantityWord.text) : null;
    const normalized = normalizeMedicationName(name);
    if (!normalized) continue;
    results.push({ name: normalized, quantity, category });
  }
  return results;
}

export function extractApacNumber(text: string): string | null {
  const value = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').toUpperCase();
  const match = value.match(/(?:N\s*[Oº°]?\s*DA\s*APAC|APAC)\s*[:\s-]*([0-9][0-9\s.-]{8,18})/);
  const digits = match?.[1].replace(/\D/g, '');
  return digits && digits.length >= 10 && digits.length <= 14 ? digits : null;
}

export function extractDispenser(blocks: unknown, height: number): string | null {
  const candidates = getLines(blocks)
    .filter((line) => line.words.length >= 2)
    .map((line) => {
      const words = line.words;
      const y = words.reduce((sum, word) => sum + (word.bbox.y0 + word.bbox.y1) / 2, 0) / words.length / height;
      const name = words.map((word) => word.text).join(' ').replace(/[^A-Za-zÀ-ÿ ]/g, ' ').replace(/\s+/g, ' ').trim();
      const confidence = words.reduce((sum, word) => sum + word.confidence, 0) / words.length;
      return { name, y, confidence };
    })
    .filter(({ name, y, confidence }) => y >= 0.91 && y <= 0.985 && confidence >= 35 && name.split(' ').filter((part) => part.length > 1).length >= 2)
    .sort((a, b) => b.y - a.y);
  return candidates[0]?.name.toLocaleUpperCase('pt-BR') ?? null;
}
