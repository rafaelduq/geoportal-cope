import type {
  CenaSTAC,
  CenaVisivelParaUsuario,
  ModoExibicaoCena,
  PedidoImageamento,
  TipoAlertaSeguranca,
  Usuario,
} from '../types/models';

export const LIMITE_ADMINS_ATIVOS = 2;
export const LIMITE_DIAS_INATIVIDADE = 90;

export type AcaoSistema =
  | 'VISUALIZAR_CENA'
  | 'SINCRONIZAR_CENA_MAPA'
  | 'BAIXAR_CENA'
  | 'RECORTAR_CENA'
  | 'USAR_FTP_CENA'
  | 'SOLICITAR_LIBERACAO_CENA'
  | 'ALTERAR_CLASSIFICACAO_CENA'
  | 'CRIAR_PEDIDO'
  | 'VISUALIZAR_PEDIDO'
  | 'GERENCIAR_PEDIDOS'
  | 'APROVAR_LIBERACAO_ACESSO'
  | 'GERENCIAR_SISTEMAS'
  | 'GERENCIAR_CONTAS'
  | 'ACESSAR_AUDITORIA_ETIR'
  | 'EXPORTAR_PACOTE_ETIR';

export interface DecisaoPermissao {
  permitido: boolean;
  motivo: string;
  gerar_alerta_etir: boolean;
  tipo_alerta?: TipoAlertaSeguranca;
}

export interface RelatorioHigieneContas {
  adminsAtivos: Usuario[];
  excessoAdmins: boolean;
  inativasPorData: Usuario[];
  inativasAindaHabilitadas: Usuario[];
  bloqueadas: Usuario[];
  inativasFormalmente: Usuario[];
}

const MS_POR_DIA = 1000 * 60 * 60 * 24;

/** Fail-closed: apenas contas explicitamente `ATIVA` podem executar ações. */
export function estaContaAtiva(
  usuario: Usuario | null | undefined
): usuario is Usuario & { status_conta: 'ATIVA' } {
  return Boolean(usuario && usuario.status_conta === 'ATIVA');
}

export function diasDesdeUltimoAcesso(
  usuario: Pick<Usuario, 'ultimo_acesso_em'>,
  agora: Date = new Date()
): number {
  const timestamp = Date.parse(usuario.ultimo_acesso_em);
  if (!Number.isFinite(timestamp)) return Number.POSITIVE_INFINITY;
  const diff = agora.getTime() - timestamp;
  return diff <= 0 ? 0 : Math.floor(diff / MS_POR_DIA);
}

export function estaContaInativaHaMaisDeDias(
  usuario: Pick<Usuario, 'ultimo_acesso_em'>,
  limiteDias: number = LIMITE_DIAS_INATIVIDADE,
  agora: Date = new Date()
): boolean {
  return diasDesdeUltimoAcesso(usuario, agora) > limiteDias;
}

/**
 * Verifica se o usuário possui acesso completo (metadados, footprint, miniatura,
 * preview no mapa, download, recorte e FTP) a uma determinada cena STAC.
 */
export function podeAcessarCenaCompleta(
  usuario: Usuario | null | undefined,
  cena: CenaSTAC
): boolean {
  if (!estaContaAtiva(usuario)) return false;

  if (cena.classificacao === 'ABERTA') {
    return true;
  }

  if (usuario.perfil === 'ADMIN' || usuario.perfil === 'ENGENHEIRO_COPE') {
    return true;
  }

  // Solicitante só acessa cena RESTRITA se houver liberação explícita vinculada à cena
  return usuario.cenas_restritas_autorizadas_ids.includes(cena.id);
}

/**
 * Define o modo de exibição de uma cena na lista e no mapa (Trava 1):
 * - COMPLETO: acesso integral permitido.
 * - DESCOBERTA_RESTRITA: sem miniatura, sem footprint/bbox, sem hash; apenas botão "Solicitar Liberação".
 * - OCULTO: cena completamente omitida da UI e do mapa (modo silencioso ou conta não ativa).
 */
export function obterModoExibicaoCena(
  usuario: Usuario | null | undefined,
  cena: CenaSTAC
): ModoExibicaoCena {
  if (!estaContaAtiva(usuario)) return 'OCULTO';

  if (podeAcessarCenaCompleta(usuario, cena)) {
    return 'COMPLETO';
  }

  if (
    cena.classificacao === 'RESTRITA' &&
    usuario.escopo_descoberta_restrita === 'DESCOBERTA_LIBERACAO'
  ) {
    return 'DESCOBERTA_RESTRITA';
  }

  return 'OCULTO';
}

function mascararStacId(stacId: string): string {
  const prefixo = stacId.split('_')[0] || 'COPE';
  const sufixoHash = stacId.slice(-4).replace(/[^A-Za-z0-9]/g, 'X').toUpperCase();
  return `${prefixo}-RESTRITA-${sufixoHash}`;
}

function formatarMesAno(isoDate: string): string {
  const data = new Date(isoDate);
  if (Number.isNaN(data.getTime())) return 'Período reservado';
  const mes = String(data.getUTCMonth() + 1).padStart(2, '0');
  const ano = data.getUTCFullYear();
  return `${mes}/${ano}`;
}

/**
 * Projeta uma cena STAC para o formato seguro que pode ser entregue à UI e ao mapa.
 * Impede vazamento acidental de `footprint_geojson`, `bbox`, `preview_cor`,
 * `sha256_mock` e `assets` quando o perfil não tem acesso completo.
 */
export function projetarCenaParaUsuario(
  usuario: Usuario | null | undefined,
  cena: CenaSTAC
): CenaVisivelParaUsuario | null {
  const modo = obterModoExibicaoCena(usuario, cena);

  if (modo === 'OCULTO') {
    return null;
  }

  if (modo === 'COMPLETO') {
    return {
      modo: 'COMPLETO',
      cena,
      pode_baixar: podeBaixarCena(usuario, cena),
      pode_recortar: podeRecortarCena(usuario, cena),
      pode_ftp: podeUsarFtpCena(usuario, cena),
      pode_alterar_classificacao: podeAlterarClassificacaoCena(usuario),
    };
  }

  return {
    modo: 'DESCOBERTA_RESTRITA',
    id: cena.id,
    stac_id_mascarado: mascararStacId(cena.stac_id),
    tipo_sensor: cena.tipo_sensor,
    classificacao: 'RESTRITA',
    regiao_label: cena.regiao_label,
    periodo_mes_ano: formatarMesAno(cena.data_aquisicao),
    mensagem:
      'Cobertura classificada como RESTRITA. Miniatura e geometria protegidas; solicite liberação ao COPE.',
    pode_solicitar_liberacao: true,
  };
}

/** Retorna apenas as projeções autorizadas para exibição na lista lateral. */
export function filtrarCenasVisiveis(
  usuario: Usuario | null | undefined,
  cenas: readonly CenaSTAC[]
): CenaVisivelParaUsuario[] {
  const resultado: CenaVisivelParaUsuario[] = [];
  for (const cena of cenas) {
    const projecao = projetarCenaParaUsuario(usuario, cena);
    if (projecao !== null) {
      resultado.push(projecao);
    }
  }
  return resultado;
}

/**
 * Trava 1: sincronização lista ↔ mapa (hover, seleção, zoom, destaque de footprint)
 * só é permitida quando o usuário tem acesso `COMPLETO` à cena.
 */
export function podeSincronizarCenaNoMapa(
  usuario: Usuario | null | undefined,
  cena: CenaSTAC
): boolean {
  return obterModoExibicaoCena(usuario, cena) === 'COMPLETO';
}

/** Miniaturas e previews visuais nunca são exibidos para cenas RESTRITA sem acesso. */
export function podeVisualizarMiniatura(
  usuario: Usuario | null | undefined,
  cena: CenaSTAC
): boolean {
  return obterModoExibicaoCena(usuario, cena) === 'COMPLETO';
}

export function podeSolicitarLiberacaoCena(
  usuario: Usuario | null | undefined,
  cena: CenaSTAC
): boolean {
  return obterModoExibicaoCena(usuario, cena) === 'DESCOBERTA_RESTRITA';
}

export function podeBaixarCena(
  usuario: Usuario | null | undefined,
  cena: CenaSTAC
): boolean {
  return podeAcessarCenaCompleta(usuario, cena);
}

export function podeRecortarCena(
  usuario: Usuario | null | undefined,
  cena: CenaSTAC
): boolean {
  return podeAcessarCenaCompleta(usuario, cena);
}

export function podeUsarFtpCena(
  usuario: Usuario | null | undefined,
  cena: CenaSTAC
): boolean {
  return podeAcessarCenaCompleta(usuario, cena);
}

export function podeAlterarClassificacaoCena(
  usuario: Usuario | null | undefined
): boolean {
  return estaContaAtiva(usuario) && usuario.perfil === 'ADMIN';
}

export function podeCriarPedido(usuario: Usuario | null | undefined): boolean {
  return estaContaAtiva(usuario);
}

export function podeVisualizarPedido(
  usuario: Usuario | null | undefined,
  pedido: PedidoImageamento
): boolean {
  if (!estaContaAtiva(usuario)) return false;
  if (usuario.perfil === 'ADMIN' || usuario.perfil === 'ENGENHEIRO_COPE') {
    return true;
  }
  return pedido.solicitante_id === usuario.id;
}

export function podeGerenciarPedidos(usuario: Usuario | null | undefined): boolean {
  return (
    estaContaAtiva(usuario) &&
    (usuario.perfil === 'ENGENHEIRO_COPE' || usuario.perfil === 'ADMIN')
  );
}

export function podeAprovarLiberacaoAcesso(
  usuario: Usuario | null | undefined
): boolean {
  return podeGerenciarPedidos(usuario);
}

export function podeGerenciarSistemas(usuario: Usuario | null | undefined): boolean {
  return estaContaAtiva(usuario) && usuario.perfil === 'ADMIN';
}

export function podeGerenciarContas(usuario: Usuario | null | undefined): boolean {
  return estaContaAtiva(usuario) && usuario.perfil === 'ADMIN';
}

export function podeAcessarAuditoriaETIR(
  usuario: Usuario | null | undefined
): boolean {
  return estaContaAtiva(usuario) && usuario.perfil === 'ADMIN';
}

export function podeExportarPacoteETIR(
  usuario: Usuario | null | undefined
): boolean {
  return estaContaAtiva(usuario) && usuario.perfil === 'ADMIN';
}

export interface ContextoDecisaoPermissao {
  cena?: CenaSTAC;
  pedido?: PedidoImageamento;
}

/**
 * Avaliador centralizado de autorização.
 * Devolve se a ação é permitida, o motivo legível (pt-BR) e se uma negação
 * deve gerar automaticamente um alerta de segurança para o painel ETIR.
 */
export function podeExecutarAcao(
  usuario: Usuario | null | undefined,
  acao: AcaoSistema,
  contexto: ContextoDecisaoPermissao = {}
): DecisaoPermissao {
  if (!usuario) {
    return {
      permitido: false,
      motivo: 'Sessão ausente ou inválida.',
      gerar_alerta_etir: true,
      tipo_alerta: 'ACESSO_FORA_ESCOPO',
    };
  }

  if (!estaContaAtiva(usuario)) {
    return {
      permitido: false,
      motivo: `Conta ${usuario.status_conta}: todas as ações estão bloqueadas.`,
      gerar_alerta_etir: true,
      tipo_alerta: 'ACESSO_FORA_ESCOPO',
    };
  }

  switch (acao) {
    case 'VISUALIZAR_CENA':
    case 'SINCRONIZAR_CENA_MAPA':
    case 'BAIXAR_CENA':
    case 'RECORTAR_CENA':
    case 'USAR_FTP_CENA': {
      if (!contexto.cena) {
        return {
          permitido: false,
          motivo: 'Cena não informada para verificação de permissão.',
          gerar_alerta_etir: false,
        };
      }
      if (podeAcessarCenaCompleta(usuario, contexto.cena)) {
        return {
          permitido: true,
          motivo: 'Acesso autorizado.',
          gerar_alerta_etir: false,
        };
      }
      return {
        permitido: false,
        motivo: `Perfil ${usuario.perfil} não possui autorização para acessar a cena RESTRITA ${contexto.cena.stac_id}.`,
        gerar_alerta_etir: true,
        tipo_alerta: 'ACESSO_NEGADO_RESTRITA',
      };
    }

    case 'SOLICITAR_LIBERACAO_CENA': {
      if (!contexto.cena) {
        return {
          permitido: false,
          motivo: 'Cena não informada para solicitação de liberação.',
          gerar_alerta_etir: false,
        };
      }
      if (podeSolicitarLiberacaoCena(usuario, contexto.cena)) {
        return {
          permitido: true,
          motivo: 'Solicitação de liberação permitida.',
          gerar_alerta_etir: false,
        };
      }
      return {
        permitido: false,
        motivo: 'Solicitação de liberação não aplicável ou fora do escopo do perfil.',
        gerar_alerta_etir: contexto.cena.classificacao === 'RESTRITA',
        tipo_alerta:
          contexto.cena.classificacao === 'RESTRITA'
            ? 'ACESSO_NEGADO_RESTRITA'
            : undefined,
      };
    }

    case 'ALTERAR_CLASSIFICACAO_CENA':
      return podeAlterarClassificacaoCena(usuario)
        ? {
            permitido: true,
            motivo: 'Alteração de classificação autorizada ao ADMIN.',
            gerar_alerta_etir: false,
          }
        : {
            permitido: false,
            motivo: 'Somente o perfil ADMIN pode alterar a classificação ABERTA/RESTRITA.',
            gerar_alerta_etir: true,
            tipo_alerta: 'ACESSO_FORA_ESCOPO',
          };

    case 'CRIAR_PEDIDO':
      return {
        permitido: true,
        motivo: 'Criação de pedido autorizada.',
        gerar_alerta_etir: false,
      };

    case 'VISUALIZAR_PEDIDO':
      if (!contexto.pedido) {
        return {
          permitido: false,
          motivo: 'Pedido não informado.',
          gerar_alerta_etir: false,
        };
      }
      return podeVisualizarPedido(usuario, contexto.pedido)
        ? {
            permitido: true,
            motivo: 'Visualização de pedido autorizada.',
            gerar_alerta_etir: false,
          }
        : {
            permitido: false,
            motivo: 'Tentativa de acesso a pedido de outro solicitante.',
            gerar_alerta_etir: true,
            tipo_alerta: 'ACESSO_FORA_ESCOPO',
          };

    case 'GERENCIAR_PEDIDOS':
    case 'APROVAR_LIBERACAO_ACESSO':
      return podeGerenciarPedidos(usuario)
        ? {
            permitido: true,
            motivo: 'Operação de triagem/priorização/liberação autorizada.',
            gerar_alerta_etir: false,
          }
        : {
            permitido: false,
            motivo: 'Apenas Engenheiro COPE ou ADMIN podem gerenciar pedidos e liberações.',
            gerar_alerta_etir: true,
            tipo_alerta: 'ACESSO_FORA_ESCOPO',
          };

    case 'GERENCIAR_SISTEMAS':
    case 'GERENCIAR_CONTAS':
    case 'ACESSAR_AUDITORIA_ETIR':
    case 'EXPORTAR_PACOTE_ETIR':
      return usuario.perfil === 'ADMIN'
        ? {
            permitido: true,
            motivo: 'Operação administrativa autorizada.',
            gerar_alerta_etir: false,
          }
        : {
            permitido: false,
            motivo: 'Acesso exclusivo do perfil ADMIN.',
            gerar_alerta_etir: true,
            tipo_alerta: 'ACESSO_FORA_ESCOPO',
          };
  }
}

/** Avalia regras de higiene de contas exibidas nos banners do Console ADMIN. */
export function avaliarHigieneContas(
  usuarios: readonly Usuario[],
  limiteDias: number = LIMITE_DIAS_INATIVIDADE,
  agora: Date = new Date()
): RelatorioHigieneContas {
  const adminsAtivos = usuarios.filter(
    (u) => u.perfil === 'ADMIN' && u.status_conta === 'ATIVA'
  );
  const inativasPorData = usuarios.filter((u) =>
    estaContaInativaHaMaisDeDias(u, limiteDias, agora)
  );
  const inativasAindaHabilitadas = inativasPorData.filter(
    (u) => u.status_conta === 'ATIVA'
  );
  const bloqueadas = usuarios.filter((u) => u.status_conta === 'BLOQUEADA');
  const inativasFormalmente = usuarios.filter((u) => u.status_conta === 'INATIVA');

  return {
    adminsAtivos,
    excessoAdmins: adminsAtivos.length > LIMITE_ADMINS_ATIVOS,
    inativasPorData,
    inativasAindaHabilitadas,
    bloqueadas,
    inativasFormalmente,
  };
}
