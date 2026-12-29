import { Response } from 'express';
import { z } from 'zod';
import { AuthRequest } from '../middlewares/auth.middleware';
import { registrarAuditoria } from '../utils/auditoria';
import prisma from '../config/prisma';
import { AppError } from '../utils/AppError';
import {
  atualizarImpressora,
  buscarImpressoraPorId,
  criarImpressora,
  definirImpressoraPadrao,
  imprimirCupomTeste,
  listarImpressoras,
  listarLogsImpressora,
  localizarImpressorasSistema,
  obterImpressoraPadrao,
  removerImpressora,
  testarComunicacaoImpressora,
} from '../services/impressoras/impressora.service';
import {
  listarCatalogoModelos,
  listarFabricantes,
} from '../services/impressoras/printer-registry';
import {
  validarEnderecoIpOuHost,
  validarPortaTcp,
} from '../services/impressoras/transports/ethernet.transport';
import {
  imprimirComprovanteFechamentoCaixa,
  imprimirComprovanteMovimentoCaixa,
  imprimirCupomVenda,
} from '../services/impressoras/impressao-documentos.service';

const impressoraBaseSchema = z.object({
  nome: z.string().trim().min(2, 'Informe um nome com ao menos 2 caracteres').max(80),
  fabricante: z.string().trim().min(1, 'Informe o fabricante').max(60),
  modelo: z.string().trim().min(1, 'Informe o modelo').max(80),
  tipoConexao: z.enum(['USB', 'ETHERNET', 'SERIAL']),
  protocolo: z.enum(['ESC_POS', 'GENERICO']).optional(),
  larguraPapel: z.union([z.literal(58), z.literal(80)]).optional(),
  enderecoIp: z.string().trim().max(120).optional().nullable(),
  porta: z.number().int().min(1).max(65535).optional().nullable(),
  nomeDispositivo: z.string().trim().max(200).optional().nullable(),
  estacao: z.string().trim().max(60).optional().nullable(),
  codePage: z.enum(['PC850', 'PC860', 'WINDOWS_1252']).optional(),
  suportaCorte: z.boolean().optional(),
  suportaQrCode: z.boolean().optional(),
  suportaStatus: z.boolean().optional(),
  baudRate: z.number().int().min(1200).max(230400).optional().nullable(),
  padrao: z.boolean().optional(),
  ativo: z.boolean().optional(),
  observacoes: z.string().trim().max(500).optional().nullable(),
});

const criarImpressoraSchema = impressoraBaseSchema.superRefine((d, ctx) => {
  if (d.tipoConexao === 'ETHERNET') {
    if (!validarEnderecoIpOuHost(d.enderecoIp)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['enderecoIp'],
        message: 'Informe um endereço IP ou hostname válido para impressora Ethernet.',
      });
    }
    const porta = d.porta ?? 9100;
    if (!validarPortaTcp(porta)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['porta'],
        message: 'Informe uma porta TCP válida (1 a 65535).',
      });
    }
  } else if (!d.nomeDispositivo?.trim()) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['nomeDispositivo'],
      message:
        d.tipoConexao === 'USB'
          ? 'Informe o nome da impressora no sistema (ou clique em Localizar Impressoras).'
          : 'Informe a porta serial (ex: COM1, COM3).',
    });
  }
});

const atualizarImpressoraSchema = impressoraBaseSchema.partial();

const idParamSchema = z.object({
  id: z.string().uuid('ID de impressora inválido'),
});

export async function listar(_req: AuthRequest, res: Response): Promise<void> {
  const impressoras = await listarImpressoras();
  res.json(impressoras);
}

export async function buscarCatalogo(_req: AuthRequest, res: Response): Promise<void> {
  res.json({
    fabricantes: listarFabricantes(),
    modelos: listarCatalogoModelos(),
  });
}

export async function descobrir(req: AuthRequest, res: Response): Promise<void> {
  const resultado = await localizarImpressorasSistema(req.usuario?.id);
  res.json(resultado);
}

export async function obterPadrao(req: AuthRequest, res: Response): Promise<void> {
  const estacao = typeof req.query.estacao === 'string' ? req.query.estacao : undefined;
  const impressora = await obterImpressoraPadrao(estacao);
  if (!impressora) {
    res.status(404).json({ erro: 'Nenhuma impressora padrão configurada.' });
    return;
  }
  res.json(impressora);
}

export async function buscarPorId(req: AuthRequest, res: Response): Promise<void> {
  const { id } = idParamSchema.parse(req.params);
  const impressora = await buscarImpressoraPorId(id);
  res.json(impressora);
}

export async function criar(req: AuthRequest, res: Response): Promise<void> {
  const data = criarImpressoraSchema.parse(req.body);
  const nova = await criarImpressora(data, req.usuario?.id);

  await registrarAuditoria({
    usuarioId: req.usuario?.id,
    acao: 'CRIAR_IMPRESSORA',
    tabela: 'impressoras',
    registroId: nova.id,
    dadosDepois: {
      nome: nova.nome,
      fabricante: nova.fabricante,
      modelo: nova.modelo,
      tipoConexao: nova.tipoConexao,
      larguraPapel: nova.larguraPapel,
      padrao: nova.padrao,
    },
    ip: req.ip,
  });

  res.status(201).json(nova);
}

export async function atualizar(req: AuthRequest, res: Response): Promise<void> {
  const { id } = idParamSchema.parse(req.params);
  const data = atualizarImpressoraSchema.parse(req.body);

  if (data.tipoConexao === 'ETHERNET' && data.enderecoIp !== undefined && !validarEnderecoIpOuHost(data.enderecoIp)) {
    throw new AppError('Endereço IP ou hostname inválido.', 422);
  }

  const atualizada = await atualizarImpressora(id, data, req.usuario?.id);

  await registrarAuditoria({
    usuarioId: req.usuario?.id,
    acao: 'ATUALIZAR_IMPRESSORA',
    tabela: 'impressoras',
    registroId: id,
    dadosDepois: {
      nome: atualizada.nome,
      tipoConexao: atualizada.tipoConexao,
      ativo: atualizada.ativo,
      padrao: atualizada.padrao,
    },
    ip: req.ip,
  });

  res.json(atualizada);
}

export async function definirPadrao(req: AuthRequest, res: Response): Promise<void> {
  const { id } = idParamSchema.parse(req.params);
  const atualizada = await definirImpressoraPadrao(id, req.usuario?.id);
  res.json(atualizada);
}

export async function remover(req: AuthRequest, res: Response): Promise<void> {
  const { id } = idParamSchema.parse(req.params);
  await removerImpressora(id, req.usuario?.id);

  await registrarAuditoria({
    usuarioId: req.usuario?.id,
    acao: 'REMOVER_IMPRESSORA',
    tabela: 'impressoras',
    registroId: id,
    ip: req.ip,
  });

  res.status(204).send();
}

export async function testarComunicacao(req: AuthRequest, res: Response): Promise<void> {
  const { id } = idParamSchema.parse(req.params);
  const resultado = await testarComunicacaoImpressora(id, req.usuario?.id);
  res.json(resultado);
}

export async function cupomTeste(req: AuthRequest, res: Response): Promise<void> {
  const { id } = idParamSchema.parse(req.params);
  const resultado = await imprimirCupomTeste(id, req.usuario?.id);
  res.json(resultado);
}

export async function listarLogs(req: AuthRequest, res: Response): Promise<void> {
  const impressoraId =
    typeof req.query.impressoraId === 'string' && req.query.impressoraId.trim()
      ? z.string().uuid().parse(req.query.impressoraId)
      : undefined;
  const limit = req.query.limit ? Number(req.query.limit) : 50;
  const logs = await listarLogsImpressora({
    impressoraId,
    limit: Number.isFinite(limit) ? limit : 50,
  });
  res.json(logs);
}

export async function marcarHomologacao(req: AuthRequest, res: Response): Promise<void> {
  const { id } = idParamSchema.parse(req.params);
  const schema = z.object({
    nivelHomologacao: z.enum(['COMPATIVEL_PROTOCOLO', 'TESTADO_SISTEMA', 'HOMOLOGADO_FISICO']),
    observacao: z.string().trim().max(400).optional(),
  });
  const body = schema.parse(req.body);
  const atual = await buscarImpressoraPorId(id);

  const atualizada = await prisma.impressora.update({
    where: { id },
    data: {
      nivelHomologacao: body.nivelHomologacao,
      ...(body.observacao ? { observacoes: body.observacao } : {}),
    },
  });

  await prisma.logImpressora.create({
    data: {
      impressoraId: id,
      usuarioId: req.usuario?.id,
      operacao: 'STATUS',
      sucesso: true,
      codigoResultado: `HOMOLOGACAO_${body.nivelHomologacao}`,
      mensagem: `Nível de homologação atualizado manualmente de ${atual.nivelHomologacao} para ${body.nivelHomologacao}.`,
    },
  });

  res.json(atualizada);
}

const opcoesImpressaoSchema = z.object({
  impressoraId: z.string().uuid().optional(),
  estacao: z.string().trim().max(60).optional(),
});

export async function imprimirVenda(req: AuthRequest, res: Response): Promise<void> {
  const { vendaId } = z.object({ vendaId: z.string().uuid('ID de venda inválido') }).parse(req.params);
  const body = opcoesImpressaoSchema.parse(req.body ?? {});
  const resultado = await imprimirCupomVenda({
    vendaId,
    usuarioId: req.usuario?.id,
    impressoraId: body.impressoraId,
    estacao: body.estacao,
  });
  res.json(resultado);
}

export async function imprimirMovimentoCaixa(req: AuthRequest, res: Response): Promise<void> {
  const { movimentoId } = z
    .object({ movimentoId: z.string().uuid('ID de movimento inválido') })
    .parse(req.params);
  const body = opcoesImpressaoSchema.parse(req.body ?? {});
  const resultado = await imprimirComprovanteMovimentoCaixa({
    movimentoId,
    usuarioId: req.usuario?.id,
    impressoraId: body.impressoraId,
    estacao: body.estacao,
  });
  res.json(resultado);
}

export async function imprimirFechamentoCaixa(req: AuthRequest, res: Response): Promise<void> {
  const { caixaId } = z
    .object({ caixaId: z.string().uuid('ID de caixa inválido') })
    .parse(req.params);
  const body = opcoesImpressaoSchema.parse(req.body ?? {});
  const resultado = await imprimirComprovanteFechamentoCaixa({
    caixaId,
    usuarioId: req.usuario?.id,
    impressoraId: body.impressoraId,
    estacao: body.estacao,
  });
  res.json(resultado);
}
