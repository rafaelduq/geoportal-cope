import { useEffect, useMemo, useState } from 'react';
import {
  avaliarHigieneContas,
  diasDesdeUltimoAcesso,
  estaContaInativaHaMaisDeDias,
  LIMITE_ADMINS_ATIVOS,
  LIMITE_DIAS_INATIVIDADE,
  podeAcessarAuditoriaETIR,
  podeGerenciarContas,
  podeGerenciarSistemas,
} from '../security/permissions';
import type {
  DecisaoAuditoriaApi,
  HealthDetalhadoAdminOutDTO,
  HigieneContasOutDTO,
} from '../services/apiMappers';
import { storageRepository } from '../services/storage';
import type {
  ClassificacaoCena,
  EscopoDescobertaRestrita,
  EstadoAplicacao,
  PerfilUsuario,
  ResultadoAuditoria,
  ResultadoOperacaoUI,
  RetornoOperacaoUI,
  SeveridadeAlerta,
  StatusConta,
  TipoAlertaSeguranca,
  TipoSensor,
  Usuario,
} from '../types/models';
import {
  baixarPacoteJsonNoNavegador,
  formatarBytesStorage,
  LABEL_RECURSO_AUDITORIA,
  LABEL_RESULTADO_AUDITORIA,
  LABEL_SEVERIDADE_ALERTA,
  LABEL_TIPO_ALERTA,
  TIPOS_ALERTA_ORDENADOS,
  type ContextoEnriquecidoIncidenteETIR,
} from '../utils/etirPackage';
import {
  formatarDataCurtaPtBr,
  formatarDataHoraPtBr,
  LABEL_PERFIL,
  LABEL_SENSOR,
} from '../utils/scenePreview';

export type SubAbaAdmin = 'ETIR' | 'AUDITORIA' | 'USUARIOS' | 'SISTEMAS';

type FiltroSituacaoAlerta = 'TODOS' | 'ABERTOS' | 'RESOLVIDOS';

type FiltroRapidoUsuario =
  | 'TODAS'
  | 'CONTAS_INATIVAS'
  | 'INATIVAS_HABILITADAS'
  | 'ADMINS_ATIVOS'
  | 'BLOQUEADAS';

export interface DadosFormularioUsuarioAdmin {
  nome: string;
  email: string;
  orgao: string;
  perfil: PerfilUsuario;
  status_conta: StatusConta;
  escopo_descoberta_restrita: EscopoDescobertaRestrita;
  ultimo_acesso_em: string; // ISO-8601
  cenas_restritas_autorizadas_ids: string[];
}

export interface DadosFormularioSistemaAdmin {
  nome: string;
  sigla: string;
  tipo_sensor: TipoSensor;
  operador: string;
  resolucao_m: number;
  banda_ou_espectro: string;
  ativo: boolean;
}

export interface ResultadoRemocaoSistemaUI {
  ok: boolean;
  erro?: string;
  requerConfirmacaoInativacao?: boolean;
}

interface AdminConsoleViewProps {
  usuarioAtual: Usuario | null;
  contaAtiva: boolean;
  estado: EstadoAplicacao;
  modoApi?: boolean;
  carregandoAdmin?: boolean;
  higieneApi?: HigieneContasOutDTO | null;
  healthDetalhadoApi?: HealthDetalhadoAdminOutDTO | null;
  onRecarregarAdminApi?: () => Promise<void> | void;
  onExportarLogsApi?: (
    formato: 'json' | 'csv',
    filtros: {
      usuario_id?: string;
      acao?: string;
      decisao?: DecisaoAuditoriaApi;
    }
  ) => Promise<ResultadoOperacaoUI>;
  onCarregarUsuariosHigieneApi?: (inativosHigiene: boolean) => Promise<void> | void;
  onVoltarCatalogo: () => void;
  onSalvarUsuario: (
    dados: DadosFormularioUsuarioAdmin,
    usuarioEditandoId?: string
  ) => RetornoOperacaoUI;
  onBloquearContaImediato: (usuarioAlvoId: string) => RetornoOperacaoUI;
  onInativarConta: (usuarioAlvoId: string) => RetornoOperacaoUI;
  onReativarContaAuditada: (
    usuarioAlvoId: string,
    justificativa: string
  ) => RetornoOperacaoUI;
  onRemoverUsuarioSeguro: (usuarioAlvoId: string) => RetornoOperacaoUI;
  onSalvarSistema: (
    dados: DadosFormularioSistemaAdmin,
    sistemaEditandoId?: string
  ) => RetornoOperacaoUI;
  onAlternarAtivoSistema: (
    sistemaId: string,
    novoAtivo: boolean
  ) => RetornoOperacaoUI;
  onRemoverSistemaSeguro: (
    sistemaId: string,
    inativarSeVinculado?: boolean
  ) => Promise<ResultadoRemocaoSistemaUI> | ResultadoRemocaoSistemaUI;
  onAlterarClassificacaoCena: (
    cenaId: string,
    novaClassificacao: ClassificacaoCena,
    motivo: string
  ) => RetornoOperacaoUI;
  onAlternarResolucaoAlerta: (
    alertaId: string,
    resolvido: boolean
  ) => RetornoOperacaoUI;
  onExportarPacoteEtir: (alertaId: string) =>
    | Promise<{
        ok: boolean;
        erro?: string;
        contexto?: ContextoEnriquecidoIncidenteETIR;
      }>
    | {
        ok: boolean;
        erro?: string;
        contexto?: ContextoEnriquecidoIncidenteETIR;
      };
}

function isoParaInputData(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return new Date().toISOString().slice(0, 10);
  }
  return parsed.toISOString().slice(0, 10);
}

function diasAtrasParaInputData(dias: number): string {
  const data = new Date(Date.now() - dias * 24 * 60 * 60 * 1000);
  return data.toISOString().slice(0, 10);
}

function inputDataParaIso(valor: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(valor)) {
    return new Date().toISOString();
  }
  return new Date(`${valor}T12:00:00.000Z`).toISOString();
}

function classeSeveridade(severidade: SeveridadeAlerta): string {
  switch (severidade) {
    case 'CRITICA':
      return 'badge-restricted';
    case 'ALTA':
      return 'badge-amber-dashed';
    case 'MEDIA':
      return 'badge-stac';
  }
}

function classeResultadoLog(resultado: ResultadoAuditoria): string {
  switch (resultado) {
    case 'SUCESSO':
      return 'badge-open';
    case 'NEGADO':
      return 'badge-amber-dashed';
    case 'BLOQUEADO':
      return 'badge-restricted';
  }
}

function classeStatusContaAdmin(status: StatusConta): string {
  switch (status) {
    case 'ATIVA':
      return 'status-pill status-pill-ativa';
    case 'INATIVA':
      return 'status-pill status-pill-inativa';
    case 'BLOQUEADA':
      return 'status-pill status-pill-bloqueada';
  }
}

const PESO_SEVERIDADE: Record<SeveridadeAlerta, number> = {
  CRITICA: 3,
  ALTA: 2,
  MEDIA: 1,
};

const FORM_USUARIO_VAZIO = {
  nome: '',
  email: '',
  orgao: '',
  perfil: 'SOLICITANTE' as PerfilUsuario,
  status_conta: 'ATIVA' as StatusConta,
  escopo_descoberta_restrita: 'SILENCIOSO' as EscopoDescobertaRestrita,
  ultimo_acesso_data: diasAtrasParaInputData(0),
  cenas_restritas_autorizadas_ids: [] as string[],
};

const FORM_SISTEMA_VAZIO = {
  nome: '',
  sigla: '',
  tipo_sensor: 'SAR' as TipoSensor,
  operador: '',
  resolucao_m: '2.0',
  banda_ou_espectro: '',
  ativo: true,
};

export function AdminConsoleView({
  usuarioAtual,
  contaAtiva,
  estado,
  modoApi = false,
  carregandoAdmin = false,
  higieneApi = null,
  healthDetalhadoApi = null,
  onRecarregarAdminApi,
  onExportarLogsApi,
  onCarregarUsuariosHigieneApi,
  onVoltarCatalogo,
  onSalvarUsuario,
  onBloquearContaImediato,
  onInativarConta,
  onReativarContaAuditada,
  onRemoverUsuarioSeguro,
  onSalvarSistema,
  onAlternarAtivoSistema,
  onRemoverSistemaSeguro,
  onAlterarClassificacaoCena,
  onAlternarResolucaoAlerta,
  onExportarPacoteEtir,
}: AdminConsoleViewProps) {
  const autorizado = Boolean(
    contaAtiva &&
      usuarioAtual &&
      podeGerenciarContas(usuarioAtual) &&
      podeGerenciarSistemas(usuarioAtual) &&
      podeAcessarAuditoriaETIR(usuarioAtual)
  );

  const [subAbaAtiva, setSubAbaAtiva] = useState<SubAbaAdmin>('ETIR');

  // Filtros — Alertas ETIR
  const [buscaAlerta, setBuscaAlerta] = useState('');
  const [filtroTipoAlerta, setFiltroTipoAlerta] = useState<
    'TODOS' | TipoAlertaSeguranca
  >('TODOS');
  const [filtroSeveridadeAlerta, setFiltroSeveridadeAlerta] = useState<
    'TODAS' | SeveridadeAlerta
  >('TODAS');
  const [filtroSituacaoAlerta, setFiltroSituacaoAlerta] =
    useState<FiltroSituacaoAlerta>('TODOS');
  const [previaPacoteEtir, setPreviaPacoteEtir] =
    useState<ContextoEnriquecidoIncidenteETIR | null>(null);
  const [jsonEtirCopiado, setJsonEtirCopiado] = useState(false);

  // Filtros — Auditoria e Reclassificação
  const [buscaLog, setBuscaLog] = useState('');
  const [filtroAtorLog, setFiltroAtorLog] = useState('TODOS');
  const [filtroAcaoLog, setFiltroAcaoLog] = useState('TODAS');
  const [filtroResultadoLog, setFiltroResultadoLog] = useState<
    'TODOS' | ResultadoAuditoria
  >('TODOS');
  const [cenaReclassId, setCenaReclassId] = useState<string | null>(null);
  const [motivoReclass, setMotivoReclass] = useState('');
  const [erroReclass, setErroReclass] = useState<string | null>(null);

  // Estado — Usuários e Higiene de Contas
  const [buscaUsuario, setBuscaUsuario] = useState('');
  const [filtroRapidoUsuario, setFiltroRapidoUsuario] =
    useState<FiltroRapidoUsuario>('TODAS');
  const [filtroPerfilUsuario, setFiltroPerfilUsuario] = useState<
    'TODOS' | PerfilUsuario
  >('TODOS');
  const [formUsuarioAberto, setFormUsuarioAberto] = useState(false);
  const [usuarioEditandoId, setUsuarioEditandoId] = useState<string | null>(null);
  const [formUsuario, setFormUsuario] = useState(FORM_USUARIO_VAZIO);
  const [erroFormUsuario, setErroFormUsuario] = useState<string | null>(null);
  const [reativandoUsuarioId, setReativandoUsuarioId] = useState<string | null>(
    null
  );
  const [justificativaReativacao, setJustificativaReativacao] = useState('');
  const [erroReativacao, setErroReativacao] = useState<string | null>(null);
  const [erroAcaoUsuario, setErroAcaoUsuario] = useState<string | null>(null);

  // Estado — Sistemas Espaciais
  const [formSistemaAberto, setFormSistemaAberto] = useState(false);
  const [sistemaEditandoId, setSistemaEditandoId] = useState<string | null>(null);
  const [formSistema, setFormSistema] = useState(FORM_SISTEMA_VAZIO);
  const [erroFormSistema, setErroFormSistema] = useState<string | null>(null);
  const [erroAcaoSistema, setErroAcaoSistema] = useState<string | null>(null);
  const [sistemaConflitoRemocao, setSistemaConflitoRemocao] = useState<{
    id: string;
    sigla: string;
    mensagem: string;
  } | null>(null);
  const [operacaoAdminEmCurso, setOperacaoAdminEmCurso] = useState<string | null>(
    null
  );

  // Health Check
  const [revalidacaoTick, setRevalidacaoTick] = useState(0);

  useEffect(() => {
    if (!previaPacoteEtir) return;
    const handleKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setPreviaPacoteEtir(null);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [previaPacoteEtir]);

  // Fecha prévia sensível se a sessão perder autorização
  useEffect(() => {
    if (!autorizado) {
      setPreviaPacoteEtir(null);
    }
  }, [autorizado]);

  const higiene = useMemo(
    () => avaliarHigieneContas(estado.usuarios),
    [estado.usuarios]
  );

  const usuariosPorId = useMemo(
    () => new Map(estado.usuarios.map((u) => [u.id, u])),
    [estado.usuarios]
  );
  const sistemasPorId = useMemo(
    () => new Map(estado.sistemas.map((s) => [s.id, s])),
    [estado.sistemas]
  );
  const cenasPorId = useMemo(
    () => new Map(estado.cenas.map((c) => [c.id, c])),
    [estado.cenas]
  );
  const pedidosPorId = useMemo(
    () => new Map(estado.pedidos.map((p) => [p.id, p])),
    [estado.pedidos]
  );

  const alertasAbertos = useMemo(
    () => estado.alertas.filter((a) => !a.resolvido),
    [estado.alertas]
  );
  const alertasResolvidos = useMemo(
    () => estado.alertas.filter((a) => a.resolvido),
    [estado.alertas]
  );
  const totalAlertasCriticos = useMemo(
    () => alertasAbertos.filter((a) => a.severidade === 'CRITICA').length,
    [alertasAbertos]
  );

  const contagemPorTipoAlerta = useMemo(() => {
    const mapa = new Map<TipoAlertaSeguranca, { total: number; abertos: number }>();
    for (const tipo of TIPOS_ALERTA_ORDENADOS) {
      mapa.set(tipo, { total: 0, abertos: 0 });
    }
    for (const alerta of estado.alertas) {
      const atual = mapa.get(alerta.tipo) ?? { total: 0, abertos: 0 };
      atual.total += 1;
      if (!alerta.resolvido) atual.abertos += 1;
      mapa.set(alerta.tipo, atual);
    }
    return mapa;
  }, [estado.alertas]);

  const alertasFiltrados = useMemo(() => {
    const termo = buscaAlerta.trim().toLowerCase();
    return [...estado.alertas]
      .filter((alerta) => {
        if (filtroSituacaoAlerta === 'ABERTOS' && alerta.resolvido) return false;
        if (filtroSituacaoAlerta === 'RESOLVIDOS' && !alerta.resolvido) {
          return false;
        }
        if (filtroTipoAlerta !== 'TODOS' && alerta.tipo !== filtroTipoAlerta) {
          return false;
        }
        if (
          filtroSeveridadeAlerta !== 'TODAS' &&
          alerta.severidade !== filtroSeveridadeAlerta
        ) {
          return false;
        }
        if (termo) {
          const alvo = `${alerta.id} ${alerta.tipo} ${LABEL_TIPO_ALERTA[alerta.tipo]} ${alerta.resumo} ${alerta.ator_nome} ${alerta.ator_id} ${alerta.recurso_id ?? ''}`.toLowerCase();
          if (!alvo.includes(termo)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.resolvido !== b.resolvido) return a.resolvido ? 1 : -1;
        if (a.severidade !== b.severidade) {
          return PESO_SEVERIDADE[b.severidade] - PESO_SEVERIDADE[a.severidade];
        }
        return Date.parse(b.timestamp) - Date.parse(a.timestamp);
      });
  }, [
    estado.alertas,
    buscaAlerta,
    filtroTipoAlerta,
    filtroSeveridadeAlerta,
    filtroSituacaoAlerta,
  ]);

  const atoresDisponiveisLog = useMemo(() => {
    const mapa = new Map<string, string>();
    for (const u of estado.usuarios) {
      mapa.set(u.id, u.nome);
    }
    for (const l of estado.logs) {
      if (!mapa.has(l.usuario_id)) {
        mapa.set(l.usuario_id, l.usuario_nome);
      }
    }
    return Array.from(mapa.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [estado.usuarios, estado.logs]);

  const acoesDisponiveisLog = useMemo(() => {
    const set = new Set<string>();
    for (const l of estado.logs) {
      set.add(l.acao);
    }
    return Array.from(set).sort();
  }, [estado.logs]);

  const logsFiltrados = useMemo(() => {
    const termo = buscaLog.trim().toLowerCase();
    return estado.logs.filter((log) => {
      if (filtroAtorLog !== 'TODOS' && log.usuario_id !== filtroAtorLog) {
        return false;
      }
      if (filtroAcaoLog !== 'TODAS' && log.acao !== filtroAcaoLog) {
        return false;
      }
      if (
        filtroResultadoLog !== 'TODOS' &&
        log.resultado !== filtroResultadoLog
      ) {
        return false;
      }
      if (termo) {
        const alvo = `${log.id} ${log.usuario_nome} ${log.usuario_id} ${log.usuario_perfil} ${log.acao} ${log.recurso_tipo} ${log.recurso_id} ${log.resultado} ${log.detalhes} ${log.sha256_mock ?? ''}`.toLowerCase();
        if (!alvo.includes(termo)) return false;
      }
      return true;
    });
  }, [
    estado.logs,
    buscaLog,
    filtroAtorLog,
    filtroAcaoLog,
    filtroResultadoLog,
  ]);

  const contasInativasFiltroCount = useMemo(
    () =>
      estado.usuarios.filter(
        (u) =>
          estaContaInativaHaMaisDeDias(u, LIMITE_DIAS_INATIVIDADE) ||
          u.status_conta === 'INATIVA'
      ).length,
    [estado.usuarios]
  );

  const usuariosFiltrados = useMemo(() => {
    const termo = buscaUsuario.trim().toLowerCase();
    return estado.usuarios.filter((u) => {
      if (filtroRapidoUsuario === 'CONTAS_INATIVAS') {
        if (
          !estaContaInativaHaMaisDeDias(u, LIMITE_DIAS_INATIVIDADE) &&
          u.status_conta !== 'INATIVA'
        ) {
          return false;
        }
      } else if (filtroRapidoUsuario === 'INATIVAS_HABILITADAS') {
        if (
          u.status_conta !== 'ATIVA' ||
          !estaContaInativaHaMaisDeDias(u, LIMITE_DIAS_INATIVIDADE)
        ) {
          return false;
        }
      } else if (filtroRapidoUsuario === 'ADMINS_ATIVOS') {
        if (u.perfil !== 'ADMIN' || u.status_conta !== 'ATIVA') {
          return false;
        }
      } else if (filtroRapidoUsuario === 'BLOQUEADAS') {
        if (u.status_conta !== 'BLOQUEADA') {
          return false;
        }
      }

      if (filtroPerfilUsuario !== 'TODOS' && u.perfil !== filtroPerfilUsuario) {
        return false;
      }

      if (termo) {
        const alvo = `${u.id} ${u.nome} ${u.email} ${u.orgao} ${u.perfil} ${u.status_conta}`.toLowerCase();
        if (!alvo.includes(termo)) return false;
      }

      return true;
    });
  }, [estado.usuarios, buscaUsuario, filtroRapidoUsuario, filtroPerfilUsuario]);

  const vinculosUsuarioPorId = useMemo(() => {
    const mapa = new Map<string, { pedidos: number; entregas: number }>();
    for (const p of estado.pedidos) {
      const atual = mapa.get(p.solicitante_id) ?? { pedidos: 0, entregas: 0 };
      atual.pedidos += 1;
      mapa.set(p.solicitante_id, atual);
    }
    for (const e of estado.entregas) {
      const atual = mapa.get(e.usuario_id) ?? { pedidos: 0, entregas: 0 };
      atual.entregas += 1;
      mapa.set(e.usuario_id, atual);
    }
    return mapa;
  }, [estado.pedidos, estado.entregas]);

  const vinculosSistemaPorId = useMemo(() => {
    const mapa = new Map<string, { cenas: number; pedidos: number }>();
    for (const c of estado.cenas) {
      const atual = mapa.get(c.sistema_id) ?? { cenas: 0, pedidos: 0 };
      atual.cenas += 1;
      mapa.set(c.sistema_id, atual);
    }
    for (const p of estado.pedidos) {
      if (!p.sistema_preferencial_id) continue;
      const atual = mapa.get(p.sistema_preferencial_id) ?? {
        cenas: 0,
        pedidos: 0,
      };
      atual.pedidos += 1;
      mapa.set(p.sistema_preferencial_id, atual);
    }
    return mapa;
  }, [estado.cenas, estado.pedidos]);

  const cenasParaAutorizacao = useMemo(() => {
    const idsJaMarcados = new Set(formUsuario.cenas_restritas_autorizadas_ids);
    return estado.cenas.filter(
      (c) => c.classificacao === 'RESTRITA' || idsJaMarcados.has(c.id)
    );
  }, [estado.cenas, formUsuario.cenas_restritas_autorizadas_ids]);

  const saude = useMemo(() => {
    void revalidacaoTick;
    return storageRepository.verificarSaude(estado);
  }, [estado, revalidacaoTick]);

  const totalSistemasAtivos = useMemo(
    () => estado.sistemas.filter((s) => s.ativo).length,
    [estado.sistemas]
  );

  // Guarda fail-closed: nenhum dado administrativo vaza quando não autorizado
  if (!autorizado || !usuarioAtual) {
    return (
      <section
        className="admin-workspace"
        aria-label="Acesso bloqueado ao Console ADMIN"
      >
        <div className="admin-container">
          <div
            className="fail-closed-banner cope-fail-closed-card"
            role="alert"
          >
            <div>
              <strong>Acesso bloqueado ao Console ADMIN (fail-closed):</strong>{' '}
              {usuarioAtual
                ? `a sessão ${usuarioAtual.nome} (${LABEL_PERFIL[usuarioAtual.perfil]} · ${usuarioAtual.status_conta}) não possui permissão administrativa ativa em permissions.ts.`
                : 'nenhuma sessão ativa encontrada.'}{' '}
              O acesso a usuários, sistemas espaciais, auditoria e alertas ETIR é
              exclusivo de contas <strong>ADMIN</strong> com status{' '}
              <strong>ATIVA</strong>. Esta tentativa fora de escopo foi
              registrada na trilha de segurança.
            </div>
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

  const totalAchadosHigiene =
    (higiene.excessoAdmins ? 1 : 0) + higiene.inativasAindaHabilitadas.length;

  const handleAbrirNovoUsuario = () => {
    setUsuarioEditandoId(null);
    setFormUsuario(FORM_USUARIO_VAZIO);
    setErroFormUsuario(null);
    setErroAcaoUsuario(null);
    setFormUsuarioAberto(true);
  };

  const handleAbrirEditarUsuario = (u: Usuario) => {
    setUsuarioEditandoId(u.id);
    setFormUsuario({
      nome: u.nome,
      email: u.email,
      orgao: u.orgao,
      perfil: u.perfil,
      status_conta: u.status_conta,
      escopo_descoberta_restrita: u.escopo_descoberta_restrita,
      ultimo_acesso_data: isoParaInputData(u.ultimo_acesso_em),
      cenas_restritas_autorizadas_ids: [...u.cenas_restritas_autorizadas_ids],
    });
    setErroFormUsuario(null);
    setErroAcaoUsuario(null);
    setFormUsuarioAberto(true);
  };

  const handleSubmitUsuario = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (operacaoAdminEmCurso) return;
    setErroFormUsuario(null);
    setOperacaoAdminEmCurso('SALVAR_USUARIO');

    try {
      const res = await Promise.resolve(
        onSalvarUsuario(
          {
            nome: formUsuario.nome.trim(),
            email: formUsuario.email.trim(),
            orgao: formUsuario.orgao.trim(),
            perfil: formUsuario.perfil,
            status_conta: formUsuario.status_conta,
            escopo_descoberta_restrita: formUsuario.escopo_descoberta_restrita,
            ultimo_acesso_em: inputDataParaIso(formUsuario.ultimo_acesso_data),
            cenas_restritas_autorizadas_ids:
              formUsuario.cenas_restritas_autorizadas_ids,
          },
          usuarioEditandoId ?? undefined
        )
      );

      if (!res.ok) {
        setErroFormUsuario(res.erro ?? 'Não foi possível salvar o usuário.');
        return;
      }

      setFormUsuarioAberto(false);
      setUsuarioEditandoId(null);
      setFormUsuario(FORM_USUARIO_VAZIO);
    } finally {
      setOperacaoAdminEmCurso(null);
    }
  };

  const handleToggleCenaAutorizada = (cenaId: string) => {
    setFormUsuario((prev) => {
      const existe = prev.cenas_restritas_autorizadas_ids.includes(cenaId);
      return {
        ...prev,
        cenas_restritas_autorizadas_ids: existe
          ? prev.cenas_restritas_autorizadas_ids.filter((id) => id !== cenaId)
          : [...prev.cenas_restritas_autorizadas_ids, cenaId],
      };
    });
  };

  const handleConfirmarReativacao = async (ev: React.FormEvent, userId: string) => {
    ev.preventDefault();
    if (operacaoAdminEmCurso) return;
    setErroReativacao(null);
    setOperacaoAdminEmCurso(`REATIVAR_${userId}`);
    try {
      const res = await Promise.resolve(
        onReativarContaAuditada(userId, justificativaReativacao.trim())
      );
      if (!res.ok) {
        setErroReativacao(res.erro ?? 'Não foi possível reativar a conta.');
        return;
      }
      setReativandoUsuarioId(null);
      setJustificativaReativacao('');
    } finally {
      setOperacaoAdminEmCurso(null);
    }
  };

  const handleAbrirNovoSistema = () => {
    setSistemaEditandoId(null);
    setFormSistema(FORM_SISTEMA_VAZIO);
    setErroFormSistema(null);
    setErroAcaoSistema(null);
    setFormSistemaAberto(true);
  };

  const handleAbrirEditarSistema = (sistemaId: string) => {
    const sys = sistemasPorId.get(sistemaId);
    if (!sys) return;
    setSistemaEditandoId(sys.id);
    setFormSistema({
      nome: sys.nome,
      sigla: sys.sigla,
      tipo_sensor: sys.tipo_sensor,
      operador: sys.operador,
      resolucao_m: String(sys.resolucao_m),
      banda_ou_espectro: sys.banda_ou_espectro,
      ativo: sys.ativo,
    });
    setErroFormSistema(null);
    setErroAcaoSistema(null);
    setFormSistemaAberto(true);
  };

  const handleSubmitSistema = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (operacaoAdminEmCurso) return;
    setErroFormSistema(null);
    setOperacaoAdminEmCurso('SALVAR_SISTEMA');

    try {
      const resolucaoNum = Number(formSistema.resolucao_m);
      const res = await Promise.resolve(
        onSalvarSistema(
          {
            nome: formSistema.nome.trim(),
            sigla: formSistema.sigla.trim().toUpperCase(),
            tipo_sensor: formSistema.tipo_sensor,
            operador: formSistema.operador.trim(),
            resolucao_m: resolucaoNum,
            banda_ou_espectro: formSistema.banda_ou_espectro.trim(),
            ativo: formSistema.ativo,
          },
          sistemaEditandoId ?? undefined
        )
      );

      if (!res.ok) {
        setErroFormSistema(
          res.erro ?? 'Não foi possível salvar o sistema espacial.'
        );
        return;
      }

      setFormSistemaAberto(false);
      setSistemaEditandoId(null);
      setFormSistema(FORM_SISTEMA_VAZIO);
    } finally {
      setOperacaoAdminEmCurso(null);
    }
  };

  const handleSubmitReclassificacao = async (
    ev: React.FormEvent,
    cenaId: string,
    novaClassificacao: ClassificacaoCena
  ) => {
    ev.preventDefault();
    if (operacaoAdminEmCurso) return;
    setErroReclass(null);

    const motivoLimpo = motivoReclass.trim();
    if (motivoLimpo.length < 10) {
      setErroReclass(
        'Informe o motivo obrigatório da reclassificação (mínimo de 10 caracteres).'
      );
      return;
    }

    setOperacaoAdminEmCurso(`RECLASS_${cenaId}`);
    try {
      const res = await Promise.resolve(
        onAlterarClassificacaoCena(cenaId, novaClassificacao, motivoLimpo)
      );
      if (!res.ok) {
        setErroReclass(
          res.erro ?? 'Não foi possível alterar a classificação da cena.'
        );
        return;
      }

      setCenaReclassId(null);
      setMotivoReclass('');
    } finally {
      setOperacaoAdminEmCurso(null);
    }
  };

  const handleAcionarExportacaoEtir = async (alertaId: string) => {
    if (operacaoAdminEmCurso) return;
    setOperacaoAdminEmCurso(`ETIR_${alertaId}`);
    try {
      const res = await Promise.resolve(onExportarPacoteEtir(alertaId));
      if (!res.ok || !res.contexto) return;
      setJsonEtirCopiado(false);
      setPreviaPacoteEtir(res.contexto);
      baixarPacoteJsonNoNavegador(
        res.contexto.nomeArquivoSugerido,
        res.contexto.payloadOriginalApi ?? res.contexto.pacote
      );
    } finally {
      setOperacaoAdminEmCurso(null);
    }
  };

  const handleCopiarJsonEtir = async () => {
    if (!previaPacoteEtir) return;
    const texto = JSON.stringify(
      previaPacoteEtir.payloadOriginalApi ?? previaPacoteEtir.pacote,
      null,
      2
    );
    try {
      if (
        navigator.clipboard &&
        typeof navigator.clipboard.writeText === 'function'
      ) {
        await navigator.clipboard.writeText(texto);
      } else {
        const temp = document.createElement('textarea');
        temp.value = texto;
        temp.setAttribute('readonly', '');
        temp.style.position = 'fixed';
        temp.style.opacity = '0';
        document.body.appendChild(temp);
        temp.select();
        document.execCommand('copy');
        document.body.removeChild(temp);
      }
      setJsonEtirCopiado(true);
      window.setTimeout(() => setJsonEtirCopiado(false), 2200);
    } catch {
      setJsonEtirCopiado(false);
    }
  };

  const handleIrParaContasFiltradas = (filtro: FiltroRapidoUsuario) => {
    setFiltroRapidoUsuario(filtro);
    setFiltroPerfilUsuario('TODOS');
    setBuscaUsuario('');
    setSubAbaAtiva('USUARIOS');
    if (modoApi && onCarregarUsuariosHigieneApi) {
      void onCarregarUsuariosHigieneApi(
        filtro === 'CONTAS_INATIVAS' || filtro === 'INATIVAS_HABILITADAS'
      );
    }
  };

  const handleBloquearTodasExpiradas = async () => {
    if (operacaoAdminEmCurso) return;
    setErroAcaoUsuario(null);
    setOperacaoAdminEmCurso('BLOQUEAR_EXPIRADAS');
    try {
      for (const conta of higiene.inativasAindaHabilitadas) {
        if (conta.id === usuarioAtual.id) continue;
        await Promise.resolve(onBloquearContaImediato(conta.id));
      }
    } finally {
      setOperacaoAdminEmCurso(null);
    }
  };

  return (
    <section
      className="admin-workspace"
      aria-label="Módulo E — Console ADMIN, Auditoria e Governança ETIR"
    >
      <div className="admin-container">
        <header className="orders-header">
          <div>
            <div className="details-badges-row">
              <span className="badge-eo badge-stac">
                Módulo E · Governança ADMIN
              </span>
              <span className="badge-eo badge-sensor">
                Higiene de Contas, Sistemas Espaciais, Auditoria &amp; ETIR
              </span>
            </div>
            <h2 className="orders-title">Console Administrativo do COPE</h2>
            <p className="orders-subtitle">
              Gerencie contas e privilégios, cadastre sistemas espaciais,
              reclassifique cenas STAC e exporte pacotes de incidente JSON/ETIR
              em ambiente local simulado.
            </p>
          </div>
          <div className="cope-header-note">
            <span className="badge-eo badge-sensor">
              Operador: {usuarioAtual.nome} ({LABEL_PERFIL[usuarioAtual.perfil]})
            </span>
          </div>
        </header>

        {/* KPIs Consolidados */}
        <div className="orders-kpi-row">
          <div className="kpi-card">
            <span className="kpi-label">Alertas ETIR em Aberto</span>
            <strong className="kpi-value">
              {alertasAbertos.length}{' '}
              <span className="kpi-inline-meta">
                ({totalAlertasCriticos} crítico(s))
              </span>
            </strong>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">
              ADMINs Ativos (Limite: {LIMITE_ADMINS_ATIVOS})
            </span>
            <strong
              className={`kpi-value ${
                higiene.excessoAdmins ? 'kpi-value-warn' : 'kpi-value-ok'
              }`}
            >
              {higiene.adminsAtivos.length} / {LIMITE_ADMINS_ATIVOS}
            </strong>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">Higiene de Contas (&gt; 90d)</span>
            <strong className="kpi-value">
              {higiene.inativasAindaHabilitadas.length}{' '}
              <span className="kpi-inline-meta">
                ativa(s) · {higiene.inativasFormalmente.length} inat. ·{' '}
                {higiene.bloqueadas.length} bloq.
              </span>
            </strong>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">Sistemas Espaciais &amp; Logs</span>
            <strong className="kpi-value">
              {totalSistemasAtivos}/{estado.sistemas.length}{' '}
              <span className="kpi-inline-meta">
                ativo(s) · {estado.logs.length} logs
              </span>
            </strong>
          </div>
        </div>

        {/* Banners de Governança baseados em avaliarHigieneContas */}
        <div
          className="admin-governance-banners"
          aria-label="Banners de higiene de contas"
        >
          {higiene.excessoAdmins && (
            <div className="admin-banner-card admin-banner-red" role="alert">
              <div className="admin-banner-text">
                <strong>
                  Alerta de Governança — Excesso de contas ADMIN ativas (
                  {higiene.adminsAtivos.length} &gt; {LIMITE_ADMINS_ATIVOS}):
                </strong>{' '}
                reduza os privilégios administrativos excedentes para o máximo
                recomendado de {LIMITE_ADMINS_ATIVOS} contas. Ativos:{' '}
                {higiene.adminsAtivos.map((u) => u.nome).join(', ')}.
              </div>
              <button
                type="button"
                className="btn-card-action"
                onClick={() => handleIrParaContasFiltradas('ADMINS_ATIVOS')}
              >
                Revisar ADMINs Ativos
              </button>
            </div>
          )}

          {higiene.inativasAindaHabilitadas.length > 0 && (
            <div className="admin-banner-card admin-banner-amber" role="alert">
              <div className="admin-banner-text">
                <strong>
                  Alerta de Higiene — {higiene.inativasAindaHabilitadas.length}{' '}
                  conta(s) sem acesso há mais de {LIMITE_DIAS_INATIVIDADE} dias
                  ainda habilitada(s):
                </strong>{' '}
                {higiene.inativasAindaHabilitadas
                  .map(
                    (u) => `${u.nome} (${diasDesdeUltimoAcesso(u)} dias sem acesso)`
                  )
                  .join('; ')}
                .
              </div>
              <div className="admin-banner-actions">
                <button
                  type="button"
                  className="btn-card-action"
                  onClick={() =>
                    handleIrParaContasFiltradas('INATIVAS_HABILITADAS')
                  }
                >
                  Revisar Contas &gt; 90 dias
                </button>
                <button
                  type="button"
                  className="btn-danger-outline"
                  onClick={handleBloquearTodasExpiradas}
                >
                  Bloquear Expiradas
                </button>
              </div>
            </div>
          )}

          {!higiene.excessoAdmins &&
            higiene.inativasAindaHabilitadas.length === 0 && (
              <div className="admin-banner-card admin-banner-ok" role="status">
                <div className="admin-banner-text">
                  <strong>Higiene de contas em conformidade:</strong> há{' '}
                  {higiene.adminsAtivos.length} ADMIN(s) ativo(s) (limite{' '}
                  {LIMITE_ADMINS_ATIVOS}) e nenhuma conta habilitada com mais de{' '}
                  {LIMITE_DIAS_INATIVIDADE} dias sem acesso.
                </div>
              </div>
            )}
        </div>

        {/* Barra de Subabas do Console ADMIN */}
        <nav className="admin-subtabs" aria-label="Seções do Console ADMIN">
          <button
            type="button"
            className={`admin-subtab ${
              subAbaAtiva === 'ETIR' ? 'admin-subtab-active' : ''
            }`}
            aria-current={subAbaAtiva === 'ETIR' ? 'true' : undefined}
            onClick={() => setSubAbaAtiva('ETIR')}
          >
            <span>Alertas de Segurança (ETIR)</span>
            <span
              className={`nav-count-pill ${
                totalAlertasCriticos > 0
                  ? 'nav-count-pill-critical'
                  : alertasAbertos.length > 0
                    ? 'nav-count-pill-alert'
                    : ''
              }`}
            >
              {alertasAbertos.length}
            </span>
          </button>

          <button
            type="button"
            className={`admin-subtab ${
              subAbaAtiva === 'AUDITORIA' ? 'admin-subtab-active' : ''
            }`}
            aria-current={subAbaAtiva === 'AUDITORIA' ? 'true' : undefined}
            onClick={() => setSubAbaAtiva('AUDITORIA')}
          >
            <span>Auditoria &amp; Classificação STAC</span>
            <span className="nav-count-pill">{estado.logs.length}</span>
          </button>

          <button
            type="button"
            className={`admin-subtab ${
              subAbaAtiva === 'USUARIOS' ? 'admin-subtab-active' : ''
            }`}
            aria-current={subAbaAtiva === 'USUARIOS' ? 'true' : undefined}
            onClick={() => setSubAbaAtiva('USUARIOS')}
          >
            <span>Usuários &amp; Higiene de Contas</span>
            <span
              className={`nav-count-pill ${
                totalAchadosHigiene > 0 ? 'nav-count-pill-alert' : ''
              }`}
            >
              {estado.usuarios.length}
            </span>
          </button>

          <button
            type="button"
            className={`admin-subtab ${
              subAbaAtiva === 'SISTEMAS' ? 'admin-subtab-active' : ''
            }`}
            aria-current={subAbaAtiva === 'SISTEMAS' ? 'true' : undefined}
            onClick={() => setSubAbaAtiva('SISTEMAS')}
          >
            <span>Sistemas Espaciais</span>
            <span className="nav-count-pill">{estado.sistemas.length}</span>
          </button>
        </nav>

        {/* SUBABA 1: ALERTAS DE SEGURANÇA (ETIR) */}
        {subAbaAtiva === 'ETIR' && (
          <div className="admin-section-stack">
            <div className="etir-type-strip" aria-label="Resumo por tipo de alerta">
              {TIPOS_ALERTA_ORDENADOS.map((tipo) => {
                const stats = contagemPorTipoAlerta.get(tipo) ?? {
                  total: 0,
                  abertos: 0,
                };
                const ativo = filtroTipoAlerta === tipo;
                return (
                  <button
                    key={tipo}
                    type="button"
                    className={`etir-type-chip ${
                      ativo ? 'etir-type-chip-active' : ''
                    } ${stats.abertos > 0 ? 'etir-type-chip-open' : ''}`}
                    onClick={() =>
                      setFiltroTipoAlerta((prev) =>
                        prev === tipo ? 'TODOS' : tipo
                      )
                    }
                    title={`${LABEL_TIPO_ALERTA[tipo]} — ${stats.abertos} aberto(s) de ${stats.total}`}
                  >
                    <code className="etir-type-code mono">{tipo}</code>
                    <span className="etir-type-count">
                      {stats.abertos} aberto(s) · {stats.total} total
                    </span>
                  </button>
                );
              })}

              <button
                type="button"
                className={`etir-type-chip ${
                  totalAchadosHigiene > 0 ? 'etir-type-chip-open' : ''
                }`}
                onClick={() =>
                  handleIrParaContasFiltradas(
                    higiene.inativasAindaHabilitadas.length > 0
                      ? 'INATIVAS_HABILITADAS'
                      : higiene.excessoAdmins
                        ? 'ADMINS_ATIVOS'
                        : 'CONTAS_INATIVAS'
                  )
                }
              >
                <code className="etir-type-code mono">HIGIENE_CONTAS</code>
                <span className="etir-type-count">
                  {totalAchadosHigiene} achado(s) ativo(s)
                </span>
              </button>
            </div>

            <div className="cope-filters-panel">
              <div className="admin-filters-grid-4">
                <div className="filter-group">
                  <label htmlFor="etir-busca" className="filter-label">
                    Buscar alerta, ator ou recurso
                  </label>
                  <input
                    id="etir-busca"
                    type="search"
                    className="eo-input"
                    placeholder="Ex.: RESTRITA, geoSanitizer, cena-003..."
                    value={buscaAlerta}
                    onChange={(e) => setBuscaAlerta(e.target.value)}
                  />
                </div>

                <div className="filter-group">
                  <label htmlFor="etir-tipo" className="filter-label">
                    Categoria de alerta
                  </label>
                  <select
                    id="etir-tipo"
                    className="eo-select"
                    value={filtroTipoAlerta}
                    onChange={(e) =>
                      setFiltroTipoAlerta(
                        e.target.value as 'TODOS' | TipoAlertaSeguranca
                      )
                    }
                  >
                    <option value="TODOS">Todas as categorias</option>
                    {TIPOS_ALERTA_ORDENADOS.map((tipo) => (
                      <option key={tipo} value={tipo}>
                        {tipo} — {LABEL_TIPO_ALERTA[tipo]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="filter-group">
                  <label htmlFor="etir-severidade" className="filter-label">
                    Severidade
                  </label>
                  <select
                    id="etir-severidade"
                    className="eo-select"
                    value={filtroSeveridadeAlerta}
                    onChange={(e) =>
                      setFiltroSeveridadeAlerta(
                        e.target.value as 'TODAS' | SeveridadeAlerta
                      )
                    }
                  >
                    <option value="TODAS">Todas</option>
                    <option value="CRITICA">Crítica</option>
                    <option value="ALTA">Alta</option>
                    <option value="MEDIA">Média</option>
                  </select>
                </div>

                <div className="filter-group">
                  <label htmlFor="etir-situacao" className="filter-label">
                    Situação
                  </label>
                  <select
                    id="etir-situacao"
                    className="eo-select"
                    value={filtroSituacaoAlerta}
                    onChange={(e) =>
                      setFiltroSituacaoAlerta(
                        e.target.value as FiltroSituacaoAlerta
                      )
                    }
                  >
                    <option value="TODOS">
                      Todos ({estado.alertas.length})
                    </option>
                    <option value="ABERTOS">
                      Em aberto ({alertasAbertos.length})
                    </option>
                    <option value="RESOLVIDOS">
                      Resolvidos ({alertasResolvidos.length})
                    </option>
                  </select>
                </div>
              </div>
            </div>

            {alertasFiltrados.length === 0 ? (
              <div className="cope-section-card admin-empty-card">
                Nenhum alerta de segurança corresponde aos filtros atuais.
              </div>
            ) : (
              <div className="admin-section-stack">
                {alertasFiltrados.map((alerta) => {
                  const atorInfo = usuariosPorId.get(alerta.ator_id);
                  const cenaRel = alerta.recurso_id
                    ? cenasPorId.get(alerta.recurso_id)
                    : undefined;
                  const pedidoRel = alerta.recurso_id
                    ? pedidosPorId.get(alerta.recurso_id)
                    : undefined;
                  const checksumRel = cenaRel
                    ? cenaRel.assets.visual['file:checksum'] ||
                      cenaRel.sha256_mock
                    : undefined;

                  return (
                    <article
                      key={alerta.id}
                      className={`etir-alert-card ${
                        alerta.resolvido
                          ? 'etir-alert-resolved'
                          : alerta.severidade === 'CRITICA'
                            ? 'etir-alert-critical'
                            : ''
                      }`}
                    >
                      <div className="etir-alert-header">
                        <div className="details-badges-row">
                          <span
                            className={`badge-eo ${classeSeveridade(
                              alerta.severidade
                            )}`}
                          >
                            {LABEL_SEVERIDADE_ALERTA[alerta.severidade]}
                          </span>
                          <span className="badge-eo badge-sensor mono">
                            {alerta.tipo}
                          </span>
                          <span
                            className={`badge-eo ${
                              alerta.resolvido
                                ? 'badge-open'
                                : 'badge-amber-dashed'
                            }`}
                          >
                            {alerta.resolvido ? 'RESOLVIDO' : 'EM ABERTO'}
                          </span>
                          <span className="mono admin-muted-small">
                            {alerta.id} ·{' '}
                            {formatarDataHoraPtBr(alerta.timestamp)}
                          </span>
                        </div>

                        <div className="etir-alert-actions">
                          <button
                            type="button"
                            className="btn-primary-compact"
                            onClick={() =>
                              handleAcionarExportacaoEtir(alerta.id)
                            }
                          >
                            Exportar Pacote de Incidente (JSON/ETIR)
                          </button>
                          <button
                            type="button"
                            className="btn-card-action"
                            onClick={() =>
                              onAlternarResolucaoAlerta(
                                alerta.id,
                                !alerta.resolvido
                              )
                            }
                          >
                            {alerta.resolvido
                              ? 'Reabrir Alerta'
                              : 'Marcar como Resolvido'}
                          </button>
                        </div>
                      </div>

                      <p className="etir-alert-summary">{alerta.resumo}</p>

                      <div className="etir-alert-meta-grid">
                        <div>
                          <span className="admin-meta-label">Ator</span>
                          <span className="admin-meta-value">
                            {alerta.ator_nome}{' '}
                            <code className="mono">({alerta.ator_id})</code>
                            {atorInfo
                              ? ` · ${LABEL_PERFIL[atorInfo.perfil]} · Escopo ${atorInfo.escopo_descoberta_restrita}`
                              : ''}
                          </span>
                        </div>

                        <div>
                          <span className="admin-meta-label">
                            Recurso Afetado
                          </span>
                          <span className="admin-meta-value mono">
                            {cenaRel
                              ? `${cenaRel.stac_id} (${cenaRel.id} · ${cenaRel.classificacao})`
                              : pedidoRel
                                ? `${pedidoRel.codigo} (${pedidoRel.id})`
                                : alerta.recurso_id ?? 'Não informado'}
                          </span>
                        </div>

                        <div>
                          <span className="admin-meta-label">
                            Evidências Correlacionadas
                          </span>
                          <span className="admin-meta-value mono">
                            {alerta.log_ids_relacionados.length > 0
                              ? alerta.log_ids_relacionados.join(', ')
                              : 'Nenhum log vinculado'}
                          </span>
                        </div>

                        {checksumRel && (
                          <div>
                            <span className="admin-meta-label">
                              file:checksum / sha256_mock
                            </span>
                            <span className="admin-meta-value mono admin-wrap-all">
                              {checksumRel}
                            </span>
                          </div>
                        )}
                      </div>

                      {alerta.resolvido && alerta.resolvido_em && (
                        <div className="admin-muted-small">
                          Resolvido em {formatarDataHoraPtBr(alerta.resolvido_em)}{' '}
                          por{' '}
                          {alerta.resolvido_por
                            ? (usuariosPorId.get(alerta.resolvido_por)?.nome ??
                              alerta.resolvido_por)
                            : 'ADMIN'}
                          .
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* SUBABA 2: AUDITORIA GERAL & RECLASSIFICAÇÃO */}
        {subAbaAtiva === 'AUDITORIA' && (
          <div className="admin-section-stack">
            <section
              className="cope-section-card"
              aria-label="Controle de reclassificação de cenas STAC"
            >
              <div className="cope-section-header">
                <div>
                  <h3 className="admin-card-title">
                    Reclassificação de Cenas (ABERTA ↔ RESTRITA)
                  </h3>
                  <p className="admin-card-subtitle">
                    Alterações exigem motivo obrigatório (mínimo 10 caracteres)
                    e gravam automaticamente log de auditoria + alerta ETIR (
                    <code>TROCA_CLASSIFICACAO</code>).
                  </p>
                </div>
              </div>

              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Cena STAC</th>
                      <th>Sistema / Sensor</th>
                      <th>Classificação</th>
                      <th>Liberações Pontuais</th>
                      <th>file:checksum (sha256_mock)</th>
                      <th>Ação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {estado.cenas.map((cena) => {
                      const sys = sistemasPorId.get(cena.sistema_id);
                      const checksum =
                        cena.assets.visual['file:checksum'] || cena.sha256_mock;
                      const liberadosCount = estado.usuarios.filter((u) =>
                        u.cenas_restritas_autorizadas_ids.includes(cena.id)
                      ).length;
                      const novaClassificacao: ClassificacaoCena =
                        cena.classificacao === 'ABERTA' ? 'RESTRITA' : 'ABERTA';
                      const expandida = cenaReclassId === cena.id;

                      return (
                        <tr key={cena.id}>
                          <td>
                            <div className="admin-cell-main">
                              <strong className="mono">{cena.stac_id}</strong>
                              <span className="admin-muted-small">
                                {cena.titulo} · {cena.regiao_label}
                              </span>
                            </div>
                          </td>
                          <td>
                            <div className="admin-cell-main">
                              <span>{sys ? sys.sigla : cena.sistema_id}</span>
                              <span className="admin-muted-small">
                                {LABEL_SENSOR[cena.tipo_sensor]}
                              </span>
                            </div>
                          </td>
                          <td>
                            <span
                              className={`badge-eo ${
                                cena.classificacao === 'ABERTA'
                                  ? 'badge-open'
                                  : 'badge-restricted'
                              }`}
                            >
                              {cena.classificacao}
                            </span>
                          </td>
                          <td className="mono">{liberadosCount} conta(s)</td>
                          <td>
                            <code
                              className="mono admin-sha-compact"
                              title={checksum}
                            >
                              {checksum.slice(0, 26)}…
                            </code>
                          </td>
                          <td>
                            {!expandida ? (
                              <button
                                type="button"
                                className="btn-card-action"
                                onClick={() => {
                                  setCenaReclassId(cena.id);
                                  setMotivoReclass('');
                                  setErroReclass(null);
                                }}
                              >
                                {cena.classificacao} → {novaClassificacao}
                              </button>
                            ) : (
                              <form
                                className="admin-inline-reclass-form"
                                onSubmit={(ev) =>
                                  handleSubmitReclassificacao(
                                    ev,
                                    cena.id,
                                    novaClassificacao
                                  )
                                }
                              >
                                <textarea
                                  className="eo-textarea"
                                  rows={2}
                                  placeholder="Motivo obrigatório (mín. 10 caracteres)..."
                                  value={motivoReclass}
                                  onChange={(e) =>
                                    setMotivoReclass(e.target.value)
                                  }
                                  required
                                />
                                {erroReclass && (
                                  <div
                                    className="inline-alert inline-alert-error"
                                    role="alert"
                                  >
                                    {erroReclass}
                                  </div>
                                )}
                                <div className="governance-actions">
                                  <button
                                    type="submit"
                                    className="btn-primary-compact"
                                    disabled={motivoReclass.trim().length < 10}
                                  >
                                    Confirmar → {novaClassificacao}
                                  </button>
                                  <button
                                    type="button"
                                    className="btn-card-action"
                                    onClick={() => {
                                      setCenaReclassId(null);
                                      setMotivoReclass('');
                                      setErroReclass(null);
                                    }}
                                  >
                                    Cancelar
                                  </button>
                                </div>
                              </form>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            <section
              className="cope-section-card"
              aria-label="Tabela geral de logs de auditoria"
            >
              <div className="cope-section-header">
                <div>
                  <h3 className="admin-card-title">
                    Trilha Geral de Auditoria ({logsFiltrados.length} de{' '}
                    {estado.logs.length})
                  </h3>
                  <p className="admin-card-subtitle">
                    Eventos locais registrados em `localStorage` (máximo de 500
                    registros mais recentes).
                  </p>
                </div>
                {(buscaLog ||
                  filtroAtorLog !== 'TODOS' ||
                  filtroAcaoLog !== 'TODAS' ||
                  filtroResultadoLog !== 'TODOS') && (
                  <button
                    type="button"
                    className="btn-clear-filters"
                    onClick={() => {
                      setBuscaLog('');
                      setFiltroAtorLog('TODOS');
                      setFiltroAcaoLog('TODAS');
                      setFiltroResultadoLog('TODOS');
                    }}
                  >
                    Limpar filtros
                  </button>
                )}
              </div>

              <div className="admin-filters-grid-4">
                <div className="filter-group">
                  <label htmlFor="log-busca" className="filter-label">
                    Buscar nos logs
                  </label>
                  <input
                    id="log-busca"
                    type="search"
                    className="eo-input"
                    placeholder="Detalhes, recurso, sha256, ID..."
                    value={buscaLog}
                    onChange={(e) => setBuscaLog(e.target.value)}
                  />
                </div>

                <div className="filter-group">
                  <label htmlFor="log-ator" className="filter-label">
                    Ator
                  </label>
                  <select
                    id="log-ator"
                    className="eo-select"
                    value={filtroAtorLog}
                    onChange={(e) => setFiltroAtorLog(e.target.value)}
                  >
                    <option value="TODOS">Todos os atores</option>
                    {atoresDisponiveisLog.map(([id, nome]) => (
                      <option key={id} value={id}>
                        {nome} ({id})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="filter-group">
                  <label htmlFor="log-acao" className="filter-label">
                    Ação
                  </label>
                  <select
                    id="log-acao"
                    className="eo-select"
                    value={filtroAcaoLog}
                    onChange={(e) => setFiltroAcaoLog(e.target.value)}
                  >
                    <option value="TODAS">Todas as ações</option>
                    {acoesDisponiveisLog.map((acao) => (
                      <option key={acao} value={acao}>
                        {acao}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="filter-group">
                  <label htmlFor="log-resultado" className="filter-label">
                    Resultado
                  </label>
                  <select
                    id="log-resultado"
                    className="eo-select"
                    value={filtroResultadoLog}
                    onChange={(e) =>
                      setFiltroResultadoLog(
                        e.target.value as 'TODOS' | ResultadoAuditoria
                      )
                    }
                  >
                    <option value="TODOS">Todos</option>
                    <option value="SUCESSO">SUCESSO</option>
                    <option value="NEGADO">NEGADO</option>
                    <option value="BLOQUEADO">BLOQUEADO</option>
                  </select>
                </div>
              </div>

              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Data/Hora</th>
                      <th>Ator</th>
                      <th>Ação / Recurso</th>
                      <th>Resultado</th>
                      <th>Detalhes &amp; Integridade</th>
                    </tr>
                  </thead>
                  <tbody>
                    {logsFiltrados.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="admin-table-empty">
                          Nenhum log encontrado para os filtros aplicados.
                        </td>
                      </tr>
                    ) : (
                      logsFiltrados.map((log) => (
                        <tr key={log.id}>
                          <td className="mono admin-nowrap">
                            <div>{formatarDataHoraPtBr(log.timestamp)}</div>
                            <div className="admin-muted-small">{log.id}</div>
                          </td>
                          <td>
                            <div className="admin-cell-main">
                              <strong>{log.usuario_nome}</strong>
                              <span className="admin-muted-small mono">
                                {LABEL_PERFIL[log.usuario_perfil]} ·{' '}
                                {log.usuario_id}
                              </span>
                            </div>
                          </td>
                          <td>
                            <div className="admin-cell-main">
                              <code className="mono">{log.acao}</code>
                              <span className="admin-muted-small">
                                {LABEL_RECURSO_AUDITORIA[log.recurso_tipo]} ·{' '}
                                <code className="mono">{log.recurso_id}</code>
                              </span>
                            </div>
                          </td>
                          <td>
                            <span
                              className={`badge-eo ${classeResultadoLog(
                                log.resultado
                              )}`}
                            >
                              {LABEL_RESULTADO_AUDITORIA[log.resultado]}
                            </span>
                          </td>
                          <td>
                            <div className="admin-cell-main">
                              <span>{log.detalhes}</span>
                              {log.sha256_mock && (
                                <code className="mono admin-muted-small admin-wrap-all">
                                  {log.sha256_mock}
                                </code>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}

        {/* SUBABA 3: USUÁRIOS & HIGIENE DE CONTAS */}
        {subAbaAtiva === 'USUARIOS' && (
          <div className="admin-section-stack">
            <div className="cope-section-card">
              <div className="cope-section-header">
                <div>
                  <h3 className="admin-card-title">
                    Gestão de Usuários e Higiene de Contas
                  </h3>
                  <p className="admin-card-subtitle">
                    Controle de perfis, escopo de descoberta restrita,
                    liberações pontuais, bloqueio imediato e reativação
                    auditada.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn-primary-compact"
                  onClick={handleAbrirNovoUsuario}
                >
                  + Novo Usuário
                </button>
              </div>

              <div className="admin-quick-chips" role="group" aria-label="Filtros rápidos de contas">
                <button
                  type="button"
                  className={`admin-chip ${
                    filtroRapidoUsuario === 'TODAS' ? 'admin-chip-active' : ''
                  }`}
                  onClick={() => setFiltroRapidoUsuario('TODAS')}
                >
                  Todas ({estado.usuarios.length})
                </button>
                <button
                  type="button"
                  className={`admin-chip ${
                    filtroRapidoUsuario === 'CONTAS_INATIVAS'
                      ? 'admin-chip-active'
                      : ''
                  }`}
                  onClick={() => setFiltroRapidoUsuario('CONTAS_INATIVAS')}
                >
                  Contas Inativas (&gt; 90d ou INATIVA) ({contasInativasFiltroCount})
                </button>
                <button
                  type="button"
                  className={`admin-chip ${
                    filtroRapidoUsuario === 'INATIVAS_HABILITADAS'
                      ? 'admin-chip-active'
                      : ''
                  }`}
                  onClick={() => setFiltroRapidoUsuario('INATIVAS_HABILITADAS')}
                >
                  &gt; 90d ainda ATIVAS ({higiene.inativasAindaHabilitadas.length})
                </button>
                <button
                  type="button"
                  className={`admin-chip ${
                    filtroRapidoUsuario === 'ADMINS_ATIVOS'
                      ? 'admin-chip-active'
                      : ''
                  }`}
                  onClick={() => setFiltroRapidoUsuario('ADMINS_ATIVOS')}
                >
                  ADMINs Ativos ({higiene.adminsAtivos.length})
                </button>
                <button
                  type="button"
                  className={`admin-chip ${
                    filtroRapidoUsuario === 'BLOQUEADAS'
                      ? 'admin-chip-active'
                      : ''
                  }`}
                  onClick={() => setFiltroRapidoUsuario('BLOQUEADAS')}
                >
                  Bloqueadas ({higiene.bloqueadas.length})
                </button>
              </div>

              <div className="filter-grid-2">
                <div className="filter-group">
                  <label htmlFor="usr-busca" className="filter-label">
                    Buscar usuário, e-mail ou órgão
                  </label>
                  <input
                    id="usr-busca"
                    type="search"
                    className="eo-input"
                    placeholder="Ex.: Ana, @exemplo.local, Defesa Civil..."
                    value={buscaUsuario}
                    onChange={(e) => setBuscaUsuario(e.target.value)}
                  />
                </div>
                <div className="filter-group">
                  <label htmlFor="usr-perfil-filtro" className="filter-label">
                    Filtrar por perfil
                  </label>
                  <select
                    id="usr-perfil-filtro"
                    className="eo-select"
                    value={filtroPerfilUsuario}
                    onChange={(e) =>
                      setFiltroPerfilUsuario(
                        e.target.value as 'TODOS' | PerfilUsuario
                      )
                    }
                  >
                    <option value="TODOS">Todos os perfis</option>
                    <option value="SOLICITANTE">Solicitante</option>
                    <option value="ENGENHEIRO_COPE">Engenheiro COPE</option>
                    <option value="ADMIN">ADMIN</option>
                  </select>
                </div>
              </div>

              {erroAcaoUsuario && (
                <div className="inline-alert inline-alert-error" role="alert">
                  {erroAcaoUsuario}
                </div>
              )}

              {formUsuarioAberto && (
                <form
                  className="admin-crud-form"
                  onSubmit={handleSubmitUsuario}
                >
                  <div className="cope-section-header">
                    <h4 className="admin-form-title">
                      {usuarioEditandoId
                        ? 'Editar Conta de Usuário'
                        : 'Cadastrar Novo Usuário (Simulado)'}
                    </h4>
                    <button
                      type="button"
                      className="btn-icon-subtle"
                      onClick={() => {
                        setFormUsuarioAberto(false);
                        setUsuarioEditandoId(null);
                      }}
                      aria-label="Fechar formulário de usuário"
                    >
                      ✕
                    </button>
                  </div>

                  <div className="form-grid-3">
                    <div className="filter-group">
                      <label htmlFor="usr-nome" className="filter-label">
                        Nome completo *
                      </label>
                      <input
                        id="usr-nome"
                        className="eo-input"
                        value={formUsuario.nome}
                        onChange={(e) =>
                          setFormUsuario((p) => ({ ...p, nome: e.target.value }))
                        }
                        required
                      />
                    </div>
                    <div className="filter-group">
                      <label htmlFor="usr-email" className="filter-label">
                        E-mail institucional (simulado) *
                      </label>
                      <input
                        id="usr-email"
                        type="email"
                        className="eo-input"
                        placeholder="usuario@exemplo.local"
                        value={formUsuario.email}
                        onChange={(e) =>
                          setFormUsuario((p) => ({
                            ...p,
                            email: e.target.value,
                          }))
                        }
                        required
                      />
                    </div>
                    <div className="filter-group">
                      <label htmlFor="usr-orgao" className="filter-label">
                        Órgão / Unidade *
                      </label>
                      <input
                        id="usr-orgao"
                        className="eo-input"
                        value={formUsuario.orgao}
                        onChange={(e) =>
                          setFormUsuario((p) => ({
                            ...p,
                            orgao: e.target.value,
                          }))
                        }
                        required
                      />
                    </div>
                  </div>

                  <div className="form-grid-3">
                    <div className="filter-group">
                      <label htmlFor="usr-perfil" className="filter-label">
                        Perfil *
                      </label>
                      <select
                        id="usr-perfil"
                        className="eo-select"
                        value={formUsuario.perfil}
                        onChange={(e) =>
                          setFormUsuario((p) => ({
                            ...p,
                            perfil: e.target.value as PerfilUsuario,
                          }))
                        }
                      >
                        <option value="SOLICITANTE">Solicitante</option>
                        <option value="ENGENHEIRO_COPE">Engenheiro COPE</option>
                        <option value="ADMIN">ADMIN</option>
                      </select>
                    </div>
                    <div className="filter-group">
                      <label htmlFor="usr-status" className="filter-label">
                        Status da conta *
                      </label>
                      <select
                        id="usr-status"
                        className="eo-select"
                        value={formUsuario.status_conta}
                        onChange={(e) =>
                          setFormUsuario((p) => ({
                            ...p,
                            status_conta: e.target.value as StatusConta,
                          }))
                        }
                      >
                        <option value="ATIVA">ATIVA</option>
                        <option value="INATIVA">INATIVA</option>
                        <option value="BLOQUEADA">BLOQUEADA</option>
                      </select>
                    </div>
                    <div className="filter-group">
                      <label htmlFor="usr-escopo" className="filter-label">
                        Escopo descoberta restrita
                      </label>
                      <select
                        id="usr-escopo"
                        className="eo-select"
                        value={formUsuario.escopo_descoberta_restrita}
                        onChange={(e) =>
                          setFormUsuario((p) => ({
                            ...p,
                            escopo_descoberta_restrita: e.target
                              .value as EscopoDescobertaRestrita,
                          }))
                        }
                      >
                        <option value="SILENCIOSO">SILENCIOSO</option>
                        <option value="DESCOBERTA_LIBERACAO">
                          DESCOBERTA_LIBERACAO
                        </option>
                      </select>
                    </div>
                  </div>

                  <div className="filter-group">
                    <label htmlFor="usr-ultimo-acesso" className="filter-label">
                      Último acesso (simulação de higiene &gt; 90 dias)
                    </label>
                    <div className="admin-date-presets">
                      <input
                        id="usr-ultimo-acesso"
                        type="date"
                        className="eo-input admin-date-input"
                        value={formUsuario.ultimo_acesso_data}
                        onChange={(e) =>
                          setFormUsuario((p) => ({
                            ...p,
                            ultimo_acesso_data: e.target.value,
                          }))
                        }
                        required
                      />
                      <button
                        type="button"
                        className="btn-card-action"
                        onClick={() =>
                          setFormUsuario((p) => ({
                            ...p,
                            ultimo_acesso_data: diasAtrasParaInputData(0),
                          }))
                        }
                      >
                        Hoje
                      </button>
                      <button
                        type="button"
                        className="btn-card-action"
                        onClick={() =>
                          setFormUsuario((p) => ({
                            ...p,
                            ultimo_acesso_data: diasAtrasParaInputData(45),
                          }))
                        }
                      >
                        Há 45 dias
                      </button>
                      <button
                        type="button"
                        className="btn-card-action"
                        onClick={() =>
                          setFormUsuario((p) => ({
                            ...p,
                            ultimo_acesso_data: diasAtrasParaInputData(120),
                          }))
                        }
                      >
                        Há 120 dias (&gt; 90d)
                      </button>
                    </div>
                  </div>

                  <div className="filter-group">
                    <span className="filter-label">
                      Cenas RESTRITA autorizadas pontualmente (
                      {formUsuario.cenas_restritas_autorizadas_ids.length})
                    </span>
                    {cenasParaAutorizacao.length === 0 ? (
                      <span className="admin-muted-small">
                        Nenhuma cena classificada como RESTRITA no acervo atual.
                      </span>
                    ) : (
                      <div className="admin-checkbox-grid">
                        {cenasParaAutorizacao.map((cena) => {
                          const marcada =
                            formUsuario.cenas_restritas_autorizadas_ids.includes(
                              cena.id
                            );
                          return (
                            <label
                              key={cena.id}
                              className="admin-checkbox-card"
                            >
                              <input
                                type="checkbox"
                                checked={marcada}
                                onChange={() =>
                                  handleToggleCenaAutorizada(cena.id)
                                }
                              />
                              <span>
                                <strong className="mono">{cena.stac_id}</strong>{' '}
                                — {cena.titulo} ({cena.classificacao})
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {erroFormUsuario && (
                    <div
                      className="inline-alert inline-alert-error"
                      role="alert"
                    >
                      {erroFormUsuario}
                    </div>
                  )}

                  <div className="governance-actions">
                    <button type="submit" className="btn-primary-compact">
                      {usuarioEditandoId
                        ? 'Salvar Alterações'
                        : 'Criar Conta'}
                    </button>
                    <button
                      type="button"
                      className="btn-card-action"
                      onClick={() => {
                        setFormUsuarioAberto(false);
                        setUsuarioEditandoId(null);
                      }}
                    >
                      Cancelar
                    </button>
                  </div>
                </form>
              )}

              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Usuário / Órgão</th>
                      <th>Perfil &amp; Escopo</th>
                      <th>Status</th>
                      <th>Último Acesso</th>
                      <th>Liberações</th>
                      <th>Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {usuariosFiltrados.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="admin-table-empty">
                          Nenhuma conta encontrada para o filtro selecionado.
                        </td>
                      </tr>
                    ) : (
                      usuariosFiltrados.map((u) => {
                        const diasSemAcesso = diasDesdeUltimoAcesso(u);
                        const expirada = estaContaInativaHaMaisDeDias(
                          u,
                          LIMITE_DIAS_INATIVIDADE
                        );
                        const ehSessaoAtual = u.id === usuarioAtual.id;
                        const ehUltimoAdminAtivo =
                          u.perfil === 'ADMIN' &&
                          u.status_conta === 'ATIVA' &&
                          higiene.adminsAtivos.length <= 1;
                        const vinc = vinculosUsuarioPorId.get(u.id) ?? {
                          pedidos: 0,
                          entregas: 0,
                        };
                        const temVinculos = vinc.pedidos > 0 || vinc.entregas > 0;
                        const podeRemover =
                          !ehSessaoAtual && !ehUltimoAdminAtivo && !temVinculos;
                        const reativando = reativandoUsuarioId === u.id;

                        return (
                          <tr
                            key={u.id}
                            className={
                              expirada && u.status_conta === 'ATIVA'
                                ? 'admin-row-warn'
                                : ''
                            }
                          >
                            <td>
                              <div className="admin-cell-main">
                                <strong>
                                  {u.nome}{' '}
                                  {ehSessaoAtual && (
                                    <span className="badge-eo badge-stac">
                                      Sessão atual
                                    </span>
                                  )}
                                </strong>
                                <span className="admin-muted-small mono">
                                  {u.email} · {u.id}
                                </span>
                                <span className="admin-muted-small">
                                  {u.orgao}
                                </span>
                              </div>
                            </td>
                            <td>
                              <div className="admin-cell-main">
                                <span className="badge-eo badge-sensor">
                                  {LABEL_PERFIL[u.perfil]}
                                </span>
                                <span className="admin-muted-small mono">
                                  {u.escopo_descoberta_restrita}
                                </span>
                              </div>
                            </td>
                            <td>
                              <span
                                className={classeStatusContaAdmin(
                                  u.status_conta
                                )}
                              >
                                {u.status_conta}
                              </span>
                            </td>
                            <td>
                              <div className="admin-cell-main">
                                <span>
                                  {formatarDataCurtaPtBr(u.ultimo_acesso_em)}
                                </span>
                                <span
                                  className={`admin-muted-small ${
                                    expirada ? 'admin-text-danger' : ''
                                  }`}
                                >
                                  Há {diasSemAcesso} dia(s)
                                  {expirada ? ' (> 90d)' : ''}
                                </span>
                              </div>
                            </td>
                            <td className="mono">
                              {u.cenas_restritas_autorizadas_ids.length} cena(s)
                            </td>
                            <td>
                              <div className="admin-row-actions">
                                <button
                                  type="button"
                                  className="btn-card-action"
                                  onClick={() => handleAbrirEditarUsuario(u)}
                                >
                                  Editar
                                </button>

                                {u.status_conta !== 'BLOQUEADA' && (
                                  <button
                                    type="button"
                                    className="btn-danger-outline"
                                    disabled={
                                      ehSessaoAtual || ehUltimoAdminAtivo
                                    }
                                    title={
                                      ehSessaoAtual
                                        ? 'Não é possível bloquear a própria sessão ativa'
                                        : ehUltimoAdminAtivo
                                          ? 'Não é possível bloquear o último ADMIN ativo'
                                          : 'Bloqueio imediato auditado com alerta ETIR BLOQUEIO_CONTA'
                                    }
                                    onClick={() => {
                                      if (operacaoAdminEmCurso) return;
                                      setErroAcaoUsuario(null);
                                      setOperacaoAdminEmCurso(`BLOQ_${u.id}`);
                                      void Promise.resolve(
                                        onBloquearContaImediato(u.id)
                                      )
                                        .then((res) => {
                                          if (!res.ok) {
                                            setErroAcaoUsuario(
                                              res.erro ??
                                                'Falha ao bloquear conta.'
                                            );
                                          }
                                        })
                                        .finally(() =>
                                          setOperacaoAdminEmCurso(null)
                                        );
                                    }}
                                  >
                                    Bloquear
                                  </button>
                                )}

                                {u.status_conta === 'ATIVA' && (
                                  <button
                                    type="button"
                                    className="btn-card-action"
                                    disabled={
                                      ehSessaoAtual || ehUltimoAdminAtivo
                                    }
                                    title={
                                      ehSessaoAtual
                                        ? 'Não é possível inativar a própria sessão ativa'
                                        : ehUltimoAdminAtivo
                                          ? 'Não é possível inativar o último ADMIN ativo'
                                          : 'Alterar status da conta para INATIVA'
                                    }
                                    onClick={() => {
                                      if (operacaoAdminEmCurso) return;
                                      setErroAcaoUsuario(null);
                                      setOperacaoAdminEmCurso(`INAT_${u.id}`);
                                      void Promise.resolve(onInativarConta(u.id))
                                        .then((res) => {
                                          if (!res.ok) {
                                            setErroAcaoUsuario(
                                              res.erro ??
                                                'Falha ao inativar conta.'
                                            );
                                          }
                                        })
                                        .finally(() =>
                                          setOperacaoAdminEmCurso(null)
                                        );
                                    }}
                                  >
                                    Inativar
                                  </button>
                                )}

                                {(u.status_conta !== 'ATIVA' || expirada) && (
                                  <button
                                    type="button"
                                    className="btn-card-action"
                                    onClick={() => {
                                      setReativandoUsuarioId(u.id);
                                      setJustificativaReativacao('');
                                      setErroReativacao(null);
                                    }}
                                  >
                                    Reativar
                                  </button>
                                )}

                                <button
                                  type="button"
                                  className="btn-danger-outline"
                                  disabled={!podeRemover}
                                  title={
                                    ehSessaoAtual
                                      ? 'Não é possível remover a sessão ativa'
                                      : ehUltimoAdminAtivo
                                        ? 'Não é possível remover o último ADMIN ativo'
                                        : temVinculos
                                          ? `Conta possui vínculo (${vinc.pedidos} pedido(s), ${vinc.entregas} entrega(s)); prefira Bloquear ou Inativar`
                                          : 'Remover conta sem vínculos operacionais'
                                  }
                                  onClick={() => {
                                    if (operacaoAdminEmCurso) return;
                                    setErroAcaoUsuario(null);
                                    if (
                                      !window.confirm(
                                        `Confirma remover permanentemente a conta "${u.nome}"?`
                                      )
                                    ) {
                                      return;
                                    }
                                    setOperacaoAdminEmCurso(`REM_USR_${u.id}`);
                                    void Promise.resolve(
                                      onRemoverUsuarioSeguro(u.id)
                                    )
                                      .then((res) => {
                                        if (!res.ok) {
                                          setErroAcaoUsuario(
                                            res.erro ??
                                              'Falha ao remover conta.'
                                          );
                                        }
                                      })
                                      .finally(() =>
                                        setOperacaoAdminEmCurso(null)
                                      );
                                  }}
                                >
                                  Remover
                                </button>
                              </div>

                              {reativando && (
                                <form
                                  className="admin-inline-reclass-form"
                                  onSubmit={(ev) =>
                                    handleConfirmarReativacao(ev, u.id)
                                  }
                                >
                                  <textarea
                                    className="eo-textarea"
                                    rows={2}
                                    placeholder="Justificativa obrigatória para reativação auditada (mín. 10 caract.)..."
                                    value={justificativaReativacao}
                                    onChange={(e) =>
                                      setJustificativaReativacao(e.target.value)
                                    }
                                    required
                                  />
                                  {erroReativacao && (
                                    <div
                                      className="inline-alert inline-alert-error"
                                      role="alert"
                                    >
                                      {erroReativacao}
                                    </div>
                                  )}
                                  <div className="governance-actions">
                                    <button
                                      type="submit"
                                      className="btn-primary-compact"
                                      disabled={
                                        justificativaReativacao.trim().length <
                                        10
                                      }
                                    >
                                      Confirmar Reativação
                                    </button>
                                    <button
                                      type="button"
                                      className="btn-card-action"
                                      onClick={() => {
                                        setReativandoUsuarioId(null);
                                        setJustificativaReativacao('');
                                        setErroReativacao(null);
                                      }}
                                    >
                                      Cancelar
                                    </button>
                                  </div>
                                </form>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* SUBABA 4: SISTEMAS ESPACIAIS */}
        {subAbaAtiva === 'SISTEMAS' && (
          <div className="admin-section-stack">
            <div className="cope-section-card">
              <div className="cope-section-header">
                <div>
                  <h3 className="admin-card-title">
                    Catálogo de Sistemas Espaciais (SAR, Óptico e Comercial)
                  </h3>
                  <p className="admin-card-subtitle">
                    Sistemas cadastrados ou alterados aqui refletem
                    imediatamente nos filtros do Catálogo, no Novo Pedido e na
                    Fila COPE.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn-primary-compact"
                  onClick={handleAbrirNovoSistema}
                >
                  + Novo Sistema Espacial
                </button>
              </div>

              {erroAcaoSistema && (
                <div className="inline-alert inline-alert-error" role="alert">
                  {erroAcaoSistema}
                </div>
              )}

              {sistemaConflitoRemocao && (
                <div className="inline-alert inline-alert-amber" role="alert">
                  <div>
                    <strong>Remoção física bloqueada (409 Conflict):</strong>{' '}
                    {sistemaConflitoRemocao.mensagem}
                  </div>
                  <div className="governance-actions">
                    <button
                      type="button"
                      className="btn-primary-compact"
                      disabled={Boolean(operacaoAdminEmCurso)}
                      onClick={() => {
                        setOperacaoAdminEmCurso(
                          `INATIVAR_SYS_${sistemaConflitoRemocao.id}`
                        );
                        void Promise.resolve(
                          onRemoverSistemaSeguro(sistemaConflitoRemocao.id, true)
                        )
                          .then((res) => {
                            if (!res.ok) {
                              setErroAcaoSistema(
                                res.erro ?? 'Falha ao inativar sistema.'
                              );
                            } else {
                              setSistemaConflitoRemocao(null);
                            }
                          })
                          .finally(() => setOperacaoAdminEmCurso(null));
                      }}
                    >
                      Inativar {sistemaConflitoRemocao.sigla} com Segurança
                    </button>
                    <button
                      type="button"
                      className="btn-card-action"
                      onClick={() => setSistemaConflitoRemocao(null)}
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              )}

              {formSistemaAberto && (
                <form
                  className="admin-crud-form"
                  onSubmit={handleSubmitSistema}
                >
                  <div className="cope-section-header">
                    <h4 className="admin-form-title">
                      {sistemaEditandoId
                        ? 'Editar Sistema Espacial'
                        : 'Cadastrar Novo Sistema Espacial'}
                    </h4>
                    <button
                      type="button"
                      className="btn-icon-subtle"
                      onClick={() => {
                        setFormSistemaAberto(false);
                        setSistemaEditandoId(null);
                      }}
                      aria-label="Fechar formulário de sistema"
                    >
                      ✕
                    </button>
                  </div>

                  <div className="form-grid-3">
                    <div className="filter-group">
                      <label htmlFor="sys-nome" className="filter-label">
                        Nome do sistema (livre) *
                      </label>
                      <input
                        id="sys-nome"
                        className="eo-input"
                        placeholder="Ex.: Constelação Radar X (Simulado)"
                        value={formSistema.nome}
                        onChange={(e) =>
                          setFormSistema((p) => ({
                            ...p,
                            nome: e.target.value,
                          }))
                        }
                        required
                      />
                    </div>
                    <div className="filter-group">
                      <label htmlFor="sys-sigla" className="filter-label">
                        Sigla única *
                      </label>
                      <input
                        id="sys-sigla"
                        className="eo-input mono"
                        placeholder="Ex.: SAR-X2"
                        value={formSistema.sigla}
                        disabled={modoApi && Boolean(sistemaEditandoId)}
                        onChange={(e) =>
                          setFormSistema((p) => ({
                            ...p,
                            sigla: e.target.value.toUpperCase(),
                          }))
                        }
                        required
                      />
                    </div>
                    <div className="filter-group">
                      <label htmlFor="sys-sensor" className="filter-label">
                        Tecnologia *
                      </label>
                      <select
                        id="sys-sensor"
                        className="eo-select"
                        value={formSistema.tipo_sensor}
                        onChange={(e) =>
                          setFormSistema((p) => ({
                            ...p,
                            tipo_sensor: e.target.value as TipoSensor,
                          }))
                        }
                      >
                        <option value="SAR">SAR (Radar)</option>
                        <option value="OPTICO">Óptico</option>
                        <option value="COMERCIAL">Comercial VHR</option>
                      </select>
                    </div>
                  </div>

                  <div className="form-grid-3">
                    <div className="filter-group">
                      <label htmlFor="sys-operador" className="filter-label">
                        Operador / Fornecedor *
                      </label>
                      <input
                        id="sys-operador"
                        className="eo-input"
                        placeholder="Ex.: Operador Público (SIM)"
                        value={formSistema.operador}
                        onChange={(e) =>
                          setFormSistema((p) => ({
                            ...p,
                            operador: e.target.value,
                          }))
                        }
                        required
                      />
                    </div>
                    <div className="filter-group">
                      <label htmlFor="sys-gsd" className="filter-label">
                        Resolução / GSD (m) *
                      </label>
                      <input
                        id="sys-gsd"
                        type="number"
                        min="0.1"
                        step="0.1"
                        className="eo-input"
                        value={formSistema.resolucao_m}
                        onChange={(e) =>
                          setFormSistema((p) => ({
                            ...p,
                            resolucao_m: e.target.value,
                          }))
                        }
                        required
                      />
                    </div>
                    <div className="filter-group">
                      <label htmlFor="sys-banda" className="filter-label">
                        Banda ou espectro *
                      </label>
                      <input
                        id="sys-banda"
                        className="eo-input"
                        placeholder="Ex.: Banda X (HH/HV) ou RGB+NIR"
                        value={formSistema.banda_ou_espectro}
                        onChange={(e) =>
                          setFormSistema((p) => ({
                            ...p,
                            banda_ou_espectro: e.target.value,
                          }))
                        }
                        required
                      />
                    </div>
                  </div>

                  <label className="cope-checkbox-inline">
                    <input
                      type="checkbox"
                      checked={formSistema.ativo}
                      onChange={(e) =>
                        setFormSistema((p) => ({
                          ...p,
                          ativo: e.target.checked,
                        }))
                      }
                    />
                    <span>
                      Sistema ativo para novas solicitações e recomendação na
                      Fila COPE
                    </span>
                  </label>

                  {erroFormSistema && (
                    <div
                      className="inline-alert inline-alert-error"
                      role="alert"
                    >
                      {erroFormSistema}
                    </div>
                  )}

                  <div className="governance-actions">
                    <button type="submit" className="btn-primary-compact">
                      {sistemaEditandoId
                        ? 'Salvar Sistema'
                        : 'Cadastrar Sistema'}
                    </button>
                    <button
                      type="button"
                      className="btn-card-action"
                      onClick={() => {
                        setFormSistemaAberto(false);
                        setSistemaEditandoId(null);
                      }}
                    >
                      Cancelar
                    </button>
                  </div>
                </form>
              )}

              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Sigla / Nome</th>
                      <th>Tecnologia</th>
                      <th>Operador &amp; Espectro</th>
                      <th>GSD</th>
                      <th>Status</th>
                      <th>Vínculos</th>
                      <th>Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {estado.sistemas.map((sys) => {
                      const vinc =
                        modoApi && sys.cenas_vinculadas_api !== undefined
                          ? {
                              cenas: sys.cenas_vinculadas_api,
                              pedidos: sys.pedidos_vinculados_api ?? 0,
                            }
                          : (vinculosSistemaPorId.get(sys.id) ?? {
                              cenas: 0,
                              pedidos: 0,
                            });
                      const temVinculos = vinc.cenas > 0 || vinc.pedidos > 0;

                      return (
                        <tr key={sys.id}>
                          <td>
                            <div className="admin-cell-main">
                              <strong className="mono">{sys.sigla}</strong>
                              <span>{sys.nome}</span>
                              <span className="admin-muted-small mono">
                                {sys.id}
                              </span>
                            </div>
                          </td>
                          <td>
                            <span className="badge-eo badge-sensor">
                              {LABEL_SENSOR[sys.tipo_sensor]}
                            </span>
                          </td>
                          <td>
                            <div className="admin-cell-main">
                              <span>{sys.operador}</span>
                              <span className="admin-muted-small">
                                {sys.banda_ou_espectro}
                              </span>
                            </div>
                          </td>
                          <td className="mono">{sys.resolucao_m} m</td>
                          <td>
                            <span
                              className={`status-pill ${
                                sys.ativo
                                  ? 'status-pill-ativa'
                                  : 'status-pill-inativa'
                              }`}
                            >
                              {sys.ativo ? 'ATIVO' : 'INATIVO'}
                            </span>
                          </td>
                          <td className="admin-muted-small mono">
                            {vinc.cenas} cena(s) · {vinc.pedidos} pedido(s)
                          </td>
                          <td>
                            <div className="admin-row-actions">
                              <button
                                type="button"
                                className="btn-card-action"
                                onClick={() => handleAbrirEditarSistema(sys.id)}
                              >
                                Editar
                              </button>
                              <button
                                type="button"
                                className="btn-card-action"
                                onClick={() => {
                                  setErroAcaoSistema(null);
                                  onAlternarAtivoSistema(sys.id, !sys.ativo);
                                }}
                              >
                                {sys.ativo ? 'Inativar' : 'Ativar'}
                              </button>
                              <button
                                type="button"
                                className="btn-danger-outline"
                                disabled={
                                  (!modoApi && temVinculos) ||
                                  Boolean(operacaoAdminEmCurso)
                                }
                                title={
                                  temVinculos
                                    ? modoApi
                                      ? `Sistema possui ${vinc.cenas} cena(s) e ${vinc.pedidos} pedido(s). O backend retornará 409 com opção de inativação segura.`
                                      : `Remoção segura bloqueada: ${vinc.cenas} cena(s) e ${vinc.pedidos} pedido(s) referenciam este sistema. Utilize Inativar.`
                                    : 'Remover sistema espacial sem vínculos'
                                }
                                onClick={() => {
                                  setErroAcaoSistema(null);
                                  setSistemaConflitoRemocao(null);
                                  if (
                                    !window.confirm(
                                      `Confirma remover o sistema "${sys.sigla} — ${sys.nome}"?`
                                    )
                                  ) {
                                    return;
                                  }
                                  setOperacaoAdminEmCurso(`REMOVER_SYS_${sys.id}`);
                                  void Promise.resolve(
                                    onRemoverSistemaSeguro(sys.id, false)
                                  )
                                    .then((res) => {
                                      if (!res.ok) {
                                        if (res.requerConfirmacaoInativacao) {
                                          setSistemaConflitoRemocao({
                                            id: sys.id,
                                            sigla: sys.sigla,
                                            mensagem:
                                              res.erro ??
                                              'Sistema possui vínculos ativos. Deseja inativar com segurança?',
                                          });
                                        } else {
                                          setErroAcaoSistema(
                                            res.erro ?? 'Falha ao remover sistema.'
                                          );
                                        }
                                      }
                                    })
                                    .finally(() =>
                                      setOperacaoAdminEmCurso(null)
                                    );
                                }}
                              >
                                Remover
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* Rodapé — Card Discreto de Health Check */}
        <footer
          className="admin-health-footer"
          aria-label="Status do Protótipo e Health Check"
        >
          <div className="admin-health-top">
            <div className="admin-health-title-row">
              <span className="admin-health-label">
                Status {modoApi ? 'da API / Health Detalhado' : 'do Protótipo / Health Check'}
              </span>
              <span
                className={`status-pill ${
                  modoApi
                    ? healthDetalhadoApi?.status === 'ok'
                      ? 'status-pill-ativa'
                      : 'status-pill-inativa'
                    : saude.storage_disponivel
                      ? 'status-pill-ativa'
                      : 'status-pill-bloqueada'
                }`}
              >
                {modoApi
                  ? healthDetalhadoApi
                    ? `API ${healthDetalhadoApi.status.toUpperCase()}`
                    : 'AGUARDANDO HEALTH'
                  : saude.storage_disponivel
                    ? 'localStorage DISPONÍVEL'
                    : 'localStorage INDISPONÍVEL'}
              </span>
              <code className="mono admin-muted-small">
                {modoApi
                  ? `Modos: ${
                      healthDetalhadoApi
                        ? Object.entries(healthDetalhadoApi.modos_operacao)
                            .map(([k, v]) => `${k}=${v}`)
                            .join(' · ')
                        : 'carregando...'
                    }`
                  : `${saude.chave_storage} · Schema v${saude.versao_schema}`}
              </code>
            </div>

            <button
              type="button"
              className="btn-card-action"
              disabled={carregandoAdmin}
              onClick={() => {
                if (modoApi && onRecarregarAdminApi) {
                  void onRecarregarAdminApi();
                } else {
                  setRevalidacaoTick((n) => n + 1);
                }
              }}
            >
              {carregandoAdmin ? 'Revalidando...' : 'Revalidar'}
            </button>
          </div>

          <div className="admin-health-metrics mono">
            {modoApi && healthDetalhadoApi ? (
              <>
                <span>Usuários: {estado.usuarios.length}</span>
                <span>Sistemas: {estado.sistemas.length}</span>
                <span>Cenas STAC: {estado.cenas.length}</span>
                <span>Pedidos STAPI: {estado.pedidos.length}</span>
                <span>Logs: {estado.logs.length}</span>
                <span>Alertas abertos: {alertasAbertos.length} ({estado.alertas.length} total)</span>
                {higieneApi && (
                  <span>
                    Higiene (&gt;90d): {higieneApi.contas_ativas_sem_acesso_90d_count} · ADMINs: {higieneApi.admins_ativos_count}
                  </span>
                )}
                <span>Verificado: {formatarDataHoraPtBr(healthDetalhadoApi.verificado_em_utc)}</span>
              </>
            ) : (
              <>
                <span>Uso: {formatarBytesStorage(saude.bytes_utilizados)} ({saude.bytes_utilizados} B)</span>
                <span>Usuários: {saude.total_usuarios}</span>
                <span>Sistemas: {saude.total_sistemas}</span>
                <span>Cenas STAC: {saude.total_cenas}</span>
                <span>Pedidos STAPI: {saude.total_pedidos}</span>
                <span>Entregas: {estado.entregas.length}</span>
                <span>Logs: {saude.total_logs}/500</span>
                <span>Alertas abertos: {saude.total_alertas_abertos} ({estado.alertas.length} total)</span>
                <span>Verificado: {formatarDataHoraPtBr(saude.verificado_em)}</span>
              </>
            )}
          </div>

          {modoApi && onExportarLogsApi && (
            <div className="admin-banner-actions">
              <button
                type="button"
                className="btn-card-action"
                onClick={() =>
                  void onExportarLogsApi('json', {
                    usuario_id:
                      filtroAtorLog !== 'TODOS' ? filtroAtorLog : undefined,
                    acao: filtroAcaoLog !== 'TODAS' ? filtroAcaoLog : undefined,
                    decisao:
                      filtroResultadoLog === 'SUCESSO'
                        ? 'PERMITIDO'
                        : filtroResultadoLog === 'NEGADO' ||
                            filtroResultadoLog === 'BLOQUEADO'
                          ? 'NEGADO'
                          : undefined,
                  })
                }
              >
                Exportar Logs (JSON)
              </button>
              <button
                type="button"
                className="btn-card-action"
                onClick={() =>
                  void onExportarLogsApi('csv', {
                    usuario_id:
                      filtroAtorLog !== 'TODOS' ? filtroAtorLog : undefined,
                    acao: filtroAcaoLog !== 'TODAS' ? filtroAcaoLog : undefined,
                    decisao:
                      filtroResultadoLog === 'SUCESSO'
                        ? 'PERMITIDO'
                        : filtroResultadoLog === 'NEGADO' ||
                            filtroResultadoLog === 'BLOQUEADO'
                          ? 'NEGADO'
                          : undefined,
                  })
                }
              >
                Exportar Logs (CSV)
              </button>
            </div>
          )}

          <p className="admin-health-disclaimer">
            <strong>Ambiente simulado localmente (Fase 1):</strong> todos os
            dados, hashes e registros operam exclusivamente em{' '}
            <code>localStorage</code>, sem credenciais, tokens ou segredos.{' '}
            <strong>Evolução corporativa:</strong> identidade federada
            (SSO/MFA), trilha de auditoria centralizada e formalização de
            GRCiber/ETIR/GRC entram na transição para o backend institucional.
          </p>
        </footer>
      </div>

      {/* Modal de Prévia do Pacote de Incidente ETIR (JSON) */}
      {previaPacoteEtir && (
        <div
          className="eo-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Prévia do Pacote de Incidente ETIR"
        >
          <div className="eo-modal-card eo-modal-wide">
            <div className="eo-modal-header">
              <div>
                <div className="details-badges-row">
                  <span className="badge-eo badge-restricted mono">
                    {previaPacoteEtir.pacote.schema_versao}
                  </span>
                  <span className="badge-eo badge-sensor mono">
                    {previaPacoteEtir.pacote.ambiente}
                  </span>
                </div>
                <h3 className="eo-modal-title">
                  Pacote de Incidente ETIR — {previaPacoteEtir.pacote.alerta.id}
                </h3>
                <p className="eo-modal-subtitle">
                  Download iniciado ({previaPacoteEtir.nomeArquivoSugerido}) e
                  exportação registrada na trilha de auditoria.
                </p>
              </div>
              <button
                type="button"
                className="btn-icon-subtle"
                onClick={() => setPreviaPacoteEtir(null)}
                aria-label="Fechar prévia do pacote ETIR"
              >
                ✕
              </button>
            </div>

            <div className="eo-modal-body">
              <div className="etir-preview-meta-grid">
                <div>
                  <span className="admin-meta-label">Timestamp da Geração</span>
                  <span className="admin-meta-value mono">
                    {formatarDataHoraPtBr(previaPacoteEtir.pacote.gerado_em)}
                  </span>
                </div>
                <div>
                  <span className="admin-meta-label">Ator &amp; Escopo</span>
                  <span className="admin-meta-value">
                    {previaPacoteEtir.pacote.alerta.ator_nome}{' '}
                    {previaPacoteEtir.escopoDescobertaAtor
                      ? `· Escopo: ${previaPacoteEtir.escopoDescobertaAtor}`
                      : ''}
                  </span>
                </div>
                <div>
                  <span className="admin-meta-label">
                    Cena / Pedido Afetado
                  </span>
                  <span className="admin-meta-value mono">
                    {previaPacoteEtir.cenaAfetada
                      ? `${previaPacoteEtir.cenaAfetada.stac_id} (${previaPacoteEtir.cenaAfetada.classificacao})`
                      : previaPacoteEtir.pedidoAfetado
                        ? `${previaPacoteEtir.pedidoAfetado.codigo} (${previaPacoteEtir.pedidoAfetado.status})`
                        : previaPacoteEtir.pacote.alerta.recurso_id ?? 'N/A'}
                  </span>
                </div>
                <div>
                  <span className="admin-meta-label">
                    file:checksum / sha256_mock
                  </span>
                  <span className="admin-meta-value mono admin-wrap-all">
                    {previaPacoteEtir.checksumEvidenciaPrincipal ??
                      'Não aplicável a este alerta'}
                  </span>
                </div>
              </div>

              <div className="checksum-box">
                <div className="checksum-header">
                  <span className="checksum-label">
                    Integridade do Pacote (integridade_pacote_sha256_mock)
                  </span>
                </div>
                <code className="checksum-value mono">
                  {previaPacoteEtir.pacote.integridade_pacote_sha256_mock}
                </code>
              </div>

              <div className="filter-group">
                <span className="filter-label">
                  Trilha resumida de evidências (
                  {previaPacoteEtir.pacote.evidencias_logs.length} log(s))
                </span>
                {previaPacoteEtir.pacote.evidencias_logs.length === 0 ? (
                  <span className="admin-muted-small">
                    Nenhum log correlacionado encontrado na janela local.
                  </span>
                ) : (
                  <ul className="etir-evidence-list">
                    {previaPacoteEtir.pacote.evidencias_logs.map((log) => (
                      <li key={log.id}>
                        <code className="mono">{log.id}</code> ·{' '}
                        {formatarDataHoraPtBr(log.timestamp)} ·{' '}
                        <code className="mono">{log.acao}</code> ({log.resultado})
                        — {log.detalhes}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="filter-group">
                <span className="filter-label">JSON Completo (ETIR)</span>
                <pre className="etir-json-preview mono">
                  {JSON.stringify(
                    previaPacoteEtir.payloadOriginalApi ?? previaPacoteEtir.pacote,
                    null,
                    2
                  )}
                </pre>
              </div>
            </div>

            <div className="eo-modal-footer">
              <button
                type="button"
                className="btn-card-action"
                onClick={handleCopiarJsonEtir}
              >
                {jsonEtirCopiado ? 'JSON Copiado!' : 'Copiar JSON'}
              </button>
              <button
                type="button"
                className="btn-primary-compact"
                onClick={() =>
                  baixarPacoteJsonNoNavegador(
                    previaPacoteEtir.nomeArquivoSugerido,
                    previaPacoteEtir.payloadOriginalApi ?? previaPacoteEtir.pacote
                  )
                }
              >
                Baixar Novamente (.json)
              </button>
              <button
                type="button"
                className="btn-card-action"
                onClick={() => setPreviaPacoteEtir(null)}
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
