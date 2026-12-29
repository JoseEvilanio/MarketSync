import {
  NivelHomologacaoImpressora,
  StatusConexaoImpressora,
  TipoConexaoImpressora,
} from '@/types/impressoras';

export function StatusConexaoBadge({ status }: { status: StatusConexaoImpressora }) {
  switch (status) {
    case 'COMUNICACAO_OK':
      return (
        <span className="badge-success">
          <span className="material-symbols-outlined text-[14px]">check_circle</span>
          Comunicação OK
        </span>
      );
    case 'CONECTADA':
      return (
        <span className="badge-success">
          <span className="material-symbols-outlined text-[14px]">usb</span>
          Conectada
        </span>
      );
    case 'DESCONECTADA':
      return (
        <span className="badge-error">
          <span className="material-symbols-outlined text-[14px]">link_off</span>
          Desconectada
        </span>
      );
    case 'FALHA_COMUNICACAO':
      return (
        <span className="badge-error">
          <span className="material-symbols-outlined text-[14px]">error</span>
          Falha de comunicação
        </span>
      );
    case 'NAO_TESTADA':
    default:
      return (
        <span className="badge-neutral">
          <span className="material-symbols-outlined text-[14px]">help</span>
          Não testada
        </span>
      );
  }
}

export function HomologacaoBadge({ nivel }: { nivel: NivelHomologacaoImpressora }) {
  switch (nivel) {
    case 'HOMOLOGADO_FISICO':
      return (
        <span
          className="badge bg-secondary-container text-on-secondary-container"
          title="Validada manualmente em equipamento físico"
        >
          <span className="material-symbols-outlined text-[14px]">verified</span>
          Homologada em físico
        </span>
      );
    case 'TESTADO_SISTEMA':
      return (
        <span
          className="badge bg-surface-container-high text-primary"
          title="Teve comunicação ou envio testado pelo sistema; ainda não homologada manualmente em papel"
        >
          <span className="material-symbols-outlined text-[14px]">fact_check</span>
          Testada pelo sistema
        </span>
      );
    case 'COMPATIVEL_PROTOCOLO':
    default:
      return (
        <span
          className="badge-warning"
          title="Compatibilidade baseada apenas no protocolo ESC/POS; requer teste em equipamento real"
        >
          <span className="material-symbols-outlined text-[14px]">info</span>
          Compatível pelo protocolo
        </span>
      );
  }
}

export function ConexaoBadge({ tipo }: { tipo: TipoConexaoImpressora }) {
  const icon = tipo === 'ETHERNET' ? 'lan' : tipo === 'SERIAL' ? 'cable' : 'usb';
  const label = tipo === 'ETHERNET' ? 'Ethernet' : tipo === 'SERIAL' ? 'Serial' : 'USB';
  return (
    <span className="badge bg-surface-container-low text-on-surface border border-outline-variant">
      <span className="material-symbols-outlined text-[14px]">{icon}</span>
      {label}
    </span>
  );
}
