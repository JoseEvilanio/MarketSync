import prisma from '../../config/prisma';
import { appConfig } from '../../config/appConfig';
import { AppError } from '../../utils/AppError';
import {
  gerarComprovanteFechamentoCaixaEscPos,
  gerarComprovanteMovimentoCaixaEscPos,
  gerarCupomVendaEscPos,
  DadosLojaCupom,
} from './cupons';
import { obterImpressoraPadrao, obterTransporte } from './impressora.service';
import {
  CodePage,
  ConfigImpressoraExecucao,
  ProtocoloImpressao,
  TipoConexao,
} from './types';

function mapearConfigExecucao(registro: any): ConfigImpressoraExecucao {
  return {
    id: registro.id,
    nome: registro.nome,
    fabricante: registro.fabricante,
    modelo: registro.modelo,
    tipoConexao: registro.tipoConexao as TipoConexao,
    protocolo: registro.protocolo as ProtocoloImpressao,
    larguraPapel: registro.larguraPapel === 58 ? 58 : 80,
    enderecoIp: registro.enderecoIp,
    porta: registro.porta,
    nomeDispositivo: registro.nomeDispositivo,
    estacao: registro.estacao,
    codePage: registro.codePage as CodePage,
    suportaCorte: Boolean(registro.suportaCorte),
    suportaQrCode: Boolean(registro.suportaQrCode),
    suportaStatus: Boolean(registro.suportaStatus),
    baudRate: registro.baudRate,
    padrao: Boolean(registro.padrao),
    ativo: Boolean(registro.ativo),
  };
}

async function carregarDadosLoja(): Promise<DadosLojaCupom> {
  const configs = await prisma.configuracao.findMany();
  const map = Object.fromEntries(configs.map((c) => [c.chave, c.valor]));

  return {
    nome:
      map.loja_nome ||
      map.NOME_ESTABELECIMENTO ||
      appConfig.empresa ||
      'MarketSync ERP',
    cnpj: map.loja_cnpj || map.CNPJ_ESTABELECIMENTO || undefined,
    endereco: map.loja_endereco || map.ENDERECO_ESTABELECIMENTO || undefined,
    cidade: [map.loja_bairro, map.loja_cidade].filter(Boolean).join(' - ') || undefined,
    telefone: map.loja_telefone || map.TELEFONE_ESTABELECIMENTO || undefined,
    cabecalho: map.CABECALHO_CUPOM || undefined,
    rodape: map.cupom_rodape || map.RODAPE_CUPOM || 'Volte sempre!',
    mostrarCnpj: (map.cupom_mostrar_cnpj ?? 'true') !== 'false',
  };
}

async function resolverImpressora(impressoraId?: string, estacao?: string) {
  if (impressoraId) {
    const especifica = await prisma.impressora.findFirst({
      where: { id: impressoraId, deletedAt: null, ativo: true },
    });
    if (!especifica) {
      throw new AppError('Impressora selecionada não encontrada ou inativa.', 404);
    }
    return especifica;
  }

  const padrao = await obterImpressoraPadrao(estacao);
  if (!padrao) {
    // Fallback: se só existir uma impressora ativa, usa ela apenas se não houver padrão?
    // Melhor exigir configuração clara de impressora padrão para previsibilidade.
    throw new AppError(
      'Nenhuma impressora padrão configurada. Defina uma impressora padrão em Configurações > Impressoras.',
      404
    );
  }
  return padrao;
}

export async function imprimirCupomVenda(params: {
  vendaId: string;
  usuarioId?: string;
  impressoraId?: string;
  estacao?: string;
}) {
  const inicio = Date.now();
  const venda = await prisma.venda.findFirst({
    where: { id: params.vendaId },
    include: {
      usuario: { select: { nome: true } },
      cliente: { select: { nome: true } },
      itens: {
        include: {
          produto: {
            select: { nome: true, codigoBarras: true, unidade: true },
          },
        },
      },
      pagamentos: { orderBy: { ordem: 'asc' } },
    },
  });

  if (!venda) {
    throw new AppError('Venda não encontrada.', 404);
  }

  const impDb = await resolverImpressora(params.impressoraId, params.estacao);
  const config = mapearConfigExecucao(impDb);
  const loja = await carregarDadosLoja();

  const { buffer, colunas } = gerarCupomVendaEscPos(
    {
      numero: venda.numero,
      dataHora: venda.createdAt,
      operador: venda.usuario?.nome || 'Operador',
      cliente: venda.cliente?.nome || null,
      status: venda.status,
      subtotal: Number(venda.subtotal),
      desconto: Number(venda.desconto),
      total: Number(venda.total),
      valorPago: Number(venda.valorPago),
      troco: Number(venda.troco),
      observacoes: venda.observacoes,
      itens: venda.itens.map((i) => ({
        codigo: i.produto?.codigoBarras || null,
        descricao: i.produto?.nome || 'Produto',
        quantidade: Number(i.quantidade),
        unidade: i.produto?.unidade || 'UN',
        peso: i.peso !== null ? Number(i.peso) : null,
        precoUnit: Number(i.precoUnit),
        desconto: Number(i.desconto),
        subtotal: Number(i.subtotal),
      })),
      pagamentos: venda.pagamentos.map((p) => ({
        formaPagamento: p.formaPagamento,
        valor: Number(p.valor),
      })),
    },
    config,
    loja
  );

  const transporte = obterTransporte(config.tipoConexao);
  const res = await transporte.enviarDados(config, buffer, {
    timeoutMs: config.tipoConexao === 'ETHERNET' ? 6000 : 12000,
    consultarStatus: true,
    nomeDocumento: `MarketSync - Cupom Venda #${venda.numero}`,
  });

  // Log técnico SEM dados de cliente ou itens
  await prisma.logImpressora
    .create({
      data: {
        impressoraId: config.id,
        usuarioId: params.usuarioId,
        operacao: 'CUPOM_TESTE', // enum existente — evita migration adicional desnecessária
        sucesso: res.sucesso,
        codigoResultado: res.codigo,
        mensagem: `[Cupom venda #${venda.numero}] ${res.mensagem}`.slice(0, 500),
        detalhes: {
          tipoDocumento: 'CUPOM_VENDA',
          bytesEnviados: res.bytesEnviados,
          larguraPapel: config.larguraPapel,
          colunas,
        },
        duracaoMs: Date.now() - inicio,
      },
    })
    .catch(() => undefined);

  return {
    sucesso: res.sucesso,
    codigoResultado: res.codigo,
    mensagem: res.mensagem,
    impressora: { id: config.id, nome: config.nome, modelo: config.modelo },
    bytesEnviados: res.bytesEnviados,
    duracaoMs: Date.now() - inicio,
    avisoLimitacao: res.limitacaoConfirmacao,
  };
}

export async function imprimirComprovanteMovimentoCaixa(params: {
  movimentoId: string;
  usuarioId?: string;
  impressoraId?: string;
  estacao?: string;
}) {
  const inicio = Date.now();
  const mov = await prisma.movimentoCaixa.findFirst({
    where: { id: params.movimentoId },
    include: {
      usuario: { select: { nome: true } },
      caixa: { select: { id: true, aberturaEm: true } },
    },
  });

  if (!mov) {
    throw new AppError('Movimento de caixa não encontrado.', 404);
  }
  if (!['SANGRIA', 'SUPRIMENTO', 'ABERTURA', 'FECHAMENTO'].includes(mov.tipo)) {
    throw new AppError('Este tipo de movimento não gera comprovante de caixa.', 422);
  }

  const impDb = await resolverImpressora(params.impressoraId, params.estacao);
  const config = mapearConfigExecucao(impDb);
  const loja = await carregarDadosLoja();

  const { buffer, colunas } =
    mov.tipo === 'FECHAMENTO'
      ? await (async () => {
          const caixaCompleto = await prisma.caixa.findFirst({
            where: { id: mov.caixaId },
            include: { usuario: { select: { nome: true } }, movimentos: true },
          });
          if (!caixaCompleto) {
            return gerarComprovanteMovimentoCaixaEscPos(
              {
                id: mov.id,
                tipo: 'FECHAMENTO',
                valor: Number(mov.valor),
                descricao: mov.descricao,
                dataHora: mov.createdAt,
                operador: mov.usuario?.nome || 'Operador',
                caixaId: mov.caixaId,
                caixaAberturaEm: mov.caixa?.aberturaEm || null,
              },
              config,
              loja
            );
          }
          const soma = (tipo: string) =>
            caixaCompleto.movimentos
              .filter((m) => m.tipo === tipo)
              .reduce((a, m) => a + Number(m.valor), 0);
          const totalVendas = soma('VENDA');
          const totalSuprimentos = soma('SUPRIMENTO');
          const totalSangrias = soma('SANGRIA');
          const totalDevolucoes = soma('DEVOLUCAO');
          const valorAbertura = Number(caixaCompleto.valorAbertura);
          const valorEsperado =
            caixaCompleto.valorEsperado !== null
              ? Number(caixaCompleto.valorEsperado)
              : valorAbertura + totalVendas + totalSuprimentos - totalSangrias - totalDevolucoes;
          const valorContado =
            caixaCompleto.valorContado !== null ? Number(caixaCompleto.valorContado) : Number(mov.valor);
          const diferenca =
            caixaCompleto.diferenca !== null
              ? Number(caixaCompleto.diferenca)
              : valorContado - valorEsperado;
          return gerarComprovanteFechamentoCaixaEscPos(
            {
              caixaId: caixaCompleto.id,
              operador: caixaCompleto.usuario?.nome || mov.usuario?.nome || 'Operador',
              aberturaEm: caixaCompleto.aberturaEm,
              fechamentoEm: caixaCompleto.fechamentoEm || mov.createdAt,
              valorAbertura,
              totalVendas,
              totalSuprimentos,
              totalSangrias,
              totalDevolucoes,
              valorEsperado,
              valorContado,
              diferenca,
              observacoes: caixaCompleto.observacoes,
            },
            config,
            loja
          );
        })()
      : gerarComprovanteMovimentoCaixaEscPos(
          {
            id: mov.id,
            tipo: mov.tipo as 'SANGRIA' | 'SUPRIMENTO' | 'ABERTURA' | 'FECHAMENTO',
            valor: Number(mov.valor),
            descricao: mov.descricao,
            dataHora: mov.createdAt,
            operador: mov.usuario?.nome || 'Operador',
            caixaId: mov.caixaId,
            caixaAberturaEm: mov.caixa?.aberturaEm || null,
          },
          config,
          loja
        );

  const transporte = obterTransporte(config.tipoConexao);
  const res = await transporte.enviarDados(config, buffer, {
    timeoutMs: config.tipoConexao === 'ETHERNET' ? 6000 : 12000,
    consultarStatus: true,
    nomeDocumento: `MarketSync - Comprovante ${mov.tipo}`,
  });

  await prisma.logImpressora
    .create({
      data: {
        impressoraId: config.id,
        usuarioId: params.usuarioId,
        operacao: 'CUPOM_TESTE',
        sucesso: res.sucesso,
        codigoResultado: res.codigo,
        mensagem: `[Comprovante ${mov.tipo}] ${res.mensagem}`.slice(0, 500),
        detalhes: {
          tipoDocumento: `COMPROVANTE_${mov.tipo}`,
          bytesEnviados: res.bytesEnviados,
          larguraPapel: config.larguraPapel,
          colunas,
        },
        duracaoMs: Date.now() - inicio,
      },
    })
    .catch(() => undefined);

  return {
    sucesso: res.sucesso,
    codigoResultado: res.codigo,
    mensagem: res.mensagem,
    impressora: { id: config.id, nome: config.nome, modelo: config.modelo },
    bytesEnviados: res.bytesEnviados,
    duracaoMs: Date.now() - inicio,
    avisoLimitacao: res.limitacaoConfirmacao,
  };
}

export async function imprimirComprovanteFechamentoCaixa(params: {
  caixaId: string;
  usuarioId?: string;
  impressoraId?: string;
  estacao?: string;
}) {
  const inicio = Date.now();
  const caixa = await prisma.caixa.findFirst({
    where: { id: params.caixaId },
    include: {
      usuario: { select: { nome: true } },
      movimentos: true,
    },
  });

  if (!caixa) {
    throw new AppError('Caixa não encontrado.', 404);
  }
  if (caixa.status !== 'FECHADO') {
    throw new AppError('Este caixa ainda está aberto.', 422);
  }

  const soma = (tipo: string) =>
    caixa.movimentos
      .filter((m) => m.tipo === tipo)
      .reduce((a, m) => a + Number(m.valor), 0);

  const valorAbertura = Number(caixa.valorAbertura);
  const totalVendas = soma('VENDA');
  const totalSuprimentos = soma('SUPRIMENTO');
  const totalSangrias = soma('SANGRIA');
  const totalDevolucoes = soma('DEVOLUCAO');
  const valorEsperado =
    caixa.valorEsperado !== null
      ? Number(caixa.valorEsperado)
      : valorAbertura + totalVendas + totalSuprimentos - totalSangrias - totalDevolucoes;
  const valorContado = caixa.valorContado !== null ? Number(caixa.valorContado) : valorEsperado;
  const diferenca =
    caixa.diferenca !== null ? Number(caixa.diferenca) : valorContado - valorEsperado;

  const impDb = await resolverImpressora(params.impressoraId, params.estacao);
  const config = mapearConfigExecucao(impDb);
  const loja = await carregarDadosLoja();

  const { buffer, colunas } = gerarComprovanteFechamentoCaixaEscPos(
    {
      caixaId: caixa.id,
      operador: caixa.usuario?.nome || 'Operador',
      aberturaEm: caixa.aberturaEm,
      fechamentoEm: caixa.fechamentoEm || new Date(),
      valorAbertura,
      totalVendas,
      totalSuprimentos,
      totalSangrias,
      totalDevolucoes,
      valorEsperado,
      valorContado,
      diferenca,
      observacoes: caixa.observacoes,
    },
    config,
    loja
  );

  const transporte = obterTransporte(config.tipoConexao);
  const res = await transporte.enviarDados(config, buffer, {
    timeoutMs: config.tipoConexao === 'ETHERNET' ? 6000 : 12000,
    consultarStatus: true,
    nomeDocumento: `MarketSync - Fechamento Caixa ${caixa.id.slice(0, 8)}`,
  });

  await prisma.logImpressora
    .create({
      data: {
        impressoraId: config.id,
        usuarioId: params.usuarioId,
        operacao: 'CUPOM_TESTE',
        sucesso: res.sucesso,
        codigoResultado: res.codigo,
        mensagem: `[Comprovante FECHAMENTO] ${res.mensagem}`.slice(0, 500),
        detalhes: {
          tipoDocumento: 'COMPROVANTE_FECHAMENTO',
          bytesEnviados: res.bytesEnviados,
          larguraPapel: config.larguraPapel,
          colunas,
        },
        duracaoMs: Date.now() - inicio,
      },
    })
    .catch(() => undefined);

  return {
    sucesso: res.sucesso,
    codigoResultado: res.codigo,
    mensagem: res.mensagem,
    impressora: { id: config.id, nome: config.nome, modelo: config.modelo },
    bytesEnviados: res.bytesEnviados,
    duracaoMs: Date.now() - inicio,
    avisoLimitacao: res.limitacaoConfirmacao,
  };
}
