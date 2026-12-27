'use client';

import { useMemo, useState } from 'react';
import { processPdf } from '@/lib/apac/process-pdf';
import { downloadExcelReport, downloadPdfReport } from '@/lib/apac/reports';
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
  const [exporting, setExporting] = useState(false);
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
    setWorking(true); setError(''); setProgress({ done: 0, total: pageCount ?? 0 });
    try { setResults(await processPdf(file, category, (done, total) => setProgress({ done, total }))); }
    catch { setError('O processamento foi interrompido. Tente novamente com o arquivo ou páginas divididas em lotes menores.'); }
    finally { setWorking(false); }
  }

  const summary = useMemo(() => ({
    valid: results.filter((r) => r.kind === 'dispensacao').length,
    evaluations: results.filter((r) => r.kind === 'avaliacao').length,
    denied: results.filter((r) => r.kind === 'indeferimento').length,
    unknown: results.filter((r) => r.kind === 'nao_identificado').length,
    establishments: new Set(results.filter((r) => r.kind === 'dispensacao' && r.establishment !== 'Estabelecimento não identificado').map((r) => r.establishment)).size,
    dispensers: new Set(results.filter((r) => r.kind === 'dispensacao' && r.dispenser).map((r) => r.dispenser)).size,
  }), [results]);

  const canExport = results.some((r) => r.kind === 'dispensacao') && results.every((r) => {
    if (r.kind === 'nao_identificado') return false;
    if (r.kind !== 'dispensacao') return true;
    return r.verified && r.establishment !== 'Estabelecimento não identificado' && Boolean(r.dispenser?.trim()) && r.medications.length > 0 && r.medications.every((medication) => medication.name.trim() && medication.quantity !== null && medication.category !== 'nao_classificada');
  });

  function updateKind(index: number, kind: DocumentKind) {
    setResults((old) => old.map((r, i) => i === index ? { ...r, kind, verified: false, review: kind === 'nao_identificado' || r.confidence === 'baixa' } : r));
  }

  function updatePage(index: number, patch: Partial<PageResult>) {
    setResults((old) => old.map((r, i) => i === index ? { ...r, ...patch, verified: patch.verified ?? false, review: patch.review ?? r.review } : r));
  }

  function updateMedication(pageIndex: number, medicationIndex: number, patch: Partial<PageResult['medications'][number]>) {
    setResults((old) => old.map((page, i) => i === pageIndex ? {
      ...page,
      verified: false,
      medications: page.medications.map((medication, j) => j === medicationIndex ? { ...medication, ...patch } : medication),
      review: page.medications.some((medication, j) => j === medicationIndex ? (patch.quantity ?? medication.quantity) === null : medication.quantity === null),
    } : page));
  }

  async function exportFiles() {
    setExporting(true);
    const metadata = { municipality, month, year, category };
    try {
      await downloadPdfReport(metadata, results);
      await downloadExcelReport(metadata, results);
    } catch {
      setError('Não foi possível gerar os arquivos. Tente novamente.');
    } finally { setExporting(false); }
  }

  return <main className="shell">
    <header className="topbar"><div className="brand-mark">A</div><div><div className="brand">APAC Control</div><div className="subtitle">Conferência de dispensações</div></div><span className="local-badge"><i /> Processamento local</span></header>
    <section className="intro"><p className="eyebrow">CONTROLE DE DISPENSAÇÃO</p><h1>Relatório de medicamentos</h1><p>Informe o período, carregue o PDF e confira cada página antes de fechar os totais.</p></section>
    <section className="panel form-panel"><div className="section-heading"><div><h2>Dados do relatório</h2><p>Identifique o período e o destino deste controle.</p></div><span className="step">01 / 03</span></div>
      <div className="fields"><label>Município<input value={municipality} onChange={(e) => setMunicipality(e.target.value)} placeholder="Ex.: Maceió" /></label>
        <label>Mês de referência<select value={month} onChange={(e) => setMonth(e.target.value)}><option value="">Selecione o mês</option>{['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'].map((m) => <option key={m}>{m}</option>)}</select></label>
        <label>Ano<input inputMode="numeric" value={year} onChange={(e) => setYear(e.target.value)} /></label>
        <label>Categoria<select value={category} onChange={(e) => setCategory(e.target.value)}><option>Glaucoma</option><option>Medicamentos em geral</option><option>Glaucoma + medicamentos em geral</option></select></label></div>
      <div className="upload-wrap"><label className="upload" htmlFor="pdf"><div className="upload-icon">↑</div><div><strong>{file ? file.name : 'Escolha o PDF digitalizado'}</strong><span>{file ? `${(file.size / 1024 / 1024).toFixed(2)} MB${pageCount ? ` · ${pageCount} páginas` : ''}` : 'ou arraste o arquivo para esta área · somente PDF'}</span></div><span className="browse">Selecionar arquivo</span></label><input id="pdf" type="file" accept="application/pdf,.pdf" onChange={(e) => void selectFile(e.target.files?.[0] ?? null)} /></div>
      {error && <div className="error" role="alert">{error}</div>}
      <div className="actions"><span className="privacy">▣ Seus documentos permanecem nesta sessão.</span><button className="primary" disabled={!file || working || !municipality || !month || year.length !== 4} onClick={() => void start()}>{working ? 'Processando páginas…' : 'Iniciar conferência'} <span>→</span></button></div>
    </section>
    {working && <section className="panel progress-panel"><div className="section-heading"><div><h2>Lendo páginas do documento</h2><p>O reconhecimento acontece no seu navegador.</p></div><strong>{progress.done} de {progress.total}</strong></div><div className="progress-track"><div style={{ width: `${progress.total ? progress.done / progress.total * 100 : 0}%` }} /></div><p className="muted">As imagens temporárias são descartadas conforme cada página termina.</p></section>}
    {!!results.length && <section className="panel results-panel"><div className="section-heading"><div><h2>Conferência do documento</h2><p>Revise cada classificação, medicamento e quantidade antes de fechar o relatório.</p></div><span className="step">02 / 03</span></div><div className="metrics"><Metric label="Páginas" value={results.length}/><Metric label="Dispensações" value={summary.valid}/><Metric label="Avaliações ignoradas" value={summary.evaluations}/><Metric label="Indeferimentos ignorados" value={summary.denied}/><Metric label="Páginas para revisar" value={summary.unknown}/></div><div className="submetrics">Estabelecimentos identificados: <strong>{summary.establishments}</strong><span>·</span> Responsáveis identificados: <strong>{summary.dispensers}</strong></div><div className="review-list">{results.map((r, i) => <article className="review-row review-card" key={r.page}><div className="review-top"><div className="page-tag">Pág. {r.page}</div><div className="row-info"><strong>{labels[r.kind]}{r.apacNumber ? ` · APAC ${r.apacNumber}` : ''}</strong><small>{r.confidence === 'baixa' ? 'Leitura com baixa confiança' : r.kind === 'dispensacao' ? 'Conferir dados extraídos' : 'Documento fora da contagem'}</small></div><select value={r.kind} onChange={(e) => updateKind(i, e.target.value as DocumentKind)} aria-label={`Classificação da página ${r.page}`}>{Object.entries(labels).map(([key, value]) => <option value={key} key={key}>{value}</option>)}</select>{r.review && <span className="review-pill">Conferir</span>}</div>{r.kind === 'dispensacao' && <div className="page-fields"><label>Estabelecimento<select value={r.establishment} onChange={(e) => updatePage(i, { establishment: e.target.value as PageResult['establishment'] })}><option>CEAF MACRORREGIÃO MACEIÓ</option><option>CEAF UNIDADE MACEIÓ</option><option>Estabelecimento não identificado</option></select></label><label>Responsável pela dispensação<input value={r.dispenser ?? ''} placeholder="Responsável não identificado" onChange={(e) => updatePage(i, { dispenser: e.target.value || null })}/></label><label>Número da APAC<input value={r.apacNumber ?? ''} placeholder="Não identificado" onChange={(e) => updatePage(i, { apacNumber: e.target.value || null })}/></label><label className="verified-check"><input type="checkbox" checked={r.verified} onChange={(e) => updatePage(i, { verified: e.target.checked })}/> Conferi esta página</label></div>}{r.kind === 'dispensacao' && <div className="medication-list">{r.medications.map((medication, j) => <div className="medication-edit" key={`${r.page}-${j}`}><label>Medicamento<input value={medication.name} onChange={(e) => updateMedication(i, j, { name: e.target.value })}/></label><label>Qtde dispensada<input type="number" min="0" step="any" value={medication.quantity ?? ''} placeholder="Revisar" onChange={(e) => updateMedication(i, j, { quantity: e.target.value === '' ? null : Number(e.target.value) })}/></label><label>Categoria<select value={medication.category} onChange={(e) => updateMedication(i, j, { category: e.target.value as PageResult['medications'][number]['category'] })}><option value="glaucoma">Glaucoma</option><option value="geral">Medicamentos em geral</option><option value="nao_classificada">Não classificada</option></select></label></div>)}{!r.medications.length && <p className="row-empty">Nenhum medicamento foi lido com segurança nesta página. Adicione ou corrija os itens antes de gerar o relatório.</p>}<button type="button" className="add-med" onClick={() => updatePage(i, { medications: [...r.medications, { name: '', quantity: null, category: 'nao_classificada' }], review: true })}>+ Adicionar medicamento</button></div>}</article>)}</div><p className="notice">Os números incertos ficam em branco e não entram nos totais. Classifique páginas não identificadas, preencha medicamento e quantidade e marque todas as dispensações como conferidas.</p><div className="export-bar"><span>A exportação libera depois que todas as dispensações estiverem conferidas.</span><button className="primary" disabled={exporting || !canExport} onClick={() => void exportFiles()}>{exporting ? 'Gerando arquivos…' : 'Baixar PDF e Excel'} <span>↓</span></button></div></section>}
    <footer>APAC Control <span>·</span> Os dados processados são mantidos apenas na memória desta sessão.</footer>
  </main>;
}

function Metric({ label, value }: { label: string; value: number }) { return <div className="metric"><span>{label}</span><strong>{value}</strong></div>; }
