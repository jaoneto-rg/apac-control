import type { DocumentKind, Establishment } from './types.ts';

function clean(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ');
}

function editDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const above = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return row[b.length];
}

function hasFuzzyToken(value: string, target: string, tolerance = 2): boolean {
  return value.split(' ').some((token) => token.length >= target.length - tolerance && token.length <= target.length + tolerance && editDistance(token, target) <= tolerance);
}

export function classifyDocument(text: string): DocumentKind {
  const value = clean(text);
  if (hasFuzzyToken(value, 'INDEFERIMENTO', 2) || hasFuzzyToken(value, 'INDEFERIDO', 2)) return 'indeferimento';
  if (hasFuzzyToken(value, 'AVALIACAO', 1)) return 'avaliacao';
  if (value.includes('OUTRO PROCESSO') || value.includes('PROCESSO ADMINISTRATIVO')) return 'outro_processo';
  const title = hasFuzzyToken(value, 'DISPENSACAO', 2);
  const structure = hasFuzzyToken(value, 'MEDICAMENTO', 2) &&
    (hasFuzzyToken(value, 'QTDE', 1) || hasFuzzyToken(value, 'DISPENSADA', 2)) &&
    (hasFuzzyToken(value, 'APAC', 1) || hasFuzzyToken(value, 'ESTABELECIMENTO', 2));
  return title && structure ? 'dispensacao' : 'nao_identificado';
}

export function extractEstablishment(text: string): Establishment {
  const value = clean(text);
  const candidates: Array<{ name: Establishment; tokens: string[] }> = [
    { name: 'CEAF MACRORREGIÃO MACEIÓ', tokens: ['CEAF', 'MACRORREGIAO', 'MACEIO'] },
    { name: 'CEAF UNIDADE MACEIÓ', tokens: ['CEAF', 'UNIDADE', 'MACEIO'] },
  ];
  const hits = candidates.filter(({ tokens }) => tokens.every((token) => value.includes(token)));
  return hits.length === 1 ? hits[0].name : 'Estabelecimento não identificado';
}
