import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { codificarTextoImpressora, CODE_PAGE_ESC_T } from '../encoding';
import {
  EscPosBuilder,
  COMANDO_STATUS_IMPRESSORA,
  decodificarStatusDleEot,
  gerarCupomTesteEscPos,
  ESC,
  GS,
} from '../escpos';
import {
  listarCatalogoModelos,
  buscarModeloCatalogo,
  obterColunasPorLargura,
} from '../printer-registry';
import {
  EthernetTransport,
  validarEnderecoIpOuHost,
  validarPortaTcp,
} from '../transports/ethernet.transport';
import { SerialTransport } from '../transports/serial.transport';
import { descobrirImpressorasDoSistema } from '../transports/windows-spooler.transport';
import {
  gerarComprovanteFechamentoCaixaEscPos,
  gerarComprovanteMovimentoCaixaEscPos,
  gerarCupomVendaEscPos,
} from '../cupons';
import { ConfigImpressoraExecucao } from '../types';

function criarConfigBase(overrides: Partial<ConfigImpressoraExecucao> = {}): ConfigImpressoraExecucao {
  return {
    id: '00000000-0000-0000-0000-000000000001',
    nome: 'Impressora Teste',
    fabricante: 'Epson',
    modelo: 'TM-T20',
    tipoConexao: 'ETHERNET',
    protocolo: 'ESC_POS',
    larguraPapel: 80,
    enderecoIp: '127.0.0.1',
    porta: 9100,
    nomeDispositivo: null,
    estacao: 'CAIXA-01',
    codePage: 'PC850',
    suportaCorte: true,
    suportaQrCode: true,
    suportaStatus: true,
    baudRate: null,
    padrao: true,
    ativo: true,
    ...overrides,
  };
}

describe('Catálogo de Impressoras e Homologação', () => {
  it('inclui todos os fabricantes e modelos de referência exigidos', () => {
    const esperados: [string, string][] = [
      ['Epson', 'TM-T20'],
      ['Epson', 'TM-T20X'],
      ['Epson', 'TM-T88'],
      ['Elgin', 'i8'],
      ['Elgin', 'i9'],
      ['Bematech', 'MP-4200'],
      ['Bematech', 'MP-4200 HS'],
      ['Daruma', 'DR700'],
      ['Daruma', 'DR800'],
      ['Tanca', 'TP-620'],
      ['Tanca', 'TP-650'],
      ['Sweda', 'SI-300'],
    ];

    for (const [fab, mod] of esperados) {
      const encontrado = buscarModeloCatalogo(fab, mod);
      assert.ok(encontrado, `Modelo não encontrado no catálogo: ${fab} ${mod}`);
      assert.equal(
        encontrado!.nivelHomologacao,
        'COMPATIVEL_PROTOCOLO',
        `${fab} ${mod} não deve nascer marcado como homologado fisicamente`
      );
    }
  });

  it('nenhum modelo do catálogo nasce como HOMOLOGADO_FISICO', () => {
    const catalogo = listarCatalogoModelos();
    assert.ok(catalogo.length >= 14);
    for (const m of catalogo) {
      assert.notEqual(m.nivelHomologacao, 'HOMOLOGADO_FISICO');
    }
  });

  it('retorna colunas corretas para 58 mm e 80 mm', () => {
    assert.equal(obterColunasPorLargura(58, 'Epson', 'TM-T20'), 32);
    assert.equal(obterColunasPorLargura(80, 'Epson', 'TM-T20'), 48);
  });
});

describe('Codificação PT-BR (CP850 / PC860 / Windows-1252)', () => {
  it('codifica corretamente á é í ó ú ã õ ç em CP850', () => {
    const buf = codificarTextoImpressora('áéíóúãõç', 'PC850');
    assert.deepEqual(
      Array.from(buf),
      [0xa0, 0x82, 0xa1, 0xa2, 0xa3, 0xc6, 0xe4, 0x87]
    );
  });

  it('codifica corretamente á é í ó ú ã õ ç em PC860', () => {
    const buf = codificarTextoImpressora('áéíóúãõç', 'PC860');
    assert.deepEqual(
      Array.from(buf),
      [0xa0, 0x82, 0xa1, 0xa2, 0xa3, 0x84, 0x94, 0x87]
    );
  });

  it('codifica corretamente em Windows-1252', () => {
    const buf = codificarTextoImpressora('çãõ', 'WINDOWS_1252');
    assert.deepEqual(Array.from(buf), [0xe7, 0xe3, 0xf5]);
  });

  it('aplica fallback ASCII seguro para caractere não suportado', () => {
    const buf = codificarTextoImpressora('A–B', 'PC850');
    assert.equal(buf.toString('ascii'), 'A-B');
  });
});

describe('Protocolo ESC/POS e Cupom de Teste', () => {
  it('gera comandos ESC/POS básicos (init, codepage, alinhamento, negrito, corte)', () => {
    const buf = new EscPosBuilder({ codePage: 'PC850', colunas: 48 })
      .inicializar()
      .selecionarCodePage('PC850')
      .alinhar('CENTRO')
      .negrito(true)
      .linha('OK')
      .negrito(false)
      .cortar(true)
      .build();

    assert.equal(buf[0], ESC);
    assert.equal(buf[1], 0x40); // ESC @
    assert.equal(buf[2], ESC);
    assert.equal(buf[3], 0x74); // ESC t
    assert.equal(buf[4], CODE_PAGE_ESC_T.PC850);
    // Deve conter GS V 66 0 (corte parcial)
    assert.ok(buf.includes(Buffer.from([GS, 0x56, 66, 0])));
  });

  it('gera cupom de teste de 80 mm com acentuação, QR Code e corte', () => {
    const cfg = criarConfigBase({ larguraPapel: 80, suportaQrCode: true, suportaCorte: true });
    const res = gerarCupomTesteEscPos(cfg, {
      nomeSistema: 'MarketSync ERP',
      dataHora: new Date('2026-12-29T10:00:00Z'),
    });

    assert.equal(res.colunas, 48);
    assert.equal(res.qrCodeIncluido, true);
    assert.equal(res.corteIncluido, true);
    assert.ok(res.buffer.includes(Buffer.from('TESTE DE IMPRESSORA', 'ascii')));
    assert.ok(res.buffer.includes(codificarTextoImpressora('á é í ó ú ã õ ç', 'PC850')));
    assert.ok(res.buffer.includes(Buffer.from([GS, 0x28, 0x6b]))); // QR Code GS ( k
    assert.ok(res.buffer.includes(Buffer.from([GS, 0x56, 66, 0]))); // Corte
    assert.ok(res.buffer.includes(Buffer.from('NAO-FISCAL', 'ascii')));
  });

  it('gera cupom de teste de 58 mm sem QR Code e sem corte quando desabilitados', () => {
    const cfg = criarConfigBase({
      larguraPapel: 58,
      suportaQrCode: false,
      suportaCorte: false,
      modelo: 'ESC/POS 58mm',
      fabricante: 'Genérica',
    });
    const res = gerarCupomTesteEscPos(cfg, { nomeSistema: 'MarketSync' });

    assert.equal(res.colunas, 32);
    assert.equal(res.qrCodeIncluido, false);
    assert.equal(res.corteIncluido, false);
    assert.ok(!res.buffer.includes(Buffer.from([GS, 0x28, 0x6b])));
    assert.ok(!res.buffer.includes(Buffer.from([GS, 0x56, 66, 0])));
  });

  it('decodifica status DLE EOT (online, sem papel, tampa aberta)', () => {
    const online = decodificarStatusDleEot(Buffer.from([0x12, 0x12, 0x12]));
    assert.equal(online.online, true);
    assert.equal(online.semPapel, false);
    assert.equal(online.tampaAberta, false);

    const semPapel = decodificarStatusDleEot(Buffer.from([0x1a, 0x32, 0x72]));
    assert.equal(semPapel.online, false);
    assert.equal(semPapel.semPapel, true);
  });
});

describe('Validação de IP/Porta e Transporte Serial', () => {
  it('valida endereços IP e hostnames', () => {
    assert.equal(validarEnderecoIpOuHost('192.168.0.50'), true);
    assert.equal(validarEnderecoIpOuHost('127.0.0.1'), true);
    assert.equal(validarEnderecoIpOuHost('impressora-caixa1.local'), true);
    assert.equal(validarEnderecoIpOuHost(''), false);
    assert.equal(validarEnderecoIpOuHost('ip com espaco'), false);
    assert.equal(validarPortaTcp(9100), true);
    assert.equal(validarPortaTcp(0), false);
    assert.equal(validarPortaTcp(70000), false);
  });

  it('SerialTransport informa limitação técnica de forma transparente', async () => {
    const transport = new SerialTransport();
    const res = await transport.testarConexao(
      criarConfigBase({ tipoConexao: 'SERIAL', nomeDispositivo: 'COM3', enderecoIp: null, porta: null })
    );
    assert.equal(res.sucesso, false);
    assert.equal(res.codigo, 'RECURSO_INDISPONIVEL');
    assert.match(res.mensagem, /serialport/i);
  });
});

describe('Transporte Ethernet TCP (servidor loopback real)', () => {
  it('estabelece comunicação e lê status DLE EOT online', async () => {
    const server = net.createServer((socket) => {
      socket.on('data', (chunk) => {
        if (chunk.includes(COMANDO_STATUS_IMPRESSORA)) {
          socket.write(Buffer.from([0x12, 0x12, 0x12])); // online, sem erros
        }
      });
    });

    await new Promise<void>((res) => server.listen(0, '127.0.0.1', () => res()));
    const addr = server.address() as net.AddressInfo;

    try {
      const transport = new EthernetTransport();
      const cfg = criarConfigBase({ enderecoIp: '127.0.0.1', porta: addr.port, suportaStatus: true });
      const res = await transport.testarConexao(cfg, { timeoutMs: 2000, enviarSondaEscPos: true });

      assert.equal(res.sucesso, true);
      assert.equal(res.conexaoEstabelecida, true);
      assert.equal(res.acessivel, true);
      assert.equal(res.statusTempoReal?.online, true);
      assert.equal(res.confirmacaoFisica, false); // nunca afirma impressão física no papel!
    } finally {
      server.close();
    }
  });

  it('detecta impressora reportando sem papel via DLE EOT', async () => {
    const server = net.createServer((socket) => {
      socket.on('data', () => {
        socket.write(Buffer.from([0x1a, 0x32, 0x72])); // offline + sem papel
      });
    });

    await new Promise<void>((res) => server.listen(0, '127.0.0.1', () => res()));
    const addr = server.address() as net.AddressInfo;

    try {
      const transport = new EthernetTransport();
      const cfg = criarConfigBase({ enderecoIp: '127.0.0.1', porta: addr.port, suportaStatus: true });
      const res = await transport.testarConexao(cfg, { timeoutMs: 2000, enviarSondaEscPos: true });

      assert.equal(res.sucesso, false);
      assert.equal(res.codigo, 'IMPRESSORA_OFFLINE_OU_ERRO');
      assert.equal(res.statusTempoReal?.semPapel, true);
    } finally {
      server.close();
    }
  });

  it('envia cupom de teste completo e servidor recebe bytes íntegros', async () => {
    const recebido: Buffer[] = [];
    const server = net.createServer((socket) => {
      socket.on('data', (chunk) => {
        recebido.push(chunk);
        if (chunk.includes(COMANDO_STATUS_IMPRESSORA)) {
          socket.write(Buffer.from([0x12, 0x12, 0x12]));
        }
      });
    });

    await new Promise<void>((res) => server.listen(0, '127.0.0.1', () => res()));
    const addr = server.address() as net.AddressInfo;

    try {
      const transport = new EthernetTransport();
      const cfg = criarConfigBase({ enderecoIp: '127.0.0.1', porta: addr.port, suportaStatus: true });
      const cupom = gerarCupomTesteEscPos(cfg, { nomeSistema: 'MarketSync' });
      const res = await transport.enviarDados(cfg, cupom.buffer, {
        timeoutMs: 2000,
        consultarStatus: true,
      });

      assert.equal(res.sucesso, true);
      assert.equal(res.codigo, 'IMPRESSAO_CONFIRMADA_STATUS');
      assert.equal(res.bytesEnviados, cupom.buffer.length);
      assert.equal(res.confirmacaoFisica, false);
      assert.ok(res.limitacaoConfirmacao);
      const totalRecebido = Buffer.concat(recebido);
      assert.ok(totalRecebido.includes(Buffer.from('TESTE DE IMPRESSORA', 'ascii')));
    } finally {
      server.close();
    }
  });

  it('reporta PORTA_INDISPONIVEL quando a impressora está desligada / porta fechada', async () => {
    // Abre e fecha rapidamente uma porta para garantir que esteja fechada
    const tmp = net.createServer();
    await new Promise<void>((res) => tmp.listen(0, '127.0.0.1', () => res()));
    const closedPort = (tmp.address() as net.AddressInfo).port;
    await new Promise<void>((res) => tmp.close(() => res()));

    const transport = new EthernetTransport();
    const cfg = criarConfigBase({ enderecoIp: '127.0.0.1', porta: closedPort });
    const res = await transport.testarConexao(cfg, { timeoutMs: 1500 });

    assert.equal(res.sucesso, false);
    assert.equal(res.codigo, 'PORTA_INDISPONIVEL');
    assert.equal(res.conexaoEstabelecida, false);
  });

  it('reporta TIMEOUT quando o host não responde dentro do limite', async () => {
    // IP de documentação TEST-NET-2 (RFC 5737) que normalmente não responde e gera timeout
    const transport = new EthernetTransport();
    const cfg = criarConfigBase({ enderecoIp: '198.51.100.1', porta: 9100 });
    const res = await transport.testarConexao(cfg, { timeoutMs: 350 });

    assert.equal(res.sucesso, false);
    assert.ok(['TIMEOUT', 'IMPRESSORA_DESCONECTADA', 'PORTA_INDISPONIVEL'].includes(res.codigo));
  });

  it('reporta IP_INVALIDO quando o endereço é malformado', async () => {
    const transport = new EthernetTransport();
    const cfg = criarConfigBase({ enderecoIp: 'endereco invalido!!', porta: 9100 });
    const res = await transport.testarConexao(cfg);

    assert.equal(res.sucesso, false);
    assert.equal(res.codigo, 'IP_INVALIDO');
  });
});

describe('Descoberta de impressoras do sistema operacional', () => {
  it('retorna lista estruturada sem lançar erro neste ambiente', async () => {
    const res = await descobrirImpressorasDoSistema(8000);
    assert.equal(res.plataforma, process.platform);
    assert.ok(Array.isArray(res.impressoras));
  });
});

describe('Cupons de Venda e Comprovante de Retirada (Sangria)', () => {
  it('gera cupom de venda não fiscal em 80 mm com acentuação, itens, pagamentos e corte', () => {
    const cfg = criarConfigBase({ larguraPapel: 80, suportaCorte: true });
    const res = gerarCupomVendaEscPos(
      {
        numero: 42,
        dataHora: new Date('2026-12-29T13:50:00Z'),
        operador: 'Administrador',
        cliente: 'João da Silva',
        status: 'CONCLUIDA',
        subtotal: 19.98,
        desconto: 1.98,
        total: 18.0,
        valorPago: 20.0,
        troco: 2.0,
        itens: [
          {
            codigo: '7891149105759',
            descricao: 'Açúcar Cristal 1kg',
            quantidade: 2,
            unidade: 'KG',
            precoUnit: 4.99,
            subtotal: 9.98,
          },
          {
            codigo: '123',
            descricao: 'Café Torrado 500g',
            quantidade: 1,
            unidade: 'UN',
            precoUnit: 10.0,
            subtotal: 10.0,
          },
        ],
        pagamentos: [{ formaPagamento: 'DINHEIRO', valor: 20.0 }],
      },
      cfg,
      { nome: 'Mercadinho Central', rodape: 'Volte sempre!' }
    );

    assert.equal(res.colunas, 48);
    assert.ok(res.buffer.includes(codificarTextoImpressora('CUPOM NÃO FISCAL', 'PC850')));
    assert.ok(res.buffer.includes(codificarTextoImpressora('Açúcar Cristal 1kg', 'PC850')));
    assert.ok(res.buffer.includes(Buffer.from('Venda #42', 'ascii')));
    assert.ok(res.buffer.includes(Buffer.from('R$ 18,00', 'ascii')));
    assert.ok(res.buffer.includes(Buffer.from([GS, 0x56, 66, 0])));
  });

  it('gera comprovante de retirada (sangria) em 58 mm com motivo e linhas de assinatura', () => {
    const cfg = criarConfigBase({
      larguraPapel: 58,
      suportaCorte: false,
      fabricante: 'Genérica',
      modelo: 'ESC/POS 58mm',
    });
    const res = gerarComprovanteMovimentoCaixaEscPos(
      {
        id: '11111111-2222-3333-4444-555555555555',
        tipo: 'SANGRIA',
        valor: 150.0,
        descricao: 'Retirada para cofre / pagamento fornecedor',
        dataHora: new Date('2026-12-29T13:55:00Z'),
        operador: 'Operador Caixa',
        caixaId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
      },
      cfg,
      { nome: 'Mercadinho Central' }
    );

    assert.equal(res.colunas, 32);
    assert.ok(res.buffer.includes(Buffer.from('COMPROVANTE DE RETIRADA', 'ascii')));
    assert.ok(res.buffer.includes(Buffer.from('VALOR RETIRADO', 'ascii')));
    assert.ok(res.buffer.includes(Buffer.from('R$ 150,00', 'ascii')));
    assert.ok(res.buffer.includes(Buffer.from('Assinatura do Operador', 'ascii')));
    assert.ok(res.buffer.includes(codificarTextoImpressora('Assinatura de Quem Recebeu', 'PC850')));
    assert.ok(!res.buffer.includes(Buffer.from([GS, 0x56, 66, 0])));
  });

  it('gera comprovante de fechamento de caixa em 80 mm com resumo, diferença e assinaturas', () => {
    const cfg = criarConfigBase({ larguraPapel: 80, suportaCorte: true });
    const res = gerarComprovanteFechamentoCaixaEscPos(
      {
        caixaId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
        operador: 'Administrador',
        aberturaEm: new Date('2026-12-29T10:00:00Z'),
        fechamentoEm: new Date('2026-12-29T18:00:00Z'),
        valorAbertura: 100.0,
        totalVendas: 450.0,
        totalSuprimentos: 50.0,
        totalSangrias: 100.0,
        totalDevolucoes: 0,
        valorEsperado: 500.0,
        valorContado: 495.0,
        diferenca: -5.0,
        observacoes: 'Diferença de troco conferida',
      },
      cfg,
      { nome: 'Mercadinho Central' }
    );

    assert.equal(res.colunas, 48);
    assert.ok(res.buffer.includes(Buffer.from('COMPROVANTE DE FECHAMENTO', 'ascii')));
    assert.ok(res.buffer.includes(Buffer.from('RESUMO FINANCEIRO', 'ascii')));
    assert.ok(res.buffer.includes(Buffer.from('R$ 500,00', 'ascii')));
    assert.ok(res.buffer.includes(Buffer.from('R$ 495,00', 'ascii')));
    assert.ok(res.buffer.includes(Buffer.from('(FALTA)', 'ascii')));
    assert.ok(res.buffer.includes(Buffer.from('Assinatura do Operador', 'ascii')));
    assert.ok(res.buffer.includes(Buffer.from([GS, 0x56, 66, 0])));
  });
});
