import {
  ConfigImpressoraExecucao,
  PrinterTransport,
  ResultadoOperacaoTransporte,
} from '../types';

/**
 * Transporte Serial (COMx / /dev/tty*).
 *
 * A arquitetura já prevê conexão SERIAL de forma extensível.
 * Como o projeto não inclui a dependência nativa `serialport` (que exige
 * compilação nativa para cada versão do Node.js/Windows), este transporte:
 * - Valida a configuração da porta serial;
 * - Informa de forma transparente ao usuário a limitação técnica atual;
 * - Recomenda o uso via driver/spooler do Windows (cadastrando como USB/Spooler)
 *   ou instalação futura do módulo `serialport`.
 */
export class SerialTransport implements PrinterTransport {
  readonly tipo = 'SERIAL' as const;

  private validarPorta(porta?: string | null): boolean {
    if (!porta) return false;
    const trimmed = porta.trim();
    if (process.platform === 'win32') {
      return /^COM([1-9]\d{0,2})$/i.test(trimmed);
    }
    return /^\/dev\/(ttyS|ttyUSB|ttyACM)\d+$/i.test(trimmed);
  }

  async testarConexao(
    impressora: ConfigImpressoraExecucao
  ): Promise<ResultadoOperacaoTransporte> {
    const porta = impressora.nomeDispositivo?.trim() ?? '';
    if (!this.validarPorta(porta)) {
      return {
        sucesso: false,
        codigo: 'NAO_CONFIGURADA',
        mensagem: `Porta serial inválida ou não informada: "${porta || '(vazia)'}". Exemplo: COM1, COM3.`,
        duracaoMs: 0,
        bytesEnviados: 0,
        acessivel: false,
        conexaoEstabelecida: false,
        dadosAceitos: false,
        confirmacaoFisica: false,
      };
    }

    return {
      sucesso: false,
      codigo: 'RECURSO_INDISPONIVEL',
      mensagem: `A comunicação serial direta (${porta}) requer o módulo nativo opcional "serialport", não instalado nesta build. Como alternativa imediata no Windows, instale a impressora no spooler usando a porta ${porta} e selecione a conexão USB / Spooler do Sistema.`,
      duracaoMs: 0,
      bytesEnviados: 0,
      acessivel: false,
      conexaoEstabelecida: false,
      dadosAceitos: false,
      confirmacaoFisica: false,
      detalhesTecnicos: { porta, baudRate: impressora.baudRate ?? 9600 },
    };
  }

  async enviarDados(
    impressora: ConfigImpressoraExecucao
  ): Promise<ResultadoOperacaoTransporte> {
    return this.testarConexao(impressora);
  }
}
