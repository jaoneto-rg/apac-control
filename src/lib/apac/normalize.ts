export function normalizeMedicationName(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleUpperCase('pt-BR').replace(/[^A-Z0-9/,.()]+/g, ' ').trim().replace(/\s+/g, ' ').replace(/\s*\/\s*/g, '/').replace(/\s*([,.])\s*(?=\d)/g, '$1').replace(/\(\s+/g, '(').replace(/\s*\)/g, ')');
}

export function parseQuantity(value: string): number | null {
  const cleaned = value.trim().replace(/\s/g, '').replace(',', '.');
  if (!/^\d+(?:\.\d+)?$/.test(cleaned)) return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}
