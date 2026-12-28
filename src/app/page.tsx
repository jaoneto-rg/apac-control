'use client';

import { useMemo, useState } from 'react';
import { processPdf } from '@/lib/apac/process-pdf';
import { consolidate, downloadExcelReport, downloadPdfReport } from '@/lib/apac/reports';
import type { DocumentKind, PageResult } from '@/lib/apac/types';

const labels: Record<DocumentKind, string> = {
  dispensacao: 'Dispensação', avaliacao: 'Avaliação', indeferimento: 'Indeferimento', nao_identificado: 'Não identificado',
};

export default function Home() {
  const [file, setFile] = useState<File | null>(null);
  const [pageCount, setPageCount] = useState<number | null>(null);
  const [results, setResults] = useState<PageResult[]>([]);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [working, setWorking] = useState(false);
  const [exporting, setExporting] = useState<'pdf' | 'excel' | null>(null);
  const [error, setError] = useState('');
  const [municipality, setMunicipality] = useState('');
  const [month, setMonth] = useState('');
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [category, setCategory] = useState('Medicamentos em geral');

  async function selectFile(next: File | null) {
    setError(''); setResults([]); setPageCount(null); setFile(null);
    if (!next) return;
    if (next.type !== 'application/pdf' || next.size === 0) { setError('Selecione um PDF válido e não vazio.'); return; }
    try {
      const pdfjs = await import('pdfjs-dist');
      pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
      const loadingTask = pdfjs.getDocument({ data: new Uint8Array(await next.arrayBuffer()) });
      const pdf = await loadingTask.promise;
      setPageCount(pdf.numPages); await loadingTask.destroy(); setFile(next);
    } catch { setError('Não foi possível abrir o PDF. Confira se o arquivo não está corrompido ou protegido.'); }
  }

  async function start() {
    if (!file) return;
    setWorking(true); setError(''); setResults([]); setProgress({ done: 0, total: pageCount ?? 0 });
    try { setResults(await processPdf(file, category, (done, total) => setProgress({ done, total }))); }
    catch { setError('O processamento foi interrompido. Tente novamente com o arquivo ou páginas divididas em lotes menores.'); }
    finally { setWorking(false); }
  }

  const summary = useMemo(() => ({
    dispensing: results.filter((page) => page.kind === 'dispensacao').length,
    evaluations: results.filter((page) => page.kind === 'avaliacao').length,
    denied: results.filter((page) => page.kind === 'indeferimento').length,
    unknown: results.filter((page) => page.kind === 'nao_identificado').length,
  }), [results]);
  const groups = useMemo(() => consolidate(results), [results]);
  const pendingPages = results.filter((page) => page.kind === 'nao_identificado' || (page.kind === 'dispensacao' && (
    page.medications.length === 0 || page.medications.some((medication) => !medication.name.trim() || medication.quantity === null)
  ))).length;
  const canExport = summary.dispensing > 0 && pendingPages === 0;

  async function exportFile(format: 'pdf' | 'excel') {
    setExporting(format);
    const metadata = { municipality, month, year, category };
    try {
      if (format === 'pdf') await downloadPdfReport(metadata, results);
      else await downloadExcelReport(metadata, results);
    } catch { setError('Não foi possível gerar o arquivo. Tente novamente.'); }
    finally { setExporting(null); }
  }

  return <main className="shell">
    <header className="topbar"><div className="brand-mark">A</div><div><div className="brand">APAC Control</div><div className="subtitle">Conferência de dispensações</div></div><span className="local-badge"><i /> Processamento local</span></header>
    <section className="intro"><p className="eyebrow">CONTROLE DE DISPENSAÇÃO</p><h1>Relatório de medicamentos</h1><p>Informe o período, carregue o PDF e gere os totais consolidados.</p></section>
    <section className="panel form-panel"><div className="section-heading"><div><h2>Dados do relatório</h2><p>Identifique o período e o destino deste controle.</p></div><span className="step">01 / 02</span></div>
      <div className="fields"><label>Município<input value={municipality} onChange={(event) => setMunicipality(event.target.value)} placeholder="Ex.: Maceió" /></label>
        <label>Mês de referência<select value={month} onChange={(event) => setMonth(event.target.value)}><option value="">Selecione o mês</option>{['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'].map((value) => <option key={value}>{value}</option>)}</select></label>
        <label>Ano<input inputMode="numeric" value={year} onChange={(event) => setYear(event.target.value)} /></label>
        <label>Categoria<select value={category} onChange={(event) => setCategory(event.target.value)}><option>Glaucoma</option><option>Medicamentos em geral</option><option>Glaucoma + medicamentos em geral</option></select></label></div>
      <div className="upload-wrap"><label className="upload" htmlFor="pdf"><div className="upload-icon">↑</div><div><strong>{file ? file.name : 'Escolha o PDF digitalizado'}</strong><span>{file ? `${(file.size / 1024 / 1024).toFixed(2)} MB${pageCount ? ` · ${pageCount} páginas` : ''}` : 'ou arraste o arquivo para esta área · somente PDF'}</span></div><span className="browse">Selecionar arquivo</span></label><input id="pdf" type="file" accept="application/pdf,.pdf" onChange={(event) => void selectFile(event.target.files?.[0] ?? null)} /></div>
      {error && <div className="error" role="alert">{error}</div>}
      <div className="actions"><span className="privacy">▣ Seus documentos permanecem nesta sessão.</span><button className="primary" disabled={!file || working || !municipality.trim() || !month || year.length !== 4} onClick={() => void start()}>{working ? 'Processando páginas…' : 'Ler APACs'} <span>→</span></button></div>
    </section>
    {working && <section className="panel progress-panel"><div className="section-heading"><div><h2>Lendo páginas do documento</h2><p>Os medicamentos e quantidades são capturados da tabela de dispensação.</p></div><strong>{progress.done} de {progress.total}</strong></div><div className="progress-track"><div style={{ width: `${progress.total ? progress.done / progress.total * 100 : 0}%` }} /></div><p className="muted">As imagens temporárias são descartadas conforme cada página termina.</p></section>}
    {!!results.length && <section className="panel results-panel"><div className="section-heading"><div><h2>Totais consolidados</h2><p>As quantidades lidas em cada APAC já foram somadas por medicamento.</p></div><span className="step">02 / 02</span></div>
      <div className="metrics"><Metric label="Páginas" value={results.length}/><Metric label="Dispensações" value={summary.dispensing}/><Metric label="Avaliações ignoradas" value={summary.evaluations}/><Metric label="Indeferimentos ignorados" value={summary.denied}/><Metric label="Páginas pendentes" value={pendingPages}/></div>
      {groups.length > 0 ? <div className="totals-list">{groups.map((group) => <section className="totals-group" key={`${group.establishment}-${group.category}`}><div className="totals-heading"><strong>{group.establishment}</strong><span>{group.category} · {group.apacs.size} APACs</span></div>{group.items.length > 0 ? <table><thead><tr><th>Medicamento</th><th>Total dispensado</th></tr></thead><tbody>{group.items.map((item) => <tr key={item.name}><td>{item.name}</td><td>{item.quantity}</td></tr>)}</tbody></table> : <p className="row-empty">Nenhuma quantidade foi reconhecida neste grupo.</p>}</section>)}</div> : <p className="row-empty">Nenhuma dispensação foi identificada para somar.</p>}
      {pendingPages > 0 && <p className="notice">{pendingPages} página(s) têm medicamento ou quantidade que o OCR não conseguiu ler. Esses valores não entram nos totais e a exportação fica desativada para evitar um relatório incompleto. Envie uma digitalização mais nítida para essas páginas.</p>}
      {error && <div className="error" role="alert">{error}</div>}
      <div className="export-bar"><span>{canExport ? 'Pronto para baixar o relatório de totais.' : 'A exportação será liberada quando todas as dispensações forem lidas.'}</span><div className="export-buttons"><button className="primary" disabled={!canExport || exporting !== null} onClick={() => void exportFile('pdf')}>{exporting === 'pdf' ? 'Gerando PDF…' : 'Baixar PDF'} <span>↓</span></button><button className="primary" disabled={!canExport || exporting !== null} onClick={() => void exportFile('excel')}>{exporting === 'excel' ? 'Gerando Excel…' : 'Baixar Excel'} <span>↓</span></button></div></div>
    </section>}
    <footer>APAC Control <span>·</span> Processamento local; os dados ficam apenas nesta sessão.</footer>
  </main>;
}

function Metric({ label, value }: { label: string; value: number }) { return <div className="metric"><span>{label}</span><strong>{value}</strong></div>; }
