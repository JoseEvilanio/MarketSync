import { ModeloImpressoraCatalogo, CapacidadesImpressora } from './types';

/**
 * Catálogo declarativo de fabricantes e modelos de referência.
 *
 * REGRA IMPORTANTE DE HOMOLOGAÇÃO:
 * Todos os modelos são declarados inicialmente como `COMPATIVEL_PROTOCOLO`
 * (compatíveis teoricamente via protocolo ESC/POS), NUNCA como homologados
 * fisicamente sem validação real em equipamento físico.
 *
 * Para adicionar novos fabricantes ou modelos no futuro, basta incluir
 * uma nova entrada em `MODELOS_IMPRESSORA_CATALOGO`.
 */

const CAPACIDADES_PADRAO_80MM: CapacidadesImpressora = {
  larguraPapelPadrao: 80,
  largurasSuportadas: [58, 80],
  colunas58mm: 32,
  colunas80mm: 48,
  codePagePadrao: 'PC850',
  suportaCorte: true,
  suportaQrCode: true,
  suportaStatus: true,
  portaEthernetPadrao: 9100,
};

const CAPACIDADES_PADRAO_58MM: CapacidadesImpressora = {
  larguraPapelPadrao: 58,
  largurasSuportadas: [58],
  colunas58mm: 32,
  colunas80mm: 48,
  codePagePadrao: 'PC850',
  suportaCorte: false,
  suportaQrCode: true,
  suportaStatus: false,
  portaEthernetPadrao: 9100,
};

export const MODELOS_IMPRESSORA_CATALOGO: ModeloImpressoraCatalogo[] = [
  // ── Epson ──────────────────────────────────────────────────────────────────
  {
    id: 'epson-tm-t20',
    fabricante: 'Epson',
    modelo: 'TM-T20',
    nomeExibicao: 'Epson TM-T20',
    protocolo: 'ESC_POS',
    conexoesSuportadas: ['USB', 'ETHERNET', 'SERIAL'],
    capacidades: { ...CAPACIDADES_PADRAO_80MM },
    nivelHomologacao: 'COMPATIVEL_PROTOCOLO',
    observacoes: 'Referência amplamente compatível com ESC/POS padrão (codepage PC850 e QR Code GS ( k).',
  },
  {
    id: 'epson-tm-t20x',
    fabricante: 'Epson',
    modelo: 'TM-T20X',
    nomeExibicao: 'Epson TM-T20X',
    protocolo: 'ESC_POS',
    conexoesSuportadas: ['USB', 'ETHERNET', 'SERIAL'],
    capacidades: { ...CAPACIDADES_PADRAO_80MM },
    nivelHomologacao: 'COMPATIVEL_PROTOCOLO',
    observacoes: 'Sucessora da TM-T20 com suporte a ESC/POS padrão.',
  },
  {
    id: 'epson-tm-t88',
    fabricante: 'Epson',
    modelo: 'TM-T88',
    nomeExibicao: 'Epson TM-T88 (V/VI/VII)',
    protocolo: 'ESC_POS',
    conexoesSuportadas: ['USB', 'ETHERNET', 'SERIAL'],
    capacidades: { ...CAPACIDADES_PADRAO_80MM },
    nivelHomologacao: 'COMPATIVEL_PROTOCOLO',
    observacoes: 'Linha térmica de alto volume; suporta consulta de status DLE EOT em Ethernet/Serial.',
  },

  // ── Elgin ──────────────────────────────────────────────────────────────────
  {
    id: 'elgin-i8',
    fabricante: 'Elgin',
    modelo: 'i8',
    nomeExibicao: 'Elgin i8',
    protocolo: 'ESC_POS',
    conexoesSuportadas: ['USB', 'ETHERNET'],
    capacidades: { ...CAPACIDADES_PADRAO_80MM },
    nivelHomologacao: 'COMPATIVEL_PROTOCOLO',
    observacoes: 'Compatível com conjunto ESC/POS; validar acentuação PC850/PC860 no equipamento físico.',
  },
  {
    id: 'elgin-i9',
    fabricante: 'Elgin',
    modelo: 'i9',
    nomeExibicao: 'Elgin i9',
    protocolo: 'ESC_POS',
    conexoesSuportadas: ['USB', 'ETHERNET', 'SERIAL'],
    capacidades: { ...CAPACIDADES_PADRAO_80MM },
    nivelHomologacao: 'COMPATIVEL_PROTOCOLO',
    observacoes: 'Compatível com ESC/POS; confirmar modo de emulação no utilitário do fabricante.',
  },

  // ── Bematech ───────────────────────────────────────────────────────────────
  {
    id: 'bematech-mp-4200',
    fabricante: 'Bematech',
    modelo: 'MP-4200',
    nomeExibicao: 'Bematech MP-4200 TH',
    protocolo: 'ESC_POS',
    conexoesSuportadas: ['USB', 'ETHERNET', 'SERIAL'],
    capacidades: { ...CAPACIDADES_PADRAO_80MM, colunas80mm: 48 },
    nivelHomologacao: 'COMPATIVEL_PROTOCOLO',
    observacoes: 'Deve estar configurada em modo ESC/POS (não ESC/Bema) para uso pleno deste protocolo.',
  },
  {
    id: 'bematech-mp-4200-hs',
    fabricante: 'Bematech',
    modelo: 'MP-4200 HS',
    nomeExibicao: 'Bematech MP-4200 HS',
    protocolo: 'ESC_POS',
    conexoesSuportadas: ['USB', 'ETHERNET', 'SERIAL'],
    capacidades: { ...CAPACIDADES_PADRAO_80MM, colunas80mm: 48 },
    nivelHomologacao: 'COMPATIVEL_PROTOCOLO',
    observacoes: 'Versão HS; verificar no utilitário Bematech se o conjunto de comandos está em ESC/POS.',
  },

  // ── Daruma ─────────────────────────────────────────────────────────────────
  {
    id: 'daruma-dr700',
    fabricante: 'Daruma',
    modelo: 'DR700',
    nomeExibicao: 'Daruma DR700',
    protocolo: 'ESC_POS',
    conexoesSuportadas: ['USB', 'ETHERNET', 'SERIAL'],
    capacidades: { ...CAPACIDADES_PADRAO_80MM, colunas80mm: 48 },
    nivelHomologacao: 'COMPATIVEL_PROTOCOLO',
    observacoes: 'Modelos Daruma podem usar modo nativo ou emulação ESC/POS dependendo do firmware.',
  },
  {
    id: 'daruma-dr800',
    fabricante: 'Daruma',
    modelo: 'DR800',
    nomeExibicao: 'Daruma DR800',
    protocolo: 'ESC_POS',
    conexoesSuportadas: ['USB', 'ETHERNET', 'SERIAL'],
    capacidades: { ...CAPACIDADES_PADRAO_80MM, colunas80mm: 48 },
    nivelHomologacao: 'COMPATIVEL_PROTOCOLO',
    observacoes: 'Verificar compatibilidade de QR Code e corte parcial conforme versão de firmware.',
  },

  // ── Tanca ──────────────────────────────────────────────────────────────────
  {
    id: 'tanca-tp-620',
    fabricante: 'Tanca',
    modelo: 'TP-620',
    nomeExibicao: 'Tanca TP-620',
    protocolo: 'ESC_POS',
    conexoesSuportadas: ['USB', 'ETHERNET', 'SERIAL'],
    capacidades: { ...CAPACIDADES_PADRAO_80MM },
    nivelHomologacao: 'COMPATIVEL_PROTOCOLO',
    observacoes: 'Compatível pelo protocolo ESC/POS; validar codepage em impressão física.',
  },
  {
    id: 'tanca-tp-650',
    fabricante: 'Tanca',
    modelo: 'TP-650',
    nomeExibicao: 'Tanca TP-650',
    protocolo: 'ESC_POS',
    conexoesSuportadas: ['USB', 'ETHERNET', 'SERIAL'],
    capacidades: { ...CAPACIDADES_PADRAO_80MM },
    nivelHomologacao: 'COMPATIVEL_PROTOCOLO',
    observacoes: 'Compatível pelo protocolo ESC/POS; validar status em tempo real quando via Ethernet.',
  },

  // ── Sweda ──────────────────────────────────────────────────────────────────
  {
    id: 'sweda-si-300',
    fabricante: 'Sweda',
    modelo: 'SI-300',
    nomeExibicao: 'Sweda SI-300',
    protocolo: 'ESC_POS',
    conexoesSuportadas: ['USB', 'ETHERNET', 'SERIAL'],
    capacidades: { ...CAPACIDADES_PADRAO_80MM },
    nivelHomologacao: 'COMPATIVEL_PROTOCOLO',
    observacoes: 'Compatível pelo protocolo ESC/POS; confirmar porta TCP e tabela de caracteres no manual.',
  },

  // ── Genéricas / Outras Marcas ──────────────────────────────────────────────
  {
    id: 'generica-escpos-80',
    fabricante: 'Genérica',
    modelo: 'ESC/POS 80mm',
    nomeExibicao: 'Genérica ESC/POS (80 mm)',
    protocolo: 'ESC_POS',
    conexoesSuportadas: ['USB', 'ETHERNET', 'SERIAL'],
    capacidades: { ...CAPACIDADES_PADRAO_80MM, suportaStatus: false },
    nivelHomologacao: 'COMPATIVEL_PROTOCOLO',
    observacoes: 'Perfil universal para qualquer impressora térmica 80 mm compatível com ESC/POS.',
  },
  {
    id: 'generica-escpos-58',
    fabricante: 'Genérica',
    modelo: 'ESC/POS 58mm',
    nomeExibicao: 'Genérica ESC/POS (58 mm)',
    protocolo: 'ESC_POS',
    conexoesSuportadas: ['USB', 'ETHERNET', 'SERIAL'],
    capacidades: { ...CAPACIDADES_PADRAO_58MM },
    nivelHomologacao: 'COMPATIVEL_PROTOCOLO',
    observacoes: 'Perfil universal para impressoras térmicas compactas de 58 mm compatíveis com ESC/POS.',
  },
];

export function listarCatalogoModelos(): ModeloImpressoraCatalogo[] {
  return MODELOS_IMPRESSORA_CATALOGO;
}

export function listarFabricantes(): string[] {
  return Array.from(new Set(MODELOS_IMPRESSORA_CATALOGO.map((m) => m.fabricante)));
}

export function buscarModeloCatalogo(
  fabricante: string,
  modelo: string
): ModeloImpressoraCatalogo | undefined {
  const fabNorm = fabricante.trim().toLowerCase();
  const modNorm = modelo.trim().toLowerCase();
  return MODELOS_IMPRESSORA_CATALOGO.find(
    (m) => m.fabricante.toLowerCase() === fabNorm && m.modelo.toLowerCase() === modNorm
  );
}

export function obterColunasPorLargura(
  larguraPapel: 58 | 80,
  fabricante?: string,
  modelo?: string
): number {
  const cat = fabricante && modelo ? buscarModeloCatalogo(fabricante, modelo) : undefined;
  if (larguraPapel === 58) return cat?.capacidades.colunas58mm ?? 32;
  return cat?.capacidades.colunas80mm ?? 48;
}
