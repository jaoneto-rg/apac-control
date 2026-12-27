export type DocumentKind = 'dispensacao' | 'avaliacao' | 'indeferimento' | 'nao_identificado';
export type Establishment = 'CEAF MACRORREGIÃO MACEIÓ' | 'CEAF UNIDADE MACEIÓ' | 'Estabelecimento não identificado';

export interface MedicationLine {
  name: string;
  quantity: number | null;
  category: 'glaucoma' | 'geral' | 'nao_classificada';
}

export interface PageResult {
  page: number;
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
