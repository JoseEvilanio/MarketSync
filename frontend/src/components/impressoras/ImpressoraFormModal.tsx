import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import toast from 'react-hot-toast';
import Modal from '@/components/ui/Modal';
import { impressorasService } from '@/services/api';
import {
  CatalogoImpressorasResponse,
  DispositivoUsbSemSpooler,
  Impressora,
  ImpressoraSistemaDetectada,
  TipoConexaoImpressora,
} from '@/types/impressoras';

const schema = z
  .object({
    nome: z.string().trim().min(2, 'Informe o nome da impressora'),
    fabricante: z.string().trim().min(1, 'Selecione ou informe o fabricante'),
    modelo: z.string().trim().min(1, 'Selecione ou informe o modelo'),
    tipoConexao: z.enum(['USB', 'ETHERNET', 'SERIAL']),
    protocolo: z.enum(['ESC_POS', 'GENERICO']),
    larguraPapel: z.union([z.literal(58), z.literal(80)]),
    enderecoIp: z.string().trim().optional(),
    porta: z.coerce.number().int().min(1).max(65535).optional().nullable(),
    nomeDispositivo: z.string().trim().optional(),
    estacao: z.string().trim().optional(),
    codePage: z.enum(['PC850', 'PC860', 'WINDOWS_1252']),
    suportaCorte: z.boolean(),
    suportaQrCode: z.boolean(),
    suportaStatus: z.boolean(),
    baudRate: z.coerce.number().int().optional().nullable(),
    padrao: z.boolean(),
    ativo: z.boolean(),
    observacoes: z.string().trim().optional(),
  })
  .superRefine((d, ctx) => {
    if (d.tipoConexao === 'ETHERNET' && !d.enderecoIp?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['enderecoIp'],
        message: 'Informe o endereço IP da impressora de rede',
      });
    }
    if (d.tipoConexao !== 'ETHERNET' && !d.nomeDispositivo?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['nomeDispositivo'],
        message:
          d.tipoConexao === 'USB'
            ? 'Informe ou selecione a impressora instalada no sistema'
            : 'Informe a porta serial (ex: COM1)',
      });
    }
  });

type FormValues = z.infer<typeof schema>;

interface Props {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  impressora?: Impressora | null;
  catalogo?: CatalogoImpressorasResponse;
}

export default function ImpressoraFormModal({
  open,
  onClose,
  onSaved,
  impressora,
  catalogo,
}: Props) {
  const [buscandoSistema, setBuscandoSistema] = useState(false);
  const [detectadas, setDetectadas] = useState<ImpressoraSistemaDetectada[]>([]);
  const [usbSemSpooler, setUsbSemSpooler] = useState<DispositivoUsbSemSpooler[]>([]);
  const [salvando, setSalvando] = useState(false);
  const [modoCustom, setModoCustom] = useState(false);

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      nome: '',
      fabricante: 'Epson',
      modelo: 'TM-T20',
      tipoConexao: 'USB',
      protocolo: 'ESC_POS',
      larguraPapel: 80,
      enderecoIp: '',
      porta: 9100,
      nomeDispositivo: '',
      estacao: '',
      codePage: 'PC850',
      suportaCorte: true,
      suportaQrCode: true,
      suportaStatus: false,
      baudRate: 9600,
      padrao: false,
      ativo: true,
      observacoes: '',
    },
  });

  const tipoConexao = form.watch('tipoConexao');
  const fabricanteAtual = form.watch('fabricante');
  const larguraPapel = form.watch('larguraPapel');

  useEffect(() => {
    if (!open) return;
    setDetectadas([]);
    setUsbSemSpooler([]);
    if (impressora) {
      const noCatalogo = catalogo?.modelos.some(
        (m) => m.fabricante === impressora.fabricante && m.modelo === impressora.modelo
      );
      setModoCustom(!noCatalogo);
      form.reset({
        nome: impressora.nome,
        fabricante: impressora.fabricante,
        modelo: impressora.modelo,
        tipoConexao: impressora.tipoConexao,
        protocolo: impressora.protocolo,
        larguraPapel: impressora.larguraPapel,
        enderecoIp: impressora.enderecoIp ?? '',
        porta: impressora.porta ?? 9100,
        nomeDispositivo: impressora.nomeDispositivo ?? '',
        estacao: impressora.estacao ?? '',
        codePage: impressora.codePage,
        suportaCorte: impressora.suportaCorte,
        suportaQrCode: impressora.suportaQrCode,
        suportaStatus: impressora.suportaStatus,
        baudRate: impressora.baudRate ?? 9600,
        padrao: impressora.padrao,
        ativo: impressora.ativo,
        observacoes: impressora.observacoes ?? '',
      });
    } else {
      setModoCustom(false);
      form.reset({
        nome: '',
        fabricante: 'Epson',
        modelo: 'TM-T20',
        tipoConexao: 'USB',
        protocolo: 'ESC_POS',
        larguraPapel: 80,
        enderecoIp: '',
        porta: 9100,
        nomeDispositivo: '',
        estacao: '',
        codePage: 'PC850',
        suportaCorte: true,
        suportaQrCode: true,
        suportaStatus: true,
        baudRate: 9600,
        padrao: false,
        ativo: true,
        observacoes: '',
      });
    }
  }, [open, impressora, catalogo]); // eslint-disable-line react-hooks/exhaustive-deps

  const modelosDoFabricante =
    catalogo?.modelos.filter((m) => m.fabricante === fabricanteAtual) ?? [];

  function aplicarModeloCatalogo(modeloNome: string) {
    form.setValue('modelo', modeloNome);
    const cat = catalogo?.modelos.find(
      (m) => m.fabricante === fabricanteAtual && m.modelo === modeloNome
    );
    if (!cat) return;
    form.setValue('protocolo', cat.protocolo);
    form.setValue('larguraPapel', cat.capacidades.larguraPapelPadrao);
    form.setValue('codePage', cat.capacidades.codePagePadrao);
    form.setValue('suportaCorte', cat.capacidades.suportaCorte);
    form.setValue('suportaQrCode', cat.capacidades.suportaQrCode);
    form.setValue('suportaStatus', cat.capacidades.suportaStatus);
    if (!form.getValues('porta')) {
      form.setValue('porta', cat.capacidades.portaEthernetPadrao);
    }
  }

  async function handleLocalizarSistema() {
    setBuscandoSistema(true);
    try {
      const res = await impressorasService.descobrirSistema();
      setDetectadas(res.impressoras || []);
      setUsbSemSpooler(res.dispositivosUsbSemSpooler || []);
      if (res.aviso) toast(res.aviso, { icon: 'ℹ️' });
      else if ((res.impressoras || []).length === 0) {
        toast('Nenhuma impressora encontrada no sistema operacional.', { icon: '⚠️' });
      } else {
        toast.success(`${res.impressoras.length} impressora(s) encontrada(s) no sistema.`);
      }
    } catch {
      // erro já exibido pelo interceptor axios
    } finally {
      setBuscandoSistema(false);
    }
  }

  function selecionarDetectada(p: ImpressoraSistemaDetectada) {
    if (!form.getValues('nome')) {
      form.setValue('nome', p.nome);
    }
    if (p.tipoProvavel === 'ETHERNET' && p.enderecoIpDetectado) {
      form.setValue('tipoConexao', 'ETHERNET');
      form.setValue('enderecoIp', p.enderecoIpDetectado);
      form.setValue('porta', p.portaTcpDetectada || 9100);
    } else {
      form.setValue('tipoConexao', p.tipoProvavel === 'SERIAL' ? 'SERIAL' : 'USB');
      form.setValue('nomeDispositivo', p.tipoProvavel === 'SERIAL' ? p.porta : p.nome);
    }
    toast.success(`Impressora "${p.nome}" selecionada.`);
  }

  async function onSubmit(values: FormValues) {
    setSalvando(true);
    try {
      const payload = {
        ...values,
        enderecoIp: values.tipoConexao === 'ETHERNET' ? values.enderecoIp?.trim() || null : null,
        porta: values.tipoConexao === 'ETHERNET' ? values.porta || 9100 : null,
        nomeDispositivo:
          values.tipoConexao !== 'ETHERNET' ? values.nomeDispositivo?.trim() || null : null,
        estacao: values.estacao?.trim() || null,
        baudRate: values.tipoConexao === 'SERIAL' ? values.baudRate || 9600 : null,
        observacoes: values.observacoes?.trim() || null,
      };
      if (impressora) {
        await impressorasService.atualizar(impressora.id, payload);
        toast.success('Impressora atualizada com sucesso!');
      } else {
        await impressorasService.criar(payload);
        toast.success('Impressora cadastrada com sucesso!');
      }
      onSaved();
      onClose();
    } catch {
      // tratado pelo interceptor axios
    } finally {
      setSalvando(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={impressora ? `Editar Impressora — ${impressora.nome}` : 'Nova Impressora Térmica'}
      size="lg"
    >
      <form
        onSubmit={form.handleSubmit(onSubmit)}
        className="space-y-4 max-h-[75vh] overflow-y-auto pr-1"
      >
        {/* Identificação */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="md:col-span-2">
            <label className="label">Nome da Impressora *</label>
            <input
              {...form.register('nome')}
              className="input"
              placeholder="Ex: Caixa 01 — Cupom Principal"
            />
            {form.formState.errors.nome && (
              <p className="text-error text-label-md mt-1">{form.formState.errors.nome.message}</p>
            )}
          </div>

          <div className="md:col-span-2 flex items-center justify-between bg-surface-container-low px-3 py-2 rounded-lg border border-outline-variant">
            <span className="text-body-sm text-on-surface">
              {modoCustom
                ? 'Modo personalizado: informe qualquer fabricante/modelo compatível com ESC/POS.'
                : 'Selecione um modelo de referência do catálogo (todos iniciam como compatíveis pelo protocolo).'}
            </span>
            <button
              type="button"
              onClick={() => setModoCustom((v) => !v)}
              className="text-label-md text-primary hover:underline shrink-0 ml-3"
            >
              {modoCustom ? 'Usar catálogo' : 'Outro modelo'}
            </button>
          </div>

          <div>
            <label className="label">Fabricante *</label>
            {modoCustom ? (
              <input
                {...form.register('fabricante')}
                className="input"
                placeholder="Ex: Bematech, Control iD..."
              />
            ) : (
              <select
                {...form.register('fabricante')}
                className="input"
                onChange={(e) => {
                  const fab = e.target.value;
                  form.setValue('fabricante', fab);
                  const primeiro = catalogo?.modelos.find((m) => m.fabricante === fab);
                  if (primeiro) {
                    form.setValue('modelo', primeiro.modelo);
                    form.setValue('protocolo', primeiro.protocolo);
                    form.setValue('larguraPapel', primeiro.capacidades.larguraPapelPadrao);
                    form.setValue('codePage', primeiro.capacidades.codePagePadrao);
                    form.setValue('suportaCorte', primeiro.capacidades.suportaCorte);
                    form.setValue('suportaQrCode', primeiro.capacidades.suportaQrCode);
                    form.setValue('suportaStatus', primeiro.capacidades.suportaStatus);
                  }
                }}
              >
                {(catalogo?.fabricantes ?? ['Epson', 'Elgin', 'Bematech', 'Daruma', 'Tanca', 'Sweda', 'Genérica']).map(
                  (f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  )
                )}
              </select>
            )}
          </div>

          <div>
            <label className="label">Modelo *</label>
            {modoCustom ? (
              <input
                {...form.register('modelo')}
                className="input"
                placeholder="Ex: POS-80C"
              />
            ) : (
              <select
                {...form.register('modelo')}
                className="input"
                onChange={(e) => aplicarModeloCatalogo(e.target.value)}
              >
                {modelosDoFabricante.map((m) => (
                  <option key={m.id} value={m.modelo}>
                    {m.nomeExibicao}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {/* Tipo de Conexão */}
        <div>
          <label className="label">Tipo de Conexão *</label>
          <div className="grid grid-cols-3 gap-sm">
            {(
              [
                { value: 'USB', label: 'USB / Spooler', icon: 'usb' },
                { value: 'ETHERNET', label: 'Rede Ethernet', icon: 'lan' },
                { value: 'SERIAL', label: 'Serial (COM)', icon: 'cable' },
              ] as { value: TipoConexaoImpressora; label: string; icon: string }[]
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => form.setValue('tipoConexao', opt.value)}
                className={`flex items-center justify-center gap-xs py-2.5 px-3 rounded-lg border-2 text-body-sm font-medium transition-colors ${
                  tipoConexao === opt.value
                    ? 'border-primary bg-primary/5 text-primary'
                    : 'border-outline-variant hover:border-primary/40 text-on-surface-variant'
                }`}
              >
                <span className="material-symbols-outlined text-[18px]">{opt.icon}</span>
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Campos específicos por tipo de conexão */}
        {tipoConexao === 'ETHERNET' && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 p-md bg-surface-container-low rounded-lg border border-outline-variant">
            <div className="md:col-span-2">
              <label className="label">Endereço IP / Hostname *</label>
              <input
                {...form.register('enderecoIp')}
                className="input font-mono"
                placeholder="Ex: 192.168.0.50"
              />
              {form.formState.errors.enderecoIp && (
                <p className="text-error text-label-md mt-1">
                  {form.formState.errors.enderecoIp.message}
                </p>
              )}
            </div>
            <div>
              <label className="label">Porta TCP *</label>
              <input
                {...form.register('porta')}
                type="number"
                className="input font-mono"
                placeholder="9100"
              />
            </div>
            <p className="md:col-span-3 text-xs text-on-surface-variant">
              Porta padrão ESC/POS RAW: <strong>9100</strong>. A comunicação ocorre diretamente via socket TCP a partir do servidor local.
            </p>
          </div>
        )}

        {tipoConexao === 'USB' && (
          <div className="space-y-3 p-md bg-surface-container-low rounded-lg border border-outline-variant">
            <div className="flex flex-wrap items-end gap-2">
              <div className="flex-1 min-w-[220px]">
                <label className="label">Nome da Impressora no Sistema *</label>
                <input
                  {...form.register('nomeDispositivo')}
                  className="input"
                  placeholder="Ex: EPSON TM-T20 Receipt"
                />
                {form.formState.errors.nomeDispositivo && (
                  <p className="text-error text-label-md mt-1">
                    {form.formState.errors.nomeDispositivo.message}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={handleLocalizarSistema}
                disabled={buscandoSistema}
                className="btn-outline h-10"
              >
                <span className="material-symbols-outlined text-[18px]">
                  {buscandoSistema ? 'progress_activity' : 'search'}
                </span>
                {buscandoSistema ? 'Buscando...' : 'Localizar Impressoras'}
              </button>
            </div>

            {usbSemSpooler.length > 0 && (
              <div className="p-3 rounded-lg bg-warning-container/60 border border-warning/50 text-xs text-[#92400e] space-y-1.5">
                <p className="font-bold flex items-center gap-1">
                  <span className="material-symbols-outlined text-[16px]">warning</span>
                  Dispositivo térmico USB detectado sem fila de impressão no Windows:
                </p>
                {usbSemSpooler.map((u) => (
                  <div key={u.instanceId} className="space-y-0.5">
                    <p className="font-semibold">{u.nome}</p>
                    <p>{u.recomendacao}</p>
                  </div>
                ))}
              </div>
            )}

            {detectadas.length > 0 && (
              <div className="space-y-1.5 max-h-44 overflow-y-auto">
                <p className="text-label-md text-on-surface-variant">
                  Impressoras detectadas neste computador:
                </p>
                {detectadas.map((p) => {
                  const portaVirtual = /^(nul:?|portprompt:|file:|shrfax:)$/i.test(p.porta.trim());
                  return (
                    <button
                      key={`${p.nome}-${p.porta}`}
                      type="button"
                      onClick={() => selecionarDetectada(p)}
                      className={`w-full text-left px-3 py-2 rounded-lg border transition-colors flex items-center justify-between gap-2 ${
                        portaVirtual
                          ? 'bg-warning-container/30 border-warning/50 hover:border-warning'
                          : 'bg-white border-outline-variant hover:border-primary'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-body-sm font-semibold text-on-surface truncate">
                          {p.nome}
                          {p.padraoSistema && (
                            <span className="ml-2 text-[11px] font-bold text-primary">
                              (Padrão do SO)
                            </span>
                          )}
                          {portaVirtual && (
                            <span className="ml-2 text-[11px] font-bold text-[#92400e]">
                              (Porta virtual — sem papel físico)
                            </span>
                          )}
                        </p>
                        <p className="text-xs text-on-surface-variant truncate">
                          Porta: {p.porta || 'N/A'} · Driver: {p.driver || 'N/A'} · {p.statusTexto}
                        </p>
                      </div>
                      <span className="text-label-md text-primary shrink-0">Selecionar</span>
                    </button>
                  );
                })}
              </div>
            )}
            <p className="text-xs text-on-surface-variant">
              Impressoras USB são acessadas em modo RAW através do spooler do sistema operacional (driver instalado na máquina ou compartilhado na rede via <code>\\COMPUTADOR\IMPRESSORA</code>).
            </p>
          </div>
        )}

        {tipoConexao === 'SERIAL' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-md bg-warning-container/40 rounded-lg border border-warning/40">
            <div>
              <label className="label">Porta Serial *</label>
              <input
                {...form.register('nomeDispositivo')}
                className="input font-mono"
                placeholder="Ex: COM1 ou COM3"
              />
              {form.formState.errors.nomeDispositivo && (
                <p className="text-error text-label-md mt-1">
                  {form.formState.errors.nomeDispositivo.message}
                </p>
              )}
            </div>
            <div>
              <label className="label">Velocidade (Baud Rate)</label>
              <select {...form.register('baudRate')} className="input font-mono">
                {[9600, 19200, 38400, 57600, 115200].map((b) => (
                  <option key={b} value={b}>
                    {b} bps
                  </option>
                ))}
              </select>
            </div>
            <p className="md:col-span-2 text-xs text-[#92400e]">
              Aviso: a comunicação serial direta requer módulo nativo opcional (<code>serialport</code>). No Windows, prefira instalar a impressora no spooler na porta COM e usar o modo USB / Spooler.
            </p>
          </div>
        )}

        {/* Parâmetros de impressão */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="label">Largura do Papel</label>
            <div className="flex gap-2">
              {([58, 80] as const).map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => form.setValue('larguraPapel', w)}
                  className={`flex-1 h-10 rounded-lg border-2 text-body-sm font-semibold transition-colors ${
                    larguraPapel === w
                      ? 'border-primary bg-primary/5 text-primary'
                      : 'border-outline-variant text-on-surface-variant'
                  }`}
                >
                  {w} mm
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="label">Protocolo</label>
            <select {...form.register('protocolo')} className="input">
              <option value="ESC_POS">ESC/POS (Recomendado)</option>
              <option value="GENERICO">Genérico (Texto puro)</option>
            </select>
          </div>

          <div>
            <label className="label">Tabela de Caracteres</label>
            <select {...form.register('codePage')} className="input">
              <option value="PC850">PC850 (Multilingual PT-BR)</option>
              <option value="PC860">PC860 (Português)</option>
              <option value="WINDOWS_1252">Windows-1252</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="label">Estação / Caixa (Opcional)</label>
            <input
              {...form.register('estacao')}
              className="input"
              placeholder="Ex: CAIXA-01 (vazio = padrão global)"
            />
          </div>
          <div>
            <label className="label">Observações</label>
            <input
              {...form.register('observacoes')}
              className="input"
              placeholder="Ex: Próxima ao balcão principal"
            />
          </div>
        </div>

        {/* Recursos suportados */}
        <div className="grid grid-cols-2 md:grid-cols-3 gap-3 pt-1">
          {[
            { name: 'suportaCorte' as const, label: 'Corte automático' },
            { name: 'suportaQrCode' as const, label: 'Impressão de QR Code' },
            { name: 'suportaStatus' as const, label: 'Status em tempo real (DLE EOT)' },
            { name: 'padrao' as const, label: 'Impressora padrão' },
            { name: 'ativo' as const, label: 'Impressora ativa' },
          ].map(({ name, label }) => (
            <label
              key={name}
              className="flex items-center gap-2 p-2 rounded-lg border border-outline-variant bg-white cursor-pointer hover:bg-surface-container-low"
            >
              <input
                type="checkbox"
                {...form.register(name)}
                className="w-4 h-4 accent-primary rounded"
              />
              <span className="text-body-sm text-on-surface">{label}</span>
            </label>
          ))}
        </div>

        <div className="flex justify-end gap-sm pt-3 border-t border-outline-variant">
          <button type="button" onClick={onClose} className="btn-ghost">
            Cancelar
          </button>
          <button type="submit" disabled={salvando} className="btn-primary">
            <span className="material-symbols-outlined text-[18px]">save</span>
            {salvando ? 'Salvando...' : impressora ? 'Salvar Alterações' : 'Cadastrar Impressora'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
