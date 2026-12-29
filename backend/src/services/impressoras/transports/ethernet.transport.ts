import net from 'net';
import {
  ConfigImpressoraExecucao,
  PrinterTransport,
  ResultadoOperacaoTransporte,
  StatusTempoRealImpressora,
} from '../types';
import { COMANDO_STATUS_IMPRESSORA, decodificarStatusDleEot } from '../escpos';

const DEFAULT_CONNECT_TIMEOUT_MS = 4000;
const DEFAULT_READ_STATUS_TIMEOUT_MS = 1200;

export function validarEnderecoIpOuHost(endereco?: string | null): boolean {
  if (!endereco) return false;
  const trimmed = endereco.trim();
  if (!trimmed || /\s/.test(trimmed)) return false;

  // IPv4 / IPv6
  if (net.isIP(trimmed) !== 0) return true;

  // Hostname simples na rede local (ex: impressora-caixa1.local)
  const hostnameRegex =
    /^(?=.{1,253}$)(?!-)[a-zA-Z0-9-]{1,63}(?<!-)(\.(?!-)[a-zA-Z0-9-]{1,63}(?<!-))*$/;
  return hostnameRegex.test(trimmed);
}

export function validarPortaTcp(porta?: number | null): boolean {
  return typeof porta === 'number' && Number.isInteger(porta) && porta >= 1 && porta <= 65535;
}

function classificarErroTcp(
  err: NodeJS.ErrnoException,
  host: string,
  porta: number
): { codigo: ResultadoOperacaoTransporte['codigo']; mensagem: string } {
  switch (err.code) {
    case 'ECONNREFUSED':
      return {
        codigo: 'PORTA_INDISPONIVEL',
        mensagem: `Conexão recusada por ${host}:${porta}. Verifique se a impressora está ligada e se a porta RAW (geralmente 9100) está habilitada.`,
      };
    case 'ETIMEDOUT':
    case 'ESOCKETTIMEDOUT':
      return {
        codigo: 'TIMEOUT',
        mensagem: `Tempo limite de comunicação excedido ao tentar conectar em ${host}:${porta}.`,
      };
    case 'EHOSTUNREACH':
    case 'ENETUNREACH':
      return {
        codigo: 'IMPRESSORA_DESCONECTADA',
        mensagem: `Host ${host} inacessível na rede. Verifique o cabo Ethernet, IP e sub-rede.`,
      };
    case 'ENOTFOUND':
    case 'EAI_AGAIN':
      return {
        codigo: 'IP_INVALIDO',
        mensagem: `Endereço ${host} não pôde ser resolvido na rede.`,
      };
    case 'ECONNRESET':
    case 'EPIPE':
      return {
        codigo: 'FALHA_ENVIO',
        mensagem: `A conexão com ${host}:${porta} foi encerrada pela impressora durante a comunicação.`,
      };
    default:
      return {
        codigo: 'FALHA_ENVIO',
        mensagem: `Falha na comunicação TCP com ${host}:${porta}: ${err.message}`,
      };
  }
}

async function lerStatusSocket(
  socket: net.Socket,
  timeoutMs: number
): Promise<Buffer> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let settled = false;

    const finish = () => {
      if (settled) return;
      settled = true;
      socket.removeListener('data', onData);
      clearTimeout(timer);
      resolve(Buffer.concat(chunks));
    };

    const onData = (chunk: Buffer) => {
      chunks.push(chunk);
      if (Buffer.concat(chunks).length >= 3) {
        finish();
      }
    };

    const timer = setTimeout(finish, timeoutMs);
    socket.on('data', onData);
  });
}

export class EthernetTransport implements PrinterTransport {
  readonly tipo = 'ETHERNET' as const;

  async testarConexao(
    impressora: ConfigImpressoraExecucao,
    opcoes?: { timeoutMs?: number; enviarSondaEscPos?: boolean }
  ): Promise<ResultadoOperacaoTransporte> {
    const inicio = Date.now();
    const timeoutMs = opcoes?.timeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS;
    const host = impressora.enderecoIp?.trim() ?? '';
    const porta = impressora.porta ?? 9100;

    if (!validarEnderecoIpOuHost(host)) {
      return {
        sucesso: false,
        codigo: 'IP_INVALIDO',
        mensagem: `Endereço IP ou hostname inválido: "${host || '(vazio)'}".`,
        duracaoMs: Date.now() - inicio,
        bytesEnviados: 0,
        acessivel: false,
        conexaoEstabelecida: false,
        dadosAceitos: false,
        confirmacaoFisica: false,
      };
    }

    if (!validarPortaTcp(porta)) {
      return {
        sucesso: false,
        codigo: 'PORTA_INDISPONIVEL',
        mensagem: `Porta TCP inválida: ${String(impressora.porta)}. Utilize um valor entre 1 e 65535 (padrão ESC/POS: 9100).`,
        duracaoMs: Date.now() - inicio,
        bytesEnviados: 0,
        acessivel: false,
        conexaoEstabelecida: false,
        dadosAceitos: false,
        confirmacaoFisica: false,
      };
    }

    return new Promise((resolve) => {
      const socket = new net.Socket();
      let finalizado = false;
      let conectado = false;

      const concluir = (resultado: ResultadoOperacaoTransporte) => {
        if (finalizado) return;
        finalizado = true;
        socket.removeAllListeners();
        if (!socket.destroyed) socket.destroy();
        resolve(resultado);
      };

      socket.setTimeout(timeoutMs);

      socket.on('timeout', () => {
        concluir({
          sucesso: false,
          codigo: 'TIMEOUT',
          mensagem: `Tempo limite de comunicação excedido (${timeoutMs} ms) ao acessar ${host}:${porta}.`,
          duracaoMs: Date.now() - inicio,
          bytesEnviados: 0,
          acessivel: false,
          conexaoEstabelecida: conectado,
          dadosAceitos: false,
          confirmacaoFisica: false,
          detalhesTecnicos: { host, porta, timeoutMs },
        });
      });

      socket.on('error', (err: NodeJS.ErrnoException) => {
        const { codigo, mensagem } = classificarErroTcp(err, host, porta);
        concluir({
          sucesso: false,
          codigo,
          mensagem,
          duracaoMs: Date.now() - inicio,
          bytesEnviados: 0,
          acessivel: false,
          conexaoEstabelecida: conectado,
          dadosAceitos: false,
          confirmacaoFisica: false,
          detalhesTecnicos: { host, porta, errorCode: err.code },
        });
      });

      socket.connect(porta, host, async () => {
        conectado = true;
        let bytesEnviados = 0;
        let statusTempoReal: StatusTempoRealImpressora | undefined;
        let dadosAceitos = false;

        try {
          if (opcoes?.enviarSondaEscPos && impressora.protocolo === 'ESC_POS' && impressora.suportaStatus) {
            await new Promise<void>((resWrite, rejWrite) => {
              socket.write(COMANDO_STATUS_IMPRESSORA, (err) => {
                if (err) rejWrite(err);
                else resWrite();
              });
            });
            bytesEnviados = COMANDO_STATUS_IMPRESSORA.length;
            dadosAceitos = true;

            const resposta = await lerStatusSocket(socket, DEFAULT_READ_STATUS_TIMEOUT_MS);
            if (resposta.length > 0) {
              statusTempoReal = decodificarStatusDleEot(resposta);
              if (
                statusTempoReal.online === false ||
                statusTempoReal.semPapel ||
                statusTempoReal.tampaAberta ||
                statusTempoReal.erroImpressora
              ) {
                concluir({
                  sucesso: false,
                  codigo: 'IMPRESSORA_OFFLINE_OU_ERRO',
                  mensagem: `Conexão TCP estabelecida com ${host}:${porta}, mas o equipamento reportou problema: ${statusTempoReal.resumo}`,
                  duracaoMs: Date.now() - inicio,
                  bytesEnviados,
                  acessivel: true,
                  conexaoEstabelecida: true,
                  dadosAceitos: true,
                  confirmacaoFisica: false,
                  statusTempoReal,
                  detalhesTecnicos: { host, porta },
                });
                return;
              }
            } else {
              statusTempoReal = {
                suportado: true,
                consultado: true,
                resumo: 'O equipamento aceitou a conexão e os comandos, mas não retornou bytes de status (DLE EOT).',
              };
            }
          }

          const limitacao = statusTempoReal?.online
            ? undefined
            : 'Conexão TCP estabelecida não confirma impressão física no papel; utilize o botão "Imprimir Cupom de Teste" para validação visual.';

          concluir({
            sucesso: true,
            codigo: 'COMUNICACAO_ESTABELECIDA',
            mensagem: statusTempoReal?.online
              ? `Comunicação estabelecida com ${host}:${porta}. ${statusTempoReal.resumo}`
              : `Comunicação TCP estabelecida com ${host}:${porta}.`,
            duracaoMs: Date.now() - inicio,
            bytesEnviados,
            acessivel: true,
            conexaoEstabelecida: true,
            dadosAceitos,
            confirmacaoFisica: false,
            limitacaoConfirmacao: limitacao,
            statusTempoReal,
            detalhesTecnicos: { host, porta },
          });
        } catch (err) {
          const { codigo, mensagem } = classificarErroTcp(
            err as NodeJS.ErrnoException,
            host,
            porta
          );
          concluir({
            sucesso: false,
            codigo,
            mensagem,
            duracaoMs: Date.now() - inicio,
            bytesEnviados,
            acessivel: true,
            conexaoEstabelecida: true,
            dadosAceitos: false,
            confirmacaoFisica: false,
            detalhesTecnicos: { host, porta },
          });
        }
      });
    });
  }

  async enviarDados(
    impressora: ConfigImpressoraExecucao,
    dados: Buffer,
    opcoes?: { timeoutMs?: number; consultarStatus?: boolean; nomeDocumento?: string }
  ): Promise<ResultadoOperacaoTransporte> {
    const inicio = Date.now();
    const timeoutMs = opcoes?.timeoutMs ?? 5000;
    const host = impressora.enderecoIp?.trim() ?? '';
    const porta = impressora.porta ?? 9100;

    if (!validarEnderecoIpOuHost(host)) {
      return {
        sucesso: false,
        codigo: 'IP_INVALIDO',
        mensagem: `Endereço IP ou hostname inválido: "${host || '(vazio)'}".`,
        duracaoMs: Date.now() - inicio,
        bytesEnviados: 0,
        acessivel: false,
        conexaoEstabelecida: false,
        dadosAceitos: false,
        confirmacaoFisica: false,
      };
    }

    if (!validarPortaTcp(porta)) {
      return {
        sucesso: false,
        codigo: 'PORTA_INDISPONIVEL',
        mensagem: `Porta TCP inválida: ${String(impressora.porta)}.`,
        duracaoMs: Date.now() - inicio,
        bytesEnviados: 0,
        acessivel: false,
        conexaoEstabelecida: false,
        dadosAceitos: false,
        confirmacaoFisica: false,
      };
    }

    return new Promise((resolve) => {
      const socket = new net.Socket();
      let finalizado = false;
      let conectado = false;

      const concluir = (resultado: ResultadoOperacaoTransporte) => {
        if (finalizado) return;
        finalizado = true;
        socket.removeAllListeners();
        if (!socket.destroyed) socket.destroy();
        resolve(resultado);
      };

      socket.setTimeout(timeoutMs);

      socket.on('timeout', () => {
        concluir({
          sucesso: false,
          codigo: 'TIMEOUT',
          mensagem: `Tempo limite excedido (${timeoutMs} ms) ao enviar dados para ${host}:${porta}.`,
          duracaoMs: Date.now() - inicio,
          bytesEnviados: 0,
          acessivel: conectado,
          conexaoEstabelecida: conectado,
          dadosAceitos: false,
          confirmacaoFisica: false,
          detalhesTecnicos: { host, porta, timeoutMs },
        });
      });

      socket.on('error', (err: NodeJS.ErrnoException) => {
        const { codigo, mensagem } = classificarErroTcp(err, host, porta);
        concluir({
          sucesso: false,
          codigo,
          mensagem,
          duracaoMs: Date.now() - inicio,
          bytesEnviados: 0,
          acessivel: conectado,
          conexaoEstabelecida: conectado,
          dadosAceitos: false,
          confirmacaoFisica: false,
          detalhesTecnicos: { host, porta, errorCode: err.code },
        });
      });

      socket.connect(porta, host, async () => {
        conectado = true;
        try {
          await new Promise<void>((resWrite, rejWrite) => {
            socket.write(dados, (err) => {
              if (err) rejWrite(err);
              else resWrite();
            });
          });

          let statusTempoReal: StatusTempoRealImpressora | undefined;
          let confirmacaoFisica = false;

          if (opcoes?.consultarStatus && impressora.protocolo === 'ESC_POS' && impressora.suportaStatus) {
            await new Promise<void>((resWrite, rejWrite) => {
              socket.write(COMANDO_STATUS_IMPRESSORA, (err) => {
                if (err) rejWrite(err);
                else resWrite();
              });
            });

            const resposta = await lerStatusSocket(socket, DEFAULT_READ_STATUS_TIMEOUT_MS);
            if (resposta.length > 0) {
              statusTempoReal = decodificarStatusDleEot(resposta);
              if (
                statusTempoReal.online === false ||
                statusTempoReal.semPapel ||
                statusTempoReal.tampaAberta ||
                statusTempoReal.erroImpressora
              ) {
                concluir({
                  sucesso: false,
                  codigo: 'IMPRESSORA_OFFLINE_OU_ERRO',
                  mensagem: `Dados enviados para ${host}:${porta}, mas a impressora reportou problema: ${statusTempoReal.resumo}`,
                  duracaoMs: Date.now() - inicio,
                  bytesEnviados: dados.length,
                  acessivel: true,
                  conexaoEstabelecida: true,
                  dadosAceitos: true,
                  confirmacaoFisica: false,
                  statusTempoReal,
                  detalhesTecnicos: { host, porta },
                });
                return;
              }
              // Mesmo com status online, não podemos garantir 100% que a tinta/cabeça térmica marcou o papel,
              // mas o status em tempo real indica que a impressora está pronta e aceitou os bytes.
              confirmacaoFisica = false;
            } else {
              statusTempoReal = {
                suportado: true,
                consultado: true,
                resumo: 'Não houve retorno de status após o envio (DLE EOT sem resposta).',
              };
            }
          }

          socket.end();

          concluir({
            sucesso: true,
            codigo: statusTempoReal?.online ? 'IMPRESSAO_CONFIRMADA_STATUS' : 'IMPRESSAO_ENVIADA',
            mensagem: statusTempoReal?.online
              ? `Comandos enviados (${dados.length} bytes) e status online reportado pela impressora.`
              : `Comandos de impressão enviados para ${host}:${porta} (${dados.length} bytes).`,
            duracaoMs: Date.now() - inicio,
            bytesEnviados: dados.length,
            acessivel: true,
            conexaoEstabelecida: true,
            dadosAceitos: true,
            confirmacaoFisica,
            limitacaoConfirmacao:
              'O protocolo TCP/RAW confirma o recebimento dos bytes pela interface de rede, não a saída física do papel. Confirme visualmente o cupom impresso.',
            statusTempoReal,
            detalhesTecnicos: { host, porta },
          });
        } catch (err) {
          const { codigo, mensagem } = classificarErroTcp(
            err as NodeJS.ErrnoException,
            host,
            porta
          );
          concluir({
            sucesso: false,
            codigo,
            mensagem,
            duracaoMs: Date.now() - inicio,
            bytesEnviados: 0,
            acessivel: true,
            conexaoEstabelecida: true,
            dadosAceitos: false,
            confirmacaoFisica: false,
            detalhesTecnicos: { host, porta },
          });
        }
      });
    });
  }
}
