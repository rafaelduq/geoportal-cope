import { useEffect, useMemo, useRef, useState } from 'react';
import type { FeatureCollection } from 'geojson';
import type { AoiAtiva } from './CatalogMap';
import type {
  BBox,
  CenaSTAC,
  CenaVisivelParaUsuario,
  ModalidadePedido,
  PrioridadePedido,
  RetornoOperacaoUI,
  SistemaEspacial,
  TipoSensor,
  Usuario,
} from '../types/models';
import {
  analisarAntiduplicidadeAcervo,
  LABEL_PRIORIDADE_PEDIDO,
} from '../utils/antiduplicidade';
import { formatarDataCurtaPtBr, LABEL_SENSOR } from '../utils/scenePreview';
import { formatarBBox } from '../utils/spatial';

export interface AoiPedidoRascunho {
  origem: 'MAPA' | 'UPLOAD';
  label: string;
  bbox: BBox;
  featureCollection: FeatureCollection;
}

export interface ResultadoUploadAoiModal {
  ok: boolean;
  aoi?: AoiPedidoRascunho;
  erro?: string;
}

export interface DadosSubmissaoPedido {
  titulo: string;
  orgaoDemandante: string;
  finalidade: string;
  prioridade: PrioridadePedido;
  janelaInicio: string;
  janelaFim: string;
  tipoSensor: TipoSensor;
  sistemaPreferencialId?: string;
  maxNuvensPct?: number;
  aoi: AoiPedidoRascunho;
  modalidade: ModalidadePedido;
  cenaReferenciaId?: string;
  justificativaDuplicidade?: string;
  duplicidadeDetectadaInterna: boolean;
  idOcultoTriagemSilenciosa?: string;
}

export interface ResultadoVerificacaoAcervoApiUI {
  ok: boolean;
  modalidadeRecomendada?: ModalidadePedido;
  mensagemPtBr?: string;
  cenasAutorizadas: Array<Extract<CenaVisivelParaUsuario, { modo: 'COMPLETO' }>>;
  cenasDescobertaRestrita: Array<
    Extract<CenaVisivelParaUsuario, { modo: 'DESCOBERTA_RESTRITA' }>
  >;
  erro?: string;
}

interface NewOrderModalProps {
  aberto: boolean;
  usuarioAtual: Usuario | null;
  contaAtiva: boolean;
  sistemas: SistemaEspacial[];
  cenas: CenaSTAC[];
  aoiMapa: AoiAtiva | null;
  dataInicioPadrao: string;
  dataFimPadrao: string;
  pedidosLiberacaoPorCenaId: Record<string, string>;
  modoApi?: boolean;
  onVerificarAcervoApi?: (
    params: {
      aoi: AoiPedidoRascunho;
      janelaInicio: string;
      janelaFim: string;
      tipoSensor: TipoSensor;
      sistemaPreferencialId?: string;
    },
    signal?: AbortSignal
  ) => Promise<ResultadoVerificacaoAcervoApiUI>;
  onFechar: () => void;
  onIrDesenharAoiNoMapa: () => void;
  onSanitizarArquivoAoiPedido: (arquivo: File) => Promise<ResultadoUploadAoiModal>;
  onSubmeterPedido: (dados: DadosSubmissaoPedido) => RetornoOperacaoUI;
}

function formatarIsoCurto(diasOffset: number): string {
  const data = new Date(Date.now() + diasOffset * 24 * 60 * 60 * 1000);
  return data.toISOString().slice(0, 10);
}

export function NewOrderModal({
  aberto,
  usuarioAtual,
  contaAtiva,
  sistemas,
  cenas,
  aoiMapa,
  dataInicioPadrao,
  dataFimPadrao,
  pedidosLiberacaoPorCenaId,
  modoApi = false,
  onVerificarAcervoApi,
  onFechar,
  onIrDesenharAoiNoMapa,
  onSanitizarArquivoAoiPedido,
  onSubmeterPedido,
}: NewOrderModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [titulo, setTitulo] = useState('');
  const [orgaoDemandante, setOrgaoDemandante] = useState('');
  const [finalidade, setFinalidade] = useState('');
  const [prioridade, setPrioridade] = useState<PrioridadePedido>('ALTA');
  const [janelaInicio, setJanelaInicio] = useState('');
  const [janelaFim, setJanelaFim] = useState('');
  const [tipoSensor, setTipoSensor] = useState<TipoSensor>('SAR');
  const [sistemaPreferencialId, setSistemaPreferencialId] = useState('');
  const [maxNuvensPct, setMaxNuvensPct] = useState(20);
  const [aoiSelecionada, setAoiSelecionada] = useState<AoiPedidoRascunho | null>(null);
  const [erroUploadAoi, setErroUploadAoi] = useState<string | null>(null);
  const [validandoUpload, setValidandoUpload] = useState(false);

  const [modalidadeEscolhida, setModalidadeEscolhida] =
    useState<ModalidadePedido>('NOVA_COLETA');
  const [cenaAutorizadaSelecionadaId, setCenaAutorizadaSelecionadaId] = useState('');
  const [cenaRestritaSelecionadaId, setCenaRestritaSelecionadaId] = useState('');
  const [justificativaDuplicidade, setJustificativaDuplicidade] = useState('');
  const [erroFormulario, setErroFormulario] = useState<string | null>(null);
  const [submetendo, setSubmetendo] = useState(false);
  const [verificandoAcervoApi, setVerificandoAcervoApi] = useState(false);
  const [mensagemAcervoApi, setMensagemAcervoApi] = useState<string | null>(null);
  const [erroVerificacaoApi, setErroVerificacaoApi] = useState<string | null>(null);
  const [resultadoAcervoApi, setResultadoAcervoApi] =
    useState<ResultadoVerificacaoAcervoApiUI | null>(null);

  // Reinicializa estado do rascunho ao abrir o modal
  useEffect(() => {
    if (!aberto) return;

    setTitulo('');
    setOrgaoDemandante(usuarioAtual?.orgao ?? '');
    setFinalidade('');
    setPrioridade('ALTA');
    setJanelaInicio(dataInicioPadrao || formatarIsoCurto(-20));
    setJanelaFim(dataFimPadrao || formatarIsoCurto(15));
    setTipoSensor('SAR');
    setSistemaPreferencialId('');
    setMaxNuvensPct(20);
    setAoiSelecionada(
      aoiMapa
        ? {
            origem: 'MAPA',
            label: aoiMapa.label,
            bbox: aoiMapa.bbox,
            featureCollection: aoiMapa.featureCollection,
          }
        : null
    );
    setErroUploadAoi(null);
    setErroFormulario(null);
    setJustificativaDuplicidade('');
    setCenaAutorizadaSelecionadaId('');
    setCenaRestritaSelecionadaId('');
    setModalidadeEscolhida('NOVA_COLETA');
  }, [aberto, usuarioAtual, aoiMapa, dataInicioPadrao, dataFimPadrao]);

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

  const sistemasDisponiveis = useMemo(
    () => sistemas.filter((s) => s.ativo && s.tipo_sensor === tipoSensor),
    [sistemas, tipoSensor]
  );

  // Garante coerência entre tecnologia e sistema preferencial
  useEffect(() => {
    if (
      sistemaPreferencialId &&
      !sistemasDisponiveis.some((s) => s.id === sistemaPreferencialId)
    ) {
      setSistemaPreferencialId('');
    }
  }, [sistemasDisponiveis, sistemaPreferencialId]);

  const janelaValida =
    Boolean(janelaInicio) && Boolean(janelaFim) && janelaFim >= janelaInicio;

  // Pré-verificação server-side (POST /api/v1/pedidos/verificar-acervo) no modo API
  useEffect(() => {
    if (!modoApi || !onVerificarAcervoApi || !aberto || !aoiSelecionada || !janelaValida) {
      setResultadoAcervoApi(null);
      setMensagemAcervoApi(null);
      setErroVerificacaoApi(null);
      setVerificandoAcervoApi(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setVerificandoAcervoApi(true);
      setErroVerificacaoApi(null);
      onVerificarAcervoApi(
        {
          aoi: aoiSelecionada,
          janelaInicio,
          janelaFim,
          tipoSensor,
          sistemaPreferencialId: sistemaPreferencialId || undefined,
        },
        controller.signal
      )
        .then((res) => {
          if (controller.signal.aborted) return;
          if (!res.ok) {
            setErroVerificacaoApi(res.erro ?? 'Falha ao verificar acervo no servidor.');
            setResultadoAcervoApi(null);
            setMensagemAcervoApi(null);
            return;
          }
          setResultadoAcervoApi(res);
          setMensagemAcervoApi(res.mensagemPtBr ?? null);
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setErroVerificacaoApi('Não foi possível consultar a antiduplicidade no servidor.');
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setVerificandoAcervoApi(false);
          }
        });
    }, 250);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [
    modoApi,
    onVerificarAcervoApi,
    aberto,
    aoiSelecionada,
    janelaValida,
    janelaInicio,
    janelaFim,
    tipoSensor,
    sistemaPreferencialId,
  ]);

  const antiduplicidade = useMemo(() => {
    if (!aberto || !aoiSelecionada || !janelaValida) {
      return {
        cenasAutorizadas: [],
        cenasDescobertaRestrita: [],
        idsOcultosTriagemSilenciosa: [],
      };
    }
    if (modoApi && onVerificarAcervoApi) {
      return {
        cenasAutorizadas: resultadoAcervoApi?.cenasAutorizadas ?? [],
        cenasDescobertaRestrita: resultadoAcervoApi?.cenasDescobertaRestrita ?? [],
        idsOcultosTriagemSilenciosa: [],
      };
    }
    return analisarAntiduplicidadeAcervo({
      usuario: usuarioAtual,
      cenas,
      aoi: aoiSelecionada.featureCollection,
      aoiBbox: aoiSelecionada.bbox,
      janelaInicio,
      janelaFim,
      tipoSensorPreferencial: tipoSensor,
    });
  }, [
    aberto,
    aoiSelecionada,
    janelaValida,
    modoApi,
    onVerificarAcervoApi,
    resultadoAcervoApi,
    usuarioAtual,
    cenas,
    janelaInicio,
    janelaFim,
    tipoSensor,
  ]);

  const temCenasAutorizadas = antiduplicidade.cenasAutorizadas.length > 0;
  const temCenasDescoberta =
    !temCenasAutorizadas && antiduplicidade.cenasDescobertaRestrita.length > 0;

  // Atualiza sugestão recomendada quando a análise de antiduplicidade muda
  useEffect(() => {
    if (temCenasAutorizadas) {
      const primeiraId = antiduplicidade.cenasAutorizadas[0].cena.id;
      setCenaAutorizadaSelecionadaId((atual) =>
        antiduplicidade.cenasAutorizadas.some((c) => c.cena.id === atual)
          ? atual
          : primeiraId
      );
      setModalidadeEscolhida((atual) =>
        atual === 'NOVA_COLETA' ? 'ATENDIMENTO_ACERVO' : atual
      );
      if (modalidadeEscolhida === 'LIBERACAO_ACESSO') {
        setModalidadeEscolhida('ATENDIMENTO_ACERVO');
      }
      return;
    }

    if (temCenasDescoberta) {
      const primeiraRestritaId = antiduplicidade.cenasDescobertaRestrita[0].id;
      setCenaRestritaSelecionadaId((atual) =>
        antiduplicidade.cenasDescobertaRestrita.some((c) => c.id === atual)
          ? atual
          : primeiraRestritaId
      );
      setModalidadeEscolhida((atual) =>
        atual === 'ATENDIMENTO_ACERVO' || atual === 'NOVA_COLETA'
          ? 'LIBERACAO_ACESSO'
          : atual
      );
      return;
    }

    setModalidadeEscolhida('NOVA_COLETA');
  }, [
    temCenasAutorizadas,
    temCenasDescoberta,
    antiduplicidade.cenasAutorizadas,
    antiduplicidade.cenasDescobertaRestrita,
  ]);

  if (!aberto) return null;

  const handleUploadAoiChange = async (ev: React.ChangeEvent<HTMLInputElement>) => {
    const arquivo = ev.target.files?.[0];
    ev.target.value = '';
    if (!arquivo) return;

    setErroUploadAoi(null);
    setValidandoUpload(true);
    try {
      const res = await onSanitizarArquivoAoiPedido(arquivo);
      if (!res.ok || !res.aoi) {
        setErroUploadAoi(res.erro ?? 'Arquivo rejeitado na validação de segurança.');
        return;
      }
      setAoiSelecionada(res.aoi);
    } finally {
      setValidandoUpload(false);
    }
  };

  const handleSubmit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (submetendo) return;
    setErroFormulario(null);

    if (!contaAtiva || !usuarioAtual) {
      setErroFormulario('Conta inativa ou bloqueada: envio não autorizado.');
      return;
    }
    if (titulo.trim().length < 5) {
      setErroFormulario('Informe um título descritivo com pelo menos 5 caracteres.');
      return;
    }
    if (orgaoDemandante.trim().length < 3) {
      setErroFormulario('Informe o órgão demandante responsável pelo pedido.');
      return;
    }
    if (finalidade.trim().length < 8) {
      setErroFormulario('Descreva a finalidade operacional da missão (mínimo 8 caracteres).');
      return;
    }
    if (!janelaValida) {
      setErroFormulario('A data final da janela temporal deve ser igual ou posterior à inicial.');
      return;
    }
    if (!aoiSelecionada) {
      setErroFormulario(
        'Defina uma Área de Interesse (AOI) herdando do mapa ou importando .geojson/.kml válido.'
      );
      return;
    }

    if (
      temCenasAutorizadas &&
      modalidadeEscolhida === 'NOVA_COLETA' &&
      justificativaDuplicidade.trim().length < 10
    ) {
      setErroFormulario(
        'Para solicitar Nova Coleta havendo cena autorizada no acervo, informe a justificativa operacional (mínimo 10 caracteres).'
      );
      return;
    }

    let cenaReferenciaId: string | undefined;
    let duplicidadeInterna = false;
    let idOcultoSilencioso: string | undefined;

    if (modalidadeEscolhida === 'ATENDIMENTO_ACERVO') {
      cenaReferenciaId =
        cenaAutorizadaSelecionadaId || antiduplicidade.cenasAutorizadas[0]?.cena.id;
      duplicidadeInterna = true;
    } else if (modalidadeEscolhida === 'LIBERACAO_ACESSO') {
      cenaReferenciaId =
        cenaRestritaSelecionadaId || antiduplicidade.cenasDescobertaRestrita[0]?.id;
      duplicidadeInterna = true;
    } else if (temCenasAutorizadas) {
      cenaReferenciaId =
        cenaAutorizadaSelecionadaId || antiduplicidade.cenasAutorizadas[0]?.cena.id;
      duplicidadeInterna = true;
    } else if (antiduplicidade.idsOcultosTriagemSilenciosa.length > 0) {
      // Antiduplicidade silenciosa para o COPE tratar na triagem, sem expor ao solicitante
      duplicidadeInterna = true;
      idOcultoSilencioso = antiduplicidade.idsOcultosTriagemSilenciosa[0];
      cenaReferenciaId = idOcultoSilencioso;
    }

    setSubmetendo(true);
    try {
      const res = await Promise.resolve(
        onSubmeterPedido({
          titulo: titulo.trim(),
          orgaoDemandante: orgaoDemandante.trim(),
          finalidade: finalidade.trim(),
          prioridade,
          janelaInicio,
          janelaFim,
          tipoSensor,
          sistemaPreferencialId: sistemaPreferencialId || undefined,
          maxNuvensPct: tipoSensor === 'SAR' ? undefined : maxNuvensPct,
          aoi: aoiSelecionada,
          modalidade: modalidadeEscolhida,
          cenaReferenciaId,
          justificativaDuplicidade:
            temCenasAutorizadas && modalidadeEscolhida === 'NOVA_COLETA'
              ? justificativaDuplicidade.trim()
              : undefined,
          duplicidadeDetectadaInterna: duplicidadeInterna,
          idOcultoTriagemSilenciosa: idOcultoSilencioso,
        })
      );

      if (!res.ok) {
        if (res.erro) setErroFormulario(res.erro);
        return;
      }
      onFechar();
    } finally {
      setSubmetendo(false);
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
        aria-labelledby="titulo-modal-novo-pedido"
      >
        <header className="modal-header">
          <div>
            <div className="details-badges-row">
              <span className="badge-eo badge-stac">Módulo B · STAPI Order</span>
              <span className="badge-eo badge-sensor">Antiduplicidade Segura (Trava 2)</span>
            </div>
            <h2 id="titulo-modal-novo-pedido" className="modal-title">
              Nova Solicitação de Imageamento
            </h2>
          </div>
          <button
            type="button"
            className="btn-icon-subtle"
            onClick={onFechar}
            aria-label="Fechar formulário de novo pedido"
          >
            ✕
          </button>
        </header>

        <form className="modal-body-scroll" onSubmit={handleSubmit}>
          {!contaAtiva && (
            <div className="fail-closed-banner" role="alert">
              Conta inativa ou bloqueada: envio de pedidos desabilitado.
            </div>
          )}

          <div className="form-grid-2">
            <div className="filter-group">
              <label htmlFor="pedido-titulo" className="filter-label">
                Título da missão *
              </label>
              <input
                id="pedido-titulo"
                type="text"
                className="eo-input"
                placeholder="Ex.: Monitoramento de cheia e infraestrutura crítica"
                value={titulo}
                onChange={(e) => setTitulo(e.target.value)}
                disabled={!contaAtiva}
                required
              />
            </div>

            <div className="filter-group">
              <label htmlFor="pedido-orgao" className="filter-label">
                Órgão demandante *
              </label>
              <input
                id="pedido-orgao"
                type="text"
                className="eo-input"
                placeholder="Ex.: Defesa Civil / COPE"
                value={orgaoDemandante}
                onChange={(e) => setOrgaoDemandante(e.target.value)}
                disabled={!contaAtiva}
                required
              />
            </div>
          </div>

          <div className="filter-group">
            <label htmlFor="pedido-finalidade" className="filter-label">
              Finalidade operacional e requisitos técnicos *
            </label>
            <textarea
              id="pedido-finalidade"
              className="eo-textarea"
              rows={2}
              placeholder="Descreva o objetivo da coleta, alvos prioritários e contexto operacional..."
              value={finalidade}
              onChange={(e) => setFinalidade(e.target.value)}
              disabled={!contaAtiva}
              required
            />
          </div>

          <div className="form-grid-3">
            <div className="filter-group">
              <label htmlFor="pedido-prioridade" className="filter-label">
                Urgência operacional / Prioridade
              </label>
              <select
                id="pedido-prioridade"
                className="eo-select"
                value={prioridade}
                onChange={(e) => setPrioridade(e.target.value as PrioridadePedido)}
                disabled={!contaAtiva}
              >
                {(['BAIXA', 'MEDIA', 'ALTA', 'CRITICA'] as PrioridadePedido[]).map((p) => (
                  <option key={p} value={p}>
                    {LABEL_PRIORIDADE_PEDIDO[p]}
                  </option>
                ))}
              </select>
            </div>

            <div className="filter-group">
              <label htmlFor="pedido-janela-inicio" className="filter-label">
                Janela temporal — Início *
              </label>
              <input
                id="pedido-janela-inicio"
                type="date"
                className="eo-input"
                value={janelaInicio}
                onChange={(e) => setJanelaInicio(e.target.value)}
                disabled={!contaAtiva}
                required
              />
            </div>

            <div className="filter-group">
              <label htmlFor="pedido-janela-fim" className="filter-label">
                Janela temporal — Fim *
              </label>
              <input
                id="pedido-janela-fim"
                type="date"
                className="eo-input"
                value={janelaFim}
                onChange={(e) => setJanelaFim(e.target.value)}
                disabled={!contaAtiva}
                required
              />
            </div>
          </div>

          <div className="form-grid-3">
            <div className="filter-group">
              <label htmlFor="pedido-sensor" className="filter-label">
                Tecnologia espacial
              </label>
              <select
                id="pedido-sensor"
                className="eo-select"
                value={tipoSensor}
                onChange={(e) => setTipoSensor(e.target.value as TipoSensor)}
                disabled={!contaAtiva}
              >
                <option value="SAR">SAR (Radar)</option>
                <option value="OPTICO">Óptico</option>
                <option value="COMERCIAL">Comercial VHR</option>
              </select>
            </div>

            <div className="filter-group">
              <label htmlFor="pedido-sistema" className="filter-label">
                Sistema espacial preferencial
              </label>
              <select
                id="pedido-sistema"
                className="eo-select"
                value={sistemaPreferencialId}
                onChange={(e) => setSistemaPreferencialId(e.target.value)}
                disabled={!contaAtiva}
              >
                <option value="">Qualquer sistema ativo ({LABEL_SENSOR[tipoSensor]})</option>
                {sistemasDisponiveis.map((sys) => (
                  <option key={sys.id} value={sys.id}>
                    {sys.sigla} — {sys.nome} ({sys.resolucao_m} m)
                  </option>
                ))}
              </select>
            </div>

            <div className="filter-group">
              <label htmlFor="pedido-nuvens" className="filter-label">
                Cobertura máx. de nuvens (%)
              </label>
              {tipoSensor === 'SAR' ? (
                <div className="sensor-sar-note">
                  SAR independe de nuvens (operação todo-tempo).
                </div>
              ) : (
                <input
                  id="pedido-nuvens"
                  type="number"
                  min={0}
                  max={100}
                  className="eo-input"
                  value={maxNuvensPct}
                  onChange={(e) =>
                    setMaxNuvensPct(
                      Math.max(0, Math.min(100, Number(e.target.value) || 0))
                    )
                  }
                  disabled={!contaAtiva}
                />
              )}
            </div>
          </div>

          <section className="aoi-form-box" aria-label="Área de Interesse do pedido">
            <div className="aoi-form-header">
              <div>
                <h3 className="section-subtitle">Área de Interesse (AOI) *</h3>
                <p className="muted-note">
                  Herdada do mapa ou importada com sanitização obrigatória (`geoSanitizer.ts`).
                </p>
              </div>
              <div className="aoi-form-buttons">
                {aoiMapa && (
                  <button
                    type="button"
                    className="btn-card-action"
                    disabled={!contaAtiva}
                    onClick={() => {
                      setErroUploadAoi(null);
                      setAoiSelecionada({
                        origem: 'MAPA',
                        label: aoiMapa.label,
                        bbox: aoiMapa.bbox,
                        featureCollection: aoiMapa.featureCollection,
                      });
                    }}
                  >
                    Usar AOI do Mapa
                  </button>
                )}
                <button
                  type="button"
                  className="btn-card-action"
                  disabled={!contaAtiva || validandoUpload}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {validandoUpload ? 'Sanitizando...' : 'Importar .geojson / .kml'}
                </button>
                <button
                  type="button"
                  className="btn-card-action"
                  onClick={onIrDesenharAoiNoMapa}
                >
                  Desenhar AOI no Mapa
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".geojson,.kml"
                  hidden
                  onChange={handleUploadAoiChange}
                />
              </div>
            </div>

            {erroUploadAoi && (
              <div className="inline-alert inline-alert-error" role="alert">
                <strong>Upload bloqueado pelo geoSanitizer:</strong> {erroUploadAoi}
              </div>
            )}

            {aoiSelecionada ? (
              <div className="aoi-selected-summary">
                <span className="badge-eo badge-stac">
                  {aoiSelecionada.origem === 'MAPA' ? 'AOI do Mapa' : 'AOI Sanitizada'}
                </span>
                <span>{aoiSelecionada.label}</span>
                <code className="mono">{formatarBBox(aoiSelecionada.bbox)}</code>
              </div>
            ) : (
              <div className="inline-alert inline-alert-muted">
                Nenhuma AOI definida ainda. Importe um arquivo <code>.geojson</code>/<code>.kml</code>{' '}
                ou volte ao mapa para desenhar o BBox.
              </div>
            )}
          </section>

          {/* Painel automático de Antiduplicidade Segura (Trava 2) */}
          {aoiSelecionada && janelaValida && (
            <section
              className="antidup-panel"
              aria-label="Verificação automática de antiduplicidade no acervo"
            >
              <div className="antidup-header">
                <h3 className="section-subtitle">
                  Verificação Automática no Acervo (Antiduplicidade)
                </h3>
                <span className="muted-note">
                  {modoApi
                    ? 'Pré-verificação server-side (/api/v1/pedidos/verificar-acervo)'
                    : 'Cruzamento AOI × Janela Temporal × Permissões'}
                </span>
              </div>

              {verificandoAcervoApi && (
                <div className="sidebar-loading-pill" role="status">
                  Verificando sobreposição espacial no acervo do servidor...
                </div>
              )}

              {erroVerificacaoApi && (
                <div className="inline-alert inline-alert-error" role="alert">
                  {erroVerificacaoApi}
                </div>
              )}

              {mensagemAcervoApi && !verificandoAcervoApi && (
                <div className="inline-alert inline-alert-cyan">
                  {mensagemAcervoApi}
                </div>
              )}

              {temCenasAutorizadas ? (
                <div className="antidup-box antidup-box-authorized">
                  <div className="antidup-title-row">
                    <span className="badge-eo badge-open">COBERTURA EXISTENTE AUTORIZADA</span>
                    <strong>
                      {antiduplicidade.cenasAutorizadas.length} cena(s) já cobrem esta AOI na
                      janela informada
                    </strong>
                  </div>
                  <p className="antidup-desc">
                    Para evitar coleta orbital duplicada, recomendamos atender imediatamente pelo
                    acervo existente (<code>ATENDIMENTO_ACERVO</code>).
                  </p>

                  <div className="antidup-scene-list">
                    {antiduplicidade.cenasAutorizadas.map((item) => (
                      <label key={item.cena.id} className="antidup-scene-option">
                        <input
                          type="radio"
                          name="cena-autorizada-ref"
                          value={item.cena.id}
                          checked={cenaAutorizadaSelecionadaId === item.cena.id}
                          onChange={() => setCenaAutorizadaSelecionadaId(item.cena.id)}
                        />
                        <div className="antidup-scene-meta">
                          <span className="mono">
                            <strong>{item.cena.stac_id}</strong> · {LABEL_SENSOR[item.cena.tipo_sensor]}
                          </span>
                          <span>
                            {item.cena.titulo} · {formatarDataCurtaPtBr(item.cena.data_aquisicao)} ·
                            GSD {item.cena.resolucao_m} m
                          </span>
                        </div>
                      </label>
                    ))}
                  </div>

                  <div className="antidup-mode-choice">
                    <label className="mode-radio-card">
                      <input
                        type="radio"
                        name="modalidade-duplicidade"
                        checked={modalidadeEscolhida === 'ATENDIMENTO_ACERVO'}
                        onChange={() => setModalidadeEscolhida('ATENDIMENTO_ACERVO')}
                      />
                      <div>
                        <strong>Atender pelo Acervo Existente (Recomendado)</strong>
                        <span>
                          Conclui o pedido vinculando a cena selecionada para download/Clip &amp; Ship
                          imediato.
                        </span>
                      </div>
                    </label>

                    <label className="mode-radio-card">
                      <input
                        type="radio"
                        name="modalidade-duplicidade"
                        checked={modalidadeEscolhida === 'NOVA_COLETA'}
                        onChange={() => setModalidadeEscolhida('NOVA_COLETA')}
                      />
                      <div>
                        <strong>Solicitar Nova Coleta (Exceção Justificada)</strong>
                        <span>
                          Mantém solicitação de tasking mediante justificativa registrada para análise do
                          COPE.
                        </span>
                      </div>
                    </label>
                  </div>

                  {modalidadeEscolhida === 'NOVA_COLETA' && (
                    <div className="filter-group">
                      <label htmlFor="justificativa-duplicidade" className="filter-label">
                        Justificativa obrigatória para coleta adicional *
                      </label>
                      <textarea
                        id="justificativa-duplicidade"
                        className="eo-textarea"
                        rows={2}
                        placeholder="Ex.: Necessidade de nova passagem pós-evento extremo para análise de mudança..."
                        value={justificativaDuplicidade}
                        onChange={(e) => setJustificativaDuplicidade(e.target.value)}
                      />
                    </div>
                  )}
                </div>
              ) : temCenasDescoberta ? (
                <div className="antidup-box antidup-box-restricted">
                  <div className="antidup-title-row">
                    <span className="badge-eo badge-amber-dashed">
                      ACERVO RESTRITO DETECTADO (DESCOBERTA)
                    </span>
                    <strong>Cobertura protegida compatível encontrada</strong>
                  </div>
                  <p className="antidup-desc">
                    Há cena classificada como RESTRITA cobrindo a área. Metadados operacionais,
                    geometria e miniatura permanecem protegidos até aprovação do COPE.
                  </p>

                  <div className="antidup-scene-list">
                    {antiduplicidade.cenasDescobertaRestrita.map((item) => {
                      const protocolo = pedidosLiberacaoPorCenaId[item.id];
                      return (
                        <label key={item.id} className="antidup-scene-option">
                          <input
                            type="radio"
                            name="cena-restrita-ref"
                            value={item.id}
                            checked={cenaRestritaSelecionadaId === item.id}
                            onChange={() => setCenaRestritaSelecionadaId(item.id)}
                          />
                          <div className="antidup-scene-meta">
                            <span className="mono">
                              <strong>{item.stac_id_mascarado}</strong> ·{' '}
                              {LABEL_SENSOR[item.tipo_sensor]}
                            </span>
                            <span>
                              {item.regiao_label} · Período: {item.periodo_mes_ano}
                              {protocolo ? ` · Protocolo existente: ${protocolo}` : ''}
                            </span>
                          </div>
                        </label>
                      );
                    })}
                  </div>

                  <div className="antidup-mode-choice">
                    <label className="mode-radio-card">
                      <input
                        type="radio"
                        name="modalidade-restrita"
                        checked={modalidadeEscolhida === 'LIBERACAO_ACESSO'}
                        onChange={() => setModalidadeEscolhida('LIBERACAO_ACESSO')}
                      />
                      <div>
                        <strong>Solicitar Liberação de Acesso (Recomendado)</strong>
                        <span>
                          Abre pedido na modalidade <code>LIBERACAO_ACESSO</code> evitando nova coleta.
                        </span>
                      </div>
                    </label>

                    <label className="mode-radio-card">
                      <input
                        type="radio"
                        name="modalidade-restrita"
                        checked={modalidadeEscolhida === 'NOVA_COLETA'}
                        onChange={() => setModalidadeEscolhida('NOVA_COLETA')}
                      />
                      <div>
                        <strong>Solicitar Nova Coleta (Tasking Independente)</strong>
                        <span>Envia pedido padrão de nova aquisição para triagem do COPE.</span>
                      </div>
                    </label>
                  </div>
                </div>
              ) : (
                <div className="antidup-box antidup-box-neutral">
                  <div className="antidup-title-row">
                    <span className="badge-eo badge-sensor">NOVA COLETA (TASKING)</span>
                    <strong>Nenhuma cobertura compatível visível no catálogo</strong>
                  </div>
                  <p className="antidup-desc">
                    Nenhuma cobertura compatível visível no catálogo para a AOI e janela informadas.
                    A solicitação será submetida como Nova Coleta (<code>NOVA_COLETA</code>) para
                    triagem do Engenheiro COPE.
                  </p>
                </div>
              )}
            </section>
          )}

          {erroFormulario && (
            <div className="inline-alert inline-alert-error" role="alert">
              {erroFormulario}
            </div>
          )}

          <footer className="modal-footer">
            <button type="button" className="btn-details-secondary" onClick={onFechar}>
              Cancelar
            </button>
            <button
              type="submit"
              className="btn-primary-solid"
              disabled={!contaAtiva || submetendo || verificandoAcervoApi}
            >
              {submetendo
                ? 'Enviando pedido...'
                : modalidadeEscolhida === 'ATENDIMENTO_ACERVO'
                  ? 'Confirmar Atendimento pelo Acervo'
                  : modalidadeEscolhida === 'LIBERACAO_ACESSO'
                    ? 'Enviar Solicitação de Liberação'
                    : 'Enviar Pedido de Nova Coleta'}
            </button>
          </footer>
        </form>
      </section>
    </div>
  );
}
