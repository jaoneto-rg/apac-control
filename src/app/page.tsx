'use client';

import { useMemo, useState } from 'react';
import { collectPdfFiles } from '@/lib/apac/import-files';
import { processPdfBatch, type BatchFileError } from '@/lib/apac/process-batch';
import { downloadPrintPdf, getPrintablePages, openPrintPdf } from '@/lib/apac/print-pdf';
import { ReviewDocuments } from './review-documents';
import { consolidate, downloadExcelReport, downloadPdfReport } from '@/lib/apac/reports';
import type { PageResult } from '@/lib/apac/types';

export default function Home() {
  const [files, setFiles] = useState<File[]>([]);
  const [fileErrors, setFileErrors] = useState<BatchFileError[]>([]);
  const [duplicateFileNames, setDuplicateFileNames] = useState<string[]>([]);
  const [results, setResults] = useState<PageResult[]>([]);
  const [progress, setProgress] = useState({ file: 0, files: 0, name: '', done: 0, total: 0 });
  const [working, setWorking] = useState(false);
  const [exporting, setExporting] = useState<'pdf' | 'excel' | 'print' | 'open-print' | null>(null);
  const [error, setError] = useState('');
  const [municipality, setMunicipality] = useState('');
  const [month, setMonth] = useState('');
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [category, setCategory] = useState('Medicamentos em geral');

  async function selectFiles(selected: FileList | null) {
    setError(''); setResults([]); setFileErrors([]); setDuplicateFileNames([]); setFiles([]);
    if (!selected?.length) return;
    try {
      const imported = await collectPdfFiles([...selected]);
      setFiles(imported);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível abrir os arquivos selecionados.');
    }
  }

  async function start() {
    if (!files.length) return;
    setWorking(true); setError(''); setResults([]); setFileErrors([]); setDuplicateFileNames([]); setProgress({ file: 0, files: files.length, name: '', done: 0, total: 0 });
    try {
      const batch = await processPdfBatch(files, category, (update) => setProgress({ file: update.currentFile, files: update.totalFiles, name: update.fileName, done: update.completedPages, total: update.totalPages }));
      setResults(batch.pages); setFileErrors(batch.errors); setDuplicateFileNames(batch.duplicateFileNames);
      if (!batch.pages.length && batch.errors.length) setError('Nenhum PDF do lote pôde ser processado. Confira se os arquivos não estão corrompidos ou protegidos.');
    }
    catch { setError('O processamento foi interrompido. Tente novamente com um lote menor.'); }
    finally { setWorking(false); }
  }

  const summary = useMemo(() => {
    const validDispensingPages = results.filter((page) => page.kind === 'dispensacao' && !page.duplicateOf);
    return {
      dispensing: new Set(validDispensingPages.map((page) => page.apacNumber ?? `${page.sourceFileIndex ?? 0}:${page.page}`)).size,
      evaluations: results.filter((page) => page.kind === 'avaliacao').length,
      denied: results.filter((page) => page.kind === 'indeferimento').length,
      unknown: results.filter((page) => page.kind === 'nao_identificado').length,
      duplicatePages: results.filter((page) => Boolean(page.duplicateOf)).length,
    };
  }, [results]);
  const groups = useMemo(() => consolidate(results), [results]);
  const pendingPages = results.filter((page) => page.kind === 'nao_identificado' || (page.kind === 'dispensacao' && (
    page.medications.length === 0 || page.medications.some((medication) => !medication.name.trim() || medication.quantity === null || (medication.codeValidated !== true && !page.verified)) || (page.review && !page.verified)
  ))).length;
  const canExport = summary.dispensing > 0 && pendingPages === 0;
  const printablePages = getPrintablePages(results);

  function updatePage(index: number, update: (page: PageResult) => PageResult) {
    setResults((current) => current.map((page, pageIndex) => pageIndex === index ? update(page) : page));
  }

  async function exportFile(format: 'pdf' | 'excel') {
    setExporting(format);
    const metadata = { municipality, month, year, category };
    try {
      if (format === 'pdf') await downloadPdfReport(metadata, results);
      else await downloadExcelReport(metadata, results);
    } catch { setError('Não foi possível gerar o arquivo. Tente novamente.'); }
    finally { setExporting(null); }
  }

  async function printFile(open: boolean) {
    setExporting(open ? 'open-print' : 'print'); setError('');
    try {
      if (open) await openPrintPdf(files, results);
      else await downloadPrintPdf(files, results);
    } catch {
      setError('Não foi possível montar o PDF de impressão. Confira se os documentos de origem continuam disponíveis.');
    } finally { setExporting(null); }
  }

  return <main className="shell">
    <header className="topbar"><div className="brand-mark">A</div><div><div className="brand">APAC Control</div><div className="subtitle">Conferência de dispensações</div></div><span className="local-badge"><i /> Processamento local</span></header>
    <section className="intro"><p className="eyebrow">CONTROLE DE DISPENSAÇÃO</p><h1>Relatório de medicamentos</h1><p>Informe o período, carregue o PDF e gere os totais consolidados.</p></section>
    <section className="panel form-panel"><div className="section-heading"><div><h2>Dados do relatório</h2><p>Identifique o período e o destino deste controle.</p></div><span className="step">01 / 02</span></div>
      <div className="fields"><label>Município<input value={municipality} onChange={(event) => setMunicipality(event.target.value)} placeholder="Ex.: Maceió" /></label>
        <label>Mês de referência<select value={month} onChange={(event) => setMonth(event.target.value)}><option value="">Selecione o mês</option>{['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'].map((value) => <option key={value}>{value}</option>)}</select></label>
        <label>Ano<input inputMode="numeric" value={year} onChange={(event) => setYear(event.target.value)} /></label>
        <label>Categoria<select value={category} onChange={(event) => setCategory(event.target.value)}><option>Glaucoma</option><option>Medicamentos em geral</option><option>Glaucoma + medicamentos em geral</option></select></label></div>
      <div className="upload-wrap"><label className="upload" htmlFor="pdf"><div className="upload-icon">↑</div><div><strong>{files.length ? `${files.length} PDF(s) prontos para leitura` : 'Escolha PDFs ou um arquivo ZIP'}</strong><span>{files.length ? 'A ordem dos arquivos selecionados será preservada.' : 'Selecione vários PDFs ou um ZIP com PDFs; o conteúdo é aberto localmente.'}</span></div><span className="browse">Selecionar arquivos</span></label><input id="pdf" type="file" accept="application/pdf,.pdf,.zip,application/zip,application/x-zip-compressed" multiple disabled={working} onChange={(event) => void selectFiles(event.target.files)} /><label className="folder-action" htmlFor="folder">Ou selecionar uma pasta</label><input id="folder" type="file" multiple disabled={working} ref={(element) => element?.setAttribute('webkitdirectory', '')} onChange={(event) => void selectFiles(event.target.files)} />{files.length > 0 && <p className="muted file-list">{files.slice(0, 8).map((item) => (item as File & { webkitRelativePath?: string }).webkitRelativePath || item.name).join(' · ')}{files.length > 8 ? ` · e mais ${files.length - 8}` : ''}</p>}</div>
      {error && <div className="error" role="alert">{error}</div>}
      <div className="actions"><span className="privacy">▣ Seus documentos permanecem nesta sessão.</span><button className="primary" disabled={!files.length || working || !municipality.trim() || !month || year.length !== 4} onClick={() => void start()}>{working ? `Arquivo ${progress.file} de ${progress.files}…` : 'Ler APACs'} <span>→</span></button></div>
    </section>
    {working && <section className="panel progress-panel"><div className="section-heading"><div><h2>Lendo o lote</h2><p>{progress.name || 'Preparando o primeiro arquivo'}</p></div><strong>Arquivo {progress.file} de {progress.files} · página {progress.done} de {progress.total}</strong></div><div className="progress-track"><div style={{ width: `${progress.total ? progress.done / progress.total * 100 : 0}%` }} /></div><p className="muted">Os PDFs são processados um por vez; canvases e OCR de cada arquivo são liberados ao terminar.</p></section>}
    {!!results.length && <section className="panel results-panel"><div className="section-heading"><div><h2>Totais consolidados</h2><p>As quantidades lidas em cada APAC já foram somadas por medicamento.</p></div><span className="step">02 / 02</span></div>
      <div className="metrics"><Metric label="Páginas" value={results.length}/><Metric label="Dispensações" value={summary.dispensing}/><Metric label="Avaliações ignoradas" value={summary.evaluations}/><Metric label="Indeferimentos ignorados" value={summary.denied}/><Metric label="Páginas pendentes" value={pendingPages}/></div>
      {groups.length > 0 ? <div className="totals-list">{groups.map((group) => <section className="totals-group" key={`${group.establishment}-${group.category}`}><div className="totals-heading"><strong>{group.establishment === 'CONTAGEM GERAL' ? 'Contagem geral' : group.establishment}</strong><span>{group.category} · {group.apacs.size} APACs</span></div>{group.items.length > 0 ? <table><thead><tr><th>Medicamento</th><th>Total dispensado</th></tr></thead><tbody>{group.items.map((item) => <tr key={item.name}><td>{item.name}</td><td>{item.quantity}</td></tr>)}</tbody></table> : <p className="row-empty">Nenhuma quantidade foi reconhecida neste grupo.</p>}</section>)}</div> : <p className="row-empty">Nenhuma dispensação foi identificada para somar.</p>}
      {fileErrors.length > 0 && <p className="notice">Não foi possível processar {fileErrors.length} arquivo(s): {fileErrors.map((item) => item.fileName).join(', ')}. Os demais arquivos foram mantidos para revisão.</p>}
      {(duplicateFileNames.length > 0 || summary.duplicatePages > 0) && <p className="notice">Duplicatas detectadas: {duplicateFileNames.length} arquivo(s) idêntico(s) e {summary.duplicatePages} página(s) com número de APAC repetido. Elas não entram na contagem.</p>}
      {pendingPages > 0 && <p className="notice">{pendingPages} página(s) precisam de conferência. Abra a revisão abaixo, corrija os campos e confirme a decisão antes de gerar arquivos.</p>}
      <ReviewDocuments pages={results} files={files} onUpdate={updatePage} />
      {error && <div className="error" role="alert">{error}</div>}
      <div className="print-summary"><strong>PDF de impressão em lote</strong><span>Arquivos importados: {files.length}</span><span>Dispensações/páginas válidas: {printablePages.length}</span><span>Documentos ignorados: {summary.evaluations + summary.denied + results.filter((page) => page.kind === 'outro_processo').length + summary.duplicatePages + duplicateFileNames.length}</span><span>Pendentes: {pendingPages}</span><span>Duplicatas: {summary.duplicatePages + duplicateFileNames.length}</span></div>
      <div className="export-bar"><span>{pendingPages > 0 ? `Exportação bloqueada: revise ${pendingPages} página(s) pendente(s).` : summary.dispensing === 0 ? 'Nenhuma dispensação válida foi identificada para exportar.' : 'A revisão está concluída e os arquivos podem ser gerados.'}</span><div className="export-buttons"><button className="primary" disabled={!canExport || exporting !== null} onClick={() => void exportFile('pdf')}>{exporting === 'pdf' ? 'Gerando PDF…' : 'Baixar relatório PDF'} <span>↓</span></button><button className="primary" disabled={!canExport || exporting !== null} onClick={() => void exportFile('excel')}>{exporting === 'excel' ? 'Gerando Excel…' : 'Baixar Excel'} <span>↓</span></button><button className="primary" disabled={!canExport || !printablePages.length || exporting !== null} onClick={() => void printFile(false)}>{exporting === 'print' ? 'Montando PDF…' : 'Baixar APACs para impressão'} <span>↓</span></button><button className="secondary" disabled={!canExport || !printablePages.length || exporting !== null} onClick={() => void printFile(true)}>{exporting === 'open-print' ? 'Abrindo…' : 'Abrir para imprimir'}</button></div></div>
    </section>}
    <footer>APAC Control <span>·</span> Processamento local; os dados ficam apenas nesta sessão.</footer>
  </main>;
}

function Metric({ label, value }: { label: string; value: number }) { return <div className="metric"><span>{label}</span><strong>{value}</strong></div>; }
