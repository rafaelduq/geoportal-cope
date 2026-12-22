import type {
  AlertaSegurancaOutDTO,
  AlterarStatusContaInDTO,
  AoiSanitizadaOutDTO,
  AprovarLiberacaoInDTO,
  AtenderAcervoInDTO,
  AtualizarStatusAlertaInDTO,
  AvancarStatusInDTO,
  CenaCompletaOutDTO,
  CenaRestritaDescobertaOutDTO,
  ConcluirIngestaoInDTO,
  ConcluirIngestaoOutDTO,
  CriarJobEntregaInDTO,
  CriarPedidoInDTO,
  DecisaoAuditoriaApi,
  DevTokenOutDTO,
  DevUserOutDTO,
  EstimativaEntregaInDTO,
  EstimativaEntregaOutDTO,
  HealthApiDTO,
  HealthDetalhadoAdminOutDTO,
  HigieneContasOutDTO,
  ItemFilaCopeOutDTO,
  JobEntregaOutDTO,
  ListaAlertasSegurancaOutDTO,
  ListaCenasPaginadaOutDTO,
  ListaFilaCopePaginadaOutDTO,
  ListaJobsEntregaPaginadaOutDTO,
  ListaLogsAuditoriaOutDTO,
  ListaPedidosEngenheiroPaginadaOutDTO,
  ListaPedidosSolicitantePaginadaOutDTO,
  ListaUsuariosAdminOutDTO,
  OrdenacaoFilaCopeDTO,
  PedidoImageamentoEngenheiroOutDTO,
  PedidoImageamentoSolicitanteOutDTO,
  ReclassificarCenaInDTO,
  ReclassificarCenaOutDTO,
  RejeitarPedidoInDTO,
  RemocaoSistemaOutDTO,
  RepriorizarPedidoInDTO,
  SeveridadeAlertaApi,
  SistemaEspacialAdminOutDTO,
  SistemaEspacialCreateInDTO,
  SistemaEspacialOutDTO,
  SistemaEspacialUpdateInDTO,
  StacSearchInDTO,
  StacSearchOutDTO,
  StatusAlertaApi,
  StatusJobEntregaApi,
  StatusOrdemZona3DTO,
  UsuarioAdminCreateInDTO,
  UsuarioAdminOutDTO,
  UsuarioAdminUpdateInDTO,
  UsuarioMeOutDTO,
  VerificarAcervoInDTO,
  VerificarAcervoOutDTO,
} from './apiMappers';
import type {
  ModalidadePedido,
  PerfilUsuario,
  PrioridadePedido,
  StatusConta,
  StatusPedido,
} from '../types/models';
import {
  limparSessaoJwt,
  notificarSessaoExpirada,
  obterTokenSessao,
} from './authSession';

export type ModoPersistencia = 'api' | 'localStorage';

const URL_BACKEND_PADRAO =
  'https://geoportal-cope-backend-production.up.railway.app';
const TIMEOUT_PADRAO_MS = 25_000;

export function obterModoPersistencia(): ModoPersistencia {
  const modoEnv = (import.meta.env.VITE_STORAGE_MODE || '').trim();
  if (modoEnv === 'localStorage') {
    return 'localStorage';
  }
  return 'api';
}

export function obterApiBaseUrl(): string {
  const bruto = (import.meta.env.VITE_API_BASE_URL || URL_BACKEND_PADRAO).trim();
  return (bruto || URL_BACKEND_PADRAO).replace(/\/+$/, '');
}

export function gerarCorrelationId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `cope-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export class ApiError extends Error {
  public readonly status: number;
  public readonly codigo: string;
  public readonly mensagemPtBr: string;
  public readonly correlationId: string | null;
  public readonly detalhes: unknown;

  constructor(params: {
    status: number;
    codigo: string;
    mensagemPtBr: string;
    correlationId: string | null;
    detalhes?: unknown;
  }) {
    super(params.mensagemPtBr);
    this.name = 'ApiError';
    this.status = params.status;
    this.codigo = params.codigo;
    this.mensagemPtBr = params.mensagemPtBr;
    this.correlationId = params.correlationId;
    this.detalhes = params.detalhes;
  }
}

export function formatarMensagemErroApi(erro: unknown): string {
  if (erro instanceof ApiError) {
    return erro.correlationId
      ? `${erro.mensagemPtBr} (Correlation-ID: ${erro.correlationId})`
      : erro.mensagemPtBr;
  }
  if (erro instanceof Error && erro.message) {
    return erro.message;
  }
  return 'Ocorreu uma falha inesperada na comunicação com o servidor.';
}

function extrairTextoDetalhe(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const obj = payload as Record<string, unknown>;
  const detail = obj.detail ?? obj.mensagem ?? obj.message ?? obj.error;

  if (typeof detail === 'string' && detail.trim().length > 0) {
    return detail.trim();
  }

  if (Array.isArray(detail) && detail.length > 0) {
    const msgs = detail
      .map((item) => {
        if (typeof item === 'string') return item;
        if (item && typeof item === 'object') {
          const v = item as Record<string, unknown>;
          const loc = Array.isArray(v.loc) ? v.loc.slice(-1)[0] : '';
          const msg = typeof v.msg === 'string' ? v.msg : '';
          return loc ? `${String(loc)}: ${msg}` : msg;
        }
        return '';
      })
      .filter(Boolean);
    if (msgs.length > 0) {
      return msgs.join(' · ');
    }
  }

  if (detail && typeof detail === 'object') {
    const d = detail as Record<string, unknown>;
    const msg = d.mensagem ?? d.message ?? d.motivo ?? d.erro;
    if (typeof msg === 'string' && msg.trim().length > 0) {
      return msg.trim();
    }
  }

  return null;
}

function construirApiError(
  status: number,
  correlationId: string | null,
  payload: unknown
): ApiError {
  const detalheServidor = extrairTextoDetalhe(payload);

  switch (status) {
    case 401:
      return new ApiError({
        status,
        codigo: 'NAO_AUTENTICADO',
        mensagemPtBr:
          detalheServidor ??
          'Sessão expirada ou credencial inválida. Faça acesso novamente.',
        correlationId,
        detalhes: payload,
      });
    case 403:
      return new ApiError({
        status,
        codigo: 'ACESSO_NEGADO',
        mensagemPtBr:
          detalheServidor ??
          'Acesso negado pela política de segurança do servidor (fail-closed).',
        correlationId,
        detalhes: payload,
      });
    case 404:
      return new ApiError({
        status,
        codigo: 'NAO_ENCONTRADO',
        mensagemPtBr:
          detalheServidor ??
          'Recurso não encontrado ou indisponível para o escopo atual.',
        correlationId,
        detalhes: payload,
      });
    case 409:
      return new ApiError({
        status,
        codigo: 'CONFLITO_OPERACIONAL',
        mensagemPtBr:
          detalheServidor ??
          'Conflito operacional detectado ao processar a solicitação.',
        correlationId,
        detalhes: payload,
      });
    case 410:
      return new ApiError({
        status,
        codigo: 'RECURSO_EXPIRADO',
        mensagemPtBr:
          detalheServidor ??
          'O recurso ou pacote solicitado expirou. Gere uma nova solicitação.',
        correlationId,
        detalhes: payload,
      });
    case 413:
      return new ApiError({
        status,
        codigo: 'TAMANHO_EXCEDIDO',
        mensagemPtBr:
          detalheServidor ??
          'Arquivo ou requisição acima do limite operacional permitido (máx. 5 MB).',
        correlationId,
        detalhes: payload,
      });
    case 422:
      return new ApiError({
        status,
        codigo: 'VALIDACAO_FALHOU',
        mensagemPtBr:
          detalheServidor ??
          'Dados ou geometria rejeitados na validação do servidor.',
        correlationId,
        detalhes: payload,
      });
    default:
      return new ApiError({
        status,
        codigo: status >= 500 ? 'ERRO_SERVIDOR' : 'ERRO_HTTP',
        mensagemPtBr:
          detalheServidor ??
          `Falha ao comunicar com a API do COPE (HTTP ${status}).`,
        correlationId,
        detalhes: payload,
      });
  }
}

export interface OpcoesRequisicaoApi {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  query?: Record<string, string | number | boolean | null | undefined>;
  body?: unknown;
  formData?: FormData;
  signal?: AbortSignal;
  autenticado?: boolean;
  dispararLogout401?: boolean;
  timeoutMs?: number;
}

function montarUrl(
  path: string,
  query?: OpcoesRequisicaoApi['query']
): string {
  const base = obterApiBaseUrl();
  const caminho = path.startsWith('/') ? path : `/${path}`;
  const url = new URL(`${base}${caminho}`);

  if (query) {
    for (const [chave, valor] of Object.entries(query)) {
      if (valor === undefined || valor === null || valor === '') continue;
      url.searchParams.set(chave, String(valor));
    }
  }
  return url.toString();
}

function criarAbortSignalCombinado(
  timeoutMs: number,
  externo?: AbortSignal
): { signal: AbortSignal; limpar: () => void; abortadoPorTimeout: () => boolean } {
  const controller = new AbortController();
  let porTimeout = false;

  const timer = window.setTimeout(() => {
    porTimeout = true;
    controller.abort();
  }, timeoutMs);

  const onExternalAbort = () => {
    controller.abort();
  };

  if (externo) {
    if (externo.aborted) {
      controller.abort();
    } else {
      externo.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    abortadoPorTimeout: () => porTimeout,
    limpar: () => {
      window.clearTimeout(timer);
      externo?.removeEventListener('abort', onExternalAbort);
    },
  };
}

async function executarFetchApi(
  path: string,
  opcoes: OpcoesRequisicaoApi = {}
): Promise<{ response: Response; correlationId: string }> {
  const method = opcoes.method ?? 'GET';
  const autenticado = opcoes.autenticado !== false;
  const timeoutMs = opcoes.timeoutMs ?? TIMEOUT_PADRAO_MS;
  const correlationIdEnvio = gerarCorrelationId();

  const headers = new Headers();
  headers.set('X-Correlation-Id', correlationIdEnvio);

  if (autenticado) {
    const token = obterTokenSessao();
    if (!token) {
      const err = new ApiError({
        status: 401,
        codigo: 'SESSAO_AUSENTE',
        mensagemPtBr: 'Sessão não autenticada. Selecione um perfil para continuar.',
        correlationId: correlationIdEnvio,
      });
      if (opcoes.dispararLogout401 !== false) {
        limparSessaoJwt();
        notificarSessaoExpirada(err.mensagemPtBr);
      }
      throw err;
    }
    headers.set('Authorization', `Bearer ${token}`);
  }

  let bodyPayload: BodyInit | undefined;
  if (opcoes.formData) {
    // Não definir Content-Type manualmente para que o navegador gere o boundary multipart
    bodyPayload = opcoes.formData;
  } else if (opcoes.body !== undefined) {
    headers.set('Content-Type', 'application/json');
    bodyPayload = JSON.stringify(opcoes.body);
  }

  const { signal, limpar, abortadoPorTimeout } = criarAbortSignalCombinado(
    timeoutMs,
    opcoes.signal
  );

  try {
    const response = await fetch(montarUrl(path, opcoes.query), {
      method,
      headers,
      body: bodyPayload,
      signal,
    });
    const correlationId =
      response.headers.get('x-correlation-id') ?? correlationIdEnvio;
    return { response, correlationId };
  } catch (erro) {
    if (abortadoPorTimeout()) {
      throw new ApiError({
        status: 0,
        codigo: 'TIMEOUT',
        mensagemPtBr: 'Tempo limite excedido ao aguardar resposta do servidor.',
        correlationId: correlationIdEnvio,
      });
    }
    if (opcoes.signal?.aborted) {
      throw erro;
    }
    throw new ApiError({
      status: 0,
      codigo: 'ERRO_REDE',
      mensagemPtBr:
        'Não foi possível conectar ao backend do Geoportal do COPE. Verifique a rede e tente novamente.',
      correlationId: correlationIdEnvio,
      detalhes: erro,
    });
  } finally {
    limpar();
  }
}

async function lerCorpoErro(response: Response): Promise<unknown> {
  const contentType = response.headers.get('content-type') ?? '';
  try {
    if (contentType.includes('application/json')) {
      return await response.json();
    }
    const texto = await response.text();
    return texto ? { detail: texto.slice(0, 500) } : null;
  } catch {
    return null;
  }
}

export async function apiRequestJson<T>(
  path: string,
  opcoes: OpcoesRequisicaoApi = {}
): Promise<{ data: T; correlationId: string | null; headers: Headers }> {
  const { response, correlationId } = await executarFetchApi(path, opcoes);

  if (!response.ok) {
    const erroPayload = await lerCorpoErro(response);
    const apiErr = construirApiError(response.status, correlationId, erroPayload);
    if (
      response.status === 401 &&
      opcoes.autenticado !== false &&
      opcoes.dispararLogout401 !== false
    ) {
      limparSessaoJwt();
      notificarSessaoExpirada(formatarMensagemErroApi(apiErr));
    }
    throw apiErr;
  }

  if (response.status === 204) {
    return {
      data: undefined as T,
      correlationId,
      headers: response.headers,
    };
  }

  const data = (await response.json()) as T;
  return {
    data,
    correlationId,
    headers: response.headers,
  };
}

export async function apiRequestBlob(
  path: string,
  opcoes: OpcoesRequisicaoApi = {}
): Promise<{ blob: Blob; status: number; correlationId: string | null; headers: Headers }> {
  const { response, correlationId } = await executarFetchApi(path, opcoes);

  if (!response.ok) {
    const erroPayload = await lerCorpoErro(response);
    const apiErr = construirApiError(response.status, correlationId, erroPayload);
    if (
      response.status === 401 &&
      opcoes.autenticado !== false &&
      opcoes.dispararLogout401 !== false
    ) {
      limparSessaoJwt();
      notificarSessaoExpirada(formatarMensagemErroApi(apiErr));
    }
    throw apiErr;
  }

  const blob = await response.blob();
  return {
    blob,
    status: response.status,
    correlationId,
    headers: response.headers,
  };
}

/* ============================================================================
 * Endpoints tipados — Sub-etapa B5.1 (OpenAPI v0.4.0)
 * ============================================================================ */

export async function buscarHealthApi(signal?: AbortSignal): Promise<HealthApiDTO> {
  const res = await apiRequestJson<HealthApiDTO>('/health', {
    autenticado: false,
    dispararLogout401: false,
    signal,
    timeoutMs: 12_000,
  });
  return res.data;
}

export async function listarUsuariosDevApi(
  signal?: AbortSignal
): Promise<DevUserOutDTO[]> {
  const res = await apiRequestJson<DevUserOutDTO[]>('/api/v1/auth/dev-users', {
    autenticado: false,
    dispararLogout401: false,
    signal,
  });
  return res.data;
}

export async function emitirTokenDevApi(payload: {
  usuario_id?: string;
  email?: string;
}): Promise<DevTokenOutDTO> {
  const res = await apiRequestJson<DevTokenOutDTO>('/api/v1/auth/dev-token', {
    method: 'POST',
    body: payload,
    autenticado: false,
    dispararLogout401: false,
  });
  return res.data;
}

export async function obterUsuarioMeApi(
  signal?: AbortSignal,
  dispararLogout401 = true
): Promise<UsuarioMeOutDTO> {
  const res = await apiRequestJson<UsuarioMeOutDTO>('/api/v1/auth/me', {
    signal,
    dispararLogout401,
  });
  return res.data;
}

export async function listarSistemasApi(
  apenasAtivos = false,
  signal?: AbortSignal
): Promise<SistemaEspacialOutDTO[]> {
  const res = await apiRequestJson<SistemaEspacialOutDTO[]>('/api/v1/sistemas', {
    query: { apenas_ativos: apenasAtivos },
    signal,
  });
  return res.data;
}

export async function buscarStacApi(
  payload: StacSearchInDTO,
  signal?: AbortSignal
): Promise<StacSearchOutDTO> {
  const res = await apiRequestJson<StacSearchOutDTO>('/api/v1/stac/search', {
    method: 'POST',
    body: payload,
    signal,
  });
  return res.data;
}

export async function listarCenasApi(
  query?: {
    bbox?: string;
    sistema_codigo?: string;
    tipo_sensor?: string;
    classificacao?: 'ABERTA' | 'RESTRITA';
    data_inicio?: string;
    data_fim?: string;
    polarizacao?: string;
    limit?: number;
    offset?: number;
  },
  signal?: AbortSignal
): Promise<ListaCenasPaginadaOutDTO> {
  const res = await apiRequestJson<ListaCenasPaginadaOutDTO>('/api/v1/cenas', {
    query,
    signal,
  });
  return res.data;
}

export async function obterCenaPorIdApi(
  cenaId: string,
  signal?: AbortSignal
): Promise<CenaCompletaOutDTO | CenaRestritaDescobertaOutDTO> {
  const res = await apiRequestJson<
    CenaCompletaOutDTO | CenaRestritaDescobertaOutDTO
  >(`/api/v1/cenas/${encodeURIComponent(cenaId)}`, { signal });
  return res.data;
}

export async function validarAoiArquivoApi(
  arquivo: File,
  signal?: AbortSignal
): Promise<{ data: AoiSanitizadaOutDTO; correlationId: string | null }> {
  const formData = new FormData();
  formData.append('arquivo', arquivo);

  const res = await apiRequestJson<AoiSanitizadaOutDTO>('/api/v1/aoi/validar', {
    method: 'POST',
    formData,
    signal,
  });

  return { data: res.data, correlationId: res.correlationId };
}

/* ============================================================================
 * Endpoints tipados — Sub-etapa B5.2 (OpenAPI v0.4.0)
 * ============================================================================ */

// --- Pedidos STAPI ---

export async function verificarAcervoPedidoApi(
  payload: VerificarAcervoInDTO,
  signal?: AbortSignal
): Promise<VerificarAcervoOutDTO> {
  const res = await apiRequestJson<VerificarAcervoOutDTO>(
    '/api/v1/pedidos/verificar-acervo',
    {
      method: 'POST',
      body: payload,
      signal,
    }
  );
  return res.data;
}

export async function criarPedidoApi(
  payload: CriarPedidoInDTO
): Promise<PedidoImageamentoSolicitanteOutDTO | PedidoImageamentoEngenheiroOutDTO> {
  const res = await apiRequestJson<
    PedidoImageamentoSolicitanteOutDTO | PedidoImageamentoEngenheiroOutDTO
  >('/api/v1/pedidos', {
    method: 'POST',
    body: payload,
  });
  return res.data;
}

export async function listarPedidosApi(
  query?: {
    status?: StatusPedido;
    modalidade?: ModalidadePedido;
    limit?: number;
    offset?: number;
  },
  signal?: AbortSignal
): Promise<
  ListaPedidosSolicitantePaginadaOutDTO | ListaPedidosEngenheiroPaginadaOutDTO
> {
  const res = await apiRequestJson<
    ListaPedidosSolicitantePaginadaOutDTO | ListaPedidosEngenheiroPaginadaOutDTO
  >('/api/v1/pedidos', {
    query,
    signal,
  });
  return res.data;
}

export async function obterPedidoPorIdApi(
  pedidoId: string,
  signal?: AbortSignal
): Promise<PedidoImageamentoSolicitanteOutDTO | PedidoImageamentoEngenheiroOutDTO> {
  const res = await apiRequestJson<
    PedidoImageamentoSolicitanteOutDTO | PedidoImageamentoEngenheiroOutDTO
  >(`/api/v1/pedidos/${encodeURIComponent(pedidoId)}`, { signal });
  return res.data;
}

// --- Entregas SAR/COG ---

export async function estimarEntregaApi(
  payload: EstimativaEntregaInDTO,
  signal?: AbortSignal
): Promise<EstimativaEntregaOutDTO> {
  const res = await apiRequestJson<EstimativaEntregaOutDTO>(
    '/api/v1/entregas/estimar',
    {
      method: 'POST',
      body: payload,
      signal,
    }
  );
  return res.data;
}

export async function criarJobEntregaApi(
  payload: CriarJobEntregaInDTO
): Promise<JobEntregaOutDTO> {
  const res = await apiRequestJson<JobEntregaOutDTO>('/api/v1/entregas', {
    method: 'POST',
    body: payload,
  });
  return res.data;
}

export async function listarJobsEntregaApi(
  query?: {
    status?: StatusJobEntregaApi;
    limit?: number;
    offset?: number;
  },
  signal?: AbortSignal
): Promise<ListaJobsEntregaPaginadaOutDTO> {
  const res = await apiRequestJson<ListaJobsEntregaPaginadaOutDTO>(
    '/api/v1/entregas',
    { query, signal }
  );
  return res.data;
}

export async function obterJobEntregaApi(
  jobId: string,
  signal?: AbortSignal
): Promise<JobEntregaOutDTO> {
  const res = await apiRequestJson<JobEntregaOutDTO>(
    `/api/v1/entregas/${encodeURIComponent(jobId)}`,
    { signal }
  );
  return res.data;
}

function bufferParaHexSha256(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

function extrairNomeArquivoContentDisposition(
  header: string | null,
  fallback: string
): string {
  if (!header) return fallback;
  const utf8Match = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim()).replace(/[/\\]/g, '_');
    } catch {
      return fallback;
    }
  }
  const simpleMatch = /filename="?([^";]+)"?/i.exec(header);
  if (simpleMatch?.[1]) {
    return simpleMatch[1].trim().replace(/[/\\]/g, '_');
  }
  return fallback;
}

function dispararDownloadBlob(blob: Blob, nomeArquivo: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = nomeArquivo;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Baixa o pacote de entrega autenticado (`GET /api/v1/entregas/{job_id}/download`),
 * trata `410 Gone` e verifica `X-Content-SHA256` via `crypto.subtle.digest('SHA-256', buffer)`
 * em modo fail-closed antes de disparar o download ao navegador.
 */
export async function baixarEntregaAutenticadaComSha256Api(params: {
  jobId: string;
  sha256EsperadoFallback?: string | null;
  nomeArquivoSugerido: string;
  signal?: AbortSignal;
}): Promise<{ sha256Calculado: string; tamanhoBytes: number; nomeArquivo: string }> {
  const { response, correlationId } = await executarFetchApi(
    `/api/v1/entregas/${encodeURIComponent(params.jobId)}/download`,
    {
      method: 'GET',
      signal: params.signal,
      timeoutMs: 120_000,
    }
  );

  if (!response.ok) {
    const erroPayload = await lerCorpoErro(response);
    if (response.status === 410) {
      throw new ApiError({
        status: 410,
        codigo: 'RECURSO_EXPIRADO',
        mensagemPtBr:
          extrairTextoDetalhe(erroPayload) ??
          'Pacote de entrega expirado (410 Gone). Gere uma nova solicitação para baixar novamente.',
        correlationId,
        detalhes: erroPayload,
      });
    }
    const apiErr = construirApiError(response.status, correlationId, erroPayload);
    if (response.status === 401) {
      limparSessaoJwt();
      notificarSessaoExpirada(formatarMensagemErroApi(apiErr));
    }
    throw apiErr;
  }

  const buffer = await response.arrayBuffer();
  const digestBuffer = await crypto.subtle.digest('SHA-256', buffer);
  const sha256Calculado = bufferParaHexSha256(digestBuffer).toLowerCase();

  const headerSha = response.headers.get('x-content-sha256')?.trim().toLowerCase();
  const fallbackSha = params.sha256EsperadoFallback?.trim().toLowerCase() || undefined;
  const esperado = headerSha || fallbackSha;

  if (!esperado) {
    throw new ApiError({
      status: 0,
      codigo: 'INTEGRIDADE_SHA256_INVALIDA',
      mensagemPtBr:
        'Download abortado: servidor não retornou o cabeçalho X-Content-SHA256 para validação de integridade.',
      correlationId,
    });
  }

  if (sha256Calculado !== esperado || (headerSha && fallbackSha && headerSha !== fallbackSha)) {
    throw new ApiError({
      status: 0,
      codigo: 'INTEGRIDADE_SHA256_INVALIDA',
      mensagemPtBr:
        'Download abortado: divergência detectada na validação SHA-256 (X-Content-SHA256 não corresponde ao arquivo recebido).',
      correlationId,
      detalhes: { sha256Calculado, headerSha, fallbackSha },
    });
  }

  const nomeArquivo = extrairNomeArquivoContentDisposition(
    response.headers.get('content-disposition'),
    params.nomeArquivoSugerido
  );
  const contentType =
    response.headers.get('content-type') || 'application/octet-stream';
  const blob = new Blob([buffer], { type: contentType });
  dispararDownloadBlob(blob, nomeArquivo);

  return {
    sha256Calculado,
    tamanhoBytes: buffer.byteLength,
    nomeArquivo,
  };
}

// --- Fila COPE ---

export async function listarFilaCopeApi(
  query?: {
    status?: StatusPedido;
    apenas_abertos?: boolean;
    modalidade?: ModalidadePedido;
    prioridade?: PrioridadePedido;
    sistema_codigo?: string;
    possui_cobertura_acervo_oculta?: boolean;
    apenas_concorrentes?: boolean;
    orgao_demandante?: string;
    ordenacao?: OrdenacaoFilaCopeDTO;
    limit?: number;
    offset?: number;
  },
  signal?: AbortSignal
): Promise<ListaFilaCopePaginadaOutDTO> {
  const res = await apiRequestJson<ListaFilaCopePaginadaOutDTO>(
    '/api/v1/fila-cope',
    { query, signal }
  );
  return res.data;
}

export async function obterItemFilaCopeApi(
  pedidoId: string,
  signal?: AbortSignal
): Promise<ItemFilaCopeOutDTO> {
  const res = await apiRequestJson<ItemFilaCopeOutDTO>(
    `/api/v1/fila-cope/${encodeURIComponent(pedidoId)}`,
    { signal }
  );
  return res.data;
}

export async function repriorizarPedidoFilaCopeApi(
  pedidoId: string,
  payload: RepriorizarPedidoInDTO
): Promise<PedidoImageamentoEngenheiroOutDTO> {
  const res = await apiRequestJson<PedidoImageamentoEngenheiroOutDTO>(
    `/api/v1/fila-cope/${encodeURIComponent(pedidoId)}/repriorizar`,
    { method: 'POST', body: payload }
  );
  return res.data;
}

export async function atenderAcervoFilaCopeApi(
  pedidoId: string,
  payload: AtenderAcervoInDTO
): Promise<PedidoImageamentoEngenheiroOutDTO> {
  const res = await apiRequestJson<PedidoImageamentoEngenheiroOutDTO>(
    `/api/v1/fila-cope/${encodeURIComponent(pedidoId)}/atender-acervo`,
    { method: 'POST', body: payload }
  );
  return res.data;
}

export async function aprovarLiberacaoFilaCopeApi(
  pedidoId: string,
  payload: AprovarLiberacaoInDTO = {}
): Promise<PedidoImageamentoEngenheiroOutDTO> {
  const res = await apiRequestJson<PedidoImageamentoEngenheiroOutDTO>(
    `/api/v1/fila-cope/${encodeURIComponent(pedidoId)}/aprovar-liberacao`,
    { method: 'POST', body: payload }
  );
  return res.data;
}

export async function rejeitarPedidoFilaCopeApi(
  pedidoId: string,
  payload: RejeitarPedidoInDTO
): Promise<PedidoImageamentoEngenheiroOutDTO> {
  const res = await apiRequestJson<PedidoImageamentoEngenheiroOutDTO>(
    `/api/v1/fila-cope/${encodeURIComponent(pedidoId)}/rejeitar`,
    { method: 'POST', body: payload }
  );
  return res.data;
}

export async function avancarStatusFilaCopeApi(
  pedidoId: string,
  payload: AvancarStatusInDTO
): Promise<PedidoImageamentoEngenheiroOutDTO> {
  const res = await apiRequestJson<PedidoImageamentoEngenheiroOutDTO>(
    `/api/v1/fila-cope/${encodeURIComponent(pedidoId)}/avancar-status`,
    { method: 'POST', body: payload }
  );
  return res.data;
}

export async function consultarOrdemZona3Api(
  pedidoId: string,
  signal?: AbortSignal
): Promise<StatusOrdemZona3DTO> {
  const res = await apiRequestJson<StatusOrdemZona3DTO>(
    `/api/v1/fila-cope/${encodeURIComponent(pedidoId)}/ordem-zona3`,
    { signal }
  );
  return res.data;
}

export async function concluirIngestaoFilaCopeApi(
  pedidoId: string,
  payload: ConcluirIngestaoInDTO
): Promise<ConcluirIngestaoOutDTO> {
  const res = await apiRequestJson<ConcluirIngestaoOutDTO>(
    `/api/v1/fila-cope/${encodeURIComponent(pedidoId)}/concluir-ingestao`,
    { method: 'POST', body: payload }
  );
  return res.data;
}

// --- Console ADMIN & ETIR ---

export async function listarUsuariosAdminApi(
  query?: {
    perfil?: PerfilUsuario;
    status_conta?: StatusConta;
    busca?: string;
    inativos_higiene?: boolean;
    limit?: number;
    offset?: number;
  },
  signal?: AbortSignal
): Promise<ListaUsuariosAdminOutDTO> {
  const res = await apiRequestJson<ListaUsuariosAdminOutDTO>(
    '/api/v1/admin/usuarios',
    { query, signal }
  );
  return res.data;
}

export async function obterUsuarioAdminApi(
  usuarioId: string,
  signal?: AbortSignal
): Promise<UsuarioAdminOutDTO> {
  const res = await apiRequestJson<UsuarioAdminOutDTO>(
    `/api/v1/admin/usuarios/${encodeURIComponent(usuarioId)}`,
    { signal }
  );
  return res.data;
}

export async function criarUsuarioAdminApi(
  payload: UsuarioAdminCreateInDTO
): Promise<UsuarioAdminOutDTO> {
  const res = await apiRequestJson<UsuarioAdminOutDTO>(
    '/api/v1/admin/usuarios',
    { method: 'POST', body: payload }
  );
  return res.data;
}

export async function atualizarUsuarioAdminApi(
  usuarioId: string,
  payload: UsuarioAdminUpdateInDTO
): Promise<UsuarioAdminOutDTO> {
  const res = await apiRequestJson<UsuarioAdminOutDTO>(
    `/api/v1/admin/usuarios/${encodeURIComponent(usuarioId)}`,
    { method: 'PATCH', body: payload }
  );
  return res.data;
}

export async function removerUsuarioAdminApi(
  usuarioId: string
): Promise<Record<string, unknown>> {
  const res = await apiRequestJson<Record<string, unknown>>(
    `/api/v1/admin/usuarios/${encodeURIComponent(usuarioId)}`,
    { method: 'DELETE' }
  );
  return res.data;
}

export async function alterarStatusUsuarioAdminApi(
  usuarioId: string,
  payload: AlterarStatusContaInDTO
): Promise<UsuarioAdminOutDTO> {
  const res = await apiRequestJson<UsuarioAdminOutDTO>(
    `/api/v1/admin/usuarios/${encodeURIComponent(usuarioId)}/status`,
    { method: 'POST', body: payload }
  );
  return res.data;
}

export async function obterHigieneContasAdminApi(
  signal?: AbortSignal
): Promise<HigieneContasOutDTO> {
  const res = await apiRequestJson<HigieneContasOutDTO>(
    '/api/v1/admin/higiene-contas',
    { signal }
  );
  return res.data;
}

export async function listarSistemasAdminApi(
  signal?: AbortSignal
): Promise<SistemaEspacialAdminOutDTO[]> {
  const res = await apiRequestJson<SistemaEspacialAdminOutDTO[]>(
    '/api/v1/admin/sistemas',
    { signal }
  );
  return res.data;
}

export async function criarSistemaAdminApi(
  payload: SistemaEspacialCreateInDTO
): Promise<SistemaEspacialAdminOutDTO> {
  const res = await apiRequestJson<SistemaEspacialAdminOutDTO>(
    '/api/v1/admin/sistemas',
    { method: 'POST', body: payload }
  );
  return res.data;
}

export async function atualizarSistemaAdminApi(
  sistemaId: string,
  payload: SistemaEspacialUpdateInDTO
): Promise<SistemaEspacialAdminOutDTO> {
  const res = await apiRequestJson<SistemaEspacialAdminOutDTO>(
    `/api/v1/admin/sistemas/${encodeURIComponent(sistemaId)}`,
    { method: 'PATCH', body: payload }
  );
  return res.data;
}

export async function removerSistemaAdminApi(
  sistemaId: string,
  inativarSeVinculado = false
): Promise<RemocaoSistemaOutDTO> {
  const res = await apiRequestJson<RemocaoSistemaOutDTO>(
    `/api/v1/admin/sistemas/${encodeURIComponent(sistemaId)}`,
    {
      method: 'DELETE',
      query: { inativar_se_vinculado: inativarSeVinculado },
    }
  );
  return res.data;
}

export async function reclassificarCenaAdminApi(
  cenaId: string,
  payload: ReclassificarCenaInDTO
): Promise<ReclassificarCenaOutDTO> {
  const res = await apiRequestJson<ReclassificarCenaOutDTO>(
    `/api/v1/admin/cenas/${encodeURIComponent(cenaId)}/reclassificar`,
    { method: 'POST', body: payload }
  );
  return res.data;
}

export async function listarLogsAdminApi(
  query?: {
    usuario_id?: string;
    acao?: string;
    recurso_tipo?: string;
    recurso_id?: string;
    decisao?: DecisaoAuditoriaApi;
    correlation_id?: string;
    inicio_utc?: string;
    fim_utc?: string;
    limit?: number;
    offset?: number;
  },
  signal?: AbortSignal
): Promise<ListaLogsAuditoriaOutDTO> {
  const res = await apiRequestJson<ListaLogsAuditoriaOutDTO>(
    '/api/v1/admin/logs',
    { query, signal }
  );
  return res.data;
}

export async function exportarLogsAdminApi(
  formato: 'json' | 'csv',
  query?: {
    usuario_id?: string;
    acao?: string;
    recurso_tipo?: string;
    recurso_id?: string;
    decisao?: DecisaoAuditoriaApi;
    correlation_id?: string;
    inicio_utc?: string;
    fim_utc?: string;
    limit?: number;
  }
): Promise<{ blob: Blob; nomeArquivo: string }> {
  const { blob, headers } = await apiRequestBlob('/api/v1/admin/logs/exportar', {
    query: { formato, ...query },
    timeoutMs: 60_000,
  });
  const nomeArquivo = extrairNomeArquivoContentDisposition(
    headers.get('content-disposition'),
    `logs-auditoria-cope.${formato}`
  );
  return { blob, nomeArquivo };
}

export async function listarAlertasAdminApi(
  query?: {
    severidade?: SeveridadeAlertaApi;
    status?: StatusAlertaApi;
    categoria_etir?: string;
    usuario_id?: string;
    limit?: number;
    offset?: number;
  },
  signal?: AbortSignal
): Promise<ListaAlertasSegurancaOutDTO> {
  const res = await apiRequestJson<ListaAlertasSegurancaOutDTO>(
    '/api/v1/admin/alertas',
    { query, signal }
  );
  return res.data;
}

export async function atualizarStatusAlertaAdminApi(
  alertaId: string,
  payload: AtualizarStatusAlertaInDTO
): Promise<AlertaSegurancaOutDTO> {
  const res = await apiRequestJson<AlertaSegurancaOutDTO>(
    `/api/v1/admin/alertas/${encodeURIComponent(alertaId)}`,
    { method: 'PATCH', body: payload }
  );
  return res.data;
}

export async function exportarPacoteEtirAdminApi(
  alertaId: string
): Promise<Record<string, unknown>> {
  const res = await apiRequestJson<Record<string, unknown>>(
    `/api/v1/admin/alertas/${encodeURIComponent(alertaId)}/pacote-etir`
  );
  return res.data;
}

export async function obterHealthDetalhadoAdminApi(
  signal?: AbortSignal
): Promise<HealthDetalhadoAdminOutDTO> {
  const res = await apiRequestJson<HealthDetalhadoAdminOutDTO>(
    '/api/v1/admin/health-detalhado',
    { signal }
  );
  return res.data;
}
