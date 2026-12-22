import L from 'leaflet';
import type { BBox } from '../types/models';
import {
  gerarCorrelationId,
  obterApiBaseUrl,
} from './apiClient';
import {
  limparSessaoJwt,
  notificarSessaoExpirada,
  obterTokenSessao,
  registrarLimpezaSessao,
} from './authSession';

const PIXEL_TRANSPARENTE_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

interface EntradaTileAtivo {
  controller: AbortController;
  objectUrl?: string;
}

export interface OpcoesAuthenticatedCogTileLayer {
  cenaId: string;
  bbox: BBox;
  pane?: string;
  zIndex?: number;
  opacity?: number;
  maxZoom?: number;
  minZoom?: number;
  bidx?: string;
  rescale?: string;
  onAuthError?: (mensagem: string) => void;
}

let ultimoAviso403Ms = 0;
const THROTTLE_AVISO_403_MS = 5000;

function bboxParaBoundsLeaflet(bbox: BBox): L.LatLngBoundsExpression {
  return [
    [bbox[1], bbox[0]],
    [bbox[3], bbox[2]],
  ];
}

function montarUrlTileCog(
  cenaId: string,
  coords: L.Coords,
  bidx?: string,
  rescale?: string
): string {
  const url = new URL(
    `${obterApiBaseUrl()}/api/v1/tiles/${encodeURIComponent(cenaId)}/${coords.z}/${coords.x}/${coords.y}.png`
  );
  if (bidx) url.searchParams.set('bidx', bidx);
  if (rescale) url.searchParams.set('rescale', rescale);
  return url.toString();
}

/**
 * Camada Leaflet customizada baseada em `L.GridLayer` para renderizar tiles COG
 * do TiTiler via proxy autenticado (`Authorization: Bearer <jwt>`).
 *
 * Higiene estrita de memória e sessão:
 * - Aborta fetches em andamento e revoga Blob URLs em `tileunload`, `onRemove`
 *   e em qualquer troca de perfil / logout / 401.
 * - Restringe requisições aos `bounds` geográficos da cena.
 */
export class AuthenticatedCogTileLayer extends L.GridLayer {
  private readonly cenaId: string;
  private readonly bidx?: string;
  private readonly rescale?: string;
  private readonly onAuthError?: (mensagem: string) => void;
  private readonly tilesAtivos = new Map<HTMLElement, EntradaTileAtivo>();
  private removerListenerSessao: (() => void) | null = null;

  constructor(opcoes: OpcoesAuthenticatedCogTileLayer) {
    super({
      pane: opcoes.pane || 'cenaRasterPane',
      zIndex: opcoes.zIndex ?? 10,
      opacity: opcoes.opacity ?? 0.94,
      bounds: bboxParaBoundsLeaflet(opcoes.bbox),
      minZoom: opcoes.minZoom ?? 0,
      maxZoom: opcoes.maxZoom ?? 19,
      tileSize: 256,
      updateWhenIdle: false,
      keepBuffer: 2,
    });

    this.cenaId = opcoes.cenaId;
    this.bidx = opcoes.bidx;
    this.rescale = opcoes.rescale;
    this.onAuthError = opcoes.onAuthError;

    this.on('tileunload', (ev: L.TileEvent) => {
      this.descartarTile(ev.tile);
    });
  }

  public override onAdd(map: L.Map): this {
    this.removerListenerSessao = registrarLimpezaSessao(() => {
      this.revogarTodosOsTiles();
    });
    return super.onAdd(map);
  }

  public override onRemove(map: L.Map): this {
    this.revogarTodosOsTiles();
    if (this.removerListenerSessao) {
      this.removerListenerSessao();
      this.removerListenerSessao = null;
    }
    return super.onRemove(map);
  }

  private descartarTile(tile: HTMLElement): void {
    const entrada = this.tilesAtivos.get(tile);
    if (!entrada) return;

    entrada.controller.abort();
    if (entrada.objectUrl) {
      URL.revokeObjectURL(entrada.objectUrl);
      entrada.objectUrl = undefined;
    }
    if (tile instanceof HTMLImageElement) {
      tile.onload = null;
      tile.onerror = null;
      tile.src = '';
    }
    this.tilesAtivos.delete(tile);
  }

  private revogarTodosOsTiles(): void {
    const tiles = Array.from(this.tilesAtivos.keys());
    for (const tile of tiles) {
      this.descartarTile(tile);
    }
  }

  protected override createTile(
    coords: L.Coords,
    done: L.DoneCallback
  ): HTMLElement {
    const img = document.createElement('img');
    img.alt = '';
    img.className = 'leaflet-tile';
    img.setAttribute('role', 'presentation');
    img.decoding = 'async';

    const controller = new AbortController();
    this.tilesAtivos.set(img, { controller });

    const token = obterTokenSessao();
    if (!token) {
      img.src = PIXEL_TRANSPARENTE_DATA_URL;
      queueMicrotask(() => done(undefined, img));
      return img;
    }

    const correlationId = gerarCorrelationId();
    const url = montarUrlTileCog(this.cenaId, coords, this.bidx, this.rescale);

    fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        'X-Correlation-Id': correlationId,
      },
      signal: controller.signal,
    })
      .then(async (response) => {
        if (controller.signal.aborted) return;

        if (response.status === 401) {
          this.revogarTodosOsTiles();
          limparSessaoJwt();
          notificarSessaoExpirada(
            `Sessão expirada ao carregar tiles COG (Correlation-ID: ${
              response.headers.get('x-correlation-id') ?? correlationId
            }).`
          );
          img.src = PIXEL_TRANSPARENTE_DATA_URL;
          done(undefined, img);
          return;
        }

        if (response.status === 403) {
          const agora = Date.now();
          if (this.onAuthError && agora - ultimoAviso403Ms > THROTTLE_AVISO_403_MS) {
            ultimoAviso403Ms = agora;
            this.onAuthError(
              `Acesso negado aos tiles COG desta cena pelo servidor (Correlation-ID: ${
                response.headers.get('x-correlation-id') ?? correlationId
              }).`
            );
          }
          img.src = PIXEL_TRANSPARENTE_DATA_URL;
          done(undefined, img);
          return;
        }

        // Fora do raster / nodata do TiTiler: transparente sem poluir console ou UI
        if (
          response.status === 204 ||
          response.status === 404 ||
          response.status === 422 ||
          !response.ok
        ) {
          img.src = PIXEL_TRANSPARENTE_DATA_URL;
          done(undefined, img);
          return;
        }

        const blob = await response.blob();
        if (controller.signal.aborted) return;

        if (!blob || blob.size === 0) {
          img.src = PIXEL_TRANSPARENTE_DATA_URL;
          done(undefined, img);
          return;
        }

        const objectUrl = URL.createObjectURL(blob);
        const entrada = this.tilesAtivos.get(img);
        if (!entrada || controller.signal.aborted) {
          URL.revokeObjectURL(objectUrl);
          return;
        }
        entrada.objectUrl = objectUrl;

        img.onload = () => {
          if (!controller.signal.aborted) {
            done(undefined, img);
          }
        };
        img.onerror = () => {
          if (entrada.objectUrl) {
            URL.revokeObjectURL(entrada.objectUrl);
            entrada.objectUrl = undefined;
          }
          if (!controller.signal.aborted) {
            img.src = PIXEL_TRANSPARENTE_DATA_URL;
            done(undefined, img);
          }
        };
        img.src = objectUrl;
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        img.src = PIXEL_TRANSPARENTE_DATA_URL;
        done(undefined, img);
      });

    return img;
  }
}

export function criarAuthenticatedCogTileLayer(
  opcoes: OpcoesAuthenticatedCogTileLayer
): AuthenticatedCogTileLayer {
  return new AuthenticatedCogTileLayer(opcoes);
}
