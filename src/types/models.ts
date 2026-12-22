import type { Geometry, Polygon } from 'geojson';

/** Perfis oficiais do Geoportal do COPE (sem CCOI). */
export type PerfilUsuario = 'SOLICITANTE' | 'ENGENHEIRO_COPE' | 'ADMIN';

/** Estado operacional da conta para higiene de acessos no Console ADMIN. */
export type StatusConta = 'ATIVA' | 'INATIVA' | 'BLOQUEADA';

/**
 * Política de exposição de cenas RESTRITA para perfis sem acesso direto:
 * - SILENCIOSO: a cena não aparece na lista nem no mapa (zero vazamento).
 * - DESCOBERTA_LIBERACAO: exibe apenas metadados mascarados com opção "Solicitar Liberação"
 *   (sem miniatura, sem footprint/bbox, sem hash e sem hover/preview no mapa).
 */
export type EscopoDescobertaRestrita = 'SILENCIOSO' | 'DESCOBERTA_LIBERACAO';

export type TipoSensor = 'SAR' | 'OPTICO' | 'COMERCIAL';

export type ClassificacaoCena = 'ABERTA' | 'RESTRITA';

export type ModoExibicaoCena = 'COMPLETO' | 'DESCOBERTA_RESTRITA' | 'OCULTO';

/** Ordem padrão STAC: [minLon, minLat, maxLon, maxLat] (WGS84 / EPSG:4326). */
export type BBox = [number, number, number, number];

export interface ResultadoOperacaoUI {
  ok: boolean;
  erro?: string;
}

export type RetornoOperacaoUI = Promise<ResultadoOperacaoUI> | ResultadoOperacaoUI;

export interface Usuario {
  id: string;
  nome: string;
  email: string;
  orgao: string;
  perfil: PerfilUsuario;
  status_conta: StatusConta;
  escopo_descoberta_restrita: EscopoDescobertaRestrita;
  /** Cenas RESTRITA liberadas pontualmente após aprovação de pedido de liberação. */
  cenas_restritas_autorizadas_ids: string[];
  ultimo_acesso_em: string; // ISO-8601
  criado_em: string; // ISO-8601
  dias_sem_acesso_api?: number | null;
  inativo_por_tempo_api?: boolean;
}

export interface SistemaEspacial {
  id: string;
  nome: string; // Cadastrável livremente pelo ADMIN
  sigla: string;
  tipo_sensor: TipoSensor;
  operador: string;
  resolucao_m: number;
  banda_ou_espectro: string;
  ativo: boolean;
  criado_por: string;
  criado_em: string;
  cenas_vinculadas_api?: number;
  pedidos_vinculados_api?: number;
  suporta_nova_coleta_api?: boolean;
}

/** Asset STAC compatível com a extensão STAC File Info (`file:checksum`). */
export interface StacAsset {
  href: string;
  title: string;
  type: string;
  roles: string[];
  'file:checksum': string; // Mapeado para sha256_mock no protótipo local
  'file:size': number; // Tamanho em bytes
}

export interface CenaSTACProperties {
  datetime: string; // ISO-8601
  title: string;
  'eo:cloud_cover'?: number;
  gsd: number; // Ground sample distance (m)
  'cope:classificacao': ClassificacaoCena;
  'cope:sistema_id': string;
  'cope:tipo_sensor': TipoSensor;
  'cope:regiao': string;
}

/**
 * Item do acervo alinhado ao padrão STAC 1.0.0.
 * Em produção, poderá ser alimentado diretamente por `VITE_STAC_API_URL`.
 */
export interface CenaSTAC {
  id: string;
  type: 'Feature';
  stac_version: '1.0.0';
  stac_id: string;
  collection: string;
  sistema_id: string;
  tipo_sensor: TipoSensor;
  classificacao: ClassificacaoCena;
  titulo: string;
  regiao_label: string;
  data_aquisicao: string; // ISO-8601
  nuvens_pct: number | null; // null para sensores SAR
  resolucao_m: number;
  bbox: BBox;
  footprint_geojson: Polygon;
  /** Cor/estilo usado para simulação visual da cena no mapa e controle Swipe. */
  preview_cor: string;
  tamanho_mb: number;
  /** Hash simulado de integridade (exibido em detalhes e modais de entrega). */
  sha256_mock: string;
  properties: CenaSTACProperties;
  assets: {
    visual: StacAsset;
    metadata?: StacAsset;
  };
}

/**
 * Projeção segura devolvida pelo `permissions.ts` para a UI e o mapa.
 * Quando `modo === 'DESCOBERTA_RESTRITA'`, omite deliberadamente footprint, bbox,
 * miniatura, cor de preview, hash e metadados operacionais sensíveis.
 */
export type CenaVisivelParaUsuario =
  | {
      modo: 'COMPLETO';
      cena: CenaSTAC;
      pode_baixar: boolean;
      pode_recortar: boolean;
      pode_ftp: boolean;
      pode_alterar_classificacao: boolean;
    }
  | {
      modo: 'DESCOBERTA_RESTRITA';
      id: string;
      stac_id_mascarado: string;
      tipo_sensor: TipoSensor;
      classificacao: 'RESTRITA';
      regiao_label: string;
      periodo_mes_ano: string;
      mensagem: string;
      pode_solicitar_liberacao: true;
    };

/**
 * Modalidade do pedido no ciclo de vida (Trava 2):
 * - NOVA_COLETA: tasking de nova imagem (STAPI Opportunity/Order)
 * - ATENDIMENTO_ACERVO: atendimento por cena já existente no acervo (antiduplicidade)
 * - LIBERACAO_ACESSO: pedido de liberação de cena RESTRITA descoberta no catálogo
 */
export type ModalidadePedido =
  | 'NOVA_COLETA'
  | 'ATENDIMENTO_ACERVO'
  | 'LIBERACAO_ACESSO';

export type PrioridadePedido = 'BAIXA' | 'MEDIA' | 'ALTA' | 'CRITICA';

/** Ciclo de vida estendido do pedido (tasking STAPI + acervo/liberação). */
export type StatusPedido =
  | 'SOLICITADO'
  | 'TRIAGEM'
  | 'APROVADO'
  | 'EM_COLETA'
  | 'AGUARDANDO_LIBERACAO'
  | 'ATENDIDO_ACERVO'
  | 'ENTREGUE'
  | 'REJEITADO';

/** Mapeamento de status compatível com a especificação STAPI (Sensor Tasking API). */
export type StapiOrderStatus =
  | 'accepted'
  | 'pending'
  | 'running'
  | 'completed'
  | 'rejected';

export interface EventoRastreabilidade {
  id: string;
  timestamp: string; // ISO-8601
  ator_id: string;
  ator_nome: string;
  ator_perfil: PerfilUsuario;
  acao: string;
  detalhes: string;
  status_anterior?: StatusPedido;
  status_novo?: StatusPedido;
}

export interface PedidoImageamento {
  id: string;
  codigo: string; // ex.: COPE-2026-0001
  modalidade: ModalidadePedido;
  stapi_order_status: StapiOrderStatus;
  solicitante_id: string;
  titulo: string;
  descricao: string;
  aoi_geojson: Geometry;
  bbox: BBox;
  tipo_sensor: TipoSensor;
  sistema_preferencial_id?: string;
  janela_inicio: string; // ISO-8601
  janela_fim: string; // ISO-8601
  max_nuvens_pct?: number;
  prioridade: PrioridadePedido;
  status: StatusPedido;
  /** Cena já existente no acervo quando o pedido é de liberação ou atendimento direto. */
  cena_referencia_id?: string;
  cenas_vinculadas_ids: string[];
  duplicidade_detectada: boolean;
  justificativa_duplicidade?: string;
  liberacao_acesso_aprovada?: boolean;
  criado_em: string; // ISO-8601
  atualizado_em: string; // ISO-8601
  historico: EventoRastreabilidade[];
  possui_cobertura_acervo_oculta?: boolean;
  ordem_externa_zona3_id?: string | null;
  possui_demanda_concorrente?: boolean;
  motivo_rejeicao_api?: string | null;
  pedidos_concorrentes_api?: Array<{
    id: string;
    protocolo: string;
    status: StatusPedido;
    prioridade: PrioridadePedido;
    orgao_demandante: string;
  }>;
}

export type ModalEntrega = 'DOWNLOAD_COMPLETO' | 'CLIP_AND_SHIP' | 'FTP';

export interface RegistroEntrega {
  id: string;
  timestamp: string; // ISO-8601
  usuario_id: string;
  cena_id: string;
  stac_id: string;
  modalidade: ModalEntrega;
  bbox_recorte?: BBox;
  tamanho_mb: number;
  sha256_mock: string;
}

export type TipoAlertaSeguranca =
  | 'ACESSO_NEGADO_RESTRITA'
  | 'ACESSO_FORA_ESCOPO'
  | 'BLOQUEIO_CONTA'
  | 'TROCA_CLASSIFICACAO'
  | 'PICO_DOWNLOAD_RECORTE'
  | 'UPLOAD_MALICIOSO_BLOQUEADO';

export type SeveridadeAlerta = 'MEDIA' | 'ALTA' | 'CRITICA';

export type TipoRecursoAuditoria =
  | 'CENA'
  | 'PEDIDO'
  | 'SISTEMA'
  | 'CONTA'
  | 'UPLOAD'
  | 'ENTREGA'
  | 'SEGURANCA';

export type ResultadoAuditoria = 'SUCESSO' | 'NEGADO' | 'BLOQUEADO';

export interface LogAuditoria {
  id: string;
  timestamp: string; // ISO-8601
  usuario_id: string;
  usuario_nome: string;
  usuario_perfil: PerfilUsuario;
  acao: string;
  recurso_tipo: TipoRecursoAuditoria;
  recurso_id: string;
  resultado: ResultadoAuditoria;
  detalhes: string;
  /** Preenchido em entregas e operações com checagem de integridade. */
  sha256_mock?: string;
}

export interface AlertaSeguranca {
  id: string;
  timestamp: string; // ISO-8601
  tipo: TipoAlertaSeguranca;
  severidade: SeveridadeAlerta;
  ator_id: string;
  ator_nome: string;
  recurso_id?: string;
  resumo: string;
  log_ids_relacionados: string[];
  resolvido: boolean;
  resolvido_em?: string;
  resolvido_por?: string;
  codigo_incidente?: string;
  status_api?: 'ABERTO' | 'EM_ANALISE' | 'EXPORTADO_ETIR' | 'ENCERRADO';
  ip_origem?: string | null;
}

/** Estrutura exportada pelo botão "Exportar Pacote de Incidente (JSON/ETIR)". */
export interface PacoteIncidenteETIR {
  schema_versao: 'etir-cope-1.0' | (string & {});
  gerado_em: string; // ISO-8601
  gerado_por: {
    id: string;
    nome: string;
    perfil: PerfilUsuario;
  };
  ambiente: 'PROTOTIPO_LOCAL' | (string & {});
  alerta: AlertaSeguranca;
  ator?: Pick<
    Usuario,
    'id' | 'nome' | 'email' | 'orgao' | 'perfil' | 'status_conta' | 'ultimo_acesso_em'
  >;
  evidencias_logs: LogAuditoria[];
  integridade_pacote_sha256_mock: string;
}

export interface HealthCheckStatus {
  storage_disponivel: boolean;
  chave_storage: string;
  versao_schema: number;
  bytes_utilizados: number;
  total_usuarios: number;
  total_sistemas: number;
  total_cenas: number;
  total_pedidos: number;
  total_logs: number;
  total_alertas_abertos: number;
  verificado_em: string; // ISO-8601
}

/** Estado completo versionado salvo em `localStorage`. */
export interface EstadoAplicacao {
  versao_schema: number;
  atualizado_em: string; // ISO-8601
  sessao_usuario_id: string;
  usuarios: Usuario[];
  sistemas: SistemaEspacial[];
  cenas: CenaSTAC[];
  pedidos: PedidoImageamento[];
  entregas: RegistroEntrega[];
  logs: LogAuditoria[];
  alertas: AlertaSeguranca[];
}

/** Mapeamento utilitário entre status interno do pedido e status STAPI. */
export function mapearParaStapiStatus(status: StatusPedido): StapiOrderStatus {
  switch (status) {
    case 'SOLICITADO':
    case 'TRIAGEM':
    case 'AGUARDANDO_LIBERACAO':
      return 'pending';
    case 'APROVADO':
      return 'accepted';
    case 'EM_COLETA':
      return 'running';
    case 'ATENDIDO_ACERVO':
    case 'ENTREGUE':
      return 'completed';
    case 'REJEITADO':
      return 'rejected';
  }
}
