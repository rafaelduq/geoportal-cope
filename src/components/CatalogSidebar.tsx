import {
  podeSincronizarCenaNoMapa,
  podeVisualizarMiniatura,
} from '../security/permissions';
import type {
  BBox,
  CenaVisivelParaUsuario,
  ClassificacaoCena,
  SistemaEspacial,
  TipoSensor,
  Usuario,
} from '../types/models';
import { useQuicklookCena } from '../services/authenticatedMedia';
import {
  formatarDataCurtaPtBr,
  LABEL_SENSOR,
} from '../utils/scenePreview';
import { formatarBBox } from '../utils/spatial';

export interface FiltrosCatalogo {
  busca: string;
  dataInicio: string;
  dataFim: string;
  tipoSensor: 'TODOS' | TipoSensor;
  sistemaId: string;
  classificacao: 'TODAS' | ClassificacaoCena;
}

export interface AoiResumo {
  tipo: 'BBOX' | 'UPLOAD';
  label: string;
  bbox: BBox;
}

interface CatalogSidebarProps {
  usuarioAtual: Usuario | null;
  contaAtiva: boolean;
  sistemas: SistemaEspacial[];
  itensFiltrados: CenaVisivelParaUsuario[];
  totalVisiveisSemFiltro: number;
  filtros: FiltrosCatalogo;
  onAtualizarFiltros: (parcial: Partial<FiltrosCatalogo>) => void;
  onLimparFiltros: () => void;
  aoiResumo: AoiResumo | null;
  onLimparAoi: () => void;
  cenaSelecionadaId: string | null;
  cenaHoverId: string | null;
  onHoverCena: (cenaId: string | null) => void;
  onSelecionarCena: (cenaId: string) => void;
  onSolicitarLiberacao: (cenaId: string) => void;
  pedidosLiberacaoPorCenaId: Record<string, string>;
  onCompararNoSwipe: (cenaId: string) => void;
  onAbrirNovoPedido: () => void;
  recolhido: boolean;
  onAlternarRecolhido: () => void;
  carregandoCatalogo?: boolean;
}

interface CenaCardCatalogoProps {
  cena: Extract<CenaVisivelParaUsuario, { modo: 'COMPLETO' }>['cena'];
  usuarioAtual: Usuario | null;
  sistema?: SistemaEspacial;
  selecionada: boolean;
  emHover: boolean;
  onHoverCena: (cenaId: string | null) => void;
  onSelecionarCena: (cenaId: string) => void;
  onCompararNoSwipe: (cenaId: string) => void;
}

function CenaCardCatalogo({
  cena,
  usuarioAtual,
  sistema,
  selecionada,
  emHover,
  onHoverCena,
  onSelecionarCena,
  onCompararNoSwipe,
}: CenaCardCatalogoProps) {
  const podeSincronizar = podeSincronizarCenaNoMapa(usuarioAtual, cena);
  const podeMiniatura = podeVisualizarMiniatura(usuarioAtual, cena);
  const previewSrc = useQuicklookCena(cena, podeMiniatura);

  return (
    <article
      className={`scene-card ${selecionada ? 'scene-card-selected' : ''} ${
        emHover ? 'scene-card-hover' : ''
      }`}
      onMouseEnter={() => {
        if (podeSincronizar) onHoverCena(cena.id);
      }}
      onMouseLeave={() => {
        if (podeSincronizar) onHoverCena(null);
      }}
      onClick={() => {
        if (podeSincronizar) onSelecionarCena(cena.id);
      }}
    >
      <div className="scene-card-row">
        {podeMiniatura && (
          <img
            src={previewSrc}
            alt={`Pré-visualização da cena ${cena.stac_id}`}
            className="scene-thumb"
            loading="lazy"
          />
        )}

        <div className="scene-card-body">
          <div className="scene-card-top">
            <span
              className={`badge-eo ${
                cena.classificacao === 'ABERTA' ? 'badge-open' : 'badge-restricted'
              }`}
            >
              {cena.classificacao}
            </span>
            <span className="badge-eo badge-sensor">
              {LABEL_SENSOR[cena.tipo_sensor]}
            </span>
          </div>

          <h3 className="scene-title">{cena.titulo}</h3>
          <div className="scene-stac-id mono">{cena.stac_id}</div>

          <div className="scene-meta-line">
            <span>{cena.regiao_label}</span>
            <span>{formatarDataCurtaPtBr(cena.data_aquisicao)}</span>
          </div>

          <div className="scene-meta-line">
            <span>{sistema ? sistema.sigla : cena.sistema_id}</span>
            <span>
              GSD {cena.resolucao_m} m · Nuvens:{' '}
              {cena.nuvens_pct !== null ? `${cena.nuvens_pct}%` : 'N/A'}
            </span>
          </div>

          <div className="scene-card-footer">
            <button
              type="button"
              className="btn-card-action"
              onClick={(e) => {
                e.stopPropagation();
                if (podeSincronizar) onSelecionarCena(cena.id);
              }}
            >
              Detalhes STAC
            </button>
            <button
              type="button"
              className="btn-card-action btn-card-swipe"
              onClick={(e) => {
                e.stopPropagation();
                onCompararNoSwipe(cena.id);
              }}
            >
              Swipe
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}

function usuarioPodeVerOpcaoRestrita(usuario: Usuario | null): boolean {
  if (!usuario) return false;
  return (
    usuario.perfil === 'ADMIN' ||
    usuario.perfil === 'ENGENHEIRO_COPE' ||
    usuario.escopo_descoberta_restrita === 'DESCOBERTA_LIBERACAO' ||
    usuario.cenas_restritas_autorizadas_ids.length > 0
  );
}

export function CatalogSidebar({
  usuarioAtual,
  contaAtiva,
  sistemas,
  itensFiltrados,
  totalVisiveisSemFiltro,
  filtros,
  onAtualizarFiltros,
  onLimparFiltros,
  aoiResumo,
  onLimparAoi,
  cenaSelecionadaId,
  cenaHoverId,
  onHoverCena,
  onSelecionarCena,
  onSolicitarLiberacao,
  pedidosLiberacaoPorCenaId,
  onCompararNoSwipe,
  onAbrirNovoPedido,
  recolhido,
  onAlternarRecolhido,
  carregandoCatalogo = false,
}: CatalogSidebarProps) {
  const temFiltroAtivo =
    filtros.busca.trim() !== '' ||
    filtros.dataInicio !== '' ||
    filtros.dataFim !== '' ||
    filtros.tipoSensor !== 'TODOS' ||
    filtros.sistemaId !== 'TODOS' ||
    filtros.classificacao !== 'TODAS';

  const sistemasPorId = new Map(sistemas.map((s) => [s.id, s]));
  const mostrarOpcaoRestrita = usuarioPodeVerOpcaoRestrita(usuarioAtual);

  if (recolhido) {
    return (
      <aside className="catalog-sidebar-collapsed" aria-label="Painel do catálogo recolhido">
        <button
          type="button"
          className="btn-expand-sidebar"
          onClick={onAlternarRecolhido}
          title="Expandir painel de filtros e cenas"
        >
          ▶ Catálogo ({itensFiltrados.length})
        </button>
      </aside>
    );
  }

  return (
    <aside className="catalog-sidebar" aria-label="Filtros e catálogo de cenas STAC">
      <div className="sidebar-header">
        <div>
          <h2 className="sidebar-title">Catálogo de Imagens</h2>
          <p className="sidebar-caption">
            Sincronizado com o mapa · {itensFiltrados.length} de {totalVisiveisSemFiltro} cena(s)
          </p>
        </div>
        <div className="sidebar-header-actions">
          <button
            type="button"
            className="btn-novo-pedido-compact"
            disabled={!contaAtiva}
            onClick={onAbrirNovoPedido}
            title={
              aoiResumo
                ? 'Criar novo pedido reutilizando a AOI atual do mapa'
                : 'Abrir formulário de solicitação de imagem'
            }
          >
            + Novo Pedido
          </button>
          <button
            type="button"
            className="btn-icon-subtle"
            onClick={onAlternarRecolhido}
            title="Recolher painel lateral"
            aria-label="Recolher painel lateral"
          >
            ◀
          </button>
        </div>
      </div>

      {!contaAtiva && usuarioAtual && (
        <div className="fail-closed-banner" role="alert">
          <strong>Acesso bloqueado (fail-closed):</strong> a conta{' '}
          <span>{usuarioAtual.nome}</span> está com status{' '}
          <strong>{usuarioAtual.status_conta}</strong>. Nenhuma cena ou ação está disponível.
        </div>
      )}

      <section className="filters-panel" aria-label="Filtros do catálogo">
        <div className="filter-group">
          <label htmlFor="filtro-busca" className="filter-label">
            Busca por texto / região
          </label>
          <input
            id="filtro-busca"
            type="search"
            className="eo-input"
            placeholder="Ex.: Tapajós, DF, SAR_AM..."
            value={filtros.busca}
            disabled={!contaAtiva}
            onChange={(e) => onAtualizarFiltros({ busca: e.target.value })}
          />
        </div>

        <div className="filter-grid-2">
          <div className="filter-group">
            <label htmlFor="filtro-data-inicio" className="filter-label">
              Período inicial
            </label>
            <input
              id="filtro-data-inicio"
              type="date"
              className="eo-input"
              value={filtros.dataInicio}
              disabled={!contaAtiva}
              onChange={(e) => onAtualizarFiltros({ dataInicio: e.target.value })}
            />
          </div>

          <div className="filter-group">
            <label htmlFor="filtro-data-fim" className="filter-label">
              Período final
            </label>
            <input
              id="filtro-data-fim"
              type="date"
              className="eo-input"
              value={filtros.dataFim}
              disabled={!contaAtiva}
              onChange={(e) => onAtualizarFiltros({ dataFim: e.target.value })}
            />
          </div>
        </div>

        <div className="filter-grid-2">
          <div className="filter-group">
            <label htmlFor="filtro-sensor" className="filter-label">
              Tecnologia
            </label>
            <select
              id="filtro-sensor"
              className="eo-select"
              value={filtros.tipoSensor}
              disabled={!contaAtiva}
              onChange={(e) =>
                onAtualizarFiltros({
                  tipoSensor: e.target.value as FiltrosCatalogo['tipoSensor'],
                })
              }
            >
              <option value="TODOS">Todas</option>
              <option value="SAR">SAR (Radar)</option>
              <option value="OPTICO">Óptico</option>
              <option value="COMERCIAL">Comercial VHR</option>
            </select>
          </div>

          <div className="filter-group">
            <label htmlFor="filtro-classificacao" className="filter-label">
              Classificação
            </label>
            <select
              id="filtro-classificacao"
              className="eo-select"
              value={filtros.classificacao}
              disabled={!contaAtiva}
              onChange={(e) =>
                onAtualizarFiltros({
                  classificacao: e.target.value as FiltrosCatalogo['classificacao'],
                })
              }
            >
              <option value="TODAS">Todas visíveis</option>
              <option value="ABERTA">ABERTA</option>
              {mostrarOpcaoRestrita && <option value="RESTRITA">RESTRITA</option>}
            </select>
          </div>
        </div>

        <div className="filter-group">
          <label htmlFor="filtro-sistema" className="filter-label">
            Sistema espacial
          </label>
          <select
            id="filtro-sistema"
            className="eo-select"
            value={filtros.sistemaId}
            disabled={!contaAtiva}
            onChange={(e) => onAtualizarFiltros({ sistemaId: e.target.value })}
          >
            <option value="TODOS">Todos os sistemas ({sistemas.length})</option>
            {sistemas.map((sys) => (
              <option key={sys.id} value={sys.id}>
                {sys.sigla} — {sys.nome}
                {sys.ativo ? '' : ' (Inativo)'}
              </option>
            ))}
          </select>
        </div>

        {aoiResumo && (
          <div className="aoi-active-chip">
            <div className="aoi-chip-info">
              <span className="aoi-chip-badge">
                {aoiResumo.tipo === 'BBOX' ? 'AOI BBox' : 'AOI Arquivo'}
              </span>
              <span className="aoi-chip-text" title={formatarBBox(aoiResumo.bbox)}>
                {aoiResumo.label}
              </span>
            </div>
            <div className="aoi-chip-actions">
              <button
                type="button"
                className="btn-aoi-solicitar"
                disabled={!contaAtiva}
                onClick={onAbrirNovoPedido}
              >
                Solicitar Imagem desta AOI
              </button>
              <button
                type="button"
                className="btn-chip-clear"
                onClick={onLimparAoi}
              >
                Limpar AOI
              </button>
            </div>
          </div>
        )}

        {temFiltroAtivo && (
          <div className="filters-footer-row">
            <button
              type="button"
              className="btn-clear-filters"
              onClick={onLimparFiltros}
            >
              Limpar filtros
            </button>
          </div>
        )}
      </section>

      <section className="scene-list" aria-label="Lista de cenas encontradas">
        {carregandoCatalogo && contaAtiva && (
          <div className="sidebar-loading-pill" role="status">
            Consultando catálogo STAC no servidor...
          </div>
        )}
        {!contaAtiva ? (
          <div className="sidebar-empty">
            Selecione uma conta <strong>ATIVA</strong> na barra superior para consultar o catálogo.
          </div>
        ) : itensFiltrados.length === 0 ? (
          <div className="sidebar-empty">
            {carregandoCatalogo
              ? 'Carregando cenas autorizadas...'
              : 'Nenhuma cena encontrada para os critérios atuais. Ajuste o período, filtros ou AOI.'}
          </div>
        ) : (
          itensFiltrados.map((item) => {
            if (item.modo === 'DESCOBERTA_RESTRITA') {
              const protocolo = pedidosLiberacaoPorCenaId[item.id];
              return (
                <article
                  key={item.id}
                  className="scene-card scene-card-shadow"
                  aria-label={`Cena restrita descoberta ${item.stac_id_mascarado}`}
                >
                  <div className="scene-card-top">
                    <span className="badge-eo badge-amber-dashed">
                      RESTRITA · ALERTA SOMBRA
                    </span>
                    <span className="badge-eo badge-sensor">
                      {LABEL_SENSOR[item.tipo_sensor]}
                    </span>
                  </div>

                  <div className="scene-shadow-id mono">{item.stac_id_mascarado}</div>
                  <div className="scene-meta-line">
                    <span>{item.regiao_label}</span>
                    <span>Período: {item.periodo_mes_ano}</span>
                  </div>
                  <p className="scene-shadow-msg">{item.mensagem}</p>

                  <div className="scene-shadow-actions">
                    {protocolo && (
                      <span className="badge-eo badge-protocolo mono">
                        Protocolo: {protocolo}
                      </span>
                    )}
                    <button
                      type="button"
                      className="btn-solicitar-liberacao"
                      onClick={() => onSolicitarLiberacao(item.id)}
                    >
                      {protocolo
                        ? 'Reiterar Solicitação ao COPE'
                        : 'Solicitar Liberação ao COPE'}
                    </button>
                  </div>
                </article>
              );
            }

            const { cena } = item;
            return (
              <CenaCardCatalogo
                key={cena.id}
                cena={cena}
                usuarioAtual={usuarioAtual}
                sistema={sistemasPorId.get(cena.sistema_id)}
                selecionada={cenaSelecionadaId === cena.id}
                emHover={cenaHoverId === cena.id}
                onHoverCena={onHoverCena}
                onSelecionarCena={onSelecionarCena}
                onCompararNoSwipe={onCompararNoSwipe}
              />
            );
          })
        )}
      </section>
    </aside>
  );
}
