import { useEffect, useMemo, useState } from 'react';
import { podeGerenciarPedidos } from '../security/permissions';
import type { StatusOrdemZona3DTO } from '../services/apiMappers';
import type {
  BBox,
  CenaSTAC,
  ModalidadePedido,
  PedidoImageamento,
  PrioridadePedido,
  RetornoOperacaoUI,
  SistemaEspacial,
  StapiOrderStatus,
  StatusPedido,
  TipoSensor,
  Usuario,
} from '../types/models';
import {
  extrairOrgaoEFinalidade,
  LABEL_MODALIDADE_PEDIDO,
  LABEL_PRIORIDADE_CURTA,
  LABEL_PRIORIDADE_PEDIDO,
  LABEL_STAPI_STATUS,
  LABEL_STATUS_PEDIDO,
} from '../utils/antiduplicidade';
import {
  analisarSobreposicaoInternaCope,
  avaliarEncaminhamentoSensor,
  contarPedidosPendentesFilaCope,
  mapearConflitosConcorrentes,
  pedidoEstaFinalizado,
  PESO_PRIORIDADE_PEDIDO,
  type StatusAdequacaoSensor,
} from '../utils/copeDecisionSupport';
import {
  formatarDataCurtaPtBr,
  formatarDataHoraPtBr,
  LABEL_PERFIL,
  LABEL_SENSOR,
} from '../utils/scenePreview';
import { formatarBBox } from '../utils/spatial';
import {
  SimulatedIngestionModal,
  type DadosIngestaoSimulada,
} from './SimulatedIngestionModal';

interface CopeQueueViewProps {
  usuarioAtual: Usuario | null;
  contaAtiva: boolean;
  usuarios: Usuario[];
  sistemas: SistemaEspacial[];
  cenas: CenaSTAC[];
  pedidos: PedidoImageamento[];
  modoApi?: boolean;
  carregandoFila?: boolean;
  onRecarregarFila?: () => void;
  onSelecionarPedidoApi?: (pedidoId: string) => void;
  onConsultarOrdemZona3?: (
    pedidoId: string
  ) => Promise<{ ok: boolean; statusOrdem?: StatusOrdemZona3DTO; erro?: string }>;
  onVoltarCatalogo: () => void;
  onVerAoiNoMapa: (pedido: PedidoImageamento) => void;
  onAbrirCenaNoMapa: (cenaId: string) => void;
  onAbrirEntregasCena: (
    cenaId: string,
    bboxPedido: BBox,
    protocoloPedido: string
  ) => void;
  onRepriorizarPedido: (
    pedidoId: string,
    novaPrioridade: PrioridadePedido,
    justificativa: string
  ) => RetornoOperacaoUI;
  onDefinirSistemaAtendimento: (
    pedidoId: string,
    sistemaId: string,
    observacao?: string
  ) => RetornoOperacaoUI;
  onAvancarStatusStapi: (
    pedidoId: string,
    proximoStatus: 'TRIAGEM' | 'APROVADO' | 'EM_COLETA',
    sistemaId?: string,
    observacao?: string
  ) => RetornoOperacaoUI;
  onAtenderPedidoPeloAcervo: (
    pedidoId: string,
    cenaId: string,
    observacao?: string
  ) => RetornoOperacaoUI;
  onAprovarLiberacaoPedido: (
    pedidoId: string,
    observacao?: string
  ) => RetornoOperacaoUI;
  onRejeitarPedido: (
    pedidoId: string,
    motivo: string
  ) => RetornoOperacaoUI;
  onIngerirCenaPedido: (
    pedidoId: string,
    dados: DadosIngestaoSimulada
  ) => RetornoOperacaoUI;
}

type FiltroStatusFila =
  | 'TODOS'
  | 'PENDENTES_TRIAGEM_APROVACAO'
  | `STAPI:${StapiOrderStatus}`
  | StatusPedido;

type FiltroSobreposicao =
  | 'TODOS'
  | 'COM_SOBREPOSICAO'
  | 'ANTIDUPLICIDADE_SILENCIOSA'
  | 'SEM_SOBREPOSICAO';

type CriterioOrdenacao =
  | 'PRIORIDADE_CONCORRENTE'
  | 'ATUALIZACAO_RECENTE'
  | 'CRIACAO_ANTIGA'
  | 'FIM_JANELA_PROXIMO'
  | 'STATUS_STAPI';

const ETAPAS_STAPI = [
  { id: 'SOLICITADO', label: 'Solicitado' },
  { id: 'TRIAGEM', label: 'Triagem' },
  { id: 'APROVADO', label: 'Aprovado' },
  { id: 'EM_COLETA', label: 'Em Coleta' },
  { id: 'ENTREGUE', label: 'Entregue' },
] as const;

const PESO_STATUS_STAPI: Record<StapiOrderStatus, number> = {
  pending: 1,
  accepted: 2,
  running: 3,
  completed: 4,
  rejected: 5,
};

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

function classePrioridade(prioridade: PrioridadePedido): string {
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

function labelStatusAdequacao(status: StatusAdequacaoSensor): string {
  switch (status) {
    case 'RECOMENDADO':
      return 'RECOMENDADO';
    case 'VIAVEL':
      return 'VIÁVEL';
    case 'RESTRICAO_METEOROLOGICA':
      return 'RESTRIÇÃO METEOROLÓGICA';
    case 'INDISPONIVEL':
      return 'INDISPONÍVEL';
  }
}

function classeStatusAdequacao(status: StatusAdequacaoSensor): string {
  switch (status) {
    case 'RECOMENDADO':
      return 'badge-open';
    case 'VIAVEL':
      return 'badge-stac';
    case 'RESTRICAO_METEOROLOGICA':
      return 'badge-amber-dashed';
    case 'INDISPONIVEL':
      return 'badge-restricted';
  }
}

export function CopeQueueView({
  usuarioAtual,
  contaAtiva,
  usuarios,
  sistemas,
  cenas,
  pedidos,
  modoApi = false,
  carregandoFila = false,
  onRecarregarFila,
  onSelecionarPedidoApi,
  onConsultarOrdemZona3,
  onVoltarCatalogo,
  onVerAoiNoMapa,
  onAbrirCenaNoMapa,
  onAbrirEntregasCena,
  onRepriorizarPedido,
  onDefinirSistemaAtendimento,
  onAvancarStatusStapi,
  onAtenderPedidoPeloAcervo,
  onAprovarLiberacaoPedido,
  onRejeitarPedido,
  onIngerirCenaPedido,
}: CopeQueueViewProps) {
  const autorizado = Boolean(contaAtiva && usuarioAtual && podeGerenciarPedidos(usuarioAtual));

  const [busca, setBusca] = useState('');
  const [filtroStatus, setFiltroStatus] = useState<FiltroStatusFila>('TODOS');
  const [filtroModalidade, setFiltroModalidade] = useState<'TODAS' | ModalidadePedido>('TODAS');
  const [filtroPrioridade, setFiltroPrioridade] = useState<'TODAS' | PrioridadePedido>('TODAS');
  const [filtroOrgao, setFiltroOrgao] = useState<string>('TODOS');
  const [filtroSensor, setFiltroSensor] = useState<'TODOS' | TipoSensor>('TODOS');
  const [filtroSobreposicao, setFiltroSobreposicao] =
    useState<FiltroSobreposicao>('TODOS');
  const [ordenacao, setOrdenacao] = useState<CriterioOrdenacao>('PRIORIDADE_CONCORRENTE');

  const [pedidoSelecionadoId, setPedidoSelecionadoId] = useState<string | null>(null);

  // Estados locais da bancada de triagem
  const [nebulosidadeOverridePct, setNebulosidadeOverridePct] = useState<number | null>(null);
  const [sistemaSelecionadoId, setSistemaSelecionadoId] = useState<string>('');
  const [observacaoEsteira, setObservacaoEsteira] = useState('');
  const [erroEsteira, setErroEsteira] = useState<string | null>(null);

  const [cenaAcervoSelecionadaId, setCenaAcervoSelecionadaId] = useState<string>('');
  const [listarTodasCenasAcervo, setListarTodasCenasAcervo] = useState(false);
  const [observacaoAcervo, setObservacaoAcervo] = useState('');
  const [erroAcervo, setErroAcervo] = useState<string | null>(null);

  const [observacaoLiberacao, setObservacaoLiberacao] = useState('');
  const [erroLiberacao, setErroLiberacao] = useState<string | null>(null);

  const [novaPrioridade, setNovaPrioridade] = useState<PrioridadePedido>('ALTA');
  const [justificativaPrioridade, setJustificativaPrioridade] = useState('');
  const [erroPrioridade, setErroPrioridade] = useState<string | null>(null);

  const [motivoRejeicao, setMotivoRejeicao] = useState('');
  const [erroRejeicao, setErroRejeicao] = useState<string | null>(null);

  const [modalIngestaoAberto, setModalIngestaoAberto] = useState(false);
  const [acaoEmAndamento, setAcaoEmAndamento] = useState<string | null>(null);
  const [ordemZona3, setOrdemZona3] = useState<StatusOrdemZona3DTO | null>(null);
  const [erroOrdemZona3, setErroOrdemZona3] = useState<string | null>(null);
  const [carregandoOrdemZona3, setCarregandoOrdemZona3] = useState(false);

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
  const sistemasAtivos = useMemo(
    () => sistemas.filter((s) => s.ativo),
    [sistemas]
  );

  const analisesPorPedidoId = useMemo(() => {
    const mapa = new Map<string, ReturnType<typeof analisarSobreposicaoInternaCope>>();
    for (const pedido of pedidos) {
      mapa.set(
        pedido.id,
        analisarSobreposicaoInternaCope({
          pedido,
          solicitante: usuariosPorId.get(pedido.solicitante_id),
          cenas,
        })
      );
    }
    return mapa;
  }, [pedidos, usuariosPorId, cenas]);

  const conflitosPorPedidoId = useMemo(
    () => mapearConflitosConcorrentes(pedidos),
    [pedidos]
  );

  const orgaosDisponiveis = useMemo(() => {
    const conjunto = new Set<string>();
    for (const pedido of pedidos) {
      const solicitante = usuariosPorId.get(pedido.solicitante_id);
      const { orgaoDemandante } = extrairOrgaoEFinalidade(
        pedido.descricao,
        solicitante?.orgao ?? 'Órgão não informado'
      );
      conjunto.add(orgaoDemandante);
    }
    return Array.from(conjunto).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [pedidos, usuariosPorId]);

  const pedidosFiltrados = useMemo(() => {
    const termo = busca.trim().toLowerCase();

    const filtrados = pedidos.filter((pedido) => {
      const solicitante = usuariosPorId.get(pedido.solicitante_id);
      const { orgaoDemandante } = extrairOrgaoEFinalidade(
        pedido.descricao,
        solicitante?.orgao ?? 'Órgão não informado'
      );
      const analise = analisesPorPedidoId.get(pedido.id);

      if (filtroStatus === 'PENDENTES_TRIAGEM_APROVACAO') {
        if (
          pedido.status !== 'SOLICITADO' &&
          pedido.status !== 'TRIAGEM' &&
          pedido.status !== 'AGUARDANDO_LIBERACAO'
        ) {
          return false;
        }
      } else if (filtroStatus.startsWith('STAPI:')) {
        const stapiAlvo = filtroStatus.slice('STAPI:'.length) as StapiOrderStatus;
        if (pedido.stapi_order_status !== stapiAlvo) return false;
      } else if (filtroStatus !== 'TODOS') {
        if (pedido.status !== filtroStatus) return false;
      }

      if (filtroModalidade !== 'TODAS' && pedido.modalidade !== filtroModalidade) {
        return false;
      }
      if (filtroPrioridade !== 'TODAS' && pedido.prioridade !== filtroPrioridade) {
        return false;
      }
      if (filtroOrgao !== 'TODOS' && orgaoDemandante !== filtroOrgao) {
        return false;
      }
      if (filtroSensor !== 'TODOS' && pedido.tipo_sensor !== filtroSensor) {
        return false;
      }

      if (filtroSobreposicao === 'COM_SOBREPOSICAO' && !analise?.temSobreposicaoAcervo) {
        return false;
      }
      if (
        filtroSobreposicao === 'ANTIDUPLICIDADE_SILENCIOSA' &&
        !analise?.ehAntiduplicidadeSilenciosa
      ) {
        return false;
      }
      if (filtroSobreposicao === 'SEM_SOBREPOSICAO' && analise?.temSobreposicaoAcervo) {
        return false;
      }

      if (termo) {
        const cenasTexto = (analise?.cenasSobrepostas ?? [])
          .map((item) => item.cena.stac_id)
          .join(' ');
        const alvo = `${pedido.codigo} ${pedido.titulo} ${pedido.descricao} ${orgaoDemandante} ${solicitante?.nome ?? ''} ${cenasTexto}`.toLowerCase();
        if (!alvo.includes(termo)) return false;
      }

      return true;
    });

    return filtrados.sort((a, b) => {
      switch (ordenacao) {
        case 'PRIORIDADE_CONCORRENTE': {
          const aFin = pedidoEstaFinalizado(a) ? 1 : 0;
          const bFin = pedidoEstaFinalizado(b) ? 1 : 0;
          if (aFin !== bFin) return aFin - bFin;

          const aSil = analisesPorPedidoId.get(a.id)?.ehAntiduplicidadeSilenciosa ? 0 : 1;
          const bSil = analisesPorPedidoId.get(b.id)?.ehAntiduplicidadeSilenciosa ? 0 : 1;
          if (aSil !== bSil) return aSil - bSil;

          const diffPeso =
            PESO_PRIORIDADE_PEDIDO[b.prioridade] - PESO_PRIORIDADE_PEDIDO[a.prioridade];
          if (diffPeso !== 0) return diffPeso;

          const aConf = conflitosPorPedidoId.has(a.id) ? 0 : 1;
          const bConf = conflitosPorPedidoId.has(b.id) ? 0 : 1;
          if (aConf !== bConf) return aConf - bConf;

          return Date.parse(b.atualizado_em) - Date.parse(a.atualizado_em);
        }
        case 'ATUALIZACAO_RECENTE':
          return Date.parse(b.atualizado_em) - Date.parse(a.atualizado_em);
        case 'CRIACAO_ANTIGA':
          return Date.parse(a.criado_em) - Date.parse(b.criado_em);
        case 'FIM_JANELA_PROXIMO':
          return Date.parse(a.janela_fim) - Date.parse(b.janela_fim);
        case 'STATUS_STAPI':
          return (
            PESO_STATUS_STAPI[a.stapi_order_status] -
            PESO_STATUS_STAPI[b.stapi_order_status]
          );
      }
    });
  }, [
    pedidos,
    usuariosPorId,
    analisesPorPedidoId,
    conflitosPorPedidoId,
    busca,
    filtroStatus,
    filtroModalidade,
    filtroPrioridade,
    filtroOrgao,
    filtroSensor,
    filtroSobreposicao,
    ordenacao,
  ]);

  // Mantém seleção sincronizada com a lista filtrada
  useEffect(() => {
    if (pedidosFiltrados.length === 0) {
      setPedidoSelecionadoId(null);
      return;
    }
    if (
      !pedidoSelecionadoId ||
      !pedidosFiltrados.some((p) => p.id === pedidoSelecionadoId)
    ) {
      setPedidoSelecionadoId(pedidosFiltrados[0].id);
    }
  }, [pedidosFiltrados, pedidoSelecionadoId]);

  const pedidoSelecionado = useMemo(
    () => pedidosFiltrados.find((p) => p.id === pedidoSelecionadoId) ?? null,
    [pedidosFiltrados, pedidoSelecionadoId]
  );

  const solicitanteSelecionado = pedidoSelecionado
    ? usuariosPorId.get(pedidoSelecionado.solicitante_id)
    : undefined;

  const analiseSelecionada = pedidoSelecionado
    ? analisesPorPedidoId.get(pedidoSelecionado.id)
    : undefined;

  const conflitoSelecionado = pedidoSelecionado
    ? conflitosPorPedidoId.get(pedidoSelecionado.id)
    : undefined;

  const decisaoSensor = useMemo(() => {
    if (!pedidoSelecionado) return null;
    return avaliarEncaminhamentoSensor({
      pedido: pedidoSelecionado,
      sistemas,
      todosPedidos: pedidos,
      nebulosidadeOverridePct: nebulosidadeOverridePct ?? undefined,
    });
  }, [pedidoSelecionado, sistemas, pedidos, nebulosidadeOverridePct]);

  // Reseta formulários da bancada ao trocar o pedido selecionado
  useEffect(() => {
    if (!pedidoSelecionado) {
      setModalIngestaoAberto(false);
      return;
    }

    setNebulosidadeOverridePct(null);
    setObservacaoEsteira('');
    setErroEsteira(null);
    setListarTodasCenasAcervo(false);
    setObservacaoAcervo('');
    setErroAcervo(null);
    setObservacaoLiberacao('');
    setErroLiberacao(null);
    setNovaPrioridade(pedidoSelecionado.prioridade);
    setJustificativaPrioridade('');
    setErroPrioridade(null);
    setMotivoRejeicao('');
    setErroRejeicao(null);
    setModalIngestaoAberto(false);
    setOrdemZona3(null);
    setErroOrdemZona3(null);

    if (modoApi && onSelecionarPedidoApi) {
      onSelecionarPedidoApi(pedidoSelecionado.id);
    }
    if (
      modoApi &&
      onConsultarOrdemZona3 &&
      (pedidoSelecionado.status === 'EM_COLETA' ||
        Boolean(pedidoSelecionado.ordem_externa_zona3_id))
    ) {
      setCarregandoOrdemZona3(true);
      onConsultarOrdemZona3(pedidoSelecionado.id)
        .then((res) => {
          if (res.ok && res.statusOrdem) {
            setOrdemZona3(res.statusOrdem);
          } else if (res.erro) {
            setErroOrdemZona3(res.erro);
          }
        })
        .finally(() => setCarregandoOrdemZona3(false));
    }

    const recomendacao = avaliarEncaminhamentoSensor({
      pedido: pedidoSelecionado,
      sistemas,
      todosPedidos: pedidos,
    });
    const sysPreferencialValido = sistemasAtivos.find(
      (s) => s.id === pedidoSelecionado.sistema_preferencial_id
    );
    setSistemaSelecionadoId(
      sysPreferencialValido?.id ??
        recomendacao.sistemaRecomendado?.id ??
        sistemasAtivos[0]?.id ??
        ''
    );

    const analiseAtual = analisesPorPedidoId.get(pedidoSelecionado.id);
    setCenaAcervoSelecionadaId(
      analiseAtual?.cenasSobrepostas[0]?.cena.id ??
        pedidoSelecionado.cena_referencia_id ??
        ''
    );
  }, [pedidoSelecionado?.id]);

  const kpis = useMemo(() => {
    const pendentes = contarPedidosPendentesFilaCope(pedidos);
    const abertos = pedidos.filter((p) => !pedidoEstaFinalizado(p)).length;
    const comConflito = conflitosPorPedidoId.size;
    let sobreposicoes = 0;
    let silenciosas = 0;
    for (const analise of analisesPorPedidoId.values()) {
      if (analise.temSobreposicaoAcervo) sobreposicoes += 1;
      if (analise.ehAntiduplicidadeSilenciosa) silenciosas += 1;
    }
    const emColeta = pedidos.filter((p) => p.status === 'EM_COLETA').length;
    return { pendentes, abertos, comConflito, sobreposicoes, silenciosas, emColeta };
  }, [pedidos, conflitosPorPedidoId, analisesPorPedidoId]);

  // Guarda fail-closed imediata — nenhum dado da fila é renderizado sem autorização
  if (!autorizado || !usuarioAtual) {
    return (
      <section className="cope-workspace" aria-label="Fila COPE bloqueada">
        <div className="cope-container">
          <div className="fail-closed-banner cope-fail-closed-card" role="alert">
            <strong>Acesso bloqueado (fail-closed) à Fila COPE:</strong>{' '}
            {usuarioAtual
              ? `a sessão ${usuarioAtual.nome} (${LABEL_PERFIL[usuarioAtual.perfil]} · ${usuarioAtual.status_conta}) não possui permissão ativa em permissions.ts para gerenciar pedidos e liberações.`
              : 'nenhuma sessão ativa encontrada.'}{' '}
            Esta tentativa fora de escopo foi auditada para o painel ETIR.
            <div className="cope-fail-closed-actions">
              <button
                type="button"
                className="btn-primary-compact"
                onClick={onVoltarCatalogo}
              >
                Voltar ao Catálogo &amp; Mapa
              </button>
            </div>
          </div>
        </div>
      </section>
    );
  }

  const limparFiltros = () => {
    setBusca('');
    setFiltroStatus('TODOS');
    setFiltroModalidade('TODAS');
    setFiltroPrioridade('TODAS');
    setFiltroOrgao('TODOS');
    setFiltroSensor('TODOS');
    setFiltroSobreposicao('TODOS');
    setOrdenacao('PRIORIDADE_CONCORRENTE');
  };

  const finalizado = pedidoSelecionado ? pedidoEstaFinalizado(pedidoSelecionado) : true;
  const cenaReferenciaLiberacao =
    pedidoSelecionado?.cena_referencia_id
      ? cenasPorId.get(pedidoSelecionado.cena_referencia_id)
      : undefined;

  const cenasDisponiveisAcervo = (() => {
    if (!pedidoSelecionado) return [];
    const sobrepostas = analiseSelecionada?.cenasSobrepostas.map((s) => s.cena) ?? [];
    if (!listarTodasCenasAcervo && sobrepostas.length > 0) {
      return sobrepostas;
    }
    const idsSobrepostos = new Set(sobrepostas.map((c) => c.id));
    const demais = cenas.filter((c) => !idsSobrepostos.has(c.id));
    return [...sobrepostas, ...demais];
  })();

  const cenaEntregueSelecionadaId = pedidoSelecionado
    ? pedidoSelecionado.cenas_vinculadas_ids[0] ??
      ((pedidoSelecionado.status === 'ENTREGUE' ||
        pedidoSelecionado.status === 'ATENDIDO_ACERVO') &&
      pedidoSelecionado.cena_referencia_id
        ? pedidoSelecionado.cena_referencia_id
        : undefined)
    : undefined;
  const cenaEntregueSelecionada = cenaEntregueSelecionadaId
    ? cenasPorId.get(cenaEntregueSelecionadaId)
    : undefined;

  const cenaAcervoMarcada = cenaAcervoSelecionadaId
    ? cenasPorId.get(cenaAcervoSelecionadaId)
    : undefined;

  const handleAtualizarOrdemZona3 = async () => {
    if (!pedidoSelecionado || !onConsultarOrdemZona3 || carregandoOrdemZona3) return;
    setErroOrdemZona3(null);
    setCarregandoOrdemZona3(true);
    try {
      const res = await onConsultarOrdemZona3(pedidoSelecionado.id);
      if (!res.ok) {
        setErroOrdemZona3(res.erro ?? 'Não foi possível consultar a ordem Zona 3.');
        return;
      }
      setOrdemZona3(res.statusOrdem ?? null);
    } finally {
      setCarregandoOrdemZona3(false);
    }
  };

  const handleConfirmarAprovarLiberacao = async () => {
    if (!pedidoSelecionado || acaoEmAndamento) return;
    setErroLiberacao(null);
    setAcaoEmAndamento('APROVAR_LIBERACAO');
    try {
      const res = await Promise.resolve(
        onAprovarLiberacaoPedido(
          pedidoSelecionado.id,
          observacaoLiberacao.trim() || undefined
        )
      );
      if (!res.ok) {
        setErroLiberacao(res.erro ?? 'Não foi possível aprovar a liberação.');
        return;
      }
      setObservacaoLiberacao('');
    } finally {
      setAcaoEmAndamento(null);
    }
  };

  const handleConfirmarAtenderAcervo = async () => {
    if (!pedidoSelecionado || acaoEmAndamento) return;
    setErroAcervo(null);
    if (!cenaAcervoSelecionadaId) {
      setErroAcervo('Selecione uma cena existente do acervo para vincular ao pedido.');
      return;
    }
    setAcaoEmAndamento('ATENDER_ACERVO');
    try {
      const res = await Promise.resolve(
        onAtenderPedidoPeloAcervo(
          pedidoSelecionado.id,
          cenaAcervoSelecionadaId,
          observacaoAcervo.trim() || undefined
        )
      );
      if (!res.ok) {
        setErroAcervo(res.erro ?? 'Não foi possível atender pelo acervo.');
        return;
      }
      setObservacaoAcervo('');
    } finally {
      setAcaoEmAndamento(null);
    }
  };

  const handleAplicarSistemaRecomendado = async () => {
    if (!pedidoSelecionado || acaoEmAndamento) return;
    setErroEsteira(null);
    if (!sistemaSelecionadoId) {
      setErroEsteira('Selecione um sistema espacial ativo antes de aplicar.');
      return;
    }
    setAcaoEmAndamento('DEFINIR_SISTEMA');
    try {
      const res = await Promise.resolve(
        onDefinirSistemaAtendimento(
          pedidoSelecionado.id,
          sistemaSelecionadoId,
          observacaoEsteira.trim() ||
            decisaoSensor?.parecerConsolidado ||
            undefined
        )
      );
      if (!res.ok) {
        setErroEsteira(res.erro ?? 'Não foi possível definir o sistema de atendimento.');
        return;
      }
      setObservacaoEsteira('');
    } finally {
      setAcaoEmAndamento(null);
    }
  };

  const handleAvancarEtapa = async (
    proximoStatus: 'TRIAGEM' | 'APROVADO' | 'EM_COLETA'
  ) => {
    if (!pedidoSelecionado || acaoEmAndamento) return;
    setErroEsteira(null);
    if (
      (proximoStatus === 'APROVADO' || proximoStatus === 'EM_COLETA') &&
      !sistemaSelecionadoId
    ) {
      setErroEsteira('Selecione o sistema espacial ativo de atendimento para avançar.');
      return;
    }
    setAcaoEmAndamento(`AVANCAR_${proximoStatus}`);
    try {
      const res = await Promise.resolve(
        onAvancarStatusStapi(
          pedidoSelecionado.id,
          proximoStatus,
          sistemaSelecionadoId || undefined,
          observacaoEsteira.trim() || undefined
        )
      );
      if (!res.ok) {
        setErroEsteira(res.erro ?? 'Não foi possível avançar o status STAPI.');
        return;
      }
      setObservacaoEsteira('');
    } finally {
      setAcaoEmAndamento(null);
    }
  };

  const handleSubmitRepriorizacao = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!pedidoSelecionado || acaoEmAndamento) return;
    setErroPrioridade(null);

    if (novaPrioridade === pedidoSelecionado.prioridade) {
      setErroPrioridade(
        'Escolha uma prioridade diferente da atual para registrar a repriorização.'
      );
      return;
    }
    if (justificativaPrioridade.trim().length < 10) {
      setErroPrioridade(
        'A justificativa operacional é obrigatória (mínimo de 10 caracteres).'
      );
      return;
    }

    setAcaoEmAndamento('REPRIORIZAR');
    try {
      const res = await Promise.resolve(
        onRepriorizarPedido(
          pedidoSelecionado.id,
          novaPrioridade,
          justificativaPrioridade.trim()
        )
      );
      if (!res.ok) {
        setErroPrioridade(res.erro ?? 'Não foi possível repriorizar o pedido.');
        return;
      }
      setJustificativaPrioridade('');
    } finally {
      setAcaoEmAndamento(null);
    }
  };

  const handleSubmitRejeicao = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!pedidoSelecionado || acaoEmAndamento) return;
    setErroRejeicao(null);

    if (motivoRejeicao.trim().length < 10) {
      setErroRejeicao(
        'O motivo formal da rejeição é obrigatório (mínimo de 10 caracteres).'
      );
      return;
    }

    setAcaoEmAndamento('REJEITAR');
    try {
      const res = await Promise.resolve(
        onRejeitarPedido(pedidoSelecionado.id, motivoRejeicao.trim())
      );
      if (!res.ok) {
        setErroRejeicao(res.erro ?? 'Não foi possível rejeitar o pedido.');
        return;
      }
      setMotivoRejeicao('');
    } finally {
      setAcaoEmAndamento(null);
    }
  };

  const historicoReverso = pedidoSelecionado
    ? [...pedidoSelecionado.historico].reverse()
    : [];

  return (
    <section
      className="cope-workspace"
      aria-label="Módulo D — Fila do Engenheiro COPE"
    >
      <div className="cope-container">
        <header className="orders-header">
          <div>
            <div className="details-badges-row">
              <span className="badge-eo badge-stac">Módulo D · Operação COPE</span>
              <span className="badge-eo badge-sensor">
                Triagem, Concorrência, Antiduplicidade Silenciosa &amp; Ingestão STAC
              </span>
            </div>
            <h2 className="orders-title">Fila do Engenheiro COPE</h2>
            <p className="orders-subtitle">
              Gerencie demandas concorrentes, aprove liberações de cenas RESTRITA, evite coletas
              duplicadas e execute a ingestão simulada na esteira STAPI.
            </p>
          </div>
          <div className="cope-header-note sidebar-header-actions">
            {modoApi && onRecarregarFila && (
              <button
                type="button"
                className="btn-card-action"
                disabled={carregandoFila}
                onClick={onRecarregarFila}
              >
                {carregandoFila ? 'Atualizando...' : 'Atualizar Fila'}
              </button>
            )}
            <span className="badge-eo badge-sensor">
              Operador: {usuarioAtual.nome} ({LABEL_PERFIL[usuarioAtual.perfil]})
            </span>
          </div>
        </header>

        {modoApi && carregandoFila && (
          <div className="sidebar-loading-pill" role="status">
            Sincronizando Fila COPE com /api/v1/fila-cope...
          </div>
        )}

        <div className="orders-kpi-row">
          <div className="kpi-card">
            <span className="kpi-label">Pendentes de Triagem / Aprovação</span>
            <strong className="kpi-value">{kpis.pendentes}</strong>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">Demandas Concorrentes em Aberto</span>
            <strong className="kpi-value">
              {kpis.abertos}{' '}
              <span className="kpi-inline-meta">({kpis.comConflito} em conflito)</span>
            </strong>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">Sobreposições / Silenciosas</span>
            <strong className="kpi-value">
              {kpis.sobreposicoes}{' '}
              <span className="kpi-inline-meta">({kpis.silenciosas} silenciosa(s))</span>
            </strong>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">Em Coleta Orbital (EM_COLETA)</span>
            <strong className="kpi-value">{kpis.emColeta}</strong>
          </div>
        </div>

        {/* Barra de Filtros e Ordenação */}
        <div className="cope-filters-panel">
          <div className="cope-filters-grid">
            <div className="filter-group cope-search-col">
              <label htmlFor="cope-busca" className="filter-label">
                Buscar protocolo, missão, órgão, solicitante ou STAC ID
              </label>
              <input
                id="cope-busca"
                type="search"
                className="eo-input"
                placeholder="Ex.: COPE-2026-0003, Ana, Defesa Civil, SAR_MT..."
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
              />
            </div>

            <div className="filter-group">
              <label htmlFor="cope-status" className="filter-label">
                Status STAPI / Interno
              </label>
              <select
                id="cope-status"
                className="eo-select"
                value={filtroStatus}
                onChange={(e) => setFiltroStatus(e.target.value as FiltroStatusFila)}
              >
                <option value="TODOS">Todos os status</option>
                <option value="PENDENTES_TRIAGEM_APROVACAO">
                  Pendentes (SOLICITADO / TRIAGEM / AGUARD. LIB.)
                </option>
                <optgroup label="Agrupamento STAPI">
                  <option value="STAPI:pending">STAPI: pending</option>
                  <option value="STAPI:accepted">STAPI: accepted</option>
                  <option value="STAPI:running">STAPI: running</option>
                  <option value="STAPI:completed">STAPI: completed</option>
                  <option value="STAPI:rejected">STAPI: rejected</option>
                </optgroup>
                <optgroup label="Status Interno">
                  {(Object.keys(LABEL_STATUS_PEDIDO) as StatusPedido[]).map((st) => (
                    <option key={st} value={st}>
                      {LABEL_STATUS_PEDIDO[st]}
                    </option>
                  ))}
                </optgroup>
              </select>
            </div>

            <div className="filter-group">
              <label htmlFor="cope-modalidade" className="filter-label">
                Modalidade
              </label>
              <select
                id="cope-modalidade"
                className="eo-select"
                value={filtroModalidade}
                onChange={(e) =>
                  setFiltroModalidade(e.target.value as 'TODAS' | ModalidadePedido)
                }
              >
                <option value="TODAS">Todas as modalidades</option>
                <option value="NOVA_COLETA">{LABEL_MODALIDADE_PEDIDO.NOVA_COLETA}</option>
                <option value="ATENDIMENTO_ACERVO">
                  {LABEL_MODALIDADE_PEDIDO.ATENDIMENTO_ACERVO}
                </option>
                <option value="LIBERACAO_ACESSO">
                  {LABEL_MODALIDADE_PEDIDO.LIBERACAO_ACESSO}
                </option>
              </select>
            </div>

            <div className="filter-group">
              <label htmlFor="cope-prioridade" className="filter-label">
                Urgência operacional
              </label>
              <select
                id="cope-prioridade"
                className="eo-select"
                value={filtroPrioridade}
                onChange={(e) =>
                  setFiltroPrioridade(e.target.value as 'TODAS' | PrioridadePedido)
                }
              >
                <option value="TODAS">Todas</option>
                {(['CRITICA', 'ALTA', 'MEDIA', 'BAIXA'] as PrioridadePedido[]).map((p) => (
                  <option key={p} value={p}>
                    {LABEL_PRIORIDADE_CURTA[p]}
                  </option>
                ))}
              </select>
            </div>

            <div className="filter-group">
              <label htmlFor="cope-orgao" className="filter-label">
                Órgão demandante
              </label>
              <select
                id="cope-orgao"
                className="eo-select"
                value={filtroOrgao}
                onChange={(e) => setFiltroOrgao(e.target.value)}
              >
                <option value="TODOS">Todos os órgãos</option>
                {orgaosDisponiveis.map((orgao) => (
                  <option key={orgao} value={orgao}>
                    {orgao}
                  </option>
                ))}
              </select>
            </div>

            <div className="filter-group">
              <label htmlFor="cope-sensor" className="filter-label">
                Tecnologia / Sensor
              </label>
              <select
                id="cope-sensor"
                className="eo-select"
                value={filtroSensor}
                onChange={(e) =>
                  setFiltroSensor(e.target.value as 'TODOS' | TipoSensor)
                }
              >
                <option value="TODOS">Todos</option>
                <option value="SAR">{LABEL_SENSOR.SAR}</option>
                <option value="OPTICO">{LABEL_SENSOR.OPTICO}</option>
                <option value="COMERCIAL">{LABEL_SENSOR.COMERCIAL}</option>
              </select>
            </div>

            <div className="filter-group">
              <label htmlFor="cope-sobreposicao" className="filter-label">
                Sobreposição com Acervo
              </label>
              <select
                id="cope-sobreposicao"
                className="eo-select"
                value={filtroSobreposicao}
                onChange={(e) =>
                  setFiltroSobreposicao(e.target.value as FiltroSobreposicao)
                }
              >
                <option value="TODOS">Todas</option>
                <option value="ANTIDUPLICIDADE_SILENCIOSA">
                  Antiduplicidade Silenciosa (RESTRITA)
                </option>
                <option value="COM_SOBREPOSICAO">Com sobreposição no acervo</option>
                <option value="SEM_SOBREPOSICAO">Sem sobreposição</option>
              </select>
            </div>

            <div className="filter-group">
              <label htmlFor="cope-ordenacao" className="filter-label">
                Ordenar fila por
              </label>
              <select
                id="cope-ordenacao"
                className="eo-select"
                value={ordenacao}
                onChange={(e) => setOrdenacao(e.target.value as CriterioOrdenacao)}
              >
                <option value="PRIORIDADE_CONCORRENTE">
                  Prioridade concorrente / Silenciosas
                </option>
                <option value="ATUALIZACAO_RECENTE">Atualização mais recente</option>
                <option value="CRIACAO_ANTIGA">Mais antigos primeiro (FIFO)</option>
                <option value="FIM_JANELA_PROXIMO">Fim de janela mais próximo</option>
                <option value="STATUS_STAPI">Status STAPI</option>
              </select>
            </div>
          </div>

          <div className="cope-filters-footer">
            <span className="muted-note">
              Exibindo {pedidosFiltrados.length} de {pedidos.length} pedido(s) na fila
            </span>
            <button type="button" className="btn-clear-filters" onClick={limparFiltros}>
              Limpar filtros
            </button>
          </div>
        </div>

        {/* Grade Mestre-Detalhe */}
        <div className="cope-queue-grid">
          <div className="cope-queue-list" aria-label="Lista de pedidos filtrados na fila COPE">
            {pedidosFiltrados.length === 0 ? (
              <div className="sidebar-empty">
                Nenhum pedido encontrado para os filtros atuais. Clique em{' '}
                <strong>Limpar filtros</strong> para visualizar toda a fila.
              </div>
            ) : (
              pedidosFiltrados.map((pedido) => {
                const solicitante = usuariosPorId.get(pedido.solicitante_id);
                const { orgaoDemandante } = extrairOrgaoEFinalidade(
                  pedido.descricao,
                  solicitante?.orgao ?? 'Órgão não informado'
                );
                const analise = analisesPorPedidoId.get(pedido.id);
                const conflito = conflitosPorPedidoId.get(pedido.id);
                const selecionado = pedido.id === pedidoSelecionado?.id;

                return (
                  <button
                    key={pedido.id}
                    type="button"
                    className={`cope-queue-item ${
                      selecionado ? 'cope-queue-item-active' : ''
                    } ${
                      analise?.ehAntiduplicidadeSilenciosa
                        ? 'cope-queue-item-silent'
                        : ''
                    }`}
                    onClick={() => setPedidoSelecionadoId(pedido.id)}
                  >
                    <div className="cope-item-badges">
                      <span className="badge-eo badge-protocolo mono">{pedido.codigo}</span>
                      <span className={`badge-eo ${classeStatusPedido(pedido.status)}`}>
                        {LABEL_STATUS_PEDIDO[pedido.status]}
                      </span>
                      <span className="badge-eo badge-sensor mono">
                        STAPI: {LABEL_STAPI_STATUS[pedido.stapi_order_status]}
                      </span>
                      <span className={`badge-eo ${classePrioridade(pedido.prioridade)}`}>
                        {LABEL_PRIORIDADE_CURTA[pedido.prioridade]}
                      </span>
                    </div>

                    <div className="cope-item-title">{pedido.titulo}</div>

                    <div className="cope-item-meta">
                      <span>{LABEL_MODALIDADE_PEDIDO[pedido.modalidade]}</span>
                      <span>·</span>
                      <span>{LABEL_SENSOR[pedido.tipo_sensor]}</span>
                      <span>·</span>
                      <span>
                        {formatarDataCurtaPtBr(pedido.janela_inicio)} –{' '}
                        {formatarDataCurtaPtBr(pedido.janela_fim)}
                      </span>
                    </div>

                    <div className="cope-item-meta">
                      <span>{orgaoDemandante}</span>
                      {solicitante && (
                        <>
                          <span>·</span>
                          <span>{solicitante.nome}</span>
                        </>
                      )}
                    </div>

                    <div className="cope-item-flags">
                      {solicitante?.escopo_descoberta_restrita === 'SILENCIOSO' && (
                        <span className="badge-eo badge-sensor">Escopo: SILENCIOSO</span>
                      )}
                      {analise?.ehAntiduplicidadeSilenciosa && (
                        <span className="badge-eo badge-restricted">
                          ANTIDUPLICIDADE SILENCIOSA (RESTRITA)
                        </span>
                      )}
                      {analise && analise.cenasSobrepostas.length > 0 && (
                        <span className="badge-eo badge-amber-dashed">
                          SOBREPOSIÇÃO ACERVO ({analise.cenasSobrepostas.length})
                        </span>
                      )}
                      {conflito && (
                        <span className="badge-eo badge-stac">
                          CONCORRÊNCIA ({conflito.codigosConcorrentes.length})
                        </span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          <div className="cope-workbench" aria-label="Bancada de triagem do pedido selecionado">
            {!pedidoSelecionado ? (
              <div className="sidebar-empty">
                Selecione um pedido na coluna à esquerda para realizar triagem, priorização,
                liberação de cena RESTRITA ou ingestão simulada.
              </div>
            ) : (
              <>
                {/* Cabeçalho e Metadados do Pedido */}
                <section className="cope-section-card">
                  <div className="order-card-top">
                    <div className="order-badges">
                      <span className="badge-eo badge-protocolo mono">
                        {pedidoSelecionado.codigo}
                      </span>
                      <span
                        className={`badge-eo ${classeStatusPedido(pedidoSelecionado.status)}`}
                      >
                        {LABEL_STATUS_PEDIDO[pedidoSelecionado.status]}
                      </span>
                      <span className="badge-eo badge-sensor mono">
                        STAPI: {LABEL_STAPI_STATUS[pedidoSelecionado.stapi_order_status]}
                      </span>
                      <span
                        className={`badge-eo ${classePrioridade(pedidoSelecionado.prioridade)}`}
                      >
                        Prioridade {LABEL_PRIORIDADE_CURTA[pedidoSelecionado.prioridade]}
                      </span>
                      <span className="badge-eo badge-sensor">
                        {LABEL_MODALIDADE_PEDIDO[pedidoSelecionado.modalidade]}
                      </span>
                    </div>
                    <span className="muted-note">
                      Atualizado em {formatarDataHoraPtBr(pedidoSelecionado.atualizado_em)}
                    </span>
                  </div>

                  <h3 className="order-card-title">{pedidoSelecionado.titulo}</h3>
                  <p className="order-card-desc">
                    {
                      extrairOrgaoEFinalidade(
                        pedidoSelecionado.descricao,
                        solicitanteSelecionado?.orgao ?? 'Órgão não informado'
                      ).finalidade
                    }
                  </p>

                  <dl className="order-meta-grid">
                    <div className="order-meta-item">
                      <dt>Órgão demandante / Solicitante</dt>
                      <dd>
                        {
                          extrairOrgaoEFinalidade(
                            pedidoSelecionado.descricao,
                            solicitanteSelecionado?.orgao ?? 'Órgão não informado'
                          ).orgaoDemandante
                        }
                        {solicitanteSelecionado && (
                          <>
                            {' · '}
                            {solicitanteSelecionado.nome} (
                            {LABEL_PERFIL[solicitanteSelecionado.perfil]} ·{' '}
                            {solicitanteSelecionado.escopo_descoberta_restrita})
                          </>
                        )}
                      </dd>
                    </div>

                    <div className="order-meta-item">
                      <dt>Tecnologia / Sistema alocado</dt>
                      <dd>
                        {LABEL_SENSOR[pedidoSelecionado.tipo_sensor]}
                        {pedidoSelecionado.sistema_preferencial_id
                          ? ` · ${
                              sistemasPorId.get(pedidoSelecionado.sistema_preferencial_id)
                                ?.sigla ?? pedidoSelecionado.sistema_preferencial_id
                            }`
                          : ' · Sistema não definido'}
                        {pedidoSelecionado.max_nuvens_pct !== undefined
                          ? ` · Máx. ${pedidoSelecionado.max_nuvens_pct}% nuvens`
                          : ''}
                      </dd>
                    </div>

                    <div className="order-meta-item">
                      <dt>Janela temporal</dt>
                      <dd>
                        {formatarDataCurtaPtBr(pedidoSelecionado.janela_inicio)} até{' '}
                        {formatarDataCurtaPtBr(pedidoSelecionado.janela_fim)}
                      </dd>
                    </div>

                    <div className="order-meta-item">
                      <dt>BBox da AOI</dt>
                      <dd className="mono">{formatarBBox(pedidoSelecionado.bbox)}</dd>
                    </div>
                  </dl>

                  {pedidoSelecionado.justificativa_duplicidade && (
                    <div className="inline-alert inline-alert-muted">
                      <strong>Justificativa de exceção do solicitante:</strong>{' '}
                      {pedidoSelecionado.justificativa_duplicidade}
                    </div>
                  )}

                  <div className="order-card-actions">
                    <button
                      type="button"
                      className="btn-card-action"
                      onClick={() => onVerAoiNoMapa(pedidoSelecionado)}
                    >
                      Ver AOI no Mapa
                    </button>
                    {cenaEntregueSelecionada && (
                      <>
                        <button
                          type="button"
                          className="btn-card-action"
                          onClick={() => onAbrirCenaNoMapa(cenaEntregueSelecionada.id)}
                        >
                          Abrir Cena no Mapa ({cenaEntregueSelecionada.stac_id})
                        </button>
                        <button
                          type="button"
                          className="btn-primary-compact"
                          onClick={() =>
                            onAbrirEntregasCena(
                              cenaEntregueSelecionada.id,
                              pedidoSelecionado.bbox,
                              pedidoSelecionado.codigo
                            )
                          }
                        >
                          Entregas Otimizadas
                        </button>
                      </>
                    )}
                  </div>
                </section>

                {/* Seção 1 — Triagem de Antiduplicidade Silenciosa e Liberação de Cena RESTRITA */}
                <section className="cope-section-card">
                  <div className="cope-section-header">
                    <h4 className="section-subtitle">
                      1. Triagem de Antiduplicidade Silenciosa &amp; Liberação de Cena RESTRITA
                    </h4>
                    <span className="muted-note">
                      Reclassificação de cenas existentes (ABERTA ↔ RESTRITA) é exclusiva do ADMIN
                      no detalhe da cena.
                    </span>
                  </div>

                  {pedidoSelecionado.modalidade === 'LIBERACAO_ACESSO' ? (
                    <div className="cope-stack">
                      {cenaReferenciaLiberacao ? (
                        <div className="cope-scene-summary-box">
                          <div className="cope-item-badges">
                            <span
                              className={`badge-eo ${
                                cenaReferenciaLiberacao.classificacao === 'ABERTA'
                                  ? 'badge-open'
                                  : 'badge-restricted'
                              }`}
                            >
                              {cenaReferenciaLiberacao.classificacao} (somente leitura)
                            </span>
                            <span className="badge-eo badge-sensor">
                              {LABEL_SENSOR[cenaReferenciaLiberacao.tipo_sensor]}
                            </span>
                            <span className="badge-eo badge-stac mono">
                              {cenaReferenciaLiberacao.stac_id}
                            </span>
                          </div>
                          <div className="cope-scene-title">
                            {cenaReferenciaLiberacao.titulo}
                          </div>
                          <div className="cope-item-meta">
                            <span>{cenaReferenciaLiberacao.regiao_label}</span>
                            <span>·</span>
                            <span>GSD {cenaReferenciaLiberacao.resolucao_m} m</span>
                            <span>·</span>
                            <span>
                              {formatarDataCurtaPtBr(cenaReferenciaLiberacao.data_aquisicao)}
                            </span>
                          </div>
                          <code className="checksum-value mono">
                            {cenaReferenciaLiberacao.sha256_mock}
                          </code>
                          <div className="cope-item-meta">
                            <span>
                              Situação da autorização para{' '}
                              <strong>
                                {solicitanteSelecionado?.nome ?? pedidoSelecionado.solicitante_id}
                              </strong>
                              :{' '}
                              {solicitanteSelecionado?.cenas_restritas_autorizadas_ids.includes(
                                cenaReferenciaLiberacao.id
                              )
                                ? 'AUTORIZADA (desbloqueada)'
                                : 'PENDENTE DE LIBERAÇÃO'}
                            </span>
                          </div>
                          <div>
                            <button
                              type="button"
                              className="btn-card-action"
                              onClick={() => onAbrirCenaNoMapa(cenaReferenciaLiberacao.id)}
                            >
                              Abrir Cena no Mapa
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="inline-alert inline-alert-error">
                          Cena de referência não localizada no acervo.
                        </div>
                      )}

                      {!finalizado && cenaReferenciaLiberacao && (
                        <div className="cope-stack">
                          <div className="filter-group">
                            <label htmlFor="cope-obs-lib" className="filter-label">
                              Despacho de liberação (opcional)
                            </label>
                            <textarea
                              id="cope-obs-lib"
                              className="eo-textarea"
                              rows={2}
                              placeholder="Ex.: Liberação pontual concedida para apoio à Defesa Civil..."
                              value={observacaoLiberacao}
                              onChange={(e) => setObservacaoLiberacao(e.target.value)}
                            />
                          </div>

                          {erroLiberacao && (
                            <div className="inline-alert inline-alert-error" role="alert">
                              {erroLiberacao}
                            </div>
                          )}

                          <div className="cope-actions-row">
                            <button
                              type="button"
                              className="btn-primary-solid"
                              onClick={handleConfirmarAprovarLiberacao}
                            >
                              Aprovar Liberação de Acesso e Entregar Cena RESTRITA
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="cope-stack">
                      {analiseSelecionada?.ehAntiduplicidadeSilenciosa && (
                        <div className="inline-alert inline-alert-amber" role="status">
                          <strong>Antiduplicidade Silenciosa detectada:</strong> o solicitante está
                          em escopo <code>SILENCIOSO</code> e não visualizou a cena{' '}
                          <code>RESTRITA</code> existente ao abrir esta <code>NOVA_COLETA</code>.
                          Você pode atender pelo acervo para evitar coleta duplicada.
                        </div>
                      )}

                      {analiseSelecionada && analiseSelecionada.cenasSobrepostas.length > 0 ? (
                        <div className="cope-item-meta">
                          <strong>
                            {analiseSelecionada.cenasSobrepostas.length} cena(s) com sobreposição
                            interna na AOI
                          </strong>
                          {analiseSelecionada.cenasRestritasOcultasAoSolicitante.length > 0 && (
                            <span>
                              {' '}
                              ({analiseSelecionada.cenasRestritasOcultasAoSolicitante.length}{' '}
                              RESTRITA(s) oculta(s) ao solicitante)
                            </span>
                          )}
                        </div>
                      ) : (
                        <div className="inline-alert inline-alert-muted">
                          Nenhuma cena existente no acervo intersecta a AOI deste pedido.
                        </div>
                      )}

                      {!finalizado && (
                        <>
                          <div className="cope-toggle-row">
                            <label className="cope-checkbox-inline">
                              <input
                                type="checkbox"
                                checked={listarTodasCenasAcervo}
                                onChange={(e) => setListarTodasCenasAcervo(e.target.checked)}
                              />
                              <span>Listar também demais cenas do acervo</span>
                            </label>
                          </div>

                          {cenasDisponiveisAcervo.length > 0 && (
                            <div className="antidup-scene-list">
                              {cenasDisponiveisAcervo.map((cena) => {
                                const infoSobreposta = analiseSelecionada?.cenasSobrepostas.find(
                                  (s) => s.cena.id === cena.id
                                );
                                return (
                                  <div key={cena.id} className="cope-acervo-option-row">
                                    <label className="antidup-scene-option cope-acervo-radio">
                                      <input
                                        type="radio"
                                        name={`cena-acervo-${pedidoSelecionado.id}`}
                                        value={cena.id}
                                        checked={cenaAcervoSelecionadaId === cena.id}
                                        onChange={() => setCenaAcervoSelecionadaId(cena.id)}
                                      />
                                      <div className="antidup-scene-meta">
                                        <div className="cope-item-badges">
                                          <span className="mono">
                                            <strong>{cena.stac_id}</strong>
                                          </span>
                                          <span
                                            className={`badge-eo ${
                                              cena.classificacao === 'ABERTA'
                                                ? 'badge-open'
                                                : 'badge-restricted'
                                            }`}
                                          >
                                            {cena.classificacao}
                                          </span>
                                          <span className="badge-eo badge-sensor">
                                            {LABEL_SENSOR[cena.tipo_sensor]}
                                          </span>
                                          {infoSobreposta?.ocultaAoSolicitante &&
                                            cena.classificacao === 'RESTRITA' && (
                                              <span className="badge-eo badge-amber-dashed">
                                                Oculta ao solicitante
                                              </span>
                                            )}
                                          {infoSobreposta?.dentroDaJanela && (
                                            <span className="badge-eo badge-stac">
                                              Na janela
                                            </span>
                                          )}
                                        </div>
                                        <span>
                                          {cena.titulo} · {cena.regiao_label} · GSD{' '}
                                          {cena.resolucao_m} m ·{' '}
                                          {formatarDataCurtaPtBr(cena.data_aquisicao)}
                                        </span>
                                        <code className="checksum-value mono">
                                          {cena.sha256_mock}
                                        </code>
                                      </div>
                                    </label>
                                    <button
                                      type="button"
                                      className="btn-card-action"
                                      onClick={() => onAbrirCenaNoMapa(cena.id)}
                                    >
                                      Ver no Mapa
                                    </button>
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          {cenaAcervoMarcada?.classificacao === 'RESTRITA' && (
                            <div className="inline-alert inline-alert-amber">
                              A cena selecionada é <strong>RESTRITA</strong>: ao atender pelo
                              acervo, o sistema também incluirá <code>{cenaAcervoMarcada.id}</code>{' '}
                              em <code>cenas_restritas_autorizadas_ids</code> do solicitante para
                              viabilizar a entrega.
                            </div>
                          )}

                          <div className="filter-group">
                            <label htmlFor="cope-obs-acervo" className="filter-label">
                              Nota técnica de atendimento pelo acervo (opcional)
                            </label>
                            <textarea
                              id="cope-obs-acervo"
                              className="eo-textarea"
                              rows={2}
                              placeholder="Ex.: Cena existente atende requisitos de GSD e cobertura temporal."
                              value={observacaoAcervo}
                              onChange={(e) => setObservacaoAcervo(e.target.value)}
                            />
                          </div>

                          {erroAcervo && (
                            <div className="inline-alert inline-alert-error" role="alert">
                              {erroAcervo}
                            </div>
                          )}

                          <div className="cope-actions-row">
                            <button
                              type="button"
                              className="btn-primary-solid"
                              disabled={!cenaAcervoSelecionadaId}
                              onClick={handleConfirmarAtenderAcervo}
                            >
                              Atender pelo Acervo e Concluir (ENTREGUE)
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </section>

                {/* Seção 2 — Painel de Apoio à Decisão de Sensor */}
                {decisaoSensor && (
                  <section className="cope-section-card">
                    <div className="cope-section-header">
                      <h4 className="section-subtitle">
                        2. Apoio à Decisão — Encaminhamento de Sensor (SAR / Óptico / Comercial)
                      </h4>
                      <span className="badge-eo badge-stac">
                        Recomendado: {LABEL_SENSOR[decisaoSensor.sensorRecomendado]}
                      </span>
                    </div>

                    <div className="decision-context-grid">
                      <div className="order-meta-item">
                        <dt>Natureza da missão detectada</dt>
                        <dd>
                          {decisaoSensor.naturezaMissao.label}
                          <div className="muted-note">
                            {decisaoSensor.naturezaMissao.descricao}
                          </div>
                        </dd>
                      </div>
                      <div className="order-meta-item">
                        <dt>Meteorologia simulada na AOI</dt>
                        <dd>
                          {decisaoSensor.meteorologia.regiaoClimatica} ·{' '}
                          {decisaoSensor.meteorologia.nebulosidadePrevistaPct}% prevista
                          <div className="muted-note">
                            {decisaoSensor.meteorologia.condicaoResumo}
                          </div>
                        </dd>
                      </div>
                    </div>

                    <div className="clip-slider-box">
                      <div className="clip-slider-header">
                        <label htmlFor="cope-sim-nuvens" className="filter-label">
                          Simular nebulosidade prevista na AOI:{' '}
                          <strong>{decisaoSensor.nebulosidadeEfetivaPct}%</strong>
                        </label>
                        <button
                          type="button"
                          className="btn-card-action"
                          disabled={nebulosidadeOverridePct === null}
                          onClick={() => setNebulosidadeOverridePct(null)}
                        >
                          Restaurar clima regional
                        </button>
                      </div>
                      <input
                        id="cope-sim-nuvens"
                        type="range"
                        min={0}
                        max={100}
                        value={decisaoSensor.nebulosidadeEfetivaPct}
                        className="clip-range-input"
                        onChange={(e) => setNebulosidadeOverridePct(Number(e.target.value))}
                      />
                    </div>

                    <div className="decision-sensors-grid">
                      {decisaoSensor.avaliacoesPorSensor.map((av) => (
                        <div
                          key={av.tipoSensor}
                          className={`decision-sensor-card ${
                            av.status === 'RECOMENDADO' ? 'decision-sensor-recommended' : ''
                          }`}
                        >
                          <div className="cope-item-badges">
                            <strong>{LABEL_SENSOR[av.tipoSensor]}</strong>
                            <span className={`badge-eo ${classeStatusAdequacao(av.status)}`}>
                              {labelStatusAdequacao(av.status)}
                            </span>
                          </div>
                          <div className="cope-item-meta">
                            <span>{av.sistemasAtivos.length} sistema(s) ativo(s)</span>
                            <span>·</span>
                            <span>Carga orbital: {av.cargaOrbitalAtiva}</span>
                          </div>
                          {av.sistemaSugerido && (
                            <div className="muted-note mono">
                              Sugerido: {av.sistemaSugerido.sigla} ({av.sistemaSugerido.resolucao_m}{' '}
                              m)
                            </div>
                          )}
                          <p className="decision-sensor-parecer">{av.parecer}</p>
                        </div>
                      ))}
                    </div>

                    <div className="inline-alert inline-alert-cyan">
                      <strong>Parecer consolidado:</strong> {decisaoSensor.parecerConsolidado}
                    </div>

                    {!finalizado &&
                      (pedidoSelecionado.status === 'SOLICITADO' ||
                        pedidoSelecionado.status === 'TRIAGEM' ||
                        pedidoSelecionado.status === 'APROVADO') && (
                        <div className="cope-assign-row">
                          <div className="filter-group cope-assign-select">
                            <label htmlFor="cope-sistema-atendimento" className="filter-label">
                              Sistema Espacial de Atendimento
                            </label>
                            <select
                              id="cope-sistema-atendimento"
                              className="eo-select"
                              value={sistemaSelecionadoId}
                              onChange={(e) => setSistemaSelecionadoId(e.target.value)}
                            >
                              {sistemasAtivos.length === 0 ? (
                                <option value="">Nenhum sistema ativo</option>
                              ) : (
                                sistemasAtivos.map((sys) => (
                                  <option key={sys.id} value={sys.id}>
                                    {sys.sigla} — {sys.nome} ({LABEL_SENSOR[sys.tipo_sensor]} ·{' '}
                                    {sys.resolucao_m} m)
                                  </option>
                                ))
                              )}
                            </select>
                          </div>
                          <button
                            type="button"
                            className="btn-card-action"
                            disabled={!sistemaSelecionadoId}
                            onClick={handleAplicarSistemaRecomendado}
                          >
                            Aplicar Sistema / Encaminhamento
                          </button>
                        </div>
                      )}
                  </section>
                )}

                {/* Seção 3 — Esteira STAPI e Ingestão Simulada */}
                <section className="cope-section-card">
                  <div className="cope-section-header">
                    <h4 className="section-subtitle">
                      3. Esteira STAPI e Ingestão Simulada
                    </h4>
                    <span className="badge-eo badge-sensor mono">
                      STAPI: {LABEL_STAPI_STATUS[pedidoSelecionado.stapi_order_status]}
                    </span>
                  </div>

                  <div className="stapi-stepper" aria-label="Etapas STAPI do pedido">
                    {pedidoSelecionado.status === 'REJEITADO' ? (
                      <div className="stapi-rejected-pill">
                        Fluxo STAPI encerrado como REJEITADO (status: rejected)
                      </div>
                    ) : (
                      ETAPAS_STAPI.map((etapa, idx) => {
                        const etapaIdx = indiceEtapaAtual(pedidoSelecionado.status);
                        const concluida = idx < etapaIdx;
                        const atual = idx === etapaIdx;
                        const labelEtapa =
                          idx === 4 && pedidoSelecionado.status === 'ATENDIDO_ACERVO'
                            ? 'Atendido (Acervo)'
                            : idx === 1 && pedidoSelecionado.status === 'AGUARDANDO_LIBERACAO'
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

                  {modoApi &&
                    (pedidoSelecionado.status === 'EM_COLETA' ||
                      Boolean(pedidoSelecionado.ordem_externa_zona3_id)) && (
                      <div className="inline-alert inline-alert-cyan">
                        <div className="cope-section-header">
                          <strong>Monitoramento da Ordem na Zona 3</strong>
                          {onConsultarOrdemZona3 && (
                            <button
                              type="button"
                              className="btn-card-action"
                              disabled={carregandoOrdemZona3}
                              onClick={() => void handleAtualizarOrdemZona3()}
                            >
                              {carregandoOrdemZona3
                                ? 'Consultando...'
                                : 'Atualizar Ordem Zona 3'}
                            </button>
                          )}
                        </div>
                        {erroOrdemZona3 && (
                          <div className="muted-note">{erroOrdemZona3}</div>
                        )}
                        {ordemZona3 ? (
                          <div className="muted-note mono">
                            Ordem: {ordemZona3.ordem_externa_id} · STAPI:{' '}
                            {ordemZona3.status_stapi} · Progresso:{' '}
                            {ordemZona3.progresso_pct}%
                            {ordemZona3.referencia_bruta_zona3
                              ? ` · Ref. Zona 3: ${ordemZona3.referencia_bruta_zona3}`
                              : ''}
                          </div>
                        ) : (
                          !carregandoOrdemZona3 && (
                            <div className="muted-note mono">
                              ID Ordem Zona 3:{' '}
                              {pedidoSelecionado.ordem_externa_zona3_id ??
                                'aguardando consulta'}
                            </div>
                          )
                        )}
                      </div>
                    )}

                  {!finalizado && pedidoSelecionado.modalidade === 'NOVA_COLETA' && (
                    <div className="cope-stack">
                      <div className="form-grid-2">
                        <div className="filter-group">
                          <label htmlFor="cope-esteira-sistema" className="filter-label">
                            Sistema Espacial da Etapa
                          </label>
                          <select
                            id="cope-esteira-sistema"
                            className="eo-select"
                            value={sistemaSelecionadoId}
                            onChange={(e) => setSistemaSelecionadoId(e.target.value)}
                          >
                            {sistemasAtivos.length === 0 ? (
                              <option value="">Nenhum sistema ativo</option>
                            ) : (
                              sistemasAtivos.map((sys) => (
                                <option key={sys.id} value={sys.id}>
                                  {sys.sigla} — {sys.nome} ({LABEL_SENSOR[sys.tipo_sensor]})
                                </option>
                              ))
                            )}
                          </select>
                        </div>

                        <div className="filter-group">
                          <label htmlFor="cope-esteira-obs" className="filter-label">
                            Observação técnica da transição (opcional)
                          </label>
                          <input
                            id="cope-esteira-obs"
                            type="text"
                            className="eo-input"
                            placeholder="Ex.: Passagem confirmada na grade orbital..."
                            value={observacaoEsteira}
                            onChange={(e) => setObservacaoEsteira(e.target.value)}
                          />
                        </div>
                      </div>

                      {erroEsteira && (
                        <div className="inline-alert inline-alert-error" role="alert">
                          {erroEsteira}
                        </div>
                      )}

                      <div className="cope-actions-row">
                        {pedidoSelecionado.status === 'SOLICITADO' && (
                          <button
                            type="button"
                            className="btn-primary-solid"
                            onClick={() => handleAvancarEtapa('TRIAGEM')}
                          >
                            Iniciar Triagem Técnica (SOLICITADO → TRIAGEM)
                          </button>
                        )}
                        {pedidoSelecionado.status === 'TRIAGEM' && (
                          <button
                            type="button"
                            className="btn-primary-solid"
                            disabled={!sistemaSelecionadoId}
                            onClick={() => handleAvancarEtapa('APROVADO')}
                          >
                            Aprovar Programação Orbital (TRIAGEM → APROVADO)
                          </button>
                        )}
                        {pedidoSelecionado.status === 'APROVADO' && (
                          <button
                            type="button"
                            className="btn-primary-solid"
                            disabled={!sistemaSelecionadoId}
                            onClick={() => handleAvancarEtapa('EM_COLETA')}
                          >
                            Iniciar Coleta no Satélite (APROVADO → EM_COLETA)
                          </button>
                        )}
                        {pedidoSelecionado.status === 'EM_COLETA' && (
                          <button
                            type="button"
                            className="btn-primary-solid"
                            onClick={() => setModalIngestaoAberto(true)}
                          >
                            Simular Ingestão e Catalogar Cena (EM_COLETA → ENTREGUE)
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </section>

                {/* Seção 4 — Repriorização de Demandas Concorrentes */}
                <section className="cope-section-card">
                  <div className="cope-section-header">
                    <h4 className="section-subtitle">
                      4. Repriorização de Demandas Concorrentes
                    </h4>
                    <span className={`badge-eo ${classePrioridade(pedidoSelecionado.prioridade)}`}>
                      Atual: {LABEL_PRIORIDADE_CURTA[pedidoSelecionado.prioridade]}
                    </span>
                  </div>

                  {conflitoSelecionado ? (
                    <div className="inline-alert inline-alert-amber">
                      <strong>Conflito concorrente ativo:</strong> {conflitoSelecionado.resumo}{' '}
                      Protocolos: <span className="mono">{conflitoSelecionado.codigosConcorrentes.join(', ')}</span>.
                    </div>
                  ) : (
                    <div className="inline-alert inline-alert-muted">
                      Sem conflito direto de sensor/janela com outras demandas abertas.
                    </div>
                  )}

                  {!finalizado && (
                    <form className="cope-stack" onSubmit={handleSubmitRepriorizacao}>
                      <div className="filter-group">
                        <label htmlFor="cope-nova-prioridade" className="filter-label">
                          Nova urgência operacional / prioridade *
                        </label>
                        <select
                          id="cope-nova-prioridade"
                          className="eo-select"
                          value={novaPrioridade}
                          onChange={(e) =>
                            setNovaPrioridade(e.target.value as PrioridadePedido)
                          }
                        >
                          {(['BAIXA', 'MEDIA', 'ALTA', 'CRITICA'] as PrioridadePedido[]).map(
                            (p) => (
                              <option key={p} value={p}>
                                {LABEL_PRIORIDADE_PEDIDO[p]}
                              </option>
                            )
                          )}
                        </select>
                      </div>

                      <div className="filter-group">
                        <label htmlFor="cope-justificativa-prio" className="filter-label">
                          Justificativa obrigatória de repriorização * (mín. 10 caracteres)
                        </label>
                        <textarea
                          id="cope-justificativa-prio"
                          className="eo-textarea"
                          rows={2}
                          placeholder="Ex.: Elevação de prioridade devido a alerta severo de cheia concorrendo com demanda de rotina..."
                          value={justificativaPrioridade}
                          onChange={(e) => setJustificativaPrioridade(e.target.value)}
                          required
                        />
                      </div>

                      {erroPrioridade && (
                        <div className="inline-alert inline-alert-error" role="alert">
                          {erroPrioridade}
                        </div>
                      )}

                      <div className="cope-actions-row">
                        <button
                          type="submit"
                          className="btn-card-action"
                          disabled={
                            novaPrioridade === pedidoSelecionado.prioridade ||
                            justificativaPrioridade.trim().length < 10
                          }
                        >
                          Confirmar Repriorização
                        </button>
                      </div>
                    </form>
                  )}
                </section>

                {/* Seção 5 — Rejeição Formal de Pedido */}
                {!finalizado && (
                  <section className="cope-section-card cope-section-danger">
                    <div className="cope-section-header">
                      <h4 className="section-subtitle">5. Rejeição Formal de Pedido</h4>
                      <span className="badge-eo badge-restricted mono">STAPI: rejected</span>
                    </div>

                    <form className="cope-stack" onSubmit={handleSubmitRejeicao}>
                      <div className="filter-group">
                        <label htmlFor="cope-motivo-rejeicao" className="filter-label">
                          Motivo obrigatório da rejeição * (mín. 10 caracteres)
                        </label>
                        <textarea
                          id="cope-motivo-rejeicao"
                          className="eo-textarea"
                          rows={2}
                          placeholder="Ex.: Pedido fora da área de cobertura orbital ou justificativa de acesso insuficiente..."
                          value={motivoRejeicao}
                          onChange={(e) => setMotivoRejeicao(e.target.value)}
                          required
                        />
                      </div>

                      {erroRejeicao && (
                        <div className="inline-alert inline-alert-error" role="alert">
                          {erroRejeicao}
                        </div>
                      )}

                      <div className="cope-actions-row">
                        <button
                          type="submit"
                          className="btn-danger-outline"
                          disabled={motivoRejeicao.trim().length < 10}
                        >
                          Rejeitar Pedido (STAPI: rejected)
                        </button>
                      </div>
                    </form>
                  </section>
                )}

                {/* Seção 6 — Histórico Completo de Rastreabilidade */}
                <section className="cope-section-card">
                  <div className="cope-section-header">
                    <h4 className="section-subtitle">
                      6. Histórico Completo de Rastreabilidade ({pedidoSelecionado.historico.length})
                    </h4>
                  </div>

                  <ul className="order-history-list cope-history-list">
                    {historicoReverso.map((ev) => (
                      <li key={ev.id} className="cope-history-item">
                        <div className="cope-item-badges">
                          <span className="mono order-history-time">
                            {formatarDataHoraPtBr(ev.timestamp)}
                          </span>
                          <span className="order-history-action">{ev.acao}</span>
                          <span className="badge-eo badge-sensor">
                            {ev.ator_nome} ({LABEL_PERFIL[ev.ator_perfil]})
                          </span>
                          {(ev.status_anterior || ev.status_novo) && (
                            <span className="badge-eo badge-stac mono">
                              {ev.status_anterior ? `${ev.status_anterior} → ` : ''}
                              {ev.status_novo ?? ''}
                            </span>
                          )}
                        </div>
                        <span className="order-history-details">{ev.detalhes}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              </>
            )}
          </div>
        </div>
      </div>

      <SimulatedIngestionModal
        aberto={modalIngestaoAberto}
        pedido={pedidoSelecionado}
        solicitante={solicitanteSelecionado}
        sistemas={sistemas}
        cenasExistentes={cenas}
        sistemaInicialId={sistemaSelecionadoId || undefined}
        onFechar={() => setModalIngestaoAberto(false)}
        onConfirmarIngestao={onIngerirCenaPedido}
      />
    </section>
  );
}
