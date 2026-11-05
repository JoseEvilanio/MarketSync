import { Response } from 'express';
import { z } from 'zod';
import prisma from '../config/prisma';
import { AppError } from '../utils/AppError';
import { AuthRequest } from '../middlewares/auth.middleware';
import { registrarAuditoria } from '../utils/auditoria';

const itemSchema = z.object({
  produtoId: z.string().uuid(),
  quantidade: z.number().min(0.001),
  peso: z.number().optional(),
  valorKg: z.number().optional(),
  precoUnit: z.number().min(0),
  desconto: z.number().min(0).default(0),
});

const pagamentoSchema = z.object({
  formaPagamento: z.enum([
    'DINHEIRO',
    'PIX',
    'CARTAO_CREDITO',
    'CARTAO_DEBITO',
    'POS_DEBITO',
    'POS_CREDITO',
    'VALE',
    'VALE_ALIMENTACAO',
    'VALE_REFEICAO',
    'FIADO',
  ]),
  valor: z.number().min(0),
  ordem: z.number().optional(),
});

const vendaSchema = z.object({
  clienteId: z.string().uuid().optional(),
  caixaId: z.string().uuid().optional(),
  desconto: z.number().min(0).default(0),
  itens: z.array(itemSchema).min(1, 'A venda deve ter pelo menos 1 item'),
  pagamentos: z.array(pagamentoSchema).min(1, 'Informe pelo menos uma forma de pagamento'),
  observacoes: z.string().optional(),
});

export async function registrar(req: AuthRequest, res: Response): Promise<void> {
  const data = vendaSchema.parse(req.body);

  // Validação Estrita do Caixa (PRD Segurança PDV - Seções 3, 4, 22)
  let caixaIdFinal = data.caixaId;
  if (caixaIdFinal) {
    const caixaInformado = await prisma.caixa.findFirst({
      where: { id: caixaIdFinal },
      select: { id: true, status: true },
    });
    if (!caixaInformado || caixaInformado.status !== 'ABERTO') {
      throw new AppError(
        'O caixa está fechado. Abra o caixa para iniciar uma venda.',
        409,
        { code: 'CAIXA_FECHADO' }
      );
    }
  } else {
    // Buscar caixa aberto do operador logado
    const caixaOperador = await prisma.caixa.findFirst({
      where: { usuarioId: req.usuario!.id, status: 'ABERTO' },
      select: { id: true },
    });
    if (!caixaOperador) {
      throw new AppError(
        'O caixa está fechado. Abra o caixa para iniciar uma venda.',
        409,
        { code: 'CAIXA_FECHADO' }
      );
    }
    caixaIdFinal = caixaOperador.id;
  }

  const quantidadesPorProduto = new Map<string, number>();
  for (const item of data.itens) {
    quantidadesPorProduto.set(
      item.produtoId,
      (quantidadesPorProduto.get(item.produtoId) || 0) + item.quantidade
    );
  }

  // Calcular totais
  const subtotal = data.itens.reduce(
    (acc, item) => acc + item.precoUnit * item.quantidade - item.desconto,
    0
  );
  const total = subtotal - data.desconto;

  const totalPago = data.pagamentos.reduce((acc, p) => acc + p.valor, 0);
  if (totalPago < total) throw new AppError('Ainda existe saldo pendente.', 422);

  // Troco gerado estritamente para pagamentos em DINHEIRO
  const totalDinheiro = data.pagamentos
    .filter((p) => p.formaPagamento === 'DINHEIRO')
    .reduce((acc, p) => acc + p.valor, 0);
  const totalOutros = data.pagamentos
    .filter((p) => p.formaPagamento !== 'DINHEIRO')
    .reduce((acc, p) => acc + p.valor, 0);
  const saldoPosOutros = total - totalOutros;
  const troco = totalDinheiro > saldoPosOutros ? totalDinheiro - Math.max(0, saldoPosOutros) : 0;

  const formaPrincipal =
    data.pagamentos.length === 1 ? data.pagamentos[0].formaPagamento : 'MISTO';

  // Criar venda em transação
  const venda = await prisma.$transaction(async (tx) => {
    const novaVenda = await tx.venda.create({
      data: {
        usuarioId: req.usuario!.id,
        clienteId: data.clienteId,
        caixaId: caixaIdFinal,
        subtotal,
        desconto: data.desconto,
        total,
        formaPagamento: formaPrincipal as any,
        valorPago: totalPago,
        troco,
        observacoes: data.observacoes,
        status: 'CONCLUIDA',
        itens: {
          create: data.itens.map((item) => ({
            produtoId: item.produtoId,
            quantidade: item.quantidade,
            peso: item.peso,
            valorKg: item.valorKg,
            precoUnit: item.precoUnit,
            desconto: item.desconto,
            subtotal: item.precoUnit * item.quantidade - item.desconto,
          })),
        },
        pagamentos: {
          create: data.pagamentos.map((p, index) => ({
            formaPagamento: p.formaPagamento,
            valor: p.valor,
            ordem: p.ordem || index + 1,
          })),
        },
      },
      include: { itens: { include: { produto: true } }, pagamentos: true },
    });

    // A condição e a baixa são atômicas: vendas concorrentes não podem consumir
    // mais estoque do que o disponível, inclusive quando o produto aparece em
    // várias linhas do carrinho.
    for (const [produtoId, quantidade] of quantidadesPorProduto) {
      const baixa = await tx.produto.updateMany({
        where: {
          id: produtoId,
          deletedAt: null,
          ativo: true,
          estoqueAtual: { gte: quantidade },
        },
        data: { estoqueAtual: { decrement: quantidade } },
      });

      if (baixa.count !== 1) {
        const produto = await tx.produto.findUnique({
          where: { id: produtoId },
          select: { nome: true, ativo: true, deletedAt: true },
        });
        if (!produto || !produto.ativo || produto.deletedAt) {
          throw new AppError(`Produto não encontrado ou inativo (ID ${produtoId})`, 404);
        }
        throw new AppError(`Estoque insuficiente para: ${produto.nome}`, 422);
      }

      const produtoAtualizado = await tx.produto.findUnique({
        where: { id: produtoId },
        select: { estoqueAtual: true },
      });
      if (!produtoAtualizado) {
        throw new AppError(`Produto não encontrado (ID ${produtoId})`, 404);
      }
      const novoEstoque = produtoAtualizado.estoqueAtual;

      await tx.movimentoEstoque.create({
        data: {
          produtoId,
          tipo: 'SAIDA_VENDA',
          quantidade,
          saldoAntes: novoEstoque + quantidade,
          saldoDepois: novoEstoque,
          referencia: novaVenda.id,
          motivo: `Venda #${novaVenda.numero}`,
        },
      });
    }

    // Só a parte efetivamente recebida em dinheiro entra no saldo físico do caixa.
    const valorDinheiroNoCaixa = Math.max(0, totalDinheiro - troco);
    if (valorDinheiroNoCaixa > 0) {
      await tx.movimentoCaixa.create({
        data: {
          caixaId: caixaIdFinal!,
          usuarioId: req.usuario!.id,
          tipo: 'VENDA',
          valor: valorDinheiroNoCaixa,
          descricao: `Venda #${novaVenda.numero}`,
        },
      });
    }

    return novaVenda;
  });

  await registrarAuditoria({
    usuarioId: req.usuario!.id,
    acao: 'REGISTRAR_VENDA',
    tabela: 'vendas',
    registroId: venda.id,
  });

  res.status(201).json(venda);
}

export async function cancelar(req: AuthRequest, res: Response): Promise<void> {
  const { id } = req.params;
  const schema = z.object({ motivo: z.string().min(5) });
  const { motivo } = schema.parse(req.body);

  const venda = await prisma.venda.findFirst({
    where: { id, deletedAt: null },
    include: { itens: true, pagamentos: true },
  });
  if (!venda) throw new AppError('Venda não encontrada', 404);
  if (venda.status === 'CANCELADA') throw new AppError('Venda já cancelada', 409);

  await prisma.$transaction(async (tx) => {
    const cancelamento = await tx.venda.updateMany({
      where: { id, status: venda.status, deletedAt: null },
      data: { status: 'CANCELADA', deletedAt: new Date() },
    });
    if (cancelamento.count !== 1) {
      throw new AppError('A venda já foi cancelada ou alterada', 409);
    }

    // Estornar estoque
    for (const item of venda.itens) {
      const produto = await tx.produto.update({
        where: { id: item.produtoId },
        data: { estoqueAtual: { increment: item.quantidade } },
        select: { estoqueAtual: true },
      });
      const novoEstoque = produto.estoqueAtual;

      await tx.movimentoEstoque.create({
        data: {
          produtoId: item.produtoId,
          tipo: 'ENTRADA_DEVOLUCAO',
          quantidade: item.quantidade,
          saldoAntes: novoEstoque - item.quantidade,
          saldoDepois: novoEstoque,
          referencia: id,
          motivo: `Cancelamento venda #${venda.numero}: ${motivo}`,
        },
      });
    }

    const totalDinheiro = venda.pagamentos
      .filter((pagamento) => pagamento.formaPagamento === 'DINHEIRO')
      .reduce((total, pagamento) => total + Number(pagamento.valor), 0);
    const valorDevolvidoEmDinheiro = Math.max(
      0,
      Number((totalDinheiro - Number(venda.troco)).toFixed(2))
    );

    if (venda.caixaId && valorDevolvidoEmDinheiro > 0) {
      await tx.movimentoCaixa.create({
        data: {
          caixaId: venda.caixaId,
          usuarioId: req.usuario!.id,
          tipo: 'DEVOLUCAO',
          valor: valorDevolvidoEmDinheiro,
          descricao: `Devolução em dinheiro - cancelamento venda #${venda.numero}: ${motivo}`,
        },
      });
    }
  });

  await registrarAuditoria({
    usuarioId: req.usuario!.id,
    acao: 'CANCELAR_VENDA',
    tabela: 'vendas',
    registroId: id,
    dadosDepois: { motivo },
  });

  res.json({ mensagem: 'Venda cancelada com sucesso' });
}

export async function listar(req: AuthRequest, res: Response): Promise<void> {
  const { page = '1', limit = '20', dataInicio, dataFim, status } = req.query as any;
  const skip = (Number(page) - 1) * Number(limit);

  const where: any = { deletedAt: null };
  if (status) where.status = status;
  if (dataInicio || dataFim) {
    where.createdAt = {};
    if (dataInicio) where.createdAt.gte = new Date(dataInicio);
    if (dataFim) {
      const fim = new Date(dataFim);
      fim.setHours(23, 59, 59, 999);
      where.createdAt.lte = fim;
    }
  }

  const [vendas, total] = await Promise.all([
    prisma.venda.findMany({
      where,
      include: {
        usuario: { select: { nome: true } },
        cliente: { select: { nome: true } },
        itens: { include: { produto: { select: { nome: true } } } },
        pagamentos: true,
      },
      orderBy: { createdAt: 'desc' },
      skip,
      take: Number(limit),
    }),
    prisma.venda.count({ where }),
  ]);

  res.json({ data: vendas, total, page: Number(page), limit: Number(limit) });
}

export async function buscarPorId(req: AuthRequest, res: Response): Promise<void> {
  const venda = await prisma.venda.findFirst({
    where: { id: req.params.id, deletedAt: null },
    include: {
      usuario: { select: { nome: true } },
      cliente: true,
      itens: { include: { produto: true } },
      pagamentos: true,
    },
  });
  if (!venda) throw new AppError('Venda não encontrada', 404);
  res.json(venda);
}

export async function registrarAuditoriaEvento(req: AuthRequest, res: Response): Promise<void> {
  const schema = z.object({
    acao: z.string(),
    detalhes: z.record(z.any()).optional(),
  });
  const { acao, detalhes } = schema.parse(req.body);

  await registrarAuditoria({
    usuarioId: req.usuario?.id,
    acao,
    tabela: 'vendas',
    dadosDepois: detalhes,
  });

  res.status(201).json({ ok: true });
}
