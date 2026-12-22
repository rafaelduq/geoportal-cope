import { useMemo, useState } from 'react';
import {
  podeAcessarCenaCompleta,
  podeGerenciarPedidos,
  podeVisualizarPedido,
} from '../security/permissions';
import type {
  BBox,
  CenaSTAC,
  ModalidadePedido,
  PedidoImageamento,
  SistemaEspacial,
  StatusPedido,
  Usuario,
} from '../types/models';
import {
  extrairOrgaoEFinalidade,
  LABEL_MODALIDADE_PEDIDO,
  LABEL_PRIORIDADE_CURTA,
  LABEL_STAPI_STATUS,
  LABEL_STATUS_PEDIDO,
} from '../utils/antiduplicidade';
import {
  formatarDataCurtaPtBr,
  formatarDataHoraPtBr,
  LABEL_SENSOR,
} from '../utils/scenePreview';
import { formatarBBox } from '../utils/spatial';

interface MyOrdersViewProps {
  usuarioAtual: Usuario | null;
  contaAtiva: boolean;
  usuarios: Usuario[];
  sistemas: SistemaEspacial[];
  cenas: CenaSTAC[];
  pedidos: PedidoImageamento[];
  temAoiMapa: boolean;
  modoApi?: boolean;
  carregandoPedidos?: boolean;
  onRecarregarPedidos?: () => void;
  onConsultarDetalhePedido?: (pedidoId: string) => Promise<void> | void;
  onAbrirNovoPedido: () => void;
  onVerAoiNoMapa: (pedido: PedidoImageamento) => void;
  onAbrirCenaNoMapa: (cenaId: string) => void;
  onAbrirEntregasCena: (cenaId: string, bboxPedido: BBox, protocoloPedido: string) => void;
}

const ETAPAS_STAPI = [
  { id: 'SOLICITADO', label: 'Solicitado' },
  { id: 'TRIAGEM', label: 'Triagem' },
  { id: 'APROVADO', label: 'Aprovado' },
  { id: 'EM_COLETA', label: 'Em Coleta' },
  { id: 'ENTREGUE', label: 'Entregue' },
] as const;

function indiceEtapaAtual(status: StatusPedido): number {
  switch (status) {
    case 'SOLICITADO':
      return 0;
    case 'TRIAGEM':
    case 'AGUARDANDO_LIBERACAO':
      return 1;
    case 'APROVADO':
      return 2;
    case 'EM_COLETA':
      return 3;
    case 'ATENDIDO_ACERVO':
    case 'ENTREGUE':
      return 4;
    case 'REJEITADO':
      return -1;
  }
}

function classeStatusPedido(status: StatusPedido): string {
  switch (status) {
    case 'ENTREGUE':
    case 'ATENDIDO_ACERVO':
      return 'badge-open';
    case 'REJEITADO':
      return 'badge-restricted';
    case 'AGUARDANDO_LIBERACAO':
      return 'badge-amber-dashed';
    case 'EM_COLETA':
    case 'APROVADO':
      return 'badge-stac';
    default:
      return 'badge-sensor';
  }
}

function classePrioridade(prioridade: PedidoImageamento['prioridade']): string {
  switch (prioridade) {
    case 'CRITICA':
      return 'badge-restricted';
    case 'ALTA':
      return 'badge-amber-dashed';
    case 'MEDIA':
      return 'badge-stac';
    default:
      return 'badge-sensor';
  }
}

export function MyOrdersView({
  usuarioAtual,
  contaAtiva,
  usuarios,
  sistemas,
  cenas,
  pedidos,
  temAoiMapa,
  modoApi = false,
  carregandoPedidos = false,
  onRecarregarPedidos,
  onConsultarDetalhePedido,
  onAbrirNovoPedido,
  onVerAoiNoMapa,
  onAbrirCenaNoMapa,
  onAbrirEntregasCena,
}: MyOrdersViewProps) {
  const [busca, setBusca] = useState('');
  const [filtroModalidade, setFiltroModalidade] = useState<'TODAS' | ModalidadePedido>('TODAS');
  const [filtroStatus, setFiltroStatus] = useState<'TODOS' | StatusPedido>('TODOS');
  const [historicosExpandidos, setHistoricosExpandidos] = useState<Record<string, boolean>>({});

  const usuariosPorId = useMemo(
    () => new Map(usuarios.map((u) => [u.id, u])),
    [usuarios]
  );
  const sistemasPorId = useMemo(
    () => new Map(sistemas.map((s) => [s.id, s])),
    [sistemas]
  );
  const cenasPorId = useMemo(
    () => new Map(cenas.map((c) => [c.id, c])),
    [cenas]
  );

  const pedidosVisiveis = useMemo(
    () => pedidos.filter((p) => podeVisualizarPedido(usuarioAtual, p)),
    [pedidos, usuarioAtual]
  );

  const pedidosFiltrados = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return pedidosVisiveis.filter((p) => {
      if (filtroModalidade !== 'TODAS' && p.modalidade !== filtroModalidade) return false;
      if (filtroStatus !== 'TODOS' && p.status !== filtroStatus) return false;

      if (termo) {
        const autor = usuariosPorId.get(p.solicitante_id);
        const alvo = `${p.codigo} ${p.titulo} ${p.descricao} ${autor?.nome ?? ''} ${autor?.orgao ?? ''}`.toLowerCase();
        if (!alvo.includes(termo)) return false;
      }

      return true;
    });
  }, [pedidosVisiveis, busca, filtroModalidade, filtroStatus, usuariosPorId]);

  const indicadores = useMemo(() => {
    const pendentes = pedidosVisiveis.filter(
      (p) =>
        p.status === 'SOLICITADO' ||
        p.status === 'TRIAGEM' ||
        p.status === 'AGUARDANDO_LIBERACAO' ||
        p.status === 'APROVADO'
    ).length;
    const emColeta = pedidosVisiveis.filter((p) => p.status === 'EM_COLETA').length;
    const concluidos = pedidosVisiveis.filter(
      (p) => p.status === 'ENTREGUE' || p.status === 'ATENDIDO_ACERVO'
    ).length;
    return { total: pedidosVisiveis.length, pendentes, emColeta, concluidos };
  }, [pedidosVisiveis]);

  const ehGestorCope = podeGerenciarPedidos(usuarioAtual);

  if (!contaAtiva || !usuarioAtual) {
    return (
      <section className="orders-workspace" aria-label="Meus Pedidos bloqueado">
        <div className="orders-container">
          <div className="fail-closed-banner" role="alert">
            <strong>Acesso bloqueado (fail-closed):</strong>{' '}
            {usuarioAtual
              ? `a conta ${usuarioAtual.nome} está com status ${usuarioAtual.status_conta}.`
              : 'nenhuma sessão ativa encontrada.'}{' '}
            A visualização e criação de pedidos estão bloqueadas.
          </div>
        </div>
      </section>
    );
  }

  const alternarHistorico = (pedidoId: string) => {
    const vaiExpandir = !historicosExpandidos[pedidoId];
    setHistoricosExpandidos((prev) => ({
      ...prev,
      [pedidoId]: vaiExpandir,
    }));
    if (vaiExpandir && modoApi && onConsultarDetalhePedido) {
      void onConsultarDetalhePedido(pedidoId);
    }
  };

  return (
    <section className="orders-workspace" aria-label="Módulo B — Meus Pedidos e Rastreabilidade STAPI">
      <div className="orders-container">
        <header className="orders-header">
          <div>
            <div className="details-badges-row">
              <span className="badge-eo badge-stac">Módulo B · Rastreabilidade STAPI</span>
              <span className="badge-eo badge-sensor">
                {ehGestorCope
                  ? 'Visão COPE / ADMIN (todos os pedidos)'
                  : 'Escopo Solicitante (apenas pedidos próprios)'}
              </span>
            </div>
            <h2 className="orders-title">Meus Pedidos de Imageamento</h2>
            <p className="orders-subtitle">
              Acompanhamento de solicitações, antiduplicidade segura e acesso direto às entregas SAR/Óptico.
            </p>
          </div>

          <div className="sidebar-header-actions">
            {modoApi && onRecarregarPedidos && (
              <button
                type="button"
                className="btn-card-action"
                disabled={carregandoPedidos}
                onClick={onRecarregarPedidos}
              >
                {carregandoPedidos ? 'Atualizando...' : 'Atualizar Pedidos'}
              </button>
            )}
            <button
              type="button"
              className="btn-primary-solid"
              onClick={onAbrirNovoPedido}
            >
              {temAoiMapa ? '+ Novo Pedido (com AOI do Mapa)' : '+ Novo Pedido de Imagem'}
            </button>
          </div>
        </header>

        {modoApi && carregandoPedidos && (
          <div className="sidebar-loading-pill" role="status">
            Sincronizando pedidos com /api/v1/pedidos...
          </div>
        )}

        <div className="orders-kpi-row">
          <div className="kpi-card">
            <span className="kpi-label">Pedidos no escopo</span>
            <strong className="kpi-value">{indicadores.total}</strong>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">Aguardando / Triagem</span>
            <strong className="kpi-value">{indicadores.pendentes}</strong>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">Em Coleta (STAPI running)</span>
            <strong className="kpi-value">{indicadores.emColeta}</strong>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">Entregues / Acervo</span>
            <strong className="kpi-value">{indicadores.concluidos}</strong>
          </div>
        </div>

        <div className="orders-filters-bar">
          <div className="filter-group orders-search-group">
            <label htmlFor="orders-busca" className="filter-label">
              Buscar por código, missão ou órgão
            </label>
            <input
              id="orders-busca"
              type="search"
              className="eo-input"
              placeholder="Ex.: COPE-2026, Tapajós, Defesa Civil..."
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
            />
          </div>

          <div className="filter-group">
            <label htmlFor="orders-modalidade" className="filter-label">
              Modalidade
            </label>
            <select
              id="orders-modalidade"
              className="eo-select"
              value={filtroModalidade}
              onChange={(e) =>
                setFiltroModalidade(e.target.value as 'TODAS' | ModalidadePedido)
              }
            >
              <option value="TODAS">Todas as modalidades</option>
              <option value="NOVA_COLETA">{LABEL_MODALIDADE_PEDIDO.NOVA_COLETA}</option>
              <option value="ATENDIMENTO_ACERVO">{LABEL_MODALIDADE_PEDIDO.ATENDIMENTO_ACERVO}</option>
              <option value="LIBERACAO_ACESSO">{LABEL_MODALIDADE_PEDIDO.LIBERACAO_ACESSO}</option>
            </select>
          </div>

          <div className="filter-group">
            <label htmlFor="orders-status" className="filter-label">
              Status STAPI
            </label>
            <select
              id="orders-status"
              className="eo-select"
              value={filtroStatus}
              onChange={(e) => setFiltroStatus(e.target.value as 'TODOS' | StatusPedido)}
            >
              <option value="TODOS">Todos os status</option>
              {(Object.keys(LABEL_STATUS_PEDIDO) as StatusPedido[]).map((st) => (
                <option key={st} value={st}>
                  {LABEL_STATUS_PEDIDO[st]}
                </option>
              ))}
            </select>
          </div>
        </div>

        {pedidosFiltrados.length === 0 ? (
          <div className="sidebar-empty">
            Nenhum pedido encontrado para os filtros aplicados. Clique em{' '}
            <strong>+ Novo Pedido de Imagem</strong> para registrar uma solicitação.
          </div>
        ) : (
          <div className="orders-list">
            {pedidosFiltrados.map((pedido) => {
              const solicitante = usuariosPorId.get(pedido.solicitante_id);
              const { orgaoDemandante, finalidade } = extrairOrgaoEFinalidade(
                pedido.descricao,
                solicitante?.orgao ?? 'Órgão não informado'
              );
              const sistemaPreferencial = pedido.sistema_preferencial_id
                ? sistemasPorId.get(pedido.sistema_preferencial_id)
                : undefined;

              const cenaEntregueId =
                pedido.cenas_vinculadas_ids[0] ??
                (pedido.status === 'ENTREGUE' || pedido.status === 'ATENDIDO_ACERVO'
                  ? pedido.cena_referencia_id
                  : undefined);
              const cenaEntregue = cenaEntregueId ? cenasPorId.get(cenaEntregueId) : undefined;
              const podeAcessarCenaEntregue = Boolean(
                (cenaEntregue && podeAcessarCenaCompleta(usuarioAtual, cenaEntregue)) ||
                  (modoApi &&
                    cenaEntregueId &&
                    (pedido.status === 'ENTREGUE' || pedido.status === 'ATENDIDO_ACERVO'))
              );

              const cenaLiberacaoPendenteId =
                pedido.modalidade === 'LIBERACAO_ACESSO' &&
                pedido.status === 'AGUARDANDO_LIBERACAO'
                  ? pedido.cena_referencia_id
                  : undefined;

              const etapaIdx = indiceEtapaAtual(pedido.status);
              const historicoExpandido = Boolean(historicosExpandidos[pedido.id]);
              const eventosVisiveis = historicoExpandido
                ? pedido.historico
                : pedido.historico.slice(-2);

              // Somente COPE/ADMIN visualizam marcador de duplicidade silenciosa
              const mostrarSinalDuplicidadeSilenciosa =
                ehGestorCope &&
                pedido.modalidade === 'NOVA_COLETA' &&
                pedido.duplicidade_detectada &&
                pedido.cena_referencia_id;

              return (
                <article key={pedido.id} className="order-card">
                  <div className="order-card-top">
                    <div className="order-badges">
                      <span className="badge-eo badge-protocolo mono">{pedido.codigo}</span>
                      <span className={`badge-eo ${classeStatusPedido(pedido.status)}`}>
                        {LABEL_STATUS_PEDIDO[pedido.status]}
                      </span>
                      <span className="badge-eo badge-sensor mono">
                        STAPI: {LABEL_STAPI_STATUS[pedido.stapi_order_status]}
                      </span>
                      <span className="badge-eo badge-sensor">
                        {LABEL_MODALIDADE_PEDIDO[pedido.modalidade]}
                      </span>
                      <span className={`badge-eo ${classePrioridade(pedido.prioridade)}`}>
                        Prioridade {LABEL_PRIORIDADE_CURTA[pedido.prioridade]}
                      </span>
                    </div>
                    <span className="muted-note">
                      Atualizado em {formatarDataHoraPtBr(pedido.atualizado_em)}
                    </span>
                  </div>

                  <h3 className="order-card-title">{pedido.titulo}</h3>
                  <p className="order-card-desc">{finalidade}</p>

                  <dl className="order-meta-grid">
                    <div className="order-meta-item">
                      <dt>Órgão demandante / Solicitante</dt>
                      <dd>
                        {orgaoDemandante}
                        {solicitante ? ` · ${solicitante.nome}` : ''}
                      </dd>
                    </div>
                    <div className="order-meta-item">
                      <dt>Tecnologia / Sistema</dt>
                      <dd>
                        {LABEL_SENSOR[pedido.tipo_sensor]}
                        {sistemaPreferencial ? ` · ${sistemaPreferencial.sigla}` : ''}
                        {pedido.max_nuvens_pct !== undefined
                          ? ` · Máx. ${pedido.max_nuvens_pct}% nuvens`
                          : ''}
                      </dd>
                    </div>
                    <div className="order-meta-item">
                      <dt>Janela temporal</dt>
                      <dd>
                        {formatarDataCurtaPtBr(pedido.janela_inicio)} até{' '}
                        {formatarDataCurtaPtBr(pedido.janela_fim)}
                      </dd>
                    </div>
                    <div className="order-meta-item">
                      <dt>BBox da AOI</dt>
                      <dd className="mono">{formatarBBox(pedido.bbox)}</dd>
                    </div>
                  </dl>

                  {mostrarSinalDuplicidadeSilenciosa && (
                    <div className="inline-alert inline-alert-amber">
                      <strong>Nota interna de triagem COPE:</strong> possível sobreposição com cena
                      RESTRITA no acervo (antiduplicidade silenciosa preservada para o solicitante).
                    </div>
                  )}

                  {pedido.justificativa_duplicidade && (
                    <div className="inline-alert inline-alert-muted">
                      <strong>Justificativa registrada:</strong> {pedido.justificativa_duplicidade}
                    </div>
                  )}

                  {/* Esteira visual STAPI */}
                  <div className="stapi-stepper" aria-label="Linha de etapas STAPI">
                    {pedido.status === 'REJEITADO' ? (
                      <div className="stapi-rejected-pill">
                        Fluxo STAPI encerrado como REJEITADO (status: rejected)
                      </div>
                    ) : (
                      ETAPAS_STAPI.map((etapa, idx) => {
                        const concluida = idx < etapaIdx;
                        const atual = idx === etapaIdx;
                        const labelEtapa =
                          idx === 4 && pedido.status === 'ATENDIDO_ACERVO'
                            ? 'Atendido (Acervo)'
                            : idx === 1 && pedido.status === 'AGUARDANDO_LIBERACAO'
                              ? 'Aguard. Liberação'
                              : etapa.label;

                        return (
                          <div
                            key={etapa.id}
                            className={`stapi-step ${
                              concluida
                                ? 'stapi-step-done'
                                : atual
                                  ? 'stapi-step-current'
                                  : ''
                            }`}
                          >
                            <span className="stapi-step-dot" />
                            <span className="stapi-step-label">{labelEtapa}</span>
                          </div>
                        );
                      })
                    )}
                  </div>

                  {/* Histórico resumido */}
                  <div className="order-history-box">
                    <div className="order-history-header">
                      <span>Histórico de Rastreabilidade ({pedido.historico.length})</span>
                      {pedido.historico.length > 2 && (
                        <button
                          type="button"
                          className="btn-link-subtle"
                          onClick={() => alternarHistorico(pedido.id)}
                        >
                          {historicoExpandido ? 'Mostrar resumo' : 'Ver histórico completo'}
                        </button>
                      )}
                    </div>
                    <ul className="order-history-list">
                      {eventosVisiveis.map((ev) => (
                        <li key={ev.id} className="order-history-item">
                          <span className="mono order-history-time">
                            {formatarDataHoraPtBr(ev.timestamp)}
                          </span>
                          <span className="order-history-action">{ev.acao}</span>
                          <span className="order-history-details">{ev.detalhes}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="order-card-actions">
                    <button
                      type="button"
                      className="btn-card-action"
                      onClick={() => onVerAoiNoMapa(pedido)}
                    >
                      Ver AOI no Mapa
                    </button>

                    {cenaEntregueId && podeAcessarCenaEntregue && (
                      <>
                        <button
                          type="button"
                          className="btn-primary-compact"
                          onClick={() =>
                            onAbrirEntregasCena(cenaEntregueId, pedido.bbox, pedido.codigo)
                          }
                        >
                          Entregas Otimizadas (Download / Clip &amp; Ship / FTP)
                        </button>
                        <button
                          type="button"
                          className="btn-card-action"
                          onClick={() => onAbrirCenaNoMapa(cenaEntregueId)}
                        >
                          Abrir Cena no Mapa ({cenaEntregue?.stac_id ?? cenaEntregueId.slice(0, 8)})
                        </button>
                      </>
                    )}

                    {cenaLiberacaoPendenteId && (
                      <button
                        type="button"
                        className="btn-card-action"
                        onClick={() =>
                          onAbrirEntregasCena(
                            cenaLiberacaoPendenteId,
                            pedido.bbox,
                            pedido.codigo
                          )
                        }
                      >
                        Acessar Entrega (Requer Liberação)
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
