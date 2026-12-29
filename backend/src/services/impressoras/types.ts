export type TipoConexao = 'USB' | 'ETHERNET' | 'SERIAL';
export type ProtocoloImpressao = 'ESC_POS' | 'GENERICO';
export type CodePage = 'PC850' | 'PC860' | 'WINDOWS_1252';
export type NivelHomologacao = 'COMPATIVEL_PROTOCOLO' | 'TESTADO_SISTEMA' | 'HOMOLOGADO_FISICO';
export type StatusConexao =
  | 'NAO_TESTADA'
  | 'CONECTADA'
  | 'DESCONECTADA'
  | 'COMUNICACAO_OK'
  | 'FALHA_COMUNICACAO';

export interface CapacidadesImpressora {
  larguraPapelPadrao: 58 | 80;
  largurasSuportadas: (58 | 80)[];
  colunas58mm: number;
  colunas80mm: number;
  codePagePadrao: CodePage;
  suportaCorte: boolean;
  suportaQrCode: boolean;
  suportaStatus: boolean;
  portaEthernetPadrao: number;
}

export interface ModeloImpressoraCatalogo {
  id: string;
  fabricante: string;
  modelo: string;
  nomeExibicao: string;
  protocolo: ProtocoloImpressao;
  conexoesSuportadas: TipoConexao[];
  capacidades: CapacidadesImpressora;
  nivelHomologacao: NivelHomologacao;
  observacoes?: string;
}

export interface ConfigImpressoraExecucao {
  id: string;
  nome: string;
  fabricante: string;
  modelo: string;
  tipoConexao: TipoConexao;
  protocolo: ProtocoloImpressao;
  larguraPapel: 58 | 80;
  enderecoIp?: string | null;
  porta?: number | null;
  nomeDispositivo?: string | null;
  estacao?: string | null;
  codePage: CodePage;
  suportaCorte: boolean;
  suportaQrCode: boolean;
  suportaStatus: boolean;
  baudRate?: number | null;
  padrao: boolean;
  ativo: boolean;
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
  tipoProvavel: TipoConexao;
  enderecoIpDetectado?: string;
  portaTcpDetectada?: number;
}

export interface DispositivoUsbSemSpooler {
  nome: string;
  instanceId: string;
  recomendacao: string;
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

export type StatusEtapaTeste = 'OK' | 'ALERTA' | 'ERRO' | 'NAO_APLICAVEL';

export interface EtapaTesteComunicacao {
  numero: number;
  chave:
    | 'configuracao'
    | 'acessibilidade'
    | 'conexao'
    | 'envio_comandos'
    | 'aceitacao_teste'
    | 'status_equipamento';
  titulo: string;
  status: StatusEtapaTeste;
  mensagem: string;
  detalhes?: Record<string, unknown>;
}

export type CodigoResultadoTeste =
  | 'COMUNICACAO_ESTABELECIDA'
  | 'IMPRESSAO_ENVIADA'
  | 'IMPRESSAO_CONFIRMADA_STATUS'
  | 'IMPRESSORA_DESCONECTADA'
  | 'IP_INVALIDO'
  | 'PORTA_INDISPONIVEL'
  | 'TIMEOUT'
  | 'PROTOCOLO_INCOMPATIVEL'
  | 'FALHA_ENVIO'
  | 'NAO_CONFIGURADA'
  | 'RECURSO_INDISPONIVEL'
  | 'IMPRESSORA_OFFLINE_OU_ERRO';

export interface ResultadoOperacaoTransporte {
  sucesso: boolean;
  codigo: CodigoResultadoTeste;
  mensagem: string;
  duracaoMs: number;
  bytesEnviados: number;
  acessivel: boolean;
  conexaoEstabelecida: boolean;
  dadosAceitos: boolean;
  confirmacaoFisica: boolean;
  limitacaoConfirmacao?: string;
  statusTempoReal?: StatusTempoRealImpressora;
  detalhesTecnicos?: Record<string, unknown>;
}

export interface ResultadoTesteComunicacao {
  impressoraId: string;
  nomeImpressora: string;
  sucesso: boolean;
  codigoResultado: CodigoResultadoTeste;
  statusConexaoAtualizado: StatusConexao;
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
  codigoResultado: CodigoResultadoTeste;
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

export interface PrinterTransport {
  readonly tipo: TipoConexao;
  testarConexao(
    impressora: ConfigImpressoraExecucao,
    opcoes?: { timeoutMs?: number; enviarSondaEscPos?: boolean }
  ): Promise<ResultadoOperacaoTransporte>;
  enviarDados(
    impressora: ConfigImpressoraExecucao,
    dados: Buffer,
    opcoes?: { timeoutMs?: number; consultarStatus?: boolean; nomeDocumento?: string }
  ): Promise<ResultadoOperacaoTransporte>;
}
