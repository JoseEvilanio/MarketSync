import { useEffect, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { impressorasService } from '@/services/api';
import { useAuthStore } from '@/stores/auth.store';
import {
  CatalogoImpressorasResponse,
  Impressora,
  LogImpressora,
} from '@/types/impressoras';
import {
  ConexaoBadge,
  HomologacaoBadge,
  StatusConexaoBadge,
} from './ImpressoraBadges';
import ImpressoraFormModal from './ImpressoraFormModal';
import TesteImpressoraPanel from './TesteImpressoraPanel';

function formatarDataHora(iso: string | null) {
  if (!iso) return 'Nunca testada';
  try {
    return new Date(iso).toLocaleString('pt-BR');
  } catch {
    return iso;
  }
}

export default function ImpressorasSection() {
  const qc = useQueryClient();
  const usuario = useAuthStore((s) => s.usuario);
  const isAdmin = usuario?.perfil === 'ADMINISTRADOR';

  const [modalAberto, setModalAberto] = useState(false);
  const [editando, setEditando] = useState<Impressora | null>(null);
  const [testeSelecionadaId, setTesteSelecionadaId] = useState('');
  const [mostrarCatalogo, setMostrarCatalogo] = useState(false);
  const [mostrarLogs, setMostrarLogs] = useState(true);

  const { data: impressoras = [], isLoading } = useQuery<Impressora[]>({
    queryKey: ['impressoras'],
    queryFn: () => impressorasService.listar(),
  });

  const { data: catalogo } = useQuery<CatalogoImpressorasResponse>({
    queryKey: ['impressoras-catalogo'],
    queryFn: () => impressorasService.catalogo(),
  });

  const { data: logs = [] } = useQuery<LogImpressora[]>({
    queryKey: ['impressoras-logs'],
    queryFn: () => impressorasService.listarLogs({ limit: 30 }),
    enabled: mostrarLogs,
  });

  useEffect(() => {
    if (!testeSelecionadaId && impressoras.length > 0) {
      const padrao = impressoras.find((i) => i.padrao) ?? impressoras[0];
      setTesteSelecionadaId(padrao.id);
    } else if (
      testeSelecionadaId &&
      impressoras.length > 0 &&
      !impressoras.some((i) => i.id === testeSelecionadaId)
    ) {
      setTesteSelecionadaId(impressoras[0].id);
    }
  }, [impressoras, testeSelecionadaId]);

  const invalidarTudo = () => {
    qc.invalidateQueries({ queryKey: ['impressoras'] });
    qc.invalidateQueries({ queryKey: ['impressoras-logs'] });
  };

  const definirPadraoMut = useMutation({
    mutationFn: (id: string) => impressorasService.definirPadrao(id),
    onSuccess: () => {
      invalidarTudo();
      toast.success('Impressora definida como padrão.');
    },
  });

  const alternarAtivoMut = useMutation({
    mutationFn: (imp: Impressora) =>
      impressorasService.atualizar(imp.id, { ativo: !imp.ativo }),
    onSuccess: (_d, imp) => {
      invalidarTudo();
      toast.success(`Impressora ${imp.ativo ? 'desativada' : 'ativada'}.`);
    },
  });

  const removerMut = useMutation({
    mutationFn: (id: string) => impressorasService.remover(id),
    onSuccess: () => {
      invalidarTudo();
      toast.success('Impressora removida.');
    },
  });

  const homologarMut = useMutation({
    mutationFn: ({ id, nivel }: { id: string; nivel: string }) =>
      impressorasService.atualizarHomologacao(id, { nivelHomologacao: nivel }),
    onSuccess: () => {
      invalidarTudo();
      toast.success('Nível de homologação atualizado.');
    },
  });

  const totalAtivas = impressoras.filter((i) => i.ativo).length;
  const totalOk = impressoras.filter((i) => i.statusConexao === 'COMUNICACAO_OK').length;
  const totalFalhas = impressoras.filter(
    (i) => i.statusConexao === 'FALHA_COMUNICACAO' || i.statusConexao === 'DESCONECTADA'
  ).length;

  function handleNova() {
    setEditando(null);
    setModalAberto(true);
  }

  function handleEditar(imp: Impressora) {
    setEditando(imp);
    setModalAberto(true);
  }

  function handleRemover(imp: Impressora) {
    if (window.confirm(`Deseja realmente remover a impressora "${imp.nome}"?`)) {
      removerMut.mutate(imp.id);
    }
  }

  function handleAlternarHomologacao(imp: Impressora) {
    const proximo =
      imp.nivelHomologacao === 'HOMOLOGADO_FISICO' ? 'TESTADO_SISTEMA' : 'HOMOLOGADO_FISICO';
    const msg =
      proximo === 'HOMOLOGADO_FISICO'
        ? `Confirma que "${imp.nome}" (${imp.fabricante} ${imp.modelo}) foi validada FISICAMENTE com cupom impresso no papel?`
        : `Remover marcação de homologação física de "${imp.nome}"?`;
    if (window.confirm(msg)) {
      homologarMut.mutate({ id: imp.id, nivel: proximo });
    }
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-48">
        <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Cabeçalho e KPIs */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h4 className="text-headline-md font-semibold text-on-surface flex items-center gap-sm">
            <span className="material-symbols-outlined text-primary">print</span>
            Gerenciamento de Impressoras Térmicas
          </h4>
          <p className="text-body-sm text-on-surface-variant mt-0.5">
            Integração ESC/POS para cupons não fiscais (USB / Spooler do sistema e rede Ethernet TCP/RAW).
          </p>
        </div>

        <button onClick={handleNova} className="btn-primary">
          <span className="material-symbols-outlined text-[18px]">add</span>
          Nova Impressora
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-md">
        <div className="card p-md">
          <p className="text-label-md text-on-surface-variant uppercase">Cadastradas</p>
          <p className="text-headline-lg font-bold text-on-surface mt-1">{impressoras.length}</p>
        </div>
        <div className="card p-md">
          <p className="text-label-md text-on-surface-variant uppercase">Ativas</p>
          <p className="text-headline-lg font-bold text-primary mt-1">{totalAtivas}</p>
        </div>
        <div className="card p-md">
          <p className="text-label-md text-on-surface-variant uppercase">Comunicação OK</p>
          <p className="text-headline-lg font-bold text-success mt-1">{totalOk}</p>
        </div>
        <div className="card p-md">
          <p className="text-label-md text-on-surface-variant uppercase">Falhas / Offline</p>
          <p className="text-headline-lg font-bold text-error mt-1">{totalFalhas}</p>
        </div>
      </div>

      {/* Lista de Impressoras Cadastradas */}
      <div className="card overflow-hidden">
        <div className="px-lg py-md border-b border-outline-variant flex items-center justify-between">
          <h5 className="text-body-md font-semibold text-on-surface">
            Impressoras Configuradas
          </h5>
          <span className="text-xs text-on-surface-variant">
            Cada estação/caixa pode ter sua própria impressora padrão.
          </span>
        </div>

        {impressoras.length === 0 ? (
          <div className="p-xl text-center">
            <span className="material-symbols-outlined text-5xl text-outline-variant mb-2">print</span>
            <p className="text-body-md font-medium text-on-surface">
              Nenhuma impressora cadastrada
            </p>
            <p className="text-body-sm text-on-surface-variant mt-1 mb-md">
              Clique em "Nova Impressora" para configurar um equipamento USB ou de rede Ethernet.
            </p>
            <button onClick={handleNova} className="btn-outline">
              <span className="material-symbols-outlined text-[18px]">add</span>
              Cadastrar primeira impressora
            </button>
          </div>
        ) : (
          <div className="divide-y divide-outline-variant">
            {impressoras.map((imp) => (
              <div
                key={imp.id}
                className={`p-md md:px-lg transition-colors hover:bg-surface-container-low/50 ${
                  !imp.ativo ? 'opacity-65' : ''
                }`}
              >
                <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-body-lg font-semibold text-on-surface">{imp.nome}</span>
                      {imp.padrao && (
                        <span className="badge bg-primary text-on-primary">
                          <span className="material-symbols-outlined text-[13px]">star</span>
                          Padrão{imp.estacao ? ` (${imp.estacao})` : ''}
                        </span>
                      )}
                      {!imp.ativo && <span className="badge-neutral">Inativa</span>}
                      <StatusConexaoBadge status={imp.statusConexao} />
                      <HomologacaoBadge nivel={imp.nivelHomologacao} />
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-body-sm text-on-surface-variant">
                      <ConexaoBadge tipo={imp.tipoConexao} />
                      <span>
                        <strong>Modelo:</strong> {imp.fabricante} {imp.modelo}
                      </span>
                      <span>
                        <strong>Papel:</strong> {imp.larguraPapel} mm
                      </span>
                      <span className="font-mono text-xs">
                        {imp.tipoConexao === 'ETHERNET'
                          ? `${imp.enderecoIp}:${imp.porta ?? 9100}`
                          : imp.nomeDispositivo || '-'}
                      </span>
                      {imp.estacao && !imp.padrao && (
                        <span>
                          <strong>Estação:</strong> {imp.estacao}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-on-surface-variant">
                      <span>
                        <strong>Último teste:</strong> {formatarDataHora(imp.ultimoTesteEm)}
                      </span>
                      {imp.ultimoResultado && (
                        <span>
                          <strong>Resultado:</strong>{' '}
                          <span className="font-mono">{imp.ultimoResultado}</span>
                        </span>
                      )}
                      {imp.ultimoErro && (
                        <span className="text-error truncate max-w-xl" title={imp.ultimoErro}>
                          {imp.ultimoErro}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Ações */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setTesteSelecionadaId(imp.id);
                        document
                          .getElementById('painel-teste-impressora')
                          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }}
                      className="btn-outline py-1.5 px-3"
                      title="Selecionar para teste"
                    >
                      <span className="material-symbols-outlined text-[16px]">troubleshoot</span>
                      Testar
                    </button>

                    {!imp.padrao && imp.ativo && (
                      <button
                        type="button"
                        onClick={() => definirPadraoMut.mutate(imp.id)}
                        className="btn-ghost py-1.5 px-2.5"
                        title="Definir como padrão"
                      >
                        <span className="material-symbols-outlined text-[18px]">star_outline</span>
                      </button>
                    )}

                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => handleAlternarHomologacao(imp)}
                        className="btn-ghost py-1.5 px-2.5"
                        title={
                          imp.nivelHomologacao === 'HOMOLOGADO_FISICO'
                            ? 'Remover homologação física'
                            : 'Marcar como homologada em equipamento físico'
                        }
                      >
                        <span
                          className={`material-symbols-outlined text-[18px] ${
                            imp.nivelHomologacao === 'HOMOLOGADO_FISICO'
                              ? 'text-secondary'
                              : ''
                          }`}
                        >
                          verified
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => alternarAtivoMut.mutate(imp)}
                      className="btn-ghost py-1.5 px-2.5"
                      title={imp.ativo ? 'Desativar' : 'Ativar'}
                    >
                      <span className="material-symbols-outlined text-[18px]">
                        {imp.ativo ? 'toggle_on' : 'toggle_off'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleEditar(imp)}
                      className="btn-ghost py-1.5 px-2.5"
                      title="Editar"
                    >
                      <span className="material-symbols-outlined text-[18px]">edit</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleRemover(imp)}
                      className="btn-ghost py-1.5 px-2.5 text-error hover:bg-error-container/40"
                      title="Remover"
                    >
                      <span className="material-symbols-outlined text-[18px]">delete</span>
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Área Específica: Teste de Impressora */}
      <div id="painel-teste-impressora">
        <TesteImpressoraPanel
          impressoras={impressoras}
          selecionadaId={testeSelecionadaId}
          onSelect={setTesteSelecionadaId}
          onAfterAction={invalidarTudo}
        />
      </div>

      {/* Catálogo de Compatibilidade */}
      <div className="card overflow-hidden">
        <button
          type="button"
          onClick={() => setMostrarCatalogo((v) => !v)}
          className="w-full px-lg py-md flex items-center justify-between text-left hover:bg-surface-container-low/50 transition-colors"
        >
          <div className="flex items-center gap-sm">
            <span className="material-symbols-outlined text-primary">inventory</span>
            <div>
              <h5 className="text-body-md font-semibold text-on-surface">
                Matriz de Compatibilidade ESC/POS (Modelos de Referência)
              </h5>
              <p className="text-xs text-on-surface-variant">
                Modelos listados iniciam como "Compatível pelo protocolo" até validação em equipamento físico.
              </p>
            </div>
          </div>
          <span className="material-symbols-outlined text-on-surface-variant">
            {mostrarCatalogo ? 'expand_less' : 'expand_more'}
          </span>
        </button>

        {mostrarCatalogo && catalogo && (
          <div className="overflow-x-auto border-t border-outline-variant">
            <table className="w-full text-left">
              <thead className="table-header">
                <tr>
                  <th className="th">Fabricante</th>
                  <th className="th">Modelo</th>
                  <th className="th">Protocolo</th>
                  <th className="th">Conexões</th>
                  <th className="th">Status de Homologação</th>
                  <th className="th">Observações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant text-body-sm">
                {catalogo.modelos.map((m) => (
                  <tr key={m.id} className="tr-hover">
                    <td className="td font-medium text-on-surface">{m.fabricante}</td>
                    <td className="td font-mono">{m.modelo}</td>
                    <td className="td">{m.protocolo}</td>
                    <td className="td text-xs">{m.conexoesSuportadas.join(', ')}</td>
                    <td className="td">
                      <HomologacaoBadge nivel={m.nivelHomologacao} />
                    </td>
                    <td className="td text-xs text-on-surface-variant">{m.observacoes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Logs de Diagnóstico */}
      <div className="card overflow-hidden">
        <button
          type="button"
          onClick={() => setMostrarLogs((v) => !v)}
          className="w-full px-lg py-md flex items-center justify-between text-left hover:bg-surface-container-low/50 transition-colors"
        >
          <div className="flex items-center gap-sm">
            <span className="material-symbols-outlined text-primary">history</span>
            <div>
              <h5 className="text-body-md font-semibold text-on-surface">
                Logs de Diagnóstico de Impressão
              </h5>
              <p className="text-xs text-on-surface-variant">
                Registros técnicos operacionais (sem dados de clientes, vendas ou documentos fiscais).
              </p>
            </div>
          </div>
          <span className="material-symbols-outlined text-on-surface-variant">
            {mostrarLogs ? 'expand_less' : 'expand_more'}
          </span>
        </button>

        {mostrarLogs && (
          <div className="overflow-x-auto border-t border-outline-variant">
            {logs.length === 0 ? (
              <p className="p-lg text-center text-body-sm text-on-surface-variant">
                Nenhum registro de diagnóstico ainda.
              </p>
            ) : (
              <table className="w-full text-left">
                <thead className="table-header">
                  <tr>
                    <th className="th">Data/Hora</th>
                    <th className="th">Impressora</th>
                    <th className="th">Operação</th>
                    <th className="th">Resultado</th>
                    <th className="th">Mensagem</th>
                    <th className="th">Tempo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant text-body-sm">
                  {logs.map((log) => (
                    <tr key={log.id} className="tr-hover">
                      <td className="td text-xs whitespace-nowrap font-mono">
                        {formatarDataHora(log.createdAt)}
                      </td>
                      <td className="td whitespace-nowrap">
                        {log.impressora?.nome ?? '—'}
                      </td>
                      <td className="td text-xs font-mono whitespace-nowrap">{log.operacao}</td>
                      <td className="td whitespace-nowrap">
                        <span className={log.sucesso ? 'badge-success' : 'badge-error'}>
                          {log.codigoResultado}
                        </span>
                      </td>
                      <td className="td text-xs text-on-surface-variant max-w-md">
                        {log.mensagem}
                      </td>
                      <td className="td text-xs font-mono whitespace-nowrap">
                        {log.duracaoMs !== null ? `${log.duracaoMs} ms` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>

      {/* Modal Cadastro/Edição */}
      <ImpressoraFormModal
        open={modalAberto}
        onClose={() => setModalAberto(false)}
        onSaved={invalidarTudo}
        impressora={editando}
        catalogo={catalogo}
      />
    </div>
  );
}
