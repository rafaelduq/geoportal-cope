import type { Feature, FeatureCollection, Geometry, Position } from 'geojson';
import type { BBox } from '../types/models';

export type FormatoGeo = 'GEOJSON' | 'KML';

export type CodigoErroSanitizacao =
  | 'EXTENSAO_INVALIDA'
  | 'TAMANHO_EXCEDIDO'
  | 'CONTEUDO_VAZIO'
  | 'CONTEUDO_MALICIOSO'
  | 'JSON_INVALIDO'
  | 'XML_INVALIDO'
  | 'GEOMETRIA_INVALIDA'
  | 'COORDENADA_FORA_LIMITES'
  | 'POLIGONO_ABERTO'
  | 'COMPLEXIDADE_EXCEDIDA'
  | 'CHAVE_PROTOTIPO_BLOQUEADA'
  | 'ERRO_LEITURA';

export type ResultadoSanitizacao =
  | {
      ok: true;
      formato: FormatoGeo;
      nomeArquivo: string;
      tamanhoBytes: number;
      featureCollection: FeatureCollection;
      bbox: BBox;
      totalGeometrias: number;
      totalVertices: number;
    }
  | {
      ok: false;
      codigoErro: CodigoErroSanitizacao;
      motivo: string;
      detalhesSeguranca?: string;
      nomeArquivo: string;
      tamanhoBytes: number;
      suspeitaMaliciosa: boolean;
    };

const MAX_BYTES_PADRAO_MB = 5;
const MAX_VERTICES = 25_000;
const MAX_PROFUNDIDADE_JSON = 24;
const CHAVES_PROTOTIPO_PROIBIDAS = new Set(['__proto__', 'constructor', 'prototype']);

const TIPOS_GEOMETRIA_VALIDOS = new Set([
  'Point',
  'MultiPoint',
  'LineString',
  'MultiLineString',
  'Polygon',
  'MultiPolygon',
  'GeometryCollection',
]);

interface RegraAmeaca {
  nome: string;
  regex: RegExp;
}

const REGRAS_AMEACAS: readonly RegraAmeaca[] = [
  { nome: 'Tag <script>', regex: /<\s*script\b/i },
  { nome: 'Tag <iframe>', regex: /<\s*iframe\b/i },
  { nome: 'Tag <object>', regex: /<\s*object\b/i },
  { nome: 'Tag <embed>', regex: /<\s*embed\b/i },
  { nome: 'Tag <svg> embutida', regex: /<\s*svg\b/i },
  { nome: 'Handler de evento inline (ex.: onload/onerror)', regex: /\bon[a-z]+\s*=/i },
  { nome: 'Esquema javascript:', regex: /javascript\s*:/i },
  { nome: 'Esquema vbscript:', regex: /vbscript\s*:/i },
  { nome: 'URI data:text/html', regex: /data\s*:\s*text\/html/i },
  { nome: 'Declaração <!DOCTYPE> (risco XXE)', regex: /<!\s*doctype\b/i },
  { nome: 'Declaração <!ENTITY> (risco XXE)', regex: /<!\s*entity\b/i },
];

export function obterLimiteUploadBytes(): number {
  const raw = import.meta.env.VITE_MAX_GEO_UPLOAD_MB;
  const parsed = raw ? Number(raw) : MAX_BYTES_PADRAO_MB;
  const mb = Number.isFinite(parsed) && parsed > 0 && parsed <= 25 ? parsed : MAX_BYTES_PADRAO_MB;
  return Math.floor(mb * 1024 * 1024);
}

/**
 * Decodifica entidades HTML básicas e sequências percent-encoded para dificultar
 * evasão simples de filtros de XSS (ex.: `%3Cscript%3E` ou `&#x3c;script&#x3e;`).
 */
function normalizarParaDeteccao(texto: string): string {
  const semEntidades = texto
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 0x110000
        ? String.fromCodePoint(code)
        : '';
    })
    .replace(/&#(\d+);?/g, (_, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000
        ? String.fromCodePoint(code)
        : '';
    })
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'");

  try {
    return `${texto}\n${semEntidades}\n${decodeURIComponent(texto.replace(/\+/g, ' '))}`;
  } catch {
    return `${texto}\n${semEntidades}`;
  }
}

function detectarAmeacaConteudo(texto: string): string | null {
  const amostras = normalizarParaDeteccao(texto);
  for (const regra of REGRAS_AMEACAS) {
    if (regra.regex.test(amostras)) {
      return regra.nome;
    }
  }
  return null;
}

function detectarExtensao(nomeArquivo: string): FormatoGeo | null {
  const limpo = nomeArquivo.trim().toLowerCase();
  if (limpo.endsWith('.geojson')) return 'GEOJSON';
  if (limpo.endsWith('.kml')) return 'KML';
  return null;
}

function possuiChavePrototipo(valor: unknown, profundidade = 0): boolean {
  if (profundidade > MAX_PROFUNDIDADE_JSON) return false;
  if (valor === null || typeof valor !== 'object') return false;

  if (Array.isArray(valor)) {
    return valor.some((item) => possuiChavePrototipo(item, profundidade + 1));
  }

  for (const chave of Object.keys(valor as Record<string, unknown>)) {
    if (CHAVES_PROTOTIPO_PROIBIDAS.has(chave)) return true;
    const filho = (valor as Record<string, unknown>)[chave];
    if (possuiChavePrototipo(filho, profundidade + 1)) return true;
  }
  return false;
}

function excedeProfundidade(valor: unknown, profundidade = 0): boolean {
  if (profundidade > MAX_PROFUNDIDADE_JSON) return true;
  if (valor === null || typeof valor !== 'object') return false;

  if (Array.isArray(valor)) {
    return valor.some((item) => excedeProfundidade(item, profundidade + 1));
  }
  return Object.values(valor as Record<string, unknown>).some((v) =>
    excedeProfundidade(v, profundidade + 1)
  );
}

interface ContadorBBox {
  minLon: number;
  minLat: number;
  maxLon: number;
  maxLat: number;
  vertices: number;
  geometrias: number;
}

function criarContador(): ContadorBBox {
  return {
    minLon: Number.POSITIVE_INFINITY,
    minLat: Number.POSITIVE_INFINITY,
    maxLon: Number.NEGATIVE_INFINITY,
    maxLat: Number.NEGATIVE_INFINITY,
    vertices: 0,
    geometrias: 0,
  };
}

function validarPosicao(pos: unknown, contador: ContadorBBox): string | null {
  if (!Array.isArray(pos) || pos.length < 2) {
    return 'Coordenada inválida: esperado par [longitude, latitude].';
  }
  const lon = pos[0];
  const lat = pos[1];

  if (typeof lon !== 'number' || typeof lat !== 'number' || !Number.isFinite(lon) || !Number.isFinite(lat)) {
    return 'Coordenada inválida: longitude e latitude devem ser números finitos.';
  }
  if (lon < -180 || lon > 180) {
    return `Longitude fora do intervalo válido (-180 a 180): ${lon}.`;
  }
  if (lat < -90 || lat > 90) {
    return `Latitude fora do intervalo válido (-90 a 90): ${lat}.`;
  }

  contador.vertices += 1;
  if (contador.vertices > MAX_VERTICES) {
    return `Complexidade excedida: máximo de ${MAX_VERTICES} vértices permitido.`;
  }

  if (lon < contador.minLon) contador.minLon = lon;
  if (lat < contador.minLat) contador.minLat = lat;
  if (lon > contador.maxLon) contador.maxLon = lon;
  if (lat > contador.maxLat) contador.maxLat = lat;

  return null;
}

function codigoErroParaMensagemCoordenada(msg: string): CodigoErroSanitizacao {
  if (msg.startsWith('Complexidade excedida')) return 'COMPLEXIDADE_EXCEDIDA';
  if (msg.includes('fora do intervalo')) return 'COORDENADA_FORA_LIMITES';
  return 'GEOMETRIA_INVALIDA';
}

function validarAnelPoligono(anel: unknown, contador: ContadorBBox): {
  erro?: string;
  codigo?: CodigoErroSanitizacao;
} {
  if (!Array.isArray(anel) || anel.length < 4) {
    return {
      erro: 'Anel de polígono inválido: mínimo de 4 posições (com fechamento).',
      codigo: 'POLIGONO_ABERTO',
    };
  }
  for (const pos of anel) {
    const err = validarPosicao(pos, contador);
    if (err) return { erro: err, codigo: codigoErroParaMensagemCoordenada(err) };
  }
  const primeiro = anel[0] as Position;
  const ultimo = anel[anel.length - 1] as Position;
  if (primeiro[0] !== ultimo[0] || primeiro[1] !== ultimo[1]) {
    return {
      erro: 'Polígono inválido: o último ponto deve coincidir com o primeiro (anel fechado).',
      codigo: 'POLIGONO_ABERTO',
    };
  }
  return {};
}

function validarGeometria(
  geometria: unknown,
  contador: ContadorBBox
): { erro?: string; codigo?: CodigoErroSanitizacao } {
  if (!geometria || typeof geometria !== 'object') {
    return { erro: 'Geometria ausente ou inválida.', codigo: 'GEOMETRIA_INVALIDA' };
  }
  const geo = geometria as Record<string, unknown>;
  const tipo = geo.type;
  if (typeof tipo !== 'string' || !TIPOS_GEOMETRIA_VALIDOS.has(tipo)) {
    return {
      erro: `Tipo de geometria GeoJSON não suportado: ${String(tipo)}.`,
      codigo: 'GEOMETRIA_INVALIDA',
    };
  }

  contador.geometrias += 1;

  if (tipo === 'GeometryCollection') {
    if (!Array.isArray(geo.geometries) || geo.geometries.length === 0) {
      return { erro: 'GeometryCollection vazia ou inválida.', codigo: 'GEOMETRIA_INVALIDA' };
    }
    for (const sub of geo.geometries) {
      const res = validarGeometria(sub, contador);
      if (res.erro) return res;
    }
    return {};
  }

  const coords = geo.coordinates;
  if (!Array.isArray(coords)) {
    return { erro: `Coordenadas ausentes em geometria ${tipo}.`, codigo: 'GEOMETRIA_INVALIDA' };
  }

  switch (tipo) {
    case 'Point': {
      const err = validarPosicao(coords, contador);
      return err ? { erro: err, codigo: codigoErroParaMensagemCoordenada(err) } : {};
    }
    case 'MultiPoint':
    case 'LineString': {
      if (tipo === 'LineString' && coords.length < 2) {
        return { erro: 'LineString deve ter ao menos 2 posições.', codigo: 'GEOMETRIA_INVALIDA' };
      }
      for (const pos of coords) {
        const err = validarPosicao(pos, contador);
        if (err) return { erro: err, codigo: codigoErroParaMensagemCoordenada(err) };
      }
      return {};
    }
    case 'MultiLineString': {
      for (const linha of coords) {
        if (!Array.isArray(linha) || linha.length < 2) {
          return { erro: 'Linha inválida em MultiLineString.', codigo: 'GEOMETRIA_INVALIDA' };
        }
        for (const pos of linha) {
          const err = validarPosicao(pos, contador);
          if (err) return { erro: err, codigo: codigoErroParaMensagemCoordenada(err) };
        }
      }
      return {};
    }
    case 'Polygon': {
      if (coords.length === 0) {
        return { erro: 'Polígono sem anéis definidos.', codigo: 'GEOMETRIA_INVALIDA' };
      }
      for (const anel of coords) {
        const res = validarAnelPoligono(anel, contador);
        if (res.erro) return res;
      }
      return {};
    }
    case 'MultiPolygon': {
      if (coords.length === 0) {
        return { erro: 'MultiPolygon vazio.', codigo: 'GEOMETRIA_INVALIDA' };
      }
      for (const poligono of coords) {
        if (!Array.isArray(poligono) || poligono.length === 0) {
          return { erro: 'Polígono inválido em MultiPolygon.', codigo: 'GEOMETRIA_INVALIDA' };
        }
        for (const anel of poligono) {
          const res = validarAnelPoligono(anel, contador);
          if (res.erro) return res;
        }
      }
      return {};
    }
    default:
      return { erro: 'Tipo de geometria não reconhecido.', codigo: 'GEOMETRIA_INVALIDA' };
  }
}

/** Mantém apenas propriedades primitivas seguras para evitar XSS via popup. */
function sanitizarPropriedades(props: unknown): Record<string, string | number | boolean | null> {
  const limpo: Record<string, string | number | boolean | null> = {};
  if (!props || typeof props !== 'object' || Array.isArray(props)) return limpo;

  for (const [chave, valor] of Object.entries(props as Record<string, unknown>)) {
    if (CHAVES_PROTOTIPO_PROIBIDAS.has(chave)) continue;
    if (typeof valor === 'string') {
      limpo[chave] = valor.replace(/[<>]/g, '').slice(0, 200);
    } else if (typeof valor === 'number' && Number.isFinite(valor)) {
      limpo[chave] = valor;
    } else if (typeof valor === 'boolean' || valor === null) {
      limpo[chave] = valor;
    }
  }
  return limpo;
}

function sanitizarGeoJSON(
  conteudo: string,
  nomeArquivo: string,
  tamanhoBytes: number
): ResultadoSanitizacao {
  let parsed: unknown;
  try {
    parsed = JSON.parse(conteudo);
  } catch {
    return {
      ok: false,
      codigoErro: 'JSON_INVALIDO',
      motivo: 'O arquivo .geojson não contém JSON válido.',
      nomeArquivo,
      tamanhoBytes,
      suspeitaMaliciosa: false,
    };
  }

  if (possuiChavePrototipo(parsed)) {
    return {
      ok: false,
      codigoErro: 'CHAVE_PROTOTIPO_BLOQUEADA',
      motivo: 'Upload bloqueado: chave reservada potencialmente maliciosa detectada (__proto__/constructor/prototype).',
      detalhesSeguranca: 'Tentativa de prototype pollution em JSON.',
      nomeArquivo,
      tamanhoBytes,
      suspeitaMaliciosa: true,
    };
  }

  if (excedeProfundidade(parsed)) {
    return {
      ok: false,
      codigoErro: 'COMPLEXIDADE_EXCEDIDA',
      motivo: 'Estrutura JSON excessivamente aninhada.',
      nomeArquivo,
      tamanhoBytes,
      suspeitaMaliciosa: false,
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      ok: false,
      codigoErro: 'GEOMETRIA_INVALIDA',
      motivo: 'O GeoJSON deve ser um objeto FeatureCollection, Feature ou Geometria válida.',
      nomeArquivo,
      tamanhoBytes,
      suspeitaMaliciosa: false,
    };
  }

  const obj = parsed as Record<string, unknown>;
  const contador = criarContador();
  const featuresLimpas: Feature[] = [];

  if (obj.type === 'FeatureCollection') {
    if (!Array.isArray(obj.features) || obj.features.length === 0) {
      return {
        ok: false,
        codigoErro: 'GEOMETRIA_INVALIDA',
        motivo: 'FeatureCollection sem feições válidas.',
        nomeArquivo,
        tamanhoBytes,
        suspeitaMaliciosa: false,
      };
    }
    for (const item of obj.features) {
      if (!item || typeof item !== 'object') {
        return {
          ok: false,
          codigoErro: 'GEOMETRIA_INVALIDA',
          motivo: 'Feição inválida dentro da FeatureCollection.',
          nomeArquivo,
          tamanhoBytes,
          suspeitaMaliciosa: false,
        };
      }
      const f = item as Record<string, unknown>;
      const validacao = validarGeometria(f.geometry, contador);
      if (validacao.erro) {
        return {
          ok: false,
          codigoErro: validacao.codigo ?? 'GEOMETRIA_INVALIDA',
          motivo: validacao.erro,
          nomeArquivo,
          tamanhoBytes,
          suspeitaMaliciosa: false,
        };
      }
      featuresLimpas.push({
        type: 'Feature',
        properties: sanitizarPropriedades(f.properties),
        geometry: f.geometry as Geometry,
      });
    }
  } else if (obj.type === 'Feature') {
    const validacao = validarGeometria(obj.geometry, contador);
    if (validacao.erro) {
      return {
        ok: false,
        codigoErro: validacao.codigo ?? 'GEOMETRIA_INVALIDA',
        motivo: validacao.erro,
        nomeArquivo,
        tamanhoBytes,
        suspeitaMaliciosa: false,
      };
    }
    featuresLimpas.push({
      type: 'Feature',
      properties: sanitizarPropriedades(obj.properties),
      geometry: obj.geometry as Geometry,
    });
  } else {
    const validacao = validarGeometria(obj, contador);
    if (validacao.erro) {
      return {
        ok: false,
        codigoErro: validacao.codigo ?? 'GEOMETRIA_INVALIDA',
        motivo: validacao.erro,
        nomeArquivo,
        tamanhoBytes,
        suspeitaMaliciosa: false,
      };
    }
    featuresLimpas.push({
      type: 'Feature',
      properties: {},
      geometry: obj as unknown as Geometry,
    });
  }

  return {
    ok: true,
    formato: 'GEOJSON',
    nomeArquivo,
    tamanhoBytes,
    featureCollection: {
      type: 'FeatureCollection',
      features: featuresLimpas,
    },
    bbox: [contador.minLon, contador.minLat, contador.maxLon, contador.maxLat],
    totalGeometrias: contador.geometrias,
    totalVertices: contador.vertices,
  };
}

function parsearCoordenadasKml(textoCoords: string): Position[] | null {
  const tokens = textoCoords
    .trim()
    .split(/\s+/)
    .filter((t) => t.length > 0);
  if (tokens.length === 0) return null;

  const posicoes: Position[] = [];
  for (const token of tokens) {
    const partes = token.split(',');
    if (partes.length < 2) return null;
    const lon = Number(partes[0]);
    const lat = Number(partes[1]);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null;
    posicoes.push([lon, lat]);
  }
  return posicoes;
}

function sanitizarKML(
  conteudo: string,
  nomeArquivo: string,
  tamanhoBytes: number
): ResultadoSanitizacao {
  if (typeof DOMParser === 'undefined') {
    return {
      ok: false,
      codigoErro: 'ERRO_LEITURA',
      motivo: 'DOMParser indisponível neste ambiente para validar XML/KML.',
      nomeArquivo,
      tamanhoBytes,
      suspeitaMaliciosa: false,
    };
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(conteudo, 'application/xml');

  if (doc.getElementsByTagName('parsererror').length > 0) {
    return {
      ok: false,
      codigoErro: 'XML_INVALIDO',
      motivo: 'O arquivo .kml não contém XML válido.',
      nomeArquivo,
      tamanhoBytes,
      suspeitaMaliciosa: false,
    };
  }

  const raiz = doc.documentElement;
  if (!raiz || raiz.localName.toLowerCase() !== 'kml') {
    return {
      ok: false,
      codigoErro: 'XML_INVALIDO',
      motivo: 'Elemento raiz <kml> não encontrado no arquivo.',
      nomeArquivo,
      tamanhoBytes,
      suspeitaMaliciosa: false,
    };
  }

  // Varredura defensiva de atributos inline (ex.: onload/onerror) no DOM parseado
  const todosElementos = doc.getElementsByTagName('*');
  for (let i = 0; i < todosElementos.length; i += 1) {
    const el = todosElementos[i];
    const nomeTag = el.localName.toLowerCase();
    if (nomeTag === 'script' || nomeTag === 'iframe' || nomeTag === 'object' || nomeTag === 'embed') {
      return {
        ok: false,
        codigoErro: 'CONTEUDO_MALICIOSO',
        motivo: `Upload bloqueado: tag proibida <${nomeTag}> detectada no KML.`,
        detalhesSeguranca: `Tag XML bloqueada: ${nomeTag}`,
        nomeArquivo,
        tamanhoBytes,
        suspeitaMaliciosa: true,
      };
    }
    for (let j = 0; j < el.attributes.length; j += 1) {
      const attr = el.attributes[j];
      if (/^on[a-z]+$/i.test(attr.name) || /javascript\s*:/i.test(attr.value)) {
        return {
          ok: false,
          codigoErro: 'CONTEUDO_MALICIOSO',
          motivo: `Upload bloqueado: atributo potencialmente malicioso (${attr.name}) no KML.`,
          detalhesSeguranca: `Atributo bloqueado: ${attr.name}`,
          nomeArquivo,
          tamanhoBytes,
          suspeitaMaliciosa: true,
        };
      }
    }
  }

  const contador = criarContador();
  const features: Feature[] = [];

  const polygons = doc.getElementsByTagName('Polygon');
  for (let i = 0; i < polygons.length; i += 1) {
    const coordsNode = polygons[i].getElementsByTagName('coordinates')[0];
    if (!coordsNode?.textContent) continue;
    const posicoes = parsearCoordenadasKml(coordsNode.textContent);
    if (!posicoes) {
      return {
        ok: false,
        codigoErro: 'GEOMETRIA_INVALIDA',
        motivo: 'Coordenadas inválidas encontradas em <Polygon> do KML.',
        nomeArquivo,
        tamanhoBytes,
        suspeitaMaliciosa: false,
      };
    }
    const geometria: Geometry = { type: 'Polygon', coordinates: [posicoes] };
    const validacao = validarGeometria(geometria, contador);
    if (validacao.erro) {
      return {
        ok: false,
        codigoErro: validacao.codigo ?? 'GEOMETRIA_INVALIDA',
        motivo: validacao.erro,
        nomeArquivo,
        tamanhoBytes,
        suspeitaMaliciosa: false,
      };
    }
    features.push({
      type: 'Feature',
      properties: { origem: 'KML', indice: i + 1 },
      geometry: geometria,
    });
  }

  const lines = doc.getElementsByTagName('LineString');
  for (let i = 0; i < lines.length; i += 1) {
    const coordsNode = lines[i].getElementsByTagName('coordinates')[0];
    if (!coordsNode?.textContent) continue;
    const posicoes = parsearCoordenadasKml(coordsNode.textContent);
    if (!posicoes) {
      return {
        ok: false,
        codigoErro: 'GEOMETRIA_INVALIDA',
        motivo: 'Coordenadas inválidas encontradas em <LineString> do KML.',
        nomeArquivo,
        tamanhoBytes,
        suspeitaMaliciosa: false,
      };
    }
    const geometria: Geometry = { type: 'LineString', coordinates: posicoes };
    const validacao = validarGeometria(geometria, contador);
    if (validacao.erro) {
      return {
        ok: false,
        codigoErro: validacao.codigo ?? 'GEOMETRIA_INVALIDA',
        motivo: validacao.erro,
        nomeArquivo,
        tamanhoBytes,
        suspeitaMaliciosa: false,
      };
    }
    features.push({
      type: 'Feature',
      properties: { origem: 'KML', indice: i + 1 },
      geometry: geometria,
    });
  }

  const points = doc.getElementsByTagName('Point');
  for (let i = 0; i < points.length; i += 1) {
    const coordsNode = points[i].getElementsByTagName('coordinates')[0];
    if (!coordsNode?.textContent) continue;
    const posicoes = parsearCoordenadasKml(coordsNode.textContent);
    if (!posicoes || posicoes.length === 0) {
      return {
        ok: false,
        codigoErro: 'GEOMETRIA_INVALIDA',
        motivo: 'Coordenadas inválidas encontradas em <Point> do KML.',
        nomeArquivo,
        tamanhoBytes,
        suspeitaMaliciosa: false,
      };
    }
    const geometria: Geometry = { type: 'Point', coordinates: posicoes[0] };
    const validacao = validarGeometria(geometria, contador);
    if (validacao.erro) {
      return {
        ok: false,
        codigoErro: validacao.codigo ?? 'GEOMETRIA_INVALIDA',
        motivo: validacao.erro,
        nomeArquivo,
        tamanhoBytes,
        suspeitaMaliciosa: false,
      };
    }
    features.push({
      type: 'Feature',
      properties: { origem: 'KML', indice: i + 1 },
      geometry: geometria,
    });
  }

  if (features.length === 0) {
    return {
      ok: false,
      codigoErro: 'GEOMETRIA_INVALIDA',
      motivo: 'Nenhuma geometria suportada (Polygon, LineString ou Point) encontrada no KML.',
      nomeArquivo,
      tamanhoBytes,
      suspeitaMaliciosa: false,
    };
  }

  return {
    ok: true,
    formato: 'KML',
    nomeArquivo,
    tamanhoBytes,
    featureCollection: {
      type: 'FeatureCollection',
      features,
    },
    bbox: [contador.minLon, contador.minLat, contador.maxLon, contador.maxLat],
    totalGeometrias: contador.geometrias,
    totalVertices: contador.vertices,
  };
}

/**
 * Valida e sanitiza o conteúdo textual de um upload `.geojson` ou `.kml`.
 * Em caso de falha, o chamador deve bloquear a renderização no mapa,
 * avisar o usuário e registrar o evento na auditoria.
 */
export function sanitizarConteudoGeo(
  conteudo: string,
  nomeArquivo: string,
  tamanhoBytes: number
): ResultadoSanitizacao {
  const formato = detectarExtensao(nomeArquivo);
  if (!formato) {
    return {
      ok: false,
      codigoErro: 'EXTENSAO_INVALIDA',
      motivo: 'Extensão não permitida. Envie apenas arquivos .geojson ou .kml.',
      nomeArquivo,
      tamanhoBytes,
      suspeitaMaliciosa: false,
    };
  }

  const limiteBytes = obterLimiteUploadBytes();
  if (tamanhoBytes > limiteBytes) {
    const limiteMb = (limiteBytes / (1024 * 1024)).toFixed(0);
    return {
      ok: false,
      codigoErro: 'TAMANHO_EXCEDIDO',
      motivo: `Arquivo excede o limite máximo permitido de ${limiteMb} MB.`,
      nomeArquivo,
      tamanhoBytes,
      suspeitaMaliciosa: false,
    };
  }

  if (!conteudo || conteudo.trim().length === 0) {
    return {
      ok: false,
      codigoErro: 'CONTEUDO_VAZIO',
      motivo: 'O arquivo enviado está vazio.',
      nomeArquivo,
      tamanhoBytes,
      suspeitaMaliciosa: false,
    };
  }

  const ameaca = detectarAmeacaConteudo(conteudo);
  if (ameaca) {
    return {
      ok: false,
      codigoErro: 'CONTEUDO_MALICIOSO',
      motivo: `Upload bloqueado por segurança: padrão proibido detectado (${ameaca}).`,
      detalhesSeguranca: ameaca,
      nomeArquivo,
      tamanhoBytes,
      suspeitaMaliciosa: true,
    };
  }

  return formato === 'GEOJSON'
    ? sanitizarGeoJSON(conteudo, nomeArquivo, tamanhoBytes)
    : sanitizarKML(conteudo, nomeArquivo, tamanhoBytes);
}

/** Atalho assíncrono para validar diretamente um objeto `File` vindo de `<input type="file">`. */
export async function sanitizarArquivoGeo(arquivo: File): Promise<ResultadoSanitizacao> {
  const formato = detectarExtensao(arquivo.name);
  if (!formato) {
    return {
      ok: false,
      codigoErro: 'EXTENSAO_INVALIDA',
      motivo: 'Extensão não permitida. Envie apenas arquivos .geojson ou .kml.',
      nomeArquivo: arquivo.name,
      tamanhoBytes: arquivo.size,
      suspeitaMaliciosa: false,
    };
  }

  const limiteBytes = obterLimiteUploadBytes();
  if (arquivo.size > limiteBytes) {
    const limiteMb = (limiteBytes / (1024 * 1024)).toFixed(0);
    return {
      ok: false,
      codigoErro: 'TAMANHO_EXCEDIDO',
      motivo: `Arquivo excede o limite máximo permitido de ${limiteMb} MB.`,
      nomeArquivo: arquivo.name,
      tamanhoBytes: arquivo.size,
      suspeitaMaliciosa: false,
    };
  }

  try {
    const texto = await arquivo.text();
    return sanitizarConteudoGeo(texto, arquivo.name, arquivo.size);
  } catch {
    return {
      ok: false,
      codigoErro: 'ERRO_LEITURA',
      motivo: 'Não foi possível ler o arquivo selecionado.',
      nomeArquivo: arquivo.name,
      tamanhoBytes: arquivo.size,
      suspeitaMaliciosa: false,
    };
  }
}
