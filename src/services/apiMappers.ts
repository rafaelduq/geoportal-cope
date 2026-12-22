import type { FeatureCollection, Geometry, Polygon } from 'geojson';
import { podeAlterarClassificacaoCena } from '../security/permissions';
import {
  mapearParaStapiStatus,
  type AlertaSeguranca,
  type BBox,
  type CenaSTAC,
  type CenaVisivelParaUsuario,
  type ClassificacaoCena,
  type EscopoDescobertaRestrita,
  type EventoRastreabilidade,
  type LogAuditoria,
  type ModalEntrega,
  type ModalidadePedido,
  type PacoteIncidenteETIR,
  type PedidoImageamento,
  type PerfilUsuario,
  type PrioridadePedido,
  type RegistroEntrega,
  type ResultadoAuditoria,
  type SeveridadeAlerta,
  type SistemaEspacial,
  type StatusConta,
  type StatusPedido,
  type TipoAlertaSeguranca,
  type TipoRecursoAuditoria,
  type TipoSensor,
  type Usuario,
} from '../types/models';
import { formatarDescricaoComOrgao } from '../utils/antiduplicidade';
import type { ContextoEnriquecidoIncidenteETIR } from '../utils/etirPackage';

/* ============================================================================
 * DTOs (snake_case) espelhando estritamente o OpenAPI v0.4.0 do backend
 * ============================================================================ */

export interface HealthApiDTO {
  status: string;
  ambiente?: string;
  auth_mode?: string;
  banco_postgis?: string;
  postgis_versao?: string;
  conector?: {
    modo?: string;
    disponivel?: boolean;
    detalhe?: string;
  };
  storage_s3?: {
    modo?: string;
    disponivel?: boolean;
    buckets?: Record<string, boolean>;
  };
}

export interface DevUserOutDTO {
  id: string;
  email: string;
  nome: string;
  organizacao: string;
  perfil: PerfilUsuario;
  status_conta: StatusConta;
  escopo_descoberta_restrita: EscopoDescobertaRestrita;
  quantidade_cenas_restritas_autorizadas: number;
}

export interface DevTokenOutDTO {
  access_token: string;
  token_type?: string;
  expira_em: string;
  usuario: DevUserOutDTO;
}

export interface UsuarioMeOutDTO {
  id: string;
  email: string;
  nome: string;
  organizacao: string;
  perfil: PerfilUsuario;
  status_conta: StatusConta;
  escopo_descoberta_restrita: EscopoDescobertaRestrita;
  quantidade_cenas_restritas_autorizadas: number;
  ultimo_acesso_em: string | null;
  pode_acessar_conteudo_restrito: boolean;
  pode_gerenciar_triagem: boolean;
  bloqueio_segregacao_admin_restrita: boolean;
}

export interface SistemaEspacialOutDTO {
  id: string;
  codigo: string;
  nome: string;
  tipo_sensor: string;
  operador: string;
  polarizacoes_bandas_suportadas: string[];
  resolucao_espacial_m: string;
  suporta_nova_coleta: boolean;
  conector_chave: string;
  ativo: boolean;
  criado_em: string;
}

export interface CenaCompletaOutDTO {
  tipo_projecao: 'COMPLETA';
  id: string;
  stac_id: string;
  sistema_espacial_id: string;
  sistema_espacial_codigo: string;
  tipo_sensor: string;
  data_aquisicao: string;
  classificacao: ClassificacaoCena;
  bbox: [number, number, number, number];
  geometria: Record<string, unknown>;
  polarizacoes_disponiveis: string[];
  tamanho_estimado_mb: string;
  file_checksum_sha256: string;
  cog_bucket: string;
  cog_key: string;
  thumbnail_key?: string | null;
  links_conteudo?: Record<string, string>;
  metadados_stac?: Record<string, unknown>;
}

export interface CenaRestritaDescobertaOutDTO {
  tipo_projecao: 'DESCOBERTA_REGIONAL_05';
  id: string;
  classificacao: 'RESTRITA';
  sistema_espacial_codigo: string;
  tipo_sensor: string;
  data_aquisicao: string;
  polarizacoes_disponiveis: string[];
  bbox_regional_05: [number, number, number, number];
  envelope_regional_05: Record<string, unknown>;
  requer_liberacao_acesso: true;
}

export type ItemCenaDiscriminadaDTO =
  | CenaCompletaOutDTO
  | CenaRestritaDescobertaOutDTO;

/** Contrato estrito de `StacSearchIn` (`additionalProperties: false`). */
export interface StacSearchInDTO {
  bbox?: [number, number, number, number] | null;
  intersects?: Record<string, unknown> | null;
  collections?: string[] | null;
  sistemas_codigos?: string[] | null;
  tipos_sensor?: string[] | null;
  polarizacoes?: string[] | null;
  classificacao?: ClassificacaoCena | null;
  datetime?: string | null;
  data_inicio?: string | null;
  data_fim?: string | null;
  nuvens_max_pct?: number | null;
  ids?: string[] | null;
  stac_ids?: string[] | null;
  limit?: number;
  offset?: number;
}

export interface StacSearchContextOutDTO {
  returned: number;
  matched: number;
  limit: number;
  offset: number;
}

export interface StacSearchOutDTO {
  total: number;
  limit: number;
  offset: number;
  context: StacSearchContextOutDTO;
  itens: ItemCenaDiscriminadaDTO[];
}

export interface ListaCenasPaginadaOutDTO {
  total: number;
  limit: number;
  offset: number;
  itens: ItemCenaDiscriminadaDTO[];
}

export interface AoiSanitizadaOutDTO {
  formato_origem: 'GEOJSON' | 'KML';
  geometria: Record<string, unknown>;
  bbox: [number, number, number, number];
  area_km2_aprox: number;
  num_vertices: number;
  avisos_normalizacao?: string[];
}

export interface AoiMapeada {
  tipo: 'BBOX' | 'UPLOAD';
  label: string;
  bbox: BBox;
  featureCollection: FeatureCollection;
}

export interface ResultadoMapeamentoCatalogoApi {
  cenasCompletas: CenaSTAC[];
  itensVisiveis: CenaVisivelParaUsuario[];
  alertasSombraPorId: Map<string, BBox>;
  idsRestritasAutorizadas: string[];
}

/* ============================================================================
 * Funções auxiliares de normalização
 * ============================================================================ */

export function mapearTipoSensor(raw: string): TipoSensor {
  const normalizado = (raw || '').trim().toUpperCase();
  if (normalizado.includes('SAR') || normalizado.includes('RADAR')) {
    return 'SAR';
  }
  if (normalizado.includes('COMERCIAL') || normalizado.includes('VHR')) {
    return 'COMERCIAL';
  }
  return 'OPTICO';
}

function corPadraoPorSensor(tipo: TipoSensor, classificacao: ClassificacaoCena): string {
  if (classificacao === 'RESTRITA') {
    return '#f59e0b';
  }
  switch (tipo) {
    case 'SAR':
      return '#22d3ee';
    case 'COMERCIAL':
      return '#a855f7';
    default:
      return '#10b981';
  }
}

function lerString(
  obj: Record<string, unknown> | undefined,
  chaves: readonly string[]
): string | null {
  if (!obj) return null;
  for (const chave of chaves) {
    const val = obj[chave];
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim();
    }
  }
  return null;
}

function lerNumero(
  obj: Record<string, unknown> | undefined,
  chaves: readonly string[]
): number | null {
  if (!obj) return null;
  for (const chave of chaves) {
    const val = obj[chave];
    if (typeof val === 'number' && Number.isFinite(val)) return val;
    if (typeof val === 'string') {
      const parsed = Number.parseFloat(val);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return null;
}

function criarPoligonoDeBBoxLocal(bbox: BBox): Polygon {
  const [minLon, minLat, maxLon, maxLat] = bbox;
  return {
    type: 'Polygon',
    coordinates: [
      [
        [minLon, minLat],
        [maxLon, minLat],
        [maxLon, maxLat],
        [minLon, maxLat],
        [minLon, minLat],
      ],
    ],
  };
}

function normalizarGeometriaParaPolygon(
  geometria: Record<string, unknown> | undefined,
  bboxFallback: BBox
): Polygon {
  if (!geometria || typeof geometria.type !== 'string') {
    return criarPoligonoDeBBoxLocal(bboxFallback);
  }

  if (geometria.type === 'Polygon' && Array.isArray(geometria.coordinates)) {
    return geometria as unknown as Polygon;
  }

  if (geometria.type === 'MultiPolygon' && Array.isArray(geometria.coordinates)) {
    const poligonos = geometria.coordinates as unknown[];
    let maiorAnel: number[][][] | null = null;
    let maiorQtd = 0;
    for (const poli of poligonos) {
      if (!Array.isArray(poli) || poli.length === 0) continue;
      const anelExterno = poli[0];
      if (Array.isArray(anelExterno) && anelExterno.length > maiorQtd) {
        maiorQtd = anelExterno.length;
        maiorAnel = poli as number[][][];
      }
    }
    if (maiorAnel) {
      return {
        type: 'Polygon',
        coordinates: maiorAnel,
      };
    }
  }

  return criarPoligonoDeBBoxLocal(bboxFallback);
}

function formatarMesAno(isoDate: string): string {
  const data = new Date(isoDate);
  if (Number.isNaN(data.getTime())) return 'Período reservado';
  const mes = String(data.getUTCMonth() + 1).padStart(2, '0');
  const ano = data.getUTCFullYear();
  return `${mes}/${ano}`;
}

function mascararIdRestrita(
  sistemaCodigo: string,
  id: string
): string {
  const prefixo = (sistemaCodigo || 'COPE')
    .replace(/[^A-Za-z0-9_-]/g, '')
    .toUpperCase();
  const sufixo = id
    .replace(/[^A-Za-z0-9]/g, '')
    .slice(-4)
    .toUpperCase()
    .padStart(4, 'X');
  return `${prefixo}-RESTRITA-${sufixo}`;
}

function formatarRegiaoFallback(bbox: BBox): string {
  const centroLat = (bbox[1] + bbox[3]) / 2;
  const centroLon = (bbox[0] + bbox[2]) / 2;
  return `Área ${centroLat.toFixed(2)}°, ${centroLon.toFixed(2)}°`;
}

/* ============================================================================
 * Adaptadores públicos
 * ============================================================================ */

export function mapearUsuarioApi(
  dto: DevUserOutDTO | UsuarioMeOutDTO,
  cenasRestritasAutorizadasIds: string[] = []
): Usuario {
  const ultimoAcesso =
    'ultimo_acesso_em' in dto && dto.ultimo_acesso_em
      ? dto.ultimo_acesso_em
      : new Date().toISOString();

  return {
    id: dto.id,
    nome: dto.nome,
    email: dto.email,
    orgao: dto.organizacao,
    perfil: dto.perfil,
    status_conta: dto.status_conta,
    escopo_descoberta_restrita: dto.escopo_descoberta_restrita,
    cenas_restritas_autorizadas_ids: cenasRestritasAutorizadasIds,
    ultimo_acesso_em: ultimoAcesso,
    criado_em: ultimoAcesso,
  };
}

export function mapearSistemaEspacialApi(
  dto: SistemaEspacialOutDTO
): SistemaEspacial {
  const resolucao = Number.parseFloat(dto.resolucao_espacial_m);
  const bandas = Array.isArray(dto.polarizacoes_bandas_suportadas)
    ? dto.polarizacoes_bandas_suportadas.filter(Boolean).join(' / ')
    : '';

  return {
    id: dto.id,
    nome: dto.nome,
    sigla: dto.codigo,
    tipo_sensor: mapearTipoSensor(dto.tipo_sensor),
    operador: dto.operador,
    resolucao_m: Number.isFinite(resolucao) && resolucao > 0 ? resolucao : 1,
    banda_ou_espectro: bandas || dto.tipo_sensor,
    ativo: Boolean(dto.ativo),
    criado_por: dto.conector_chave || 'api',
    criado_em: dto.criado_em,
  };
}

export function mapearCenaCompletaApi(
  dto: CenaCompletaOutDTO,
  sistemasPorId: ReadonlyMap<string, SistemaEspacial>,
  apiBaseUrl: string
): CenaSTAC {
  const tipoSensor = mapearTipoSensor(dto.tipo_sensor);
  const meta = dto.metadados_stac;
  const sistema = sistemasPorId.get(dto.sistema_espacial_id);

  const bbox: BBox = [
    Number(dto.bbox[0]),
    Number(dto.bbox[1]),
    Number(dto.bbox[2]),
    Number(dto.bbox[3]),
  ];

  const tamanhoMbRaw = Number.parseFloat(dto.tamanho_estimado_mb);
  const tamanhoMb =
    Number.isFinite(tamanhoMbRaw) && tamanhoMbRaw >= 0 ? tamanhoMbRaw : 0;

  const titulo =
    lerString(meta, ['title', 'titulo', 'nome', 'scene_title']) ??
    `${dto.sistema_espacial_codigo} — ${dto.stac_id}`;

  const regiaoLabel =
    lerString(meta, [
      'cope:regiao',
      'regiao',
      'regiao_label',
      'region',
      'localidade',
      'aois_label',
    ]) ?? formatarRegiaoFallback(bbox);

  const nuvensMeta = lerNumero(meta, ['eo:cloud_cover', 'nuvens_pct', 'cloud_cover']);
  const nuvensPct =
    tipoSensor === 'SAR'
      ? null
      : nuvensMeta !== null
        ? Math.max(0, Math.min(100, Math.round(nuvensMeta)))
        : null;

  const resolucaoMeta = lerNumero(meta, ['gsd', 'resolucao_m', 'resolucao_espacial_m']);
  const resolucaoM =
    resolucaoMeta !== null && resolucaoMeta > 0
      ? resolucaoMeta
      : (sistema?.resolucao_m ?? 1);

  const corMeta = lerString(meta, ['preview_cor', 'cope:preview_cor']);
  const previewCor =
    corMeta && /^#[0-9a-fA-F]{6}$/.test(corMeta)
      ? corMeta
      : corPadraoPorSensor(tipoSensor, dto.classificacao);

  const checksum = dto.file_checksum_sha256 || 'nao-informado';
  const tileBaseUrl = `${apiBaseUrl}/api/v1/tiles/${encodeURIComponent(dto.id)}`;
  const collection =
    lerString(meta, ['collection']) ??
    dto.sistema_espacial_codigo.toLowerCase();

  return {
    id: dto.id,
    type: 'Feature',
    stac_version: '1.0.0',
    stac_id: dto.stac_id,
    collection,
    sistema_id: dto.sistema_espacial_id,
    tipo_sensor: tipoSensor,
    classificacao: dto.classificacao,
    titulo,
    regiao_label: regiaoLabel,
    data_aquisicao: dto.data_aquisicao,
    nuvens_pct: nuvensPct,
    resolucao_m: resolucaoM,
    bbox,
    footprint_geojson: normalizarGeometriaParaPolygon(dto.geometria, bbox),
    preview_cor: previewCor,
    tamanho_mb: tamanhoMb,
    sha256_mock: checksum,
    properties: {
      datetime: dto.data_aquisicao,
      title: titulo,
      ...(nuvensPct !== null ? { 'eo:cloud_cover': nuvensPct } : {}),
      gsd: resolucaoM,
      'cope:classificacao': dto.classificacao,
      'cope:sistema_id': dto.sistema_espacial_id,
      'cope:tipo_sensor': tipoSensor,
      'cope:regiao': regiaoLabel,
    },
    assets: {
      visual: {
        href: dto.links_conteudo?.download ?? `${tileBaseUrl}/info`,
        title: `COG ${dto.stac_id}`,
        type: 'image/tiff; application=geotiff; profile=cloud-optimized',
        roles: ['visual', 'data'],
        'file:checksum': checksum,
        'file:size': Math.round(tamanhoMb * 1024 * 1024),
      },
    },
  };
}

/**
 * Converte diretamente a resposta discriminada (`COMPLETA` vs `DESCOBERTA_REGIONAL_05`)
 * do backend sem passar `DESCOBERTA_REGIONAL_05` por `filtrarCenasVisiveis` local.
 */
export function mapearItensCatalogoApi(
  itens: readonly ItemCenaDiscriminadaDTO[],
  usuario: Usuario | null,
  usuarioMe: UsuarioMeOutDTO | null,
  sistemasPorId: ReadonlyMap<string, SistemaEspacial>,
  apiBaseUrl: string
): ResultadoMapeamentoCatalogoApi {
  const cenasCompletas: CenaSTAC[] = [];
  const itensVisiveis: CenaVisivelParaUsuario[] = [];
  const alertasSombraPorId = new Map<string, BBox>();
  const idsRestritasAutorizadas: string[] = [];

  const contaAtiva = Boolean(usuario && usuario.status_conta === 'ATIVA');
  const bloqueioSegregacaoAdmin = Boolean(
    usuarioMe?.bloqueio_segregacao_admin_restrita
  );

  for (const dto of itens) {
    if (dto.tipo_projecao === 'COMPLETA') {
      const cena = mapearCenaCompletaApi(dto, sistemasPorId, apiBaseUrl);
      cenasCompletas.push(cena);

      if (cena.classificacao === 'RESTRITA') {
        idsRestritasAutorizadas.push(cena.id);
      }

      const podeConteudo =
        contaAtiva &&
        !(cena.classificacao === 'RESTRITA' && bloqueioSegregacaoAdmin);

      itensVisiveis.push({
        modo: 'COMPLETO',
        cena,
        pode_baixar: podeConteudo,
        pode_recortar: podeConteudo,
        pode_ftp: podeConteudo,
        pode_alterar_classificacao: podeAlterarClassificacaoCena(usuario),
      });
      continue;
    }

    // Projeção DESCOBERTA_REGIONAL_05 — zero vazamento de bbox real, geometria, hash ou miniatura
    const bboxRegional: BBox = [
      Number(dto.bbox_regional_05[0]),
      Number(dto.bbox_regional_05[1]),
      Number(dto.bbox_regional_05[2]),
      Number(dto.bbox_regional_05[3]),
    ];
    alertasSombraPorId.set(dto.id, bboxRegional);

    const tipoSensor = mapearTipoSensor(dto.tipo_sensor);
    const polarizacoes =
      dto.polarizacoes_disponiveis?.length > 0
        ? ` · Pol.: ${dto.polarizacoes_disponiveis.join(', ')}`
        : '';

    itensVisiveis.push({
      modo: 'DESCOBERTA_RESTRITA',
      id: dto.id,
      stac_id_mascarado: mascararIdRestrita(dto.sistema_espacial_codigo, dto.id),
      tipo_sensor: tipoSensor,
      classificacao: 'RESTRITA',
      regiao_label: `${dto.sistema_espacial_codigo} · Grade 0,5° (${formatarRegiaoFallback(bboxRegional)})`,
      periodo_mes_ano: formatarMesAno(dto.data_aquisicao),
      mensagem: `Cobertura classificada como RESTRITA${polarizacoes}. Miniatura, checksum e geometria exata protegidos pelo servidor; solicite liberação ao COPE.`,
      pode_solicitar_liberacao: true,
    });
  }

  return {
    cenasCompletas,
    itensVisiveis,
    alertasSombraPorId,
    idsRestritasAutorizadas,
  };
}

export function mapearAoiSanitizadaApi(
  dto: AoiSanitizadaOutDTO,
  labelBase: string,
  tipo: 'BBOX' | 'UPLOAD'
): AoiMapeada {
  const bbox: BBox = [
    Number(dto.bbox[0]),
    Number(dto.bbox[1]),
    Number(dto.bbox[2]),
    Number(dto.bbox[3]),
  ];

  const geometria =
    dto.geometria && typeof dto.geometria.type === 'string'
      ? (dto.geometria as unknown as Geometry)
      : criarPoligonoDeBBoxLocal(bbox);

  const areaTexto = Number.isFinite(dto.area_km2_aprox)
    ? `${dto.area_km2_aprox.toFixed(1)} km²`
    : '';

  return {
    tipo,
    label: areaTexto ? `${labelBase} (${areaTexto})` : labelBase,
    bbox,
    featureCollection: {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {
            formato_origem: dto.formato_origem,
            area_km2_aprox: dto.area_km2_aprox,
            num_vertices: dto.num_vertices,
          },
          geometry: geometria,
        },
      ],
    },
  };
}

/* ============================================================================
 * DTOs e adaptadores — Sub-etapa B5.2 (OpenAPI v0.4.0)
 * ============================================================================ */

// --- Pedidos STAPI ---

export interface VerificarAcervoInDTO {
  geometria_aoi: Record<string, unknown>;
  sistema_espacial_id?: string | null;
  sistema_codigo?: string | null;
  tipo_sensor?: string | null;
  polarizacoes?: string[] | null;
  janela_inicio?: string | null;
  janela_fim?: string | null;
}

export interface VerificarAcervoOutDTO {
  modalidade_recomendada: ModalidadePedido;
  aoi_sanitizada: AoiSanitizadaOutDTO;
  cenas_acessiveis?: CenaCompletaOutDTO[];
  cenas_restritas_descoberta?: CenaRestritaDescobertaOutDTO[];
  mensagem_ptbr: string;
}

export interface CriarPedidoInDTO {
  modalidade: ModalidadePedido;
  sistema_espacial_id?: string | null;
  cena_stac_id?: string | null;
  geometria_aoi?: Record<string, unknown> | null;
  janela_inicio?: string | null;
  janela_fim?: string | null;
  prioridade?: PrioridadePedido;
  finalidade?: string | null;
  orgao_demandante?: string | null;
  justificativa: string;
  parametros_solicitados?: Record<string, unknown>;
}

export interface HistoricoPedidoItemDTO {
  status_anterior?: StatusPedido | null;
  status_novo: StatusPedido;
  status_stapi: string;
  em_utc: string;
  ator_id: string;
  observacao?: string;
  visivel_solicitante?: boolean;
}

export interface PedidoImageamentoSolicitanteOutDTO {
  id: string;
  protocolo: string;
  solicitante_id: string;
  sistema_espacial_id?: string | null;
  cena_stac_id?: string | null;
  modalidade: ModalidadePedido;
  status: StatusPedido;
  status_stapi: string;
  prioridade?: PrioridadePedido;
  finalidade?: string | null;
  orgao_demandante?: string | null;
  bbox_aoi?: [number, number, number, number] | number[] | null;
  geometria_aoi?: Record<string, unknown> | null;
  janela_inicio?: string | null;
  janela_fim?: string | null;
  justificativa: string;
  motivo_rejeicao?: string | null;
  parametros_solicitados?: Record<string, unknown>;
  historico?: HistoricoPedidoItemDTO[];
  criado_em: string;
  atualizado_em: string;
}

export interface PedidoImageamentoEngenheiroOutDTO
  extends PedidoImageamentoSolicitanteOutDTO {
  engenheiro_responsavel_id?: string | null;
  possui_cobertura_acervo_oculta: boolean;
  ordem_externa_zona3_id?: string | null;
}

export interface ListaPedidosSolicitantePaginadaOutDTO {
  total: number;
  limit: number;
  offset: number;
  itens: PedidoImageamentoSolicitanteOutDTO[];
}

export interface ListaPedidosEngenheiroPaginadaOutDTO {
  total: number;
  limit: number;
  offset: number;
  itens: PedidoImageamentoEngenheiroOutDTO[];
}

// --- Fila COPE ---

export type OrdenacaoFilaCopeDTO =
  | 'prioridade_e_data'
  | 'criado_em_desc'
  | 'atualizado_em_desc';

export interface DemandaConcorrenteResumoOutDTO {
  id: string;
  protocolo: string;
  status: StatusPedido;
  prioridade: PrioridadePedido;
  orgao_demandante: string;
  sistema_espacial_id?: string | null;
  janela_inicio?: string | null;
  janela_fim?: string | null;
}

export interface ItemFilaCopeOutDTO extends PedidoImageamentoEngenheiroOutDTO {
  possui_demanda_concorrente?: boolean;
  pedidos_concorrentes?: DemandaConcorrenteResumoOutDTO[];
}

export interface ListaFilaCopePaginadaOutDTO {
  total: number;
  limit: number;
  offset: number;
  itens: ItemFilaCopeOutDTO[];
}

export interface RepriorizarPedidoInDTO {
  prioridade: PrioridadePedido;
  justificativa: string;
  visivel_solicitante?: boolean;
}

export interface AtenderAcervoInDTO {
  cena_stac_id: string;
  observacao?: string;
}

export interface AprovarLiberacaoInDTO {
  observacao?: string;
}

export interface RejeitarPedidoInDTO {
  motivo: string;
}

export interface AvancarStatusInDTO {
  novo_status: StatusPedido;
  observacao?: string;
  visivel_solicitante?: boolean;
}

export interface StatusOrdemZona3DTO {
  ordem_externa_id: string;
  status_stapi: string;
  progresso_pct: number;
  referencia_bruta_zona3?: string | null;
}

export interface ConcluirIngestaoInDTO {
  stac_id?: string | null;
  classificacao?: ClassificacaoCena;
  origem_restricao?: string | null;
  referencia_bruta_zona3?: string | null;
  data_aquisicao?: string | null;
  geometria_footprint?: Record<string, unknown> | null;
  polarizacoes_disponiveis?: string[];
  metadados_stac?: Record<string, unknown>;
  autorizar_solicitante_automaticamente?: boolean;
  observacao?: string;
}

export interface ConcluirIngestaoOutDTO {
  pedido: PedidoImageamentoEngenheiroOutDTO;
  cena_catalogada: CenaCompletaOutDTO;
  dado_bruto_preservado_zona3?: boolean;
}

// --- Entregas SAR/COG ---

export type PerfilEntregaApi = 'OPERACIONAL_COG_16BIT' | 'TECNICO_COMPLETO_SLC';
export type ModoEntregaApi =
  | 'DOWNLOAD_COMPLETO'
  | 'CLIP_AND_SHIP'
  | 'SFTP_ASSINCRONO';
export type StatusJobEntregaApi =
  | 'ENFILEIRADO'
  | 'PROCESSANDO'
  | 'PRONTO'
  | 'EXPIRADO'
  | 'FALHOU';

export interface EstimativaEntregaInDTO {
  cena_stac_id: string;
  perfil_entrega?: PerfilEntregaApi;
  modo_entrega?: ModoEntregaApi;
  polarizacoes_selecionadas?: string[] | null;
  geometria_aoi?: Record<string, unknown> | null;
}

export interface EstimativaEntregaOutDTO {
  cena_stac_id: string;
  perfil_entrega: PerfilEntregaApi;
  modo_entrega: ModoEntregaApi;
  polarizacoes_selecionadas: string[];
  fator_polarizacoes: number;
  fator_recorte_aoi: number;
  tamanho_original_referencia_mb: string;
  tamanho_estimado_mb: string;
  economia_banda_pct: string;
  bbox_recorte?: number[] | null;
}

export interface CriarJobEntregaInDTO {
  cena_stac_id: string;
  perfil_entrega?: PerfilEntregaApi;
  modo_entrega?: ModoEntregaApi;
  polarizacoes_selecionadas?: string[] | null;
  geometria_aoi?: Record<string, unknown> | null;
  pedido_id?: string | null;
  destino_sftp_referencia?: string | null;
}

export interface JobEntregaOutDTO {
  id: string;
  protocolo_entrega: string;
  solicitante_id: string;
  cena_stac_id: string;
  pedido_id?: string | null;
  perfil_entrega: PerfilEntregaApi;
  modo_entrega: ModoEntregaApi;
  polarizacoes_selecionadas: string[];
  bbox_aoi_recorte?: number[] | null;
  status: StatusJobEntregaApi;
  tamanho_original_referencia_mb: string;
  tamanho_estimado_mb: string;
  economia_banda_pct: string;
  tamanho_bytes?: number | null;
  sha256_pacote?: string | null;
  marca_dagua_rastreio_id: string;
  expira_em_utc?: string | null;
  downloads_realizados: number;
  destino_sftp_referencia?: string | null;
  mensagem_erro?: string | null;
  download_url?: string | null;
  criado_em: string;
  concluido_em?: string | null;
}

export interface ListaJobsEntregaPaginadaOutDTO {
  total: number;
  limit: number;
  offset: number;
  itens: JobEntregaOutDTO[];
}

// --- Console ADMIN & ETIR ---

export interface UsuarioAdminOutDTO {
  id: string;
  email: string;
  nome: string;
  organizacao: string;
  perfil: PerfilUsuario;
  status_conta: StatusConta;
  escopo_descoberta_restrita: EscopoDescobertaRestrita;
  cenas_restritas_autorizadas_ids?: string[];
  oidc_subject?: string | null;
  ultimo_acesso_em?: string | null;
  criado_em: string;
  atualizado_em: string;
  dias_sem_acesso?: number | null;
  inativo_por_tempo?: boolean;
}

export interface ListaUsuariosAdminOutDTO {
  total: number;
  limit: number;
  offset: number;
  itens: UsuarioAdminOutDTO[];
}

export interface UsuarioAdminCreateInDTO {
  email: string;
  nome: string;
  organizacao: string;
  perfil: PerfilUsuario;
  status_conta?: StatusConta;
  escopo_descoberta_restrita?: EscopoDescobertaRestrita;
  cenas_restritas_autorizadas_ids?: string[];
  oidc_subject?: string | null;
}

export interface UsuarioAdminUpdateInDTO {
  nome?: string | null;
  organizacao?: string | null;
  perfil?: PerfilUsuario | null;
  escopo_descoberta_restrita?: EscopoDescobertaRestrita | null;
  cenas_restritas_autorizadas_ids?: string[] | null;
  oidc_subject?: string | null;
}

export interface AlterarStatusContaInDTO {
  novo_status: StatusConta;
  motivo: string;
}

export interface HigieneContasOutDTO {
  total_usuarios: number;
  por_perfil: Record<string, number>;
  por_status_conta: Record<string, number>;
  admins_ativos_count: number;
  limiar_alerta_admins_ativos: number;
  alerta_excesso_admins_ativos: boolean;
  limiar_inatividade_dias: number;
  contas_ativas_sem_acesso_90d_count: number;
  contas_ativas_inativas_90d: UsuarioAdminOutDTO[];
  contas_inativas_ou_bloqueadas_count: number;
  recomendacoes_governanca_ptbr: string[];
}

export interface SistemaEspacialAdminOutDTO extends SistemaEspacialOutDTO {
  parametros_conector?: Record<string, unknown>;
  atualizado_em: string;
  cenas_vinculadas?: number;
  pedidos_vinculados?: number;
}

export interface SistemaEspacialCreateInDTO {
  codigo: string;
  nome: string;
  tipo_sensor: string;
  operador: string;
  polarizacoes_bandas_suportadas?: string[];
  resolucao_espacial_m: number | string;
  suporta_nova_coleta?: boolean;
  conector_chave?: string;
  parametros_conector?: Record<string, unknown>;
  ativo?: boolean;
}

export interface SistemaEspacialUpdateInDTO {
  nome?: string | null;
  tipo_sensor?: string | null;
  operador?: string | null;
  polarizacoes_bandas_suportadas?: string[] | null;
  resolucao_espacial_m?: number | string | null;
  suporta_nova_coleta?: boolean | null;
  conector_chave?: string | null;
  parametros_conector?: Record<string, unknown> | null;
  ativo?: boolean | null;
}

export interface RemocaoSistemaOutDTO {
  sistema_id: string;
  codigo: string;
  acao_executada: 'REMOVIDO_FISICAMENTE' | 'INATIVADO_POR_VINCULO';
  ativo: boolean;
  mensagem: string;
}

export interface ReclassificarCenaInDTO {
  nova_classificacao: ClassificacaoCena;
  origem_restricao?: string | null;
  motivo: string;
}

export interface ReclassificarCenaOutDTO {
  cena_id: string;
  stac_id: string;
  classificacao_anterior: ClassificacaoCena;
  classificacao_nova: ClassificacaoCena;
  origem_restricao?: string | null;
  bucket_anterior: string;
  bucket_novo: string;
  motivo: string;
  alerta_codigo_incidente: string;
  reclassificado_em_utc: string;
}

export type DecisaoAuditoriaApi = 'PERMITIDO' | 'NEGADO';

export interface LogAuditoriaOutDTO {
  id: string;
  ocorrido_em: string;
  correlation_id: string;
  usuario_id?: string | null;
  perfil_snapshot: string;
  status_conta_snapshot: string;
  ip_origem: string;
  user_agent: string;
  acao: string;
  recurso_tipo: string;
  recurso_id?: string | null;
  classificacao_recurso?: string | null;
  decisao: DecisaoAuditoriaApi;
  motivo_codigo?: string | null;
  detalhes?: Record<string, unknown>;
  hash_evento_sha256: string;
}

export interface ListaLogsAuditoriaOutDTO {
  total: number;
  limit: number;
  offset: number;
  itens: LogAuditoriaOutDTO[];
}

export type SeveridadeAlertaApi = 'BAIXA' | 'MEDIA' | 'ALTA' | 'CRITICA';
export type StatusAlertaApi =
  | 'ABERTO'
  | 'EM_ANALISE'
  | 'EXPORTADO_ETIR'
  | 'ENCERRADO';

export interface AlertaSegurancaOutDTO {
  id: string;
  codigo_incidente: string;
  criado_em: string;
  severidade: SeveridadeAlertaApi;
  categoria_etir: string;
  status: StatusAlertaApi;
  usuario_id?: string | null;
  ip_origem?: string | null;
  resumo_ptbr: string;
  logs_relacionados_ids?: string[];
  evidencias?: Record<string, unknown>;
}

export interface ListaAlertasSegurancaOutDTO {
  total: number;
  limit: number;
  offset: number;
  itens: AlertaSegurancaOutDTO[];
}

export interface AtualizarStatusAlertaInDTO {
  novo_status: StatusAlertaApi;
  observacao: string;
}

export interface HealthDetalhadoAdminOutDTO {
  status: string;
  verificado_em_utc: string;
  modos_operacao: Record<string, string>;
  componentes: Record<string, unknown>;
  entidades: Record<string, unknown>;
  jobs_entrega_por_status: Record<string, number>;
  alertas_abertos_por_severidade: Record<string, number>;
  resumo_higiene_contas: Record<string, unknown>;
}

/* ============================================================================
 * Funções adaptadoras — Sub-etapa B5.2
 * ============================================================================ */

const BBOX_PADRAO_BRASIL: BBox = [-55, -16, -45, -10];

export function criarPoligonoGeoJsonDeBBox(bbox: BBox): Record<string, unknown> {
  return criarPoligonoDeBBoxLocal(bbox) as unknown as Record<string, unknown>;
}

export function extrairGeometriaPoligonalAoi(
  fc: FeatureCollection,
  bboxFallback: BBox
): Record<string, unknown> {
  const geom = fc.features[0]?.geometry;
  if (geom && (geom.type === 'Polygon' || geom.type === 'MultiPolygon')) {
    return geom as unknown as Record<string, unknown>;
  }
  return criarPoligonoGeoJsonDeBBox(bboxFallback);
}

export function mapearResultadoVerificarAcervoApi(
  dto: VerificarAcervoOutDTO,
  usuario: Usuario | null,
  usuarioMe: UsuarioMeOutDTO | null,
  sistemasPorId: ReadonlyMap<string, SistemaEspacial>,
  apiBaseUrl: string
): {
  modalidadeRecomendada: ModalidadePedido;
  mensagemPtBr: string;
  cenasAutorizadas: Array<Extract<CenaVisivelParaUsuario, { modo: 'COMPLETO' }>>;
  cenasDescobertaRestrita: Array<
    Extract<CenaVisivelParaUsuario, { modo: 'DESCOBERTA_RESTRITA' }>
  >;
} {
  const itensCombinados: ItemCenaDiscriminadaDTO[] = [
    ...(dto.cenas_acessiveis ?? []),
    ...(dto.cenas_restritas_descoberta ?? []),
  ];
  const mapeado = mapearItensCatalogoApi(
    itensCombinados,
    usuario,
    usuarioMe,
    sistemasPorId,
    apiBaseUrl
  );

  return {
    modalidadeRecomendada: dto.modalidade_recomendada,
    mensagemPtBr: dto.mensagem_ptbr,
    cenasAutorizadas: mapeado.itensVisiveis.filter(
      (it): it is Extract<CenaVisivelParaUsuario, { modo: 'COMPLETO' }> =>
        it.modo === 'COMPLETO'
    ),
    cenasDescobertaRestrita: mapeado.itensVisiveis.filter(
      (it): it is Extract<CenaVisivelParaUsuario, { modo: 'DESCOBERTA_RESTRITA' }> =>
        it.modo === 'DESCOBERTA_RESTRITA'
    ),
  };
}

function normalizarBBox4(
  bruto: number[] | null | undefined,
  fallback: BBox
): BBox {
  if (Array.isArray(bruto) && bruto.length === 4) {
    const nums = bruto.map(Number);
    if (nums.every((n) => Number.isFinite(n))) {
      return [nums[0], nums[1], nums[2], nums[3]];
    }
  }
  return fallback;
}

function normalizarStapiStatus(
  raw: string | undefined,
  statusFallback: StatusPedido
): PedidoImageamento['stapi_order_status'] {
  const v = (raw || '').trim().toLowerCase();
  if (
    v === 'accepted' ||
    v === 'pending' ||
    v === 'running' ||
    v === 'completed' ||
    v === 'rejected'
  ) {
    return v;
  }
  return mapearParaStapiStatus(statusFallback);
}

export function mapearPedidoApi(
  dto:
    | PedidoImageamentoSolicitanteOutDTO
    | PedidoImageamentoEngenheiroOutDTO
    | ItemFilaCopeOutDTO,
  contexto: {
    usuariosPorId: ReadonlyMap<string, Usuario>;
    sistemasPorId: ReadonlyMap<string, SistemaEspacial>;
    cenasPorId: ReadonlyMap<string, CenaSTAC>;
    alertasSombraPorId?: ReadonlyMap<string, BBox>;
  }
): PedidoImageamento {
  const cenaRef = dto.cena_stac_id
    ? contexto.cenasPorId.get(dto.cena_stac_id)
    : undefined;
  const sombraBBox = dto.cena_stac_id
    ? contexto.alertasSombraPorId?.get(dto.cena_stac_id)
    : undefined;
  const bboxFallback = cenaRef?.bbox ?? sombraBBox ?? BBOX_PADRAO_BRASIL;
  const bbox = normalizarBBox4(dto.bbox_aoi, bboxFallback);

  const geometria: Geometry =
    dto.geometria_aoi && typeof dto.geometria_aoi.type === 'string'
      ? (dto.geometria_aoi as unknown as Geometry)
      : criarPoligonoDeBBoxLocal(bbox);

  const sistema = dto.sistema_espacial_id
    ? contexto.sistemasPorId.get(dto.sistema_espacial_id)
    : undefined;
  const params = dto.parametros_solicitados ?? {};
  const sensorParam =
    typeof params.tipo_sensor === 'string' ? params.tipo_sensor : undefined;
  const tipoSensor = mapearTipoSensor(
    sensorParam ?? sistema?.tipo_sensor ?? cenaRef?.tipo_sensor ?? 'SAR'
  );

  const solicitante = contexto.usuariosPorId.get(dto.solicitante_id);
  const orgao =
    dto.orgao_demandante?.trim() || solicitante?.orgao || 'Órgão demandante';
  const tituloParam =
    typeof params.titulo === 'string' && params.titulo.trim().length > 0
      ? params.titulo.trim()
      : null;
  const titulo =
    tituloParam || dto.finalidade?.trim() || `Pedido ${dto.protocolo}`;

  const historico: EventoRastreabilidade[] = (dto.historico ?? []).map(
    (ev, idx) => {
      const ator = contexto.usuariosPorId.get(ev.ator_id);
      return {
        id: `${dto.id}-ev-${idx + 1}`,
        timestamp: ev.em_utc,
        ator_id: ev.ator_id,
        ator_nome: ator?.nome ?? `Ator ${ev.ator_id.slice(0, 8)}`,
        ator_perfil: ator?.perfil ?? 'ENGENHEIRO_COPE',
        acao: ev.status_anterior
          ? `${ev.status_anterior} → ${ev.status_novo}`
          : `STATUS_${ev.status_novo}`,
        detalhes:
          ev.observacao?.trim() ||
          `Status STAPI atualizado para ${ev.status_stapi}.`,
        status_anterior: ev.status_anterior ?? undefined,
        status_novo: ev.status_novo,
      };
    }
  );

  const maxNuvens =
    typeof params.max_nuvens_pct === 'number' &&
    Number.isFinite(params.max_nuvens_pct)
      ? params.max_nuvens_pct
      : undefined;

  const justificativaDup =
    typeof params.justificativa_duplicidade === 'string' &&
    params.justificativa_duplicidade.trim().length > 0
      ? params.justificativa_duplicidade.trim()
      : undefined;

  const possuiOculta =
    'possui_cobertura_acervo_oculta' in dto
      ? Boolean(dto.possui_cobertura_acervo_oculta)
      : false;
  const ordemZona3 =
    'ordem_externa_zona3_id' in dto
      ? (dto.ordem_externa_zona3_id ?? null)
      : null;
  const possuiConcorrente =
    'possui_demanda_concorrente' in dto
      ? Boolean(dto.possui_demanda_concorrente)
      : false;
  const concorrentesApi =
    'pedidos_concorrentes' in dto && Array.isArray(dto.pedidos_concorrentes)
      ? dto.pedidos_concorrentes.map((c) => ({
          id: c.id,
          protocolo: c.protocolo,
          status: c.status,
          prioridade: c.prioridade,
          orgao_demandante: c.orgao_demandante,
        }))
      : undefined;

  return {
    id: dto.id,
    codigo: dto.protocolo,
    modalidade: dto.modalidade,
    stapi_order_status: normalizarStapiStatus(dto.status_stapi, dto.status),
    solicitante_id: dto.solicitante_id,
    titulo,
    descricao: formatarDescricaoComOrgao(orgao, dto.justificativa),
    aoi_geojson: geometria,
    bbox,
    tipo_sensor: tipoSensor,
    sistema_preferencial_id: dto.sistema_espacial_id ?? undefined,
    janela_inicio: dto.janela_inicio ?? dto.criado_em,
    janela_fim: dto.janela_fim ?? dto.criado_em,
    max_nuvens_pct: tipoSensor === 'SAR' ? undefined : maxNuvens,
    prioridade: dto.prioridade ?? 'MEDIA',
    status: dto.status,
    cena_referencia_id: dto.cena_stac_id ?? undefined,
    cenas_vinculadas_ids: dto.cena_stac_id ? [dto.cena_stac_id] : [],
    duplicidade_detectada:
      possuiOculta || dto.modalidade !== 'NOVA_COLETA' || Boolean(justificativaDup),
    justificativa_duplicidade: justificativaDup,
    liberacao_acesso_aprovada:
      dto.modalidade === 'LIBERACAO_ACESSO' && dto.status === 'ENTREGUE'
        ? true
        : undefined,
    criado_em: dto.criado_em,
    atualizado_em: dto.atualizado_em,
    historico,
    possui_cobertura_acervo_oculta: possuiOculta,
    ordem_externa_zona3_id: ordemZona3,
    possui_demanda_concorrente: possuiConcorrente,
    motivo_rejeicao_api: dto.motivo_rejeicao ?? null,
    pedidos_concorrentes_api: concorrentesApi,
  };
}

export function mapearModoEntregaParaApi(modo: ModalEntrega): ModoEntregaApi {
  return modo === 'FTP' ? 'SFTP_ASSINCRONO' : modo;
}

export function mapearModoEntregaDeApi(modo: ModoEntregaApi): ModalEntrega {
  return modo === 'SFTP_ASSINCRONO' ? 'FTP' : modo;
}

export function mapearJobEntregaParaRegistro(
  job: JobEntregaOutDTO,
  cenasPorId: ReadonlyMap<string, CenaSTAC>
): RegistroEntrega {
  const tamanhoMb = Number.parseFloat(job.tamanho_estimado_mb);
  const cena = cenasPorId.get(job.cena_stac_id);
  return {
    id: job.protocolo_entrega || job.id,
    timestamp: job.concluido_em ?? job.criado_em,
    usuario_id: job.solicitante_id,
    cena_id: job.cena_stac_id,
    stac_id: cena?.stac_id ?? job.cena_stac_id,
    modalidade: mapearModoEntregaDeApi(job.modo_entrega),
    bbox_recorte:
      job.bbox_aoi_recorte && job.bbox_aoi_recorte.length === 4
        ? normalizarBBox4(job.bbox_aoi_recorte, BBOX_PADRAO_BRASIL)
        : undefined,
    tamanho_mb: Number.isFinite(tamanhoMb) ? tamanhoMb : 0,
    sha256_pacote: undefined,
    sha256_mock: job.sha256_pacote ?? 'pendente',
  } as RegistroEntrega;
}

export function mapearUsuarioAdminApi(dto: UsuarioAdminOutDTO): Usuario {
  return {
    id: dto.id,
    nome: dto.nome,
    email: dto.email,
    orgao: dto.organizacao,
    perfil: dto.perfil,
    status_conta: dto.status_conta,
    escopo_descoberta_restrita: dto.escopo_descoberta_restrita,
    cenas_restritas_autorizadas_ids: dto.cenas_restritas_autorizadas_ids ?? [],
    ultimo_acesso_em: dto.ultimo_acesso_em ?? dto.criado_em,
    criado_em: dto.criado_em,
    dias_sem_acesso_api: dto.dias_sem_acesso ?? null,
    inativo_por_tempo_api: Boolean(dto.inativo_por_tempo),
  };
}

export function mapearSistemaAdminApi(
  dto: SistemaEspacialAdminOutDTO
): SistemaEspacial {
  return {
    ...mapearSistemaEspacialApi(dto),
    cenas_vinculadas_api: dto.cenas_vinculadas ?? 0,
    pedidos_vinculados_api: dto.pedidos_vinculados ?? 0,
    suporta_nova_coleta_api: Boolean(dto.suporta_nova_coleta),
  };
}

/**
 * Permite exibir cenas na tabela de reclassificação do Console ADMIN mesmo quando
 * o servidor aplica segregação `DESCOBERTA_REGIONAL_05` ao ADMIN (sem vazar geometria real).
 */
export function mapearCenaAdminListagemApi(
  dto: ItemCenaDiscriminadaDTO,
  sistemasPorId: ReadonlyMap<string, SistemaEspacial>,
  apiBaseUrl: string
): CenaSTAC {
  if (dto.tipo_projecao === 'COMPLETA') {
    return mapearCenaCompletaApi(dto, sistemasPorId, apiBaseUrl);
  }
  const bbox = normalizarBBox4(dto.bbox_regional_05, BBOX_PADRAO_BRASIL);
  const sistema = Array.from(sistemasPorId.values()).find(
    (s) => s.sigla.toUpperCase() === dto.sistema_espacial_codigo.toUpperCase()
  );
  const tipoSensor = mapearTipoSensor(dto.tipo_sensor);
  const mascara = mascararIdRestrita(dto.sistema_espacial_codigo, dto.id);
  const checksumOculto = 'segregado-no-servidor';

  return {
    id: dto.id,
    type: 'Feature',
    stac_version: '1.0.0',
    stac_id: mascara,
    collection: dto.sistema_espacial_codigo.toLowerCase(),
    sistema_id: sistema?.id ?? dto.sistema_espacial_codigo,
    tipo_sensor: tipoSensor,
    classificacao: 'RESTRITA',
    titulo: `Cena RESTRITA (${dto.sistema_espacial_codigo}) — Conteúdo segregado`,
    regiao_label: `Grade 0,5° (${formatarRegiaoFallback(bbox)})`,
    data_aquisicao: dto.data_aquisicao,
    nuvens_pct: null,
    resolucao_m: sistema?.resolucao_m ?? 1,
    bbox,
    footprint_geojson: criarPoligonoDeBBoxLocal(bbox),
    preview_cor: '#f59e0b',
    tamanho_mb: 0,
    sha256_mock: checksumOculto,
    properties: {
      datetime: dto.data_aquisicao,
      title: mascara,
      gsd: sistema?.resolucao_m ?? 1,
      'cope:classificacao': 'RESTRITA',
      'cope:sistema_id': sistema?.id ?? dto.sistema_espacial_codigo,
      'cope:tipo_sensor': tipoSensor,
      'cope:regiao': `Grade 0,5° (${formatarRegiaoFallback(bbox)})`,
    },
    assets: {
      visual: {
        href: '',
        title: mascara,
        type: 'image/tiff; application=geotiff; profile=cloud-optimized',
        roles: ['visual'],
        'file:checksum': checksumOculto,
        'file:size': 0,
      },
    },
  };
}

function normalizarPerfilUsuario(raw: string): PerfilUsuario {
  const v = (raw || '').trim().toUpperCase();
  if (v === 'ADMIN' || v === 'ENGENHEIRO_COPE' || v === 'SOLICITANTE') {
    return v;
  }
  return 'SOLICITANTE';
}

function mapearRecursoTipoLog(raw: string): TipoRecursoAuditoria {
  const v = (raw || '').trim().toUpperCase();
  if (v.includes('CENA') || v.includes('STAC')) return 'CENA';
  if (v.includes('PEDIDO') || v.includes('FILA') || v.includes('STAPI'))
    return 'PEDIDO';
  if (v.includes('SISTEMA')) return 'SISTEMA';
  if (v.includes('USUARIO') || v.includes('CONTA') || v.includes('AUTH'))
    return 'CONTA';
  if (v.includes('UPLOAD') || v.includes('AOI')) return 'UPLOAD';
  if (v.includes('ENTREGA') || v.includes('JOB')) return 'ENTREGA';
  return 'SEGURANCA';
}

function mapearResultadoLog(
  decisao: DecisaoAuditoriaApi,
  acao: string
): ResultadoAuditoria {
  if (decisao === 'PERMITIDO') return 'SUCESSO';
  const acaoUpper = (acao || '').toUpperCase();
  if (acaoUpper.includes('UPLOAD') || acaoUpper.includes('BLOQUE')) {
    return 'BLOQUEADO';
  }
  return 'NEGADO';
}

export function mapearLogAuditoriaApi(
  dto: LogAuditoriaOutDTO,
  usuariosPorId: ReadonlyMap<string, Usuario>
): LogAuditoria {
  const ator = dto.usuario_id ? usuariosPorId.get(dto.usuario_id) : undefined;
  const detalhesTexto = [
    dto.motivo_codigo ? `[${dto.motivo_codigo}]` : '',
    dto.detalhes && Object.keys(dto.detalhes).length > 0
      ? JSON.stringify(dto.detalhes)
      : `Correlation-ID: ${dto.correlation_id}`,
  ]
    .filter(Boolean)
    .join(' ');

  return {
    id: dto.id,
    timestamp: dto.ocorrido_em,
    usuario_id: dto.usuario_id ?? 'sistema',
    usuario_nome: ator?.nome ?? dto.perfil_snapshot,
    usuario_perfil: normalizarPerfilUsuario(dto.perfil_snapshot),
    acao: dto.acao,
    recurso_tipo: mapearRecursoTipoLog(dto.recurso_tipo),
    recurso_id: dto.recurso_id ?? dto.correlation_id,
    resultado: mapearResultadoLog(dto.decisao, dto.acao),
    detalhes: detalhesTexto,
    sha256_mock: dto.hash_evento_sha256,
  };
}

function mapearTipoAlertaEtir(categoria: string): TipoAlertaSeguranca {
  const v = (categoria || '').trim().toUpperCase();
  if (
    v === 'ACESSO_NEGADO_RESTRITA' ||
    v === 'ACESSO_FORA_ESCOPO' ||
    v === 'BLOQUEIO_CONTA' ||
    v === 'TROCA_CLASSIFICACAO' ||
    v === 'PICO_DOWNLOAD_RECORTE' ||
    v === 'UPLOAD_MALICIOSO_BLOQUEADO'
  ) {
    return v;
  }
  if (v.includes('UPLOAD')) return 'UPLOAD_MALICIOSO_BLOQUEADO';
  if (v.includes('PICO') || v.includes('DOWNLOAD') || v.includes('RECORTE'))
    return 'PICO_DOWNLOAD_RECORTE';
  if (v.includes('CLASSIFICACAO')) return 'TROCA_CLASSIFICACAO';
  if (v.includes('BLOQUEIO') || v.includes('CONTA')) return 'BLOQUEIO_CONTA';
  if (v.includes('RESTRITA')) return 'ACESSO_NEGADO_RESTRITA';
  return 'ACESSO_FORA_ESCOPO';
}

function mapearSeveridadeAlertaApi(raw: SeveridadeAlertaApi): SeveridadeAlerta {
  if (raw === 'CRITICA' || raw === 'ALTA' || raw === 'MEDIA') return raw;
  return 'MEDIA';
}

export function mapearAlertaSegurancaApi(
  dto: AlertaSegurancaOutDTO,
  usuariosPorId: ReadonlyMap<string, Usuario>
): AlertaSeguranca {
  const ator = dto.usuario_id ? usuariosPorId.get(dto.usuario_id) : undefined;
  const ev = dto.evidencias ?? {};
  const recursoId =
    lerString(ev, ['recurso_id', 'cena_id', 'pedido_id', 'usuario_alvo_id']) ??
    undefined;

  return {
    id: dto.id,
    timestamp: dto.criado_em,
    tipo: mapearTipoAlertaEtir(dto.categoria_etir),
    severidade: mapearSeveridadeAlertaApi(dto.severidade),
    ator_id: dto.usuario_id ?? 'sistema',
    ator_nome: ator?.nome ?? dto.ip_origem ?? 'Ator não identificado',
    recurso_id: recursoId,
    resumo: dto.resumo_ptbr,
    log_ids_relacionados: dto.logs_relacionados_ids ?? [],
    resolvido: dto.status === 'ENCERRADO',
    codigo_incidente: dto.codigo_incidente,
    status_api: dto.status,
    ip_origem: dto.ip_origem ?? null,
  };
}

export function mapearPacoteEtirApi(
  payloadBruto: Record<string, unknown>,
  alerta: AlertaSeguranca,
  operadorAdmin: Usuario
): ContextoEnriquecidoIncidenteETIR {
  const manifest =
    payloadBruto.manifesto_integridade &&
    typeof payloadBruto.manifesto_integridade === 'object'
      ? (payloadBruto.manifesto_integridade as Record<string, unknown>)
      : undefined;

  const shaManifesto =
    lerString(payloadBruto, ['integridade_pacote_sha256_mock', 'sha256_pacote']) ??
    lerString(manifest, ['sha256_manifesto', 'sha256', 'hash_sha256']) ??
    'verificar-no-json-original';

  const schemaVersao =
    lerString(payloadBruto, ['schema_versao', 'versao_schema']) ??
    'etir-cope-1.0';
  const ambiente =
    lerString(payloadBruto, ['ambiente']) ?? 'API_BACKEND';
  const geradoEm =
    lerString(payloadBruto, ['gerado_em', 'gerado_em_utc']) ??
    new Date().toISOString();

  const evidenciasRaw = Array.isArray(payloadBruto.evidencias_logs)
    ? payloadBruto.evidencias_logs
    : Array.isArray(payloadBruto.logs_relacionados)
      ? payloadBruto.logs_relacionados
      : [];

  const evidenciasLogs: LogAuditoria[] = evidenciasRaw
    .filter((item): item is Record<string, unknown> =>
      Boolean(item && typeof item === 'object')
    )
    .map((item, idx) => ({
      id: lerString(item, ['id']) ?? `ev-${idx + 1}`,
      timestamp:
        lerString(item, ['ocorrido_em', 'timestamp']) ?? geradoEm,
      usuario_id: lerString(item, ['usuario_id']) ?? alerta.ator_id,
      usuario_nome:
        lerString(item, ['usuario_nome', 'perfil_snapshot']) ?? alerta.ator_nome,
      usuario_perfil: normalizarPerfilUsuario(
        lerString(item, ['usuario_perfil', 'perfil_snapshot']) ?? 'SOLICITANTE'
      ),
      acao: lerString(item, ['acao']) ?? 'EVENTO_ETIR',
      recurso_tipo: mapearRecursoTipoLog(
        lerString(item, ['recurso_tipo']) ?? 'SEGURANCA'
      ),
      recurso_id: lerString(item, ['recurso_id']) ?? alerta.recurso_id ?? alerta.id,
      resultado: mapearResultadoLog(
        lerString(item, ['decisao']) === 'PERMITIDO' ? 'PERMITIDO' : 'NEGADO',
        lerString(item, ['acao']) ?? ''
      ),
      detalhes:
        lerString(item, ['detalhes', 'motivo_codigo']) ??
        JSON.stringify(item.detalhes ?? {}),
      sha256_mock: lerString(item, ['hash_evento_sha256', 'sha256_mock']) ?? undefined,
    }));

  const pacote: PacoteIncidenteETIR = {
    schema_versao: schemaVersao,
    gerado_em: geradoEm,
    gerado_por: {
      id: operadorAdmin.id,
      nome: operadorAdmin.nome,
      perfil: operadorAdmin.perfil,
    },
    ambiente,
    alerta,
    evidencias_logs: evidenciasLogs,
    integridade_pacote_sha256_mock: shaManifesto,
  };

  const idSeguro = (alerta.codigo_incidente || alerta.id).replace(
    /[^a-zA-Z0-9_-]/g,
    ''
  );

  return {
    pacote,
    nomeArquivoSugerido: `etir-cope-${idSeguro || 'incidente'}.json`,
    checksumEvidenciaPrincipal: shaManifesto,
    payloadOriginalApi: payloadBruto,
  };
}
