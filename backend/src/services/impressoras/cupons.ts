import { EscPosBuilder } from './escpos';
import { obterColunasPorLargura } from './printer-registry';
import { ConfigImpressoraExecucao } from './types';

export interface DadosLojaCupom {
  nome: string;
  cnpj?: string;
  endereco?: string;
  cidade?: string;
  telefone?: string;
  cabecalho?: string;
  rodape?: string;
  mostrarCnpj?: boolean;
}

export interface ItemVendaCupom {
  codigo?: string | null;
  descricao: string;
  quantidade: number;
  unidade?: string | null;
  peso?: number | null;
  precoUnit: number;
  desconto?: number;
  subtotal: number;
}

export interface PagamentoVendaCupom {
  formaPagamento: string;
  valor: number;
}

export interface DadosVendaCupom {
  numero: number;
  dataHora: Date;
  operador: string;
  cliente?: string | null;
  status: string;
  subtotal: number;
  desconto: number;
  total: number;
  valorPago: number;
  troco: number;
  itens: ItemVendaCupom[];
  pagamentos: PagamentoVendaCupom[];
  observacoes?: string | null;
}

export interface DadosMovimentoCaixaCupom {
  id: string;
  tipo: 'SANGRIA' | 'SUPRIMENTO' | 'ABERTURA' | 'FECHAMENTO';
  valor: number;
  descricao?: string | null;
  dataHora: Date;
  operador: string;
  caixaId: string;
  caixaAberturaEm?: Date | null;
}

export interface DadosFechamentoCaixaCupom {
  caixaId: string;
  operador: string;
  aberturaEm: Date;
  fechamentoEm: Date;
  valorAbertura: number;
  totalVendas: number;
  totalSuprimentos: number;
  totalSangrias: number;
  totalDevolucoes: number;
  valorEsperado: number;
  valorContado: number;
  diferenca: number;
  observacoes?: string | null;
}

const FORMA_PAGAMENTO_LABEL: Record<string, string> = {
  DINHEIRO: 'Dinheiro',
  PIX: 'PIX',
  CARTAO_CREDITO: 'Cartão Crédito',
  CARTAO_DEBITO: 'Cartão Débito',
  POS_DEBITO: 'POS Débito',
  POS_CREDITO: 'POS Crédito',
  VALE: 'Vale',
  VALE_ALIMENTACAO: 'Vale Alimentação',
  VALE_REFEICAO: 'Vale Refeição',
  FIADO: 'Fiado',
  MISTO: 'Misto',
};

function formatarMoeda(valor: number): string {
  return `R$ ${Number(valor || 0).toFixed(2).replace('.', ',')}`;
}

function formatarDataHora(data: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(data.getDate())}/${pad(data.getMonth() + 1)}/${data.getFullYear()} ${pad(
    data.getHours()
  )}:${pad(data.getMinutes())}:${pad(data.getSeconds())}`;
}

function padRight(texto: string, tamanho: number): string {
  return texto.length >= tamanho ? texto.slice(0, tamanho) : texto + ' '.repeat(tamanho - texto.length);
}

function quebrarTexto(texto: string, largura: number): string[] {
  const palavras = texto.trim().split(/\s+/).filter(Boolean);
  const linhas: string[] = [];
  let atual = '';

  for (const p of palavras) {
    if (!atual) {
      atual = p;
    } else if (atual.length + 1 + p.length <= largura) {
      atual += ' ' + p;
    } else {
      linhas.push(atual);
      atual = p;
    }
  }
  if (atual) linhas.push(atual);
  return linhas.length > 0 ? linhas : [''];
}

function imprimirCabecalhoLoja(
  b: EscPosBuilder,
  loja: DadosLojaCupom
): void {
  const maxTitulo = Math.max(8, Math.floor(b.colunas / 2));
  b.alinhar('CENTRO');
  b.negrito(true)
    .tamanhoFonte(2, 1)
    .linha((loja.nome || 'MERCADINHO').toUpperCase().slice(0, maxTitulo))
    .tamanhoFonte(1, 1)
    .negrito(false);

  if (loja.mostrarCnpj !== false && loja.cnpj?.trim()) {
    b.linha(`CNPJ: ${loja.cnpj.trim()}`);
  }
  const end = [loja.endereco?.trim(), loja.cidade?.trim()].filter(Boolean).join(' - ');
  if (end) {
    for (const l of quebrarTexto(end, b.colunas)) b.linha(l);
  }
  if (loja.telefone?.trim()) {
    b.linha(`Tel: ${loja.telefone.trim()}`);
  }
}

/**
 * Gera um Cupom NÃO Fiscal de Venda em ESC/POS, compatível com 58 mm (32 col.)
 * e 80 mm (48 col.).
 */
export function gerarCupomVendaEscPos(
  venda: DadosVendaCupom,
  impressora: ConfigImpressoraExecucao,
  loja: DadosLojaCupom
): { buffer: Buffer; colunas: number } {
  const colunas = obterColunasPorLargura(
    impressora.larguraPapel,
    impressora.fabricante,
    impressora.modelo
  );
  const compacto = colunas <= 36;
  const b = new EscPosBuilder({ codePage: impressora.codePage, colunas });

  b.inicializar();
  b.selecionarCodePage(impressora.codePage);

  imprimirCabecalhoLoja(b, loja);
  b.separador('=');
  b.negrito(true).linha('CUPOM NÃO FISCAL').negrito(false);
  if (venda.status === 'CANCELADA') {
    b.negrito(true).linha('*** VENDA CANCELADA ***').negrito(false);
  }
  b.separador('-');

  b.alinhar('ESQUERDA');
  b.linhaDupla(`Venda #${venda.numero}`, formatarDataHora(venda.dataHora));
  b.linha(`Operador: ${venda.operador}`);
  b.linha(`Cliente: ${venda.cliente?.trim() || 'Consumidor Final'}`);
  b.separador('-');

  // Cabeçalho dos itens
  b.negrito(true);
  if (compacto) {
    b.linha('ITEM DESCRICAO');
    b.linha('  QTD x VL.UNIT.           TOTAL');
  } else {
    b.linha('ITEM CODIGO         DESCRICAO');
    b.linha('     QTD UN  x  VL.UNIT.                 TOTAL');
  }
  b.negrito(false);
  b.separador('-');

  venda.itens.forEach((item, idx) => {
    const no = String(idx + 1).padStart(2, '0');
    const un = (item.unidade || 'UN').toUpperCase();
    const isPeso = item.peso !== null && item.peso !== undefined && item.peso > 0;
    const qtdVal = isPeso ? Number(item.peso) : Number(item.quantidade);
    const qtdTxt = `${qtdVal.toFixed(isPeso ? 3 : Number.isInteger(qtdVal) ? 0 : 2).replace('.', ',')} ${un}`;

    if (compacto) {
      b.linha(`${no} ${item.descricao}`.slice(0, colunas));
      b.linhaDupla(`  ${qtdTxt} x ${formatarMoeda(item.precoUnit)}`, formatarMoeda(item.subtotal));
    } else {
      const cod = padRight(item.codigo || '-', 14);
      b.linha(`${no}   ${cod} ${item.descricao}`.slice(0, colunas));
      b.linhaDupla(`     ${qtdTxt} x ${formatarMoeda(item.precoUnit)}`, formatarMoeda(item.subtotal));
    }
    if (item.desconto && item.desconto > 0) {
      b.linhaDupla('     Desconto no item:', `- ${formatarMoeda(item.desconto)}`);
    }
  });

  b.separador('-');
  b.linhaDupla('Qtde. de itens:', String(venda.itens.length));
  b.linhaDupla('Subtotal:', formatarMoeda(venda.subtotal));
  if (venda.desconto > 0) {
    b.linhaDupla('Desconto:', `- ${formatarMoeda(venda.desconto)}`);
  }
  b.separador('=');

  b.negrito(true).tamanhoFonte(1, 2);
  b.linhaDupla('TOTAL:', formatarMoeda(venda.total));
  b.tamanhoFonte(1, 1).negrito(false);
  b.separador('-');

  // Formas de pagamento
  b.negrito(true).linha('PAGAMENTOS').negrito(false);
  for (const pag of venda.pagamentos) {
    const label = FORMA_PAGAMENTO_LABEL[pag.formaPagamento] || pag.formaPagamento;
    b.linhaDupla(`${label}:`, formatarMoeda(pag.valor));
  }
  if (venda.troco > 0) {
    b.negrito(true).linhaDupla('Troco:', formatarMoeda(venda.troco)).negrito(false);
  }

  if (venda.observacoes?.trim()) {
    b.separador('-');
    b.linha('Obs:');
    for (const l of quebrarTexto(venda.observacoes.trim(), colunas)) b.linha(l);
  }

  b.separador('-');
  b.alinhar('CENTRO');
  if (loja.cabecalho?.trim()) {
    for (const l of quebrarTexto(loja.cabecalho.trim(), colunas)) {
      b.negrito(true).linha(l).negrito(false);
    }
  }
  if (loja.rodape?.trim()) {
    for (const l of quebrarTexto(loja.rodape.trim(), colunas)) b.linha(l);
  } else {
    b.linha('Volte sempre!');
  }
  b.alimentar(impressora.suportaCorte ? 4 : 3);
  if (impressora.protocolo === 'ESC_POS' && impressora.suportaCorte) {
    b.cortar(true);
  }

  return { buffer: b.build(), colunas };
}

/**
 * Gera Comprovante de Retirada / Sangria (ou Suprimento) de Caixa em ESC/POS,
 * com linhas de assinatura para controle interno do estabelecimento.
 */
export function gerarComprovanteMovimentoCaixaEscPos(
  movimento: DadosMovimentoCaixaCupom,
  impressora: ConfigImpressoraExecucao,
  loja: DadosLojaCupom
): { buffer: Buffer; colunas: number } {
  const colunas = obterColunasPorLargura(
    impressora.larguraPapel,
    impressora.fabricante,
    impressora.modelo
  );
  const b = new EscPosBuilder({ codePage: impressora.codePage, colunas });

  const titulo =
    movimento.tipo === 'SANGRIA'
      ? 'COMPROVANTE DE RETIRADA'
      : movimento.tipo === 'SUPRIMENTO'
      ? 'COMPROVANTE DE SUPRIMENTO'
      : movimento.tipo === 'ABERTURA'
      ? 'COMPROVANTE DE ABERTURA'
      : 'COMPROVANTE DE FECHAMENTO';

  const subtitulo =
    movimento.tipo === 'SANGRIA'
      ? '(SANGRIA DE CAIXA)'
      : movimento.tipo === 'SUPRIMENTO'
      ? '(ENTRADA DE TROCO / FUNDO)'
      : '(CONTROLE INTERNO)';

  b.inicializar();
  b.selecionarCodePage(impressora.codePage);

  imprimirCabecalhoLoja(b, loja);
  b.separador('=');
  b.alinhar('CENTRO');
  b.negrito(true).linha(titulo).negrito(false);
  b.linha(subtitulo);
  b.linha('DOCUMENTO NÃO FISCAL');
  b.separador('-');

  b.alinhar('ESQUERDA');
  b.linhaDupla('Data/Hora:', formatarDataHora(movimento.dataHora));
  b.linha(`Operador: ${movimento.operador}`);
  b.linha(`Caixa ID: ${movimento.caixaId.slice(0, 8).toUpperCase()}`);
  b.linha(`Registro: ${movimento.id.slice(0, 8).toUpperCase()}`);
  b.separador('=');

  b.alinhar('CENTRO');
  b.linha(movimento.tipo === 'SANGRIA' ? 'VALOR RETIRADO' : 'VALOR');
  b.negrito(true)
    .tamanhoFonte(2, 2)
    .linha(formatarMoeda(movimento.valor))
    .tamanhoFonte(1, 1)
    .negrito(false);
  b.separador('=');

  b.alinhar('ESQUERDA');
  b.negrito(true).linha('Motivo / Descrição:').negrito(false);
  const desc = movimento.descricao?.trim() || (movimento.tipo === 'SANGRIA' ? 'Retirada / Sangria de caixa' : 'Movimento de caixa');
  for (const l of quebrarTexto(desc, colunas)) {
    b.linha(l);
  }

  // Assinaturas para controle físico de retirada/suprimento
  if (movimento.tipo === 'SANGRIA' || movimento.tipo === 'SUPRIMENTO') {
    b.alimentar(3);
    b.alinhar('CENTRO');
    b.linha('_'.repeat(Math.min(colunas - 2, 34)));
    b.linha('Assinatura do Operador');
    b.alimentar(3);
    b.linha('_'.repeat(Math.min(colunas - 2, 34)));
    b.linha(movimento.tipo === 'SANGRIA' ? 'Assinatura de Quem Recebeu' : 'Assinatura do Responsável');
  }

  b.separador('-');
  b.alinhar('CENTRO');
  b.linha('Controle interno de caixa.');
  b.alimentar(impressora.suportaCorte ? 4 : 3);
  if (impressora.protocolo === 'ESC_POS' && impressora.suportaCorte) {
    b.cortar(true);
  }

  return { buffer: b.build(), colunas };
}

/**
 * Gera Comprovante completo de Fechamento de Caixa em ESC/POS,
 * com resumo de entradas/saídas, esperado x contado, diferença e assinaturas.
 */
export function gerarComprovanteFechamentoCaixaEscPos(
  fechamento: DadosFechamentoCaixaCupom,
  impressora: ConfigImpressoraExecucao,
  loja: DadosLojaCupom
): { buffer: Buffer; colunas: number } {
  const colunas = obterColunasPorLargura(
    impressora.larguraPapel,
    impressora.fabricante,
    impressora.modelo
  );
  const b = new EscPosBuilder({ codePage: impressora.codePage, colunas });

  b.inicializar();
  b.selecionarCodePage(impressora.codePage);

  imprimirCabecalhoLoja(b, loja);
  b.separador('=');
  b.alinhar('CENTRO');
  b.negrito(true).linha('COMPROVANTE DE FECHAMENTO').negrito(false);
  b.linha('(RESUMO DE CAIXA)');
  b.linha('DOCUMENTO NÃO FISCAL');
  b.separador('-');

  b.alinhar('ESQUERDA');
  b.linha(`Caixa ID: ${fechamento.caixaId.slice(0, 8).toUpperCase()}`);
  b.linha(`Operador: ${fechamento.operador}`);
  b.linhaDupla('Abertura:', formatarDataHora(fechamento.aberturaEm));
  b.linhaDupla('Fechamento:', formatarDataHora(fechamento.fechamentoEm));
  b.separador('-');

  b.negrito(true).linha('RESUMO FINANCEIRO').negrito(false);
  b.linhaDupla('Fundo de Abertura:', formatarMoeda(fechamento.valorAbertura));
  b.linhaDupla('Vendas (Dinheiro):', `+ ${formatarMoeda(fechamento.totalVendas)}`);
  b.linhaDupla('Suprimentos:', `+ ${formatarMoeda(fechamento.totalSuprimentos)}`);
  b.linhaDupla('Sangrias (Retiradas):', `- ${formatarMoeda(fechamento.totalSangrias)}`);
  if (fechamento.totalDevolucoes > 0) {
    b.linhaDupla('Devoluções:', `- ${formatarMoeda(fechamento.totalDevolucoes)}`);
  }
  b.separador('=');

  b.linhaDupla('Valor Esperado:', formatarMoeda(fechamento.valorEsperado));
  b.negrito(true).tamanhoFonte(1, 2);
  b.linhaDupla('Valor Contado:', formatarMoeda(fechamento.valorContado));
  b.tamanhoFonte(1, 1).negrito(false);

  const difSinal = fechamento.diferenca > 0 ? '+ ' : fechamento.diferenca < 0 ? '- ' : '';
  const difStatus =
    Math.abs(fechamento.diferenca) < 0.005
      ? '(CONFERE)'
      : fechamento.diferenca > 0
      ? '(SOBRA)'
      : '(FALTA)';
  b.negrito(true).linhaDupla(`Diferença ${difStatus}:`, `${difSinal}${formatarMoeda(Math.abs(fechamento.diferenca))}`).negrito(false);

  if (fechamento.observacoes?.trim()) {
    b.separador('-');
    b.negrito(true).linha('Observações:').negrito(false);
    for (const l of quebrarTexto(fechamento.observacoes.trim(), colunas)) {
      b.linha(l);
    }
  }

  b.alimentar(3);
  b.alinhar('CENTRO');
  b.linha('_'.repeat(Math.min(colunas - 2, 34)));
  b.linha('Assinatura do Operador');
  b.alimentar(3);
  b.linha('_'.repeat(Math.min(colunas - 2, 34)));
  b.linha('Conferência / Responsável');

  b.separador('-');
  b.alinhar('CENTRO');
  b.linha('Controle interno de caixa.');
  b.alimentar(impressora.suportaCorte ? 4 : 3);
  if (impressora.protocolo === 'ESC_POS' && impressora.suportaCorte) {
    b.cortar(true);
  }

  return { buffer: b.build(), colunas };
}
