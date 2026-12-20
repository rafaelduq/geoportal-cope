import type { Polygon } from 'geojson';
import { obterModoExibicaoCena } from '../security/permissions';
import type {
  BBox,
  CenaSTAC,
  ClassificacaoCena,
  PedidoImageamento,
  PrioridadePedido,
  SistemaEspacial,
  TipoSensor,
  Usuario,
} from '../types/models';
import { converterGeometriaParaFeatureCollection } from './antiduplicidade';
import { aoiIntersectaCena } from './spatial';

/**
 * Peso numérico usado para ordenar demandas concorrentes e comparar severidade.
 */
export const PESO_PRIORIDADE_PEDIDO: Record<PrioridadePedido, number> = {
  CRITICA: 4,
  ALTA: 3,
  MEDIA: 2,
  BAIXA: 1,
};

const STATUS_PENDENTES_FILA_COPE = new Set<PedidoImageamento['status']>([
  'SOLICITADO',
  'TRIAGEM',
  'AGUARDANDO_LIBERACAO',
]);

const STATUS_ABERTOS_CONCORRENCIA = new Set<PedidoImageamento['status']>([
  'SOLICITADO',
  'TRIAGEM',
  'APROVADO',
  'EM_COLETA',
]);

const STATUS_FINALIZADOS = new Set<PedidoImageamento['status']>([
  'ENTREGUE',
  'ATENDIDO_ACERVO',
  'REJEITADO',
]);

export function pedidoEstaFinalizado(pedido: Pick<PedidoImageamento, 'status'>): boolean {
  return STATUS_FINALIZADOS.has(pedido.status);
}

/**
 * Contabiliza pedidos pendentes de triagem/aprovação na Fila COPE
 * (`SOLICITADO`, `TRIAGEM` e `AGUARDANDO_LIBERACAO` — equivalentes a `STAPI: pending`).
 */
export function contarPedidosPendentesFilaCope(
  pedidos: readonly PedidoImageamento[]
): number {
  let total = 0;
  for (const pedido of pedidos) {
    if (STATUS_PENDENTES_FILA_COPE.has(pedido.status)) {
      total += 1;
    }
  }
  return total;
}

export interface CenaSobrepostaInfo {
  cena: CenaSTAC;
  dentroDaJanela: boolean;
  mesmoSensor: boolean;
  ocultaAoSolicitante: boolean;
  ehReferenciaDireta: boolean;
}

export interface AnaliseSobreposicaoInternaCope {
  cenasSobrepostas: CenaSobrepostaInfo[];
  cenasRestritasOcultasAoSolicitante: CenaSTAC[];
  ehAntiduplicidadeSilenciosa: boolean;
  temSobreposicaoAcervo: boolean;
}

function dataIsoDentroJanela(dataIso: string, inicioIso: string, fimIso: string): boolean {
  const data = dataIso.slice(0, 10);
  const inicio = inicioIso.slice(0, 10);
  const fim = fimIso.slice(0, 10);
  if (inicio && data < inicio) return false;
  if (fim && data > fim) return false;
  return true;
}

/**
 * Cruza a AOI do pedido com TODO o acervo (incluindo cenas RESTRITA) para apoio interno do COPE.
 * Permite identificar claramente casos de antiduplicidade silenciosa sem violar a visão do solicitante.
 */
export function analisarSobreposicaoInternaCope(params: {
  pedido: PedidoImageamento;
  solicitante?: Usuario;
  cenas: readonly CenaSTAC[];
}): AnaliseSobreposicaoInternaCope {
  const { pedido, solicitante, cenas } = params;
  const fcAoi = converterGeometriaParaFeatureCollection(pedido.aoi_geojson, pedido.codigo);

  const encontradas = new Map<string, CenaSobrepostaInfo>();

  for (const cena of cenas) {
    const ehReferenciaDireta = pedido.cena_referencia_id === cena.id;
    const intersecta = aoiIntersectaCena(fcAoi, pedido.bbox, cena);

    if (!intersecta && !ehReferenciaDireta) {
      continue;
    }

    const ocultaAoSolicitante =
      !solicitante || obterModoExibicaoCena(solicitante, cena) === 'OCULTO';

    encontradas.set(cena.id, {
      cena,
      dentroDaJanela: dataIsoDentroJanela(
        cena.data_aquisicao,
        pedido.janela_inicio,
        pedido.janela_fim
      ),
      mesmoSensor: cena.tipo_sensor === pedido.tipo_sensor,
      ocultaAoSolicitante,
      ehReferenciaDireta,
    });
  }

  const cenasSobrepostas = Array.from(encontradas.values()).sort((a, b) => {
    if (a.ehReferenciaDireta !== b.ehReferenciaDireta) {
      return a.ehReferenciaDireta ? -1 : 1;
    }
    if (a.dentroDaJanela !== b.dentroDaJanela) {
      return a.dentroDaJanela ? -1 : 1;
    }
    if (a.mesmoSensor !== b.mesmoSensor) {
      return a.mesmoSensor ? -1 : 1;
    }
    return Date.parse(b.cena.data_aquisicao) - Date.parse(a.cena.data_aquisicao);
  });

  const cenasRestritasOcultasAoSolicitante = cenasSobrepostas
    .filter((item) => item.cena.classificacao === 'RESTRITA' && item.ocultaAoSolicitante)
    .map((item) => item.cena);

  const cenaReferencia = pedido.cena_referencia_id
    ? cenas.find((c) => c.id === pedido.cena_referencia_id)
    : undefined;

  const ehAntiduplicidadeSilenciosa =
    pedido.modalidade === 'NOVA_COLETA' &&
    solicitante?.escopo_descoberta_restrita === 'SILENCIOSO' &&
    (cenasRestritasOcultasAoSolicitante.length > 0 ||
      (pedido.duplicidade_detectada && cenaReferencia?.classificacao === 'RESTRITA'));

  const temSobreposicaoAcervo =
    cenasSobrepostas.length > 0 || pedido.duplicidade_detectada;

  return {
    cenasSobrepostas,
    cenasRestritasOcultasAoSolicitante,
    ehAntiduplicidadeSilenciosa,
    temSobreposicaoAcervo,
  };
}

export interface ConflitoDemandaConcorrente {
  pedidoId: string;
  codigosConcorrentes: string[];
  temPrioridadeIgualOuSuperior: boolean;
  resumo: string;
}

function janelasSeSobrepoem(a: PedidoImageamento, b: PedidoImageamento): boolean {
  const aIni = Date.parse(a.janela_inicio);
  const aFim = Date.parse(a.janela_fim);
  const bIni = Date.parse(b.janela_inicio);
  const bFim = Date.parse(b.janela_fim);

  if (
    !Number.isFinite(aIni) ||
    !Number.isFinite(aFim) ||
    !Number.isFinite(bIni) ||
    !Number.isFinite(bFim)
  ) {
    return a.janela_inicio.slice(0, 10) <= b.janela_fim.slice(0, 10) &&
      b.janela_inicio.slice(0, 10) <= a.janela_fim.slice(0, 10);
  }

  return aIni <= bFim && bIni <= aFim;
}

/**
 * Mapeia disputas entre pedidos abertos que compartilham o mesmo sistema espacial
 * (ou mesma tecnologia quando não há sistema fixo) em janelas temporais sobrepostas.
 */
export function mapearConflitosConcorrentes(
  pedidos: readonly PedidoImageamento[]
): Map<string, ConflitoDemandaConcorrente> {
  const resultado = new Map<string, ConflitoDemandaConcorrente>();
  const abertos = pedidos.filter((p) => STATUS_ABERTOS_CONCORRENCIA.has(p.status));

  for (const alvo of abertos) {
    const concorrentes: PedidoImageamento[] = [];

    for (const outro of abertos) {
      if (outro.id === alvo.id) continue;
      if (!janelasSeSobrepoem(alvo, outro)) continue;

      const mesmoSistema =
        Boolean(alvo.sistema_preferencial_id) &&
        Boolean(outro.sistema_preferencial_id) &&
        alvo.sistema_preferencial_id === outro.sistema_preferencial_id;

      const disputaMesmoRecurso =
        mesmoSistema ||
        ((!alvo.sistema_preferencial_id || !outro.sistema_preferencial_id) &&
          alvo.tipo_sensor === outro.tipo_sensor) ||
        alvo.tipo_sensor === outro.tipo_sensor;

      if (disputaMesmoRecurso) {
        concorrentes.push(outro);
      }
    }

    if (concorrentes.length === 0) continue;

    const pesoAlvo = PESO_PRIORIDADE_PEDIDO[alvo.prioridade];
    const temPrioridadeIgualOuSuperior = concorrentes.some(
      (c) => PESO_PRIORIDADE_PEDIDO[c.prioridade] >= pesoAlvo
    );
    const codigosConcorrentes = concorrentes.map((c) => c.codigo).sort();

    resultado.set(alvo.id, {
      pedidoId: alvo.id,
      codigosConcorrentes,
      temPrioridadeIgualOuSuperior,
      resumo: `Disputa de janela e sensor (${alvo.tipo_sensor}) com ${codigosConcorrentes.join(', ')}.`,
    });
  }

  return resultado;
}

export interface MeteorologiaSimulada {
  regiaoClimatica: string;
  nebulosidadePrevistaPct: number;
  condicaoResumo: string;
}

/**
 * Simulação meteorológica determinística por macro-região geográfica da AOI (sem API externa).
 */
export function simularMeteorologiaPorBBox(bbox: BBox): MeteorologiaSimulada {
  const lonCentro = (bbox[0] + bbox[2]) / 2;
  const latCentro = (bbox[1] + bbox[3]) / 2;

  if (latCentro > -8 && lonCentro < -46) {
    return {
      regiaoClimatica: 'Norte / Amazônia',
      nebulosidadePrevistaPct: 78,
      condicaoResumo: 'Convecção equatorial intensa e cobertura persistente de nuvens.',
    };
  }

  if (lonCentro > -49 && latCentro < -19) {
    return {
      regiaoClimatica: 'Faixa Costeira Sudeste / Sul',
      nebulosidadePrevistaPct: 52,
      condicaoResumo: 'Umidade marítima moderada com passagens frontais ocasionais.',
    };
  }

  if (latCentro >= -15 && lonCentro >= -44) {
    return {
      regiaoClimatica: 'Semiárido / Nordeste Interior',
      nebulosidadePrevistaPct: 15,
      condicaoResumo: 'Céu predominantemente limpo e boa janela óptica.',
    };
  }

  return {
    regiaoClimatica: 'Centro-Oeste / Interior',
    nebulosidadePrevistaPct: 34,
    condicaoResumo: 'Nebulosidade sazonal moderada com janelas alternadas.',
  };
}

export type NaturezaMissaoId =
  | 'EMERGENCIA_HIDRICA_CLIMA'
  | 'INFRAESTRUTURA_VHR'
  | 'AMBIENTAL_MULTIESPECTRAL'
  | 'MONITORAMENTO_TATICO';

export interface NaturezaMissaoInfo {
  id: NaturezaMissaoId;
  label: string;
  descricao: string;
}

export function inferirNaturezaMissao(pedido: PedidoImageamento): NaturezaMissaoInfo {
  const texto = `${pedido.titulo} ${pedido.descricao}`
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (
    /(alagamento|cheia|fluvial|inundacao|encosta|chuva|desastre|nuvens|radar)/.test(
      texto
    )
  ) {
    return {
      id: 'EMERGENCIA_HIDRICA_CLIMA',
      label: 'Emergência Hídrica / Todo-Tempo',
      descricao: 'Prioriza penetração em nuvens e resposta contínua (vantagem para SAR).',
    };
  }

  if (
    /(portuario|urbano|infraestrutura|critico|detalhamento|portuaria|vhr|submetric|obra)/.test(
      texto
    )
  ) {
    return {
      id: 'INFRAESTRUTURA_VHR',
      label: 'Infraestrutura / Alta Resolução (VHR)',
      descricao: 'Favorece resolução espacial submétrica (vantagem para Comercial VHR).',
    };
  }

  if (
    /(agricola|vegetacao|multiespectral|mosaico|desmatamento|bacia|ambiental|multitemporal)/.test(
      texto
    )
  ) {
    return {
      id: 'AMBIENTAL_MULTIESPECTRAL',
      label: 'Monitoramento Ambiental / Multiespectral',
      descricao: 'Equilibra cobertura espectral e custo-benefício (vantagem para Óptico).',
    };
  }

  return {
    id: 'MONITORAMENTO_TATICO',
    label: 'Monitoramento Tático Geral',
    descricao: 'Decisão guiada por urgência, nebulosidade e fila orbital ativa.',
  };
}

export type StatusAdequacaoSensor =
  | 'RECOMENDADO'
  | 'VIAVEL'
  | 'RESTRICAO_METEOROLOGICA'
  | 'INDISPONIVEL';

export interface AvaliacaoSensorDecisao {
  tipoSensor: TipoSensor;
  sistemasAtivos: SistemaEspacial[];
  cargaOrbitalAtiva: number;
  pontuacao: number;
  status: StatusAdequacaoSensor;
  sistemaSugerido?: SistemaEspacial;
  parecer: string;
}

export interface ResultadoApoioDecisaoSensor {
  sensorRecomendado: TipoSensor;
  sistemaRecomendado?: SistemaEspacial;
  meteorologia: MeteorologiaSimulada;
  nebulosidadeEfetivaPct: number;
  naturezaMissao: NaturezaMissaoInfo;
  parecerConsolidado: string;
  avaliacoesPorSensor: AvaliacaoSensorDecisao[];
}

function calcularCargaPorSistema(
  todosPedidos: readonly PedidoImageamento[],
  pedidoAtualId: string
): Map<string, number> {
  const carga = new Map<string, number>();
  for (const p of todosPedidos) {
    if (p.id === pedidoAtualId) continue;
    if (p.status !== 'APROVADO' && p.status !== 'EM_COLETA') continue;
    if (p.sistema_preferencial_id) {
      carga.set(p.sistema_preferencial_id, (carga.get(p.sistema_preferencial_id) ?? 0) + 1);
    }
  }
  return carga;
}

function contarCargaPorTipoSensor(
  todosPedidos: readonly PedidoImageamento[],
  pedidoAtualId: string,
  tipoSensor: TipoSensor
): number {
  let total = 0;
  for (const p of todosPedidos) {
    if (p.id === pedidoAtualId) continue;
    if (p.status !== 'APROVADO' && p.status !== 'EM_COLETA') continue;
    if (p.tipo_sensor === tipoSensor) total += 1;
  }
  return total;
}

/**
 * Painel de apoio à decisão para encaminhamento entre SAR, Óptico e Comercial,
 * ponderando natureza da missão, urgência operacional, disponibilidade/fila dos
 * sistemas espaciais ativos e condições meteorológicas simuladas.
 */
export function avaliarEncaminhamentoSensor(params: {
  pedido: PedidoImageamento;
  sistemas: readonly SistemaEspacial[];
  todosPedidos: readonly PedidoImageamento[];
  nebulosidadeOverridePct?: number;
}): ResultadoApoioDecisaoSensor {
  const { pedido, sistemas, todosPedidos, nebulosidadeOverridePct } = params;
  const meteorologia = simularMeteorologiaPorBBox(pedido.bbox);
  const nebulosidadeEfetivaPct = Math.max(
    0,
    Math.min(100, Math.round(nebulosidadeOverridePct ?? meteorologia.nebulosidadePrevistaPct))
  );
  const naturezaMissao = inferirNaturezaMissao(pedido);
  const limiteNuvens = pedido.max_nuvens_pct ?? 25;
  const cargaSistema = calcularCargaPorSistema(todosPedidos, pedido.id);

  const diasRestantesJanela = Math.ceil(
    (Date.parse(pedido.janela_fim) - Date.now()) / (24 * 60 * 60 * 1000)
  );
  const prazoCurto = Number.isFinite(diasRestantesJanela) && diasRestantesJanela <= 5;
  const altaUrgencia =
    pedido.prioridade === 'CRITICA' || pedido.prioridade === 'ALTA' || prazoCurto;

  const tipos: TipoSensor[] = ['SAR', 'OPTICO', 'COMERCIAL'];

  const avaliacoesBase: AvaliacaoSensorDecisao[] = tipos.map((tipo) => {
    const sistemasAtivos = sistemas.filter((s) => s.ativo && s.tipo_sensor === tipo);
    if (sistemasAtivos.length === 0) {
      return {
        tipoSensor: tipo,
        sistemasAtivos: [],
        cargaOrbitalAtiva: 0,
        pontuacao: -100,
        status: 'INDISPONIVEL',
        parecer: 'Nenhum sistema espacial ativo cadastrado para esta tecnologia.',
      };
    }

    const ordenadosPorCarga = [...sistemasAtivos].sort((a, b) => {
      const ca = cargaSistema.get(a.id) ?? 0;
      const cb = cargaSistema.get(b.id) ?? 0;
      if (ca !== cb) return ca - cb;
      return a.resolucao_m - b.resolucao_m;
    });
    const sistemaSugerido = ordenadosPorCarga[0];
    const cargaOrbitalAtiva = contarCargaPorTipoSensor(todosPedidos, pedido.id, tipo);

    let pontuacao = 50;
    const razoes: string[] = [];
    let restricaoMeteorologica = false;

    if (tipo === 'SAR') {
      if (nebulosidadeEfetivaPct >= 45) {
        pontuacao += 38;
        razoes.push(`Operação todo-tempo supera ${nebulosidadeEfetivaPct}% de nebulosidade prevista.`);
      } else if (nebulosidadeEfetivaPct > limiteNuvens) {
        pontuacao += 22;
        razoes.push(`Nebulosidade (${nebulosidadeEfetivaPct}%) acima do limite óptico (${limiteNuvens}%).`);
      } else {
        pontuacao += 10;
        razoes.push('Confiabilidade elevada independente da cobertura de nuvens.');
      }

      if (naturezaMissao.id === 'EMERGENCIA_HIDRICA_CLIMA') {
        pontuacao += 26;
        razoes.push('Ideal para monitoramento hídrico/alagamentos sob chuva.');
      }
      if (altaUrgencia) {
        pontuacao += 12;
      }
    } else if (tipo === 'OPTICO') {
      if (nebulosidadeEfetivaPct <= limiteNuvens) {
        pontuacao += 28;
        razoes.push(`Janela meteorológica favorável (${nebulosidadeEfetivaPct}% ≤ ${limiteNuvens}%).`);
      } else if (nebulosidadeEfetivaPct <= 45) {
        pontuacao += 4;
        razoes.push(`Risco moderado de nuvens (${nebulosidadeEfetivaPct}%).`);
      } else {
        pontuacao -= 30;
        restricaoMeteorologica = true;
        razoes.push(`Alta nebulosidade (${nebulosidadeEfetivaPct}%) compromete cena óptica.`);
      }

      if (naturezaMissao.id === 'AMBIENTAL_MULTIESPECTRAL') {
        pontuacao += 28;
        razoes.push('Excelente assinatura multiespectral e baixo custo operacional.');
      }
      if (pedido.prioridade === 'BAIXA' || pedido.prioridade === 'MEDIA') {
        pontuacao += 10;
      }
    } else {
      // COMERCIAL
      if (nebulosidadeEfetivaPct <= limiteNuvens) {
        pontuacao += 16;
        razoes.push('Boa visibilidade para coleta comercial VHR.');
      } else if (nebulosidadeEfetivaPct > 50) {
        pontuacao -= 22;
        restricaoMeteorologica = true;
        razoes.push(`Risco de nuvens (${nebulosidadeEfetivaPct}%) eleva custo de retask comercial.`);
      }

      if (naturezaMissao.id === 'INFRAESTRUTURA_VHR') {
        pontuacao += 36;
        razoes.push('Resolução submétrica adequada para infraestrutura crítica.');
      }
      if (altaUrgencia) {
        pontuacao += 20;
        razoes.push('Fornecedor comercial oferece maior agilidade de revisita.');
      } else {
        pontuacao -= 6;
      }
    }

    // Penalidade leve por carga orbital concorrente
    pontuacao -= cargaOrbitalAtiva * 5;
    if (cargaOrbitalAtiva === 0) {
      razoes.push(`Sistema ${sistemaSugerido.sigla} livre na fila orbital.`);
    } else {
      razoes.push(`${cargaOrbitalAtiva} ordem(ns) ativa(s) disputando ${tipo}.`);
    }

    // Pequena afinidade com a preferência original do solicitante
    if (pedido.tipo_sensor === tipo) {
      pontuacao += 5;
    }

    const status: StatusAdequacaoSensor = restricaoMeteorologica
      ? 'RESTRICAO_METEOROLOGICA'
      : 'VIAVEL';

    return {
      tipoSensor: tipo,
      sistemasAtivos,
      cargaOrbitalAtiva,
      pontuacao,
      status,
      sistemaSugerido,
      parecer: razoes.join(' '),
    };
  });

  const disponiveis = avaliacoesBase.filter((a) => a.status !== 'INDISPONIVEL');
  disponiveis.sort((a, b) => b.pontuacao - a.pontuacao);

  const vencedor = disponiveis[0] ?? avaliacoesBase[0];
  const avaliacoesPorSensor = avaliacoesBase.map((item) =>
    item.tipoSensor === vencedor.tipoSensor && item.status !== 'INDISPONIVEL'
      ? { ...item, status: 'RECOMENDADO' as const }
      : item
  );

  const parecerConsolidado =
    vencedor.status === 'INDISPONIVEL'
      ? 'Não há sistemas espaciais ativos disponíveis para encaminhamento.'
      : `Recomendação: ${vencedor.tipoSensor}${
          vencedor.sistemaSugerido ? ` (${vencedor.sistemaSugerido.sigla})` : ''
        } — ${vencedor.parecer}`;

  return {
    sensorRecomendado: vencedor.tipoSensor,
    sistemaRecomendado: vencedor.sistemaSugerido,
    meteorologia,
    nebulosidadeEfetivaPct,
    naturezaMissao,
    parecerConsolidado,
    avaliacoesPorSensor,
  };
}

/**
 * Gera um hash `sha256:<64 hex>` determinístico e 100% síncrono para simulação de integridade.
 */
export function gerarSha256MockDeterministico(semente: string): string {
  const blocos: string[] = [];

  for (let round = 0; round < 8; round += 1) {
    let h = (2166136261 ^ (round * 2654435761)) >>> 0;
    const texto = `${round}:${semente}:${round * 31}`;
    for (let i = 0; i < texto.length; i += 1) {
      h ^= texto.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    // Mistura adicional tipo avalanche
    h ^= h >>> 16;
    h = Math.imul(h, 2246822507) >>> 0;
    h ^= h >>> 13;
    h = Math.imul(h, 3266489909) >>> 0;
    h ^= h >>> 16;
    blocos.push((h >>> 0).toString(16).padStart(8, '0'));
  }

  return `sha256:${blocos.join('')}`;
}

function prefixoSensorStac(tipo: TipoSensor): string {
  switch (tipo) {
    case 'SAR':
      return 'SAR';
    case 'OPTICO':
      return 'OPT';
    case 'COMERCIAL':
      return 'COM';
  }
}

export function sugerirStacIdIngestao(
  sistema: SistemaEspacial,
  cenasExistentes: readonly CenaSTAC[]
): string {
  const prefixo = prefixoSensorStac(sistema.tipo_sensor);
  const ano = new Date().getUTCFullYear();
  let seq = cenasExistentes.length + 1;
  let candidato = '';

  do {
    candidato = `${prefixo}_COPE_${ano}_${String(seq).padStart(3, '0')}`;
    seq += 1;
  } while (
    cenasExistentes.some(
      (c) => c.stac_id.toUpperCase() === candidato.toUpperCase()
    )
  );

  return candidato;
}

export function estimarTamanhoCenaMb(bbox: BBox, resolucaoM: number): number {
  const areaGraus = Math.max(0.05, (bbox[2] - bbox[0]) * (bbox[3] - bbox[1]));
  const fatorResolucao = Math.max(0.6, Math.min(2.8, 3.0 / Math.max(0.5, resolucaoM)));
  const bruto = Math.round((210 + areaGraus * 165 * fatorResolucao) * 10) / 10;
  return Math.max(140, Math.min(980, bruto));
}

function criarPoligonoFechadoDeBBox(bbox: BBox): Polygon {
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

function extrairCorPreview(tipoSensor: TipoSensor, classificacao: ClassificacaoCena): string {
  if (classificacao === 'RESTRITA') {
    return tipoSensor === 'SAR' ? '#dc2626' : '#b45309';
  }
  switch (tipoSensor) {
    case 'SAR':
      return '#0d9488';
    case 'OPTICO':
      return '#2563eb';
    case 'COMERCIAL':
      return '#7c3aed';
  }
}

export function gerarIdCenaDeterministico(cenasExistentes: readonly CenaSTAC[]): string {
  let seq = cenasExistentes.length + 1;
  let id = '';
  do {
    id = `cena-${String(seq).padStart(3, '0')}`;
    seq += 1;
  } while (cenasExistentes.some((c) => c.id === id));
  return id;
}

export function construirCenaIngeridaSimulada(params: {
  id: string;
  pedido: PedidoImageamento;
  sistema: SistemaEspacial;
  stacId: string;
  titulo: string;
  regiaoLabel: string;
  classificacao: ClassificacaoCena;
  nuvensPct: number | null;
  tamanhoMb: number;
  dataAquisicaoIso?: string;
}): CenaSTAC {
  const dataAquisicao = params.dataAquisicaoIso ?? new Date().toISOString();
  const stacIdLimpo = params.stacId.trim().toUpperCase();
  const collection = `${params.sistema.sigla
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')}-ingestao`;

  const footprint: Polygon =
    params.pedido.aoi_geojson.type === 'Polygon'
      ? params.pedido.aoi_geojson
      : criarPoligonoFechadoDeBBox(params.pedido.bbox);

  const nuvensNormalizadas =
    params.sistema.tipo_sensor === 'SAR'
      ? null
      : Math.max(0, Math.min(100, Math.round(params.nuvensPct ?? 0)));

  const sha256Mock = gerarSha256MockDeterministico(
    `${stacIdLimpo}|${params.pedido.codigo}|${params.sistema.id}|${params.pedido.bbox.join(',')}|${params.tamanhoMb}`
  );

  return {
    id: params.id,
    type: 'Feature',
    stac_version: '1.0.0',
    stac_id: stacIdLimpo,
    collection,
    sistema_id: params.sistema.id,
    tipo_sensor: params.sistema.tipo_sensor,
    classificacao: params.classificacao,
    titulo: params.titulo.trim(),
    regiao_label: params.regiaoLabel.trim(),
    data_aquisicao: dataAquisicao,
    nuvens_pct: nuvensNormalizadas,
    resolucao_m: params.sistema.resolucao_m,
    bbox: params.pedido.bbox,
    footprint_geojson: footprint,
    preview_cor: extrairCorPreview(params.sistema.tipo_sensor, params.classificacao),
    tamanho_mb: Number(params.tamanhoMb.toFixed(1)),
    sha256_mock: sha256Mock,
    properties: {
      datetime: dataAquisicao,
      title: params.titulo.trim(),
      ...(nuvensNormalizadas !== null ? { 'eo:cloud_cover': nuvensNormalizadas } : {}),
      gsd: params.sistema.resolucao_m,
      'cope:classificacao': params.classificacao,
      'cope:sistema_id': params.sistema.id,
      'cope:tipo_sensor': params.sistema.tipo_sensor,
      'cope:regiao': params.regiaoLabel.trim(),
    },
    assets: {
      visual: {
        href: `local-mock://acervo/${collection}/${stacIdLimpo}.tif`,
        title: `Produto ingerido ${stacIdLimpo}`,
        type: 'image/tiff; application=geotiff; profile=cloud-optimized',
        roles: ['visual', 'data'],
        'file:checksum': sha256Mock,
        'file:size': Math.round(params.tamanhoMb * 1024 * 1024),
      },
    },
  };
}
