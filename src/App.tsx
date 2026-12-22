import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Polygon } from 'geojson';
import {
  AdminConsoleView,
  type DadosFormularioSistemaAdmin,
  type DadosFormularioUsuarioAdmin,
  type ResultadoRemocaoSistemaUI,
} from './components/AdminConsoleView';
import {
  CatalogMap,
  type AlertaSombraMapa,
  type AoiAtiva,
} from './components/CatalogMap';
import {
  CatalogSidebar,
  type FiltrosCatalogo,
} from './components/CatalogSidebar';
import { CopeQueueView } from './components/CopeQueueView';
import {
  DeliveryModal,
  type ParametrosExecucaoEntrega,
  type ResultadoExecucaoEntrega,
} from './components/DeliveryModal';
import { LoginScreen } from './components/LoginScreen';
import { MyOrdersView } from './components/MyOrdersView';
import {
  NewOrderModal,
  type AoiPedidoRascunho,
  type DadosSubmissaoPedido,
  type ResultadoUploadAoiModal,
  type ResultadoVerificacaoAcervoApiUI,
} from './components/NewOrderModal';
import { SceneDetailsPanel } from './components/SceneDetailsPanel';
import type { DadosIngestaoSimulada } from './components/SimulatedIngestionModal';
import { TopBar, type AbaPrincipal } from './components/TopBar';
import {
  avaliarHigieneContas,
  estaContaAtiva,
  filtrarCenasVisiveis,
  podeAcessarAuditoriaETIR,
  podeAcessarCenaCompleta,
  podeBaixarCena,
  podeExecutarAcao,
  podeGerenciarContas,
  podeGerenciarPedidos,
  podeGerenciarSistemas,
  podeRecortarCena,
  podeSincronizarCenaNoMapa,
  podeUsarFtpCena,
  podeVisualizarPedido,
  type AcaoSistema,
} from './security/permissions';
import {
  alterarStatusUsuarioAdminApi,
  ApiError,
  aprovarLiberacaoFilaCopeApi,
  atenderAcervoFilaCopeApi,
  atualizarSistemaAdminApi,
  atualizarStatusAlertaAdminApi,
  atualizarUsuarioAdminApi,
  avancarStatusFilaCopeApi,
  baixarEntregaAutenticadaComSha256Api,
  buscarStacApi,
  concluirIngestaoFilaCopeApi,
  consultarOrdemZona3Api,
  criarJobEntregaApi,
  criarPedidoApi,
  criarSistemaAdminApi,
  criarUsuarioAdminApi,
  emitirTokenDevApi,
  estimarEntregaApi,
  exportarLogsAdminApi,
  exportarPacoteEtirAdminApi,
  formatarMensagemErroApi,
  listarAlertasAdminApi,
  listarCenasApi,
  listarFilaCopeApi,
  listarJobsEntregaApi,
  listarLogsAdminApi,
  listarPedidosApi,
  listarSistemasAdminApi,
  listarSistemasApi,
  listarUsuariosAdminApi,
  listarUsuariosDevApi,
  obterApiBaseUrl,
  obterCenaPorIdApi,
  obterHealthDetalhadoAdminApi,
  obterHigieneContasAdminApi,
  obterItemFilaCopeApi,
  obterJobEntregaApi,
  obterModoPersistencia,
  obterPedidoPorIdApi,
  obterUsuarioMeApi,
  reclassificarCenaAdminApi,
  rejeitarPedidoFilaCopeApi,
  removerSistemaAdminApi,
  removerUsuarioAdminApi,
  repriorizarPedidoFilaCopeApi,
  validarAoiArquivoApi,
  verificarAcervoPedidoApi,
} from './services/apiClient';
import {
  extrairGeometriaPoligonalAoi,
  mapearAlertaSegurancaApi,
  mapearAoiSanitizadaApi,
  mapearCenaAdminListagemApi,
  mapearCenaCompletaApi,
  mapearItensCatalogoApi,
  mapearJobEntregaParaRegistro,
  mapearLogAuditoriaApi,
  mapearModoEntregaParaApi,
  mapearPacoteEtirApi,
  mapearPedidoApi,
  mapearResultadoVerificarAcervoApi,
  mapearSistemaAdminApi,
  mapearSistemaEspacialApi,
  mapearUsuarioAdminApi,
  mapearUsuarioApi,
  type DecisaoAuditoriaApi,
  type DevUserOutDTO,
  type EstimativaEntregaOutDTO,
  type HealthDetalhadoAdminOutDTO,
  type HigieneContasOutDTO,
  type JobEntregaOutDTO,
  type PerfilEntregaApi,
  type StacSearchInDTO,
  type StatusOrdemZona3DTO,
  type UsuarioMeOutDTO,
} from './services/apiMappers';
import {
  limparSessaoJwt,
  notificarTrocaOuFimDeSessao,
  obterTokenSessao,
  registrarHandlerSessaoExpirada,
  salvarSessaoJwt,
} from './services/authSession';
import { sanitizarArquivoGeo } from './services/geoSanitizer';
import {
  anexarAlerta,
  anexarLog,
  gerarId,
  storageRepository,
} from './services/storage';
import {
  mapearParaStapiStatus,
  type AlertaSeguranca,
  type BBox,
  type CenaSTAC,
  type CenaVisivelParaUsuario,
  type ClassificacaoCena,
  type EstadoAplicacao,
  type LogAuditoria,
  type ModalEntrega,
  type PedidoImageamento,
  type PrioridadePedido,
  type RegistroEntrega,
  type ResultadoOperacaoUI,
  type RetornoOperacaoUI,
  type SistemaEspacial,
  type TipoRecursoAuditoria,
  type Usuario,
} from './types/models';
import { criarEstadoInicial } from './data/seed';
import {
  converterFeatureCollectionParaGeometria,
  converterGeometriaParaFeatureCollection,
  formatarDescricaoComOrgao,
} from './utils/antiduplicidade';
import {
  construirCenaIngeridaSimulada,
  contarPedidosPendentesFilaCope,
  gerarIdCenaDeterministico,
  pedidoEstaFinalizado,
} from './utils/copeDecisionSupport';
import {
  avaliarPicoExtracaoUsuario,
  LABEL_MODAL_ENTREGA,
} from './utils/deliveryCalculations';
import {
  construirPacoteIncidenteETIR,
  type ContextoEnriquecidoIncidenteETIR,
} from './utils/etirPackage';
import {
  aoiIntersectaCena,
  criarEnvelopeSombraAproximado,
  criarFeatureCollectionDeBBox,
  formatarBBox,
} from './utils/spatial';

interface NotificacaoToast {
  tipo: 'sucesso' | 'erro' | 'info';
  titulo: string;
  mensagem: string;
}

const MODO_API = obterModoPersistencia() === 'api';

const FILTROS_INICIAIS: FiltrosCatalogo = {
  busca: '',
  dataInicio: '',
  dataFim: '',
  tipoSensor: 'TODOS',
  sistemaId: 'TODOS',
  classificacao: 'TODAS',
};

function temFiltroStacAtivo(filtros: FiltrosCatalogo, aoi: AoiAtiva | null): boolean {
  return Boolean(
    aoi ||
      filtros.dataInicio ||
      filtros.dataFim ||
      filtros.tipoSensor !== 'TODOS' ||
      filtros.sistemaId !== 'TODOS' ||
      filtros.classificacao !== 'TODAS'
  );
}

function periodoMesAnoIntersectaFiltro(
  periodoMesAno: string,
  dataInicio: string,
  dataFim: string
): boolean {
  const match = /^(\d{2})\/(\d{4})$/.exec(periodoMesAno.trim());
  if (!match) return true;

  const mes = Number(match[1]);
  const ano = Number(match[2]);
  const inicioMes = `${ano}-${String(mes).padStart(2, '0')}-01`;
  const ultimoDia = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
  const fimMes = `${ano}-${String(mes).padStart(2, '0')}-${String(ultimoDia).padStart(2, '0')}`;

  if (dataInicio && fimMes < dataInicio) return false;
  if (dataFim && inicioMes > dataFim) return false;
  return true;
}

export function App() {
  const [estado, setEstado] = useState<EstadoAplicacao>(() =>
    MODO_API ? criarEstadoInicial() : storageRepository.carregarEstado()
  );
  const [filtros, setFiltros] = useState<FiltrosCatalogo>(FILTROS_INICIAIS);
  const [aoi, setAoi] = useState<AoiAtiva | null>(null);
  const [cenaSelecionadaId, setCenaSelecionadaId] = useState<string | null>(null);
  const [cenaHoverId, setCenaHoverId] = useState<string | null>(null);
  const [enquadrarCenaTrigger, setEnquadrarCenaTrigger] = useState(0);
  const [sidebarRecolhida, setSidebarRecolhida] = useState(false);

  const [swipeAtivo, setSwipeAtivo] = useState(false);
  const [swipeEsquerdaId, setSwipeEsquerdaId] = useState<string>('BASEMAP');
  const [swipeDireitaId, setSwipeDireitaId] = useState<string>('');
  const [abaAtiva, setAbaAtiva] = useState<AbaPrincipal>('CATALOGO');
  const [novoPedidoModalAberto, setNovoPedidoModalAberto] = useState(false);
  const [entregaModalContexto, setEntregaModalContexto] = useState<{
    cenaId: string;
    aoiPreferencial?: { label: string; bbox: BBox };
    protocoloPedido?: string;
  } | null>(null);
  const [toast, setToast] = useState<NotificacaoToast | null>(null);

  // Estados exclusivos do modo API (Etapa B5.1 — JWT em sessionStorage)
  const [verificandoSessaoInicial, setVerificandoSessaoInicial] = useState<boolean>(
    () => MODO_API && Boolean(obterTokenSessao())
  );
  const [autenticadoApi, setAutenticadoApi] = useState(false);
  const [avisoSessaoLogin, setAvisoSessaoLogin] = useState<string | null>(null);
  const [usuariosDevApi, setUsuariosDevApi] = useState<DevUserOutDTO[]>([]);
  const [usuarioDevAtivoApi, setUsuarioDevAtivoApi] = useState<DevUserOutDTO | null>(null);
  const [usuarioMeApi, setUsuarioMeApi] = useState<UsuarioMeOutDTO | null>(null);
  const [trocaSessaoApi, setTrocaSessaoApi] = useState(false);
  const [sistemasApi, setSistemasApi] = useState<SistemaEspacial[]>([]);
  const [cenasCompletasApi, setCenasCompletasApi] = useState<CenaSTAC[]>([]);
  const [itensVisiveisApi, setItensVisiveisApi] = useState<CenaVisivelParaUsuario[]>([]);
  const [alertasSombraPorIdApi, setAlertasSombraPorIdApi] = useState<Map<string, BBox>>(
    () => new Map()
  );
  const [idsRestritasAutorizadasApi, setIdsRestritasAutorizadasApi] = useState<string[]>([]);
  const [totalCatalogoSemFiltroApi, setTotalCatalogoSemFiltroApi] = useState(0);
  const [carregandoCatalogoApi, setCarregandoCatalogoApi] = useState(false);
  const [syncCatalogoTick, setSyncCatalogoTick] = useState(0);
  const stacAbortRef = useRef<AbortController | null>(null);
  const solicitandoLiberacaoRef = useRef<Set<string>>(new Set());

  // Estados da Sub-etapa B5.2 (Pedidos, Fila COPE, Entregas e ADMIN no modo API)
  const [pedidosApi, setPedidosApi] = useState<PedidoImageamento[]>([]);
  const [carregandoPedidosApi, setCarregandoPedidosApi] = useState(false);
  const [filaCopeApi, setFilaCopeApi] = useState<PedidoImageamento[]>([]);
  const [carregandoFilaCopeApi, setCarregandoFilaCopeApi] = useState(false);
  const [jobsEntregaApi, setJobsEntregaApi] = useState<JobEntregaOutDTO[]>([]);
  const [usuariosAdminApi, setUsuariosAdminApi] = useState<Usuario[]>([]);
  const [sistemasAdminApi, setSistemasAdminApi] = useState<SistemaEspacial[]>([]);
  const [cenasAdminApi, setCenasAdminApi] = useState<CenaSTAC[]>([]);
  const [logsAdminApi, setLogsAdminApi] = useState<LogAuditoria[]>([]);
  const [alertasAdminApi, setAlertasAdminApi] = useState<AlertaSeguranca[]>([]);
  const [higieneContasApi, setHigieneContasApi] =
    useState<HigieneContasOutDTO | null>(null);
  const [healthDetalhadoApi, setHealthDetalhadoApi] =
    useState<HealthDetalhadoAdminOutDTO | null>(null);
  const [carregandoAdminApi, setCarregandoAdminApi] = useState(false);
  const [sistemaAlocadoLocalApi, setSistemaAlocadoLocalApi] = useState<
    Record<string, string>
  >({});

  const mostrarToast = useCallback((novo: NotificacaoToast) => {
    setToast(novo);
  }, []);

  const resetarEstadoCatalogoApi = useCallback(() => {
    stacAbortRef.current?.abort();
    stacAbortRef.current = null;
    solicitandoLiberacaoRef.current.clear();
    setSistemasApi([]);
    setCenasCompletasApi([]);
    setItensVisiveisApi([]);
    setAlertasSombraPorIdApi(new Map());
    setIdsRestritasAutorizadasApi([]);
    setTotalCatalogoSemFiltroApi(0);
    setPedidosApi([]);
    setFilaCopeApi([]);
    setJobsEntregaApi([]);
    setUsuariosAdminApi([]);
    setSistemasAdminApi([]);
    setCenasAdminApi([]);
    setLogsAdminApi([]);
    setAlertasAdminApi([]);
    setHigieneContasApi(null);
    setHealthDetalhadoApi(null);
    setSistemaAlocadoLocalApi({});
    setAoi(null);
    setCenaSelecionadaId(null);
    setCenaHoverId(null);
    setSwipeAtivo(false);
    setSwipeEsquerdaId('BASEMAP');
    setSwipeDireitaId('');
    setNovoPedidoModalAberto(false);
    setEntregaModalContexto(null);
  }, []);

  const carregarSistemasApi = useCallback(async () => {
    if (!MODO_API) return [] as SistemaEspacial[];
    try {
      const listaDto = await listarSistemasApi(false);
      const mapeados = listaDto.map(mapearSistemaEspacialApi);
      setSistemasApi(mapeados);
      return mapeados;
    } catch (erro) {
      if (erro instanceof ApiError && erro.status === 401) {
        return [] as SistemaEspacial[];
      }
      mostrarToast({
        tipo: 'erro',
        titulo: 'Falha ao carregar sistemas espaciais',
        mensagem: formatarMensagemErroApi(erro),
      });
      return [] as SistemaEspacial[];
    }
  }, [mostrarToast]);

  // Escuta expiração global 401 disparada pelo apiClient ou pela camada de tiles COG
  useEffect(() => {
    if (!MODO_API) return;
    return registrarHandlerSessaoExpirada((mensagem) => {
      resetarEstadoCatalogoApi();
      setAutenticadoApi(false);
      setUsuarioDevAtivoApi(null);
      setUsuarioMeApi(null);
      setAbaAtiva('CATALOGO');
      setAvisoSessaoLogin(mensagem);
      mostrarToast({
        tipo: 'erro',
        titulo: 'Sessão encerrada (401)',
        mensagem,
      });
    });
  }, [resetarEstadoCatalogoApi, mostrarToast]);

  // Bootstrap da sessão JWT existente em sessionStorage
  useEffect(() => {
    if (!MODO_API) return;
    const token = obterTokenSessao();
    if (!token) {
      setVerificandoSessaoInicial(false);
      setAutenticadoApi(false);
      return;
    }

    let cancelado = false;
    setVerificandoSessaoInicial(true);

    Promise.all([
      obterUsuarioMeApi(undefined, false),
      listarUsuariosDevApi().catch(() => [] as DevUserOutDTO[]),
    ])
      .then(([me, devUsers]) => {
        if (cancelado) return;
        setUsuariosDevApi(devUsers);
        const correspondente = devUsers.find((u) => u.id === me.id) ?? null;
        setUsuarioDevAtivoApi(correspondente);
        setUsuarioMeApi(me);
        setAutenticadoApi(true);
        setAvisoSessaoLogin(null);
      })
      .catch((erro) => {
        if (cancelado) return;
        limparSessaoJwt();
        setAutenticadoApi(false);
        setUsuarioDevAtivoApi(null);
        setUsuarioMeApi(null);
        setAvisoSessaoLogin(formatarMensagemErroApi(erro));
      })
      .finally(() => {
        if (!cancelado) {
          setVerificandoSessaoInicial(false);
        }
      });

    return () => {
      cancelado = true;
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const duracao = toast.tipo === 'erro' ? 9000 : 5000;
    const timer = window.setTimeout(() => setToast(null), duracao);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const usuarioAtual = useMemo(() => {
    if (MODO_API) {
      const fonte = usuarioMeApi ?? usuarioDevAtivoApi;
      return fonte ? mapearUsuarioApi(fonte, idsRestritasAutorizadasApi) : null;
    }
    return (
      estado.usuarios.find((u) => u.id === estado.sessao_usuario_id) ??
      estado.usuarios[0] ??
      null
    );
  }, [
    usuarioMeApi,
    usuarioDevAtivoApi,
    idsRestritasAutorizadasApi,
    estado.usuarios,
    estado.sessao_usuario_id,
  ]);

  const usuariosTopBar = useMemo(() => {
    if (MODO_API) {
      return usuariosDevApi.map((u) =>
        mapearUsuarioApi(
          u,
          usuarioAtual && u.id === usuarioAtual.id ? idsRestritasAutorizadasApi : []
        )
      );
    }
    return estado.usuarios;
  }, [usuariosDevApi, usuarioAtual, idsRestritasAutorizadasApi, estado.usuarios]);

  const contaAtiva = useMemo(() => estaContaAtiva(usuarioAtual), [usuarioAtual]);

  const sistemasLista = useMemo(
    () => (MODO_API ? sistemasApi : estado.sistemas),
    [sistemasApi, estado.sistemas]
  );

  const sistemasPorId = useMemo(
    () => new Map(sistemasLista.map((s) => [s.id, s])),
    [sistemasLista]
  );

  const cenasLista = useMemo(
    () => (MODO_API ? cenasCompletasApi : estado.cenas),
    [cenasCompletasApi, estado.cenas]
  );

  const cenasOriginaisPorId = useMemo(
    () => new Map(cenasLista.map((c) => [c.id, c])),
    [cenasLista]
  );

  // Carrega lista de sistemas espaciais da API após autenticação
  useEffect(() => {
    if (!MODO_API || !autenticadoApi || !contaAtiva) return;
    void carregarSistemasApi();
  }, [autenticadoApi, contaAtiva, usuarioAtual?.id, syncCatalogoTick, carregarSistemasApi]);

  // Busca reativa POST /api/v1/stac/search (debounce 280 ms + AbortController)
  useEffect(() => {
    if (!MODO_API || !autenticadoApi || !contaAtiva || !usuarioAtual) {
      if (MODO_API) {
        stacAbortRef.current?.abort();
        setCarregandoCatalogoApi(false);
        setCenasCompletasApi([]);
        setItensVisiveisApi([]);
        setAlertasSombraPorIdApi(new Map());
        setIdsRestritasAutorizadasApi([]);
        setTotalCatalogoSemFiltroApi(0);
      }
      return;
    }

    const timer = window.setTimeout(() => {
      stacAbortRef.current?.abort();
      const controller = new AbortController();
      stacAbortRef.current = controller;

      // Monta payload estrito de StacSearchIn (additionalProperties: false — sem q ou sistema_id)
      const payload: StacSearchInDTO = {
        limit: 100,
        offset: 0,
      };

      if (aoi) {
        payload.bbox = aoi.bbox;
        if (aoi.tipo === 'UPLOAD' && aoi.featureCollection.features[0]?.geometry) {
          payload.intersects = aoi.featureCollection.features[0]
            .geometry as unknown as Record<string, unknown>;
        }
      }

      if (filtros.dataInicio) {
        payload.data_inicio = `${filtros.dataInicio}T00:00:00Z`;
      }
      if (filtros.dataFim) {
        payload.data_fim = `${filtros.dataFim}T23:59:59Z`;
      }
      if (filtros.tipoSensor !== 'TODOS') {
        payload.tipos_sensor = [filtros.tipoSensor];
      }
      if (filtros.sistemaId !== 'TODOS') {
        const sys = sistemasPorId.get(filtros.sistemaId);
        if (sys) {
          payload.sistemas_codigos = [sys.sigla];
        }
      }
      if (filtros.classificacao !== 'TODAS') {
        payload.classificacao = filtros.classificacao;
      }

      const semFiltro = !temFiltroStacAtivo(filtros, aoi);
      setCarregandoCatalogoApi(true);

      buscarStacApi(payload, controller.signal)
        .then((res) => {
          if (controller.signal.aborted) return;

          const mapeado = mapearItensCatalogoApi(
            res.itens,
            usuarioAtual,
            usuarioMeApi,
            sistemasPorId,
            obterApiBaseUrl()
          );

          setCenasCompletasApi(mapeado.cenasCompletas);
          setItensVisiveisApi(mapeado.itensVisiveis);
          setAlertasSombraPorIdApi(mapeado.alertasSombraPorId);
          setIdsRestritasAutorizadasApi((atual) => {
            const uniao = new Set([...atual, ...mapeado.idsRestritasAutorizadas]);
            return Array.from(uniao);
          });

          if (semFiltro) {
            setTotalCatalogoSemFiltroApi(res.total);
          }
        })
        .catch((erro) => {
          if (controller.signal.aborted) return;
          if (erro instanceof ApiError && erro.status === 401) return;
          mostrarToast({
            tipo: 'erro',
            titulo: 'Falha ao consultar catálogo STAC',
            mensagem: formatarMensagemErroApi(erro),
          });
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setCarregandoCatalogoApi(false);
          }
        });
    }, 280);

    return () => {
      window.clearTimeout(timer);
    };
  }, [
    autenticadoApi,
    contaAtiva,
    usuarioAtual?.id,
    usuarioAtual?.status_conta,
    usuarioAtual?.escopo_descoberta_restrita,
    usuarioMeApi,
    sistemasPorId,
    filtros.dataInicio,
    filtros.dataFim,
    filtros.tipoSensor,
    filtros.sistemaId,
    filtros.classificacao,
    aoi,
    syncCatalogoTick,
    mostrarToast,
  ]);

  const cenasVisiveis = useMemo(
    () =>
      MODO_API
        ? itensVisiveisApi
        : filtrarCenasVisiveis(usuarioAtual, estado.cenas),
    [itensVisiveisApi, usuarioAtual, estado.cenas]
  );

  const itensFiltrados = useMemo(() => {
    const termo = filtros.busca.trim().toLowerCase();

    if (MODO_API) {
      if (!termo) return cenasVisiveis;
      return cenasVisiveis.filter((item) => {
        if (item.modo === 'DESCOBERTA_RESTRITA') {
          const alvo = `${item.stac_id_mascarado} ${item.regiao_label} ${item.tipo_sensor} ${item.periodo_mes_ano}`.toLowerCase();
          return alvo.includes(termo);
        }
        const { cena } = item;
        const sys = sistemasPorId.get(cena.sistema_id);
        const alvo = `${cena.titulo} ${cena.stac_id} ${cena.regiao_label} ${cena.collection} ${cena.tipo_sensor} ${sys?.nome ?? ''} ${sys?.sigla ?? ''}`.toLowerCase();
        return alvo.includes(termo);
      });
    }

    return cenasVisiveis.filter((item) => {
      const cenaOriginal = cenasOriginaisPorId.get(
        item.modo === 'COMPLETO' ? item.cena.id : item.id
      );

      if (item.modo === 'DESCOBERTA_RESTRITA') {
        if (filtros.classificacao === 'ABERTA') return false;
        if (filtros.tipoSensor !== 'TODOS' && item.tipo_sensor !== filtros.tipoSensor) {
          return false;
        }
        // Não vaza sistema_id oculto ao filtrar por sistema específico
        if (filtros.sistemaId !== 'TODOS') return false;

        if (
          (filtros.dataInicio || filtros.dataFim) &&
          !periodoMesAnoIntersectaFiltro(
            item.periodo_mes_ano,
            filtros.dataInicio,
            filtros.dataFim
          )
        ) {
          return false;
        }

        if (termo) {
          const alvo = `${item.stac_id_mascarado} ${item.regiao_label} ${item.tipo_sensor} ${item.periodo_mes_ano}`.toLowerCase();
          if (!alvo.includes(termo)) return false;
        }

        if (aoi && cenaOriginal) {
          return aoiIntersectaCena(aoi.featureCollection, aoi.bbox, cenaOriginal);
        }

        return true;
      }

      const { cena } = item;

      if (filtros.classificacao !== 'TODAS' && cena.classificacao !== filtros.classificacao) {
        return false;
      }
      if (filtros.tipoSensor !== 'TODOS' && cena.tipo_sensor !== filtros.tipoSensor) {
        return false;
      }
      if (filtros.sistemaId !== 'TODOS' && cena.sistema_id !== filtros.sistemaId) {
        return false;
      }

      const dataIsoCurta = cena.data_aquisicao.slice(0, 10);
      if (filtros.dataInicio && dataIsoCurta < filtros.dataInicio) {
        return false;
      }
      if (filtros.dataFim && dataIsoCurta > filtros.dataFim) {
        return false;
      }

      if (termo) {
        const sys = sistemasPorId.get(cena.sistema_id);
        const alvo = `${cena.titulo} ${cena.stac_id} ${cena.regiao_label} ${cena.collection} ${cena.tipo_sensor} ${sys?.nome ?? ''} ${sys?.sigla ?? ''}`.toLowerCase();
        if (!alvo.includes(termo)) return false;
      }

      if (aoi) {
        return aoiIntersectaCena(aoi.featureCollection, aoi.bbox, cena);
      }

      return true;
    });
  }, [cenasVisiveis, cenasOriginaisPorId, filtros, aoi, sistemasPorId]);

  const cenasCompletasFiltradas = useMemo(
    () =>
      itensFiltrados.filter(
        (item): item is Extract<CenaVisivelParaUsuario, { modo: 'COMPLETO' }> =>
          item.modo === 'COMPLETO' && podeSincronizarCenaNoMapa(usuarioAtual, item.cena)
      ),
    [itensFiltrados, usuarioAtual]
  );

  const alertasSombraMapa = useMemo<AlertaSombraMapa[]>(() => {
    const lista: AlertaSombraMapa[] = [];
    for (const item of itensFiltrados) {
      if (item.modo !== 'DESCOBERTA_RESTRITA') continue;
      if (MODO_API) {
        const envelopeRegional = alertasSombraPorIdApi.get(item.id);
        if (!envelopeRegional) continue;
        lista.push({
          item,
          envelopeAproximado: envelopeRegional,
        });
        continue;
      }
      const original = cenasOriginaisPorId.get(item.id);
      if (!original) continue;
      lista.push({
        item,
        envelopeAproximado: criarEnvelopeSombraAproximado(original.bbox),
      });
    }
    return lista;
  }, [itensFiltrados, cenasOriginaisPorId, alertasSombraPorIdApi]);

  const itemSelecionado = useMemo(
    () =>
      cenasCompletasFiltradas.find((c) => c.cena.id === cenaSelecionadaId) ?? null,
    [cenasCompletasFiltradas, cenaSelecionadaId]
  );

  const pedidosVisiveis = useMemo(
    () =>
      MODO_API
        ? pedidosApi
        : estado.pedidos.filter((p) => podeVisualizarPedido(usuarioAtual, p)),
    [pedidosApi, estado.pedidos, usuarioAtual]
  );

  const podeAcessarFilaCope = useMemo(
    () =>
      MODO_API
        ? Boolean(
            contaAtiva &&
              (usuarioMeApi
                ? usuarioMeApi.pode_gerenciar_triagem
                : podeGerenciarPedidos(usuarioAtual))
          )
        : podeGerenciarPedidos(usuarioAtual),
    [contaAtiva, usuarioMeApi, usuarioAtual]
  );

  const totalPendentesFilaCope = useMemo(
    () =>
      contarPedidosPendentesFilaCope(MODO_API ? filaCopeApi : estado.pedidos),
    [filaCopeApi, estado.pedidos]
  );

  const podeAcessarConsoleAdmin = useMemo(
    () =>
      Boolean(
        usuarioAtual &&
          estaContaAtiva(usuarioAtual) &&
          podeGerenciarContas(usuarioAtual) &&
          podeGerenciarSistemas(usuarioAtual) &&
          podeAcessarAuditoriaETIR(usuarioAtual)
      ),
    [usuarioAtual]
  );

  const relatorioHigieneAdmin = useMemo(
    () =>
      avaliarHigieneContas(MODO_API ? usuariosAdminApi : estado.usuarios),
    [usuariosAdminApi, estado.usuarios]
  );

  const alertasEtirAbertos = useMemo(
    () =>
      (MODO_API ? alertasAdminApi : estado.alertas).filter((a) => !a.resolvido),
    [alertasAdminApi, estado.alertas]
  );

  const totalAlertasCriticosAdmin = useMemo(
    () => alertasEtirAbertos.filter((a) => a.severidade === 'CRITICA').length,
    [alertasEtirAbertos]
  );

  const totalAchadosHigieneAtivos =
    (relatorioHigieneAdmin.excessoAdmins ? 1 : 0) +
    relatorioHigieneAdmin.inativasAindaHabilitadas.length;

  const totalAlertasAtivosAdmin =
    alertasEtirAbertos.length + totalAchadosHigieneAtivos;

  const resumoAlertasAdmin =
    totalAlertasAtivosAdmin > 0
      ? `Alertas ETIR abertos: ${alertasEtirAbertos.length} (${totalAlertasCriticosAdmin} crítico(s)) · Achados de higiene de contas: ${totalAchadosHigieneAtivos}`
      : 'Nenhum alerta ETIR aberto ou pendência de higiene de contas';

  // Mapas auxiliares e loaders da API (B5.2)
  const usuariosPorIdApi = useMemo(() => {
    const mapa = new Map<string, Usuario>();
    for (const u of usuariosTopBar) mapa.set(u.id, u);
    for (const u of usuariosAdminApi) mapa.set(u.id, u);
    return mapa;
  }, [usuariosTopBar, usuariosAdminApi]);

  const carregarPedidosApi = useCallback(async () => {
    if (!MODO_API || !autenticadoApi || !contaAtiva) return;
    setCarregandoPedidosApi(true);
    try {
      const res = await listarPedidosApi({ limit: 100, offset: 0 });
      const mapeados = res.itens.map((dto) =>
        mapearPedidoApi(dto, {
          usuariosPorId: usuariosPorIdApi,
          sistemasPorId,
          cenasPorId: cenasOriginaisPorId,
          alertasSombraPorId: alertasSombraPorIdApi,
        })
      );
      setPedidosApi(mapeados);
    } catch (erro) {
      if (erro instanceof ApiError && erro.status === 401) return;
      mostrarToast({
        tipo: 'erro',
        titulo: 'Falha ao carregar pedidos',
        mensagem: formatarMensagemErroApi(erro),
      });
    } finally {
      setCarregandoPedidosApi(false);
    }
  }, [
    autenticadoApi,
    contaAtiva,
    usuariosPorIdApi,
    sistemasPorId,
    cenasOriginaisPorId,
    alertasSombraPorIdApi,
    mostrarToast,
  ]);

  const carregarFilaCopeApi = useCallback(async () => {
    if (!MODO_API || !autenticadoApi || !contaAtiva || !podeAcessarFilaCope) {
      return;
    }
    setCarregandoFilaCopeApi(true);
    try {
      const res = await listarFilaCopeApi({
        ordenacao: 'prioridade_e_data',
        limit: 100,
        offset: 0,
      });
      const mapeados = res.itens.map((dto) => {
        const mapped = mapearPedidoApi(dto, {
          usuariosPorId: usuariosPorIdApi,
          sistemasPorId,
          cenasPorId: cenasOriginaisPorId,
          alertasSombraPorId: alertasSombraPorIdApi,
        });
        const sysLocal = sistemaAlocadoLocalApi[mapped.id];
        return sysLocal && !mapped.sistema_preferencial_id
          ? { ...mapped, sistema_preferencial_id: sysLocal }
          : mapped;
      });
      setFilaCopeApi(mapeados);
    } catch (erro) {
      if (erro instanceof ApiError && (erro.status === 401 || erro.status === 403)) {
        return;
      }
      mostrarToast({
        tipo: 'erro',
        titulo: 'Falha ao carregar Fila COPE',
        mensagem: formatarMensagemErroApi(erro),
      });
    } finally {
      setCarregandoFilaCopeApi(false);
    }
  }, [
    autenticadoApi,
    contaAtiva,
    podeAcessarFilaCope,
    usuariosPorIdApi,
    sistemasPorId,
    cenasOriginaisPorId,
    alertasSombraPorIdApi,
    sistemaAlocadoLocalApi,
    mostrarToast,
  ]);

  const carregarJobsEntregaApi = useCallback(async () => {
    if (!MODO_API || !autenticadoApi || !contaAtiva) return;
    try {
      const res = await listarJobsEntregaApi({ limit: 50, offset: 0 });
      setJobsEntregaApi(res.itens);
    } catch (erro) {
      if (erro instanceof ApiError && erro.status === 401) return;
    }
  }, [autenticadoApi, contaAtiva]);

  const carregarDadosAdminApi = useCallback(
    async (inativosHigiene = false) => {
      if (!MODO_API || !autenticadoApi || !contaAtiva || !podeAcessarConsoleAdmin) {
        return;
      }
      setCarregandoAdminApi(true);
      try {
        const [
          usersRes,
          higieneRes,
          sistemasRes,
          cenasRes,
          logsRes,
          alertasRes,
          healthRes,
        ] = await Promise.all([
          listarUsuariosAdminApi({
            limit: 200,
            offset: 0,
            inativos_higiene: inativosHigiene || undefined,
          }),
          obterHigieneContasAdminApi(),
          listarSistemasAdminApi(),
          listarCenasApi({ limit: 100, offset: 0 }),
          listarLogsAdminApi({ limit: 200, offset: 0 }),
          listarAlertasAdminApi({ limit: 100, offset: 0 }),
          obterHealthDetalhadoAdminApi(),
        ]);

        const usuariosMapeados = usersRes.itens.map(mapearUsuarioAdminApi);
        const mapaUsuarios = new Map<string, Usuario>(usuariosPorIdApi);
        for (const u of usuariosMapeados) mapaUsuarios.set(u.id, u);

        const sistemasMapeados = sistemasRes.map(mapearSistemaAdminApi);
        const mapaSistemas = new Map(sistemasMapeados.map((s) => [s.id, s]));

        const cenasMapeadas = cenasRes.itens.map((dto) =>
          mapearCenaAdminListagemApi(dto, mapaSistemas, obterApiBaseUrl())
        );

        setUsuariosAdminApi(usuariosMapeados);
        setHigieneContasApi(higieneRes);
        setSistemasAdminApi(sistemasMapeados);
        setCenasAdminApi(cenasMapeadas);
        setLogsAdminApi(
          logsRes.itens.map((l) => mapearLogAuditoriaApi(l, mapaUsuarios))
        );
        setAlertasAdminApi(
          alertasRes.itens.map((a) => mapearAlertaSegurancaApi(a, mapaUsuarios))
        );
        setHealthDetalhadoApi(healthRes);
      } catch (erro) {
        if (erro instanceof ApiError && (erro.status === 401 || erro.status === 403)) {
          return;
        }
        mostrarToast({
          tipo: 'erro',
          titulo: 'Falha ao carregar Console ADMIN',
          mensagem: formatarMensagemErroApi(erro),
        });
      } finally {
        setCarregandoAdminApi(false);
      }
    },
    [
      autenticadoApi,
      contaAtiva,
      podeAcessarConsoleAdmin,
      usuariosPorIdApi,
      mostrarToast,
    ]
  );

  // Carrega dados operacionais da API após autenticação / sincronização
  useEffect(() => {
    if (!MODO_API || !autenticadoApi || !contaAtiva) return;
    void carregarPedidosApi();
    void carregarJobsEntregaApi();
    if (podeAcessarFilaCope) {
      void carregarFilaCopeApi();
    }
    if (podeAcessarConsoleAdmin) {
      void carregarDadosAdminApi();
    }
  }, [
    autenticadoApi,
    contaAtiva,
    usuarioAtual?.id,
    podeAcessarFilaCope,
    podeAcessarConsoleAdmin,
    syncCatalogoTick,
  ]);

  const estadoVisualAdmin = useMemo<EstadoAplicacao>(() => {
    if (!MODO_API) return estado;
    const cenasMap = new Map(cenasAdminApi.map((c) => [c.id, c]));
    return {
      versao_schema: estado.versao_schema,
      atualizado_em: new Date().toISOString(),
      sessao_usuario_id: usuarioAtual?.id ?? '',
      usuarios: usuariosAdminApi,
      sistemas: sistemasAdminApi.length > 0 ? sistemasAdminApi : sistemasApi,
      cenas: cenasAdminApi.length > 0 ? cenasAdminApi : cenasCompletasApi,
      pedidos: filaCopeApi.length > 0 ? filaCopeApi : pedidosApi,
      entregas: jobsEntregaApi.map((j) =>
        mapearJobEntregaParaRegistro(j, cenasMap)
      ),
      logs: logsAdminApi,
      alertas: alertasAdminApi,
    };
  }, [
    estado,
    usuarioAtual?.id,
    usuariosAdminApi,
    sistemasAdminApi,
    sistemasApi,
    cenasAdminApi,
    cenasCompletasApi,
    filaCopeApi,
    pedidosApi,
    jobsEntregaApi,
    logsAdminApi,
    alertasAdminApi,
  ]);

  // Se o sistema filtrado no Catálogo for removido no Console ADMIN, restaura para TODOS
  useEffect(() => {
    if (
      filtros.sistemaId !== 'TODOS' &&
      !sistemasLista.some((s) => s.id === filtros.sistemaId)
    ) {
      setFiltros((prev) => ({ ...prev, sistemaId: 'TODOS' }));
    }
  }, [sistemasLista, filtros.sistemaId]);

  const pedidosLiberacaoPorCenaId = useMemo(() => {
    const mapa: Record<string, string> = {};
    if (!usuarioAtual) return mapa;
    const fonte = MODO_API ? pedidosApi : estado.pedidos;
    for (const pedido of fonte) {
      if (
        pedido.modalidade === 'LIBERACAO_ACESSO' &&
        pedido.solicitante_id === usuarioAtual.id &&
        pedido.cena_referencia_id &&
        pedido.status !== 'REJEITADO'
      ) {
        mapa[pedido.cena_referencia_id] = pedido.codigo;
      }
    }
    return mapa;
  }, [pedidosApi, estado.pedidos, usuarioAtual]);

  // Limpa seleção e fecha modais protegidos se o usuário perder permissão
  useEffect(() => {
    if (
      cenaSelecionadaId &&
      !cenasCompletasFiltradas.some((c) => c.cena.id === cenaSelecionadaId)
    ) {
      setCenaSelecionadaId(null);
    }
  }, [cenaSelecionadaId, cenasCompletasFiltradas]);

  useEffect(() => {
    if (!contaAtiva) {
      setNovoPedidoModalAberto(false);
      setEntregaModalContexto(null);
      return;
    }
    if (entregaModalContexto) {
      const cenaAlvo = cenasOriginaisPorId.get(entregaModalContexto.cenaId);
      if (!cenaAlvo || !podeAcessarCenaCompleta(usuarioAtual, cenaAlvo)) {
        setEntregaModalContexto(null);
      }
    }
  }, [contaAtiva, entregaModalContexto, cenasOriginaisPorId, usuarioAtual]);

  // Garante que seletores do Swipe contenham apenas cenas autorizadas
  useEffect(() => {
    if (!contaAtiva || cenasCompletasFiltradas.length === 0) {
      setSwipeAtivo(false);
      setSwipeDireitaId('');
      setSwipeEsquerdaId('BASEMAP');
      return;
    }

    const idsPermitidos = new Set(cenasCompletasFiltradas.map((c) => c.cena.id));
    if (!swipeDireitaId || !idsPermitidos.has(swipeDireitaId)) {
      setSwipeDireitaId(cenasCompletasFiltradas[0].cena.id);
    }
    if (swipeEsquerdaId !== 'BASEMAP' && !idsPermitidos.has(swipeEsquerdaId)) {
      setSwipeEsquerdaId('BASEMAP');
    }
  }, [contaAtiva, cenasCompletasFiltradas, swipeDireitaId, swipeEsquerdaId]);

  const registrarNegacaoPermissao = useCallback(
    (params: {
      ator?: Usuario | null;
      acaoLog: string;
      recursoTipo: TipoRecursoAuditoria;
      recursoId: string;
      decisao: ReturnType<typeof podeExecutarAcao>;
      severidadeAlerta?: 'MEDIA' | 'ALTA' | 'CRITICA';
      tituloToast?: string;
      exibirToast?: boolean;
    }) => {
      const ator = params.ator ?? usuarioAtual;
      const atorId = ator?.id ?? 'sessao-ausente';
      const atorNome = ator?.nome ?? 'Sessão inválida';
      const atorPerfil = ator?.perfil ?? 'SOLICITANTE';

      if (MODO_API) {
        if (params.exibirToast !== false) {
          mostrarToast({
            tipo: 'erro',
            titulo: params.tituloToast ?? 'Ação bloqueada (permissions.ts)',
            mensagem: params.decisao.motivo,
          });
        }
        return;
      }

      const resNegado = storageRepository.atualizarEstado((atual) => {
        const { estado: comLog, log } = anexarLog(atual, {
          usuario_id: atorId,
          usuario_nome: atorNome,
          usuario_perfil: atorPerfil,
          acao: params.acaoLog,
          recurso_tipo: params.recursoTipo,
          recurso_id: params.recursoId,
          resultado: 'NEGADO',
          detalhes: `Ator: ${atorNome} (${atorId} · ${atorPerfil}). Motivo do bloqueio: ${params.decisao.motivo}`,
        });

        if (params.decisao.gerar_alerta_etir && params.decisao.tipo_alerta) {
          return anexarAlerta(comLog, {
            tipo: params.decisao.tipo_alerta,
            severidade: params.severidadeAlerta ?? 'ALTA',
            ator_id: atorId,
            ator_nome: atorNome,
            recurso_id: params.recursoId,
            resumo: `${params.acaoLog} bloqueado (${params.recursoId}): ${params.decisao.motivo}`,
            log_ids_relacionados: [log.id],
          }).estado;
        }
        return comLog;
      });

      setEstado(resNegado.estado);
      if (params.exibirToast !== false) {
        mostrarToast({
          tipo: 'erro',
          titulo: params.tituloToast ?? 'Ação bloqueada (permissions.ts)',
          mensagem: params.decisao.motivo,
        });
      }
    },
    [usuarioAtual, mostrarToast]
  );

  const handleTrocarAba = useCallback(
    (novaAba: AbaPrincipal) => {
      if (novaAba === 'FILA_COPE') {
        const decisao = podeExecutarAcao(usuarioAtual, 'GERENCIAR_PEDIDOS');
        if (!decisao.permitido) {
          registrarNegacaoPermissao({
            ator: usuarioAtual,
            acaoLog: 'ACESSO_FILA_COPE_NEGADO',
            recursoTipo: 'SEGURANCA',
            recursoId: 'fila-cope',
            decisao,
            tituloToast: 'Acesso negado à Fila COPE',
          });
          return;
        }
      }
      if (novaAba === 'CONSOLE_ADMIN') {
        const decisao = podeExecutarAcao(usuarioAtual, 'ACESSAR_AUDITORIA_ETIR');
        if (!decisao.permitido) {
          registrarNegacaoPermissao({
            ator: usuarioAtual,
            acaoLog: 'ACESSO_CONSOLE_ADMIN_NEGADO',
            recursoTipo: 'SEGURANCA',
            recursoId: 'console-admin',
            decisao,
            tituloToast: 'Acesso negado ao Console ADMIN',
          });
          return;
        }
      }
      setAbaAtiva(novaAba);
    },
    [usuarioAtual, registrarNegacaoPermissao]
  );

  const handleAutenticadoApi = useCallback(
    (dados: {
      usuariosDev: DevUserOutDTO[];
      usuarioDev: DevUserOutDTO;
      usuarioMe: UsuarioMeOutDTO | null;
    }) => {
      resetarEstadoCatalogoApi();
      setUsuariosDevApi(dados.usuariosDev);
      setUsuarioDevAtivoApi(dados.usuarioDev);
      setUsuarioMeApi(dados.usuarioMe);
      setFiltros(FILTROS_INICIAIS);
      setAbaAtiva('CATALOGO');
      setAvisoSessaoLogin(null);
      setAutenticadoApi(true);
      setSyncCatalogoTick((t) => t + 1);

      const status = dados.usuarioMe?.status_conta ?? dados.usuarioDev.status_conta;
      if (status !== 'ATIVA') {
        mostrarToast({
          tipo: 'erro',
          titulo: `Conta ${status} (fail-closed)`,
          mensagem:
            'Sessão iniciada em modo fail-closed: consultas, tiles e ações operacionais permanecem bloqueados pelo servidor.',
        });
      } else {
        mostrarToast({
          tipo: 'sucesso',
          titulo: 'Sessão JWT iniciada',
          mensagem: `Autenticado como ${dados.usuarioMe?.nome ?? dados.usuarioDev.nome}.`,
        });
      }
    },
    [resetarEstadoCatalogoApi, mostrarToast]
  );

  const handleSairSessao = useCallback(() => {
    resetarEstadoCatalogoApi();
    limparSessaoJwt();
    setAutenticadoApi(false);
    setUsuarioDevAtivoApi(null);
    setUsuarioMeApi(null);
    setAbaAtiva('CATALOGO');
    setFiltros(FILTROS_INICIAIS);
    setAvisoSessaoLogin(null);
    mostrarToast({
      tipo: 'info',
      titulo: 'Sessão encerrada',
      mensagem: 'Token JWT removido de sessionStorage e Blob URLs revogados.',
    });
  }, [resetarEstadoCatalogoApi, mostrarToast]);

  const handleSincronizarApi = useCallback(() => {
    if (!MODO_API || !autenticadoApi) return;
    setSyncCatalogoTick((t) => t + 1);
    mostrarToast({
      tipo: 'info',
      titulo: 'Sincronizando com o servidor',
      mensagem: 'Atualizando sistemas espaciais e catálogo STAC...',
    });
  }, [autenticadoApi, mostrarToast]);

  const handleTrocarUsuario = (novoUsuarioId: string) => {
    if (MODO_API) {
      if (!novoUsuarioId || trocaSessaoApi || novoUsuarioId === usuarioAtual?.id) {
        return;
      }

      const alvoDev = usuariosDevApi.find((u) => u.id === novoUsuarioId);
      setTrocaSessaoApi(true);

      // Revoga imediatamente tiles/quicklooks da sessão anterior antes da troca
      notificarTrocaOuFimDeSessao();
      resetarEstadoCatalogoApi();

      void (async () => {
        try {
          const tokenRes = await emitirTokenDevApi({ usuario_id: novoUsuarioId });
          salvarSessaoJwt(tokenRes.access_token, tokenRes.expira_em);

          let usuarioMe: UsuarioMeOutDTO | null = null;
          try {
            usuarioMe = await obterUsuarioMeApi(undefined, false);
          } catch (erroMe) {
            if (erroMe instanceof ApiError && erroMe.status === 403) {
              usuarioMe = null;
            } else {
              throw erroMe;
            }
          }

          const novoUsuarioMapeado = mapearUsuarioApi(
            usuarioMe ?? tokenRes.usuario,
            []
          );
          setUsuarioDevAtivoApi(tokenRes.usuario);
          setUsuarioMeApi(usuarioMe);

          const podeFila = podeGerenciarPedidos(novoUsuarioMapeado);
          const podeAdmin = Boolean(
            estaContaAtiva(novoUsuarioMapeado) &&
              podeGerenciarContas(novoUsuarioMapeado) &&
              podeGerenciarSistemas(novoUsuarioMapeado) &&
              podeAcessarAuditoriaETIR(novoUsuarioMapeado)
          );

          if (abaAtiva === 'CONSOLE_ADMIN' && !podeAdmin) {
            setAbaAtiva('CATALOGO');
            mostrarToast({
              tipo: 'erro',
              titulo: 'Console ADMIN bloqueado (fail-closed)',
              mensagem: `${novoUsuarioMapeado.nome} não possui permissão ativa para o Console ADMIN.`,
            });
          } else if (abaAtiva === 'FILA_COPE' && !podeFila) {
            setAbaAtiva('CATALOGO');
            mostrarToast({
              tipo: 'erro',
              titulo: 'Fila COPE bloqueada (fail-closed)',
              mensagem: `${novoUsuarioMapeado.nome} não possui permissão ativa para a Fila COPE.`,
            });
          } else if (!estaContaAtiva(novoUsuarioMapeado)) {
            mostrarToast({
              tipo: 'erro',
              titulo: `Conta ${novoUsuarioMapeado.status_conta} (fail-closed)`,
              mensagem:
                'Consultas, tiles COG e operações foram bloqueados para esta sessão.',
            });
          } else {
            mostrarToast({
              tipo: 'info',
              titulo: 'Sessão alterada (novo JWT)',
              mensagem: `Perfil ativo: ${novoUsuarioMapeado.nome}.`,
            });
          }

          if (
            novoUsuarioMapeado.perfil === 'SOLICITANTE' &&
            novoUsuarioMapeado.escopo_descoberta_restrita === 'SILENCIOSO' &&
            filtros.classificacao === 'RESTRITA'
          ) {
            setFiltros((prev) => ({ ...prev, classificacao: 'TODAS' }));
          }

          setSyncCatalogoTick((t) => t + 1);
        } catch (erro) {
          mostrarToast({
            tipo: 'erro',
            titulo: `Falha ao alternar para ${alvoDev?.nome ?? 'perfil selecionado'}`,
            mensagem: formatarMensagemErroApi(erro),
          });
        } finally {
          setTrocaSessaoApi(false);
        }
      })();
      return;
    }

    const proximoUsuario = estado.usuarios.find((u) => u.id === novoUsuarioId);
    const bloqueioFilaNaTroca =
      abaAtiva === 'FILA_COPE' && !podeGerenciarPedidos(proximoUsuario);
    const decisaoFilaNaTroca = bloqueioFilaNaTroca
      ? podeExecutarAcao(proximoUsuario, 'GERENCIAR_PEDIDOS')
      : null;

    const proximoPodeAdmin = Boolean(
      proximoUsuario &&
        estaContaAtiva(proximoUsuario) &&
        podeGerenciarContas(proximoUsuario) &&
        podeGerenciarSistemas(proximoUsuario) &&
        podeAcessarAuditoriaETIR(proximoUsuario)
    );
    const bloqueioAdminNaTroca =
      abaAtiva === 'CONSOLE_ADMIN' && !proximoPodeAdmin;
    const decisaoAdminNaTroca = bloqueioAdminNaTroca
      ? podeExecutarAcao(proximoUsuario, 'ACESSAR_AUDITORIA_ETIR')
      : null;

    const res = storageRepository.atualizarEstado((atual) => {
      if (!atual.usuarios.some((u) => u.id === novoUsuarioId)) return atual;
      const comSessao: EstadoAplicacao = {
        ...atual,
        sessao_usuario_id: novoUsuarioId,
      };

      if (bloqueioFilaNaTroca && decisaoFilaNaTroca) {
        const atorId = proximoUsuario?.id ?? 'sessao-ausente';
        const atorNome = proximoUsuario?.nome ?? 'Sessão inválida';
        const atorPerfil = proximoUsuario?.perfil ?? 'SOLICITANTE';

        const { estado: comLog, log } = anexarLog(comSessao, {
          usuario_id: atorId,
          usuario_nome: atorNome,
          usuario_perfil: atorPerfil,
          acao: 'ACESSO_FILA_COPE_FORA_ESCOPO',
          recurso_tipo: 'SEGURANCA',
          recurso_id: 'fila-cope',
          resultado: 'NEGADO',
          detalhes: `Troca de sessão com aba Fila COPE aberta bloqueada em modo fail-closed. Ator: ${atorNome} (${atorId} · ${atorPerfil}). Motivo: ${decisaoFilaNaTroca.motivo}`,
        });

        return anexarAlerta(comLog, {
          tipo: decisaoFilaNaTroca.tipo_alerta ?? 'ACESSO_FORA_ESCOPO',
          severidade: 'ALTA',
          ator_id: atorId,
          ator_nome: atorNome,
          recurso_id: 'fila-cope',
          resumo: `Acesso fora de escopo à Fila COPE após troca de sessão (${atorNome}): ${decisaoFilaNaTroca.motivo}`,
          log_ids_relacionados: [log.id],
        }).estado;
      }

      if (bloqueioAdminNaTroca && decisaoAdminNaTroca) {
        const atorId = proximoUsuario?.id ?? 'sessao-ausente';
        const atorNome = proximoUsuario?.nome ?? 'Sessão inválida';
        const atorPerfil = proximoUsuario?.perfil ?? 'SOLICITANTE';

        const { estado: comLog, log } = anexarLog(comSessao, {
          usuario_id: atorId,
          usuario_nome: atorNome,
          usuario_perfil: atorPerfil,
          acao: 'ACESSO_CONSOLE_ADMIN_FORA_ESCOPO',
          recurso_tipo: 'SEGURANCA',
          recurso_id: 'console-admin',
          resultado: 'NEGADO',
          detalhes: `Troca de sessão com aba Console ADMIN aberta bloqueada em modo fail-closed. Ator: ${atorNome} (${atorId} · ${atorPerfil}). Motivo: ${decisaoAdminNaTroca.motivo}`,
        });

        return anexarAlerta(comLog, {
          tipo: decisaoAdminNaTroca.tipo_alerta ?? 'ACESSO_FORA_ESCOPO',
          severidade: 'ALTA',
          ator_id: atorId,
          ator_nome: atorNome,
          recurso_id: 'console-admin',
          resumo: `Acesso fora de escopo ao Console ADMIN após troca de sessão (${atorNome}): ${decisaoAdminNaTroca.motivo}`,
          log_ids_relacionados: [log.id],
        }).estado;
      }

      return comSessao;
    });

    setEstado(res.estado);
    setCenaSelecionadaId(null);
    setCenaHoverId(null);
    setSwipeAtivo(false);
    setNovoPedidoModalAberto(false);
    setEntregaModalContexto(null);

    if (
      proximoUsuario &&
      proximoUsuario.perfil === 'SOLICITANTE' &&
      proximoUsuario.escopo_descoberta_restrita === 'SILENCIOSO' &&
      proximoUsuario.cenas_restritas_autorizadas_ids.length === 0 &&
      filtros.classificacao === 'RESTRITA'
    ) {
      setFiltros((prev) => ({ ...prev, classificacao: 'TODAS' }));
    }

    if (bloqueioAdminNaTroca && proximoUsuario) {
      mostrarToast({
        tipo: 'erro',
        titulo: 'Console ADMIN bloqueado (fail-closed)',
        mensagem: `${proximoUsuario.nome} não possui permissão ativa para operar o Console ADMIN. Evento registrado na auditoria ETIR.`,
      });
    } else if (bloqueioFilaNaTroca && proximoUsuario) {
      mostrarToast({
        tipo: 'erro',
        titulo: 'Fila COPE bloqueada (fail-closed)',
        mensagem: `${proximoUsuario.nome} não possui permissão para operar a Fila COPE. Evento registrado na auditoria ETIR.`,
      });
    } else if (proximoUsuario && !estaContaAtiva(proximoUsuario)) {
      mostrarToast({
        tipo: 'erro',
        titulo: `Conta ${proximoUsuario.status_conta} (fail-closed)`,
        mensagem:
          'Todas as consultas, footprints, downloads e solicitações foram bloqueados para esta sessão.',
      });
    } else if (proximoUsuario) {
      mostrarToast({
        tipo: 'info',
        titulo: 'Sessão alterada',
        mensagem: `Perfil ativo: ${proximoUsuario.nome}.`,
      });
    }
  };

  const handleResetarDemo = () => {
    if (MODO_API) {
      return;
    }
    const inicial = storageRepository.resetarParaSeed();
    setEstado(inicial);
    setFiltros(FILTROS_INICIAIS);
    setAoi(null);
    setCenaSelecionadaId(null);
    setCenaHoverId(null);
    setSwipeAtivo(false);
    setSwipeEsquerdaId('BASEMAP');
    setSwipeDireitaId('');
    setAbaAtiva('CATALOGO');
    setNovoPedidoModalAberto(false);
    setEntregaModalContexto(null);
    mostrarToast({
      tipo: 'sucesso',
      titulo: 'Demo restaurada',
      mensagem: 'O estado inicial (seed.ts) foi recarregado no armazenamento local.',
    });
  };

  const handleAtualizarFiltros = (parcial: Partial<FiltrosCatalogo>) => {
    setFiltros((prev) => ({ ...prev, ...parcial }));
  };

  const handleDefinirAoiBBox = useCallback(
    (bbox: BBox) => {
      if (!usuarioAtual || !contaAtiva) return;

      const fcLocal = criarFeatureCollectionDeBBox(bbox);

      if (MODO_API) {
        const conteudo = JSON.stringify(fcLocal);
        const arquivo = new File([conteudo], 'aoi-bbox.geojson', {
          type: 'application/geo+json',
        });

        void validarAoiArquivoApi(arquivo)
          .then(({ data }) => {
            const aoiValidada = mapearAoiSanitizadaApi(
              data,
              formatarBBox(bbox),
              'BBOX'
            );
            setAoi(aoiValidada);
            mostrarToast({
              tipo: 'info',
              titulo: 'AOI validada e aplicada',
              mensagem: `Filtro espacial ativo: ${aoiValidada.label}.`,
            });
          })
          .catch((erro) => {
            if (erro instanceof ApiError && erro.status === 401) return;
            mostrarToast({
              tipo: 'erro',
              titulo: 'AOI rejeitada pelo servidor',
              mensagem: formatarMensagemErroApi(erro),
            });
          });
        return;
      }

      const novaAoi: AoiAtiva = {
        tipo: 'BBOX',
        label: formatarBBox(bbox),
        bbox,
        featureCollection: fcLocal,
      };
      setAoi(novaAoi);

      const res = storageRepository.atualizarEstado((atual) =>
        anexarLog(atual, {
          usuario_id: usuarioAtual.id,
          usuario_nome: usuarioAtual.nome,
          usuario_perfil: usuarioAtual.perfil,
          acao: 'DEFINICAO_AOI_BBOX',
          recurso_tipo: 'CENA',
          recurso_id: 'aoi-bbox',
          resultado: 'SUCESSO',
          detalhes: `AOI retangular definida no mapa: ${formatarBBox(bbox)}.`,
        }).estado
      );
      setEstado(res.estado);

      mostrarToast({
        tipo: 'info',
        titulo: 'AOI aplicada',
        mensagem: `Filtro espacial ativo para o BBox ${formatarBBox(bbox)}.`,
      });
    },
    [usuarioAtual, contaAtiva, mostrarToast]
  );

  const handleImportarArquivoAoi = useCallback(
    async (arquivo: File) => {
      if (!usuarioAtual || !contaAtiva) return;

      const resultado = await sanitizarArquivoGeo(arquivo);

      if (!resultado.ok) {
        if (MODO_API) {
          mostrarToast({
            tipo: 'erro',
            titulo: `Upload bloqueado (${resultado.codigoErro})`,
            mensagem: `${resultado.motivo} Renderização no mapa impedida localmente antes do envio ao servidor.`,
          });
          return;
        }

        const res = storageRepository.atualizarEstado((atual) => {
          const { estado: comLog, log } = anexarLog(atual, {
            usuario_id: usuarioAtual.id,
            usuario_nome: usuarioAtual.nome,
            usuario_perfil: usuarioAtual.perfil,
            acao: 'UPLOAD_AOI_BLOQUEADO',
            recurso_tipo: 'UPLOAD',
            recurso_id: resultado.nomeArquivo,
            resultado: 'BLOQUEADO',
            detalhes: `[${resultado.codigoErro}] ${resultado.motivo}${
              resultado.detalhesSeguranca ? ` (${resultado.detalhesSeguranca})` : ''
            }`,
          });

          return anexarAlerta(comLog, {
            tipo: 'UPLOAD_MALICIOSO_BLOQUEADO',
            severidade: resultado.suspeitaMaliciosa ? 'CRITICA' : 'MEDIA',
            ator_id: usuarioAtual.id,
            ator_nome: usuarioAtual.nome,
            recurso_id: resultado.nomeArquivo,
            resumo: `Upload rejeitado pelo geoSanitizer (${resultado.codigoErro}): ${resultado.motivo}`,
            log_ids_relacionados: [log.id],
          }).estado;
        });

        setEstado(res.estado);
        mostrarToast({
          tipo: 'erro',
          titulo: `Upload bloqueado (${resultado.codigoErro})`,
          mensagem: `${resultado.motivo} Renderização no mapa impedida e evento registrado na auditoria ETIR.`,
        });
        return;
      }

      if (MODO_API) {
        try {
          const { data } = await validarAoiArquivoApi(arquivo);
          const aoiServidor = mapearAoiSanitizadaApi(
            data,
            resultado.nomeArquivo,
            'UPLOAD'
          );
          setAoi(aoiServidor);
          mostrarToast({
            tipo: 'sucesso',
            titulo: 'AOI sanitizada (cliente + servidor)',
            mensagem: `${resultado.nomeArquivo} validado em /api/v1/aoi/validar (${data.num_vertices} vértice(s), ${data.area_km2_aprox.toFixed(1)} km²).`,
          });
        } catch (erro) {
          if (erro instanceof ApiError && erro.status === 401) return;
          mostrarToast({
            tipo: 'erro',
            titulo: 'AOI bloqueada por /api/v1/aoi/validar',
            mensagem: formatarMensagemErroApi(erro),
          });
        }
        return;
      }

      setAoi({
        tipo: 'UPLOAD',
        label: `${resultado.nomeArquivo} (${resultado.totalGeometrias} geom.)`,
        bbox: resultado.bbox,
        featureCollection: resultado.featureCollection,
      });

      const res = storageRepository.atualizarEstado((atual) =>
        anexarLog(atual, {
          usuario_id: usuarioAtual.id,
          usuario_nome: usuarioAtual.nome,
          usuario_perfil: usuarioAtual.perfil,
          acao: 'UPLOAD_AOI_SANITIZADO',
          recurso_tipo: 'UPLOAD',
          recurso_id: resultado.nomeArquivo,
          resultado: 'SUCESSO',
          detalhes: `Arquivo ${resultado.formato} validado (${resultado.totalGeometrias} geometria(s), ${resultado.totalVertices} vértice(s)).`,
        }).estado
      );

      setEstado(res.estado);
      mostrarToast({
        tipo: 'sucesso',
        titulo: 'AOI importada e sanitizada',
        mensagem: `${resultado.nomeArquivo} carregado (${resultado.totalGeometrias} geometria(s), ${resultado.totalVertices} vértice(s)).`,
      });
    },
    [usuarioAtual, contaAtiva, mostrarToast]
  );

  const handleSolicitarLiberacao = useCallback(
    (cenaId: string) => {
      if (MODO_API) {
        if (!usuarioAtual || !contaAtiva) {
          mostrarToast({
            tipo: 'erro',
            titulo: 'Ação não autorizada',
            mensagem: 'Sessão inativa ou bloqueada.',
          });
          return;
        }
        if (solicitandoLiberacaoRef.current.has(cenaId)) {
          return;
        }
        const existente = pedidosApi.find(
          (p) =>
            p.modalidade === 'LIBERACAO_ACESSO' &&
            p.solicitante_id === usuarioAtual.id &&
            p.cena_referencia_id === cenaId &&
            p.status !== 'REJEITADO'
        );
        if (existente) {
          mostrarToast({
            tipo: 'info',
            titulo: `Protocolo ${existente.codigo} já aberto`,
            mensagem:
              'Sua solicitação de liberação já está registrada e aguarda análise do COPE.',
          });
          return;
        }

        solicitandoLiberacaoRef.current.add(cenaId);
        void (async () => {
          try {
            const criado = await criarPedidoApi({
              modalidade: 'LIBERACAO_ACESSO',
              cena_stac_id: cenaId,
              prioridade: 'ALTA',
              finalidade: 'Solicitação de liberação — Cena RESTRITA',
              orgao_demandante: usuarioAtual.orgao,
              justificativa:
                'Solicitação originada via Alerta Sombra no Catálogo Unificado para análise do Engenheiro COPE.',
              parametros_solicitados: {
                titulo: 'Solicitação de liberação de acesso — Cena RESTRITA',
                origem: 'ALERTA_SOMBRA',
              },
            });
            await Promise.all([
              carregarPedidosApi(),
              podeAcessarFilaCope ? carregarFilaCopeApi() : Promise.resolve(),
            ]);
            mostrarToast({
              tipo: 'sucesso',
              titulo: 'Solicitação enviada ao COPE',
              mensagem: `Protocolo ${criado.protocolo} registrado no servidor.`,
            });
          } catch (erro) {
            if (erro instanceof ApiError && erro.status === 401) return;
            mostrarToast({
              tipo: 'erro',
              titulo: 'Falha ao solicitar liberação',
              mensagem: formatarMensagemErroApi(erro),
            });
          } finally {
            solicitandoLiberacaoRef.current.delete(cenaId);
          }
        })();
        return;
      }

      const cena: CenaSTAC | undefined = cenasOriginaisPorId.get(cenaId);
      const decisao = podeExecutarAcao(usuarioAtual, 'SOLICITAR_LIBERACAO_CENA', {
        cena,
      });

      if (!decisao.permitido || !usuarioAtual || !cena) {
        const resNegado = storageRepository.atualizarEstado((atual) => {
          const atorId = usuarioAtual?.id ?? 'sessao-ausente';
          const atorNome = usuarioAtual?.nome ?? 'Sessão inválida';
          const atorPerfil = usuarioAtual?.perfil ?? 'SOLICITANTE';

          const { estado: comLog, log } = anexarLog(atual, {
            usuario_id: atorId,
            usuario_nome: atorNome,
            usuario_perfil: atorPerfil,
            acao: 'SOLICITACAO_LIBERACAO_NEGADA',
            recurso_tipo: 'CENA',
            recurso_id: cenaId,
            resultado: 'NEGADO',
            detalhes: decisao.motivo,
          });

          if (decisao.gerar_alerta_etir && decisao.tipo_alerta) {
            return anexarAlerta(comLog, {
              tipo: decisao.tipo_alerta,
              severidade: 'ALTA',
              ator_id: atorId,
              ator_nome: atorNome,
              recurso_id: cenaId,
              resumo: decisao.motivo,
              log_ids_relacionados: [log.id],
            }).estado;
          }

          return comLog;
        });

        setEstado(resNegado.estado);
        mostrarToast({
          tipo: 'erro',
          titulo: 'Ação não autorizada',
          mensagem: decisao.motivo,
        });
        return;
      }

      const pedidoExistente = estado.pedidos.find(
        (p) =>
          p.modalidade === 'LIBERACAO_ACESSO' &&
          p.solicitante_id === usuarioAtual.id &&
          p.cena_referencia_id === cena.id &&
          p.status !== 'REJEITADO'
      );

      if (pedidoExistente) {
        const resReiteracao = storageRepository.atualizarEstado((atual) =>
          anexarLog(atual, {
            usuario_id: usuarioAtual.id,
            usuario_nome: usuarioAtual.nome,
            usuario_perfil: usuarioAtual.perfil,
            acao: 'REITERACAO_LIBERACAO_CENA',
            recurso_tipo: 'PEDIDO',
            recurso_id: pedidoExistente.id,
            resultado: 'SUCESSO',
            detalhes: `Reiteração de liberação para cena RESTRITA registrada no protocolo ${pedidoExistente.codigo}.`,
          }).estado
        );
        setEstado(resReiteracao.estado);
        mostrarToast({
          tipo: 'info',
          titulo: `Protocolo ${pedidoExistente.codigo} já aberto`,
          mensagem:
            'Reiteração registrada na auditoria enquanto a solicitação aguarda análise do COPE.',
        });
        return;
      }

      const agoraIso = new Date().toISOString();
      const envelope = criarEnvelopeSombraAproximado(cena.bbox);
      const aoiAprox = criarFeatureCollectionDeBBox(envelope).features[0]
        .geometry as Polygon;

      let codigoGerado = '';
      const resNovo = storageRepository.atualizarEstado((atual) => {
        const seq = String(atual.pedidos.length + 1).padStart(4, '0');
        codigoGerado = `COPE-2026-${seq}`;

        const novoPedido: PedidoImageamento = {
          id: gerarId('ped'),
          codigo: codigoGerado,
          modalidade: 'LIBERACAO_ACESSO',
          stapi_order_status: mapearParaStapiStatus('AGUARDANDO_LIBERACAO'),
          solicitante_id: usuarioAtual.id,
          titulo: `Solicitação de liberação — Cena RESTRITA (${cena.regiao_label})`,
          descricao:
            'Solicitação originada via Alerta Sombra no Catálogo Unificado.',
          aoi_geojson: aoiAprox,
          bbox: envelope,
          tipo_sensor: cena.tipo_sensor,
          janela_inicio: agoraIso,
          janela_fim: agoraIso,
          prioridade: 'ALTA',
          status: 'AGUARDANDO_LIBERACAO',
          cena_referencia_id: cena.id,
          cenas_vinculadas_ids: [],
          duplicidade_detectada: true,
          liberacao_acesso_aprovada: false,
          criado_em: agoraIso,
          atualizado_em: agoraIso,
          historico: [
            {
              id: gerarId('ev'),
              timestamp: agoraIso,
              ator_id: usuarioAtual.id,
              ator_nome: usuarioAtual.nome,
              ator_perfil: usuarioAtual.perfil,
              acao: 'SOLICITACAO_LIBERACAO_CRIADA',
              detalhes:
                'Solicitação simulada registrada pelo Alerta Sombra para análise do Engenheiro COPE.',
              status_novo: 'AGUARDANDO_LIBERACAO',
            },
          ],
        };

        const comPedido: EstadoAplicacao = {
          ...atual,
          pedidos: [novoPedido, ...atual.pedidos],
        };

        return anexarLog(comPedido, {
          usuario_id: usuarioAtual.id,
          usuario_nome: usuarioAtual.nome,
          usuario_perfil: usuarioAtual.perfil,
          acao: 'SOLICITACAO_LIBERACAO_CENA',
          recurso_tipo: 'CENA',
          recurso_id: cena.id,
          resultado: 'SUCESSO',
          detalhes: `Solicitação ${codigoGerado} registrada para liberação de acesso à cena RESTRITA (${cena.regiao_label}).`,
        }).estado;
      });

      setEstado(resNovo.estado);
      mostrarToast({
        tipo: 'sucesso',
        titulo: 'Solicitação enviada ao COPE',
        mensagem: `Protocolo ${codigoGerado} registrado localmente e gravado na trilha de auditoria.`,
      });
    },
    [cenasOriginaisPorId, usuarioAtual, estado.pedidos, mostrarToast]
  );

  const handleSelecionarCena = useCallback(
    (cenaId: string | null) => {
      if (!cenaId) {
        setCenaSelecionadaId(null);
        return;
      }
      const cena = cenasOriginaisPorId.get(cenaId);
      if (!cena || !podeSincronizarCenaNoMapa(usuarioAtual, cena)) {
        return;
      }
      setCenaSelecionadaId(cenaId);

      if (MODO_API) {
        void obterCenaPorIdApi(cenaId)
          .then((dto) => {
            if (dto.tipo_projecao === 'COMPLETA') {
              const atualizada = mapearCenaCompletaApi(
                dto,
                sistemasPorId,
                obterApiBaseUrl()
              );
              setCenasCompletasApi((prev) =>
                prev.map((c) => (c.id === atualizada.id ? atualizada : c))
              );
              setItensVisiveisApi((prev) =>
                prev.map((it) =>
                  it.modo === 'COMPLETO' && it.cena.id === atualizada.id
                    ? { ...it, cena: atualizada }
                    : it
                )
              );
            } else {
              // Servidor rebaixou a cena para DESCOBERTA_REGIONAL_05
              setCenaSelecionadaId((atual) => (atual === cenaId ? null : atual));
              setSyncCatalogoTick((t) => t + 1);
            }
          })
          .catch((erro) => {
            if (erro instanceof ApiError && erro.status === 401) return;
            if (erro instanceof ApiError && (erro.status === 403 || erro.status === 404)) {
              setCenaSelecionadaId((atual) => (atual === cenaId ? null : atual));
              mostrarToast({
                tipo: 'erro',
                titulo: 'Cena indisponível para esta sessão',
                mensagem: formatarMensagemErroApi(erro),
              });
            }
          });
      }
    },
    [cenasOriginaisPorId, usuarioAtual, sistemasPorId, mostrarToast]
  );

  const handleCentralizarCena = useCallback(
    (cenaId: string) => {
      const cena = cenasOriginaisPorId.get(cenaId);
      if (!cena || !podeSincronizarCenaNoMapa(usuarioAtual, cena)) return;
      setCenaSelecionadaId(cenaId);
      setEnquadrarCenaTrigger((n) => n + 1);
    },
    [cenasOriginaisPorId, usuarioAtual]
  );

  const handleCompararNoSwipe = useCallback(
    (cenaId: string) => {
      const itemAlvo = cenasCompletasFiltradas.find((c) => c.cena.id === cenaId);
      if (!itemAlvo) return;

      const outraCena = cenasCompletasFiltradas.find((c) => c.cena.id !== cenaId);
      setSwipeDireitaId(cenaId);
      setSwipeEsquerdaId(outraCena ? outraCena.cena.id : 'BASEMAP');
      setSwipeAtivo(true);
    },
    [cenasCompletasFiltradas]
  );

  const handleAlternarSwipe = useCallback(
    (ativo: boolean) => {
      if (!ativo) {
        setSwipeAtivo(false);
        return;
      }
      if (!contaAtiva || cenasCompletasFiltradas.length === 0) return;

      const direita =
        cenaSelecionadaId &&
        cenasCompletasFiltradas.some((c) => c.cena.id === cenaSelecionadaId)
          ? cenaSelecionadaId
          : cenasCompletasFiltradas[0].cena.id;

      const outra = cenasCompletasFiltradas.find((c) => c.cena.id !== direita);
      setSwipeDireitaId(direita);
      setSwipeEsquerdaId(outra ? outra.cena.id : 'BASEMAP');
      setSwipeAtivo(true);
    },
    [contaAtiva, cenasCompletasFiltradas, cenaSelecionadaId]
  );

  const handleAbrirNovoPedido = useCallback(() => {
    const decisao = podeExecutarAcao(usuarioAtual, 'CRIAR_PEDIDO');
    if (!decisao.permitido) {
      if (MODO_API) {
        mostrarToast({
          tipo: 'erro',
          titulo: 'Criação de pedido bloqueada',
          mensagem: decisao.motivo,
        });
        return;
      }
      const resNegado = storageRepository.atualizarEstado((atual) => {
        const atorId = usuarioAtual?.id ?? 'sessao-ausente';
        const atorNome = usuarioAtual?.nome ?? 'Sessão inválida';
        const atorPerfil = usuarioAtual?.perfil ?? 'SOLICITANTE';

        const { estado: comLog, log } = anexarLog(atual, {
          usuario_id: atorId,
          usuario_nome: atorNome,
          usuario_perfil: atorPerfil,
          acao: 'ABERTURA_PEDIDO_NEGADA',
          recurso_tipo: 'PEDIDO',
          recurso_id: 'novo-pedido',
          resultado: 'NEGADO',
          detalhes: decisao.motivo,
        });

        if (decisao.gerar_alerta_etir && decisao.tipo_alerta) {
          return anexarAlerta(comLog, {
            tipo: decisao.tipo_alerta,
            severidade: 'ALTA',
            ator_id: atorId,
            ator_nome: atorNome,
            recurso_id: 'novo-pedido',
            resumo: decisao.motivo,
            log_ids_relacionados: [log.id],
          }).estado;
        }
        return comLog;
      });
      setEstado(resNegado.estado);
      mostrarToast({
        tipo: 'erro',
        titulo: 'Criação de pedido bloqueada',
        mensagem: decisao.motivo,
      });
      return;
    }

    setNovoPedidoModalAberto(true);
  }, [usuarioAtual, mostrarToast]);

  const handleSanitizarArquivoAoiPedido = useCallback(
    async (arquivo: File): Promise<ResultadoUploadAoiModal> => {
      if (!usuarioAtual || !contaAtiva) {
        return { ok: false, erro: 'Sessão inativa ou bloqueada.' };
      }

      const resultado = await sanitizarArquivoGeo(arquivo);

      if (!resultado.ok) {
        if (MODO_API) {
          mostrarToast({
            tipo: 'erro',
            titulo: `Upload bloqueado (${resultado.codigoErro})`,
            mensagem: `${resultado.motivo} Bloqueado localmente antes do envio ao servidor.`,
          });
          return { ok: false, erro: resultado.motivo };
        }

        const res = storageRepository.atualizarEstado((atual) => {
          const { estado: comLog, log } = anexarLog(atual, {
            usuario_id: usuarioAtual.id,
            usuario_nome: usuarioAtual.nome,
            usuario_perfil: usuarioAtual.perfil,
            acao: 'UPLOAD_AOI_PEDIDO_BLOQUEADO',
            recurso_tipo: 'UPLOAD',
            recurso_id: resultado.nomeArquivo,
            resultado: 'BLOQUEADO',
            detalhes: `[${resultado.codigoErro}] ${resultado.motivo}${
              resultado.detalhesSeguranca ? ` (${resultado.detalhesSeguranca})` : ''
            }`,
          });

          return anexarAlerta(comLog, {
            tipo: 'UPLOAD_MALICIOSO_BLOQUEADO',
            severidade: resultado.suspeitaMaliciosa ? 'CRITICA' : 'MEDIA',
            ator_id: usuarioAtual.id,
            ator_nome: usuarioAtual.nome,
            recurso_id: resultado.nomeArquivo,
            resumo: `Upload rejeitado no formulário de pedido (${resultado.codigoErro}): ${resultado.motivo}`,
            log_ids_relacionados: [log.id],
          }).estado;
        });

        setEstado(res.estado);
        mostrarToast({
          tipo: 'erro',
          titulo: `Upload bloqueado (${resultado.codigoErro})`,
          mensagem: `${resultado.motivo} Evento registrado na auditoria ETIR.`,
        });
        return { ok: false, erro: resultado.motivo };
      }

      if (MODO_API) {
        try {
          const { data } = await validarAoiArquivoApi(arquivo);
          const aoiServidor = mapearAoiSanitizadaApi(
            data,
            resultado.nomeArquivo,
            'UPLOAD'
          );
          setAoi(aoiServidor);
          mostrarToast({
            tipo: 'sucesso',
            titulo: 'AOI do pedido validada',
            mensagem: `${resultado.nomeArquivo} aprovado em /api/v1/aoi/validar (${data.area_km2_aprox.toFixed(1)} km²).`,
          });
          return {
            ok: true,
            aoi: {
              origem: 'UPLOAD',
              label: aoiServidor.label,
              bbox: aoiServidor.bbox,
              featureCollection: aoiServidor.featureCollection,
            },
          };
        } catch (erro) {
          const msg = formatarMensagemErroApi(erro);
          if (!(erro instanceof ApiError && erro.status === 401)) {
            mostrarToast({
              tipo: 'erro',
              titulo: 'AOI rejeitada por /api/v1/aoi/validar',
              mensagem: msg,
            });
          }
          return { ok: false, erro: msg };
        }
      }

      const aoiNova: AoiAtiva = {
        tipo: 'UPLOAD',
        label: `${resultado.nomeArquivo} (${resultado.totalGeometrias} geom.)`,
        bbox: resultado.bbox,
        featureCollection: resultado.featureCollection,
      };
      setAoi(aoiNova);

      const res = storageRepository.atualizarEstado((atual) =>
        anexarLog(atual, {
          usuario_id: usuarioAtual.id,
          usuario_nome: usuarioAtual.nome,
          usuario_perfil: usuarioAtual.perfil,
          acao: 'UPLOAD_AOI_PEDIDO_SANITIZADO',
          recurso_tipo: 'UPLOAD',
          recurso_id: resultado.nomeArquivo,
          resultado: 'SUCESSO',
          detalhes: `AOI para pedido validada (${resultado.formato}, ${resultado.totalGeometrias} geometria(s), ${resultado.totalVertices} vértice(s)).`,
        }).estado
      );
      setEstado(res.estado);

      return {
        ok: true,
        aoi: {
          origem: 'UPLOAD',
          label: aoiNova.label,
          bbox: aoiNova.bbox,
          featureCollection: aoiNova.featureCollection,
        },
      };
    },
    [usuarioAtual, contaAtiva, mostrarToast]
  );

  const handleVerificarAcervoPedidoApi = useCallback(
    async (
      params: {
        aoi: AoiPedidoRascunho;
        janelaInicio: string;
        janelaFim: string;
        tipoSensor: DadosSubmissaoPedido['tipoSensor'];
        sistemaPreferencialId?: string;
      },
      signal?: AbortSignal
    ): Promise<ResultadoVerificacaoAcervoApiUI> => {
      try {
        const res = await verificarAcervoPedidoApi(
          {
            geometria_aoi: extrairGeometriaPoligonalAoi(
              params.aoi.featureCollection,
              params.aoi.bbox
            ),
            sistema_espacial_id: params.sistemaPreferencialId || null,
            tipo_sensor: params.tipoSensor,
            janela_inicio: `${params.janelaInicio}T00:00:00Z`,
            janela_fim: `${params.janelaFim}T23:59:59Z`,
          },
          signal
        );
        const mapeado = mapearResultadoVerificarAcervoApi(
          res,
          usuarioAtual,
          usuarioMeApi,
          sistemasPorId,
          obterApiBaseUrl()
        );
        return {
          ok: true,
          modalidadeRecomendada: mapeado.modalidadeRecomendada,
          mensagemPtBr: mapeado.mensagemPtBr,
          cenasAutorizadas: mapeado.cenasAutorizadas,
          cenasDescobertaRestrita: mapeado.cenasDescobertaRestrita,
        };
      } catch (erro) {
        if (erro instanceof ApiError && erro.status === 401) {
          return {
            ok: false,
            cenasAutorizadas: [],
            cenasDescobertaRestrita: [],
            erro: 'Sessão expirada.',
          };
        }
        return {
          ok: false,
          cenasAutorizadas: [],
          cenasDescobertaRestrita: [],
          erro: formatarMensagemErroApi(erro),
        };
      }
    },
    [usuarioAtual, usuarioMeApi, sistemasPorId]
  );

  const handleSubmeterPedido = useCallback(
    (dados: DadosSubmissaoPedido): RetornoOperacaoUI => {
      if (MODO_API) {
        return (async () => {
          try {
            const geometriaAoi = extrairGeometriaPoligonalAoi(
              dados.aoi.featureCollection,
              dados.aoi.bbox
            );
            const justificativaCompleta = dados.justificativaDuplicidade
              ? `${dados.finalidade} | Exceção de duplicidade: ${dados.justificativaDuplicidade}`
              : dados.finalidade;

            const criado = await criarPedidoApi({
              modalidade: dados.modalidade,
              sistema_espacial_id: dados.sistemaPreferencialId || null,
              cena_stac_id: dados.cenaReferenciaId || null,
              geometria_aoi: geometriaAoi,
              janela_inicio: `${dados.janelaInicio}T00:00:00Z`,
              janela_fim: `${dados.janelaFim}T23:59:59Z`,
              prioridade: dados.prioridade,
              finalidade: dados.titulo.slice(0, 120),
              orgao_demandante: dados.orgaoDemandante,
              justificativa: justificativaCompleta,
              parametros_solicitados: {
                titulo: dados.titulo,
                tipo_sensor: dados.tipoSensor,
                ...(dados.maxNuvensPct !== undefined
                  ? { max_nuvens_pct: dados.maxNuvensPct }
                  : {}),
                ...(dados.justificativaDuplicidade
                  ? { justificativa_duplicidade: dados.justificativaDuplicidade }
                  : {}),
              },
            });

            await Promise.all([
              carregarPedidosApi(),
              podeAcessarFilaCope ? carregarFilaCopeApi() : Promise.resolve(),
            ]);
            setSyncCatalogoTick((t) => t + 1);
            setAbaAtiva('MEUS_PEDIDOS');
            mostrarToast({
              tipo: 'sucesso',
              titulo: `Pedido ${criado.protocolo} registrado`,
              mensagem:
                dados.modalidade === 'ATENDIMENTO_ACERVO'
                  ? 'Atendimento imediato vinculado pelo acervo existente.'
                  : dados.modalidade === 'LIBERACAO_ACESSO'
                    ? 'Solicitação de liberação de acesso enviada para análise do COPE.'
                    : 'Solicitação de nova coleta registrada na esteira STAPI.',
            });
            return { ok: true };
          } catch (erro) {
            const msg = formatarMensagemErroApi(erro);
            mostrarToast({
              tipo: 'erro',
              titulo: 'Falha ao criar pedido',
              mensagem: msg,
            });
            return { ok: false, erro: msg };
          }
        })();
      }

      const decisaoCriar = podeExecutarAcao(usuarioAtual, 'CRIAR_PEDIDO');
      if (!decisaoCriar.permitido || !usuarioAtual) {
        mostrarToast({
          tipo: 'erro',
          titulo: 'Ação bloqueada',
          mensagem: decisaoCriar.motivo,
        });
        return { ok: false, erro: decisaoCriar.motivo };
      }

      const cenaRef = dados.cenaReferenciaId
        ? cenasOriginaisPorId.get(dados.cenaReferenciaId)
        : undefined;

      if (dados.modalidade === 'LIBERACAO_ACESSO') {
        const decisaoLib = podeExecutarAcao(usuarioAtual, 'SOLICITAR_LIBERACAO_CENA', {
          cena: cenaRef,
        });
        if (!decisaoLib.permitido || !cenaRef) {
          const resNegado = storageRepository.atualizarEstado((atual) => {
            const { estado: comLog, log } = anexarLog(atual, {
              usuario_id: usuarioAtual.id,
              usuario_nome: usuarioAtual.nome,
              usuario_perfil: usuarioAtual.perfil,
              acao: 'SOLICITACAO_LIBERACAO_NEGADA',
              recurso_tipo: 'CENA',
              recurso_id: dados.cenaReferenciaId ?? 'indefinido',
              resultado: 'NEGADO',
              detalhes: decisaoLib.motivo,
            });
            if (decisaoLib.gerar_alerta_etir && decisaoLib.tipo_alerta) {
              return anexarAlerta(comLog, {
                tipo: decisaoLib.tipo_alerta,
                severidade: 'ALTA',
                ator_id: usuarioAtual.id,
                ator_nome: usuarioAtual.nome,
                recurso_id: dados.cenaReferenciaId,
                resumo: decisaoLib.motivo,
                log_ids_relacionados: [log.id],
              }).estado;
            }
            return comLog;
          });
          setEstado(resNegado.estado);
          mostrarToast({
            tipo: 'erro',
            titulo: 'Liberação não autorizada',
            mensagem: decisaoLib.motivo,
          });
          return { ok: false, erro: decisaoLib.motivo };
        }

        const jaAberto = estado.pedidos.find(
          (p) =>
            p.modalidade === 'LIBERACAO_ACESSO' &&
            p.solicitante_id === usuarioAtual.id &&
            p.cena_referencia_id === cenaRef.id &&
            p.status !== 'REJEITADO'
        );
        if (jaAberto) {
          const resReiteracao = storageRepository.atualizarEstado((atual) =>
            anexarLog(atual, {
              usuario_id: usuarioAtual.id,
              usuario_nome: usuarioAtual.nome,
              usuario_perfil: usuarioAtual.perfil,
              acao: 'REITERACAO_LIBERACAO_CENA',
              recurso_tipo: 'PEDIDO',
              recurso_id: jaAberto.id,
              resultado: 'SUCESSO',
              detalhes: `Reiteração via formulário de pedido para protocolo ${jaAberto.codigo}.`,
            }).estado
          );
          setEstado(resReiteracao.estado);
          setAbaAtiva('MEUS_PEDIDOS');
          mostrarToast({
            tipo: 'info',
            titulo: `Protocolo ${jaAberto.codigo} já existente`,
            mensagem: 'Reiteração registrada na auditoria; acompanhe em Meus Pedidos.',
          });
          return { ok: true };
        }
      }

      if (dados.modalidade === 'ATENDIMENTO_ACERVO') {
        const decisaoCena = podeExecutarAcao(usuarioAtual, 'VISUALIZAR_CENA', {
          cena: cenaRef,
        });
        if (!decisaoCena.permitido || !cenaRef) {
          mostrarToast({
            tipo: 'erro',
            titulo: 'Cena incompatível ou não autorizada',
            mensagem: decisaoCena.motivo,
          });
          return { ok: false, erro: decisaoCena.motivo };
        }
      }

      const agoraIso = new Date().toISOString();
      const geometriaAoi = converterFeatureCollectionParaGeometria(
        dados.aoi.featureCollection
      );
      const descricaoCompleta = formatarDescricaoComOrgao(
        dados.orgaoDemandante,
        dados.finalidade
      );

      let codigoGerado = '';

      const res = storageRepository.atualizarEstado((atual) => {
        let seqNum = atual.pedidos.length + 1;
        do {
          codigoGerado = `COPE-2026-${String(seqNum).padStart(4, '0')}`;
          seqNum += 1;
        } while (atual.pedidos.some((p) => p.codigo === codigoGerado));

        const novoId = gerarId('ped');

        if (dados.modalidade === 'ATENDIMENTO_ACERVO' && cenaRef) {
          const novoPedido: PedidoImageamento = {
            id: novoId,
            codigo: codigoGerado,
            modalidade: 'ATENDIMENTO_ACERVO',
            stapi_order_status: mapearParaStapiStatus('ATENDIDO_ACERVO'),
            solicitante_id: usuarioAtual.id,
            titulo: dados.titulo,
            descricao: descricaoCompleta,
            aoi_geojson: geometriaAoi,
            bbox: dados.aoi.bbox,
            tipo_sensor: dados.tipoSensor,
            sistema_preferencial_id: dados.sistemaPreferencialId,
            janela_inicio: new Date(`${dados.janelaInicio}T00:00:00.000Z`).toISOString(),
            janela_fim: new Date(`${dados.janelaFim}T23:59:59.000Z`).toISOString(),
            max_nuvens_pct: dados.maxNuvensPct,
            prioridade: dados.prioridade,
            status: 'ATENDIDO_ACERVO',
            cena_referencia_id: cenaRef.id,
            cenas_vinculadas_ids: [cenaRef.id],
            duplicidade_detectada: true,
            criado_em: agoraIso,
            atualizado_em: agoraIso,
            historico: [
              {
                id: gerarId('ev'),
                timestamp: agoraIso,
                ator_id: usuarioAtual.id,
                ator_nome: usuarioAtual.nome,
                ator_perfil: usuarioAtual.perfil,
                acao: 'PEDIDO_CRIADO_ATENDIMENTO_ACERVO',
                detalhes: `Nova coleta evitada: pedido vinculado diretamente à cena existente ${cenaRef.stac_id}.`,
                status_novo: 'ATENDIDO_ACERVO',
              },
            ],
          };

          const comPedido: EstadoAplicacao = {
            ...atual,
            pedidos: [novoPedido, ...atual.pedidos],
          };

          return anexarLog(comPedido, {
            usuario_id: usuarioAtual.id,
            usuario_nome: usuarioAtual.nome,
            usuario_perfil: usuarioAtual.perfil,
            acao: 'PEDIDO_ATENDIDO_ACERVO',
            recurso_tipo: 'PEDIDO',
            recurso_id: novoId,
            resultado: 'SUCESSO',
            detalhes: `Protocolo ${codigoGerado} atendido pelo acervo existente (${cenaRef.stac_id}).`,
          }).estado;
        }

        if (dados.modalidade === 'LIBERACAO_ACESSO' && cenaRef) {
          const novoPedido: PedidoImageamento = {
            id: novoId,
            codigo: codigoGerado,
            modalidade: 'LIBERACAO_ACESSO',
            stapi_order_status: mapearParaStapiStatus('AGUARDANDO_LIBERACAO'),
            solicitante_id: usuarioAtual.id,
            titulo: dados.titulo,
            descricao: descricaoCompleta,
            aoi_geojson: geometriaAoi,
            bbox: dados.aoi.bbox,
            tipo_sensor: dados.tipoSensor,
            sistema_preferencial_id: dados.sistemaPreferencialId,
            janela_inicio: new Date(`${dados.janelaInicio}T00:00:00.000Z`).toISOString(),
            janela_fim: new Date(`${dados.janelaFim}T23:59:59.000Z`).toISOString(),
            max_nuvens_pct: dados.maxNuvensPct,
            prioridade: dados.prioridade,
            status: 'AGUARDANDO_LIBERACAO',
            cena_referencia_id: cenaRef.id,
            cenas_vinculadas_ids: [],
            duplicidade_detectada: true,
            liberacao_acesso_aprovada: false,
            criado_em: agoraIso,
            atualizado_em: agoraIso,
            historico: [
              {
                id: gerarId('ev'),
                timestamp: agoraIso,
                ator_id: usuarioAtual.id,
                ator_nome: usuarioAtual.nome,
                ator_perfil: usuarioAtual.perfil,
                acao: 'SOLICITACAO_LIBERACAO_CRIADA',
                detalhes:
                  'Solicitação de liberação de acesso à cena RESTRITA encaminhada ao COPE.',
                status_novo: 'AGUARDANDO_LIBERACAO',
              },
            ],
          };

          const comPedido: EstadoAplicacao = {
            ...atual,
            pedidos: [novoPedido, ...atual.pedidos],
          };

          return anexarLog(comPedido, {
            usuario_id: usuarioAtual.id,
            usuario_nome: usuarioAtual.nome,
            usuario_perfil: usuarioAtual.perfil,
            acao: 'PEDIDO_LIBERACAO_CRIADO',
            recurso_tipo: 'PEDIDO',
            recurso_id: novoId,
            resultado: 'SUCESSO',
            detalhes: `Protocolo ${codigoGerado} aberto para liberação de cena RESTRITA (${cenaRef.regiao_label}).`,
          }).estado;
        }

        // NOVA_COLETA (incluindo antiduplicidade silenciosa sem expor cena RESTRITA ao solicitante)
        const temDuplicidadeSilenciosa = Boolean(dados.idOcultoTriagemSilenciosa);
        const novoPedido: PedidoImageamento = {
          id: novoId,
          codigo: codigoGerado,
          modalidade: 'NOVA_COLETA',
          stapi_order_status: mapearParaStapiStatus('SOLICITADO'),
          solicitante_id: usuarioAtual.id,
          titulo: dados.titulo,
          descricao: descricaoCompleta,
          aoi_geojson: geometriaAoi,
          bbox: dados.aoi.bbox,
          tipo_sensor: dados.tipoSensor,
          sistema_preferencial_id: dados.sistemaPreferencialId,
          janela_inicio: new Date(`${dados.janelaInicio}T00:00:00.000Z`).toISOString(),
          janela_fim: new Date(`${dados.janelaFim}T23:59:59.000Z`).toISOString(),
          max_nuvens_pct: dados.maxNuvensPct,
          prioridade: dados.prioridade,
          status: 'SOLICITADO',
          cena_referencia_id: dados.cenaReferenciaId,
          cenas_vinculadas_ids: [],
          duplicidade_detectada: dados.duplicidadeDetectadaInterna,
          justificativa_duplicidade: dados.justificativaDuplicidade,
          criado_em: agoraIso,
          atualizado_em: agoraIso,
          historico: [
            {
              id: gerarId('ev'),
              timestamp: agoraIso,
              ator_id: usuarioAtual.id,
              ator_nome: usuarioAtual.nome,
              ator_perfil: usuarioAtual.perfil,
              acao: 'PEDIDO_CRIADO',
              detalhes: dados.justificativaDuplicidade
                ? 'Solicitação de nova coleta registrada com justificativa de exceção para análise do COPE.'
                : 'Solicitação de nova coleta registrada na fila STAPI para triagem do COPE.',
              status_novo: 'SOLICITADO',
            },
          ],
        };

        const comPedido: EstadoAplicacao = {
          ...atual,
          pedidos: [novoPedido, ...atual.pedidos],
        };

        return anexarLog(comPedido, {
          usuario_id: usuarioAtual.id,
          usuario_nome: usuarioAtual.nome,
          usuario_perfil: usuarioAtual.perfil,
          acao: 'PEDIDO_NOVA_COLETA_CRIADO',
          recurso_tipo: 'PEDIDO',
          recurso_id: novoId,
          resultado: 'SUCESSO',
          detalhes: temDuplicidadeSilenciosa
            ? `Protocolo ${codigoGerado} registrado (triagem interna sinalizada para o COPE).`
            : `Protocolo ${codigoGerado} registrado como NOVA_COLETA (${dados.tipoSensor}).`,
        }).estado;
      });

      setEstado(res.estado);
      setAbaAtiva('MEUS_PEDIDOS');
      mostrarToast({
        tipo: 'sucesso',
        titulo: `Pedido ${codigoGerado} registrado`,
        mensagem:
          dados.modalidade === 'ATENDIMENTO_ACERVO'
            ? 'Atendimento imediato vinculado pelo acervo existente. Você já pode baixar ou recortar a imagem.'
            : dados.modalidade === 'LIBERACAO_ACESSO'
              ? 'Solicitação de liberação de acesso enviada para análise do COPE.'
              : 'Solicitação de nova coleta registrada na esteira STAPI.',
      });
      const ok = !res.erro;
      return { ok, erro: res.erro };
    },
    [usuarioAtual, cenasOriginaisPorId, estado.pedidos, mostrarToast, carregarPedidosApi, carregarFilaCopeApi, podeAcessarFilaCope]
  );

  const handleVerAoiPedidoNoMapa = useCallback(
    (pedido: PedidoImageamento) => {
      if (!contaAtiva) return;
      setAoi({
        tipo: 'BBOX',
        label: `AOI ${pedido.codigo}`,
        bbox: pedido.bbox,
        featureCollection: converterGeometriaParaFeatureCollection(
          pedido.aoi_geojson,
          pedido.codigo
        ),
      });
      setAbaAtiva('CATALOGO');
      mostrarToast({
        tipo: 'info',
        titulo: `AOI de ${pedido.codigo} exibida no mapa`,
        mensagem: `Área ${formatarBBox(pedido.bbox)} aplicada ao Catálogo & Mapa.`,
      });
    },
    [contaAtiva, mostrarToast]
  );

  const handleAbrirCenaDoPedidoNoMapa = useCallback(
    (cenaId: string) => {
      const cena = cenasOriginaisPorId.get(cenaId);
      if (MODO_API && !cena) {
        void obterCenaPorIdApi(cenaId)
          .then((dto) => {
            if (dto.tipo_projecao === 'COMPLETA') {
              const mapeada = mapearCenaCompletaApi(
                dto,
                sistemasPorId,
                obterApiBaseUrl()
              );
              setCenasCompletasApi((prev) =>
                prev.some((c) => c.id === mapeada.id) ? prev : [mapeada, ...prev]
              );
              setItensVisiveisApi((prev) =>
                prev.some(
                  (it) => it.modo === 'COMPLETO' && it.cena.id === mapeada.id
                )
                  ? prev
                  : [
                      {
                        modo: 'COMPLETO',
                        cena: mapeada,
                        pode_baixar: !usuarioMeApi?.bloqueio_segregacao_admin_restrita,
                        pode_recortar: !usuarioMeApi?.bloqueio_segregacao_admin_restrita,
                        pode_ftp: !usuarioMeApi?.bloqueio_segregacao_admin_restrita,
                        pode_alterar_classificacao: usuarioAtual?.perfil === 'ADMIN',
                      },
                      ...prev,
                    ]
              );
              setAbaAtiva('CATALOGO');
              setCenaSelecionadaId(mapeada.id);
              setEnquadrarCenaTrigger((n) => n + 1);
            } else {
              mostrarToast({
                tipo: 'info',
                titulo: 'Cena RESTRITA (descoberta)',
                mensagem: 'Acesso completo ainda aguarda liberação do COPE.',
              });
            }
          })
          .catch((erro) => {
            mostrarToast({
              tipo: 'erro',
              titulo: 'Cena indisponível',
              mensagem: formatarMensagemErroApi(erro),
            });
          });
        return;
      }
      const decisao = podeExecutarAcao(usuarioAtual, 'SINCRONIZAR_CENA_MAPA', {
        cena,
      });
      if (!decisao.permitido || !cena) {
        mostrarToast({
          tipo: 'erro',
          titulo: 'Acesso não autorizado',
          mensagem: 'Você não possui permissão para visualizar esta cena no mapa.',
        });
        return;
      }
      setAbaAtiva('CATALOGO');
      setCenaSelecionadaId(cena.id);
      setEnquadrarCenaTrigger((n) => n + 1);
    },
    [cenasOriginaisPorId, usuarioAtual, usuarioMeApi, sistemasPorId, mostrarToast]
  );

  const handleAbrirModalEntrega = useCallback(
    (
      cenaId: string,
      aoiPreferencial?: { label: string; bbox: BBox },
      protocoloPedido?: string
    ) => {
      const cena = cenasOriginaisPorId.get(cenaId);
      if (MODO_API && !cena) {
        void obterCenaPorIdApi(cenaId)
          .then((dto) => {
            if (dto.tipo_projecao === 'COMPLETA') {
              const mapeada = mapearCenaCompletaApi(
                dto,
                sistemasPorId,
                obterApiBaseUrl()
              );
              setCenasCompletasApi((prev) =>
                prev.some((c) => c.id === mapeada.id) ? prev : [mapeada, ...prev]
              );
              const refAoi =
                aoiPreferencial ??
                (aoi ? { label: aoi.label, bbox: aoi.bbox } : undefined);
              setEntregaModalContexto({
                cenaId: mapeada.id,
                aoiPreferencial: refAoi,
                protocoloPedido,
              });
            } else {
              mostrarToast({
                tipo: 'erro',
                titulo: 'Entrega bloqueada',
                mensagem:
                  'Esta cena é classificada como RESTRITA e aguarda liberação formal do COPE.',
              });
            }
          })
          .catch((erro) => {
            mostrarToast({
              tipo: 'erro',
              titulo: 'Cena indisponível para entrega',
              mensagem: formatarMensagemErroApi(erro),
            });
          });
        return;
      }

      const decisao = podeExecutarAcao(usuarioAtual, 'BAIXAR_CENA', { cena });
      const bloqueadoSegregacao = Boolean(
        MODO_API &&
          cena?.classificacao === 'RESTRITA' &&
          usuarioMeApi?.bloqueio_segregacao_admin_restrita
      );

      if (!decisao.permitido || !cena || bloqueadoSegregacao) {
        if (MODO_API) {
          mostrarToast({
            tipo: 'erro',
            titulo: 'Entrega bloqueada (fail-closed)',
            mensagem: bloqueadoSegregacao
              ? 'Segregação de função ativa: perfil ADMIN não pode baixar conteúdo de cena RESTRITA.'
              : cena?.classificacao === 'RESTRITA'
                ? 'Esta cena é classificada como RESTRITA e aguarda liberação formal do COPE.'
                : decisao.motivo,
          });
          return;
        }
        const resNegado = storageRepository.atualizarEstado((atual) => {
          const atorId = usuarioAtual?.id ?? 'sessao-ausente';
          const atorNome = usuarioAtual?.nome ?? 'Sessão inválida';
          const atorPerfil = usuarioAtual?.perfil ?? 'SOLICITANTE';

          const { estado: comLog, log } = anexarLog(atual, {
            usuario_id: atorId,
            usuario_nome: atorNome,
            usuario_perfil: atorPerfil,
            acao: 'ACESSO_ENTREGA_NEGADO',
            recurso_tipo: 'ENTREGA',
            recurso_id: cenaId,
            resultado: 'NEGADO',
            detalhes: decisao.motivo,
          });

          if (decisao.gerar_alerta_etir && decisao.tipo_alerta) {
            return anexarAlerta(comLog, {
              tipo: decisao.tipo_alerta,
              severidade: 'ALTA',
              ator_id: atorId,
              ator_nome: atorNome,
              recurso_id: cenaId,
              resumo: decisao.motivo,
              log_ids_relacionados: [log.id],
            }).estado;
          }
          return comLog;
        });

        setEstado(resNegado.estado);
        mostrarToast({
          tipo: 'erro',
          titulo: 'Entrega bloqueada (permissions.ts)',
          mensagem:
            cena?.classificacao === 'RESTRITA'
              ? 'Esta cena é classificada como RESTRITA e aguarda liberação formal do COPE. Tentativa registrada na auditoria ETIR.'
              : decisao.motivo,
        });
        return;
      }

      const referenciaAoi =
        aoiPreferencial ??
        (aoi ? { label: aoi.label, bbox: aoi.bbox } : undefined);

      setEntregaModalContexto({
        cenaId: cena.id,
        aoiPreferencial: referenciaAoi,
        protocoloPedido,
      });
    },
    [cenasOriginaisPorId, usuarioAtual, usuarioMeApi, sistemasPorId, aoi, mostrarToast]
  );

  const handleEstimarEntregaApi = useCallback(
    async (
      params: {
        cenaId: string;
        modalidade: ModalEntrega;
        perfilEntrega: PerfilEntregaApi;
        bboxRecorte?: BBox;
      },
      signal?: AbortSignal
    ): Promise<EstimativaEntregaOutDTO> => {
      return estimarEntregaApi(
        {
          cena_stac_id: params.cenaId,
          perfil_entrega: params.perfilEntrega,
          modo_entrega: mapearModoEntregaParaApi(params.modalidade),
          geometria_aoi: params.bboxRecorte
            ? extrairGeometriaPoligonalAoi(
                criarFeatureCollectionDeBBox(params.bboxRecorte),
                params.bboxRecorte
              )
            : null,
        },
        signal
      );
    },
    []
  );

  const handleBaixarJobExistenteApi = useCallback(
    async (job: JobEntregaOutDTO): Promise<ResultadoExecucaoEntrega> => {
      try {
        const download = await baixarEntregaAutenticadaComSha256Api({
          jobId: job.id,
          sha256EsperadoFallback: job.sha256_pacote,
          nomeArquivoSugerido: `${job.protocolo_entrega}.tif`,
        });
        await carregarJobsEntregaApi();
        mostrarToast({
          tipo: 'sucesso',
          titulo: 'Download verificado (SHA-256)',
          mensagem: `${download.nomeArquivo} validado via crypto.subtle.digest.`,
        });
        return {
          ok: true,
          registro: mapearJobEntregaParaRegistro(job, cenasOriginaisPorId),
          protocoloEntrega: job.protocolo_entrega,
          marcaDaguaId: job.marca_dagua_rastreio_id,
          expiraEmUtc: job.expira_em_utc,
          sha256Verificado: download.sha256Calculado,
          nomeArquivoBaixado: download.nomeArquivo,
        };
      } catch (erro) {
        const msg = formatarMensagemErroApi(erro);
        mostrarToast({
          tipo: 'erro',
          titulo:
            erro instanceof ApiError && erro.status === 410
              ? 'Pacote expirado (410 Gone)'
              : 'Falha no download autenticado',
          mensagem: msg,
        });
        return { ok: false, motivoErro: msg };
      }
    },
    [carregarJobsEntregaApi, cenasOriginaisPorId, mostrarToast]
  );

  const handleExecutarEntrega = useCallback(
    (
      params: ParametrosExecucaoEntrega
    ): Promise<ResultadoExecucaoEntrega> | ResultadoExecucaoEntrega => {
      if (MODO_API) {
        return (async (): Promise<ResultadoExecucaoEntrega> => {
          if (!entregaModalContexto) {
            return { ok: false, motivoErro: 'Nenhuma cena selecionada para entrega.' };
          }
          try {
            let job = await criarJobEntregaApi({
              cena_stac_id: entregaModalContexto.cenaId,
              perfil_entrega: params.perfilEntrega ?? 'OPERACIONAL_COG_16BIT',
              modo_entrega: mapearModoEntregaParaApi(params.modalidade),
              geometria_aoi:
                params.modalidade === 'CLIP_AND_SHIP' && params.bboxRecorte
                  ? extrairGeometriaPoligonalAoi(
                      criarFeatureCollectionDeBBox(params.bboxRecorte),
                      params.bboxRecorte
                    )
                  : null,
              destino_sftp_referencia:
                params.modalidade === 'FTP'
                  ? params.destinoSftpReferencia || 'staging-cope'
                  : null,
            });

            // Aguarda preparo curto caso o job venha em ENFILEIRADO/PROCESSANDO
            let tentativas = 0;
            while (
              (job.status === 'ENFILEIRADO' || job.status === 'PROCESSANDO') &&
              tentativas < 10
            ) {
              await new Promise((r) => window.setTimeout(r, 800));
              job = await obterJobEntregaApi(job.id);
              tentativas += 1;
            }

            let shaVerificado: string | null = job.sha256_pacote ?? null;
            let nomeArquivoBaixado: string | null = null;

            if (job.status === 'FALHOU') {
              return {
                ok: false,
                motivoErro:
                  job.mensagem_erro ?? 'Falha ao preparar o pacote de entrega no servidor.',
              };
            }
            if (job.status === 'EXPIRADO') {
              return {
                ok: false,
                motivoErro:
                  'O pacote expirou (TTL). Gere uma nova solicitação de entrega.',
              };
            }

            if (params.modalidade !== 'FTP' && job.status === 'PRONTO') {
              const dl = await baixarEntregaAutenticadaComSha256Api({
                jobId: job.id,
                sha256EsperadoFallback: job.sha256_pacote,
                nomeArquivoSugerido: `${job.protocolo_entrega}.tif`,
              });
              shaVerificado = dl.sha256Calculado;
              nomeArquivoBaixado = dl.nomeArquivo;
            }

            await Promise.all([
              carregarJobsEntregaApi(),
              podeAcessarConsoleAdmin ? carregarDadosAdminApi() : Promise.resolve(),
            ]);

            const registro = mapearJobEntregaParaRegistro(job, cenasOriginaisPorId);
            mostrarToast({
              tipo: 'sucesso',
              titulo:
                params.modalidade === 'FTP'
                  ? 'Entrega enfileirada (SFTP)'
                  : 'Entrega baixada e verificada (SHA-256)',
              mensagem:
                params.modalidade === 'FTP'
                  ? `Protocolo ${job.protocolo_entrega} registrado em staging.`
                  : `${nomeArquivoBaixado ?? job.protocolo_entrega} validado via crypto.subtle.digest.`,
            });

            return {
              ok: true,
              registro,
              protocoloEntrega: job.protocolo_entrega,
              marcaDaguaId: job.marca_dagua_rastreio_id,
              expiraEmUtc: job.expira_em_utc,
              sha256Verificado: shaVerificado,
              nomeArquivoBaixado,
            };
          } catch (erro) {
            const msg = formatarMensagemErroApi(erro);
            mostrarToast({
              tipo: 'erro',
              titulo:
                erro instanceof ApiError && erro.status === 410
                  ? 'Pacote expirado (410 Gone)'
                  : 'Falha na entrega',
              mensagem: msg,
            });
            return { ok: false, motivoErro: msg };
          }
        })();
      }

      if (!entregaModalContexto) {
        return { ok: false, motivoErro: 'Nenhuma cena selecionada para entrega.' };
      }

      const cena = cenasOriginaisPorId.get(entregaModalContexto.cenaId);
      const acao: AcaoSistema =
        params.modalidade === 'DOWNLOAD_COMPLETO'
          ? 'BAIXAR_CENA'
          : params.modalidade === 'CLIP_AND_SHIP'
            ? 'RECORTAR_CENA'
            : 'USAR_FTP_CENA';

      const decisao = podeExecutarAcao(usuarioAtual, acao, { cena });
      if (!decisao.permitido || !usuarioAtual || !cena) {
        const resNegado = storageRepository.atualizarEstado((atual) => {
          const atorId = usuarioAtual?.id ?? 'sessao-ausente';
          const atorNome = usuarioAtual?.nome ?? 'Sessão inválida';
          const atorPerfil = usuarioAtual?.perfil ?? 'SOLICITANTE';

          const { estado: comLog, log } = anexarLog(atual, {
            usuario_id: atorId,
            usuario_nome: atorNome,
            usuario_perfil: atorPerfil,
            acao: `${params.modalidade}_NEGADO`,
            recurso_tipo: 'ENTREGA',
            recurso_id: entregaModalContexto.cenaId,
            resultado: 'NEGADO',
            detalhes: decisao.motivo,
          });

          if (decisao.gerar_alerta_etir && decisao.tipo_alerta) {
            return anexarAlerta(comLog, {
              tipo: decisao.tipo_alerta,
              severidade: 'ALTA',
              ator_id: atorId,
              ator_nome: atorNome,
              recurso_id: entregaModalContexto.cenaId,
              resumo: decisao.motivo,
              log_ids_relacionados: [log.id],
            }).estado;
          }
          return comLog;
        });

        setEstado(resNegado.estado);
        mostrarToast({
          tipo: 'erro',
          titulo: 'Entrega negada',
          mensagem: decisao.motivo,
        });
        return { ok: false, motivoErro: decisao.motivo };
      }

      const checksum = cena.assets.visual['file:checksum'] || cena.sha256_mock;
      const agoraIso = new Date().toISOString();
      const registro: RegistroEntrega = {
        id: gerarId('ent'),
        timestamp: agoraIso,
        usuario_id: usuarioAtual.id,
        cena_id: cena.id,
        stac_id: cena.stac_id,
        modalidade: params.modalidade,
        bbox_recorte: params.bboxRecorte,
        tamanho_mb: params.tamanhoMb,
        sha256_mock: checksum,
      };

      let alertaPicoGerado = false;

      const res = storageRepository.atualizarEstado((atual) => {
        const entregasAtualizadas = [registro, ...atual.entregas];
        const detalheExtra =
          params.modalidade === 'CLIP_AND_SHIP' && params.bboxRecorte
            ? `Recorte ${formatarBBox(params.bboxRecorte)} · ${params.tamanhoMb.toFixed(1)} MB`
            : params.modalidade === 'FTP' && params.destinoFtpLabel
              ? `Fila ${params.destinoFtpLabel} · ${params.tamanhoMb.toFixed(1)} MB`
              : `Produto completo · ${params.tamanhoMb.toFixed(1)} MB`;

        const comEntrega: EstadoAplicacao = {
          ...atual,
          entregas: entregasAtualizadas,
        };

        const { estado: comLog } = anexarLog(comEntrega, {
          usuario_id: usuarioAtual.id,
          usuario_nome: usuarioAtual.nome,
          usuario_perfil: usuarioAtual.perfil,
          acao: params.modalidade,
          recurso_tipo: 'ENTREGA',
          recurso_id: cena.id,
          resultado: 'SUCESSO',
          detalhes: `${LABEL_MODAL_ENTREGA[params.modalidade]} (${cena.stac_id}) — ${detalheExtra}.`,
          sha256_mock: checksum,
        });

        const pico = avaliarPicoExtracaoUsuario(
          comLog.entregas,
          comLog.logs,
          usuarioAtual.id,
          Date.parse(agoraIso)
        );

        if (!pico.dispararAlerta) {
          return comLog;
        }

        alertaPicoGerado = true;

        const { estado: comLogPico, log: logPico } = anexarLog(comLog, {
          usuario_id: usuarioAtual.id,
          usuario_nome: usuarioAtual.nome,
          usuario_perfil: usuarioAtual.perfil,
          acao: 'DETECCAO_PICO_EXTRACAO',
          recurso_tipo: 'SEGURANCA',
          recurso_id: cena.id,
          resultado: 'SUCESSO',
          detalhes: `Pico de entregas detectado: ${pico.totalRecentes} operação(ões) em 2 min totalizando ${pico.volumeTotalMb.toFixed(1)} MB.`,
          sha256_mock: checksum,
        });

        return anexarAlerta(comLogPico, {
          tipo: 'PICO_DOWNLOAD_RECORTE',
          severidade: pico.totalRecentes >= 5 ? 'CRITICA' : 'ALTA',
          ator_id: usuarioAtual.id,
          ator_nome: usuarioAtual.nome,
          recurso_id: cena.id,
          resumo: `Pico de extração detectado (${pico.totalRecentes} downloads/recortes em sequência rápida, ${pico.volumeTotalMb.toFixed(1)} MB acumulados).`,
          log_ids_relacionados: Array.from(
            new Set([logPico.id, ...pico.logIdsRelacionados])
          ),
        }).estado;
      });

      setEstado(res.estado);
      mostrarToast({
        tipo: alertaPicoGerado ? 'info' : 'sucesso',
        titulo: alertaPicoGerado
          ? 'Entrega concluída · Alerta ETIR de pico registrado'
          : 'Entrega simulada concluída',
        mensagem: `${LABEL_MODAL_ENTREGA[params.modalidade]} (${params.tamanhoMb.toFixed(1)} MB) registrada com SHA-256 verificado.`,
      });

      return {
        ok: true,
        registro,
        alertaPicoGerado,
      };
    },
    [entregaModalContexto, cenasOriginaisPorId, usuarioAtual, mostrarToast]
  );

  const handleRepriorizarPedido = useCallback(
    (
      pedidoId: string,
      novaPrioridade: PrioridadePedido,
      justificativa: string
    ): RetornoOperacaoUI => {
      if (MODO_API) {
        return (async () => {
          try {
            await repriorizarPedidoFilaCopeApi(pedidoId, {
              prioridade: novaPrioridade,
              justificativa: justificativa.trim(),
              visivel_solicitante: false,
            });
            await Promise.all([carregarFilaCopeApi(), carregarPedidosApi()]);
            mostrarToast({
              tipo: 'sucesso',
              titulo: 'Prioridade atualizada',
              mensagem: `Demanda repriorizada para ${novaPrioridade} com justificativa auditada.`,
            });
            return { ok: true };
          } catch (erro) {
            return { ok: false, erro: formatarMensagemErroApi(erro) };
          }
        })();
      }
      const decisao = podeExecutarAcao(usuarioAtual, 'GERENCIAR_PEDIDOS');
      if (!decisao.permitido || !usuarioAtual) {
        registrarNegacaoPermissao({
          ator: usuarioAtual,
          acaoLog: 'REPRIORIZACAO_DEMANDA_NEGADA',
          recursoTipo: 'PEDIDO',
          recursoId: pedidoId,
          decisao,
          tituloToast: 'Repriorização não autorizada',
        });
        return { ok: false, erro: decisao.motivo };
      }

      const motivoLimpo = justificativa.trim();
      if (motivoLimpo.length < 10) {
        return {
          ok: false,
          erro: 'Informe a justificativa obrigatória (mínimo de 10 caracteres).',
        };
      }

      let erroNegocio: string | null = null;
      let codigoPedido = '';
      let prioridadeAnterior = '';

      const res = storageRepository.atualizarEstado((atual) => {
        const idx = atual.pedidos.findIndex((p) => p.id === pedidoId);
        if (idx === -1) {
          erroNegocio = 'Pedido não encontrado.';
          return atual;
        }
        const pedido = atual.pedidos[idx];
        if (pedidoEstaFinalizado(pedido)) {
          erroNegocio = 'Pedidos finalizados não podem ser repriorizados.';
          return atual;
        }
        if (pedido.prioridade === novaPrioridade) {
          erroNegocio = 'A nova prioridade deve ser diferente da prioridade atual.';
          return atual;
        }

        const agoraIso = new Date().toISOString();
        codigoPedido = pedido.codigo;
        prioridadeAnterior = pedido.prioridade;

        const detalhesRastreabilidade = `Pedido ${pedido.codigo} (${pedido.id}) repriorizado de ${pedido.prioridade} para ${novaPrioridade} por ${usuarioAtual.nome} (${usuarioAtual.id} · ${usuarioAtual.perfil}). Motivo: ${motivoLimpo}`;

        const atualizado: PedidoImageamento = {
          ...pedido,
          prioridade: novaPrioridade,
          atualizado_em: agoraIso,
          historico: [
            ...pedido.historico,
            {
              id: gerarId('ev'),
              timestamp: agoraIso,
              ator_id: usuarioAtual.id,
              ator_nome: usuarioAtual.nome,
              ator_perfil: usuarioAtual.perfil,
              acao: 'REPRIORIZACAO_DEMANDA',
              detalhes: detalhesRastreabilidade,
              status_anterior: pedido.status,
              status_novo: pedido.status,
            },
          ],
        };

        const pedidosAtualizados = [...atual.pedidos];
        pedidosAtualizados[idx] = atualizado;

        return anexarLog(
          { ...atual, pedidos: pedidosAtualizados },
          {
            usuario_id: usuarioAtual.id,
            usuario_nome: usuarioAtual.nome,
            usuario_perfil: usuarioAtual.perfil,
            acao: 'REPRIORIZACAO_DEMANDA',
            recurso_tipo: 'PEDIDO',
            recurso_id: pedido.id,
            resultado: 'SUCESSO',
            detalhes: detalhesRastreabilidade,
          }
        ).estado;
      });

      if (erroNegocio) {
        return { ok: false, erro: erroNegocio };
      }

      setEstado(res.estado);
      mostrarToast({
        tipo: 'sucesso',
        titulo: `Prioridade atualizada (${codigoPedido})`,
        mensagem: `Demanda alterada de ${prioridadeAnterior} para ${novaPrioridade} com justificativa auditada.`,
      });
      return { ok: true };
    },
    [usuarioAtual, registrarNegacaoPermissao, mostrarToast]
  );

  const handleDefinirSistemaAtendimento = useCallback(
    (
      pedidoId: string,
      sistemaId: string,
      observacao?: string
    ): RetornoOperacaoUI => {
      if (MODO_API) {
        return (async () => {
          const pedidoAlvo = filaCopeApi.find((p) => p.id === pedidoId);
          const sistema = sistemasLista.find((s) => s.id === sistemaId);
          setSistemaAlocadoLocalApi((prev) => ({ ...prev, [pedidoId]: sistemaId }));

          if (pedidoAlvo?.status === 'SOLICITADO') {
            try {
              const obs = `Sistema de atendimento definido: ${sistema?.sigla ?? sistemaId}.${
                observacao?.trim() ? ` ${observacao.trim()}` : ''
              }`;
              await avancarStatusFilaCopeApi(pedidoId, {
                novo_status: 'TRIAGEM',
                observacao: obs,
                visivel_solicitante: true,
              });
              await Promise.all([carregarFilaCopeApi(), carregarPedidosApi()]);
              mostrarToast({
                tipo: 'sucesso',
                titulo: 'Sistema definido e triagem iniciada',
                mensagem: `Pedido encaminhado para ${sistema?.sigla ?? sistemaId}.`,
              });
            } catch (erro) {
              return { ok: false, erro: formatarMensagemErroApi(erro) };
            }
          } else {
            mostrarToast({
              tipo: 'info',
              titulo: 'Sistema alocado',
              mensagem: `Sistema ${sistema?.sigla ?? sistemaId} selecionado para as próximas etapas.`,
            });
          }
          return { ok: true };
        })();
      }
      const decisao = podeExecutarAcao(usuarioAtual, 'GERENCIAR_PEDIDOS');
      if (!decisao.permitido || !usuarioAtual) {
        registrarNegacaoPermissao({
          ator: usuarioAtual,
          acaoLog: 'ENCAMINHAMENTO_SENSOR_NEGADO',
          recursoTipo: 'PEDIDO',
          recursoId: pedidoId,
          decisao,
          tituloToast: 'Encaminhamento não autorizado',
        });
        return { ok: false, erro: decisao.motivo };
      }

      let erroNegocio: string | null = null;
      let codigoPedido = '';
      let siglaSistema = '';

      const res = storageRepository.atualizarEstado((atual) => {
        const idx = atual.pedidos.findIndex((p) => p.id === pedidoId);
        if (idx === -1) {
          erroNegocio = 'Pedido não encontrado.';
          return atual;
        }
        const pedido = atual.pedidos[idx];
        if (pedidoEstaFinalizado(pedido)) {
          erroNegocio = 'Pedidos finalizados não permitem troca de sistema.';
          return atual;
        }

        const sistema = atual.sistemas.find((s) => s.id === sistemaId && s.ativo);
        if (!sistema) {
          erroNegocio = 'Sistema espacial selecionado não está ativo ou não existe.';
          return atual;
        }

        const agoraIso = new Date().toISOString();
        codigoPedido = pedido.codigo;
        siglaSistema = sistema.sigla;
        const obsLimpa = observacao?.trim();

        const detalhes = `Pedido ${pedido.codigo} (${pedido.id}) encaminhado para ${sistema.sigla} — ${sistema.nome} (${sistema.tipo_sensor}) por ${usuarioAtual.nome} (${usuarioAtual.id} · ${usuarioAtual.perfil}).${
          obsLimpa ? ` Observação: ${obsLimpa}` : ''
        }`;

        const atualizado: PedidoImageamento = {
          ...pedido,
          sistema_preferencial_id: sistema.id,
          tipo_sensor: sistema.tipo_sensor,
          max_nuvens_pct:
            sistema.tipo_sensor === 'SAR'
              ? undefined
              : pedido.max_nuvens_pct ?? 20,
          atualizado_em: agoraIso,
          historico: [
            ...pedido.historico,
            {
              id: gerarId('ev'),
              timestamp: agoraIso,
              ator_id: usuarioAtual.id,
              ator_nome: usuarioAtual.nome,
              ator_perfil: usuarioAtual.perfil,
              acao: 'ENCAMINHAMENTO_SENSOR_DEFINIDO',
              detalhes,
              status_anterior: pedido.status,
              status_novo: pedido.status,
            },
          ],
        };

        const pedidosAtualizados = [...atual.pedidos];
        pedidosAtualizados[idx] = atualizado;

        return anexarLog(
          { ...atual, pedidos: pedidosAtualizados },
          {
            usuario_id: usuarioAtual.id,
            usuario_nome: usuarioAtual.nome,
            usuario_perfil: usuarioAtual.perfil,
            acao: 'ENCAMINHAMENTO_SENSOR_DEFINIDO',
            recurso_tipo: 'PEDIDO',
            recurso_id: pedido.id,
            resultado: 'SUCESSO',
            detalhes,
          }
        ).estado;
      });

      if (erroNegocio) {
        return { ok: false, erro: erroNegocio };
      }

      setEstado(res.estado);
      mostrarToast({
        tipo: 'sucesso',
        titulo: `Sistema definido (${codigoPedido})`,
        mensagem: `Atendimento direcionado ao sistema espacial ${siglaSistema}.`,
      });
      return { ok: true };
    },
    [usuarioAtual, registrarNegacaoPermissao, mostrarToast]
  );

  const handleAvancarStatusStapi = useCallback(
    (
      pedidoId: string,
      proximoStatus: 'TRIAGEM' | 'APROVADO' | 'EM_COLETA',
      sistemaId?: string,
      observacao?: string
    ): RetornoOperacaoUI => {
      if (MODO_API) {
        return (async () => {
          try {
            const sys = sistemaId
              ? sistemasLista.find((s) => s.id === sistemaId)
              : undefined;
            const obsParts = [
              sys ? `Sistema: ${sys.sigla} (${sys.tipo_sensor}).` : '',
              observacao?.trim() ?? '',
            ].filter(Boolean);

            await avancarStatusFilaCopeApi(pedidoId, {
              novo_status: proximoStatus,
              observacao: obsParts.join(' '),
              visivel_solicitante: true,
            });
            await Promise.all([carregarFilaCopeApi(), carregarPedidosApi()]);
            mostrarToast({
              tipo: 'sucesso',
              titulo: 'Esteira STAPI atualizada',
              mensagem: `Pedido avançou para ${proximoStatus}.`,
            });
            return { ok: true };
          } catch (erro) {
            return { ok: false, erro: formatarMensagemErroApi(erro) };
          }
        })();
      }
      const decisao = podeExecutarAcao(usuarioAtual, 'GERENCIAR_PEDIDOS');
      if (!decisao.permitido || !usuarioAtual) {
        registrarNegacaoPermissao({
          ator: usuarioAtual,
          acaoLog: 'TRANSICAO_STAPI_NEGADA',
          recursoTipo: 'PEDIDO',
          recursoId: pedidoId,
          decisao,
          tituloToast: 'Transição STAPI não autorizada',
        });
        return { ok: false, erro: decisao.motivo };
      }

      const transicoesPermitidas: Record<
        'TRIAGEM' | 'APROVADO' | 'EM_COLETA',
        PedidoImageamento['status']
      > = {
        TRIAGEM: 'SOLICITADO',
        APROVADO: 'TRIAGEM',
        EM_COLETA: 'APROVADO',
      };

      let erroNegocio: string | null = null;
      let codigoPedido = '';

      const res = storageRepository.atualizarEstado((atual) => {
        const idx = atual.pedidos.findIndex((p) => p.id === pedidoId);
        if (idx === -1) {
          erroNegocio = 'Pedido não encontrado.';
          return atual;
        }
        const pedido = atual.pedidos[idx];
        if (pedido.modalidade !== 'NOVA_COLETA') {
          erroNegocio = 'A esteira orbital de coleta aplica-se apenas a pedidos NOVA_COLETA.';
          return atual;
        }
        if (pedido.status !== transicoesPermitidas[proximoStatus]) {
          erroNegocio = `Transição inválida: esperado status ${transicoesPermitidas[proximoStatus]}, encontrado ${pedido.status}.`;
          return atual;
        }

        const idSistemaAlvo = sistemaId || pedido.sistema_preferencial_id;
        const sistema = idSistemaAlvo
          ? atual.sistemas.find((s) => s.id === idSistemaAlvo && s.ativo)
          : undefined;

        if ((proximoStatus === 'APROVADO' || proximoStatus === 'EM_COLETA') && !sistema) {
          erroNegocio = 'Selecione um sistema espacial ativo para aprovar ou iniciar coleta.';
          return atual;
        }

        const agoraIso = new Date().toISOString();
        codigoPedido = pedido.codigo;
        const stapiNovo = mapearParaStapiStatus(proximoStatus);
        const obsLimpa = observacao?.trim();

        const acaoLog =
          proximoStatus === 'TRIAGEM'
            ? 'TRIAGEM_INICIADA'
            : proximoStatus === 'APROVADO'
              ? 'PROGRAMACAO_ORBITAL_APROVADA'
              : 'COLETA_ORBITAL_INICIADA';

        const detalhes = `Pedido ${pedido.codigo} (${pedido.id}): ${pedido.status} → ${proximoStatus} (STAPI: ${stapiNovo})${
          sistema ? ` via sistema ${sistema.sigla} (${sistema.tipo_sensor})` : ''
        } por ${usuarioAtual.nome} (${usuarioAtual.id} · ${usuarioAtual.perfil}).${
          obsLimpa ? ` Observação: ${obsLimpa}` : ''
        }`;

        const atualizado: PedidoImageamento = {
          ...pedido,
          status: proximoStatus,
          stapi_order_status: stapiNovo,
          sistema_preferencial_id: sistema?.id ?? pedido.sistema_preferencial_id,
          tipo_sensor: sistema?.tipo_sensor ?? pedido.tipo_sensor,
          max_nuvens_pct:
            sistema?.tipo_sensor === 'SAR'
              ? undefined
              : pedido.max_nuvens_pct,
          atualizado_em: agoraIso,
          historico: [
            ...pedido.historico,
            {
              id: gerarId('ev'),
              timestamp: agoraIso,
              ator_id: usuarioAtual.id,
              ator_nome: usuarioAtual.nome,
              ator_perfil: usuarioAtual.perfil,
              acao: acaoLog,
              detalhes,
              status_anterior: pedido.status,
              status_novo: proximoStatus,
            },
          ],
        };

        const pedidosAtualizados = [...atual.pedidos];
        pedidosAtualizados[idx] = atualizado;

        return anexarLog(
          { ...atual, pedidos: pedidosAtualizados },
          {
            usuario_id: usuarioAtual.id,
            usuario_nome: usuarioAtual.nome,
            usuario_perfil: usuarioAtual.perfil,
            acao: acaoLog,
            recurso_tipo: 'PEDIDO',
            recurso_id: pedido.id,
            resultado: 'SUCESSO',
            detalhes,
          }
        ).estado;
      });

      if (erroNegocio) {
        return { ok: false, erro: erroNegocio };
      }

      setEstado(res.estado);
      mostrarToast({
        tipo: 'sucesso',
        titulo: `Esteira STAPI atualizada (${codigoPedido})`,
        mensagem: `Pedido avançou para ${proximoStatus} (STAPI: ${mapearParaStapiStatus(proximoStatus)}).`,
      });
      return { ok: true };
    },
    [usuarioAtual, registrarNegacaoPermissao, mostrarToast]
  );

  const handleAtenderPedidoPeloAcervo = useCallback(
    (
      pedidoId: string,
      cenaId: string,
      observacao?: string
    ): RetornoOperacaoUI => {
      if (MODO_API) {
        return (async () => {
          try {
            await atenderAcervoFilaCopeApi(pedidoId, {
              cena_stac_id: cenaId,
              observacao: observacao?.trim() || undefined,
            });
            await Promise.all([
              carregarFilaCopeApi(),
              carregarPedidosApi(),
              obterUsuarioMeApi(undefined, false).then(setUsuarioMeApi).catch(() => undefined),
              podeAcessarConsoleAdmin ? carregarDadosAdminApi() : Promise.resolve(),
            ]);
            setSyncCatalogoTick((t) => t + 1);
            mostrarToast({
              tipo: 'sucesso',
              titulo: 'Pedido atendido pelo acervo',
              mensagem: 'Cena vinculada e pedido concluído como ENTREGUE.',
            });
            return { ok: true };
          } catch (erro) {
            return { ok: false, erro: formatarMensagemErroApi(erro) };
          }
        })();
      }
      const decisao = podeExecutarAcao(usuarioAtual, 'GERENCIAR_PEDIDOS');
      if (!decisao.permitido || !usuarioAtual) {
        registrarNegacaoPermissao({
          ator: usuarioAtual,
          acaoLog: 'ATENDIMENTO_ACERVO_COPE_NEGADO',
          recursoTipo: 'PEDIDO',
          recursoId: pedidoId,
          decisao,
          tituloToast: 'Atendimento pelo acervo bloqueado',
        });
        return { ok: false, erro: decisao.motivo };
      }

      let erroNegocio: string | null = null;
      let codigoPedido = '';
      let stacIdVinculado = '';
      let desbloqueouRestrita = false;

      const res = storageRepository.atualizarEstado((atual) => {
        const idxPedido = atual.pedidos.findIndex((p) => p.id === pedidoId);
        if (idxPedido === -1) {
          erroNegocio = 'Pedido não encontrado.';
          return atual;
        }
        const pedido = atual.pedidos[idxPedido];
        if (pedidoEstaFinalizado(pedido)) {
          erroNegocio = 'Este pedido já foi finalizado.';
          return atual;
        }

        const cena = atual.cenas.find((c) => c.id === cenaId);
        if (!cena) {
          erroNegocio = 'Cena selecionada não encontrada no acervo.';
          return atual;
        }

        const agoraIso = new Date().toISOString();
        codigoPedido = pedido.codigo;
        stacIdVinculado = cena.stac_id;
        const obsLimpa = observacao?.trim();

        let usuariosAtualizados = atual.usuarios;
        if (cena.classificacao === 'RESTRITA') {
          desbloqueouRestrita = true;
          usuariosAtualizados = atual.usuarios.map((u) => {
            if (u.id !== pedido.solicitante_id) return u;
            if (u.cenas_restritas_autorizadas_ids.includes(cena.id)) return u;
            return {
              ...u,
              cenas_restritas_autorizadas_ids: [
                ...u.cenas_restritas_autorizadas_ids,
                cena.id,
              ],
            };
          });
        }

        const checksum = cena.assets.visual['file:checksum'] || cena.sha256_mock;
        const detalhes = `Pedido ${pedido.codigo} (${pedido.id}) atendido pelo acervo existente evitando coleta duplicada. Cena vinculada: ${cena.stac_id} (${cena.id} · ${cena.classificacao})${
          desbloqueouRestrita ? ' com autorização pontual concedida ao solicitante' : ''
        }. Ator: ${usuarioAtual.nome} (${usuarioAtual.id} · ${usuarioAtual.perfil}).${
          obsLimpa ? ` Observação: ${obsLimpa}` : ''
        }`;

        const pedidoAtualizado: PedidoImageamento = {
          ...pedido,
          status: 'ENTREGUE',
          stapi_order_status: mapearParaStapiStatus('ENTREGUE'),
          cena_referencia_id: cena.id,
          cenas_vinculadas_ids: Array.from(
            new Set([cena.id, ...pedido.cenas_vinculadas_ids])
          ),
          duplicidade_detectada: true,
          liberacao_acesso_aprovada:
            cena.classificacao === 'RESTRITA'
              ? true
              : pedido.liberacao_acesso_aprovada,
          atualizado_em: agoraIso,
          historico: [
            ...pedido.historico,
            {
              id: gerarId('ev'),
              timestamp: agoraIso,
              ator_id: usuarioAtual.id,
              ator_nome: usuarioAtual.nome,
              ator_perfil: usuarioAtual.perfil,
              acao: 'ATENDIDO_PELO_ACERVO_COPE',
              detalhes,
              status_anterior: pedido.status,
              status_novo: 'ENTREGUE',
            },
          ],
        };

        const pedidosAtualizados = [...atual.pedidos];
        pedidosAtualizados[idxPedido] = pedidoAtualizado;

        return anexarLog(
          {
            ...atual,
            usuarios: usuariosAtualizados,
            pedidos: pedidosAtualizados,
          },
          {
            usuario_id: usuarioAtual.id,
            usuario_nome: usuarioAtual.nome,
            usuario_perfil: usuarioAtual.perfil,
            acao: 'ATENDIDO_PELO_ACERVO_COPE',
            recurso_tipo: 'PEDIDO',
            recurso_id: pedido.id,
            resultado: 'SUCESSO',
            detalhes,
            sha256_mock: checksum,
          }
        ).estado;
      });

      if (erroNegocio) {
        return { ok: false, erro: erroNegocio };
      }

      setEstado(res.estado);
      mostrarToast({
        tipo: 'sucesso',
        titulo: `Pedido ${codigoPedido} atendido pelo acervo`,
        mensagem: desbloqueouRestrita
          ? `Cena RESTRITA ${stacIdVinculado} vinculada, liberada ao solicitante e concluída como ENTREGUE.`
          : `Cena ${stacIdVinculado} vinculada ao pedido e concluída como ENTREGUE.`,
      });
      return { ok: true };
    },
    [usuarioAtual, registrarNegacaoPermissao, mostrarToast]
  );

  const handleAprovarLiberacaoPedido = useCallback(
    (pedidoId: string, observacao?: string): RetornoOperacaoUI => {
      if (MODO_API) {
        return (async () => {
          try {
            await aprovarLiberacaoFilaCopeApi(pedidoId, {
              observacao: observacao?.trim() || undefined,
            });
            await Promise.all([
              carregarFilaCopeApi(),
              carregarPedidosApi(),
              obterUsuarioMeApi(undefined, false).then(setUsuarioMeApi).catch(() => undefined),
              podeAcessarConsoleAdmin ? carregarDadosAdminApi() : Promise.resolve(),
            ]);
            setSyncCatalogoTick((t) => t + 1);
            mostrarToast({
              tipo: 'sucesso',
              titulo: 'Liberação de acesso aprovada',
              mensagem: 'Cena RESTRITA autorizada ao solicitante e concluída como ENTREGUE.',
            });
            return { ok: true };
          } catch (erro) {
            return { ok: false, erro: formatarMensagemErroApi(erro) };
          }
        })();
      }
      const decisao = podeExecutarAcao(usuarioAtual, 'APROVAR_LIBERACAO_ACESSO');
      if (!decisao.permitido || !usuarioAtual) {
        registrarNegacaoPermissao({
          ator: usuarioAtual,
          acaoLog: 'LIBERACAO_ACESSO_NEGADA',
          recursoTipo: 'PEDIDO',
          recursoId: pedidoId,
          decisao,
          tituloToast: 'Aprovação de liberação negada',
        });
        return { ok: false, erro: decisao.motivo };
      }

      let erroNegocio: string | null = null;
      let codigoPedido = '';
      let stacIdLiberado = '';
      let nomeSolicitante = '';

      const res = storageRepository.atualizarEstado((atual) => {
        const idxPedido = atual.pedidos.findIndex((p) => p.id === pedidoId);
        if (idxPedido === -1) {
          erroNegocio = 'Pedido não encontrado.';
          return atual;
        }
        const pedido = atual.pedidos[idxPedido];
        if (pedido.modalidade !== 'LIBERACAO_ACESSO') {
          erroNegocio = 'Este pedido não é da modalidade LIBERACAO_ACESSO.';
          return atual;
        }
        if (pedidoEstaFinalizado(pedido)) {
          erroNegocio = 'Este pedido de liberação já foi finalizado.';
          return atual;
        }

        const cena = pedido.cena_referencia_id
          ? atual.cenas.find((c) => c.id === pedido.cena_referencia_id)
          : undefined;
        if (!cena) {
          erroNegocio = 'Cena RESTRITA referenciada não foi encontrada no acervo.';
          return atual;
        }

        const solicitante = atual.usuarios.find((u) => u.id === pedido.solicitante_id);
        if (!solicitante) {
          erroNegocio = 'Solicitante do pedido não encontrado.';
          return atual;
        }

        const agoraIso = new Date().toISOString();
        codigoPedido = pedido.codigo;
        stacIdLiberado = cena.stac_id;
        nomeSolicitante = solicitante.nome;
        const obsLimpa = observacao?.trim();

        const usuariosAtualizados = atual.usuarios.map((u) => {
          if (u.id !== solicitante.id) return u;
          if (u.cenas_restritas_autorizadas_ids.includes(cena.id)) return u;
          return {
            ...u,
            cenas_restritas_autorizadas_ids: [
              ...u.cenas_restritas_autorizadas_ids,
              cena.id,
            ],
          };
        });

        const checksum = cena.assets.visual['file:checksum'] || cena.sha256_mock;
        const detalhes = `Liberação de acesso aprovada para o pedido ${pedido.codigo} (${pedido.id}): cena RESTRITA ${cena.stac_id} (${cena.id}) desbloqueada para ${solicitante.nome} (${solicitante.id}). Ator: ${usuarioAtual.nome} (${usuarioAtual.id} · ${usuarioAtual.perfil}).${
          obsLimpa ? ` Despacho: ${obsLimpa}` : ''
        }`;

        const pedidoAtualizado: PedidoImageamento = {
          ...pedido,
          status: 'ENTREGUE',
          stapi_order_status: mapearParaStapiStatus('ENTREGUE'),
          liberacao_acesso_aprovada: true,
          cenas_vinculadas_ids: Array.from(
            new Set([cena.id, ...pedido.cenas_vinculadas_ids])
          ),
          atualizado_em: agoraIso,
          historico: [
            ...pedido.historico,
            {
              id: gerarId('ev'),
              timestamp: agoraIso,
              ator_id: usuarioAtual.id,
              ator_nome: usuarioAtual.nome,
              ator_perfil: usuarioAtual.perfil,
              acao: 'LIBERACAO_ACESSO_APROVADA',
              detalhes,
              status_anterior: pedido.status,
              status_novo: 'ENTREGUE',
            },
          ],
        };

        const pedidosAtualizados = [...atual.pedidos];
        pedidosAtualizados[idxPedido] = pedidoAtualizado;

        return anexarLog(
          {
            ...atual,
            usuarios: usuariosAtualizados,
            pedidos: pedidosAtualizados,
          },
          {
            usuario_id: usuarioAtual.id,
            usuario_nome: usuarioAtual.nome,
            usuario_perfil: usuarioAtual.perfil,
            acao: 'LIBERACAO_ACESSO_APROVADA',
            recurso_tipo: 'CENA',
            recurso_id: cena.id,
            resultado: 'SUCESSO',
            detalhes,
            sha256_mock: checksum,
          }
        ).estado;
      });

      if (erroNegocio) {
        return { ok: false, erro: erroNegocio };
      }

      setEstado(res.estado);
      mostrarToast({
        tipo: 'sucesso',
        titulo: `Cena RESTRITA desbloqueada (${codigoPedido})`,
        mensagem: `${stacIdLiberado} foi liberada para ${nomeSolicitante} e o pedido foi concluído como ENTREGUE.`,
      });
      return { ok: true };
    },
    [usuarioAtual, registrarNegacaoPermissao, mostrarToast]
  );

  const handleRejeitarPedido = useCallback(
    (pedidoId: string, motivo: string): RetornoOperacaoUI => {
      if (MODO_API) {
        return (async () => {
          try {
            await rejeitarPedidoFilaCopeApi(pedidoId, {
              motivo: motivo.trim(),
            });
            await Promise.all([carregarFilaCopeApi(), carregarPedidosApi()]);
            mostrarToast({
              tipo: 'info',
              titulo: 'Pedido rejeitado',
              mensagem: 'Status STAPI encerrado como rejected com motivo registrado.',
            });
            return { ok: true };
          } catch (erro) {
            return { ok: false, erro: formatarMensagemErroApi(erro) };
          }
        })();
      }
      const decisao = podeExecutarAcao(usuarioAtual, 'GERENCIAR_PEDIDOS');
      if (!decisao.permitido || !usuarioAtual) {
        registrarNegacaoPermissao({
          ator: usuarioAtual,
          acaoLog: 'REJEICAO_PEDIDO_NEGADA',
          recursoTipo: 'PEDIDO',
          recursoId: pedidoId,
          decisao,
          tituloToast: 'Rejeição não autorizada',
        });
        return { ok: false, erro: decisao.motivo };
      }

      const motivoLimpo = motivo.trim();
      if (motivoLimpo.length < 10) {
        return {
          ok: false,
          erro: 'Informe o motivo obrigatório da rejeição (mínimo de 10 caracteres).',
        };
      }

      let erroNegocio: string | null = null;
      let codigoPedido = '';

      const res = storageRepository.atualizarEstado((atual) => {
        const idx = atual.pedidos.findIndex((p) => p.id === pedidoId);
        if (idx === -1) {
          erroNegocio = 'Pedido não encontrado.';
          return atual;
        }
        const pedido = atual.pedidos[idx];
        if (pedidoEstaFinalizado(pedido)) {
          erroNegocio = 'Pedidos já finalizados não podem ser rejeitados.';
          return atual;
        }

        const cenaRef = pedido.cena_referencia_id
          ? atual.cenas.find((c) => c.id === pedido.cena_referencia_id)
          : undefined;
        const agoraIso = new Date().toISOString();
        codigoPedido = pedido.codigo;

        const detalhes = `Pedido ${pedido.codigo} (${pedido.id})${
          cenaRef ? ` [ref. cena ${cenaRef.stac_id} (${cenaRef.id})]` : ''
        } rejeitado por ${usuarioAtual.nome} (${usuarioAtual.id} · ${usuarioAtual.perfil}). Status anterior: ${pedido.status}. Motivo: ${motivoLimpo}`;

        const atualizado: PedidoImageamento = {
          ...pedido,
          status: 'REJEITADO',
          stapi_order_status: mapearParaStapiStatus('REJEITADO'),
          liberacao_acesso_aprovada:
            pedido.modalidade === 'LIBERACAO_ACESSO'
              ? false
              : pedido.liberacao_acesso_aprovada,
          atualizado_em: agoraIso,
          historico: [
            ...pedido.historico,
            {
              id: gerarId('ev'),
              timestamp: agoraIso,
              ator_id: usuarioAtual.id,
              ator_nome: usuarioAtual.nome,
              ator_perfil: usuarioAtual.perfil,
              acao: 'PEDIDO_REJEITADO',
              detalhes,
              status_anterior: pedido.status,
              status_novo: 'REJEITADO',
            },
          ],
        };

        const pedidosAtualizados = [...atual.pedidos];
        pedidosAtualizados[idx] = atualizado;

        return anexarLog(
          { ...atual, pedidos: pedidosAtualizados },
          {
            usuario_id: usuarioAtual.id,
            usuario_nome: usuarioAtual.nome,
            usuario_perfil: usuarioAtual.perfil,
            acao: 'PEDIDO_REJEITADO',
            recurso_tipo: 'PEDIDO',
            recurso_id: pedido.id,
            resultado: 'SUCESSO',
            detalhes,
          }
        ).estado;
      });

      if (erroNegocio) {
        return { ok: false, erro: erroNegocio };
      }

      setEstado(res.estado);
      mostrarToast({
        tipo: 'info',
        titulo: `Pedido ${codigoPedido} rejeitado`,
        mensagem: 'Status STAPI encerrado como rejected com motivo registrado na auditoria.',
      });
      return { ok: true };
    },
    [usuarioAtual, registrarNegacaoPermissao, mostrarToast]
  );

  const handleIngerirCenaPedido = useCallback(
    (
      pedidoId: string,
      dados: DadosIngestaoSimulada
    ): RetornoOperacaoUI => {
      if (MODO_API) {
        return (async () => {
          try {
            const out = await concluirIngestaoFilaCopeApi(pedidoId, {
              stac_id: dados.stacId.trim().toUpperCase(),
              classificacao: dados.classificacao,
              origem_restricao:
                dados.classificacao === 'RESTRITA'
                  ? dados.origemRestricao || 'CONTROLE_OPERACIONAL_COPE'
                  : null,
              data_aquisicao: new Date().toISOString(),
              autorizar_solicitante_automaticamente: dados.autorizarSolicitante,
              metadados_stac: {
                title: dados.titulo.trim(),
                'cope:regiao': dados.regiaoLabel.trim(),
                ...(dados.nuvensPct !== null
                  ? { 'eo:cloud_cover': dados.nuvensPct }
                  : {}),
              },
              observacao: dados.observacao?.trim() || undefined,
            });
            await Promise.all([
              carregarFilaCopeApi(),
              carregarPedidosApi(),
              obterUsuarioMeApi(undefined, false).then(setUsuarioMeApi).catch(() => undefined),
              podeAcessarConsoleAdmin ? carregarDadosAdminApi() : Promise.resolve(),
            ]);
            setSyncCatalogoTick((t) => t + 1);
            mostrarToast({
              tipo: 'sucesso',
              titulo: `Cena ${out.cena_catalogada.stac_id} catalogada`,
              mensagem: `Ingestão concluída (${out.cena_catalogada.classificacao}) e pedido entregue.`,
            });
            return { ok: true };
          } catch (erro) {
            return { ok: false, erro: formatarMensagemErroApi(erro) };
          }
        })();
      }
      const decisao = podeExecutarAcao(usuarioAtual, 'GERENCIAR_PEDIDOS');
      if (!decisao.permitido || !usuarioAtual) {
        registrarNegacaoPermissao({
          ator: usuarioAtual,
          acaoLog: 'INGESTAO_CENA_NEGADA',
          recursoTipo: 'PEDIDO',
          recursoId: pedidoId,
          decisao,
          tituloToast: 'Ingestão simulada não autorizada',
        });
        return { ok: false, erro: decisao.motivo };
      }

      let erroNegocio: string | null = null;
      let codigoPedido = '';
      let stacIdCriado = '';
      let classificacaoCriada: ClassificacaoCena = 'ABERTA';

      const res = storageRepository.atualizarEstado((atual) => {
        const idxPedido = atual.pedidos.findIndex((p) => p.id === pedidoId);
        if (idxPedido === -1) {
          erroNegocio = 'Pedido não encontrado.';
          return atual;
        }
        const pedido = atual.pedidos[idxPedido];
        if (pedido.modalidade !== 'NOVA_COLETA' || pedido.status !== 'EM_COLETA') {
          erroNegocio =
            'A ingestão simulada exige pedido NOVA_COLETA no status EM_COLETA.';
          return atual;
        }

        const sistema = atual.sistemas.find((s) => s.id === dados.sistemaId && s.ativo);
        if (!sistema) {
          erroNegocio = 'Sistema espacial de atendimento não está ativo.';
          return atual;
        }

        const stacIdLimpo = dados.stacId.trim().toUpperCase();
        if (atual.cenas.some((c) => c.stac_id.toUpperCase() === stacIdLimpo)) {
          erroNegocio = `Já existe cena catalogada com stac_id ${stacIdLimpo}.`;
          return atual;
        }

        const agoraIso = new Date().toISOString();
        const novaCena = construirCenaIngeridaSimulada({
          id: gerarIdCenaDeterministico(atual.cenas),
          pedido,
          sistema,
          stacId: stacIdLimpo,
          titulo: dados.titulo,
          regiaoLabel: dados.regiaoLabel,
          classificacao: dados.classificacao,
          nuvensPct: dados.nuvensPct,
          tamanhoMb: dados.tamanhoMb,
          dataAquisicaoIso: agoraIso,
        });

        codigoPedido = pedido.codigo;
        stacIdCriado = novaCena.stac_id;
        classificacaoCriada = novaCena.classificacao;

        let usuariosAtualizados = atual.usuarios;
        let autorizouSolicitante = false;
        if (novaCena.classificacao === 'RESTRITA' && dados.autorizarSolicitante) {
          autorizouSolicitante = true;
          usuariosAtualizados = atual.usuarios.map((u) => {
            if (u.id !== pedido.solicitante_id) return u;
            if (u.cenas_restritas_autorizadas_ids.includes(novaCena.id)) return u;
            return {
              ...u,
              cenas_restritas_autorizadas_ids: [
                ...u.cenas_restritas_autorizadas_ids,
                novaCena.id,
              ],
            };
          });
        }

        const obsLimpa = dados.observacao?.trim();
        const detalhes = `Cena STAC ${novaCena.stac_id} (${novaCena.id}) catalogada via ingestão simulada para o pedido ${pedido.codigo} (${pedido.id}). Sistema: ${sistema.sigla} (${sistema.tipo_sensor}) · Classificação inicial: ${novaCena.classificacao}${
          autorizouSolicitante ? ' (acesso pontual concedido ao solicitante)' : ''
        }. Ator: ${usuarioAtual.nome} (${usuarioAtual.id} · ${usuarioAtual.perfil}).${
          obsLimpa ? ` Observação: ${obsLimpa}` : ''
        }`;

        const pedidoAtualizado: PedidoImageamento = {
          ...pedido,
          status: 'ENTREGUE',
          stapi_order_status: mapearParaStapiStatus('ENTREGUE'),
          sistema_preferencial_id: sistema.id,
          tipo_sensor: sistema.tipo_sensor,
          cena_referencia_id: novaCena.id,
          cenas_vinculadas_ids: [novaCena.id, ...pedido.cenas_vinculadas_ids],
          liberacao_acesso_aprovada: autorizouSolicitante
            ? true
            : pedido.liberacao_acesso_aprovada,
          atualizado_em: agoraIso,
          historico: [
            ...pedido.historico,
            {
              id: gerarId('ev'),
              timestamp: agoraIso,
              ator_id: usuarioAtual.id,
              ator_nome: usuarioAtual.nome,
              ator_perfil: usuarioAtual.perfil,
              acao: 'INGESTAO_SIMULADA_CATALOGADA',
              detalhes,
              status_anterior: 'EM_COLETA',
              status_novo: 'ENTREGUE',
            },
          ],
        };

        const pedidosAtualizados = [...atual.pedidos];
        pedidosAtualizados[idxPedido] = pedidoAtualizado;

        return anexarLog(
          {
            ...atual,
            usuarios: usuariosAtualizados,
            cenas: [novaCena, ...atual.cenas],
            pedidos: pedidosAtualizados,
          },
          {
            usuario_id: usuarioAtual.id,
            usuario_nome: usuarioAtual.nome,
            usuario_perfil: usuarioAtual.perfil,
            acao: 'INGESTAO_CENA_STAC',
            recurso_tipo: 'CENA',
            recurso_id: novaCena.id,
            resultado: 'SUCESSO',
            detalhes,
            sha256_mock: novaCena.sha256_mock,
          }
        ).estado;
      });

      if (erroNegocio) {
        return { ok: false, erro: erroNegocio };
      }

      setEstado(res.estado);
      mostrarToast({
        tipo: 'sucesso',
        titulo: `Cena ${stacIdCriado} catalogada (${codigoPedido})`,
        mensagem: `Ingestão concluída (${classificacaoCriada}), SHA-256 registrado e pedido entregue ao solicitante.`,
      });
      return { ok: true };
    },
    [usuarioAtual, registrarNegacaoPermissao, mostrarToast]
  );

  const handleAlterarClassificacaoCena = useCallback(
    (
      cenaId: string,
      novaClassificacao: ClassificacaoCena,
      motivo: string
    ): RetornoOperacaoUI => {
      if (MODO_API) {
        return (async () => {
          try {
            const resApi = await reclassificarCenaAdminApi(cenaId, {
              nova_classificacao: novaClassificacao,
              origem_restricao:
                novaClassificacao === 'RESTRITA'
                  ? 'RECLASSIFICACAO_ADMIN'
                  : null,
              motivo: motivo.trim(),
            });
            await Promise.all([
              carregarDadosAdminApi(),
              podeAcessarFilaCope ? carregarFilaCopeApi() : Promise.resolve(),
              carregarPedidosApi(),
            ]);
            setSyncCatalogoTick((t) => t + 1);
            mostrarToast({
              tipo: 'info',
              titulo: `Classificação alterada (${resApi.stac_id})`,
              mensagem: `${resApi.classificacao_anterior} → ${resApi.classificacao_nova} · Alerta ETIR: ${resApi.alerta_codigo_incidente}.`,
            });
            return { ok: true };
          } catch (erro) {
            const msg = formatarMensagemErroApi(erro);
            mostrarToast({
              tipo: 'erro',
              titulo: 'Falha ao reclassificar cena',
              mensagem: msg,
            });
            return { ok: false, erro: msg };
          }
        })();
      }
      const cenaAlvo = cenasOriginaisPorId.get(cenaId);
      const decisao = podeExecutarAcao(usuarioAtual, 'ALTERAR_CLASSIFICACAO_CENA', {
        cena: cenaAlvo,
      });

      if (!decisao.permitido || !usuarioAtual) {
        registrarNegacaoPermissao({
          ator: usuarioAtual,
          acaoLog: 'ALTERACAO_CLASSIFICACAO_NEGADA',
          recursoTipo: 'CENA',
          recursoId: cenaId,
          decisao,
          severidadeAlerta: 'ALTA',
          tituloToast: 'Alteração de classificação bloqueada',
        });
        return { ok: false, erro: decisao.motivo };
      }

      const motivoLimpo = motivo.trim();
      if (motivoLimpo.length < 10) {
        return {
          ok: false,
          erro: 'Informe o motivo obrigatório da reclassificação (mínimo de 10 caracteres).',
        };
      }

      let erroNegocio: string | null = null;
      let stacIdAtualizado = '';
      let transicaoLabel = '';

      const res = storageRepository.atualizarEstado((atual) => {
        const idxCena = atual.cenas.findIndex((c) => c.id === cenaId);
        if (idxCena === -1) {
          erroNegocio = 'Cena não encontrada no acervo.';
          return atual;
        }
        const cena = atual.cenas[idxCena];
        if (cena.classificacao === novaClassificacao) {
          erroNegocio = `A cena já está classificada como ${novaClassificacao}.`;
          return atual;
        }

        const agoraIso = new Date().toISOString();
        const classificacaoAnterior = cena.classificacao;
        stacIdAtualizado = cena.stac_id;
        transicaoLabel = `${classificacaoAnterior} → ${novaClassificacao}`;
        const checksum = cena.assets.visual['file:checksum'] || cena.sha256_mock;

        const cenaAtualizada: CenaSTAC = {
          ...cena,
          classificacao: novaClassificacao,
          properties: {
            ...cena.properties,
            'cope:classificacao': novaClassificacao,
          },
        };

        const cenasAtualizadas = [...atual.cenas];
        cenasAtualizadas[idxCena] = cenaAtualizada;

        const protocolosVinculados: string[] = [];
        const pedidosAtualizados = atual.pedidos.map((pedido) => {
          const vinculada =
            pedido.cena_referencia_id === cena.id ||
            pedido.cenas_vinculadas_ids.includes(cena.id);
          if (!vinculada) return pedido;

          protocolosVinculados.push(pedido.codigo);
          return {
            ...pedido,
            atualizado_em: agoraIso,
            historico: [
              ...pedido.historico,
              {
                id: gerarId('ev'),
                timestamp: agoraIso,
                ator_id: usuarioAtual.id,
                ator_nome: usuarioAtual.nome,
                ator_perfil: usuarioAtual.perfil,
                acao: 'CLASSIFICACAO_CENA_ALTERADA',
                detalhes: `Cena ${cena.stac_id} (${cena.id}) reclassificada ${transicaoLabel} por ${usuarioAtual.nome} (${usuarioAtual.id} · ${usuarioAtual.perfil}). Pedido vinculado: ${pedido.codigo} (${pedido.id}). Motivo: ${motivoLimpo}`,
                status_anterior: pedido.status,
                status_novo: pedido.status,
              },
            ],
          };
        });

        const textoVinculos =
          protocolosVinculados.length > 0
            ? ` Pedidos vinculados: ${protocolosVinculados.join(', ')}.`
            : '';

        const detalhesLog = `Reclassificação da cena ${cena.stac_id} (${cena.id}): ${transicaoLabel}. Ator: ${usuarioAtual.nome} (${usuarioAtual.id} · ${usuarioAtual.perfil}).${textoVinculos} Motivo: ${motivoLimpo}`;

        const { estado: comLog, log } = anexarLog(
          {
            ...atual,
            cenas: cenasAtualizadas,
            pedidos: pedidosAtualizados,
          },
          {
            usuario_id: usuarioAtual.id,
            usuario_nome: usuarioAtual.nome,
            usuario_perfil: usuarioAtual.perfil,
            acao: 'ALTERACAO_CLASSIFICACAO_CENA',
            recurso_tipo: 'CENA',
            recurso_id: cena.id,
            resultado: 'SUCESSO',
            detalhes: detalhesLog,
            sha256_mock: checksum,
          }
        );

        return anexarAlerta(comLog, {
          tipo: 'TROCA_CLASSIFICACAO',
          severidade: 'ALTA',
          ator_id: usuarioAtual.id,
          ator_nome: usuarioAtual.nome,
          recurso_id: cena.id,
          resumo: `Troca de classificação em ${cena.stac_id} (${cena.id}): ${transicaoLabel} por ${usuarioAtual.nome}. Motivo: ${motivoLimpo}`,
          log_ids_relacionados: [log.id],
        }).estado;
      });

      if (erroNegocio) {
        return { ok: false, erro: erroNegocio };
      }

      setEstado(res.estado);
      mostrarToast({
        tipo: 'info',
        titulo: `Classificação alterada (${stacIdAtualizado})`,
        mensagem: `Transição ${transicaoLabel} aplicada com log e alerta ETIR (TROCA_CLASSIFICACAO) registrados.`,
      });
      return { ok: true };
    },
    [cenasOriginaisPorId, usuarioAtual, registrarNegacaoPermissao, mostrarToast]
  );

  const handleSalvarUsuarioAdmin = useCallback(
    (
      dados: DadosFormularioUsuarioAdmin,
      usuarioEditandoId?: string
    ): RetornoOperacaoUI => {
      if (MODO_API) {
        return (async () => {
          try {
            if (!usuarioEditandoId) {
              await criarUsuarioAdminApi({
                email: dados.email.trim().toLowerCase(),
                nome: dados.nome.trim(),
                organizacao: dados.orgao.trim(),
                perfil: dados.perfil,
                status_conta: dados.status_conta,
                escopo_descoberta_restrita: dados.escopo_descoberta_restrita,
                cenas_restritas_autorizadas_ids: Array.from(
                  new Set(dados.cenas_restritas_autorizadas_ids)
                ),
              });
            } else {
              const anterior = usuariosAdminApi.find(
                (u) => u.id === usuarioEditandoId
              );
              await atualizarUsuarioAdminApi(usuarioEditandoId, {
                nome: dados.nome.trim(),
                organizacao: dados.orgao.trim(),
                perfil: dados.perfil,
                escopo_descoberta_restrita: dados.escopo_descoberta_restrita,
                cenas_restritas_autorizadas_ids: Array.from(
                  new Set(dados.cenas_restritas_autorizadas_ids)
                ),
              });
              if (anterior && anterior.status_conta !== dados.status_conta) {
                await alterarStatusUsuarioAdminApi(usuarioEditandoId, {
                  novo_status: dados.status_conta,
                  motivo: `Status atualizado via edição de usuário no Console ADMIN (${anterior.status_conta} → ${dados.status_conta}).`,
                });
              }
            }
            await Promise.all([
              carregarDadosAdminApi(),
              listarUsuariosDevApi().then(setUsuariosDevApi).catch(() => undefined),
            ]);
            mostrarToast({
              tipo: 'sucesso',
              titulo: usuarioEditandoId ? 'Usuário atualizado' : 'Usuário criado',
              mensagem: `Registro de "${dados.nome.trim()}" salvo no servidor.`,
            });
            return { ok: true };
          } catch (erro) {
            return { ok: false, erro: formatarMensagemErroApi(erro) };
          }
        })();
      }
      const decisao = podeExecutarAcao(usuarioAtual, 'GERENCIAR_CONTAS');
      if (!decisao.permitido || !usuarioAtual) {
        registrarNegacaoPermissao({
          ator: usuarioAtual,
          acaoLog: 'GESTAO_CONTA_NEGADA',
          recursoTipo: 'CONTA',
          recursoId: usuarioEditandoId ?? 'nova-conta',
          decisao,
          tituloToast: 'Gestão de contas não autorizada',
        });
        return { ok: false, erro: decisao.motivo };
      }

      const nomeLimpo = dados.nome.trim();
      const emailLimpo = dados.email.trim().toLowerCase();
      const orgaoLimpo = dados.orgao.trim();

      if (nomeLimpo.length < 3) {
        return { ok: false, erro: 'Informe o nome completo (mínimo de 3 caracteres).' };
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailLimpo)) {
        return { ok: false, erro: 'Informe um e-mail institucional válido.' };
      }
      if (orgaoLimpo.length < 2) {
        return { ok: false, erro: 'Informe o órgão ou unidade do usuário.' };
      }
      if (!Number.isFinite(Date.parse(dados.ultimo_acesso_em))) {
        return { ok: false, erro: 'Data de último acesso inválida.' };
      }

      let erroNegocio: string | null = null;
      let gerouBloqueio = false;
      const cenasAutorizadasUnicas = Array.from(
        new Set(dados.cenas_restritas_autorizadas_ids)
      );

      const res = storageRepository.atualizarEstado((atual) => {
        const emailDuplicado = atual.usuarios.some(
          (u) =>
            u.email.toLowerCase() === emailLimpo && u.id !== usuarioEditandoId
        );
        if (emailDuplicado) {
          erroNegocio = `Já existe uma conta cadastrada com o e-mail ${emailLimpo}.`;
          return atual;
        }

        const agoraIso = new Date().toISOString();

        if (!usuarioEditandoId) {
          const novoUsuario: Usuario = {
            id: gerarId('usr'),
            nome: nomeLimpo,
            email: emailLimpo,
            orgao: orgaoLimpo,
            perfil: dados.perfil,
            status_conta: dados.status_conta,
            escopo_descoberta_restrita: dados.escopo_descoberta_restrita,
            cenas_restritas_autorizadas_ids: cenasAutorizadasUnicas,
            ultimo_acesso_em: dados.ultimo_acesso_em,
            criado_em: agoraIso,
          };

          const comUsuario: EstadoAplicacao = {
            ...atual,
            usuarios: [novoUsuario, ...atual.usuarios],
          };

          const { estado: comLog, log } = anexarLog(comUsuario, {
            usuario_id: usuarioAtual.id,
            usuario_nome: usuarioAtual.nome,
            usuario_perfil: usuarioAtual.perfil,
            acao: 'USUARIO_CRIADO',
            recurso_tipo: 'CONTA',
            recurso_id: novoUsuario.id,
            resultado: 'SUCESSO',
            detalhes: `Conta criada: ${novoUsuario.nome} (${novoUsuario.email}) · Perfil: ${novoUsuario.perfil} · Status: ${novoUsuario.status_conta} · Escopo: ${novoUsuario.escopo_descoberta_restrita}.`,
          });

          if (novoUsuario.status_conta === 'BLOQUEADA') {
            gerouBloqueio = true;
            return anexarAlerta(comLog, {
              tipo: 'BLOQUEIO_CONTA',
              severidade: 'ALTA',
              ator_id: usuarioAtual.id,
              ator_nome: usuarioAtual.nome,
              recurso_id: novoUsuario.id,
              resumo: `Conta ${novoUsuario.nome} (${novoUsuario.id}) criada diretamente com status BLOQUEADA por ${usuarioAtual.nome}.`,
              log_ids_relacionados: [log.id],
            }).estado;
          }

          return comLog;
        }

        const idx = atual.usuarios.findIndex((u) => u.id === usuarioEditandoId);
        if (idx === -1) {
          erroNegocio = 'Usuário não encontrado para edição.';
          return atual;
        }
        const anterior = atual.usuarios[idx];

        if (
          anterior.id === usuarioAtual.id &&
          (dados.status_conta !== 'ATIVA' || dados.perfil !== 'ADMIN')
        ) {
          erroNegocio =
            'Por segurança operacional, não é permitido bloquear, inativar ou rebaixar a própria sessão ADMIN ativa.';
          return atual;
        }

        const estavaAdminAtivo =
          anterior.perfil === 'ADMIN' && anterior.status_conta === 'ATIVA';
        const continuaraAdminAtivo =
          dados.perfil === 'ADMIN' && dados.status_conta === 'ATIVA';

        if (estavaAdminAtivo && !continuaraAdminAtivo) {
          const adminsRestantes = atual.usuarios.filter(
            (u) =>
              u.id !== anterior.id &&
              u.perfil === 'ADMIN' &&
              u.status_conta === 'ATIVA'
          ).length;
          if (adminsRestantes < 1) {
            erroNegocio =
              'Operação bloqueada: é necessário manter pelo menos 1 conta ADMIN ativa.';
            return atual;
          }
        }

        const atualizado: Usuario = {
          ...anterior,
          nome: nomeLimpo,
          email: emailLimpo,
          orgao: orgaoLimpo,
          perfil: dados.perfil,
          status_conta: dados.status_conta,
          escopo_descoberta_restrita: dados.escopo_descoberta_restrita,
          ultimo_acesso_em: dados.ultimo_acesso_em,
          cenas_restritas_autorizadas_ids: cenasAutorizadasUnicas,
        };

        const usuariosAtualizados = [...atual.usuarios];
        usuariosAtualizados[idx] = atualizado;

        const { estado: comLog, log } = anexarLog(
          { ...atual, usuarios: usuariosAtualizados },
          {
            usuario_id: usuarioAtual.id,
            usuario_nome: usuarioAtual.nome,
            usuario_perfil: usuarioAtual.perfil,
            acao: 'USUARIO_ATUALIZADO',
            recurso_tipo: 'CONTA',
            recurso_id: atualizado.id,
            resultado: 'SUCESSO',
            detalhes: `Conta atualizada: ${atualizado.nome} (${atualizado.id}). Perfil: ${anterior.perfil} → ${atualizado.perfil} · Status: ${anterior.status_conta} → ${atualizado.status_conta} · Escopo: ${atualizado.escopo_descoberta_restrita} · Cenas liberadas: ${atualizado.cenas_restritas_autorizadas_ids.length}.`,
          }
        );

        if (
          anterior.status_conta !== 'BLOQUEADA' &&
          atualizado.status_conta === 'BLOQUEADA'
        ) {
          gerouBloqueio = true;
          return anexarAlerta(comLog, {
            tipo: 'BLOQUEIO_CONTA',
            severidade: 'ALTA',
            ator_id: usuarioAtual.id,
            ator_nome: usuarioAtual.nome,
            recurso_id: atualizado.id,
            resumo: `Conta ${atualizado.nome} (${atualizado.id}) alterada para BLOQUEADA por ${usuarioAtual.nome}.`,
            log_ids_relacionados: [log.id],
          }).estado;
        }

        return comLog;
      });

      if (erroNegocio) {
        return { ok: false, erro: erroNegocio };
      }

      setEstado(res.estado);
      mostrarToast({
        tipo: gerouBloqueio ? 'info' : 'sucesso',
        titulo: usuarioEditandoId ? 'Usuário atualizado' : 'Usuário criado',
        mensagem: gerouBloqueio
          ? `Conta salva como BLOQUEADA com log e alerta ETIR (BLOQUEIO_CONTA) registrados.`
          : `Registro de "${nomeLimpo}" persistido no armazenamento local e auditado.`,
      });
      return { ok: true };
    },
    [usuarioAtual, registrarNegacaoPermissao, mostrarToast]
  );

  const handleBloquearContaImediato = useCallback(
    (usuarioAlvoId: string): RetornoOperacaoUI => {
      if (MODO_API) {
        return (async () => {
          try {
            await alterarStatusUsuarioAdminApi(usuarioAlvoId, {
              novo_status: 'BLOQUEADA',
              motivo: 'Bloqueio imediato executado no Console ADMIN.',
            });
            await Promise.all([
              carregarDadosAdminApi(),
              listarUsuariosDevApi().then(setUsuariosDevApi).catch(() => undefined),
            ]);
            mostrarToast({
              tipo: 'info',
              titulo: 'Conta bloqueada imediatamente',
              mensagem: 'Status alterado para BLOQUEADA e registrado na auditoria ETIR.',
            });
            return { ok: true };
          } catch (erro) {
            return { ok: false, erro: formatarMensagemErroApi(erro) };
          }
        })();
      }
      const decisao = podeExecutarAcao(usuarioAtual, 'GERENCIAR_CONTAS');
      if (!decisao.permitido || !usuarioAtual) {
        registrarNegacaoPermissao({
          ator: usuarioAtual,
          acaoLog: 'BLOQUEIO_CONTA_NEGADO',
          recursoTipo: 'CONTA',
          recursoId: usuarioAlvoId,
          decisao,
          tituloToast: 'Bloqueio de conta não autorizado',
        });
        return { ok: false, erro: decisao.motivo };
      }

      let erroNegocio: string | null = null;
      let nomeAlvo = '';

      const res = storageRepository.atualizarEstado((atual) => {
        const idx = atual.usuarios.findIndex((u) => u.id === usuarioAlvoId);
        if (idx === -1) {
          erroNegocio = 'Usuário não encontrado.';
          return atual;
        }
        const alvo = atual.usuarios[idx];
        if (alvo.id === usuarioAtual.id) {
          erroNegocio = 'Não é possível bloquear a própria sessão ativa.';
          return atual;
        }
        if (alvo.perfil === 'ADMIN' && alvo.status_conta === 'ATIVA') {
          const adminsRestantes = atual.usuarios.filter(
            (u) =>
              u.id !== alvo.id &&
              u.perfil === 'ADMIN' &&
              u.status_conta === 'ATIVA'
          ).length;
          if (adminsRestantes < 1) {
            erroNegocio =
              'Operação bloqueada: é necessário manter pelo menos 1 conta ADMIN ativa.';
            return atual;
          }
        }
        if (alvo.status_conta === 'BLOQUEADA') {
          erroNegocio = 'Esta conta já está bloqueada.';
          return atual;
        }

        nomeAlvo = alvo.nome;
        const usuariosAtualizados = [...atual.usuarios];
        usuariosAtualizados[idx] = { ...alvo, status_conta: 'BLOQUEADA' };

        const { estado: comLog, log } = anexarLog(
          { ...atual, usuarios: usuariosAtualizados },
          {
            usuario_id: usuarioAtual.id,
            usuario_nome: usuarioAtual.nome,
            usuario_perfil: usuarioAtual.perfil,
            acao: 'BLOQUEIO_IMEDIATO_CONTA',
            recurso_tipo: 'CONTA',
            recurso_id: alvo.id,
            resultado: 'SUCESSO',
            detalhes: `Bloqueio imediato aplicado em ${alvo.nome} (${alvo.id} · ${alvo.perfil}). Status anterior: ${alvo.status_conta}. Executado por ${usuarioAtual.nome}.`,
          }
        );

        return anexarAlerta(comLog, {
          tipo: 'BLOQUEIO_CONTA',
          severidade: 'ALTA',
          ator_id: usuarioAtual.id,
          ator_nome: usuarioAtual.nome,
          recurso_id: alvo.id,
          resumo: `Bloqueio imediato da conta ${alvo.nome} (${alvo.id}, antes ${alvo.status_conta}) executado por ${usuarioAtual.nome}.`,
          log_ids_relacionados: [log.id],
        }).estado;
      });

      if (erroNegocio) {
        return { ok: false, erro: erroNegocio };
      }

      setEstado(res.estado);
      mostrarToast({
        tipo: 'info',
        titulo: 'Conta bloqueada imediatamente',
        mensagem: `${nomeAlvo} foi bloqueada com log e alerta ETIR (BLOQUEIO_CONTA) registrados.`,
      });
      return { ok: true };
    },
    [usuarioAtual, registrarNegacaoPermissao, mostrarToast]
  );

  const handleInativarContaAdmin = useCallback(
    (usuarioAlvoId: string): RetornoOperacaoUI => {
      if (MODO_API) {
        return (async () => {
          try {
            await alterarStatusUsuarioAdminApi(usuarioAlvoId, {
              novo_status: 'INATIVA',
              motivo: 'Inativação administrativa executada no Console ADMIN.',
            });
            await Promise.all([
              carregarDadosAdminApi(),
              listarUsuariosDevApi().then(setUsuariosDevApi).catch(() => undefined),
            ]);
            mostrarToast({
              tipo: 'sucesso',
              titulo: 'Conta inativada',
              mensagem: 'Status alterado para INATIVA no servidor.',
            });
            return { ok: true };
          } catch (erro) {
            return { ok: false, erro: formatarMensagemErroApi(erro) };
          }
        })();
      }
      const decisao = podeExecutarAcao(usuarioAtual, 'GERENCIAR_CONTAS');
      if (!decisao.permitido || !usuarioAtual) {
        registrarNegacaoPermissao({
          ator: usuarioAtual,
          acaoLog: 'INATIVACAO_CONTA_NEGADA',
          recursoTipo: 'CONTA',
          recursoId: usuarioAlvoId,
          decisao,
          tituloToast: 'Inativação de conta não autorizada',
        });
        return { ok: false, erro: decisao.motivo };
      }

      let erroNegocio: string | null = null;
      let nomeAlvo = '';

      const res = storageRepository.atualizarEstado((atual) => {
        const idx = atual.usuarios.findIndex((u) => u.id === usuarioAlvoId);
        if (idx === -1) {
          erroNegocio = 'Usuário não encontrado.';
          return atual;
        }
        const alvo = atual.usuarios[idx];
        if (alvo.id === usuarioAtual.id) {
          erroNegocio = 'Não é possível inativar a própria sessão ativa.';
          return atual;
        }
        if (alvo.perfil === 'ADMIN' && alvo.status_conta === 'ATIVA') {
          const adminsRestantes = atual.usuarios.filter(
            (u) =>
              u.id !== alvo.id &&
              u.perfil === 'ADMIN' &&
              u.status_conta === 'ATIVA'
          ).length;
          if (adminsRestantes < 1) {
            erroNegocio =
              'Operação bloqueada: é necessário manter pelo menos 1 conta ADMIN ativa.';
            return atual;
          }
        }
        if (alvo.status_conta === 'INATIVA') {
          erroNegocio = 'Esta conta já está inativa.';
          return atual;
        }

        nomeAlvo = alvo.nome;
        const usuariosAtualizados = [...atual.usuarios];
        usuariosAtualizados[idx] = { ...alvo, status_conta: 'INATIVA' };

        return anexarLog(
          { ...atual, usuarios: usuariosAtualizados },
          {
            usuario_id: usuarioAtual.id,
            usuario_nome: usuarioAtual.nome,
            usuario_perfil: usuarioAtual.perfil,
            acao: 'INATIVACAO_CONTA',
            recurso_tipo: 'CONTA',
            recurso_id: alvo.id,
            resultado: 'SUCESSO',
            detalhes: `Conta ${alvo.nome} (${alvo.id} · ${alvo.perfil}) marcada como INATIVA por ${usuarioAtual.nome}. Status anterior: ${alvo.status_conta}.`,
          }
        ).estado;
      });

      if (erroNegocio) {
        return { ok: false, erro: erroNegocio };
      }

      setEstado(res.estado);
      mostrarToast({
        tipo: 'sucesso',
        titulo: 'Conta inativada',
        mensagem: `${nomeAlvo} foi marcada como INATIVA e auditada.`,
      });
      return { ok: true };
    },
    [usuarioAtual, registrarNegacaoPermissao, mostrarToast]
  );

  const handleReativarContaAuditada = useCallback(
    (
      usuarioAlvoId: string,
      justificativa: string
    ): RetornoOperacaoUI => {
      if (MODO_API) {
        return (async () => {
          try {
            await alterarStatusUsuarioAdminApi(usuarioAlvoId, {
              novo_status: 'ATIVA',
              motivo: justificativa.trim(),
            });
            await Promise.all([
              carregarDadosAdminApi(),
              listarUsuariosDevApi().then(setUsuariosDevApi).catch(() => undefined),
            ]);
            mostrarToast({
              tipo: 'sucesso',
              titulo: 'Conta reativada com auditoria',
              mensagem: 'Conta reativada no servidor.',
            });
            return { ok: true };
          } catch (erro) {
            return { ok: false, erro: formatarMensagemErroApi(erro) };
          }
        })();
      }
      const decisao = podeExecutarAcao(usuarioAtual, 'GERENCIAR_CONTAS');
      if (!decisao.permitido || !usuarioAtual) {
        registrarNegacaoPermissao({
          ator: usuarioAtual,
          acaoLog: 'REATIVACAO_CONTA_NEGADA',
          recursoTipo: 'CONTA',
          recursoId: usuarioAlvoId,
          decisao,
          tituloToast: 'Reativação não autorizada',
        });
        return { ok: false, erro: decisao.motivo };
      }

      const motivoLimpo = justificativa.trim();
      if (motivoLimpo.length < 10) {
        return {
          ok: false,
          erro: 'Informe a justificativa obrigatória para reativação auditada (mínimo de 10 caracteres).',
        };
      }

      let erroNegocio: string | null = null;
      let nomeAlvo = '';

      const res = storageRepository.atualizarEstado((atual) => {
        const idx = atual.usuarios.findIndex((u) => u.id === usuarioAlvoId);
        if (idx === -1) {
          erroNegocio = 'Usuário não encontrado.';
          return atual;
        }
        const alvo = atual.usuarios[idx];
        const agoraIso = new Date().toISOString();
        nomeAlvo = alvo.nome;

        const usuariosAtualizados = [...atual.usuarios];
        usuariosAtualizados[idx] = {
          ...alvo,
          status_conta: 'ATIVA',
          ultimo_acesso_em: agoraIso,
        };

        return anexarLog(
          { ...atual, usuarios: usuariosAtualizados },
          {
            usuario_id: usuarioAtual.id,
            usuario_nome: usuarioAtual.nome,
            usuario_perfil: usuarioAtual.perfil,
            acao: 'REATIVACAO_CONTA_AUDITADA',
            recurso_tipo: 'CONTA',
            recurso_id: alvo.id,
            resultado: 'SUCESSO',
            detalhes: `Conta ${alvo.nome} (${alvo.id}) reativada (status anterior: ${alvo.status_conta}) com renovação de ultimo_acesso_em por ${usuarioAtual.nome}. Justificativa: ${motivoLimpo}`,
          }
        ).estado;
      });

      if (erroNegocio) {
        return { ok: false, erro: erroNegocio };
      }

      setEstado(res.estado);
      mostrarToast({
        tipo: 'sucesso',
        titulo: 'Conta reativada com auditoria',
        mensagem: `${nomeAlvo} foi reativada e teve a data de último acesso renovada.`,
      });
      return { ok: true };
    },
    [usuarioAtual, registrarNegacaoPermissao, mostrarToast]
  );

  const handleRemoverUsuarioSeguro = useCallback(
    (usuarioAlvoId: string): RetornoOperacaoUI => {
      if (MODO_API) {
        return (async () => {
          try {
            await removerUsuarioAdminApi(usuarioAlvoId);
            await Promise.all([
              carregarDadosAdminApi(),
              listarUsuariosDevApi().then(setUsuariosDevApi).catch(() => undefined),
            ]);
            mostrarToast({
              tipo: 'info',
              titulo: 'Conta removida',
              mensagem: 'Usuário removido do servidor.',
            });
            return { ok: true };
          } catch (erro) {
            return { ok: false, erro: formatarMensagemErroApi(erro) };
          }
        })();
      }
      const decisao = podeExecutarAcao(usuarioAtual, 'GERENCIAR_CONTAS');
      if (!decisao.permitido || !usuarioAtual) {
        registrarNegacaoPermissao({
          ator: usuarioAtual,
          acaoLog: 'REMOCAO_CONTA_NEGADA',
          recursoTipo: 'CONTA',
          recursoId: usuarioAlvoId,
          decisao,
          tituloToast: 'Remoção de conta não autorizada',
        });
        return { ok: false, erro: decisao.motivo };
      }

      let erroNegocio: string | null = null;
      let nomeRemovido = '';

      const res = storageRepository.atualizarEstado((atual) => {
        const alvo = atual.usuarios.find((u) => u.id === usuarioAlvoId);
        if (!alvo) {
          erroNegocio = 'Usuário não encontrado.';
          return atual;
        }
        if (alvo.id === usuarioAtual.id) {
          erroNegocio = 'Não é possível remover a própria sessão ativa.';
          return atual;
        }
        if (alvo.perfil === 'ADMIN' && alvo.status_conta === 'ATIVA') {
          const adminsRestantes = atual.usuarios.filter(
            (u) =>
              u.id !== alvo.id &&
              u.perfil === 'ADMIN' &&
              u.status_conta === 'ATIVA'
          ).length;
          if (adminsRestantes < 1) {
            erroNegocio =
              'Operação bloqueada: é necessário manter pelo menos 1 conta ADMIN ativa.';
            return atual;
          }
        }

        const totalPedidos = atual.pedidos.filter(
          (p) => p.solicitante_id === alvo.id
        ).length;
        const totalEntregas = atual.entregas.filter(
          (e) => e.usuario_id === alvo.id
        ).length;
        if (totalPedidos > 0 || totalEntregas > 0) {
          erroNegocio = `Remoção segura bloqueada: a conta possui ${totalPedidos} pedido(s) e ${totalEntregas} entrega(s) vinculados. Utilize Bloquear ou Inativar.`;
          return atual;
        }

        nomeRemovido = alvo.nome;
        const usuariosAtualizados = atual.usuarios.filter(
          (u) => u.id !== alvo.id
        );

        return anexarLog(
          { ...atual, usuarios: usuariosAtualizados },
          {
            usuario_id: usuarioAtual.id,
            usuario_nome: usuarioAtual.nome,
            usuario_perfil: usuarioAtual.perfil,
            acao: 'USUARIO_REMOVIDO',
            recurso_tipo: 'CONTA',
            recurso_id: alvo.id,
            resultado: 'SUCESSO',
            detalhes: `Conta sem vínculos removida: ${alvo.nome} (${alvo.email} · ${alvo.perfil}).`,
          }
        ).estado;
      });

      if (erroNegocio) {
        return { ok: false, erro: erroNegocio };
      }

      setEstado(res.estado);
      mostrarToast({
        tipo: 'info',
        titulo: 'Conta removida',
        mensagem: `${nomeRemovido} foi removida e registrada na auditoria.`,
      });
      return { ok: true };
    },
    [usuarioAtual, registrarNegacaoPermissao, mostrarToast]
  );

  const handleSalvarSistemaEspacial = useCallback(
    (
      dados: DadosFormularioSistemaAdmin,
      sistemaEditandoId?: string
    ): RetornoOperacaoUI => {
      if (MODO_API) {
        return (async () => {
          try {
            const bandas = dados.banda_ou_espectro
              .split(/[,;/]+/)
              .map((s) => s.trim())
              .filter(Boolean);

            if (!sistemaEditandoId) {
              await criarSistemaAdminApi({
                codigo: dados.sigla.trim().toUpperCase(),
                nome: dados.nome.trim(),
                tipo_sensor: dados.tipo_sensor,
                operador: dados.operador.trim(),
                resolucao_espacial_m: dados.resolucao_m,
                polarizacoes_bandas_suportadas: bandas,
                ativo: dados.ativo,
              });
            } else {
              await atualizarSistemaAdminApi(sistemaEditandoId, {
                nome: dados.nome.trim(),
                tipo_sensor: dados.tipo_sensor,
                operador: dados.operador.trim(),
                resolucao_espacial_m: dados.resolucao_m,
                polarizacoes_bandas_suportadas: bandas,
                ativo: dados.ativo,
              });
            }
            await Promise.all([carregarSistemasApi(), carregarDadosAdminApi()]);
            setSyncCatalogoTick((t) => t + 1);
            mostrarToast({
              tipo: 'sucesso',
              titulo: sistemaEditandoId
                ? `Sistema ${dados.sigla.trim().toUpperCase()} atualizado`
                : `Sistema ${dados.sigla.trim().toUpperCase()} cadastrado`,
              mensagem: 'Catálogo, Novo Pedido e Fila COPE atualizados.',
            });
            return { ok: true };
          } catch (erro) {
            return { ok: false, erro: formatarMensagemErroApi(erro) };
          }
        })();
      }
      const decisao = podeExecutarAcao(usuarioAtual, 'GERENCIAR_SISTEMAS');
      if (!decisao.permitido || !usuarioAtual) {
        registrarNegacaoPermissao({
          ator: usuarioAtual,
          acaoLog: 'GESTAO_SISTEMA_NEGADA',
          recursoTipo: 'SISTEMA',
          recursoId: sistemaEditandoId ?? 'novo-sistema',
          decisao,
          tituloToast: 'Gestão de sistemas não autorizada',
        });
        return { ok: false, erro: decisao.motivo };
      }

      const nomeLimpo = dados.nome.trim();
      const siglaLimpa = dados.sigla.trim().toUpperCase();
      const operadorLimpo = dados.operador.trim();
      const bandaLimpa = dados.banda_ou_espectro.trim();

      if (nomeLimpo.length < 3) {
        return { ok: false, erro: 'Informe o nome do sistema (mínimo de 3 caracteres).' };
      }
      if (siglaLimpa.length < 2) {
        return { ok: false, erro: 'Informe uma sigla curta (mínimo de 2 caracteres).' };
      }
      if (operadorLimpo.length < 2) {
        return { ok: false, erro: 'Informe o operador ou fornecedor do sistema.' };
      }
      if (bandaLimpa.length < 2) {
        return { ok: false, erro: 'Informe a banda ou faixa espectral.' };
      }
      if (!Number.isFinite(dados.resolucao_m) || dados.resolucao_m <= 0) {
        return { ok: false, erro: 'A resolução espacial (GSD) deve ser maior que zero.' };
      }

      let erroNegocio: string | null = null;

      const res = storageRepository.atualizarEstado((atual) => {
        const siglaDuplicada = atual.sistemas.some(
          (s) =>
            s.sigla.toUpperCase() === siglaLimpa && s.id !== sistemaEditandoId
        );
        if (siglaDuplicada) {
          erroNegocio = `Já existe um sistema espacial cadastrado com a sigla ${siglaLimpa}.`;
          return atual;
        }

        const agoraIso = new Date().toISOString();

        if (!sistemaEditandoId) {
          const novoSistema: SistemaEspacial = {
            id: gerarId('sys'),
            nome: nomeLimpo,
            sigla: siglaLimpa,
            tipo_sensor: dados.tipo_sensor,
            operador: operadorLimpo,
            resolucao_m: Number(dados.resolucao_m.toFixed(2)),
            banda_ou_espectro: bandaLimpa,
            ativo: dados.ativo,
            criado_por: usuarioAtual.id,
            criado_em: agoraIso,
          };

          return anexarLog(
            { ...atual, sistemas: [...atual.sistemas, novoSistema] },
            {
              usuario_id: usuarioAtual.id,
              usuario_nome: usuarioAtual.nome,
              usuario_perfil: usuarioAtual.perfil,
              acao: 'SISTEMA_ESPACIAL_CRIADO',
              recurso_tipo: 'SISTEMA',
              recurso_id: novoSistema.id,
              resultado: 'SUCESSO',
              detalhes: `Sistema cadastrado: ${novoSistema.sigla} — ${novoSistema.nome} (${novoSistema.tipo_sensor}, GSD ${novoSistema.resolucao_m} m, ${novoSistema.ativo ? 'ATIVO' : 'INATIVO'}).`,
            }
          ).estado;
        }

        const idx = atual.sistemas.findIndex((s) => s.id === sistemaEditandoId);
        if (idx === -1) {
          erroNegocio = 'Sistema espacial não encontrado.';
          return atual;
        }
        const anterior = atual.sistemas[idx];
        const atualizado: SistemaEspacial = {
          ...anterior,
          nome: nomeLimpo,
          sigla: siglaLimpa,
          tipo_sensor: dados.tipo_sensor,
          operador: operadorLimpo,
          resolucao_m: Number(dados.resolucao_m.toFixed(2)),
          banda_ou_espectro: bandaLimpa,
          ativo: dados.ativo,
        };

        const sistemasAtualizados = [...atual.sistemas];
        sistemasAtualizados[idx] = atualizado;

        return anexarLog(
          { ...atual, sistemas: sistemasAtualizados },
          {
            usuario_id: usuarioAtual.id,
            usuario_nome: usuarioAtual.nome,
            usuario_perfil: usuarioAtual.perfil,
            acao: 'SISTEMA_ESPACIAL_ATUALIZADO',
            recurso_tipo: 'SISTEMA',
            recurso_id: atualizado.id,
            resultado: 'SUCESSO',
            detalhes: `Sistema atualizado: ${atualizado.sigla} — ${atualizado.nome} (${atualizado.tipo_sensor}, GSD ${atualizado.resolucao_m} m, ${atualizado.ativo ? 'ATIVO' : 'INATIVO'}).`,
          }
        ).estado;
      });

      if (erroNegocio) {
        return { ok: false, erro: erroNegocio };
      }

      setEstado(res.estado);
      mostrarToast({
        tipo: 'sucesso',
        titulo: sistemaEditandoId
          ? `Sistema ${siglaLimpa} atualizado`
          : `Sistema ${siglaLimpa} cadastrado`,
        mensagem:
          'Alteração refletida imediatamente nos filtros do Catálogo, no Novo Pedido e na Fila COPE.',
      });
      return { ok: true };
    },
    [usuarioAtual, registrarNegacaoPermissao, mostrarToast]
  );

  const handleAlternarStatusSistema = useCallback(
    (sistemaId: string, novoAtivo: boolean): RetornoOperacaoUI => {
      if (MODO_API) {
        return (async () => {
          try {
            await atualizarSistemaAdminApi(sistemaId, { ativo: novoAtivo });
            await Promise.all([carregarSistemasApi(), carregarDadosAdminApi()]);
            setSyncCatalogoTick((t) => t + 1);
            mostrarToast({
              tipo: 'sucesso',
              titulo: `Sistema ${novoAtivo ? 'ativado' : 'inativado'}`,
              mensagem: 'Disponibilidade atualizada no servidor.',
            });
            return { ok: true };
          } catch (erro) {
            return { ok: false, erro: formatarMensagemErroApi(erro) };
          }
        })();
      }
      const decisao = podeExecutarAcao(usuarioAtual, 'GERENCIAR_SISTEMAS');
      if (!decisao.permitido || !usuarioAtual) {
        registrarNegacaoPermissao({
          ator: usuarioAtual,
          acaoLog: 'STATUS_SISTEMA_NEGADO',
          recursoTipo: 'SISTEMA',
          recursoId: sistemaId,
          decisao,
          tituloToast: 'Alteração de sistema não autorizada',
        });
        return { ok: false, erro: decisao.motivo };
      }

      let erroNegocio: string | null = null;
      let siglaSistema = '';

      const res = storageRepository.atualizarEstado((atual) => {
        const idx = atual.sistemas.findIndex((s) => s.id === sistemaId);
        if (idx === -1) {
          erroNegocio = 'Sistema espacial não encontrado.';
          return atual;
        }
        const alvo = atual.sistemas[idx];
        siglaSistema = alvo.sigla;
        const sistemasAtualizados = [...atual.sistemas];
        sistemasAtualizados[idx] = { ...alvo, ativo: novoAtivo };

        return anexarLog(
          { ...atual, sistemas: sistemasAtualizados },
          {
            usuario_id: usuarioAtual.id,
            usuario_nome: usuarioAtual.nome,
            usuario_perfil: usuarioAtual.perfil,
            acao: novoAtivo
              ? 'SISTEMA_ESPACIAL_ATIVADO'
              : 'SISTEMA_ESPACIAL_INATIVADO',
            recurso_tipo: 'SISTEMA',
            recurso_id: alvo.id,
            resultado: 'SUCESSO',
            detalhes: `Sistema ${alvo.sigla} — ${alvo.nome} alterado para ${novoAtivo ? 'ATIVO' : 'INATIVO'}.`,
          }
        ).estado;
      });

      if (erroNegocio) {
        return { ok: false, erro: erroNegocio };
      }

      setEstado(res.estado);
      mostrarToast({
        tipo: 'sucesso',
        titulo: `Sistema ${siglaSistema} ${novoAtivo ? 'ativado' : 'inativado'}`,
        mensagem: 'Disponibilidade atualizada imediatamente em todos os módulos.',
      });
      return { ok: true };
    },
    [usuarioAtual, registrarNegacaoPermissao, mostrarToast]
  );

  const handleRemoverSistemaSeguro = useCallback(
    (
      sistemaId: string,
      inativarSeVinculado = false
    ): Promise<ResultadoRemocaoSistemaUI> | ResultadoRemocaoSistemaUI => {
      if (MODO_API) {
        return (async (): Promise<ResultadoRemocaoSistemaUI> => {
          try {
            const res = await removerSistemaAdminApi(
              sistemaId,
              inativarSeVinculado
            );
            await Promise.all([carregarSistemasApi(), carregarDadosAdminApi()]);
            setSyncCatalogoTick((t) => t + 1);
            mostrarToast({
              tipo: 'info',
              titulo:
                res.acao_executada === 'INATIVADO_POR_VINCULO'
                  ? `Sistema ${res.codigo} inativado com segurança`
                  : `Sistema ${res.codigo} removido`,
              mensagem: res.mensagem,
            });
            return { ok: true };
          } catch (erro) {
            if (erro instanceof ApiError && erro.status === 409) {
              return {
                ok: false,
                requerConfirmacaoInativacao: true,
                erro: formatarMensagemErroApi(erro),
              };
            }
            return { ok: false, erro: formatarMensagemErroApi(erro) };
          }
        })();
      }
      const decisao = podeExecutarAcao(usuarioAtual, 'GERENCIAR_SISTEMAS');
      if (!decisao.permitido || !usuarioAtual) {
        registrarNegacaoPermissao({
          ator: usuarioAtual,
          acaoLog: 'REMOCAO_SISTEMA_NEGADA',
          recursoTipo: 'SISTEMA',
          recursoId: sistemaId,
          decisao,
          tituloToast: 'Remoção de sistema não autorizada',
        });
        return { ok: false, erro: decisao.motivo };
      }

      let erroNegocio: string | null = null;
      let siglaRemovida = '';

      const res = storageRepository.atualizarEstado((atual) => {
        const alvo = atual.sistemas.find((s) => s.id === sistemaId);
        if (!alvo) {
          erroNegocio = 'Sistema espacial não encontrado.';
          return atual;
        }
        const totalCenas = atual.cenas.filter(
          (c) => c.sistema_id === alvo.id
        ).length;
        const totalPedidos = atual.pedidos.filter(
          (p) => p.sistema_preferencial_id === alvo.id
        ).length;

        if (totalCenas > 0 || totalPedidos > 0) {
          erroNegocio = `Remoção segura bloqueada: ${totalCenas} cena(s) STAC e ${totalPedidos} pedido(s) STAPI referenciam ${alvo.sigla}. Utilize Inativar para preservar a rastreabilidade.`;
          return atual;
        }

        siglaRemovida = alvo.sigla;
        const sistemasAtualizados = atual.sistemas.filter(
          (s) => s.id !== alvo.id
        );

        return anexarLog(
          { ...atual, sistemas: sistemasAtualizados },
          {
            usuario_id: usuarioAtual.id,
            usuario_nome: usuarioAtual.nome,
            usuario_perfil: usuarioAtual.perfil,
            acao: 'SISTEMA_ESPACIAL_REMOVIDO',
            recurso_tipo: 'SISTEMA',
            recurso_id: alvo.id,
            resultado: 'SUCESSO',
            detalhes: `Sistema espacial sem vínculos removido: ${alvo.sigla} — ${alvo.nome} (${alvo.tipo_sensor}).`,
          }
        ).estado;
      });

      if (erroNegocio) {
        return { ok: false, erro: erroNegocio };
      }

      setEstado(res.estado);
      mostrarToast({
        tipo: 'info',
        titulo: `Sistema ${siglaRemovida} removido`,
        mensagem: 'Catálogo, Novo Pedido e Fila COPE atualizados imediatamente.',
      });
      return { ok: true };
    },
    [usuarioAtual, registrarNegacaoPermissao, mostrarToast]
  );

  const handleAlternarResolucaoAlertaEtir = useCallback(
    (alertaId: string, resolvido: boolean): RetornoOperacaoUI => {
      if (MODO_API) {
        return (async () => {
          try {
            await atualizarStatusAlertaAdminApi(alertaId, {
              novo_status: resolvido ? 'ENCERRADO' : 'EM_ANALISE',
              observacao: resolvido
                ? 'Alerta encerrado após análise no Console ADMIN.'
                : 'Alerta reaberto para análise complementar.',
            });
            await carregarDadosAdminApi();
            mostrarToast({
              tipo: 'sucesso',
              titulo: resolvido ? 'Alerta ETIR encerrado' : 'Alerta ETIR reaberto',
              mensagem: 'Status atualizado no servidor.',
            });
            return { ok: true };
          } catch (erro) {
            return { ok: false, erro: formatarMensagemErroApi(erro) };
          }
        })();
      }
      const decisao = podeExecutarAcao(usuarioAtual, 'ACESSAR_AUDITORIA_ETIR');
      if (!decisao.permitido || !usuarioAtual) {
        registrarNegacaoPermissao({
          ator: usuarioAtual,
          acaoLog: 'RESOLUCAO_ALERTA_ETIR_NEGADA',
          recursoTipo: 'SEGURANCA',
          recursoId: alertaId,
          decisao,
          tituloToast: 'Ação em alerta ETIR não autorizada',
        });
        return { ok: false, erro: decisao.motivo };
      }

      let erroNegocio: string | null = null;

      const res = storageRepository.atualizarEstado((atual) => {
        const idx = atual.alertas.findIndex((a) => a.id === alertaId);
        if (idx === -1) {
          erroNegocio = 'Alerta ETIR não encontrado.';
          return atual;
        }
        const alvo = atual.alertas[idx];
        const agoraIso = new Date().toISOString();
        const alertasAtualizados = [...atual.alertas];
        alertasAtualizados[idx] = {
          ...alvo,
          resolvido,
          resolvido_em: resolvido ? agoraIso : undefined,
          resolvido_por: resolvido ? usuarioAtual.id : undefined,
        };

        return anexarLog(
          { ...atual, alertas: alertasAtualizados },
          {
            usuario_id: usuarioAtual.id,
            usuario_nome: usuarioAtual.nome,
            usuario_perfil: usuarioAtual.perfil,
            acao: resolvido ? 'ALERTA_ETIR_RESOLVIDO' : 'ALERTA_ETIR_REABERTO',
            recurso_tipo: 'SEGURANCA',
            recurso_id: alvo.id,
            resultado: 'SUCESSO',
            detalhes: `Alerta ${alvo.id} (${alvo.tipo}) ${resolvido ? 'marcado como resolvido' : 'reaberto'} por ${usuarioAtual.nome}.`,
          }
        ).estado;
      });

      if (erroNegocio) {
        return { ok: false, erro: erroNegocio };
      }

      setEstado(res.estado);
      mostrarToast({
        tipo: 'sucesso',
        titulo: resolvido ? 'Alerta ETIR resolvido' : 'Alerta ETIR reaberto',
        mensagem: `Indicador da barra superior atualizado e evento ${alertaId} auditado.`,
      });
      return { ok: true };
    },
    [usuarioAtual, registrarNegacaoPermissao, mostrarToast]
  );

  const handleExportarPacoteIncidenteEtir = useCallback(
    (
      alertaId: string
    ):
      | Promise<{
          ok: boolean;
          erro?: string;
          contexto?: ContextoEnriquecidoIncidenteETIR;
        }>
      | {
          ok: boolean;
          erro?: string;
          contexto?: ContextoEnriquecidoIncidenteETIR;
        } => {
      if (MODO_API) {
        return (async () => {
          if (!usuarioAtual) {
            return { ok: false, erro: 'Sessão inválida.' };
          }
          const alerta = alertasAdminApi.find((a) => a.id === alertaId);
          if (!alerta) {
            return { ok: false, erro: 'Alerta ETIR não encontrado.' };
          }
          try {
            const payloadBruto = await exportarPacoteEtirAdminApi(alertaId);
            const contexto = mapearPacoteEtirApi(
              payloadBruto,
              alerta,
              usuarioAtual
            );
            await carregarDadosAdminApi();
            mostrarToast({
              tipo: 'sucesso',
              titulo: 'Pacote ETIR exportado',
              mensagem: `${contexto.nomeArquivoSugerido} gerado com manifesto SHA-256 original do servidor.`,
            });
            return { ok: true, contexto };
          } catch (erro) {
            const msg = formatarMensagemErroApi(erro);
            mostrarToast({
              tipo: 'erro',
              titulo: 'Falha ao exportar pacote ETIR',
              mensagem: msg,
            });
            return { ok: false, erro: msg };
          }
        })();
      }
      const decisao = podeExecutarAcao(usuarioAtual, 'EXPORTAR_PACOTE_ETIR');
      if (!decisao.permitido || !usuarioAtual) {
        registrarNegacaoPermissao({
          ator: usuarioAtual,
          acaoLog: 'EXPORTACAO_PACOTE_ETIR_NEGADA',
          recursoTipo: 'SEGURANCA',
          recursoId: alertaId,
          decisao,
          tituloToast: 'Exportação ETIR não autorizada',
        });
        return { ok: false, erro: decisao.motivo };
      }

      let erroNegocio: string | null = null;
      let contextoGerado: ContextoEnriquecidoIncidenteETIR | undefined;

      const res = storageRepository.atualizarEstado((atual) => {
        const alerta = atual.alertas.find((a) => a.id === alertaId);
        if (!alerta) {
          erroNegocio = 'Alerta ETIR não encontrado.';
          return atual;
        }

        contextoGerado = construirPacoteIncidenteETIR({
          alerta,
          operadorAdmin: usuarioAtual,
          estado: atual,
        });

        const refRecurso = contextoGerado.cenaAfetada
          ? `${contextoGerado.cenaAfetada.stac_id} (${contextoGerado.cenaAfetada.id})`
          : contextoGerado.pedidoAfetado
            ? `${contextoGerado.pedidoAfetado.codigo} (${contextoGerado.pedidoAfetado.id})`
            : alerta.recurso_id ?? 'N/A';

        return anexarLog(atual, {
          usuario_id: usuarioAtual.id,
          usuario_nome: usuarioAtual.nome,
          usuario_perfil: usuarioAtual.perfil,
          acao: 'EXPORTACAO_PACOTE_ETIR',
          recurso_tipo: 'SEGURANCA',
          recurso_id: alerta.id,
          resultado: 'SUCESSO',
          detalhes: `PacoteIncidenteETIR (${contextoGerado.pacote.schema_versao}) exportado para ${alerta.tipo}. Ator do incidente: ${alerta.ator_nome}${
            contextoGerado.escopoDescobertaAtor
              ? ` (escopo ${contextoGerado.escopoDescobertaAtor})`
              : ''
          } · Recurso: ${refRecurso} · Evidências: ${contextoGerado.pacote.evidencias_logs.length} log(s).`,
          sha256_mock: contextoGerado.pacote.integridade_pacote_sha256_mock,
        }).estado;
      });

      if (erroNegocio || !contextoGerado) {
        return { ok: false, erro: erroNegocio ?? 'Falha ao gerar pacote ETIR.' };
      }

      setEstado(res.estado);
      mostrarToast({
        tipo: 'sucesso',
        titulo: 'Pacote ETIR exportado',
        mensagem: `${contextoGerado.nomeArquivoSugerido} gerado com hash de integridade e registrado na auditoria.`,
      });
      return { ok: true, contexto: contextoGerado };
    },
    [usuarioAtual, registrarNegacaoPermissao, mostrarToast]
  );

  const cenaEntregaModal = useMemo(
    () =>
      entregaModalContexto
        ? (cenasOriginaisPorId.get(entregaModalContexto.cenaId) ?? null)
        : null,
    [entregaModalContexto, cenasOriginaisPorId]
  );

  const handleConsultarDetalhePedidoApi = useCallback(
    async (pedidoId: string) => {
      if (!MODO_API) return;
      try {
        const dto = await obterPedidoPorIdApi(pedidoId);
        const atualizado = mapearPedidoApi(dto, {
          usuariosPorId: usuariosPorIdApi,
          sistemasPorId,
          cenasPorId: cenasOriginaisPorId,
          alertasSombraPorId: alertasSombraPorIdApi,
        });
        setPedidosApi((prev) =>
          prev.map((p) => (p.id === atualizado.id ? atualizado : p))
        );
      } catch {
        // Silencioso para não interromper leitura do histórico já exibido
      }
    },
    [usuariosPorIdApi, sistemasPorId, cenasOriginaisPorId, alertasSombraPorIdApi]
  );

  const handleSelecionarItemFilaCopeApi = useCallback(
    (pedidoId: string) => {
      if (!MODO_API) return;
      void obterItemFilaCopeApi(pedidoId)
        .then((dto) => {
          const atualizado = mapearPedidoApi(dto, {
            usuariosPorId: usuariosPorIdApi,
            sistemasPorId,
            cenasPorId: cenasOriginaisPorId,
            alertasSombraPorId: alertasSombraPorIdApi,
          });
          setFilaCopeApi((prev) =>
            prev.map((p) => (p.id === atualizado.id ? atualizado : p))
          );
        })
        .catch(() => undefined);
    },
    [usuariosPorIdApi, sistemasPorId, cenasOriginaisPorId, alertasSombraPorIdApi]
  );

  const handleConsultarOrdemZona3Api = useCallback(
    async (
      pedidoId: string
    ): Promise<{ ok: boolean; statusOrdem?: StatusOrdemZona3DTO; erro?: string }> => {
      try {
        const statusOrdem = await consultarOrdemZona3Api(pedidoId);
        return { ok: true, statusOrdem };
      } catch (erro) {
        return { ok: false, erro: formatarMensagemErroApi(erro) };
      }
    },
    []
  );

  const handleExportarLogsAdminApi = useCallback(
    async (
      formato: 'json' | 'csv',
      filtrosExport: {
        usuario_id?: string;
        acao?: string;
        decisao?: DecisaoAuditoriaApi;
      }
    ): Promise<ResultadoOperacaoUI> => {
      try {
        const { blob, nomeArquivo } = await exportarLogsAdminApi(formato, {
          ...filtrosExport,
          limit: 1000,
        });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = nomeArquivo;
        link.style.display = 'none';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        window.setTimeout(() => URL.revokeObjectURL(url), 1500);
        mostrarToast({
          tipo: 'sucesso',
          titulo: `Logs exportados (${formato.toUpperCase()})`,
          mensagem: `Arquivo ${nomeArquivo} baixado do servidor.`,
        });
        return { ok: true };
      } catch (erro) {
        const msg = formatarMensagemErroApi(erro);
        mostrarToast({
          tipo: 'erro',
          titulo: 'Falha ao exportar logs',
          mensagem: msg,
        });
        return { ok: false, erro: msg };
      }
    },
    [mostrarToast]
  );

  const handleErroTileAutenticado = useCallback(
    (mensagem: string) => {
      mostrarToast({
        tipo: 'erro',
        titulo: 'Acesso a tile COG negado',
        mensagem,
      });
    },
    [mostrarToast]
  );

  if (MODO_API && verificandoSessaoInicial) {
    return (
      <div className="login-page">
        <div className="login-verifying-card" role="status">
          <strong>Validando sessão JWT do Geoportal do COPE...</strong>
          <span>Consultando /api/v1/auth/me no backend.</span>
        </div>
      </div>
    );
  }

  if (MODO_API && !autenticadoApi) {
    return (
      <LoginScreen
        avisoExterno={avisoSessaoLogin}
        onAutenticado={handleAutenticadoApi}
      />
    );
  }

  const totalCenasCabecalho = MODO_API
    ? Math.max(totalCatalogoSemFiltroApi, cenasVisiveis.length)
    : cenasVisiveis.length;

  return (
    <div className="eo-app-shell">
      <TopBar
        usuarios={usuariosTopBar}
        usuarioAtual={usuarioAtual}
        onTrocarUsuario={handleTrocarUsuario}
        onResetarDemo={handleResetarDemo}
        modoApi={MODO_API}
        carregandoSessaoOuDados={trocaSessaoApi || carregandoCatalogoApi}
        onSincronizarApi={handleSincronizarApi}
        onSair={handleSairSessao}
        totalCenasVisiveis={totalCenasCabecalho}
        abaAtiva={abaAtiva}
        onTrocarAba={handleTrocarAba}
        totalPedidosVisiveis={pedidosVisiveis.length}
        podeAcessarFilaCope={podeAcessarFilaCope}
        totalPendentesFilaCope={totalPendentesFilaCope}
        podeAcessarConsoleAdmin={podeAcessarConsoleAdmin}
        totalAlertasAtivosAdmin={totalAlertasAtivosAdmin}
        totalAlertasCriticosAdmin={totalAlertasCriticosAdmin}
        resumoAlertasAdmin={resumoAlertasAdmin}
      />

      {abaAtiva === 'CATALOGO' ? (
        <main className="eo-workspace">
          <CatalogSidebar
            usuarioAtual={usuarioAtual}
            contaAtiva={contaAtiva}
            sistemas={sistemasLista}
            itensFiltrados={itensFiltrados}
            totalVisiveisSemFiltro={totalCenasCabecalho}
            filtros={filtros}
            onAtualizarFiltros={handleAtualizarFiltros}
            onLimparFiltros={() => setFiltros(FILTROS_INICIAIS)}
            aoiResumo={
              aoi ? { tipo: aoi.tipo, label: aoi.label, bbox: aoi.bbox } : null
            }
            onLimparAoi={() => setAoi(null)}
            cenaSelecionadaId={cenaSelecionadaId}
            cenaHoverId={cenaHoverId}
            onHoverCena={setCenaHoverId}
            onSelecionarCena={(id) => handleSelecionarCena(id)}
            onSolicitarLiberacao={handleSolicitarLiberacao}
            pedidosLiberacaoPorCenaId={pedidosLiberacaoPorCenaId}
            onCompararNoSwipe={handleCompararNoSwipe}
            onAbrirNovoPedido={handleAbrirNovoPedido}
            recolhido={sidebarRecolhida}
            onAlternarRecolhido={() => setSidebarRecolhida((r) => !r)}
            carregandoCatalogo={MODO_API && carregandoCatalogoApi}
          />

          <div className="eo-map-region">
            <CatalogMap
              usuarioAtual={usuarioAtual}
              contaAtiva={contaAtiva}
              cenasCompletas={cenasCompletasFiltradas}
              alertasSombra={alertasSombraMapa}
              cenaSelecionadaId={cenaSelecionadaId}
              cenaHoverId={cenaHoverId}
              onHoverCena={setCenaHoverId}
              onSelecionarCena={handleSelecionarCena}
              onSolicitarLiberacao={handleSolicitarLiberacao}
              pedidosLiberacaoPorCenaId={pedidosLiberacaoPorCenaId}
              aoi={aoi}
              onDefinirAoiBBox={handleDefinirAoiBBox}
              onImportarArquivoAoi={handleImportarArquivoAoi}
              onLimparAoi={() => setAoi(null)}
              swipeAtivo={swipeAtivo}
              swipeEsquerdaId={swipeEsquerdaId}
              swipeDireitaId={swipeDireitaId}
              onAlternarSwipe={handleAlternarSwipe}
              onAlterarSwipeEsquerda={setSwipeEsquerdaId}
              onAlterarSwipeDireita={setSwipeDireitaId}
              enquadrarCenaTrigger={enquadrarCenaTrigger}
              onAbrirNovoPedido={handleAbrirNovoPedido}
              modoApi={MODO_API}
              onErroTileAutenticado={handleErroTileAutenticado}
            />

            <SceneDetailsPanel
              usuarioAtual={usuarioAtual}
              item={itemSelecionado}
              sistema={
                itemSelecionado
                  ? sistemasPorId.get(itemSelecionado.cena.sistema_id)
                  : undefined
              }
              onFechar={() => setCenaSelecionadaId(null)}
              onCentralizarMapa={handleCentralizarCena}
              onCompararNoSwipe={handleCompararNoSwipe}
              onAbrirEntregas={(cenaId) => handleAbrirModalEntrega(cenaId)}
              onAlterarClassificacaoCena={handleAlterarClassificacaoCena}
            />
          </div>
        </main>
      ) : abaAtiva === 'MEUS_PEDIDOS' ? (
        <main className="eo-workspace">
          <MyOrdersView
            usuarioAtual={usuarioAtual}
            contaAtiva={contaAtiva}
            usuarios={usuariosTopBar}
            sistemas={sistemasLista}
            cenas={cenasLista}
            pedidos={MODO_API ? pedidosApi : estado.pedidos}
            temAoiMapa={Boolean(aoi)}
            modoApi={MODO_API}
            carregandoPedidos={carregandoPedidosApi}
            onRecarregarPedidos={() => void carregarPedidosApi()}
            onConsultarDetalhePedido={handleConsultarDetalhePedidoApi}
            onAbrirNovoPedido={handleAbrirNovoPedido}
            onVerAoiNoMapa={handleVerAoiPedidoNoMapa}
            onAbrirCenaNoMapa={handleAbrirCenaDoPedidoNoMapa}
            onAbrirEntregasCena={(cenaId, bboxPedido, protocoloPedido) =>
              handleAbrirModalEntrega(
                cenaId,
                { label: `AOI ${protocoloPedido}`, bbox: bboxPedido },
                protocoloPedido
              )
            }
          />
        </main>
      ) : abaAtiva === 'FILA_COPE' ? (
        <main className="eo-workspace">
          <CopeQueueView
            usuarioAtual={usuarioAtual}
            contaAtiva={contaAtiva}
            usuarios={usuariosTopBar}
            sistemas={sistemasLista}
            cenas={cenasLista}
            pedidos={MODO_API ? filaCopeApi : estado.pedidos}
            modoApi={MODO_API}
            carregandoFila={carregandoFilaCopeApi}
            onRecarregarFila={() => void carregarFilaCopeApi()}
            onSelecionarPedidoApi={handleSelecionarItemFilaCopeApi}
            onConsultarOrdemZona3={handleConsultarOrdemZona3Api}
            onVoltarCatalogo={() => setAbaAtiva('CATALOGO')}
            onVerAoiNoMapa={handleVerAoiPedidoNoMapa}
            onAbrirCenaNoMapa={handleAbrirCenaDoPedidoNoMapa}
            onAbrirEntregasCena={(cenaId, bboxPedido, protocoloPedido) =>
              handleAbrirModalEntrega(
                cenaId,
                { label: `AOI ${protocoloPedido}`, bbox: bboxPedido },
                protocoloPedido
              )
            }
            onRepriorizarPedido={handleRepriorizarPedido}
            onDefinirSistemaAtendimento={handleDefinirSistemaAtendimento}
            onAvancarStatusStapi={handleAvancarStatusStapi}
            onAtenderPedidoPeloAcervo={handleAtenderPedidoPeloAcervo}
            onAprovarLiberacaoPedido={handleAprovarLiberacaoPedido}
            onRejeitarPedido={handleRejeitarPedido}
            onIngerirCenaPedido={handleIngerirCenaPedido}
          />
        </main>
      ) : (
        <main className="eo-workspace">
          <AdminConsoleView
            usuarioAtual={usuarioAtual}
            contaAtiva={contaAtiva}
            estado={estadoVisualAdmin}
            modoApi={MODO_API}
            carregandoAdmin={carregandoAdminApi}
            higieneApi={higieneContasApi}
            healthDetalhadoApi={healthDetalhadoApi}
            onRecarregarAdminApi={() => carregarDadosAdminApi()}
            onExportarLogsApi={handleExportarLogsAdminApi}
            onCarregarUsuariosHigieneApi={(inativos) =>
              carregarDadosAdminApi(inativos)
            }
            onVoltarCatalogo={() => setAbaAtiva('CATALOGO')}
            onSalvarUsuario={handleSalvarUsuarioAdmin}
            onBloquearContaImediato={handleBloquearContaImediato}
            onInativarConta={handleInativarContaAdmin}
            onReativarContaAuditada={handleReativarContaAuditada}
            onRemoverUsuarioSeguro={handleRemoverUsuarioSeguro}
            onSalvarSistema={handleSalvarSistemaEspacial}
            onAlternarAtivoSistema={handleAlternarStatusSistema}
            onRemoverSistemaSeguro={handleRemoverSistemaSeguro}
            onAlterarClassificacaoCena={handleAlterarClassificacaoCena}
            onAlternarResolucaoAlerta={handleAlternarResolucaoAlertaEtir}
            onExportarPacoteEtir={handleExportarPacoteIncidenteEtir}
          />
        </main>
      )}

      <NewOrderModal
        aberto={novoPedidoModalAberto}
        usuarioAtual={usuarioAtual}
        contaAtiva={contaAtiva}
        sistemas={sistemasLista}
        cenas={cenasLista}
        aoiMapa={aoi}
        dataInicioPadrao={filtros.dataInicio}
        dataFimPadrao={filtros.dataFim}
        pedidosLiberacaoPorCenaId={pedidosLiberacaoPorCenaId}
        modoApi={MODO_API}
        onVerificarAcervoApi={handleVerificarAcervoPedidoApi}
        onFechar={() => setNovoPedidoModalAberto(false)}
        onIrDesenharAoiNoMapa={() => {
          setNovoPedidoModalAberto(false);
          setAbaAtiva('CATALOGO');
          mostrarToast({
            tipo: 'info',
            titulo: 'Defina sua AOI no mapa',
            mensagem:
              'Clique em "Desenhar AOI (BBox)" ou importe um arquivo .geojson/.kml e depois clique em "+ Novo Pedido com AOI".',
          });
        }}
        onSanitizarArquivoAoiPedido={handleSanitizarArquivoAoiPedido}
        onSubmeterPedido={handleSubmeterPedido}
      />

      <DeliveryModal
        aberto={Boolean(entregaModalContexto && cenaEntregaModal)}
        usuarioAtual={usuarioAtual}
        cena={cenaEntregaModal}
        sistema={
          cenaEntregaModal
            ? sistemasPorId.get(cenaEntregaModal.sistema_id)
            : undefined
        }
        aoiReferencia={entregaModalContexto?.aoiPreferencial ?? null}
        protocoloPedido={entregaModalContexto?.protocoloPedido}
        podeBaixar={
          cenaEntregaModal
            ? podeBaixarCena(usuarioAtual, cenaEntregaModal) &&
              !(
                MODO_API &&
                cenaEntregaModal.classificacao === 'RESTRITA' &&
                usuarioMeApi?.bloqueio_segregacao_admin_restrita
              )
            : false
        }
        podeRecortar={
          cenaEntregaModal
            ? podeRecortarCena(usuarioAtual, cenaEntregaModal) &&
              !(
                MODO_API &&
                cenaEntregaModal.classificacao === 'RESTRITA' &&
                usuarioMeApi?.bloqueio_segregacao_admin_restrita
              )
            : false
        }
        podeFtp={
          cenaEntregaModal
            ? podeUsarFtpCena(usuarioAtual, cenaEntregaModal) &&
              !(
                MODO_API &&
                cenaEntregaModal.classificacao === 'RESTRITA' &&
                usuarioMeApi?.bloqueio_segregacao_admin_restrita
              )
            : false
        }
        modoApi={MODO_API}
        jobsRecentesCenaApi={
          cenaEntregaModal
            ? jobsEntregaApi.filter(
                (j) => j.cena_stac_id === cenaEntregaModal.id
              )
            : []
        }
        onEstimarEntregaApi={handleEstimarEntregaApi}
        onBaixarJobExistenteApi={handleBaixarJobExistenteApi}
        onFechar={() => setEntregaModalContexto(null)}
        onExecutarEntrega={handleExecutarEntrega}
      />

      {toast && (
        <div
          className={`toast-banner toast-${toast.tipo}`}
          role={toast.tipo === 'erro' ? 'alert' : 'status'}
        >
          <div className="toast-content">
            <strong>{toast.titulo}</strong>
            <span>{toast.mensagem}</span>
          </div>
          <button
            type="button"
            className="btn-icon-subtle"
            onClick={() => setToast(null)}
            aria-label="Fechar notificação"
          >
            ✕
          </button>
        </div>
      )}
    </div>
  );
}
