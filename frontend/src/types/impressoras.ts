export type TipoConexaoImpressora = 'USB' | 'ETHERNET' | 'SERIAL';
export type ProtocoloImpressora = 'ESC_POS' | 'GENERICO';
export type CodePageImpressora = 'PC850' | 'PC860' | 'WINDOWS_1252';
export type NivelHomologacaoImpressora =
  | 'COMPATIVEL_PROTOCOLO'
  | 'TESTADO_SISTEMA'
  | 'HOMOLOGADO_FISICO';
export type StatusConexaoImpressora =
  | 'NAO_TESTADA'
  | 'CONECTADA'
  | 'DESCONECTADA'
  | 'COMUNICACAO_OK'
  | 'FALHA_COMUNICACAO';

export interface Impressora {
  id: string;
  nome: string;
  fabricante: string;
  modelo: string;
  tipoConexao: TipoConexaoImpressora;
  protocolo: ProtocoloImpressora;
  larguraPapel: 58 | 80;
  enderecoIp: string | null;
  porta: number | null;
  nomeDispositivo: string | null;
  estacao: string | null;
  codePage: CodePageImpressora;
  suportaCorte: boolean;
  suportaQrCode: boolean;
  suportaStatus: boolean;
  baudRate: number | null;
  padrao: boolean;
  ativo: boolean;
  nivelHomologacao: NivelHomologacaoImpressora;
  statusConexao: StatusConexaoImpressora;
  ultimoTesteEm: string | null;
  ultimoResultado: string | null;
  ultimoErro: string | null;
  observacoes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ModeloImpressoraCatalogo {
  id: string;
  fabricante: string;
  modelo: string;
  nomeExibicao: string;
  protocolo: ProtocoloImpressora;
  conexoesSuportadas: TipoConexaoImpressora[];
  capacidades: {
    larguraPapelPadrao: 58 | 80;
    largurasSuportadas: (58 | 80)[];
    colunas58mm: number;
    colunas80mm: number;
    codePagePadrao: CodePageImpressora;
    suportaCorte: boolean;
    suportaQrCode: boolean;
    suportaStatus: boolean;
    portaEthernetPadrao: number;
  };
  nivelHomologacao: NivelHomologacaoImpressora;
  observacoes?: string;
}

export interface CatalogoImpressorasResponse {
  fabricantes: string[];
  modelos: ModeloImpressoraCatalogo[];
}

export interface ImpressoraSistemaDetectada {
  nome: string;
  porta: string;
  driver: string;
  compartilhada: boolean;
  local: boolean;
  padraoSistema: boolean;
  offline: boolean;
  statusTexto: string;
  tipoProvavel: TipoConexaoImpressora;
  enderecoIpDetectado?: string;
  portaTcpDetectada?: number;
}

export interface DispositivoUsbSemSpooler {
  nome: string;
  instanceId: string;
  recomendacao: string;
}

export interface DescobertaSistemaResponse {
  plataforma: string;
  impressoras: ImpressoraSistemaDetectada[];
  dispositivosUsbSemSpooler?: DispositivoUsbSemSpooler[];
  aviso?: string;
}

export interface StatusTempoRealImpressora {
  suportado: boolean;
  consultado: boolean;
  online?: boolean;
  tampaAberta?: boolean;
  semPapel?: boolean;
  erroImpressora?: boolean;
  poucoPapel?: boolean;
  bytesRecebidos?: string;
  resumo: string;
}

export interface EtapaTesteComunicacao {
  numero: number;
  chave: string;
  titulo: string;
  status: 'OK' | 'ALERTA' | 'ERRO' | 'NAO_APLICAVEL';
  mensagem: string;
  detalhes?: Record<string, unknown>;
}

export interface ResultadoTesteComunicacao {
  impressoraId: string;
  nomeImpressora: string;
  sucesso: boolean;
  codigoResultado: string;
  statusConexaoAtualizado: StatusConexaoImpressora;
  mensagem: string;
  confirmacaoFisica: boolean;
  avisoLimitacao?: string;
  duracaoMs: number;
  testadoEm: string;
  etapas: EtapaTesteComunicacao[];
  statusTempoReal?: StatusTempoRealImpressora;
}

export interface ResultadoImpressaoCupomTeste {
  impressoraId: string;
  nomeImpressora: string;
  sucesso: boolean;
  codigoResultado: string;
  mensagem: string;
  bytesEnviados: number;
  larguraPapel: 58 | 80;
  colunas: number;
  qrCodeIncluido: boolean;
  corteIncluido: boolean;
  confirmacaoFisica: boolean;
  avisoLimitacao?: string;
  duracaoMs: number;
  impressoEm: string;
  statusTempoReal?: StatusTempoRealImpressora;
}

export interface LogImpressora {
  id: string;
  impressoraId: string | null;
  usuarioId: string | null;
  operacao: string;
  sucesso: boolean;
  codigoResultado: string;
  mensagem: string;
  detalhes?: Record<string, unknown> | null;
  duracaoMs: number | null;
  createdAt: string;
  impressora?: { id: string; nome: string; modelo: string; fabricante: string } | null;
  usuario?: { id: string; nome: string } | null;
}
