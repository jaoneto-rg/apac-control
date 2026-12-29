'use client';

import type { DocumentKind, PageResult } from '@/lib/apac/types';

const labels: Record<DocumentKind, string> = {
  dispensacao: 'Dispensação',
  avaliacao: 'Avaliação',
  indeferimento: 'Indeferimento',
  outro_processo: 'Outro processo',
  nao_identificado: 'Não identificado',
};

interface ReviewDocumentsProps {
  pages: PageResult[];
  files: File[];
  onUpdate: (index: number, update: (page: PageResult) => PageResult) => void;
}

export function ReviewDocuments({ pages, files, onUpdate }: ReviewDocumentsProps) {
  function openOriginal(page: PageResult) {
    const file = files[page.sourceFileIndex ?? 0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    window.open(`${url}#page=${page.page}`, '_blank', 'noopener,noreferrer');
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  return <section className="review-section">
    <div className="review-heading"><h3>Conferência dos documentos</h3><span>{pages.length} página(s) · arquivos de origem preservados</span></div>
    {pages.map((page, index) => <details className="document-review" key={`${page.sourceFileIndex}-${page.page}`} open={page.kind === 'nao_identificado' || page.review}>
      <summary>
        <span>{page.sourceFileName ?? 'PDF'} · página {page.page}</span>
        <strong className={page.kind === 'nao_identificado' ? 'status-pending' : ''}>{labels[page.kind]}</strong>
        {page.review && <em>Conferir</em>}
      </summary>
      <div className="review-fields">
        <label>Classificação
          <select value={page.kind} onChange={(event) => onUpdate(index, (current) => ({ ...current, kind: event.target.value as DocumentKind, review: false, verified: true }))}>
            {Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <button type="button" className="open-original" onClick={() => openOriginal(page)}>Abrir PDF original · página {page.page}</button>
        {page.kind === 'dispensacao' && <>
          <label>Estabelecimento
            <select value={page.establishment} onChange={(event) => onUpdate(index, (current) => ({ ...current, establishment: event.target.value as PageResult['establishment'] }))}>
              <option>CEAF MACRORREGIÃO MACEIÓ</option>
              <option>CEAF UNIDADE MACEIÓ</option>
              <option>Estabelecimento não identificado</option>
            </select>
          </label>
          <label>Responsável
            <input value={page.dispenser ?? ''} onChange={(event) => onUpdate(index, (current) => ({ ...current, dispenser: event.target.value || null }))} placeholder="Não identificado" />
          </label>
          <div className="review-medications">
            <strong>Medicamentos, códigos e quantidades</strong>
            {page.medications.map((medication, medicationIndex) => <div className="review-medication" key={`${medication.name}-${medicationIndex}`}>
              <label className="review-medication-name">Medicamento
                <input value={medication.name} onChange={(event) => onUpdate(index, (current) => ({ ...current, medications: current.medications.map((row, rowIndex) => rowIndex === medicationIndex ? { ...row, name: event.target.value } : row) }))} />
              </label>
              <label>Código
                <input value={medication.procedureCode ?? ''} onChange={(event) => onUpdate(index, (current) => ({ ...current, review: true, verified: false, medications: current.medications.map((row, rowIndex) => rowIndex === medicationIndex ? { ...row, procedureCode: event.target.value || null, codeValidated: false } : row) }))} />
              </label>
              <label>Quantidade
                <input type="number" min="0" step="any" value={medication.quantity ?? ''} onChange={(event) => onUpdate(index, (current) => ({ ...current, medications: current.medications.map((row, rowIndex) => rowIndex === medicationIndex ? { ...row, quantity: event.target.value === '' ? null : Number(event.target.value) } : row) }))} />
              </label>
              <label>Categoria
                <select value={medication.category} onChange={(event) => onUpdate(index, (current) => ({ ...current, medications: current.medications.map((row, rowIndex) => rowIndex === medicationIndex ? { ...row, category: event.target.value as typeof row.category } : row) }))}>
                  <option value="geral">Medicamentos em geral</option>
                  <option value="glaucoma">Glaucoma</option>
                  <option value="nao_classificada">Revisar categoria</option>
                </select>
              </label>
              {medication.codeValidated === false && <span className="code-warning">Código não validado no catálogo</span>}
              <button type="button" onClick={() => onUpdate(index, (current) => ({ ...current, medications: current.medications.filter((_, rowIndex) => rowIndex !== medicationIndex) }))}>Remover</button>
            </div>)}
            <button type="button" className="add-med" onClick={() => onUpdate(index, (current) => ({ ...current, review: true, verified: false, medications: [...current.medications, { name: '', quantity: null, category: 'nao_classificada', procedureCode: null, codeValidated: false }] }))}>+ Adicionar medicamento</button>
          </div>
        </>}
        {page.review && <label className="confirm-review"><input type="checkbox" checked={page.verified} onChange={(event) => onUpdate(index, (current) => ({ ...current, verified: event.target.checked }))} /> Confirmo a classificação e os dados desta página</label>}
      </div>
    </details>)}
  </section>;
}
