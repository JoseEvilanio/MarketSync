import prisma from '../../config/prisma';
import { appConfig } from '../../config/appConfig';
import { AppError } from '../../utils/AppError';
import { logEvent } from '../../utils/logger';
import { gerarCupomTesteEscPos } from './escpos';
import { buscarModeloCatalogo } from './printer-registry';
import { EthernetTransport } from './transports/ethernet.transport';
import {
  WindowsSpoolerTransport,
  descobrirImpressorasDoSistema,
} from './transports/windows-spooler.transport';
import { SerialTransport } from './transports/serial.transport';
import {
  CodePage,
  ConfigImpressoraExecucao,
  EtapaTesteComunicacao,
  PrinterTransport,
  ProtocoloImpressao,
  ResultadoImpressaoCupomTeste,
  ResultadoTesteComunicacao,
  StatusConexao,
  TipoConexao,
} from './types';

const transportes: Record<TipoConexao, PrinterTransport> = {
  ETHERNET: new EthernetTransport(),
  USB: new WindowsSpoolerTransport(),
  SERIAL: new SerialTransport(),
};

export function obterTransporte(tipo: TipoConexao): PrinterTransport {
  return transportes[tipo];
}

function paraConfigExecucao(registro: any): ConfigImpressoraExecucao {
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

/**
 * Registra log diagnóstico operacional SEM armazenar dados de clientes,
 * vendas ou documentos fiscais.
 */
async function registrarLogDiagnostico(params: {
  impressoraId?: string;
  usuarioId?: string;
  operacao: 'TESTE_COMUNICACAO' | 'CUPOM_TESTE' | 'DESCOBERTA' | 'CADASTRO' | 'EDICAO' | 'STATUS';
  sucesso: boolean;
  codigoResultado: string;
  mensagem: string;
  detalhes?: Record<string, unknown>;
  duracaoMs?: number;
}): Promise<void> {
  try {
    await prisma.logImpressora.create({
      data: {
        impressoraId: params.impressoraId,
        usuarioId: params.usuarioId,
        operacao: params.operacao,
        sucesso: params.sucesso,
        codigoResultado: params.codigoResultado,
        mensagem: params.mensagem.slice(0, 500),
        detalhes: params.detalhes as any,
        duracaoMs: params.duracaoMs,
      },
    });
  } catch (err) {
    logEvent({
      nivel: 'warn',
      modulo: 'impressoras',
      mensagem: `Falha ao persistir log diagnóstico de impressora: ${(err as Error).message}`,
    });
  }
}

export interface DadosImpressoraInput {
  nome: string;
  fabricante: string;
  modelo: string;
  tipoConexao: TipoConexao;
  protocolo?: ProtocoloImpressao;
  larguraPapel?: 58 | 80;
  enderecoIp?: string | null;
  porta?: number | null;
  nomeDispositivo?: string | null;
  estacao?: string | null;
  codePage?: CodePage;
  suportaCorte?: boolean;
  suportaQrCode?: boolean;
  suportaStatus?: boolean;
  baudRate?: number | null;
  padrao?: boolean;
  ativo?: boolean;
  observacoes?: string | null;
}

export async function listarImpressoras() {
  return prisma.impressora.findMany({
    where: { deletedAt: null },
    orderBy: [{ padrao: 'desc' }, { ativo: 'desc' }, { nome: 'asc' }],
  });
}

export async function buscarImpressoraPorId(id: string) {
  const impressora = await prisma.impressora.findFirst({
    where: { id, deletedAt: null },
  });
  if (!impressora) {
    throw new AppError('Impressora não encontrada', 404);
  }
  return impressora;
}

/**
 * Seleciona automaticamente a impressora padrão ativa (para futura integração
 * com o PDV e outros módulos). Prioriza a estação informada e faz fallback
 * para a impressora padrão global.
 */
export async function obterImpressoraPadrao(estacao?: string) {
  if (estacao?.trim()) {
    const porEstacao = await prisma.impressora.findFirst({
      where: {
        deletedAt: null,
        ativo: true,
        padrao: true,
        estacao: estacao.trim(),
      },
    });
    if (porEstacao) return porEstacao;
  }

  return prisma.impressora.findFirst({
    where: {
      deletedAt: null,
      ativo: true,
      padrao: true,
    },
    orderBy: { updatedAt: 'desc' },
  });
}

export async function criarImpressora(dados: DadosImpressoraInput, usuarioId?: string) {
  const modeloCat = buscarModeloCatalogo(dados.fabricante, dados.modelo);
  const estacaoLimpa = dados.estacao?.trim() || null;

  const nova = await prisma.$transaction(async (tx) => {
    if (dados.padrao) {
      await tx.impressora.updateMany({
        where: { deletedAt: null, estacao: estacaoLimpa },
        data: { padrao: false },
      });
    }

    return tx.impressora.create({
      data: {
        nome: dados.nome.trim(),
        fabricante: dados.fabricante.trim(),
        modelo: dados.modelo.trim(),
        tipoConexao: dados.tipoConexao,
        protocolo: dados.protocolo ?? modeloCat?.protocolo ?? 'ESC_POS',
        larguraPapel: dados.larguraPapel ?? modeloCat?.capacidades.larguraPapelPadrao ?? 80,
        enderecoIp: dados.tipoConexao === 'ETHERNET' ? dados.enderecoIp?.trim() || null : null,
        porta:
          dados.tipoConexao === 'ETHERNET'
            ? dados.porta ?? modeloCat?.capacidades.portaEthernetPadrao ?? 9100
            : null,
        nomeDispositivo:
          dados.tipoConexao !== 'ETHERNET' ? dados.nomeDispositivo?.trim() || null : null,
        estacao: estacaoLimpa,
        codePage: dados.codePage ?? modeloCat?.capacidades.codePagePadrao ?? 'PC850',
        suportaCorte: dados.suportaCorte ?? modeloCat?.capacidades.suportaCorte ?? true,
        suportaQrCode: dados.suportaQrCode ?? modeloCat?.capacidades.suportaQrCode ?? true,
        suportaStatus: dados.suportaStatus ?? modeloCat?.capacidades.suportaStatus ?? false,
        baudRate: dados.tipoConexao === 'SERIAL' ? dados.baudRate ?? 9600 : null,
        padrao: Boolean(dados.padrao),
        ativo: dados.ativo ?? true,
        // Sempre começa como COMPATIVEL_PROTOCOLO até validação real!
        nivelHomologacao: 'COMPATIVEL_PROTOCOLO',
        statusConexao: 'NAO_TESTADA',
        observacoes: dados.observacoes?.trim() || null,
      },
    });
  });

  await registrarLogDiagnostico({
    impressoraId: nova.id,
    usuarioId,
    operacao: 'CADASTRO',
    sucesso: true,
    codigoResultado: 'CADASTRADA',
    mensagem: `Impressora "${nova.nome}" cadastrada (${nova.fabricante} ${nova.modelo} / ${nova.tipoConexao}).`,
    detalhes: {
      fabricante: nova.fabricante,
      modelo: nova.modelo,
      tipoConexao: nova.tipoConexao,
      larguraPapel: nova.larguraPapel,
      padrao: nova.padrao,
      estacao: nova.estacao,
    },
  });

  return nova;
}

export async function atualizarImpressora(
  id: string,
  dados: Partial<DadosImpressoraInput>,
  usuarioId?: string
) {
  const atual = await buscarImpressoraPorId(id);
  const tipoFinal = dados.tipoConexao ?? (atual.tipoConexao as TipoConexao);
  const estacaoFinal =
    dados.estacao !== undefined ? dados.estacao?.trim() || null : atual.estacao;

  const atualizada = await prisma.$transaction(async (tx) => {
    if (dados.padrao === true) {
      await tx.impressora.updateMany({
        where: { deletedAt: null, estacao: estacaoFinal, NOT: { id } },
        data: { padrao: false },
      });
    }

    return tx.impressora.update({
      where: { id },
      data: {
        ...(dados.nome !== undefined ? { nome: dados.nome.trim() } : {}),
        ...(dados.fabricante !== undefined ? { fabricante: dados.fabricante.trim() } : {}),
        ...(dados.modelo !== undefined ? { modelo: dados.modelo.trim() } : {}),
        ...(dados.tipoConexao !== undefined ? { tipoConexao: dados.tipoConexao } : {}),
        ...(dados.protocolo !== undefined ? { protocolo: dados.protocolo } : {}),
        ...(dados.larguraPapel !== undefined ? { larguraPapel: dados.larguraPapel } : {}),
        enderecoIp:
          tipoFinal === 'ETHERNET'
            ? dados.enderecoIp !== undefined
              ? dados.enderecoIp?.trim() || null
              : atual.enderecoIp
            : null,
        porta:
          tipoFinal === 'ETHERNET'
            ? dados.porta !== undefined
              ? dados.porta ?? 9100
              : atual.porta ?? 9100
            : null,
        nomeDispositivo:
          tipoFinal !== 'ETHERNET'
            ? dados.nomeDispositivo !== undefined
              ? dados.nomeDispositivo?.trim() || null
              : atual.nomeDispositivo
            : null,
        estacao: estacaoFinal,
        ...(dados.codePage !== undefined ? { codePage: dados.codePage } : {}),
        ...(dados.suportaCorte !== undefined ? { suportaCorte: dados.suportaCorte } : {}),
        ...(dados.suportaQrCode !== undefined ? { suportaQrCode: dados.suportaQrCode } : {}),
        ...(dados.suportaStatus !== undefined ? { suportaStatus: dados.suportaStatus } : {}),
        baudRate:
          tipoFinal === 'SERIAL'
            ? dados.baudRate !== undefined
              ? dados.baudRate ?? 9600
              : atual.baudRate ?? 9600
            : null,
        ...(dados.padrao !== undefined ? { padrao: dados.padrao } : {}),
        ...(dados.ativo !== undefined ? { ativo: dados.ativo } : {}),
        ...(dados.observacoes !== undefined ? { observacoes: dados.observacoes?.trim() || null } : {}),
      },
    });
  });

  await registrarLogDiagnostico({
    impressoraId: atualizada.id,
    usuarioId,
    operacao: 'EDICAO',
    sucesso: true,
    codigoResultado: 'ATUALIZADA',
    mensagem: `Configurações da impressora "${atualizada.nome}" atualizadas.`,
  });

  return atualizada;
}

export async function definirImpressoraPadrao(id: string, usuarioId?: string) {
  const atual = await buscarImpressoraPorId(id);
  if (!atual.ativo) {
    throw new AppError('Não é possível definir uma impressora inativa como padrão.', 422);
  }

  const atualizada = await prisma.$transaction(async (tx) => {
    await tx.impressora.updateMany({
      where: { deletedAt: null, estacao: atual.estacao, NOT: { id } },
      data: { padrao: false },
    });
    return tx.impressora.update({
      where: { id },
      data: { padrao: true },
    });
  });

  await registrarLogDiagnostico({
    impressoraId: id,
    usuarioId,
    operacao: 'EDICAO',
    sucesso: true,
    codigoResultado: 'PADRAO_DEFINIDA',
    mensagem: `Impressora "${atualizada.nome}" definida como padrão${atualizada.estacao ? ` da estação "${atualizada.estacao}"` : ' global'}.`,
  });

  return atualizada;
}

export async function removerImpressora(id: string, usuarioId?: string) {
  const atual = await buscarImpressoraPorId(id);
  await prisma.impressora.update({
    where: { id },
    data: { deletedAt: new Date(), ativo: false, padrao: false },
  });

  await registrarLogDiagnostico({
    impressoraId: id,
    usuarioId,
    operacao: 'EDICAO',
    sucesso: true,
    codigoResultado: 'REMOVIDA',
    mensagem: `Impressora "${atual.nome}" removida (desativada).`,
  });
}

/**
 * Executa descoberta real de impressoras no sistema operacional.
 */
export async function localizarImpressorasSistema(usuarioId?: string) {
  const inicio = Date.now();
  const resultado = await descobrirImpressorasDoSistema();

  await registrarLogDiagnostico({
    usuarioId,
    operacao: 'DESCOBERTA',
    sucesso: true,
    codigoResultado: 'DESCOBERTA_CONCLUIDA',
    mensagem: `${resultado.impressoras.length} impressora(s) localizada(s) no sistema (${resultado.plataforma}).`,
    duracaoMs: Date.now() - inicio,
    detalhes: { quantidade: resultado.impressoras.length, plataforma: resultado.plataforma },
  });

  return resultado;
}

/**
 * Executa o Teste de Comunicação completo em 6 etapas reais.
 * Nunca simula sucesso nem confunde conexão TCP com impressão física.
 */
export async function testarComunicacaoImpressora(
  id: string,
  usuarioId?: string
): Promise<ResultadoTesteComunicacao> {
  const inicio = Date.now();
  const registro = await buscarImpressoraPorId(id);
  const config = paraConfigExecucao(registro);
  const etapas: EtapaTesteComunicacao[] = [];

  // Etapa 1: Verificar se a impressora está configurada corretamente
  const pendenciasConfig: string[] = [];
  if (!config.ativo) pendenciasConfig.push('impressora está desativada');
  if (config.tipoConexao === 'ETHERNET' && !config.enderecoIp) {
    pendenciasConfig.push('endereço IP não informado');
  }
  if (config.tipoConexao !== 'ETHERNET' && !config.nomeDispositivo) {
    pendenciasConfig.push('nome do dispositivo/porta não informado');
  }

  etapas.push({
    numero: 1,
    chave: 'configuracao',
    titulo: 'Configuração da impressora',
    status: pendenciasConfig.length === 0 ? 'OK' : 'ERRO',
    mensagem:
      pendenciasConfig.length === 0
        ? `Impressora configurada (${config.fabricante} ${config.modelo}, ${config.tipoConexao}, ${config.larguraPapel} mm).`
        : `Pendências encontradas: ${pendenciasConfig.join('; ')}.`,
  });

  if (pendenciasConfig.length > 0) {
    const agora = new Date();
    const mensagemErro = `Configuração incompleta: ${pendenciasConfig.join('; ')}.`;
    await prisma.impressora.update({
      where: { id },
      data: {
        statusConexao: 'FALHA_COMUNICACAO',
        ultimoTesteEm: agora,
        ultimoResultado: 'NAO_CONFIGURADA',
        ultimoErro: mensagemErro,
      },
    });
    await registrarLogDiagnostico({
      impressoraId: id,
      usuarioId,
      operacao: 'TESTE_COMUNICACAO',
      sucesso: false,
      codigoResultado: 'NAO_CONFIGURADA',
      mensagem: mensagemErro,
      duracaoMs: Date.now() - inicio,
      detalhes: { pendenciasConfig },
    });
    return {
      impressoraId: id,
      nomeImpressora: config.nome,
      sucesso: false,
      codigoResultado: 'NAO_CONFIGURADA',
      statusConexaoAtualizado: 'FALHA_COMUNICACAO',
      mensagem: mensagemErro,
      confirmacaoFisica: false,
      duracaoMs: Date.now() - inicio,
      testadoEm: agora.toISOString(),
      etapas,
    };
  }

  // Etapas 2, 3, 4, 5 e 6 via transporte real
  const transporte = obterTransporte(config.tipoConexao);
  const resTransporte = await transporte.testarConexao(config, {
    timeoutMs: config.tipoConexao === 'ETHERNET' ? 4000 : 8000,
    enviarSondaEscPos: true,
  });

  etapas.push({
    numero: 2,
    chave: 'acessibilidade',
    titulo: 'Dispositivo acessível',
    status: resTransporte.acessivel ? 'OK' : 'ERRO',
    mensagem: resTransporte.acessivel
      ? config.tipoConexao === 'ETHERNET'
        ? `Destino ${config.enderecoIp}:${config.porta ?? 9100} respondeu na rede.`
        : `Dispositivo "${config.nomeDispositivo}" localizado no sistema.`
      : resTransporte.mensagem,
  });

  etapas.push({
    numero: 3,
    chave: 'conexao',
    titulo: 'Comunicação estabelecida',
    status: resTransporte.conexaoEstabelecida ? 'OK' : 'ERRO',
    mensagem: resTransporte.conexaoEstabelecida
      ? `Canal de comunicação ${config.tipoConexao} aberto com sucesso (${resTransporte.duracaoMs} ms).`
      : `Não foi possível estabelecer comunicação ${config.tipoConexao}.`,
  });

  etapas.push({
    numero: 4,
    chave: 'envio_comandos',
    titulo: 'Envio de comandos ESC/POS',
    status:
      resTransporte.bytesEnviados > 0
        ? 'OK'
        : resTransporte.conexaoEstabelecida
        ? 'ALERTA'
        : 'ERRO',
    mensagem:
      resTransporte.bytesEnviados > 0
        ? `Sonda ESC/POS enviada (${resTransporte.bytesEnviados} bytes).`
        : resTransporte.conexaoEstabelecida
        ? config.tipoConexao === 'USB'
          ? 'Spooler USB pronto para receber comandos RAW. Nenhum byte foi enviado ao papel neste teste de conexão.'
          : 'Conexão estabelecida; consulta ativa de status desabilitada para este modelo.'
        : 'Envio não executado porque a conexão falhou.',
  });

  etapas.push({
    numero: 5,
    chave: 'aceitacao_teste',
    titulo: 'Aceitação da impressão de teste',
    status: resTransporte.dadosAceitos ? 'OK' : resTransporte.sucesso ? 'ALERTA' : 'ERRO',
    mensagem: resTransporte.dadosAceitos
      ? 'A interface aceitou os comandos de verificação. Isso não substitui a confirmação visual do papel.'
      : resTransporte.sucesso
      ? 'Use "IMPRIMIR CUPOM DE TESTE" para enviar e validar fisicamente a saída no papel.'
      : 'Impressão de teste não confirmada devido à falha na comunicação.',
  });

  const st = resTransporte.statusTempoReal;
  etapas.push({
    numero: 6,
    chave: 'status_equipamento',
    titulo: 'Status do equipamento',
    status: st?.consultado
      ? st.online && !st.semPapel && !st.tampaAberta && !st.erroImpressora
        ? 'OK'
        : st.online === false || st.semPapel || st.tampaAberta || st.erroImpressora
        ? 'ERRO'
        : 'ALERTA'
      : 'NAO_APLICAVEL',
    mensagem: st?.resumo ?? 'Consulta bidirecional de status não suportada ou desabilitada nesta interface.',
    detalhes: st ? { ...st } : undefined,
  });

  const novoStatusConexao: StatusConexao = resTransporte.sucesso
    ? 'COMUNICACAO_OK'
    : resTransporte.codigo === 'IMPRESSORA_DESCONECTADA' ||
      resTransporte.codigo === 'PORTA_INDISPONIVEL'
    ? 'DESCONECTADA'
    : 'FALHA_COMUNICACAO';

  const agora = new Date();
  await prisma.impressora.update({
    where: { id },
    data: {
      statusConexao: novoStatusConexao,
      ultimoTesteEm: agora,
      ultimoResultado: resTransporte.codigo,
      ultimoErro: resTransporte.sucesso ? null : resTransporte.mensagem,
      // Só promove de COMPATIVEL_PROTOCOLO para TESTADO_SISTEMA quando há sucesso real no teste,
      // nunca para HOMOLOGADO_FISICO automaticamente!
      ...(resTransporte.sucesso && registro.nivelHomologacao === 'COMPATIVEL_PROTOCOLO'
        ? { nivelHomologacao: 'TESTADO_SISTEMA' }
        : {}),
    },
  });

  const duracaoTotal = Date.now() - inicio;

  await registrarLogDiagnostico({
    impressoraId: id,
    usuarioId,
    operacao: 'TESTE_COMUNICACAO',
    sucesso: resTransporte.sucesso,
    codigoResultado: resTransporte.codigo,
    mensagem: resTransporte.mensagem,
    duracaoMs: duracaoTotal,
    detalhes: {
      etapas: etapas.map((e) => ({ numero: e.numero, chave: e.chave, status: e.status })),
      bytesEnviados: resTransporte.bytesEnviados,
      statusTempoReal: st,
    },
  });

  return {
    impressoraId: id,
    nomeImpressora: config.nome,
    sucesso: resTransporte.sucesso,
    codigoResultado: resTransporte.codigo,
    statusConexaoAtualizado: novoStatusConexao,
    mensagem: resTransporte.mensagem,
    confirmacaoFisica: resTransporte.confirmacaoFisica,
    avisoLimitacao: resTransporte.limitacaoConfirmacao,
    duracaoMs: duracaoTotal,
    testadoEm: agora.toISOString(),
    etapas,
    statusTempoReal: st,
  };
}

/**
 * Gera e envia um Cupom de Teste ESC/POS real para a impressora selecionada.
 * Não gera venda nem documento fiscal.
 */
export async function imprimirCupomTeste(
  id: string,
  usuarioId?: string
): Promise<ResultadoImpressaoCupomTeste> {
  const inicio = Date.now();
  const registro = await buscarImpressoraPorId(id);
  const config = paraConfigExecucao(registro);

  if (!config.ativo) {
    throw new AppError('Esta impressora está desativada. Ative-a antes de imprimir um teste.', 422);
  }

  const nomeSistema = appConfig.empresa || 'MarketSync ERP';
  const agora = new Date();
  const { buffer, colunas, qrCodeIncluido, corteIncluido } = gerarCupomTesteEscPos(config, {
    nomeSistema,
    dataHora: agora,
  });

  const transporte = obterTransporte(config.tipoConexao);
  const resTransporte = await transporte.enviarDados(config, buffer, {
    timeoutMs: config.tipoConexao === 'ETHERNET' ? 6000 : 12000,
    consultarStatus: true,
    nomeDocumento: 'MarketSync - Cupom de Teste',
  });

  const novoStatusConexao: StatusConexao = resTransporte.sucesso
    ? 'COMUNICACAO_OK'
    : resTransporte.codigo === 'IMPRESSORA_DESCONECTADA' ||
      resTransporte.codigo === 'PORTA_INDISPONIVEL'
    ? 'DESCONECTADA'
    : 'FALHA_COMUNICACAO';

  await prisma.impressora.update({
    where: { id },
    data: {
      statusConexao: novoStatusConexao,
      ultimoTesteEm: agora,
      ultimoResultado: resTransporte.codigo,
      ultimoErro: resTransporte.sucesso ? null : resTransporte.mensagem,
      ...(resTransporte.sucesso && registro.nivelHomologacao === 'COMPATIVEL_PROTOCOLO'
        ? { nivelHomologacao: 'TESTADO_SISTEMA' }
        : {}),
    },
  });

  const duracaoTotal = Date.now() - inicio;

  await registrarLogDiagnostico({
    impressoraId: id,
    usuarioId,
    operacao: 'CUPOM_TESTE',
    sucesso: resTransporte.sucesso,
    codigoResultado: resTransporte.codigo,
    mensagem: resTransporte.mensagem,
    duracaoMs: duracaoTotal,
    detalhes: {
      bytesEnviados: resTransporte.bytesEnviados,
      larguraPapel: config.larguraPapel,
      colunas,
      qrCodeIncluido,
      corteIncluido,
      confirmacaoFisica: resTransporte.confirmacaoFisica,
      statusTempoReal: resTransporte.statusTempoReal,
    },
  });

  return {
    impressoraId: id,
    nomeImpressora: config.nome,
    sucesso: resTransporte.sucesso,
    codigoResultado: resTransporte.codigo,
    mensagem: resTransporte.mensagem,
    bytesEnviados: resTransporte.bytesEnviados,
    larguraPapel: config.larguraPapel,
    colunas,
    qrCodeIncluido,
    corteIncluido,
    confirmacaoFisica: resTransporte.confirmacaoFisica,
    avisoLimitacao: resTransporte.limitacaoConfirmacao,
    duracaoMs: duracaoTotal,
    impressoEm: agora.toISOString(),
    statusTempoReal: resTransporte.statusTempoReal,
  };
}

export async function listarLogsImpressora(params?: {
  impressoraId?: string;
  limit?: number;
}) {
  const take = Math.min(Math.max(params?.limit ?? 50, 1), 200);
  return prisma.logImpressora.findMany({
    where: params?.impressoraId ? { impressoraId: params.impressoraId } : undefined,
    include: {
      impressora: { select: { id: true, nome: true, modelo: true, fabricante: true } },
      usuario: { select: { id: true, nome: true } },
    },
    orderBy: { createdAt: 'desc' },
    take,
  });
}
