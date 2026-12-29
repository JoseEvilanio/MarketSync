import { execFile } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';
import {
  ConfigImpressoraExecucao,
  DispositivoUsbSemSpooler,
  ImpressoraSistemaDetectada,
  PrinterTransport,
  ResultadoOperacaoTransporte,
} from '../types';

/**
 * Transporte USB / Spooler do Sistema Operacional.
 *
 * No Windows:
 * - Descoberta real via `Get-CimInstance Win32_Printer` (PowerShell nativo).
 * - Envio real de bytes RAW ESC/POS via Win32 Spooler API (`winspool.Drv`:
 *   OpenPrinter / StartDocPrinter com pDataType="RAW" / WritePrinter),
 *   sem depender de bibliotecas nativas C++ (node-gyp).
 *
 * SEGURANÇA:
 * Nenhum nome de impressora ou caminho é interpolado no código PowerShell.
 * Todos os parâmetros são enviados exclusivamente via variáveis de ambiente.
 */

const POWERSHELL_LISTAR_IMPRESSORAS = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$printers = Get-CimInstance -ClassName Win32_Printer -ErrorAction Stop | ForEach-Object {
  [PSCustomObject]@{
    Name          = [string]$_.Name
    PortName      = [string]$_.PortName
    DriverName    = [string]$_.DriverName
    Shared        = [bool]$_.Shared
    Local         = [bool]$_.Local
    Default       = [bool]$_.Default
    WorkOffline   = [bool]$_.WorkOffline
    PrinterStatus = [int]$_.PrinterStatus
    PrinterState  = [int]$_.PrinterState
  }
}
$usbRaw = Get-PnpDevice -PresentOnly -ErrorAction SilentlyContinue | Where-Object {
  $_.InstanceId -match 'VID_04B8&PID_02' -or $_.FriendlyName -match 'EPSON USB Controller for TM'
} | ForEach-Object {
  [PSCustomObject]@{
    Name       = [string]$_.FriendlyName
    InstanceId = [string]$_.InstanceId
  }
}
[PSCustomObject]@{
  printers = @($printers)
  usbRaw   = @($usbRaw)
} | ConvertTo-Json -Depth 4 -Compress
`;

const POWERSHELL_VERIFICAR_IMPRESSORA = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$target = $env:PRINTER_NAME
if ([string]::IsNullOrWhiteSpace($target)) {
  Write-Error "PRINTER_NAME_EMPTY"
  exit 2
}
$p = Get-CimInstance -ClassName Win32_Printer -ErrorAction Stop | Where-Object { $_.Name -eq $target } | Select-Object -First 1
if ($null -eq $p) {
  Write-Output '{"found":false}'
  exit 0
}
[PSCustomObject]@{
  found         = $true
  Name          = [string]$p.Name
  PortName      = [string]$p.PortName
  DriverName    = [string]$p.DriverName
  WorkOffline   = [bool]$p.WorkOffline
  PrinterStatus = [int]$p.PrinterStatus
  PrinterState  = [int]$p.PrinterState
} | ConvertTo-Json -Depth 2 -Compress
`;

const POWERSHELL_ENVIAR_RAW = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$printerName = $env:PRINTER_NAME
$filePath    = $env:RAW_FILE_PATH
$docName     = $env:DOC_NAME

if ([string]::IsNullOrWhiteSpace($printerName) -or [string]::IsNullOrWhiteSpace($filePath)) {
  Write-Error "PARAMETROS_INVALIDOS"
  exit 2
}
if (-not (Test-Path -LiteralPath $filePath)) {
  Write-Error "ARQUIVO_RAW_NAO_ENCONTRADO"
  exit 3
}

$code = @"
using System;
using System.IO;
using System.Runtime.InteropServices;

public static class RawPrinterHelper {
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public class DOCINFOA {
        [MarshalAs(UnmanagedType.LPWStr)] public string pDocName;
        [MarshalAs(UnmanagedType.LPWStr)] public string pOutputFile;
        [MarshalAs(UnmanagedType.LPWStr)] public string pDataType;
    }

    [DllImport("winspool.Drv", EntryPoint = "OpenPrinterW", SetLastError = true, CharSet = CharSet.Unicode, ExactSpelling = true)]
    public static extern bool OpenPrinter(string szPrinter, out IntPtr hPrinter, IntPtr pd);

    [DllImport("winspool.Drv", EntryPoint = "ClosePrinter", SetLastError = true, ExactSpelling = true)]
    public static extern bool ClosePrinter(IntPtr hPrinter);

    [DllImport("winspool.Drv", EntryPoint = "StartDocPrinterW", SetLastError = true, CharSet = CharSet.Unicode, ExactSpelling = true)]
    public static extern int StartDocPrinter(IntPtr hPrinter, int level, [In] DOCINFOA di);

    [DllImport("winspool.Drv", EntryPoint = "EndDocPrinter", SetLastError = true, ExactSpelling = true)]
    public static extern bool EndDocPrinter(IntPtr hPrinter);

    [DllImport("winspool.Drv", EntryPoint = "StartPagePrinter", SetLastError = true, ExactSpelling = true)]
    public static extern bool StartPagePrinter(IntPtr hPrinter);

    [DllImport("winspool.Drv", EntryPoint = "EndPagePrinter", SetLastError = true, ExactSpelling = true)]
    public static extern bool EndPagePrinter(IntPtr hPrinter);

    [DllImport("winspool.Drv", EntryPoint = "WritePrinter", SetLastError = true, ExactSpelling = true)]
    public static extern bool WritePrinter(IntPtr hPrinter, IntPtr pBytes, int dwCount, out int dwWritten);

    public static int SendBytes(string printerName, string docName, byte[] bytes) {
        IntPtr hPrinter = IntPtr.Zero;
        DOCINFOA di = new DOCINFOA();
        di.pDocName = string.IsNullOrEmpty(docName) ? "MarketSync ESC/POS" : docName;
        di.pDataType = "RAW";

        if (!OpenPrinter(printerName, out hPrinter, IntPtr.Zero)) {
            throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error(), "OpenPrinter falhou");
        }
        try {
            int jobId = StartDocPrinter(hPrinter, 1, di);
            if (jobId == 0) {
                throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error(), "StartDocPrinter falhou");
            }
            try {
                if (!StartPagePrinter(hPrinter)) {
                    throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error(), "StartPagePrinter falhou");
                }
                try {
                    IntPtr unmanaged = Marshal.AllocCoTaskMem(bytes.Length);
                    try {
                        Marshal.Copy(bytes, 0, unmanaged, bytes.Length);
                        int written = 0;
                        if (!WritePrinter(hPrinter, unmanaged, bytes.Length, out written)) {
                            throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error(), "WritePrinter falhou");
                        }
                        return written;
                    } finally {
                        Marshal.FreeCoTaskMem(unmanaged);
                    }
                } finally {
                    EndPagePrinter(hPrinter);
                }
            } finally {
                EndDocPrinter(hPrinter);
            }
        } finally {
            ClosePrinter(hPrinter);
        }
    }
}
"@

Add-Type -TypeDefinition $code -Language CSharp -ErrorAction Stop
$bytes = [System.IO.File]::ReadAllBytes($filePath)
$written = [RawPrinterHelper]::SendBytes($printerName, $docName, $bytes)
[PSCustomObject]@{ ok = $true; bytesWritten = $written } | ConvertTo-Json -Compress
`;

function executarPowerShell(
  script: string,
  envExtra: Record<string, string>,
  timeoutMs: number
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      {
        env: { ...process.env, ...envExtra },
        timeout: timeoutMs,
        maxBuffer: 4 * 1024 * 1024,
        windowsHide: true,
      },
      (err, stdout, stderr) => {
        if (err) {
          reject(Object.assign(err, { stderr, stdout }));
          return;
        }
        resolve({ stdout, stderr });
      }
    );
  });
}

function mapearStatusWin32(status: number, workOffline: boolean): string {
  if (workOffline) return 'Offline';
  switch (status) {
    case 1:
      return 'Outro';
    case 2:
      return 'Desconhecido';
    case 3:
      return 'Pronta / Ociosa';
    case 4:
      return 'Imprimindo';
    case 5:
      return 'Aquecendo';
    case 6:
      return 'Impressão parada';
    case 7:
      return 'Offline';
    default:
      return 'Desconhecido';
  }
}

function inferirTipoConexaoPorta(portName: string): {
  tipoProvavel: 'USB' | 'ETHERNET' | 'SERIAL';
  ip?: string;
  portaTcp?: number;
} {
  const upper = portName.toUpperCase();
  if (/^COM\d+/i.test(upper)) {
    return { tipoProvavel: 'SERIAL' };
  }
  const ipMatch = portName.match(/(\d{1,3}(?:\.\d{1,3}){3})(?::(\d{1,5}))?/);
  if (ipMatch) {
    return {
      tipoProvavel: 'ETHERNET',
      ip: ipMatch[1],
      portaTcp: ipMatch[2] ? parseInt(ipMatch[2], 10) : 9100,
    };
  }
  if (upper.startsWith('WSD-') || upper.startsWith('IP_') || upper.startsWith('TCP')) {
    return { tipoProvavel: 'ETHERNET', portaTcp: 9100 };
  }
  return { tipoProvavel: 'USB' };
}

function verificarPortaVirtual(portName: string): {
  virtual: boolean;
  motivo?: string;
} {
  const norm = portName.trim().toLowerCase();
  if (norm === 'nul:' || norm === 'nul') {
    return {
      virtual: true,
      motivo:
        'A impressora está configurada na porta virtual "nul:" do Windows, que descarta todos os dados enviados e não imprime em papel físico. Verifique o cabo USB/rede e altere a porta nas Propriedades da Impressora no Windows (ou cadastre a impressora pelo IP Ethernet).',
    };
  }
  if (norm === 'portprompt:') {
    return {
      virtual: true,
      motivo:
        'A impressora está configurada na porta "PORTPROMPT:" (impressão virtual em arquivo/PDF), não sendo uma porta térmica física.',
    };
  }
  if (norm === 'file:') {
    return {
      virtual: true,
      motivo:
        'A impressora está configurada na porta "FILE:" (saída para arquivo), sem envio a equipamento físico.',
    };
  }
  if (norm === 'shrfax:') {
    return {
      virtual: true,
      motivo:
        'A impressora está configurada na porta de Fax ("SHRFAX:"), não compatível com impressão térmica de cupons.',
    };
  }
  return { virtual: false };
}

/**
 * Descobre impressoras realmente instaladas no sistema operacional.
 */
export async function descobrirImpressorasDoSistema(
  timeoutMs = 8000
): Promise<{
  plataforma: string;
  impressoras: ImpressoraSistemaDetectada[];
  dispositivosUsbSemSpooler?: DispositivoUsbSemSpooler[];
  aviso?: string;
}> {
  if (process.platform === 'win32') {
    const { stdout } = await executarPowerShell(POWERSHELL_LISTAR_IMPRESSORAS, {}, timeoutMs);
    const trimmed = stdout.trim();
    if (!trimmed) {
      return { plataforma: 'win32', impressoras: [], dispositivosUsbSemSpooler: [] };
    }
    const raw = JSON.parse(trimmed);
    const lista = Array.isArray(raw?.printers)
      ? raw.printers
      : Array.isArray(raw)
      ? raw
      : raw?.printers
      ? [raw.printers]
      : [];
    const usbRaw = Array.isArray(raw?.usbRaw) ? raw.usbRaw : raw?.usbRaw ? [raw.usbRaw] : [];

    const impressoras: ImpressoraSistemaDetectada[] = lista.map((p: any) => {
      const port = String(p.PortName || '');
      const inferencia = inferirTipoConexaoPorta(port);
      return {
        nome: String(p.Name || ''),
        porta: port,
        driver: String(p.DriverName || ''),
        compartilhada: Boolean(p.Shared),
        local: Boolean(p.Local),
        padraoSistema: Boolean(p.Default),
        offline: Boolean(p.WorkOffline) || Number(p.PrinterStatus) === 7,
        statusTexto: mapearStatusWin32(Number(p.PrinterStatus || 0), Boolean(p.WorkOffline)),
        tipoProvavel: inferencia.tipoProvavel,
        enderecoIpDetectado: inferencia.ip,
        portaTcpDetectada: inferencia.portaTcp,
      };
    });

    const temFilaEpsonReal = impressoras.some(
      (p) =>
        /epson.*(tm-|t20|t88|receipt)/i.test(p.nome + ' ' + p.driver) &&
        !verificarPortaVirtual(p.porta).virtual
    );

    const dispositivosUsbSemSpooler: DispositivoUsbSemSpooler[] = temFilaEpsonReal
      ? []
      : usbRaw.map((u: any) => ({
          nome: String(u.Name || 'Impressora térmica USB Epson'),
          instanceId: String(u.InstanceId || ''),
          recomendacao:
            'Dispositivo USB Epson (driver TMUSB) detectado fisicamente, mas SEM fila de impressão física no Windows Spooler. Instale o "Epson Advanced Printer Driver (APD)" para criar a impressora (ex: EPSON TM-T20 Receipt na porta ESDPRT001). Não utilize "EPSON Coupon Generator" (porta nul:).',
        }));

    return {
      plataforma: 'win32',
      impressoras,
      dispositivosUsbSemSpooler,
      aviso:
        dispositivosUsbSemSpooler.length > 0
          ? 'Impressora Epson USB (TMUSB) detectada sem driver de spooler do Windows. Instale o Epson Advanced Printer Driver (APD).'
          : undefined,
    };
  }

  // Fallback POSIX (Linux/macOS) via lpstat
  return new Promise((resolve) => {
    execFile('lpstat', ['-p', '-v'], { timeout: timeoutMs }, (err, stdout) => {
      if (err) {
        resolve({
          plataforma: process.platform,
          impressoras: [],
          aviso: 'Não foi possível consultar o CUPS (lpstat) neste ambiente.',
        });
        return;
      }
      const linhas = stdout.split(/\r?\n/);
      const nomes = new Map<string, ImpressoraSistemaDetectada>();
      for (const l of linhas) {
        const m = l.match(/^printer\s+(\S+)\s+is\s+(.+?)\./i);
        if (m) {
          nomes.set(m[1], {
            nome: m[1],
            porta: '',
            driver: 'CUPS',
            compartilhada: false,
            local: true,
            padraoSistema: false,
            offline: /disabled/i.test(m[2]),
            statusTexto: m[2],
            tipoProvavel: 'USB',
          });
        }
        const v = l.match(/^device for\s+(\S+):\s+(.+)$/i);
        if (v && nomes.has(v[1])) {
          const item = nomes.get(v[1])!;
          item.porta = v[2];
          item.tipoProvavel = inferirTipoConexaoPorta(v[2]).tipoProvavel;
        }
      }
      resolve({ plataforma: process.platform, impressoras: Array.from(nomes.values()) });
    });
  });
}

export class WindowsSpoolerTransport implements PrinterTransport {
  readonly tipo = 'USB' as const;

  async testarConexao(
    impressora: ConfigImpressoraExecucao,
    opcoes?: { timeoutMs?: number }
  ): Promise<ResultadoOperacaoTransporte> {
    const inicio = Date.now();
    const timeoutMs = opcoes?.timeoutMs ?? 8000;
    const nomeDispositivo = impressora.nomeDispositivo?.trim() ?? '';

    if (!nomeDispositivo) {
      return {
        sucesso: false,
        codigo: 'NAO_CONFIGURADA',
        mensagem:
          'Nome da impressora/dispositivo USB no sistema operacional não configurado. Utilize "Localizar Impressoras" para selecionar.',
        duracaoMs: Date.now() - inicio,
        bytesEnviados: 0,
        acessivel: false,
        conexaoEstabelecida: false,
        dadosAceitos: false,
        confirmacaoFisica: false,
      };
    }

    if (process.platform === 'win32') {
      try {
        const { stdout } = await executarPowerShell(
          POWERSHELL_VERIFICAR_IMPRESSORA,
          { PRINTER_NAME: nomeDispositivo },
          timeoutMs
        );
        const info = JSON.parse(stdout.trim() || '{}');
        if (!info.found) {
          return {
            sucesso: false,
            codigo: 'IMPRESSORA_DESCONECTADA',
            mensagem: `A impressora "${nomeDispositivo}" não foi encontrada no spooler do Windows. Verifique se está instalada e com o driver correto.`,
            duracaoMs: Date.now() - inicio,
            bytesEnviados: 0,
            acessivel: false,
            conexaoEstabelecida: false,
            dadosAceitos: false,
            confirmacaoFisica: false,
            detalhesTecnicos: { nomeDispositivo },
          };
        }

        const offline = Boolean(info.WorkOffline) || Number(info.PrinterStatus) === 7;
        const statusTexto = mapearStatusWin32(Number(info.PrinterStatus || 0), Boolean(info.WorkOffline));
        const porta = String(info.PortName || '');

        if (offline) {
          return {
            sucesso: false,
            codigo: 'IMPRESSORA_OFFLINE_OU_ERRO',
            mensagem: `Impressora "${nomeDispositivo}" encontrada no Windows (porta ${porta}), porém reportada como Offline.`,
            duracaoMs: Date.now() - inicio,
            bytesEnviados: 0,
            acessivel: true,
            conexaoEstabelecida: false,
            dadosAceitos: false,
            confirmacaoFisica: false,
            statusTempoReal: {
              suportado: false,
              consultado: true,
              online: false,
              resumo: `Spooler do Windows reportou status: ${statusTexto}.`,
            },
            detalhesTecnicos: { nomeDispositivo, porta, driver: info.DriverName, statusTexto },
          };
        }

        const virtualInfo = verificarPortaVirtual(porta);

        if (virtualInfo.virtual) {
          return {
            sucesso: false,
            codigo: 'PORTA_INDISPONIVEL',
            mensagem: `Impressora "${nomeDispositivo}" encontrada no spooler do Windows, mas NÃO está vinculada a uma porta física (${porta}). ${virtualInfo.motivo}`,
            duracaoMs: Date.now() - inicio,
            bytesEnviados: 0,
            acessivel: true,
            conexaoEstabelecida: false,
            dadosAceitos: false,
            confirmacaoFisica: false,
            limitacaoConfirmacao: virtualInfo.motivo,
            statusTempoReal: {
              suportado: false,
              consultado: true,
              online: false,
              resumo: `Porta virtual detectada (${porta}) — não há saída física de impressão.`,
            },
            detalhesTecnicos: {
              nomeDispositivo,
              porta,
              driver: info.DriverName,
              portaVirtual: true,
            },
          };
        }

        return {
          sucesso: true,
          codigo: 'COMUNICACAO_ESTABELECIDA',
          mensagem: `Impressora "${nomeDispositivo}" acessível no spooler do Windows (porta ${porta}, status: ${statusTexto}).`,
          duracaoMs: Date.now() - inicio,
          bytesEnviados: 0,
          acessivel: true,
          conexaoEstabelecida: true,
          dadosAceitos: false,
          confirmacaoFisica: false,
          limitacaoConfirmacao:
            'O spooler do Windows não retorna confirmação física de papel impresso nem status bidirecional DLE EOT para portas USB padrão. Utilize "Imprimir Cupom de Teste" para validar fisicamente.',
          statusTempoReal: {
            suportado: false,
            consultado: true,
            online: !offline,
            resumo: `Status reportado pelo Windows Spooler: ${statusTexto} (porta ${porta}).`,
          },
          detalhesTecnicos: { nomeDispositivo, porta, driver: info.DriverName, portaVirtual: false },
        };
      } catch (err: any) {
        const isTimeout = Boolean(err?.killed);
        return {
          sucesso: false,
          codigo: isTimeout ? 'TIMEOUT' : 'FALHA_ENVIO',
          mensagem: isTimeout
            ? `Tempo limite excedido ao consultar o spooler do Windows para "${nomeDispositivo}".`
            : `Falha ao consultar o spooler do Windows: ${err?.message || 'erro desconhecido'}`,
          duracaoMs: Date.now() - inicio,
          bytesEnviados: 0,
          acessivel: false,
          conexaoEstabelecida: false,
          dadosAceitos: false,
          confirmacaoFisica: false,
        };
      }
    }

    // Fallback POSIX: verifica dispositivo /dev/usb/lp* ou fila CUPS
    if (nomeDispositivo.startsWith('/dev/')) {
      const existe = fs.existsSync(nomeDispositivo);
      return {
        sucesso: existe,
        codigo: existe ? 'COMUNICACAO_ESTABELECIDA' : 'IMPRESSORA_DESCONECTADA',
        mensagem: existe
          ? `Dispositivo "${nomeDispositivo}" encontrado no sistema.`
          : `Dispositivo "${nomeDispositivo}" não encontrado.`,
        duracaoMs: Date.now() - inicio,
        bytesEnviados: 0,
        acessivel: existe,
        conexaoEstabelecida: existe,
        dadosAceitos: false,
        confirmacaoFisica: false,
        limitacaoConfirmacao:
          'A existência do arquivo de dispositivo não confirma impressão física nem status DLE EOT.',
      };
    }

    return new Promise((resolve) => {
      execFile('lpstat', ['-p', nomeDispositivo], { timeout: timeoutMs }, (err, stdout) => {
        if (err) {
          resolve({
            sucesso: false,
            codigo: 'IMPRESSORA_DESCONECTADA',
            mensagem: `Impressora "${nomeDispositivo}" não encontrada no CUPS.`,
            duracaoMs: Date.now() - inicio,
            bytesEnviados: 0,
            acessivel: false,
            conexaoEstabelecida: false,
            dadosAceitos: false,
            confirmacaoFisica: false,
          });
          return;
        }
        resolve({
          sucesso: true,
          codigo: 'COMUNICACAO_ESTABELECIDA',
          mensagem: `Impressora "${nomeDispositivo}" disponível no CUPS: ${stdout.trim()}`,
          duracaoMs: Date.now() - inicio,
          bytesEnviados: 0,
          acessivel: true,
          conexaoEstabelecida: true,
          dadosAceitos: false,
          confirmacaoFisica: false,
          limitacaoConfirmacao: 'O spooler CUPS não confirma impressão física no papel.',
        });
      });
    });
  }

  async enviarDados(
    impressora: ConfigImpressoraExecucao,
    dados: Buffer,
    opcoes?: { timeoutMs?: number; nomeDocumento?: string }
  ): Promise<ResultadoOperacaoTransporte> {
    const inicio = Date.now();
    const timeoutMs = opcoes?.timeoutMs ?? 12000;
    const nomeDispositivo = impressora.nomeDispositivo?.trim() ?? '';

    if (!nomeDispositivo) {
      return {
        sucesso: false,
        codigo: 'NAO_CONFIGURADA',
        mensagem: 'Nome da impressora USB/Spooler não configurado.',
        duracaoMs: Date.now() - inicio,
        bytesEnviados: 0,
        acessivel: false,
        conexaoEstabelecida: false,
        dadosAceitos: false,
        confirmacaoFisica: false,
      };
    }

    if (process.platform === 'win32') {
      // Verifica antes se a impressora existe e não aponta para porta virtual (ex: nul:)
      try {
        const { stdout: checkOut } = await executarPowerShell(
          POWERSHELL_VERIFICAR_IMPRESSORA,
          { PRINTER_NAME: nomeDispositivo },
          Math.min(timeoutMs, 6000)
        );
        const info = JSON.parse(checkOut.trim() || '{}');
        if (!info.found) {
          return {
            sucesso: false,
            codigo: 'IMPRESSORA_DESCONECTADA',
            mensagem: `Impressora "${nomeDispositivo}" não encontrada no spooler do Windows.`,
            duracaoMs: Date.now() - inicio,
            bytesEnviados: 0,
            acessivel: false,
            conexaoEstabelecida: false,
            dadosAceitos: false,
            confirmacaoFisica: false,
          };
        }
        const porta = String(info.PortName || '');
        const virtualInfo = verificarPortaVirtual(porta);
        if (virtualInfo.virtual) {
          return {
            sucesso: false,
            codigo: 'PORTA_INDISPONIVEL',
            mensagem: `Impressão bloqueada: "${nomeDispositivo}" aponta para a porta virtual "${porta}" (nenhum dado sairia no papel). ${virtualInfo.motivo}`,
            duracaoMs: Date.now() - inicio,
            bytesEnviados: 0,
            acessivel: true,
            conexaoEstabelecida: false,
            dadosAceitos: false,
            confirmacaoFisica: false,
            limitacaoConfirmacao: virtualInfo.motivo,
            detalhesTecnicos: { nomeDispositivo, porta, portaVirtual: true },
          };
        }
        const offline = Boolean(info.WorkOffline) || Number(info.PrinterStatus) === 7;
        if (offline) {
          return {
            sucesso: false,
            codigo: 'IMPRESSORA_OFFLINE_OU_ERRO',
            mensagem: `Impressora "${nomeDispositivo}" está reportada como Offline no Windows (porta ${porta}). Verifique cabo, energia e fila de impressão.`,
            duracaoMs: Date.now() - inicio,
            bytesEnviados: 0,
            acessivel: true,
            conexaoEstabelecida: false,
            dadosAceitos: false,
            confirmacaoFisica: false,
            detalhesTecnicos: { nomeDispositivo, porta },
          };
        }
      } catch {
        // Se a checagem prévia falhar por timeout/WMI, prossegue para o envio direto
      }

      const tempFile = path.join(os.tmpdir(), `marketsync-print-${uuidv4()}.bin`);
      try {
        await fs.promises.writeFile(tempFile, dados);
        const { stdout } = await executarPowerShell(
          POWERSHELL_ENVIAR_RAW,
          {
            PRINTER_NAME: nomeDispositivo,
            RAW_FILE_PATH: tempFile,
            DOC_NAME: opcoes?.nomeDocumento || 'MarketSync - Teste ESC/POS',
          },
          timeoutMs
        );
        const parsed = JSON.parse(stdout.trim() || '{}');
        const bytesWritten = Number(parsed.bytesWritten ?? dados.length);

        return {
          sucesso: true,
          codigo: 'IMPRESSAO_ENVIADA',
          mensagem: `Trabalho RAW enviado ao spooler do Windows ("${nomeDispositivo}", ${bytesWritten} bytes).`,
          duracaoMs: Date.now() - inicio,
          bytesEnviados: bytesWritten,
          acessivel: true,
          conexaoEstabelecida: true,
          dadosAceitos: true,
          confirmacaoFisica: false,
          limitacaoConfirmacao:
            'O Windows Spooler confirma que os bytes RAW foram enfileirados no driver, não a saída física do papel. Confirme visualmente o cupom impresso.',
          detalhesTecnicos: { nomeDispositivo, bytesWritten, modo: 'WIN32_SPOOLER_RAW' },
        };
      } catch (err: any) {
        const stderr = String(err?.stderr || '').trim();
        const isTimeout = Boolean(err?.killed);
        const naoEncontrada = /1801|invalid printer|não é válido/i.test(stderr + String(err?.message || ''));

        return {
          sucesso: false,
          codigo: isTimeout ? 'TIMEOUT' : naoEncontrada ? 'IMPRESSORA_DESCONECTADA' : 'FALHA_ENVIO',
          mensagem: isTimeout
            ? `Tempo limite excedido ao enviar dados RAW para "${nomeDispositivo}".`
            : naoEncontrada
            ? `Impressora "${nomeDispositivo}" não encontrada ou inválida no spooler do Windows.`
            : `Falha ao enviar comandos RAW para "${nomeDispositivo}": ${stderr || err?.message || 'erro desconhecido'}`,
          duracaoMs: Date.now() - inicio,
          bytesEnviados: 0,
          acessivel: !naoEncontrada,
          conexaoEstabelecida: false,
          dadosAceitos: false,
          confirmacaoFisica: false,
        };
      } finally {
        fs.promises.unlink(tempFile).catch(() => undefined);
      }
    }

    // Fallback POSIX: /dev/usb/lp* ou lp -o raw
    if (nomeDispositivo.startsWith('/dev/')) {
      try {
        await fs.promises.writeFile(nomeDispositivo, dados);
        return {
          sucesso: true,
          codigo: 'IMPRESSAO_ENVIADA',
          mensagem: `Dados enviados diretamente para ${nomeDispositivo} (${dados.length} bytes).`,
          duracaoMs: Date.now() - inicio,
          bytesEnviados: dados.length,
          acessivel: true,
          conexaoEstabelecida: true,
          dadosAceitos: true,
          confirmacaoFisica: false,
          limitacaoConfirmacao:
            'A escrita direta no dispositivo não garante confirmação física de impressão no papel.',
        };
      } catch (err: any) {
        return {
          sucesso: false,
          codigo: 'FALHA_ENVIO',
          mensagem: `Falha ao gravar em ${nomeDispositivo}: ${err.message}`,
          duracaoMs: Date.now() - inicio,
          bytesEnviados: 0,
          acessivel: false,
          conexaoEstabelecida: false,
          dadosAceitos: false,
          confirmacaoFisica: false,
        };
      }
    }

    const tempFile = path.join(os.tmpdir(), `marketsync-print-${uuidv4()}.bin`);
    try {
      await fs.promises.writeFile(tempFile, dados);
      await new Promise<void>((resolve, reject) => {
        execFile('lp', ['-d', nomeDispositivo, '-o', 'raw', tempFile], { timeout: timeoutMs }, (err) => {
          if (err) reject(err);
          else resolve();
        });
      });
      return {
        sucesso: true,
        codigo: 'IMPRESSAO_ENVIADA',
        mensagem: `Trabalho RAW enviado para fila CUPS "${nomeDispositivo}" (${dados.length} bytes).`,
        duracaoMs: Date.now() - inicio,
        bytesEnviados: dados.length,
        acessivel: true,
        conexaoEstabelecida: true,
        dadosAceitos: true,
        confirmacaoFisica: false,
        limitacaoConfirmacao: 'A fila CUPS confirma o recebimento do trabalho, não a saída física do papel.',
      };
    } catch (err: any) {
      return {
        sucesso: false,
        codigo: 'FALHA_ENVIO',
        mensagem: `Falha ao enviar para fila CUPS "${nomeDispositivo}": ${err.message}`,
        duracaoMs: Date.now() - inicio,
        bytesEnviados: 0,
        acessivel: false,
        conexaoEstabelecida: false,
        dadosAceitos: false,
        confirmacaoFisica: false,
      };
    } finally {
      fs.promises.unlink(tempFile).catch(() => undefined);
    }
  }
}
