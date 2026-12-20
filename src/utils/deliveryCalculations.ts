import type {
  BBox,
  CenaSTAC,
  LogAuditoria,
  ModalEntrega,
  RegistroEntrega,
} from '../types/models';
import { bboxesIntersectam } from './spatial';

export const JANELA_PICO_EXTRACAO_MS = 2 * 60 * 1000;
export const LIMITE_ENTREGAS_PICO = 3;

export const LABEL_MODAL_ENTREGA: Record<ModalEntrega, string> = {
  DOWNLOAD_COMPLETO: 'Download Completo (GeoTIFF/COG)',
  CLIP_AND_SHIP: 'Clip & Ship (Recorte por AOI)',
  FTP: 'Transferência Assíncrona (FTP/SFTP)',
};

export interface EstimativaRecorte {
  bboxEfetivo: BBox;
  tamanhoOriginalMb: number;
  tamanhoRecorteMb: number;
  economiaMb: number;
  reducaoPct: number;
  proporcaoAreaPct: number;
}

export interface AvaliacaoPicoExtracao {
  dispararAlerta: boolean;
  totalRecentes: number;
  volumeTotalMb: number;
  logIdsRelacionados: string[];
}

export function formatarVolumeMbGb(tamanhoMb: number): string {
  const gb = tamanhoMb / 1024;
  if (tamanhoMb >= 1024) {
    return `${gb.toFixed(2)} GB (${tamanhoMb.toFixed(1)} MB)`;
  }
  return `${tamanhoMb.toFixed(1)} MB (${gb.toFixed(2)} GB)`;
}

export function calcularIntersecaoBBox(a: BBox, b: BBox): BBox | null {
  if (!bboxesIntersectam(a, b)) return null;

  const minLon = Math.max(a[0], b[0]);
  const minLat = Math.max(a[1], b[1]);
  const maxLon = Math.min(a[2], b[2]);
  const maxLat = Math.min(a[3], b[3]);

  if (maxLon - minLon <= 0.001 || maxLat - minLat <= 0.001) {
    return null;
  }

  return [
    Number(minLon.toFixed(4)),
    Number(minLat.toFixed(4)),
    Number(maxLon.toFixed(4)),
    Number(maxLat.toFixed(4)),
  ];
}

export function gerarSubRetanguloPorPercentualArea(
  cenaBbox: BBox,
  percentualArea: number
): BBox {
  const pctLimitado = Math.max(10, Math.min(100, percentualArea));
  const fatorLinear = Math.sqrt(pctLimitado / 100);

  const centroLon = (cenaBbox[0] + cenaBbox[2]) / 2;
  const centroLat = (cenaBbox[1] + cenaBbox[3]) / 2;
  const meiaLargura = ((cenaBbox[2] - cenaBbox[0]) * fatorLinear) / 2;
  const meiaAltura = ((cenaBbox[3] - cenaBbox[1]) * fatorLinear) / 2;

  return [
    Number((centroLon - meiaLargura).toFixed(4)),
    Number((centroLat - meiaAltura).toFixed(4)),
    Number((centroLon + meiaLargura).toFixed(4)),
    Number((centroLat + meiaAltura).toFixed(4)),
  ];
}

function areaBBox(bbox: BBox): number {
  return Math.max(0, bbox[2] - bbox[0]) * Math.max(0, bbox[3] - bbox[1]);
}

export function calcularEstimativaRecorte(
  cena: CenaSTAC,
  bboxRecorte: BBox
): EstimativaRecorte {
  const bboxEfetivo = calcularIntersecaoBBox(cena.bbox, bboxRecorte) ?? cena.bbox;
  const areaCena = areaBBox(cena.bbox);
  const areaRecorte = areaBBox(bboxEfetivo);

  const proporcaoBruta = areaCena > 0 ? areaRecorte / areaCena : 1;
  const proporcaoArea = Math.max(0.02, Math.min(1, proporcaoBruta));

  const tamanhoRecorteMb = Number(
    Math.min(
      cena.tamanho_mb,
      Math.max(1.2, cena.tamanho_mb * proporcaoArea + 0.8)
    ).toFixed(1)
  );
  const economiaMb = Number(Math.max(0, cena.tamanho_mb - tamanhoRecorteMb).toFixed(1));
  const reducaoPct =
    cena.tamanho_mb > 0
      ? Math.max(0, Math.round((1 - tamanhoRecorteMb / cena.tamanho_mb) * 100))
      : 0;

  return {
    bboxEfetivo,
    tamanhoOriginalMb: cena.tamanho_mb,
    tamanhoRecorteMb,
    economiaMb,
    reducaoPct,
    proporcaoAreaPct: Math.round(proporcaoArea * 100),
  };
}

export function avaliarPicoExtracaoUsuario(
  entregas: readonly RegistroEntrega[],
  logs: readonly LogAuditoria[],
  usuarioId: string,
  agoraMs: number = Date.now()
): AvaliacaoPicoExtracao {
  const limiteInferior = agoraMs - JANELA_PICO_EXTRACAO_MS;

  const entregasRecentes = entregas.filter((entrega) => {
    if (entrega.usuario_id !== usuarioId) return false;
    const ts = Date.parse(entrega.timestamp);
    return Number.isFinite(ts) && ts >= limiteInferior;
  });

  const logsRecentes = logs.filter((log) => {
    if (log.usuario_id !== usuarioId) return false;
    if (log.recurso_tipo !== 'ENTREGA' || log.resultado !== 'SUCESSO') return false;
    const ts = Date.parse(log.timestamp);
    return Number.isFinite(ts) && ts >= limiteInferior;
  });

  const volumeTotalMb = Number(
    entregasRecentes.reduce((acc, item) => acc + item.tamanho_mb, 0).toFixed(1)
  );

  return {
    dispararAlerta: entregasRecentes.length >= LIMITE_ENTREGAS_PICO,
    totalRecentes: entregasRecentes.length,
    volumeTotalMb,
    logIdsRelacionados: logsRecentes.map((l) => l.id),
  };
}
