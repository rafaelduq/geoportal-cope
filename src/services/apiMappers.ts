import type { FeatureCollection, Geometry, Polygon } from 'geojson';
import { podeAlterarClassificacaoCena } from '../security/permissions';
import type {
  BBox,
  CenaSTAC,
  CenaVisivelParaUsuario,
  ClassificacaoCena,
  EscopoDescobertaRestrita,
  PerfilUsuario,
  SistemaEspacial,
  StatusConta,
  TipoSensor,
  Usuario,
} from '../types/models';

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
