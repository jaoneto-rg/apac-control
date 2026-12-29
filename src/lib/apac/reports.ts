import type { PageResult } from './types';

export interface ReportMetadata {
  municipality: string;
  month: string;
  year: string;
  category: string;
}

const categoryLabel = { glaucoma: 'Glaucoma', geral: 'Medicamentos em geral', nao_classificada: 'Categoria não classificada' } as const;

export function consolidate(pages: PageResult[]) {
  const groups = new Map<string, { establishment: string; category: string; apacs: Set<string>; dispensers: Set<string>; totals: Map<string, number> }>();
  for (const page of pages) {
    if (page.kind !== 'dispensacao' || page.duplicateOf) continue;
    for (const medication of page.medications) {
      const category = categoryLabel[medication.category];
      const apacKey = page.apacNumber ?? `${page.sourceFileIndex ?? 0}:${page.page}`;
      for (const establishment of ['CONTAGEM GERAL', page.establishment]) {
        const key = `${establishment}|${category}`;
        const group = groups.get(key) ?? { establishment, category, apacs: new Set<string>(), dispensers: new Set<string>(), totals: new Map<string, number>() };
        group.apacs.add(apacKey);
        if (page.dispenser) group.dispensers.add(page.dispenser);
        if (medication.quantity !== null) group.totals.set(medication.name, (group.totals.get(medication.name) ?? 0) + medication.quantity);
        groups.set(key, group);
      }
    }
  }
  return [...groups.values()]
    .sort((a, b) => Number(b.establishment === 'CONTAGEM GERAL') - Number(a.establishment === 'CONTAGEM GERAL') || a.category.localeCompare(b.category, 'pt-BR') || a.establishment.localeCompare(b.establishment, 'pt-BR'))
    .map((group) => ({ ...group, items: [...group.totals.entries()].map(([name, quantity]) => ({ name, quantity })).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')) }));
}

export async function downloadPdfReport(metadata: ReportMetadata, pages: PageResult[]) {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const groups = consolidate(pages);
  const pageWidth = pdf.internal.pageSize.getWidth();
  const margin = 17;
  let y = 18;
  const addHeader = () => {
    pdf.setTextColor(21, 48, 70); pdf.setFont('helvetica', 'bold'); pdf.setFontSize(10);
    pdf.text('SECRETARIA DE ESTADO DA SAÚDE', pageWidth / 2, y, { align: 'center' }); y += 5;
    pdf.setFont('helvetica', 'normal'); pdf.setFontSize(8);
    pdf.text('SUPERINTENDÊNCIA DE ATENÇÃO HOSPITALAR - SUAH', pageWidth / 2, y, { align: 'center' }); y += 4;
    pdf.text('GERÊNCIA TÉCNICA DE ASSISTÊNCIA FARMACÊUTICA - GERAF', pageWidth / 2, y, { align: 'center' }); y += 8;
    pdf.setFont('helvetica', 'bold'); pdf.setFontSize(12);
    pdf.text(`MEDICAMENTOS - ${metadata.municipality.toLocaleUpperCase('pt-BR')}`, pageWidth / 2, y, { align: 'center' }); y += 6;
    pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9);
    pdf.text(`Referência: ${metadata.month} / ${metadata.year}  |  Categoria: ${metadata.category}`, pageWidth / 2, y, { align: 'center' }); y += 10;
  };
  addHeader();
  for (const group of groups) {
    if (y > 250) { pdf.addPage(); y = 18; addHeader(); }
    pdf.setFont('helvetica', 'bold'); pdf.setFontSize(10); pdf.setTextColor(27, 72, 56);
    pdf.text(group.establishment, margin, y); y += 5;
    pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9); pdf.setTextColor(45, 56, 64);
    pdf.text(`${group.category}   ·   APACs: ${group.apacs.size}`, margin, y); y += 5;
    pdf.setFillColor(45, 112, 87); pdf.rect(margin, y, pageWidth - margin * 2, 9, 'F');
    pdf.setFont('helvetica', 'bold'); pdf.setTextColor(255, 255, 255); pdf.setFontSize(9);
    pdf.text('MEDICAMENTOS', margin + 4, y + 6); pdf.text('TOTAL', pageWidth - margin - 4, y + 6, { align: 'right' }); y += 9;
    pdf.setTextColor(37, 48, 57); pdf.setFont('helvetica', 'normal');
    for (const item of group.items) {
      if (y > 270) { pdf.addPage(); y = 18; addHeader(); }
      pdf.setDrawColor(203, 213, 219); pdf.line(margin, y + 7, pageWidth - margin, y + 7);
      pdf.text(item.name, margin + 4, y + 5); pdf.text(String(item.quantity), pageWidth - margin - 4, y + 5, { align: 'right' }); y += 8;
    }
    y += 3;
    if (group.dispensers.size) {
      pdf.setFontSize(8); pdf.setTextColor(75, 87, 96);
      const lines = pdf.splitTextToSize(`Responsável(is): ${[...group.dispensers].join(', ')}`, pageWidth - margin * 2);
      pdf.text(lines, margin, y + 2); y += lines.length * 4 + 5;
    }
  }
  if (!groups.length) {
    pdf.setFontSize(10); pdf.setTextColor(125, 75, 45);
    pdf.text('Nenhum medicamento com quantidade confirmada. Revise as páginas antes de gerar o relatório final.', margin, y);
  }
  pdf.save(`APAC-${metadata.municipality}-${metadata.month}-${metadata.year}.pdf`);
}

export async function downloadExcelReport(metadata: ReportMetadata, pages: PageResult[]) {
  const XLSX = await import('xlsx');
  const groups = consolidate(pages);
  const summary = [['SECRETARIA DE ESTADO DA SAÚDE'], ['Município', metadata.municipality], ['Referência', `${metadata.month} / ${metadata.year}`], ['Categoria', metadata.category], []];
  const rows: Array<Array<string | number>> = [];
  for (const group of groups) {
    rows.push([group.establishment], [group.category, 'APACs', group.apacs.size], ['MEDICAMENTOS', 'TOTAL']);
    for (const item of group.items) rows.push([item.name, item.quantity]);
    rows.push(['Responsáveis', [...group.dispensers].join(', ')], []);
  }
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(summary), 'Resumo');
  const sheet = XLSX.utils.aoa_to_sheet(rows.length ? rows : [['Sem quantidades confirmadas']]);
  sheet['!cols'] = [{ wch: 42 }, { wch: 20 }, { wch: 12 }];
  XLSX.utils.book_append_sheet(workbook, sheet, 'Medicamentos');
  XLSX.writeFile(workbook, `APAC-${metadata.municipality}-${metadata.month}-${metadata.year}.xlsx`);
}
