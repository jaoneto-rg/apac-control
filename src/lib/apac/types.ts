export type DocumentKind = 'dispensacao' | 'avaliacao' | 'indeferimento' | 'outro_processo' | 'nao_identificado';
export type Establishment = 'CEAF MACRORREGIÃO MACEIÓ' | 'CEAF UNIDADE MACEIÓ' | 'Estabelecimento não identificado';

export interface MedicationLine {
  name: string;
  quantity: number | null;
  category: 'glaucoma' | 'geral' | 'nao_classificada';
  procedureCode?: string | null;
  codeValidated?: boolean;
}

export interface PageResult {
  page: number;
  sourceFileName?: string;
  sourceFileIndex?: number;
  duplicateOf?: string;
  text: string;
  kind: DocumentKind;
  establishment: Establishment;
  apacNumber: string | null;
  dispenser: string | null;
  medications: MedicationLine[];
  confidence: 'alta' | 'baixa';
  review: boolean;
  verified: boolean;
}
