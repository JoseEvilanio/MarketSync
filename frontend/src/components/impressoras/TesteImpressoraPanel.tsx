import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { impressorasService } from '@/services/api';
import {
  Impressora,
  ResultadoImpressaoCupomTeste,
  ResultadoTesteComunicacao,
} from '@/types/impressoras';

interface Props {
  impressoras: Impressora[];
  selecionadaId: string;
  onSelect: (id: string) => void;
  onAfterAction: () => void;
}

function formatarDataHora(iso: string) {
  try {
    return new Date(iso).toLocaleString('pt-BR');
  } catch {
    return iso;
  }
}

export default function TesteImpressoraPanel({
  impressoras,
  selecionadaId,
  onSelect,
  onAfterAction,
}: Props) {
  const [testando, setTestando] = useState(false);
  const [imprimindo, setImprimindo] = useState(false);
  const [resultadoTeste, setResultadoTeste] = useState<ResultadoTesteComunicacao | null>(null);
  const [resultadoCupom, setResultadoCupom] = useState<ResultadoImpressaoCupomTeste | null>(null);

  useEffect(() => {
    setResultadoTeste(null);
    setResultadoCupom(null);
  }, [selecionadaId]);

  const impressoraSelecionada = impressoras.find((i) => i.id === selecionadaId) ?? null;

  async function handleTestarComunicacao() {
    if (!selecionadaId) {
      toast.error('Selecione uma impressora cadastrada.');
      return;
    }
    setTestando(true);
    setResultadoTeste(null);
    try {
      const res: ResultadoTesteComunicacao = await impressorasService.testarComunicacao(selecionadaId);
      setResultadoTeste(res);
      if (res.sucesso) {
        toast.success('Comunicação estabelecida com sucesso!');
      } else {
        toast.error(res.mensagem || 'Falha ao testar comunicação.');
      }
      onAfterAction();
    } catch {
      // interceptor exibe toast
    } finally {
      setTestando(false);
    }
  }

  async function handleImprimirCupomTeste() {
    if (!selecionadaId) {
      toast.error('Selecione uma impressora cadastrada.');
      return;
    }
    setImprimindo(true);
    setResultadoCupom(null);
    try {
      const res: ResultadoImpressaoCupomTeste = await impressorasService.imprimirCupomTeste(selecionadaId);
      setResultadoCupom(res);
      if (res.sucesso) {
        toast.success('Cupom de teste enviado para a impressora!');
      } else {
        toast.error(res.mensagem || 'Falha ao enviar cupom de teste.');
      }
      onAfterAction();
    } catch {
      // interceptor exibe toast
    } finally {
      setImprimindo(false);
    }
  }

  const iconeEtapa = (status: string) => {
    if (status === 'OK') return { icon: 'check_circle', cls: 'text-success' };
    if (status === 'ALERTA') return { icon: 'warning', cls: 'text-warning' };
    if (status === 'ERRO') return { icon: 'cancel', cls: 'text-error' };
    return { icon: 'remove_circle_outline', cls: 'text-on-surface-variant' };
  };

  return (
    <div className="card p-lg space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h4 className="text-headline-md text-on-surface font-semibold flex items-center gap-sm">
            <span className="material-symbols-outlined text-primary">troubleshoot</span>
            Teste de Impressora
          </h4>
          <p className="text-body-sm text-on-surface-variant mt-0.5">
            Execute um teste real de comunicação e envie um cupom de teste não fiscal para validar o equipamento.
          </p>
        </div>
      </div>

      {impressoras.length === 0 ? (
        <div className="p-lg text-center rounded-lg bg-surface-container-low border border-dashed border-outline-variant">
          <span className="material-symbols-outlined text-4xl text-on-surface-variant mb-2">print_disabled</span>
          <p className="text-body-md font-medium text-on-surface">
            Nenhuma impressora cadastrada ainda
          </p>
          <p className="text-body-sm text-on-surface-variant mt-1">
            Cadastre uma impressora USB ou Ethernet para realizar testes de comunicação e impressão.
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
            <div className="lg:col-span-6">
              <label className="label">Impressora Selecionada</label>
              <select
                value={selecionadaId}
                onChange={(e) => onSelect(e.target.value)}
                className="input"
              >
                {impressoras.map((imp) => (
                  <option key={imp.id} value={imp.id}>
                    {imp.nome} — {imp.fabricante} {imp.modelo} ({imp.tipoConexao} · {imp.larguraPapel}mm)
                    {!imp.ativo ? ' [INATIVA]' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="lg:col-span-6 flex flex-wrap gap-sm">
              <button
                type="button"
                onClick={handleTestarComunicacao}
                disabled={!impressoraSelecionada || testando || imprimindo}
                className="btn-primary flex-1 min-w-[200px] h-10"
              >
                <span className="material-symbols-outlined text-[18px]">
                  {testando ? 'progress_activity' : 'cable'}
                </span>
                {testando ? 'Testando...' : 'TESTAR COMUNICAÇÃO'}
              </button>

              <button
                type="button"
                onClick={handleImprimirCupomTeste}
                disabled={!impressoraSelecionada || testando || imprimindo || !impressoraSelecionada?.ativo}
                className="btn-success flex-1 min-w-[210px] h-10"
              >
                <span className="material-symbols-outlined text-[18px]">
                  {imprimindo ? 'progress_activity' : 'print'}
                </span>
                {imprimindo ? 'Enviando...' : 'IMPRIMIR CUPOM DE TESTE'}
              </button>
            </div>
          </div>

          {impressoraSelecionada && (
            <div className="text-xs text-on-surface-variant flex flex-wrap gap-x-4 gap-y-1 px-3 py-2 bg-surface-container-low rounded-lg border border-outline-variant">
              <span>
                <strong>Destino:</strong>{' '}
                {impressoraSelecionada.tipoConexao === 'ETHERNET'
                  ? `${impressoraSelecionada.enderecoIp || '-'}:${impressoraSelecionada.porta ?? 9100}`
                  : impressoraSelecionada.nomeDispositivo || '-'}
              </span>
              <span>
                <strong>Protocolo:</strong> {impressoraSelecionada.protocolo} ({impressoraSelecionada.codePage})
              </span>
              <span>
                <strong>Papel:</strong> {impressoraSelecionada.larguraPapel} mm
              </span>
              <span>
                <strong>QR Code:</strong> {impressoraSelecionada.suportaQrCode ? 'Habilitado' : 'Desabilitado'}
              </span>
              <span>
                <strong>Corte:</strong> {impressoraSelecionada.suportaCorte ? 'Habilitado' : 'Desabilitado'}
              </span>
            </div>
          )}

          {/* Resultado do Teste de Comunicação */}
          {resultadoTeste && (
            <div
              className={`rounded-xl border p-md space-y-4 ${
                resultadoTeste.sucesso
                  ? 'bg-success-container/30 border-success/40'
                  : 'bg-error-container/30 border-error/40'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex items-start gap-sm">
                  <span
                    className={`material-symbols-outlined text-[24px] mt-0.5 ${
                      resultadoTeste.sucesso ? 'text-success' : 'text-error'
                    }`}
                  >
                    {resultadoTeste.sucesso ? 'check_circle' : 'error'}
                  </span>
                  <div>
                    <h5 className="text-body-md font-bold text-on-surface">
                      {resultadoTeste.sucesso
                        ? 'Comunicação estabelecida'
                        : 'Falha na comunicação'}
                    </h5>
                    <p className="text-body-sm text-on-surface mt-0.5">{resultadoTeste.mensagem}</p>
                  </div>
                </div>
                <div className="text-right text-xs text-on-surface-variant font-mono">
                  <div>{formatarDataHora(resultadoTeste.testadoEm)}</div>
                  <div>Tempo: {resultadoTeste.duracaoMs} ms</div>
                </div>
              </div>

              {resultadoTeste.avisoLimitacao && (
                <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-warning-container/60 border border-warning/40 text-xs text-[#92400e]">
                  <span className="material-symbols-outlined text-[16px] mt-0.5 shrink-0">info</span>
                  <span>
                    <strong>Limitação de confirmação:</strong> {resultadoTeste.avisoLimitacao}
                  </span>
                </div>
              )}

              {/* Checklist das 6 etapas */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {resultadoTeste.etapas.map((etapa) => {
                  const st = iconeEtapa(etapa.status);
                  return (
                    <div
                      key={etapa.chave}
                      className="flex items-start gap-2 p-2.5 rounded-lg bg-white/90 border border-outline-variant"
                    >
                      <span className={`material-symbols-outlined text-[18px] mt-0.5 shrink-0 ${st.cls}`}>
                        {st.icon}
                      </span>
                      <div className="min-w-0">
                        <p className="text-body-sm font-semibold text-on-surface">
                          {etapa.numero}. {etapa.titulo}
                        </p>
                        <p className="text-xs text-on-surface-variant mt-0.5">{etapa.mensagem}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Resultado do Cupom de Teste */}
          {resultadoCupom && (
            <div
              className={`rounded-xl border p-md space-y-3 ${
                resultadoCupom.sucesso
                  ? 'bg-success-container/30 border-success/40'
                  : 'bg-error-container/30 border-error/40'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex items-start gap-sm">
                  <span
                    className={`material-symbols-outlined text-[24px] mt-0.5 ${
                      resultadoCupom.sucesso ? 'text-success' : 'text-error'
                    }`}
                  >
                    {resultadoCupom.sucesso ? 'receipt_long' : 'print_error'}
                  </span>
                  <div>
                    <h5 className="text-body-md font-bold text-on-surface">
                      {resultadoCupom.sucesso
                        ? 'Comando de impressão enviado'
                        : 'Falha ao imprimir cupom de teste'}
                    </h5>
                    <p className="text-body-sm text-on-surface mt-0.5">{resultadoCupom.mensagem}</p>
                  </div>
                </div>
                <div className="text-right text-xs text-on-surface-variant font-mono">
                  <div>{formatarDataHora(resultadoCupom.impressoEm)}</div>
                  <div>
                    {resultadoCupom.bytesEnviados} bytes · {resultadoCupom.duracaoMs} ms
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2 text-xs">
                <span className="badge bg-white border border-outline-variant text-on-surface">
                  Papel: {resultadoCupom.larguraPapel} mm ({resultadoCupom.colunas} col.)
                </span>
                <span className="badge bg-white border border-outline-variant text-on-surface">
                  QR Code: {resultadoCupom.qrCodeIncluido ? 'Enviado (demo)' : 'Não incluído'}
                </span>
                <span className="badge bg-white border border-outline-variant text-on-surface">
                  Corte: {resultadoCupom.corteIncluido ? 'Enviado' : 'Não incluído'}
                </span>
              </div>

              {resultadoCupom.avisoLimitacao && (
                <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-warning-container/60 border border-warning/40 text-xs text-[#92400e]">
                  <span className="material-symbols-outlined text-[16px] mt-0.5 shrink-0">info</span>
                  <span>
                    <strong>Confirme no papel:</strong> {resultadoCupom.avisoLimitacao}
                  </span>
                </div>
              )}

              {resultadoCupom.statusTempoReal?.consultado && (
                <div className="text-xs text-on-surface-variant bg-white/90 px-3 py-2 rounded-lg border border-outline-variant">
                  <strong>Status retornado pelo equipamento:</strong> {resultadoCupom.statusTempoReal.resumo}
                  {resultadoCupom.statusTempoReal.bytesRecebidos && (
                    <span className="ml-2 font-mono">
                      (HEX: {resultadoCupom.statusTempoReal.bytesRecebidos})
                    </span>
                  )}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
