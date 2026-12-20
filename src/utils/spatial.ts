import type { FeatureCollection, Geometry, Position } from 'geojson';
import type { BBox, CenaSTAC } from '../types/models';

/** Verifica se dois retângulos [minLon, minLat, maxLon, maxLat] se sobrepõem. */
export function bboxesIntersectam(a: BBox, b: BBox): boolean {
  return !(a[2] < b[0] || a[0] > b[2] || a[3] < b[1] || a[1] > b[3]);
}

/** Constrói uma FeatureCollection GeoJSON contendo um polígono fechado para o BBox. */
export function criarFeatureCollectionDeBBox(bbox: BBox): FeatureCollection {
  const [minLon, minLat, maxLon, maxLat] = bbox;
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { origem: 'BBOX_DESENHADO' },
        geometry: {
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
        },
      },
    ],
  };
}

/**
 * Arredonda o BBox para fora em grade de 0,5° para exibir apenas um envelope
 * regional aproximado (Alerta Sombra) sem vazar o footprint exato de cenas RESTRITA.
 */
export function criarEnvelopeSombraAproximado(bbox: BBox): BBox {
  let minLon = Math.max(-180, Math.floor(bbox[0] * 2) / 2);
  let minLat = Math.max(-90, Math.floor(bbox[1] * 2) / 2);
  let maxLon = Math.min(180, Math.ceil(bbox[2] * 2) / 2);
  let maxLat = Math.min(90, Math.ceil(bbox[3] * 2) / 2);

  if (maxLon - minLon < 0.5) {
    if (maxLon + 0.5 <= 180) {
      maxLon += 0.5;
    } else {
      minLon = Math.max(-180, minLon - 0.5);
    }
  }
  if (maxLat - minLat < 0.5) {
    if (maxLat + 0.5 <= 90) {
      maxLat += 0.5;
    } else {
      minLat = Math.max(-90, minLat - 0.5);
    }
  }

  return [minLon, minLat, maxLon, maxLat];
}

function pontoDentroBBox(pos: Position, bbox: BBox): boolean {
  const lon = pos[0];
  const lat = pos[1];
  return lon >= bbox[0] && lon <= bbox[2] && lat >= bbox[1] && lat <= bbox[3];
}

function orientacao(p: Position, q: Position, r: Position): number {
  const val = (q[1] - p[1]) * (r[0] - q[0]) - (q[0] - p[0]) * (r[1] - q[1]);
  if (Math.abs(val) < 1e-12) return 0;
  return val > 0 ? 1 : 2;
}

function noSegmento(p: Position, q: Position, r: Position): boolean {
  return (
    q[0] <= Math.max(p[0], r[0]) + 1e-12 &&
    q[0] >= Math.min(p[0], r[0]) - 1e-12 &&
    q[1] <= Math.max(p[1], r[1]) + 1e-12 &&
    q[1] >= Math.min(p[1], r[1]) - 1e-12
  );
}

function segmentosIntersectam(p1: Position, q1: Position, p2: Position, q2: Position): boolean {
  const o1 = orientacao(p1, q1, p2);
  const o2 = orientacao(p1, q1, q2);
  const o3 = orientacao(p2, q2, p1);
  const o4 = orientacao(p2, q2, q1);

  if (o1 !== o2 && o3 !== o4) return true;
  if (o1 === 0 && noSegmento(p1, p2, q1)) return true;
  if (o2 === 0 && noSegmento(p1, q2, q1)) return true;
  if (o3 === 0 && noSegmento(p2, p1, q2)) return true;
  if (o4 === 0 && noSegmento(p2, q1, q2)) return true;
  return false;
}

function segmentoIntersectaBBox(a: Position, b: Position, bbox: BBox): boolean {
  if (pontoDentroBBox(a, bbox) || pontoDentroBBox(b, bbox)) {
    return true;
  }

  const [minLon, minLat, maxLon, maxLat] = bbox;
  const sw: Position = [minLon, minLat];
  const se: Position = [maxLon, minLat];
  const ne: Position = [maxLon, maxLat];
  const nw: Position = [minLon, maxLat];

  return (
    segmentosIntersectam(a, b, sw, se) ||
    segmentosIntersectam(a, b, se, ne) ||
    segmentosIntersectam(a, b, ne, nw) ||
    segmentosIntersectam(a, b, nw, sw)
  );
}

function linhaIntersectaBBox(coords: Position[], bbox: BBox): boolean {
  if (coords.length === 0) return false;
  if (coords.length === 1) return pontoDentroBBox(coords[0], bbox);

  for (let i = 0; i < coords.length - 1; i += 1) {
    if (segmentoIntersectaBBox(coords[i], coords[i + 1], bbox)) {
      return true;
    }
  }
  return false;
}

function pontoNoAnel(ponto: Position, anel: Position[]): boolean {
  const x = ponto[0];
  const y = ponto[1];
  let dentro = false;

  for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
    const xi = anel[i][0];
    const yi = anel[i][1];
    const xj = anel[j][0];
    const yj = anel[j][1];

    const cruzaY = yi > y !== yj > y;
    if (cruzaY) {
      const xIntersecao = ((xj - xi) * (y - yi)) / (yj - yi) + xi;
      if (x < xIntersecao) {
        dentro = !dentro;
      }
    }
  }

  return dentro;
}

function poligonoIntersectaBBox(rings: Position[][], bbox: BBox): boolean {
  const exterior = rings[0];
  if (!exterior || exterior.length < 3) return false;

  for (const pos of exterior) {
    if (pontoDentroBBox(pos, bbox)) return true;
  }

  for (let i = 0; i < exterior.length - 1; i += 1) {
    if (segmentoIntersectaBBox(exterior[i], exterior[i + 1], bbox)) {
      return true;
    }
  }

  const [minLon, minLat, maxLon, maxLat] = bbox;
  const cantos: Position[] = [
    [minLon, minLat],
    [maxLon, minLat],
    [maxLon, maxLat],
    [minLon, maxLat],
  ];

  return cantos.some((canto) => pontoNoAnel(canto, exterior));
}

function geometriaIntersectaBBox(geometria: Geometry, bbox: BBox): boolean {
  switch (geometria.type) {
    case 'Point':
      return pontoDentroBBox(geometria.coordinates, bbox);
    case 'MultiPoint':
      return geometria.coordinates.some((pos) => pontoDentroBBox(pos, bbox));
    case 'LineString':
      return linhaIntersectaBBox(geometria.coordinates, bbox);
    case 'MultiLineString':
      return geometria.coordinates.some((linha) => linhaIntersectaBBox(linha, bbox));
    case 'Polygon':
      return poligonoIntersectaBBox(geometria.coordinates, bbox);
    case 'MultiPolygon':
      return geometria.coordinates.some((poli) => poligonoIntersectaBBox(poli, bbox));
    case 'GeometryCollection':
      return geometria.geometries.some((sub) => geometriaIntersectaBBox(sub, bbox));
  }
}

/** Verifica se a AOI (BBox desenhado ou GeoJSON/KML sanitizado) intersecta a cena STAC. */
export function aoiIntersectaCena(
  aoi: FeatureCollection,
  aoiBbox: BBox,
  cena: CenaSTAC
): boolean {
  if (!bboxesIntersectam(aoiBbox, cena.bbox)) {
    return false;
  }

  return aoi.features.some(
    (feature) => feature.geometry && geometriaIntersectaBBox(feature.geometry, cena.bbox)
  );
}

/** Retorna o retângulo envolvente (união) de uma lista de BBoxes. */
export function unirBBoxes(bboxes: readonly BBox[]): BBox | null {
  if (bboxes.length === 0) return null;

  let minLon = Number.POSITIVE_INFINITY;
  let minLat = Number.POSITIVE_INFINITY;
  let maxLon = Number.NEGATIVE_INFINITY;
  let maxLat = Number.NEGATIVE_INFINITY;

  for (const b of bboxes) {
    if (b[0] < minLon) minLon = b[0];
    if (b[1] < minLat) minLat = b[1];
    if (b[2] > maxLon) maxLon = b[2];
    if (b[3] > maxLat) maxLat = b[3];
  }

  return [minLon, minLat, maxLon, maxLat];
}

/** Formata um BBox em pt-BR para exibição técnica compacta. */
export function formatarBBox(bbox: BBox): string {
  return `[${bbox[0].toFixed(2)}, ${bbox[1].toFixed(2)}, ${bbox[2].toFixed(2)}, ${bbox[3].toFixed(2)}]`;
}
