import { normalizeMedicationName, parseQuantity } from './normalize.ts';
import type { MedicationLine } from './types.ts';

interface OcrWord {
  text: string;
  confidence: number;
  bbox: { x0: number; x1: number; y0: number; y1: number };
}
interface OcrLine { words: OcrWord[]; }
interface OcrBlock { paragraphs?: Array<{ lines?: OcrLine[] }>; }

function getLines(blocks: unknown): OcrLine[] {
  if (!Array.isArray(blocks)) return [];
  return (blocks as OcrBlock[]).flatMap((block) => block.paragraphs ?? []).flatMap((paragraph) => paragraph.lines ?? []);
}

const knownMedicines = ['TIMOLOL', 'LATANOPROSTA', 'BRIMONIDINA', 'TRAVOPROSTA'] as const;
const medicineByProcedure: Record<string, typeof knownMedicines[number]> = {
  '0604740018': 'TIMOLOL',
  '0604650027': 'LATANOPROSTA',
  '0604670010': 'BRIMONIDINA',
  '0604650035': 'TRAVOPROSTA',
};

export const validatedMedicationCatalog = Object.entries(medicineByProcedure).map(([procedureCode, name]) => ({ procedureCode, name, category: 'glaucoma' as const }));

function medicationForProcedure(value: string): typeof knownMedicines[number] | undefined {
  const code = value.toUpperCase().replace(/[OQ]/g, '0').replace(/[IL]/g, '1').replace(/[^0-9]/g, '');
  return medicineByProcedure[code];
}

export function findMedicationTableRegion(blocks: unknown, height: number): { y: number; height: number } | null {
  const lines = getLines(blocks).filter((line) => line.words.length > 0).map((line) => ({
    words: line.words,
    centerY: line.words.reduce((sum, word) => sum + (word.bbox.y0 + word.bbox.y1) / 2, 0) / line.words.length,
  }));
  const token = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  for (const line of lines) {
    const headerWords = lines.filter((candidate) => Math.abs(candidate.centerY - line.centerY) <= height * 0.02).flatMap((candidate) => candidate.words);
    const headers = headerWords.map((word) => token(word.text));
    const hasMedicine = headers.some((value) => value.startsWith('MEDICAMENT'));
    const hasQuantity = headers.some((value) => /^(QTDE|QIDE|QUANTIDADE)$/.test(value));
    const hasDispensed = headers.some((value) => value.startsWith('DISPENSAD'));
    if (!hasMedicine || !hasQuantity || !hasDispensed) continue;
    const headerTop = Math.min(...headerWords.map((word) => word.bbox.y0));
    const y = Math.max(0, headerTop - height * 0.008);
    return { y, height: Math.min(height * 0.17, height - y) };
  }
  return null;
}

function extractProcedureCodeRows(blocks: unknown, width: number, height: number, category: MedicationLine['category']): MedicationLine[] {
  const lines = getLines(blocks);
  const words = lines.flatMap((line) => line.words);
  const codes = words.flatMap((word) => {
    const code = word.text.toUpperCase().replace(/[OQ]/g, '0').replace(/[IL]/g, '1').replace(/[^0-9]/g, '');
    return /^\d{10}$/.test(code) && word.bbox.x0 <= width * 0.26
      ? [{ code, medicine: medicationForProcedure(code), y: (word.bbox.y0 + word.bbox.y1) / 2 }]
      : [];
  });
  const quantities = words.flatMap((word, index) => {
    const quantity = word.bbox.x0 >= width * 0.76 ? parseQuantity(word.text) : null;
    return quantity === null ? [] : [{ index, word, quantity, y: (word.bbox.y0 + word.bbox.y1) / 2 }];
  });
  const usedQuantities = new Set<number>();
  return codes.map(({ code, medicine, y }) => {
    const candidate = quantities
      .filter((entry) => !usedQuantities.has(entry.index) && Math.abs(entry.y - y) <= height * 0.035)
      .sort((a, b) => Math.abs(a.y - y) - Math.abs(b.y - y))[0];
    if (candidate) usedQuantities.add(candidate.index);
    const medicationLine = lines
      .map((line) => ({ line, y: line.words.reduce((sum, word) => sum + (word.bbox.y0 + word.bbox.y1) / 2, 0) / Math.max(line.words.length, 1) }))
      .filter(({ line, y: lineY }) => Math.abs(lineY - y) <= height * 0.035 && line.words.some((word) => word.bbox.x0 >= width * 0.13 && word.bbox.x0 < width * 0.61))
      .sort((left, right) => Math.abs(left.y - y) - Math.abs(right.y - y))[0]?.line;
    const rowName = medicationLine
      ? canonicalMedicationName(medicationLine.words.filter((word) => word.bbox.x0 >= width * 0.13 && word.bbox.x0 < width * 0.61).sort((a, b) => a.bbox.x0 - b.bbox.x0).map((word) => word.text).join(' '))
      : '';
    const normalizedRowName = normalizeMedicationName(rowName);
    const matchedKnownName = !medicine || !normalizedRowName || normalizedRowName.includes(medicine);
    const name = medicine && matchedKnownName ? medicine : rowName;
    const rowCategory = category === 'nao_classificada'
      ? (medicine ? 'glaucoma' : 'geral')
      : category;
    return { name, quantity: candidate?.quantity ?? null, category: rowCategory, procedureCode: code, codeValidated: Boolean(medicine && matchedKnownName) };
  });
}

function medicineAlias(value: string): typeof knownMedicines[number] | undefined {
  const distance = (left: string, right: string): number => {
    if (Math.abs(left.length - right.length) > 2) return 3;
    const previous = Array.from({ length: right.length + 1 }, (_, index) => index);
    for (let i = 1; i <= left.length; i += 1) {
      let diagonal = previous[0];
      previous[0] = i;
      for (let j = 1; j <= right.length; j += 1) {
        const above = previous[j];
        previous[j] = Math.min(previous[j] + 1, previous[j - 1] + 1, diagonal + (left[i - 1] === right[j - 1] ? 0 : 1));
        diagonal = above;
      }
    }
    return previous[right.length];
  };
  return knownMedicines.find((name) => distance(value, name) <= 2);
}

function canonicalMedicationName(value: string): string {
  const normalized = normalizeMedicationName(value);
  const leadingWord = normalized.match(/\b[A-Z]{7,14}\b/)?.[0];
  return (leadingWord && medicineAlias(leadingWord)) || normalized;
}

function extractKnownMedicineRows(text: string, category: MedicationLine['category']): MedicationLine[] {
  const normalizedText = normalizeMedicationName(text);
  const procedureRows = [...normalizedText.matchAll(/\b[0-9OIL]{10}\b/g)].flatMap((match) => {
    const code = match[0].replace(/[OQ]/g, '0').replace(/[IL]/g, '1');
    const name = medicineByProcedure[code];
    if (!name) return [];
    const start = (match.index ?? 0) + match[0].length;
    const nextProcedure = [...normalizedText.slice(start).matchAll(/\b[0-9OIL]{10}\b/g)][0];
    const rowText = normalizedText.slice(start, nextProcedure ? start + (nextProcedure.index ?? 0) : undefined);
    const quantityMatch = rowText.match(/\d{2}[/.]\d{2}[/.]\d{4}\s+(\d{1,3}(?:[,.]\d+)?)/)
      ?? rowText.match(/(?:^|\s)(\d{1,3}(?:[,.]\d+)?)\s*$/);
    const quantity = quantityMatch ? parseQuantity(quantityMatch[1]) : null;
    const rowNames = [...rowText.matchAll(/\b[A-Z]{7,14}\b/g)].flatMap((token) => {
      const rowName = medicineAlias(token[0]);
      return rowName ? [rowName] : [];
    });
    const codeValidated = !rowNames.some((rowName) => rowName !== name);
    return quantity === null ? [] : [{ name, quantity, category, procedureCode: code, codeValidated }];
  });
  if (procedureRows.length) return procedureRows;

  return text.split(/\r?\n/).flatMap((line) => {
    const normalized = normalizeMedicationName(line);
    const matches = [...normalized.matchAll(/\b[A-Z]{7,14}\b/g)].flatMap((match) => {
      const name = medicineAlias(match[0]);
      return name ? [{ name, start: match.index ?? 0, end: (match.index ?? 0) + match[0].length }] : [];
    });
    return matches.flatMap((match, index) => {
      const rowText = normalized.slice(match.start, matches[index + 1]?.start ?? normalized.length);
      // Prefer the numeric cell immediately after Validade. If OCR omits
      // that column, accept a final number from the isolated table crop.
      const quantityMatch = rowText.match(/\d{2}[/.]\d{2}[/.]\d{4}\s+(\d{1,3}(?:[,.]\d+)?)/)
        ?? rowText.match(/(?:^|\s)(\d{1,3}(?:[,.]\d+)?)\s*$/);
      const quantity = quantityMatch ? parseQuantity(quantityMatch[1]) : null;
      return quantity === null ? [] : [{ name: match.name, quantity, category }];
    });
  });
}

export function extractMedicationLines(blocks: unknown, width: number, height: number, category: MedicationLine['category'], recognizedText = ''): MedicationLine[] {
  const isGlaucomaApac = /\bH40[.,]?1\b/i.test(recognizedText);
  const keepRecognizedRows = (rows: MedicationLine[]) => {
    const scopedRows = isGlaucomaApac
      ? rows.filter((row) => knownMedicines.includes(row.name as typeof knownMedicines[number]) || row.codeValidated === false).map((row) => ({ ...row, category: 'glaucoma' as const }))
      : rows;
    const normalizedRows = category === 'nao_classificada'
      ? scopedRows.map((row): MedicationLine => ({ ...row, category: knownMedicines.includes(row.name as typeof knownMedicines[number]) ? 'glaucoma' : 'geral' }))
      : scopedRows;
    return normalizedRows.filter((row, index, all) => all.findIndex((candidate) => candidate.name === row.name && candidate.quantity === row.quantity && candidate.category === row.category) === index);
  };
  const codeRows = extractProcedureCodeRows(blocks, width, height, category);
  const textRows = extractKnownMedicineRows(recognizedText, category);
  const knownRows = [...codeRows, ...textRows].filter((row, index, all) => all.findIndex((candidate) => candidate.name === row.name && candidate.quantity === row.quantity) === index);
  if (codeRows.length && category !== 'nao_classificada') return keepRecognizedRows([...codeRows, ...knownRows]);
  if (knownRows.length && category !== 'nao_classificada') return keepRecognizedRows(knownRows);
  const ocrLines = getLines(blocks).filter((line) => line.words.length > 0).map((line) => ({
    words: line.words,
    centerY: line.words.reduce((sum, word) => sum + (word.bbox.y0 + word.bbox.y1) / 2, 0) / line.words.length,
  }));
  const token = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  let header: { centerY: number; medicationLeft: number; medicationRight: number; quantityLeft: number; quantityRight: number } | undefined;

  for (const line of ocrLines) {
    const words = ocrLines.filter((candidate) => Math.abs(candidate.centerY - line.centerY) <= height * 0.012).flatMap((candidate) => candidate.words);
    const tagged = words.map((word) => ({ word, text: token(word.text) }));
    const medication = tagged.find(({ text }) => text.startsWith('MEDICAMENT'))?.word;
    const quantityWords = tagged.filter(({ text }) => /^(QTDE|QIDE|QUANTIDADE|DISPENSAD)/.test(text)).map(({ word }) => word);
    const hasQuantityHeader = quantityWords.some(({ text }) => /^(QTDE|QIDE|QUANTIDADE)/.test(token(text)));
    const hasDispensedHeader = quantityWords.some(({ text }) => /^DISPENSAD/.test(token(text)));
    if (!medication || !hasQuantityHeader || !hasDispensedHeader || quantityWords.length === 0) continue;
    const procedure = tagged.find(({ text }) => text.startsWith('PROCEDIMENT'))?.word;
    const cid = tagged.find(({ text }) => text === 'CID')?.word;
    const nextHeader = tagged.filter(({ word, text }) => word.bbox.x0 > medication.bbox.x0 && !/^(QTDE|QIDE|QUANTIDADE|DISPENSAD)/.test(text)).sort((a, b) => a.word.bbox.x0 - b.word.bbox.x0)[0]?.word;
    header = {
      centerY: line.centerY,
      medicationLeft: procedure && procedure.bbox.x1 < medication.bbox.x0 ? procedure.bbox.x1 : medication.bbox.x0 - width * 0.02,
      medicationRight: cid?.bbox.x0 ?? nextHeader?.bbox.x0 ?? Math.min(...quantityWords.map((word) => word.bbox.x0)),
      quantityLeft: Math.max(0, Math.min(...quantityWords.map((word) => word.bbox.x0)) - width * 0.02),
      quantityRight: Math.min(width, Math.max(...quantityWords.map((word) => word.bbox.x1)) + width * 0.02),
    };
    break;
  }
  if (!header || header.medicationRight <= header.medicationLeft) {
    // Some scanned APAC pages omit or fragment header words in OCR. These
    // forms keep the medicine body column between Procedimento and CID, with
    // the dispensed count at the far right of the same row.
    const medicineBandLeft = width * 0.13;
    const medicineBandRight = width * 0.61;
    const quantityBandLeft = width * 0.78;
    const quantityRows = ocrLines.flatMap((line) => line.words.flatMap((word) => {
      const centerY = (word.bbox.y0 + word.bbox.y1) / 2;
      const quantity = word.bbox.x0 >= quantityBandLeft && centerY > height * 0.45 ? parseQuantity(word.text) : null;
      return quantity !== null ? [{ centerY, quantity }] : [];
    })).sort((a, b) => a.centerY - b.centerY).filter((row, index, all) => index === 0 || Math.abs(row.centerY - all[index - 1].centerY) > height * 0.008);
    const fallbackRows = quantityRows.flatMap(({ centerY, quantity }) => {
      const nearest = ocrLines
        .map((line) => ({ line, distance: Math.abs(line.centerY - centerY) }))
        .filter(({ line, distance }) => distance <= height * 0.025 && line.words.some((word) => word.bbox.x0 >= medicineBandLeft && word.bbox.x0 < medicineBandRight))
        .sort((a, b) => a.distance - b.distance)[0]?.line;
      if (!nearest) return [];
      const words = nearest.words.filter((word) => word.bbox.x0 >= medicineBandLeft && word.bbox.x0 < medicineBandRight).sort((a, b) => a.bbox.x0 - b.bbox.x0);
      const name = canonicalMedicationName(words.map((word) => word.text).join(' '));
      if (name.length < 3 || /^\d/.test(name) || /^(OBSERVACAO|AUTORIZACAO|PROCEDIMENTO)$/.test(name)) return [];
      return [{ name, quantity, category }];
    });
    return keepRecognizedRows([...knownRows, ...fallbackRows]);
  }

  const lines = ocrLines.flatMap((line) => {
    if (line.centerY <= header.centerY + height * 0.004) return [];
    const medicationWords = line.words.filter((word) => word.bbox.x0 >= header.medicationLeft && word.bbox.x0 < header.medicationRight);
    if (!medicationWords.length) return [];
    const lineText = medicationWords.map((word) => token(word.text)).join(' ');
    if (/^(OBSERVACAO|AUTORIZACAO)/.test(lineText)) return [];
    return [{ centerY: line.centerY, words: medicationWords }];
  });
  const quantityRows = ocrLines.flatMap((line) => line.words.flatMap((word) => {
    const centerY = (word.bbox.y0 + word.bbox.y1) / 2;
    const quantity = word.bbox.x0 >= header.quantityLeft && word.bbox.x0 <= header.quantityRight && centerY > header.centerY ? parseQuantity(word.text) : null;
    return quantity !== null ? [{ centerY, quantity }] : [];
  })).sort((a, b) => a.centerY - b.centerY).filter((row, index, all) => index === 0 || Math.abs(row.centerY - all[index - 1].centerY) > height * 0.008);

  const results: MedicationLine[] = [];
  const assignedLines = new Set<number>();
  for (const quantityRow of quantityRows) {
    const nearbyLines = lines
      .map((line, index) => ({ ...line, index, distance: Math.abs(line.centerY - quantityRow.centerY) / height }))
      .filter((line) => line.distance <= 0.035 && !quantityRows.some((other) => other !== quantityRow && Math.abs(line.centerY - other.centerY) < Math.abs(line.centerY - quantityRow.centerY)));
    const words = nearbyLines.flatMap((line) => {
      assignedLines.add(line.index);
      return line.words;
    }).sort((a, b) => a.bbox.y0 - b.bbox.y0 || a.bbox.x0 - b.bbox.x0);
    const name = canonicalMedicationName(words.map((word) => word.text).join(' '));
    if (name.length < 3 || /^(MEDICAMENTO|PROCEDIMENTO|OBSERVACAO|MEDICAMENTOS)$/.test(name)) continue;
    results.push({ name, quantity: quantityRow.quantity, category });
  }

  // Keep a detected medicine row visible as pending when OCR misses its quantity.
  lines.forEach((line, index) => {
    if (assignedLines.has(index)) return;
    const name = canonicalMedicationName(line.words.sort((a, b) => a.bbox.x0 - b.bbox.x0).map((word) => word.text).join(' '));
    if (name.length >= 3 && !/^(MEDICAMENTO|PROCEDIMENTO|OBSERVACAO|MEDICAMENTOS)$/.test(name)) {
      results.push({ name, quantity: null, category });
    }
  });
  return keepRecognizedRows([...knownRows, ...results]);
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
