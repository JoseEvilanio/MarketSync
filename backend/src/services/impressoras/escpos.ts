import { CodePage, ConfigImpressoraExecucao, StatusTempoRealImpressora } from './types';
import { CODE_PAGE_ESC_T, codificarTextoImpressora } from './encoding';
import { obterColunasPorLargura } from './printer-registry';

/**
 * Constantes e builder de comandos ESC/POS em TypeScript puro.
 * Referência: especificação padrão Epson ESC/POS.
 */

export const ESC = 0x1b;
export const GS = 0x1d;
export const DLE = 0x10;
export const EOT = 0x04;
export const LF = 0x0a;

export type Alinhamento = 'ESQUERDA' | 'CENTRO' | 'DIREITA';

export class EscPosBuilder {
  private readonly chunks: Buffer[] = [];
  private readonly codePage: CodePage;
  public readonly colunas: number;

  constructor(options?: { codePage?: CodePage; colunas?: number }) {
    this.codePage = options?.codePage ?? 'PC850';
    this.colunas = options?.colunas ?? 48;
  }

  raw(...bytes: number[]): this {
    this.chunks.push(Buffer.from(bytes));
    return this;
  }

  rawBuffer(buf: Buffer): this {
    this.chunks.push(buf);
    return this;
  }

  /** ESC @ — Inicializa a impressora e limpa o buffer de impressão. */
  inicializar(): this {
    return this.raw(ESC, 0x40);
  }

  /** ESC t n — Seleciona a tabela de caracteres (codepage) para PT-BR. */
  selecionarCodePage(codePage: CodePage = this.codePage): this {
    return this.raw(ESC, 0x74, CODE_PAGE_ESC_T[codePage]);
  }

  /** ESC a n — Define alinhamento (0=esquerda, 1=centro, 2=direita). */
  alinhar(alinhamento: Alinhamento): this {
    const n = alinhamento === 'CENTRO' ? 1 : alinhamento === 'DIREITA' ? 2 : 0;
    return this.raw(ESC, 0x61, n);
  }

  /** ESC E n — Liga/desliga negrito. */
  negrito(ativo: boolean): this {
    return this.raw(ESC, 0x45, ativo ? 1 : 0);
  }

  /** ESC - n — Liga/desliga sublinhado (0=off, 1=fino, 2=duplo). */
  sublinhado(modo: 0 | 1 | 2): this {
    return this.raw(ESC, 0x2d, modo);
  }

  /** GS ! n — Define multiplicadores de largura (1..8) e altura (1..8). */
  tamanhoFonte(largura: 1 | 2 = 1, altura: 1 | 2 = 1): this {
    const n = ((largura - 1) << 4) | (altura - 1);
    return this.raw(GS, 0x21, n);
  }

  texto(conteudo: string): this {
    this.chunks.push(codificarTextoImpressora(conteudo, this.codePage));
    return this;
  }

  linha(conteudo = ''): this {
    if (conteudo) this.texto(conteudo);
    return this.raw(LF);
  }

  separador(char = '-'): this {
    return this.linha(char.repeat(this.colunas));
  }

  linhaDupla(esquerda: string, direita: string): this {
    const maxEsq = Math.max(1, this.colunas - direita.length - 1);
    const esq = esquerda.length > maxEsq ? esquerda.slice(0, maxEsq) : esquerda;
    const espacos = Math.max(1, this.colunas - esq.length - direita.length);
    return this.linha(`${esq}${' '.repeat(espacos)}${direita}`);
  }

  /** ESC d n — Avança n linhas de papel. */
  alimentar(linhas = 3): this {
    const clamped = Math.max(0, Math.min(255, Math.round(linhas)));
    return this.raw(ESC, 0x64, clamped);
  }

  /** GS V m n — Corte automático (parcial com avanço por padrão). */
  cortar(parcial = true): this {
    if (parcial) {
      return this.raw(GS, 0x56, 66, 0);
    }
    return this.raw(GS, 0x56, 65, 0);
  }

  /**
   * GS ( k — QR Code nativo ESC/POS (Model 2).
   * Compatível com Epson TM-T20/T20X/T88, Elgin i8/i9, Bematech MP-4200 (modo ESC/POS),
   * Tanca TP-620/650 e maioria das térmicas modernas.
   */
  qrCode(dados: string, tamanhoModulo = 5): this {
    const payload = Buffer.from(dados, 'utf8');
    const len = payload.length + 3;
    const pL = len & 0xff;
    const pH = (len >> 8) & 0xff;
    const moduleSize = Math.max(3, Math.min(8, tamanhoModulo));

    // Função 165: selecionar Model 2
    this.raw(GS, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00);
    // Função 167: tamanho do módulo
    this.raw(GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, moduleSize);
    // Função 169: nível de correção de erro (49 = M ~15%)
    this.raw(GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31);
    // Função 180: armazenar dados no símbolo
    this.raw(GS, 0x28, 0x6b, pL, pH, 0x31, 0x50, 0x30);
    this.rawBuffer(payload);
    // Função 181: imprimir QR Code
    this.raw(GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30);
    return this;
  }

  build(): Buffer {
    return Buffer.concat(this.chunks);
  }
}

/**
 * Comandos DLE EOT (Real-time status transmission):
 * - DLE EOT 1: status geral da impressora (online/offline)
 * - DLE EOT 2: causa de offline (tampa aberta, sem papel, erro)
 * - DLE EOT 4: sensor contínuo de papel (pouco papel / fim de papel)
 */
export const COMANDO_STATUS_IMPRESSORA = Buffer.from([
  DLE, EOT, 1,
  DLE, EOT, 2,
  DLE, EOT, 4,
]);

/**
 * Decodifica os bytes retornados por DLE EOT 1, 2 e 4 (quando suportados pela impressora).
 */
export function decodificarStatusDleEot(resposta: Buffer): StatusTempoRealImpressora {
  if (!resposta || resposta.length === 0) {
    return {
      suportado: true,
      consultado: true,
      resumo: 'A impressora não retornou bytes de status em tempo real (DLE EOT).',
    };
  }

  const b1 = resposta[0];
  const b2 = resposta.length > 1 ? resposta[1] : undefined;
  const b4 = resposta.length > 2 ? resposta[2] : undefined;

  // Bit 3 (0x08) de DLE EOT 1 indica offline
  const offline = (b1 & 0x08) !== 0;
  const online = !offline;

  // DLE EOT 2: bit 2 (0x04) tampa aberta, bit 5 (0x20) sem papel, bit 6 (0x40) erro
  const tampaAberta = b2 !== undefined ? (b2 & 0x04) !== 0 : undefined;
  const semPapelByte2 = b2 !== undefined ? (b2 & 0x20) !== 0 : false;
  const erroImpressora = b2 !== undefined ? (b2 & 0x40) !== 0 : undefined;

  // DLE EOT 4: bits 2 e 3 (0x0C) pouco papel, bits 5 e 6 (0x60) fim de papel
  const poucoPapel = b4 !== undefined ? (b4 & 0x0c) === 0x0c : undefined;
  const semPapelByte4 = b4 !== undefined ? (b4 & 0x60) === 0x60 : false;
  const semPapel = semPapelByte2 || semPapelByte4;

  const alertas: string[] = [];
  if (offline) alertas.push('offline');
  if (tampaAberta) alertas.push('tampa aberta');
  if (semPapel) alertas.push('sem papel');
  if (erroImpressora) alertas.push('erro reportado');
  if (poucoPapel && !semPapel) alertas.push('pouco papel');

  const resumo =
    alertas.length === 0
      ? 'Impressora online e pronta (status confirmado via DLE EOT).'
      : `Impressora reportou: ${alertas.join(', ')}.`;

  return {
    suportado: true,
    consultado: true,
    online,
    tampaAberta,
    semPapel,
    erroImpressora,
    poucoPapel,
    bytesRecebidos: resposta.toString('hex').toUpperCase(),
    resumo,
  };
}

/**
 * Formata data/hora local pt-BR para exibição no cupom de teste.
 */
function formatarDataHoraPtBr(data: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(data.getDate())}/${pad(data.getMonth() + 1)}/${data.getFullYear()} ${pad(
    data.getHours()
  )}:${pad(data.getMinutes())}:${pad(data.getSeconds())}`;
}

/**
 * Gera um buffer ESC/POS real de Cupom de Teste completo, respeitando a largura
 * de papel (58 mm ou 80 mm), codepage, QR Code (se suportado) e corte (se suportado).
 *
 * O QR Code é estritamente demonstrativo (sem qualquer valor fiscal).
 */
export function gerarCupomTesteEscPos(
  impressora: ConfigImpressoraExecucao,
  opcoes: {
    nomeSistema: string;
    dataHora?: Date;
  }
): { buffer: Buffer; colunas: number; qrCodeIncluido: boolean; corteIncluido: boolean } {
  const colunas = obterColunasPorLargura(
    impressora.larguraPapel,
    impressora.fabricante,
    impressora.modelo
  );
  const agora = opcoes.dataHora ?? new Date();
  const builder = new EscPosBuilder({
    codePage: impressora.codePage,
    colunas,
  });

  builder.inicializar();
  builder.selecionarCodePage(impressora.codePage);

  // Cabeçalho
  builder.alinhar('CENTRO');
  builder.negrito(true).tamanhoFonte(2, 1).linha(opcoes.nomeSistema.slice(0, Math.floor(colunas / 2))).tamanhoFonte(1, 1);
  builder.linha('TESTE DE IMPRESSORA');
  builder.negrito(false);
  builder.separador('=');

  // Dados da impressora
  builder.alinhar('ESQUERDA');
  builder.linhaDupla('Data/Hora:', formatarDataHoraPtBr(agora));
  builder.linha(`Impressora: ${impressora.nome}`);
  builder.linha(`Fabricante: ${impressora.fabricante}`);
  builder.linha(`Modelo: ${impressora.modelo}`);
  builder.linha(`Conexao: ${impressora.tipoConexao}`);
  if (impressora.tipoConexao === 'ETHERNET' && impressora.enderecoIp) {
    builder.linha(`Destino: ${impressora.enderecoIp}:${impressora.porta ?? 9100}`);
  } else if (impressora.nomeDispositivo) {
    builder.linha(`Dispositivo: ${impressora.nomeDispositivo}`);
  }
  builder.linha(`Papel: ${impressora.larguraPapel} mm (${colunas} col.)`);
  builder.linha(`Protocolo: ${impressora.protocolo} (${impressora.codePage})`);
  builder.separador('-');

  // Mensagem principal
  builder.alinhar('CENTRO');
  builder.negrito(true).linha('Comunicacao de impressao em teste.').negrito(false);
  builder.linha('Documento NAO fiscal.');
  builder.separador('-');

  // Teste de acentuação PT-BR
  builder.alinhar('ESQUERDA');
  builder.negrito(true).linha('Teste de acentuacao (PT-BR):').negrito(false);
  builder.linha('á é í ó ú ã õ ç');
  builder.linha('Á É Í Ó Ú Ã Õ Ç');
  builder.linha('â ê ô à ü  R$ 123,45');
  builder.separador('-');

  // Teste de alinhamento e formatação
  builder.alinhar('ESQUERDA').linha('Alinhado a esquerda');
  builder.alinhar('CENTRO').linha('Alinhado ao centro');
  builder.alinhar('DIREITA').linha('Alinhado a direita');
  builder.alinhar('ESQUERDA');
  builder.negrito(true).linha('Texto em NEGRITO').negrito(false);
  builder.sublinhado(1).linha('Texto SUBLINHADO').sublinhado(0);
  builder.separador('-');

  // QR Code demonstrativo (quando suportado)
  const qrCodeIncluido = impressora.protocolo === 'ESC_POS' && impressora.suportaQrCode;
  if (qrCodeIncluido) {
    const conteudoQr = `TESTE-IMPRESSORA|${opcoes.nomeSistema}|${agora.toISOString()}|NAO-FISCAL`;
    builder.alinhar('CENTRO');
    builder.linha('QR Code demonstrativo:');
    builder.qrCode(conteudoQr, impressora.larguraPapel === 58 ? 4 : 5);
    builder.alimentar(1);
    builder.linha('(Sem validade fiscal)');
    builder.separador('-');
  }

  // Rodapé
  builder.alinhar('CENTRO');
  builder.linha('Fim do comprovante de teste.');
  builder.alimentar(impressora.suportaCorte ? 4 : 3);

  const corteIncluido = impressora.protocolo === 'ESC_POS' && impressora.suportaCorte;
  if (corteIncluido) {
    builder.cortar(true);
  }

  return {
    buffer: builder.build(),
    colunas,
    qrCodeIncluido,
    corteIncluido,
  };
}
