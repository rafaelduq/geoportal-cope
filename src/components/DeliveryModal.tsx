import { useEffect, useMemo, useState } from 'react';
import type {
  EstimativaEntregaOutDTO,
  JobEntregaOutDTO,
  PerfilEntregaApi,
} from '../services/apiMappers';
import type {
  BBox,
  CenaSTAC,
  ModalEntrega,
  RegistroEntrega,
  SistemaEspacial,
  Usuario,
} from '../types/models';
import {
  calcularEstimativaRecorte,
  calcularIntersecaoBBox,
  formatarVolumeMbGb,
  gerarSubRetanguloPorPercentualArea,
  LABEL_MODAL_ENTREGA,
} from '../utils/deliveryCalculations';
import { formatarDataHoraPtBr, LABEL_SENSOR } from '../utils/scenePreview';
import { formatarBBox } from '../utils/spatial';

export interface ParametrosExecucaoEntrega {
  modalidade: ModalEntrega;
  tamanhoMb: number;
  bboxRecorte?: BBox;
  destinoFtpLabel?: string;
  destinoSftpReferencia?: string;
  perfilEntrega?: PerfilEntregaApi;
}

export interface ResultadoExecucaoEntrega {
  ok: boolean;
  registro?: RegistroEntrega;
  alertaPicoGerado?: boolean;
  motivoErro?: string;
  protocoloEntrega?: string;
  marcaDaguaId?: string;
  expiraEmUtc?: string | null;
  sha256Verificado?: string | null;
  nomeArquivoBaixado?: string | null;
}

interface DeliveryModalProps {
  aberto: boolean;
  usuarioAtual: Usuario | null;
  cena: CenaSTAC | null;
  sistema?: SistemaEspacial;
  aoiReferencia: { label: string; bbox: BBox } | null;
  protocoloPedido?: string;
  podeBaixar: boolean;
  podeRecortar: boolean;
  podeFtp: boolean;
  modoApi?: boolean;
  jobsRecentesCenaApi?: JobEntregaOutDTO[];
  onEstimarEntregaApi?: (
    params: {
      cenaId: string;
      modalidade: ModalEntrega;
      perfilEntrega: PerfilEntregaApi;
      bboxRecorte?: BBox;
    },
    signal?: AbortSignal
  ) => Promise<EstimativaEntregaOutDTO>;
  onBaixarJobExistenteApi?: (job: JobEntregaOutDTO) => Promise<ResultadoExecucaoEntrega>;
  onFechar: () => void;
  onExecutarEntrega: (
    params: ParametrosExecucaoEntrega
  ) => Promise<ResultadoExecucaoEntrega> | ResultadoExecucaoEntrega;
}

const CANAIS_SFTP_SIMULADOS = [
  {
    id: 'staging-cope',
    label: 'Staging SFTP Operacional COPE (Protocolo Institucional)',
    destinoUri: 'sftp://staging-simulado.cope.local/entregas/lotes',
  },
  {
    id: 'fila-orgao',
    label: 'Fila Assíncrona FTP Órgão Demandante (Transferência Programada)',
    destinoUri: 'ftp://repositorio-simulado.cope.local/saida-autorizada',
  },
] as const;

export function DeliveryModal({
  aberto,
  usuarioAtual,
  cena,
  sistema,
  aoiReferencia,
  protocoloPedido,
  podeBaixar,
  podeRecortar,
  podeFtp,
  modoApi = false,
  jobsRecentesCenaApi = [],
  onEstimarEntregaApi,
  onBaixarJobExistenteApi,
  onFechar,
  onExecutarEntrega,
}: DeliveryModalProps) {
  const [modoAtivo, setModoAtivo] = useState<ModalEntrega>('DOWNLOAD_COMPLETO');
  const [perfilEntrega, setPerfilEntrega] =
    useState<PerfilEntregaApi>('OPERACIONAL_COG_16BIT');
  const [origemRecorte, setOrigemRecorte] = useState<'AOI' | 'SUB_RETANGULO'>('AOI');
  const [percentualSubRetangulo, setPercentualSubRetangulo] = useState(35);
  const [canalFtpId, setCanalFtpId] = useState<string>(CANAIS_SFTP_SIMULADOS[0].id);
  const [copiadoSha, setCopiadoSha] = useState(false);
  const [executandoEntrega, setExecutandoEntrega] = useState(false);
  const [erroEntrega, setErroEntrega] = useState<string | null>(null);
  const [estimativaApi, setEstimativaApi] = useState<EstimativaEntregaOutDTO | null>(null);
  const [comprovante, setComprovante] = useState<{
    registro: RegistroEntrega;
    alertaPicoGerado: boolean;
    destinoSimulado: string;
    protocoloEntrega?: string;
    marcaDaguaId?: string;
    expiraEmUtc?: string | null;
    sha256Verificado?: string | null;
    nomeArquivoBaixado?: string | null;
  } | null>(null);

  const intersecaoAoi = useMemo(() => {
    if (!cena || !aoiReferencia) return null;
    return calcularIntersecaoBBox(cena.bbox, aoiReferencia.bbox);
  }, [cena, aoiReferencia]);

  useEffect(() => {
    if (!aberto || !cena) return;
    setModoAtivo(cena.tipo_sensor === 'SAR' ? 'CLIP_AND_SHIP' : 'DOWNLOAD_COMPLETO');
    setPerfilEntrega('OPERACIONAL_COG_16BIT');
    setOrigemRecorte(intersecaoAoi ? 'AOI' : 'SUB_RETANGULO');
    setPercentualSubRetangulo(35);
    setCanalFtpId(CANAIS_SFTP_SIMULADOS[0].id);
    setCopiadoSha(false);
    setExecutandoEntrega(false);
    setErroEntrega(null);
    setEstimativaApi(null);
    setComprovante(null);
  }, [aberto, cena?.id, intersecaoAoi]);

  useEffect(() => {
    if (!aberto) return;
    const handleKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        onFechar();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [aberto, onFechar]);

  const estimativaRecorte = useMemo(() => {
    if (!cena) return null;
    const bboxAlvo =
      origemRecorte === 'AOI' && intersecaoAoi
        ? intersecaoAoi
        : gerarSubRetanguloPorPercentualArea(cena.bbox, percentualSubRetangulo);
    return calcularEstimativaRecorte(cena, bboxAlvo);
  }, [cena, origemRecorte, intersecaoAoi, percentualSubRetangulo]);

  // Estimativa dinâmica no backend (POST /api/v1/entregas/estimar) no modo API
  useEffect(() => {
    if (!modoApi || !onEstimarEntregaApi || !aberto || !cena) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      onEstimarEntregaApi(
        {
          cenaId: cena.id,
          modalidade: modoAtivo,
          perfilEntrega,
          bboxRecorte:
            modoAtivo === 'CLIP_AND_SHIP' ? estimativaRecorte?.bboxEfetivo : undefined,
        },
        controller.signal
      )
        .then((res) => {
          if (!controller.signal.aborted) {
            setEstimativaApi(res);
          }
        })
        .catch(() => {
          // Mantém cálculo local de referência em caso de indisponibilidade transitória
        });
    }, 220);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [
    modoApi,
    onEstimarEntregaApi,
    aberto,
    cena?.id,
    modoAtivo,
    perfilEntrega,
    estimativaRecorte?.bboxEfetivo,
  ]);

  if (!aberto || !cena) return null;

  const checksum = cena.assets.visual['file:checksum'] || cena.sha256_mock;
  const canalFtpSelecionado =
    CANAIS_SFTP_SIMULADOS.find((c) => c.id === canalFtpId) ?? CANAIS_SFTP_SIMULADOS[0];

  const handleCopiarSha = async () => {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(checksum);
      } else {
        const temp = document.createElement('textarea');
        temp.value = checksum;
        temp.setAttribute('readonly', '');
        temp.style.position = 'fixed';
        temp.style.opacity = '0';
        document.body.appendChild(temp);
        temp.select();
        document.execCommand('copy');
        document.body.removeChild(temp);
      }
      setCopiadoSha(true);
      window.setTimeout(() => setCopiadoSha(false), 2200);
    } catch {
      setCopiadoSha(false);
    }
  };

  const dispararModo = async (modalidade: ModalEntrega) => {
    if (executandoEntrega) return;
    setErroEntrega(null);
    setExecutandoEntrega(true);

    try {
      if (modalidade === 'DOWNLOAD_COMPLETO') {
        const res = await Promise.resolve(
          onExecutarEntrega({
            modalidade,
            tamanhoMb: cena.tamanho_mb,
            perfilEntrega,
          })
        );
        if (!res.ok) {
          setErroEntrega(res.motivoErro ?? 'Não foi possível concluir a entrega.');
          return;
        }
        if (res.registro) {
          setComprovante({
            registro: res.registro,
            alertaPicoGerado: Boolean(res.alertaPicoGerado),
            destinoSimulado: res.nomeArquivoBaixado ?? cena.assets.visual.href,
            protocoloEntrega: res.protocoloEntrega,
            marcaDaguaId: res.marcaDaguaId,
            expiraEmUtc: res.expiraEmUtc,
            sha256Verificado: res.sha256Verificado,
            nomeArquivoBaixado: res.nomeArquivoBaixado,
          });
        }
        return;
      }

      if (modalidade === 'CLIP_AND_SHIP' && estimativaRecorte) {
        const res = await Promise.resolve(
          onExecutarEntrega({
            modalidade,
            tamanhoMb: estimativaRecorte.tamanhoRecorteMb,
            bboxRecorte: estimativaRecorte.bboxEfetivo,
            perfilEntrega,
          })
        );
        if (!res.ok) {
          setErroEntrega(res.motivoErro ?? 'Não foi possível concluir o recorte.');
          return;
        }
        if (res.registro) {
          setComprovante({
            registro: res.registro,
            alertaPicoGerado: Boolean(res.alertaPicoGerado),
            destinoSimulado:
              res.nomeArquivoBaixado ??
              `local-mock://clip-and-ship/${cena.stac_id}_recorte.tif`,
            protocoloEntrega: res.protocoloEntrega,
            marcaDaguaId: res.marcaDaguaId,
            expiraEmUtc: res.expiraEmUtc,
            sha256Verificado: res.sha256Verificado,
            nomeArquivoBaixado: res.nomeArquivoBaixado,
          });
        }
        return;
      }

      if (modalidade === 'FTP') {
        const res = await Promise.resolve(
          onExecutarEntrega({
            modalidade,
            tamanhoMb: cena.tamanho_mb,
            destinoFtpLabel: canalFtpSelecionado.label,
            destinoSftpReferencia: canalFtpSelecionado.id,
            perfilEntrega,
          })
        );
        if (!res.ok) {
          setErroEntrega(
            res.motivoErro ?? 'Não foi possível enfileirar a transferência assíncrona.'
          );
          return;
        }
        if (res.registro) {
          setComprovante({
            registro: res.registro,
            alertaPicoGerado: Boolean(res.alertaPicoGerado),
            destinoSimulado: modoApi
              ? `staging-sftp:${canalFtpSelecionado.id}`
              : `${canalFtpSelecionado.destinoUri}/${cena.stac_id}.tif`,
            protocoloEntrega: res.protocoloEntrega,
            marcaDaguaId: res.marcaDaguaId,
            expiraEmUtc: res.expiraEmUtc,
            sha256Verificado: res.sha256Verificado,
          });
        }
      }
    } finally {
      setExecutandoEntrega(false);
    }
  };

  const handleBaixarJobExistente = async (job: JobEntregaOutDTO) => {
    if (!onBaixarJobExistenteApi || executandoEntrega) return;
    setErroEntrega(null);
    setExecutandoEntrega(true);
    try {
      const res = await onBaixarJobExistenteApi(job);
      if (!res.ok) {
        setErroEntrega(res.motivoErro ?? 'Falha ao baixar pacote de entrega.');
        return;
      }
      if (res.registro) {
        setComprovante({
          registro: res.registro,
          alertaPicoGerado: Boolean(res.alertaPicoGerado),
          destinoSimulado: res.nomeArquivoBaixado ?? job.protocolo_entrega,
          protocoloEntrega: res.protocoloEntrega ?? job.protocolo_entrega,
          marcaDaguaId: res.marcaDaguaId ?? job.marca_dagua_rastreio_id,
          expiraEmUtc: res.expiraEmUtc ?? job.expira_em_utc,
          sha256Verificado: res.sha256Verificado,
          nomeArquivoBaixado: res.nomeArquivoBaixado,
        });
      }
    } finally {
      setExecutandoEntrega(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) onFechar();
      }}
    >
      <section
        className="modal-card modal-card-wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="titulo-modal-entregas"
      >
        <header className="modal-header">
          <div>
            <div className="details-badges-row">
              <span
                className={`badge-eo ${
                  cena.classificacao === 'ABERTA' ? 'badge-open' : 'badge-restricted'
                }`}
              >
                {cena.classificacao}
              </span>
              <span className="badge-eo badge-sensor">{LABEL_SENSOR[cena.tipo_sensor]}</span>
              <span className="badge-eo badge-stac">Módulo C · Entregas Otimizadas</span>
              {protocoloPedido && (
                <span className="badge-eo badge-protocolo mono">
                  Pedido: {protocoloPedido}
                </span>
              )}
            </div>
            <h2 id="titulo-modal-entregas" className="modal-title">
              {cena.titulo}
            </h2>
            <p className="muted-note mono">
              {cena.stac_id} · {sistema ? `${sistema.sigla} (${sistema.nome})` : cena.sistema_id} ·{' '}
              Produto integral: {formatarVolumeMbGb(cena.tamanho_mb)}
            </p>
          </div>
          <button
            type="button"
            className="btn-icon-subtle"
            onClick={onFechar}
            aria-label="Fechar modal de entregas"
          >
            ✕
          </button>
        </header>

        <div className="modal-body-scroll">
          {cena.tipo_sensor === 'SAR' && (
            <div className="inline-alert inline-alert-cyan">
              <strong>Otimização recomendada para SAR:</strong> produtos radar costumam ser volumosos
              ({formatarVolumeMbGb(cena.tamanho_mb)}). Utilize <strong>Clip &amp; Ship</strong> para
              reduzir a largura de banda ou <strong>Transferência Assíncrona (FTP/SFTP)</strong> para o
              produto integral.
            </div>
          )}

          {modoApi && (
            <div className="filter-group">
              <label htmlFor="perfil-entrega-select" className="filter-label">
                Perfil técnico do produto (API)
              </label>
              <select
                id="perfil-entrega-select"
                className="eo-select"
                value={perfilEntrega}
                disabled={executandoEntrega}
                onChange={(e) =>
                  setPerfilEntrega(e.target.value as PerfilEntregaApi)
                }
              >
                <option value="OPERACIONAL_COG_16BIT">
                  OPERACIONAL_COG_16BIT — Produto leve otimizado (Zona 2)
                </option>
                <option value="TECNICO_COMPLETO_SLC">
                  TECNICO_COMPLETO_SLC — Produto técnico completo (Zona 3)
                </option>
              </select>
            </div>
          )}

          {erroEntrega && (
            <div className="inline-alert inline-alert-error" role="alert">
              {erroEntrega}
            </div>
          )}

          {/* Abas dos 3 modos de entrega */}
          <div className="delivery-tabs" role="tablist" aria-label="Modos de entrega">
            <button
              type="button"
              role="tab"
              aria-selected={modoAtivo === 'DOWNLOAD_COMPLETO'}
              className={`delivery-tab ${
                modoAtivo === 'DOWNLOAD_COMPLETO' ? 'delivery-tab-active' : ''
              }`}
              onClick={() => setModoAtivo('DOWNLOAD_COMPLETO')}
            >
              1. Download Completo (GeoTIFF/COG)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={modoAtivo === 'CLIP_AND_SHIP'}
              className={`delivery-tab ${
                modoAtivo === 'CLIP_AND_SHIP' ? 'delivery-tab-active' : ''
              }`}
              onClick={() => setModoAtivo('CLIP_AND_SHIP')}
            >
              2. Clip &amp; Ship (Recorte por AOI)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={modoAtivo === 'FTP'}
              className={`delivery-tab ${modoAtivo === 'FTP' ? 'delivery-tab-active' : ''}`}
              onClick={() => setModoAtivo('FTP')}
            >
              3. Transferência Assíncrona (FTP/SFTP)
            </button>
          </div>

          {modoAtivo === 'DOWNLOAD_COMPLETO' && (
            <div className="delivery-panel" role="tabpanel">
              <dl className="order-meta-grid">
                <div className="order-meta-item">
                  <dt>Formato do asset STAC</dt>
                  <dd className="mono">{cena.assets.visual.type}</dd>
                </div>
                <div className="order-meta-item">
                  <dt>Tamanho integral estimado</dt>
                  <dd>{formatarVolumeMbGb(cena.tamanho_mb)}</dd>
                </div>
                <div className="order-meta-item">
                  <dt>Extensão completa (BBox)</dt>
                  <dd className="mono">{formatarBBox(cena.bbox)}</dd>
                </div>
                <div className="order-meta-item">
                  <dt>Link simulado do produto</dt>
                  <dd className="mono">{cena.assets.visual.href}</dd>
                </div>
              </dl>

              <div className="delivery-cta-row">
                <button
                  type="button"
                  className="btn-primary-solid"
                  disabled={!podeBaixar || executandoEntrega}
                  onClick={() => void dispararModo('DOWNLOAD_COMPLETO')}
                >
                  {executandoEntrega
                    ? 'Preparando pacote e validando SHA-256...'
                    : modoApi
                      ? `Preparar e Baixar Pacote (${estimativaApi ? `${estimativaApi.tamanho_estimado_mb} MB` : `${cena.tamanho_mb.toFixed(1)} MB`})`
                      : `Baixar Cena Completa Simulada (${cena.tamanho_mb.toFixed(1)} MB)`}
                </button>
              </div>
            </div>
          )}

          {modoAtivo === 'CLIP_AND_SHIP' && estimativaRecorte && (
            <div className="delivery-panel" role="tabpanel">
              <div className="clip-options-row">
                <label className="mode-radio-card">
                  <input
                    type="radio"
                    name="origem-recorte"
                    disabled={!intersecaoAoi}
                    checked={origemRecorte === 'AOI' && Boolean(intersecaoAoi)}
                    onChange={() => setOrigemRecorte('AOI')}
                  />
                  <div>
                    <strong>Recortar pela AOI ativa / do pedido</strong>
                    <span>
                      {intersecaoAoi
                        ? `${aoiReferencia?.label ?? 'AOI'} · Interseção: ${formatarBBox(intersecaoAoi)}`
                        : 'Nenhuma AOI ativa intersecta esta cena; utilize o sub-retângulo abaixo.'}
                    </span>
                  </div>
                </label>

                <label className="mode-radio-card">
                  <input
                    type="radio"
                    name="origem-recorte"
                    checked={origemRecorte === 'SUB_RETANGULO'}
                    onChange={() => setOrigemRecorte('SUB_RETANGULO')}
                  />
                  <div>
                    <strong>Sub-retângulo ajustável na cena</strong>
                    <span>Simula recorte dinâmico centrado na área de interesse.</span>
                  </div>
                </label>
              </div>

              {origemRecorte === 'SUB_RETANGULO' && (
                <div className="clip-slider-box">
                  <div className="clip-slider-header">
                    <label htmlFor="clip-percent-range" className="filter-label">
                      Frações de recorte da cena: {percentualSubRetangulo}% da área
                    </label>
                    <div className="clip-presets">
                      {[15, 25, 50, 75].map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          className={`btn-card-action ${
                            percentualSubRetangulo === pct ? 'btn-preset-active' : ''
                          }`}
                          onClick={() => setPercentualSubRetangulo(pct)}
                        >
                          {pct}%
                        </button>
                      ))}
                    </div>
                  </div>
                  <input
                    id="clip-percent-range"
                    type="range"
                    min={10}
                    max={95}
                    step={5}
                    value={percentualSubRetangulo}
                    onChange={(e) => setPercentualSubRetangulo(Number(e.target.value))}
                    className="clip-range-input"
                  />
                </div>
              )}

              <div className="clip-comparison-card">
                <div className="clip-metrics-grid">
                  <div>
                    <span className="kpi-label">Cena completa</span>
                    <strong className="clip-metric-old">
                      {formatarVolumeMbGb(estimativaRecorte.tamanhoOriginalMb)}
                    </strong>
                  </div>
                  <div>
                    <span className="kpi-label">Recorte estimado (Clip &amp; Ship)</span>
                    <strong className="clip-metric-new">
                      {formatarVolumeMbGb(estimativaRecorte.tamanhoRecorteMb)}
                    </strong>
                  </div>
                  <div>
                    <span className="kpi-label">Economia de tráfego</span>
                    <strong className="clip-metric-saving">
                      -{estimativaRecorte.reducaoPct}% ({estimativaRecorte.economiaMb.toFixed(1)} MB)
                    </strong>
                  </div>
                </div>

                <div className="clip-progress-track" aria-hidden="true">
                  <div
                    className="clip-progress-fill"
                    style={{
                      width: `${Math.max(
                        6,
                        Math.round(
                          (estimativaRecorte.tamanhoRecorteMb /
                            estimativaRecorte.tamanhoOriginalMb) *
                            100
                        )
                      )}%`,
                    }}
                  />
                </div>

                <div className="muted-note mono">
                  BBox efetivo do recorte: {formatarBBox(estimativaRecorte.bboxEfetivo)} (
                  {estimativaRecorte.proporcaoAreaPct}% da área da cena)
                </div>
              </div>

              <div className="delivery-cta-row">
                <button
                  type="button"
                  className="btn-primary-solid"
                  disabled={!podeRecortar || executandoEntrega}
                  onClick={() => void dispararModo('CLIP_AND_SHIP')}
                >
                  {executandoEntrega
                    ? 'Preparando recorte e validando SHA-256...'
                    : `Gerar e Baixar Recorte (${estimativaApi ? `${estimativaApi.tamanho_estimado_mb} MB` : `${estimativaRecorte.tamanhoRecorteMb.toFixed(1)} MB`})`}
                </button>
              </div>
            </div>
          )}

          {modoAtivo === 'FTP' && (
            <div className="delivery-panel" role="tabpanel">
              <div className="filter-group">
                <label htmlFor="canal-ftp-select" className="filter-label">
                  Canal institucional de transferência assíncrona (sem credenciais embutidas)
                </label>
                <select
                  id="canal-ftp-select"
                  className="eo-select"
                  value={canalFtpId}
                  onChange={(e) => setCanalFtpId(e.target.value)}
                >
                  {CANAIS_SFTP_SIMULADOS.map((canal) => (
                    <option key={canal.id} value={canal.id}>
                      {canal.label}
                    </option>
                  ))}
                </select>
              </div>

              <dl className="order-meta-grid">
                <div className="order-meta-item">
                  <dt>Destino simulado na fila</dt>
                  <dd className="mono">
                    {canalFtpSelecionado.destinoUri}/{cena.stac_id}.tif
                  </dd>
                </div>
                <div className="order-meta-item">
                  <dt>Volume do lote</dt>
                  <dd>{formatarVolumeMbGb(cena.tamanho_mb)}</dd>
                </div>
                <div className="order-meta-item">
                  <dt>Manifesto de integridade</dt>
                  <dd>Arquivo sidecar .sha256 gerado junto ao pacote</dd>
                </div>
                <div className="order-meta-item">
                  <dt>Solicitante da fila</dt>
                  <dd>{usuarioAtual?.nome ?? 'Sessão ativa'}</dd>
                </div>
              </dl>

              <div className="delivery-cta-row">
                <button
                  type="button"
                  className="btn-primary-solid"
                  disabled={!podeFtp || executandoEntrega}
                  onClick={() => void dispararModo('FTP')}
                >
                  {executandoEntrega
                    ? 'Enfileirando transferência...'
                    : 'Enfileirar Transferência Assíncrona (FTP/SFTP)'}
                </button>
              </div>
            </div>
          )}

          {/* Selo de Integridade obrigatório nos 3 modos */}
          <div className="checksum-box">
            <div className="checksum-header">
              <span className="checksum-label">
                Selo de Integridade obrigatório · file:checksum (sha256_mock)
              </span>
              <button type="button" className="btn-copy-sha" onClick={handleCopiarSha}>
                {copiadoSha ? 'Copiado!' : 'Copiar SHA-256'}
              </button>
            </div>
            <code className="checksum-value mono">{checksum}</code>
          </div>

          {comprovante && (
            <div className="delivery-receipt-card" role="status">
              <div className="details-badges-row">
                <span className="badge-eo badge-open">
                  {modoApi ? 'ENTREGA VERIFICADA (API)' : 'ENTREGA SIMULADA REGISTRADA'}
                </span>
                <span className="badge-eo badge-protocolo mono">
                  {comprovante.protocoloEntrega ?? comprovante.registro.id}
                </span>
              </div>
              <p className="delivery-receipt-text">
                <strong>{LABEL_MODAL_ENTREGA[comprovante.registro.modalidade]}</strong> registrada em{' '}
                {formatarDataHoraPtBr(comprovante.registro.timestamp)} · Volume:{' '}
                <strong>{formatarVolumeMbGb(comprovante.registro.tamanho_mb)}</strong>.
              </p>
              <div className="muted-note mono">
                Origem/Fila: {comprovante.destinoSimulado}
                {comprovante.marcaDaguaId ? ` · Marca d'água: ${comprovante.marcaDaguaId}` : ''}
                {comprovante.expiraEmUtc
                  ? ` · TTL: ${formatarDataHoraPtBr(comprovante.expiraEmUtc)}`
                  : ''}
              </div>
              {comprovante.sha256Verificado && (
                <div className="muted-note mono">
                  SHA-256 verificado (crypto.subtle): {comprovante.sha256Verificado}
                </div>
              )}
              {comprovante.alertaPicoGerado && (
                <div className="inline-alert inline-alert-amber">
                  <strong>Alerta ETIR disparado:</strong> múltiplas extrações/recortes detectados em
                  sequência rápida para esta sessão (<code>PICO_DOWNLOAD_RECORTE</code>).
                </div>
              )}
            </div>
          )}

          {modoApi && jobsRecentesCenaApi.length > 0 && (
            <section className="order-history-box" aria-label="Jobs recentes de entrega desta cena">
              <div className="order-history-header">
                <span>Jobs recentes desta cena ({jobsRecentesCenaApi.length})</span>
              </div>
              <ul className="order-history-list">
                {jobsRecentesCenaApi.slice(0, 5).map((job) => (
                  <li key={job.id} className="order-history-item">
                    <span className="mono order-history-time">
                      {job.protocolo_entrega}
                    </span>
                    <span className="order-history-action">{job.status}</span>
                    <span className="order-history-details">
                      {job.modo_entrega} · {job.tamanho_estimado_mb} MB
                      {job.expira_em_utc
                        ? ` · Expira: ${formatarDataHoraPtBr(job.expira_em_utc)}`
                        : ''}
                    </span>
                    {job.status === 'PRONTO' && onBaixarJobExistenteApi && (
                      <button
                        type="button"
                        className="btn-card-action"
                        disabled={executandoEntrega}
                        onClick={() => void handleBaixarJobExistente(job)}
                      >
                        Baixar Pacote (SHA-256)
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <footer className="modal-footer">
          <button type="button" className="btn-details-secondary" onClick={onFechar}>
            Fechar
          </button>
        </footer>
      </section>
    </div>
  );
}
