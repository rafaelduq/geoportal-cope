import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import type { FeatureCollection } from 'geojson';
import {
  podeSincronizarCenaNoMapa,
  podeVisualizarMiniatura,
} from '../security/permissions';
import { criarAuthenticatedCogTileLayer } from '../services/authenticatedTileLayer';
import type { BBox, CenaVisivelParaUsuario, Usuario } from '../types/models';
import { gerarDataUrlPreviewCena, LABEL_SENSOR } from '../utils/scenePreview';
import { formatarBBox, unirBBoxes } from '../utils/spatial';

export type BasemapId = 'dark' | 'satellite';

export interface AoiAtiva {
  tipo: 'BBOX' | 'UPLOAD';
  label: string;
  bbox: BBox;
  featureCollection: FeatureCollection;
}

export interface AlertaSombraMapa {
  item: Extract<CenaVisivelParaUsuario, { modo: 'DESCOBERTA_RESTRITA' }>;
  envelopeAproximado: BBox;
}

interface CatalogMapProps {
  usuarioAtual: Usuario | null;
  contaAtiva: boolean;
  cenasCompletas: Array<Extract<CenaVisivelParaUsuario, { modo: 'COMPLETO' }>>;
  alertasSombra: AlertaSombraMapa[];
  cenaSelecionadaId: string | null;
  cenaHoverId: string | null;
  onHoverCena: (cenaId: string | null) => void;
  onSelecionarCena: (cenaId: string | null) => void;
  onSolicitarLiberacao: (cenaId: string) => void;
  pedidosLiberacaoPorCenaId: Record<string, string>;
  aoi: AoiAtiva | null;
  onDefinirAoiBBox: (bbox: BBox) => void;
  onImportarArquivoAoi: (arquivo: File) => Promise<void>;
  onLimparAoi: () => void;
  swipeAtivo: boolean;
  swipeEsquerdaId: string;
  swipeDireitaId: string;
  onAlternarSwipe: (ativo: boolean) => void;
  onAlterarSwipeEsquerda: (id: string) => void;
  onAlterarSwipeDireita: (id: string) => void;
  enquadrarCenaTrigger: number;
  onAbrirNovoPedido: () => void;
  modoApi?: boolean;
  onErroTileAutenticado?: (mensagem: string) => void;
}

const FALLBACK_BASEMAP_TILE_URL =
  'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png';

let avisoBasemapInvalidoEmitido = false;

interface ConfigBasemapResolvida {
  url: string;
  usandoCustomEnv: boolean;
  attribution: string;
  subdomains?: string;
  labelBotao: string;
  labelCurtoSwipe: string;
}

function sanitizarUrlParaLog(raw: string): string {
  return raw.split(/[?#]/)[0];
}

function validarTemplateTileRaster(url: string): boolean {
  if (!/^https?:\/\//i.test(url)) return false;
  const caminhoSemQuery = url.split(/[?#]/)[0].toLowerCase();
  if (caminhoSemQuery.endsWith('.json')) return false;
  return (
    url.includes('{z}') &&
    url.includes('{x}') &&
    (url.includes('{y}') || url.includes('{-y}'))
  );
}

function inferirMetadadosBasemap(urlTemplate: string): {
  attribution: string;
  subdomains?: string;
  labelBotao: string;
  labelCurtoSwipe: string;
} {
  const urlLower = urlTemplate.split(/[?#]/)[0].toLowerCase();
  const temPlaceholderSubdominio = urlTemplate.includes('{s}');
  const ehCarto = urlLower.includes('cartocdn.com') || urlLower.includes('carto.com');
  const ehOsm = urlLower.includes('openstreetmap.org');
  const ehEsri = urlLower.includes('arcgisonline.com');

  const attribution = ehCarto
    ? '&copy; OpenStreetMap &copy; CARTO'
    : ehOsm
      ? '&copy; OpenStreetMap contributors'
      : ehEsri
        ? 'Imagens &copy; Esri'
        : '&copy; OpenStreetMap';

  const subdomains = temPlaceholderSubdominio
    ? ehCarto
      ? 'abcd'
      : 'abc'
    : undefined;

  if (urlLower.includes('voyager')) {
    return {
      attribution,
      subdomains,
      labelBotao: 'Carto Voyager',
      labelCurtoSwipe: 'Voyager',
    };
  }
  if (urlLower.includes('positron') || urlLower.includes('light')) {
    return {
      attribution,
      subdomains,
      labelBotao: 'Carto Positron',
      labelCurtoSwipe: 'Positron',
    };
  }
  if (urlLower.includes('dark')) {
    return {
      attribution,
      subdomains,
      labelBotao: 'Dark Matter',
      labelCurtoSwipe: 'Dark',
    };
  }
  if (ehOsm) {
    return {
      attribution,
      subdomains,
      labelBotao: 'OpenStreetMap',
      labelCurtoSwipe: 'OSM',
    };
  }
  return {
    attribution,
    subdomains,
    labelBotao: 'Mapa Padrão',
    labelCurtoSwipe: 'Padrão',
  };
}

function resolverConfigBasemapPadrao(forcarFallback = false): ConfigBasemapResolvida {
  const bruto = (import.meta.env.VITE_BASEMAP_TILE_URL ?? '').trim();

  if (!forcarFallback && bruto.length > 0) {
    if (validarTemplateTileRaster(bruto)) {
      return {
        url: bruto,
        usandoCustomEnv: true,
        ...inferirMetadadosBasemap(bruto),
      };
    }

    if (!avisoBasemapInvalidoEmitido) {
      avisoBasemapInvalidoEmitido = true;
      console.warn(
        `[CatalogMap] VITE_BASEMAP_TILE_URL (${sanitizarUrlParaLog(bruto)}) não é um template raster {z}/{x}/{y} válido; aplicando fallback público seguro.`
      );
    }
  }

  return {
    url: FALLBACK_BASEMAP_TILE_URL,
    usandoCustomEnv: false,
    ...inferirMetadadosBasemap(FALLBACK_BASEMAP_TILE_URL),
  };
}

function criarBasemapLayer(
  basemap: BasemapId,
  forcarFallback = false
): { layer: L.TileLayer; usandoCustomEnv: boolean } {
  if (basemap === 'satellite') {
    return {
      layer: L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        {
          pane: 'basemapPane',
          zIndex: 1,
          attribution: 'Imagens &copy; Esri',
          maxZoom: 18,
        }
      ),
      usandoCustomEnv: false,
    };
  }

  const cfg = resolverConfigBasemapPadrao(forcarFallback);
  return {
    layer: L.tileLayer(cfg.url, {
      pane: 'basemapPane',
      zIndex: 1,
      attribution: cfg.attribution,
      maxZoom: 19,
      ...(cfg.subdomains ? { subdomains: cfg.subdomains } : {}),
    }),
    usandoCustomEnv: cfg.usandoCustomEnv,
  };
}

function bboxParaLatLngBounds(bbox: BBox): L.LatLngBoundsExpression {
  return [
    [bbox[1], bbox[0]],
    [bbox[3], bbox[2]],
  ];
}

export function CatalogMap({
  usuarioAtual,
  contaAtiva,
  cenasCompletas,
  alertasSombra,
  cenaSelecionadaId,
  cenaHoverId,
  onHoverCena,
  onSelecionarCena,
  onSolicitarLiberacao,
  pedidosLiberacaoPorCenaId,
  aoi,
  onDefinirAoiBBox,
  onImportarArquivoAoi,
  onLimparAoi,
  swipeAtivo,
  swipeEsquerdaId,
  swipeDireitaId,
  onAlternarSwipe,
  onAlterarSwipeEsquerda,
  onAlterarSwipeDireita,
  enquadrarCenaTrigger,
  onAbrirNovoPedido,
  modoApi = false,
  onErroTileAutenticado,
}: CatalogMapProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const basemapLayerRef = useRef<L.TileLayer | null>(null);
  const rasterGroupRef = useRef<L.LayerGroup | null>(null);
  const footprintsGroupRef = useRef<L.LayerGroup | null>(null);
  const footprintsPorIdRef = useRef<Map<string, L.GeoJSON>>(new Map());
  const sombraGroupRef = useRef<L.LayerGroup | null>(null);
  const aoiGroupRef = useRef<L.LayerGroup | null>(null);
  const swipeLeftGroupRef = useRef<L.LayerGroup | null>(null);
  const swipeRightGroupRef = useRef<L.LayerGroup | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [basemap, setBasemap] = useState<BasemapId>('dark');
  const [fallbackBasemapRuntime, setFallbackBasemapRuntime] = useState(false);
  const [desenhandoBBox, setDesenhandoBBox] = useState(false);
  const [importandoAoi, setImportandoAoi] = useState(false);
  const [swipePosPct, setSwipePosPct] = useState(50);
  const [sombraAbertaId, setSombraAbertaId] = useState<string | null>(null);
  const [rasterCogAtivo, setRasterCogAtivo] = useState(true);

  const onHoverCenaRef = useRef(onHoverCena);
  const onSelecionarCenaRef = useRef(onSelecionarCena);
  const onDefinirAoiBBoxRef = useRef(onDefinirAoiBBox);
  const onErroTileAutenticadoRef = useRef(onErroTileAutenticado);

  onHoverCenaRef.current = onHoverCena;
  onSelecionarCenaRef.current = onSelecionarCena;
  onDefinirAoiBBoxRef.current = onDefinirAoiBBox;
  onErroTileAutenticadoRef.current = onErroTileAutenticado;

  const configBasemapPadrao = useMemo(
    () => resolverConfigBasemapPadrao(fallbackBasemapRuntime),
    [fallbackBasemapRuntime]
  );

  const sombraAberta = useMemo(
    () => alertasSombra.find((s) => s.item.id === sombraAbertaId) ?? null,
    [alertasSombra, sombraAbertaId]
  );

  // Fecha popover de Alerta Sombra se a conta for bloqueada ou filtrada para fora
  useEffect(() => {
    if (!contaAtiva || !sombraAberta) {
      setSombraAbertaId(null);
    }
  }, [contaAtiva, sombraAberta]);

  // Cancela modo desenho caso a conta perca acesso
  useEffect(() => {
    if (!contaAtiva) {
      setDesenhandoBBox(false);
    }
  }, [contaAtiva]);

  const atualizarRecorteSwipe = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;

    const leftPane = map.getPane('swipeLeftPane');
    const rightPane = map.getPane('swipeRightPane');
    if (!leftPane || !rightPane) return;

    if (!swipeAtivo || !contaAtiva) {
      leftPane.style.clipPath = '';
      rightPane.style.clipPath = '';
      return;
    }

    const size = map.getSize();
    if (size.x <= 0 || size.y <= 0) return;

    const splitX = Math.round((size.x * swipePosPct) / 100);
    const nw = map.containerPointToLayerPoint([0, 0]);
    const se = map.containerPointToLayerPoint([size.x, size.y]);
    const sp = map.containerPointToLayerPoint([splitX, 0]);

    leftPane.style.clipPath = `polygon(${nw.x}px ${nw.y}px, ${sp.x}px ${nw.y}px, ${sp.x}px ${se.y}px, ${nw.x}px ${se.y}px)`;
    rightPane.style.clipPath = `polygon(${sp.x}px ${nw.y}px, ${se.x}px ${nw.y}px, ${se.x}px ${se.y}px, ${sp.x}px ${se.y}px)`;
  }, [swipeAtivo, contaAtiva, swipePosPct]);

  // Inicializa instância única do Leaflet com panes isolados e controle zoom em topright
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container || mapRef.current) return;

    const map = L.map(container, {
      center: [-14.2, -51.9],
      zoom: 4,
      zoomControl: false,
      preferCanvas: false,
    });

    L.control.zoom({ position: 'topright' }).addTo(map);

    const criarPane = (nome: string, zIndex: string) => {
      const pane = map.createPane(nome);
      pane.style.zIndex = zIndex;
      return pane;
    };

    criarPane('basemapPane', '200');
    criarPane('alertaSombraPane', '350');
    const cenaRasterPane = criarPane('cenaRasterPane', '405');
    cenaRasterPane.style.pointerEvents = 'none';
    criarPane('cenaFootprintPane', '410');
    criarPane('swipeLeftPane', '430');
    criarPane('swipeRightPane', '435');
    criarPane('aoiPane', '460');

    sombraGroupRef.current = L.layerGroup().addTo(map);
    rasterGroupRef.current = L.layerGroup().addTo(map);
    footprintsGroupRef.current = L.layerGroup().addTo(map);
    swipeLeftGroupRef.current = L.layerGroup().addTo(map);
    swipeRightGroupRef.current = L.layerGroup().addTo(map);
    aoiGroupRef.current = L.layerGroup().addTo(map);

    mapRef.current = map;

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        map.invalidateSize({ animate: false });
      });
      observer.observe(container);
    }

    return () => {
      observer?.disconnect();
      map.remove();
      mapRef.current = null;
      basemapLayerRef.current = null;
      rasterGroupRef.current = null;
      footprintsGroupRef.current = null;
      footprintsPorIdRef.current.clear();
      sombraGroupRef.current = null;
      aoiGroupRef.current = null;
      swipeLeftGroupRef.current = null;
      swipeRightGroupRef.current = null;
    };
  }, []);

  // Alterna basemap (VITE_BASEMAP_TILE_URL com fallback seguro ou Esri Satélite) na pane inferior
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (basemapLayerRef.current) {
      basemapLayerRef.current.off();
      map.removeLayer(basemapLayerRef.current);
      basemapLayerRef.current = null;
    }

    const { layer: novoLayer, usandoCustomEnv } = criarBasemapLayer(
      basemap,
      fallbackBasemapRuntime
    );

    if (usandoCustomEnv) {
      let errosConsecutivos = 0;
      let algumTileCarregado = false;

      novoLayer.on('tileload', () => {
        algumTileCarregado = true;
        errosConsecutivos = 0;
      });

      novoLayer.on('tileerror', () => {
        if (algumTileCarregado) return;
        errosConsecutivos += 1;
        if (errosConsecutivos >= 6) {
          setFallbackBasemapRuntime(true);
        }
      });
    }

    novoLayer.addTo(map);
    basemapLayerRef.current = novoLayer;
  }, [basemap, fallbackBasemapRuntime]);

  // Renderiza footprints apenas para cenas explicitamente permitidas pelo permissions.ts
  useEffect(() => {
    const group = footprintsGroupRef.current;
    if (!group) return;

    group.clearLayers();
    footprintsPorIdRef.current.clear();

    if (!contaAtiva) return;

    for (const item of cenasCompletas) {
      const { cena } = item;
      if (!podeSincronizarCenaNoMapa(usuarioAtual, cena)) {
        continue;
      }

      const layer = L.geoJSON(cena.footprint_geojson, {
        pane: 'cenaFootprintPane',
        style: () => ({
          color: cena.preview_cor,
          weight: 2,
          opacity: 0.9,
          fillColor: cena.preview_cor,
          fillOpacity: 0.16,
        }),
      });

      layer.on('mouseover', () => {
        onHoverCenaRef.current(cena.id);
      });
      layer.on('mouseout', () => {
        onHoverCenaRef.current(null);
      });
      layer.on('click', (ev: L.LeafletMouseEvent) => {
        L.DomEvent.stopPropagation(ev);
        setSombraAbertaId(null);
        onSelecionarCenaRef.current(cena.id);
      });

      layer.addTo(group);
      footprintsPorIdRef.current.set(cena.id, layer);
    }
  }, [cenasCompletas, usuarioAtual, contaAtiva]);

  // Atualiza destaque visual (hover e seleção) dos footprints autorizados
  useEffect(() => {
    for (const item of cenasCompletas) {
      const { cena } = item;
      const layer = footprintsPorIdRef.current.get(cena.id);
      if (!layer) continue;

      const selecionada = cenaSelecionadaId === cena.id;
      const emHover = cenaHoverId === cena.id;
      const exibindoRasterSelecionado =
        selecionada && modoApi && rasterCogAtivo && !swipeAtivo;

      layer.setStyle({
        color: selecionada ? '#38bdf8' : emHover ? '#f8fafc' : cena.preview_cor,
        weight: selecionada ? 3.5 : emHover ? 3 : 2,
        opacity: 1,
        fillColor: cena.preview_cor,
        fillOpacity: exibindoRasterSelecionado
          ? 0.06
          : selecionada
            ? 0.34
            : emHover
              ? 0.28
              : 0.16,
      });

      if (selecionada) {
        layer.bringToFront();
      }
    }
  }, [cenasCompletas, cenaSelecionadaId, cenaHoverId, modoApi, rasterCogAtivo, swipeAtivo]);

  // Renderiza tiles COG autenticados da cena selecionada no mapa principal (modo api)
  useEffect(() => {
    const group = rasterGroupRef.current;
    if (!group) return;

    group.clearLayers();

    if (!modoApi || !contaAtiva || !rasterCogAtivo || swipeAtivo || !cenaSelecionadaId) {
      return;
    }

    const item = cenasCompletas.find((c) => c.cena.id === cenaSelecionadaId);
    if (!item || !podeVisualizarMiniatura(usuarioAtual, item.cena)) {
      return;
    }

    const { cena } = item;
    criarAuthenticatedCogTileLayer({
      cenaId: cena.id,
      bbox: cena.bbox,
      pane: 'cenaRasterPane',
      opacity: 0.94,
      onAuthError: (msg) => onErroTileAutenticadoRef.current?.(msg),
    }).addTo(group);
  }, [modoApi, contaAtiva, rasterCogAtivo, swipeAtivo, cenaSelecionadaId, cenasCompletas, usuarioAtual]);

  // Centraliza o mapa exclusivamente para cena autorizada por podeSincronizarCenaNoMapa
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !contaAtiva || !cenaSelecionadaId) return;

    const item = cenasCompletas.find((c) => c.cena.id === cenaSelecionadaId);
    if (!item || !podeSincronizarCenaNoMapa(usuarioAtual, item.cena)) {
      return;
    }

    const layer = footprintsPorIdRef.current.get(cenaSelecionadaId);
    if (!layer) return;

    const bounds = layer.getBounds();
    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [70, 70], maxZoom: 9, animate: true });
    }
  }, [cenaSelecionadaId, enquadrarCenaTrigger, cenasCompletas, usuarioAtual, contaAtiva]);

  // Renderiza Alerta Sombra usando apenas envelope aproximado de grade 0,5° (sem miniatura/hash/footprint exato)
  useEffect(() => {
    const group = sombraGroupRef.current;
    if (!group) return;

    group.clearLayers();
    if (!contaAtiva) return;

    for (const alerta of alertasSombra) {
      const rect = L.rectangle(bboxParaLatLngBounds(alerta.envelopeAproximado), {
        pane: 'alertaSombraPane',
        color: '#f59e0b',
        weight: 2,
        dashArray: '8 6',
        opacity: 0.9,
        fillColor: '#f59e0b',
        fillOpacity: 0.08,
      });

      rect.on('click', (ev: L.LeafletMouseEvent) => {
        L.DomEvent.stopPropagation(ev);
        onSelecionarCenaRef.current(null);
        setSombraAbertaId(alerta.item.id);
      });

      rect.addTo(group);
    }
  }, [alertasSombra, contaAtiva]);

  // Renderiza AOI ativa (BBox desenhado ou GeoJSON/KML sanitizado) e enquadra no mapa
  useEffect(() => {
    const map = mapRef.current;
    const group = aoiGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    if (!aoi || !contaAtiva) return;

    const layer = L.geoJSON(aoi.featureCollection, {
      pane: 'aoiPane',
      style: () => ({
        color: '#38bdf8',
        weight: 2.5,
        dashArray: '6 4',
        fillColor: '#38bdf8',
        fillOpacity: 0.12,
      }),
      pointToLayer: (_feature, latlng) =>
        L.circleMarker(latlng, {
          pane: 'aoiPane',
          radius: 7,
          color: '#38bdf8',
          weight: 2,
          fillColor: '#0284c7',
          fillOpacity: 0.85,
        }),
    });

    layer.addTo(group);
    const bounds = layer.getBounds();
    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [56, 56], maxZoom: 9, animate: true });
    }
  }, [aoi, contaAtiva]);

  // Modo desenho nativo de BBox no Leaflet (sem plugins externos)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const container = map.getContainer();
    if (!desenhandoBBox || !contaAtiva) {
      map.dragging.enable();
      map.doubleClickZoom.enable();
      container.classList.remove('leaflet-draw-bbox-cursor');
      return;
    }

    map.dragging.disable();
    map.doubleClickZoom.disable();
    container.classList.add('leaflet-draw-bbox-cursor');

    let inicioLatLng: L.LatLng | null = null;
    let retanguloPreview: L.Rectangle | null = null;

    const limparDesenho = () => {
      if (retanguloPreview && map.hasLayer(retanguloPreview)) {
        map.removeLayer(retanguloPreview);
      }
      retanguloPreview = null;
      inicioLatLng = null;
    };

    const handleMouseDown = (ev: L.LeafletMouseEvent) => {
      if (ev.originalEvent.button !== 0) return;
      inicioLatLng = ev.latlng;
      retanguloPreview = L.rectangle(L.latLngBounds(ev.latlng, ev.latlng), {
        pane: 'aoiPane',
        color: '#22d3ee',
        weight: 2,
        dashArray: '5 4',
        fillColor: '#22d3ee',
        fillOpacity: 0.16,
      }).addTo(map);
    };

    const handleMouseMove = (ev: L.LeafletMouseEvent) => {
      if (!inicioLatLng || !retanguloPreview) return;
      retanguloPreview.setBounds(L.latLngBounds(inicioLatLng, ev.latlng));
    };

    const finalizarDesenho = (fimLatLng?: L.LatLng) => {
      if (!inicioLatLng) return;

      const bounds =
        fimLatLng !== undefined
          ? L.latLngBounds(inicioLatLng, fimLatLng)
          : retanguloPreview?.getBounds();

      limparDesenho();
      setDesenhandoBBox(false);

      if (!bounds) return;

      const minLon = Math.max(-180, Math.min(180, bounds.getWest()));
      const minLat = Math.max(-90, Math.min(90, bounds.getSouth()));
      const maxLon = Math.max(-180, Math.min(180, bounds.getEast()));
      const maxLat = Math.max(-90, Math.min(90, bounds.getNorth()));

      if (Math.abs(maxLon - minLon) < 0.02 || Math.abs(maxLat - minLat) < 0.02) {
        return;
      }

      onDefinirAoiBBoxRef.current([
        Number(minLon.toFixed(4)),
        Number(minLat.toFixed(4)),
        Number(maxLon.toFixed(4)),
        Number(maxLat.toFixed(4)),
      ]);
    };

    const handleMapMouseUp = (ev: L.LeafletMouseEvent) => {
      finalizarDesenho(ev.latlng);
    };

    const handleWindowMouseUp = () => {
      if (inicioLatLng) {
        finalizarDesenho();
      }
    };

    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        limparDesenho();
        setDesenhandoBBox(false);
      }
    };

    map.on('mousedown', handleMouseDown);
    map.on('mousemove', handleMouseMove);
    map.on('mouseup', handleMapMouseUp);
    window.addEventListener('mouseup', handleWindowMouseUp);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      limparDesenho();
      map.off('mousedown', handleMouseDown);
      map.off('mousemove', handleMouseMove);
      map.off('mouseup', handleMapMouseUp);
      window.removeEventListener('mouseup', handleWindowMouseUp);
      window.removeEventListener('keydown', handleKeyDown);
      map.dragging.enable();
      map.doubleClickZoom.enable();
      container.classList.remove('leaflet-draw-bbox-cursor');
    };
  }, [desenhandoBBox, contaAtiva]);

  // Renderiza camadas de imagem local nas panes do comparador Swipe
  useEffect(() => {
    const leftGroup = swipeLeftGroupRef.current;
    const rightGroup = swipeRightGroupRef.current;
    if (!leftGroup || !rightGroup) return;

    leftGroup.clearLayers();
    rightGroup.clearLayers();

    if (!swipeAtivo || !contaAtiva) {
      atualizarRecorteSwipe();
      return;
    }

    const adicionarCenaNaPane = (
      cenaId: string,
      paneNome: 'swipeLeftPane' | 'swipeRightPane',
      targetGroup: L.LayerGroup
    ) => {
      const item = cenasCompletas.find((c) => c.cena.id === cenaId);
      if (!item || !podeVisualizarMiniatura(usuarioAtual, item.cena)) return;

      const { cena } = item;
      const bounds = bboxParaLatLngBounds(cena.bbox);
      if (modoApi) {
        criarAuthenticatedCogTileLayer({
          cenaId: cena.id,
          bbox: cena.bbox,
          pane: paneNome,
          opacity: 0.96,
          onAuthError: (msg) => onErroTileAutenticadoRef.current?.(msg),
        }).addTo(targetGroup);
      } else {
        L.imageOverlay(gerarDataUrlPreviewCena(cena), bounds, {
          pane: paneNome,
          opacity: 0.92,
        }).addTo(targetGroup);
      }

      L.rectangle(bounds, {
        pane: paneNome,
        color: '#f8fafc',
        weight: 1.5,
        fill: false,
      }).addTo(targetGroup);
    };

    if (swipeEsquerdaId && swipeEsquerdaId !== 'BASEMAP') {
      adicionarCenaNaPane(swipeEsquerdaId, 'swipeLeftPane', leftGroup);
    }

    if (swipeDireitaId) {
      adicionarCenaNaPane(swipeDireitaId, 'swipeRightPane', rightGroup);
    }

    atualizarRecorteSwipe();
  }, [
    swipeAtivo,
    contaAtiva,
    modoApi,
    swipeEsquerdaId,
    swipeDireitaId,
    cenasCompletas,
    usuarioAtual,
    atualizarRecorteSwipe,
  ]);

  // Mantém o recorte do Swipe sincronizado com pan, zoom e redimensionamento
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    atualizarRecorteSwipe();

    if (!swipeAtivo || !contaAtiva) return;

    const handler = () => atualizarRecorteSwipe();
    map.on('move zoom moveend zoomend resize', handler);
    return () => {
      map.off('move zoom moveend zoomend resize', handler);
    };
  }, [swipeAtivo, contaAtiva, atualizarRecorteSwipe]);

  const enquadrarCenasSwipe = useCallback(() => {
    const map = mapRef.current;
    if (!map || !contaAtiva) return;

    const bboxes: BBox[] = [];
    for (const id of [swipeEsquerdaId, swipeDireitaId]) {
      if (!id || id === 'BASEMAP') continue;
      const item = cenasCompletas.find((c) => c.cena.id === id);
      if (item && podeSincronizarCenaNoMapa(usuarioAtual, item.cena)) {
        bboxes.push(item.cena.bbox);
      }
    }

    const uniao = unirBBoxes(bboxes);
    if (uniao) {
      map.fitBounds(bboxParaLatLngBounds(uniao), {
        padding: [72, 72],
        maxZoom: 8,
        animate: true,
      });
    }
  }, [contaAtiva, swipeEsquerdaId, swipeDireitaId, cenasCompletas, usuarioAtual]);

  // Enquadra automaticamente ao ativar o Swipe
  useEffect(() => {
    if (swipeAtivo && contaAtiva) {
      enquadrarCenasSwipe();
    }
  }, [swipeAtivo, contaAtiva, enquadrarCenasSwipe]);

  const handleArrastarCortina = (clientX: number) => {
    const container = mapContainerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    const limitado = Math.max(8, Math.min(92, Math.round(pct)));
    setSwipePosPct(limitado);
  };

  const handleArquivoChange = async (ev: React.ChangeEvent<HTMLInputElement>) => {
    const arquivo = ev.target.files?.[0];
    ev.target.value = '';
    if (!arquivo) return;

    setImportandoAoi(true);
    try {
      await onImportarArquivoAoi(arquivo);
    } finally {
      setImportandoAoi(false);
    }
  };

  const cenaEsquerdaLabel = useMemo(() => {
    if (swipeEsquerdaId === 'BASEMAP') return 'Mapa Base';
    const encontrada = cenasCompletas.find((c) => c.cena.id === swipeEsquerdaId);
    return encontrada ? encontrada.cena.stac_id : 'Camada Esquerda';
  }, [swipeEsquerdaId, cenasCompletas]);

  const cenaDireitaLabel = useMemo(() => {
    const encontrada = cenasCompletas.find((c) => c.cena.id === swipeDireitaId);
    return encontrada ? encontrada.cena.stac_id : 'Selecione cena';
  }, [swipeDireitaId, cenasCompletas]);

  return (
    <section className="map-stage" aria-label="Mapa interativo do acervo">
      <div ref={mapContainerRef} className="leaflet-host" />

      {/* Barra flutuante superior esquerda (nunca encosta nos botões de zoom em topright) */}
      <div className="map-toolbar-top-left">
        <div className="basemap-toggle" role="group" aria-label="Selecionar mapa base">
          <button
            type="button"
            className={`map-tool-btn ${basemap === 'dark' ? 'map-tool-btn-active' : ''}`}
            onClick={() => setBasemap('dark')}
          >
            {configBasemapPadrao.labelBotao}
          </button>
          <button
            type="button"
            className={`map-tool-btn ${basemap === 'satellite' ? 'map-tool-btn-active' : ''}`}
            onClick={() => setBasemap('satellite')}
          >
            Esri Satélite
          </button>
        </div>

        <div className="aoi-tools-group" role="group" aria-label="Ferramentas de Área de Interesse">
          <button
            type="button"
            disabled={!contaAtiva}
            className={`map-tool-btn ${desenhandoBBox ? 'map-tool-btn-drawing' : ''}`}
            onClick={() => setDesenhandoBBox((prev) => !prev)}
            title="Arraste no mapa para desenhar um retângulo de AOI (ESC cancela)"
          >
            {desenhandoBBox ? 'Arraste no mapa (ESC cancela)' : 'Desenhar AOI (BBox)'}
          </button>

          <button
            type="button"
            disabled={!contaAtiva || importandoAoi}
            className="map-tool-btn"
            onClick={() => fileInputRef.current?.click()}
            title="Importar AOI .geojson ou .kml validada pelo geoSanitizer.ts"
          >
            {importandoAoi ? 'Validando...' : 'Importar AOI (.geojson/.kml)'}
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept=".geojson,.kml"
            hidden
            onChange={handleArquivoChange}
          />

          {aoi && (
            <button
              type="button"
              className="map-tool-btn map-tool-btn-danger"
              onClick={onLimparAoi}
            >
              Limpar AOI
            </button>
          )}
        </div>

        {modoApi && (
          <button
            type="button"
            disabled={!contaAtiva || !cenaSelecionadaId || swipeAtivo}
            className={`map-tool-btn ${rasterCogAtivo && cenaSelecionadaId && !swipeAtivo ? 'map-tool-btn-active' : ''}`}
            onClick={() => setRasterCogAtivo((prev) => !prev)}
            title="Ativar ou ocultar tiles COG autenticados da cena selecionada"
          >
            {rasterCogAtivo ? 'Raster COG: Ativo' : 'Raster COG: Oculto'}
          </button>
        )}

        <button
          type="button"
          disabled={!contaAtiva || cenasCompletas.length === 0}
          className={`map-tool-btn ${swipeAtivo ? 'map-tool-btn-active' : ''}`}
          onClick={() => onAlternarSwipe(!swipeAtivo)}
          title="Comparar duas cenas autorizadas ou cena vs. mapa base"
        >
          {swipeAtivo ? 'Fechar Swipe' : 'Comparador Swipe'}
        </button>

        <button
          type="button"
          disabled={!contaAtiva}
          className={`map-tool-btn ${aoi ? 'map-tool-btn-primary-accent' : ''}`}
          onClick={onAbrirNovoPedido}
          title={
            aoi
              ? 'Criar novo pedido herdando a AOI ativa no mapa'
              : 'Criar novo pedido de imageamento'
          }
        >
          {aoi ? '+ Novo Pedido com AOI' : '+ Novo Pedido'}
        </button>
      </div>

      {/* Legenda discreta inferior esquerda */}
      <div className="map-legend-bottom-left" aria-label="Legenda do mapa">
        <span className="legend-item">
          <span className="legend-swatch legend-swatch-open" />
          Cena acessível
        </span>
        <span className="legend-item">
          <span className="legend-swatch legend-swatch-shadow" />
          Alerta Sombra (grade 0,5°)
        </span>
        <span className="legend-item">
          <span className="legend-swatch legend-swatch-aoi" />
          AOI ativa
        </span>
      </div>

      {/* Card seguro de Alerta Sombra (sem miniatura, sem footprint exato, sem hash) */}
      {sombraAberta && contaAtiva && (
        <aside className="shadow-alert-popover" role="dialog" aria-label="Alerta Sombra de cena restrita">
          <div className="shadow-popover-header">
            <span className="badge-eo badge-amber-dashed">ALERTA SOMBRA · RESTRITA</span>
            <button
              type="button"
              className="btn-icon-subtle"
              onClick={() => setSombraAbertaId(null)}
              aria-label="Fechar Alerta Sombra"
            >
              ✕
            </button>
          </div>
          <div className="scene-shadow-id mono">{sombraAberta.item.stac_id_mascarado}</div>
          <div className="shadow-popover-meta">
            <span>Sensor: {LABEL_SENSOR[sombraAberta.item.tipo_sensor]}</span>
            <span>Região: {sombraAberta.item.regiao_label}</span>
            <span>Período: {sombraAberta.item.periodo_mes_ano}</span>
            <span className="muted-note">
              Envelope aproximado (grade 0,5°): {formatarBBox(sombraAberta.envelopeAproximado)}
            </span>
          </div>
          <p className="scene-shadow-msg">{sombraAberta.item.mensagem}</p>
          <div className="scene-shadow-actions">
            {pedidosLiberacaoPorCenaId[sombraAberta.item.id] && (
              <span className="badge-eo badge-protocolo mono">
                Protocolo: {pedidosLiberacaoPorCenaId[sombraAberta.item.id]}
              </span>
            )}
            <button
              type="button"
              className="btn-solicitar-liberacao"
              onClick={() => onSolicitarLiberacao(sombraAberta.item.id)}
            >
              {pedidosLiberacaoPorCenaId[sombraAberta.item.id]
                ? 'Reiterar Solicitação ao COPE'
                : 'Solicitar Liberação ao COPE'}
            </button>
          </div>
        </aside>
      )}

      {/* Cortina do Comparador Swipe: z-index 650 (< 1000 do zoom) e pointer-events apenas no puxador */}
      {swipeAtivo && contaAtiva && (
        <>
          <div className="swipe-curtain-overlay" aria-hidden="true">
            <div className="swipe-curtain-line" style={{ left: `${swipePosPct}%` }}>
              <div className="swipe-label-pill swipe-label-left">{cenaEsquerdaLabel}</div>
              <div className="swipe-label-pill swipe-label-right">{cenaDireitaLabel}</div>

              <button
                type="button"
                className="swipe-handle"
                aria-label="Arrastar cortina de comparação temporal"
                aria-valuemin={8}
                aria-valuemax={92}
                aria-valuenow={swipePosPct}
                role="slider"
                onPointerDown={(ev) => {
                  ev.preventDefault();
                  ev.currentTarget.setPointerCapture(ev.pointerId);
                  handleArrastarCortina(ev.clientX);
                }}
                onPointerMove={(ev) => {
                  if (ev.buttons === 0) return;
                  handleArrastarCortina(ev.clientX);
                }}
                onKeyDown={(ev) => {
                  if (ev.key === 'ArrowLeft') {
                    setSwipePosPct((p) => Math.max(8, p - 4));
                  } else if (ev.key === 'ArrowRight') {
                    setSwipePosPct((p) => Math.min(92, p + 4));
                  }
                }}
              >
                ↔
              </button>
            </div>
          </div>

          <div className="swipe-control-bar" role="region" aria-label="Configuração do comparador Swipe">
            <div className="swipe-select-field">
              <label htmlFor="swipe-esquerda">Esquerda</label>
              <select
                id="swipe-esquerda"
                className="eo-select eo-select-compact"
                value={swipeEsquerdaId}
                onChange={(e) => onAlterarSwipeEsquerda(e.target.value)}
              >
                <option value="BASEMAP">
                  Mapa Base ({basemap === 'dark' ? configBasemapPadrao.labelCurtoSwipe : 'Esri'})
                </option>
                {cenasCompletas.map((item) => (
                  <option key={item.cena.id} value={item.cena.id}>
                    {item.cena.stac_id} ({item.cena.tipo_sensor})
                  </option>
                ))}
              </select>
            </div>

            <span className="swipe-pct-badge mono">{swipePosPct}%</span>

            <div className="swipe-select-field">
              <label htmlFor="swipe-direita">Direita</label>
              <select
                id="swipe-direita"
                className="eo-select eo-select-compact"
                value={swipeDireitaId}
                onChange={(e) => onAlterarSwipeDireita(e.target.value)}
              >
                {cenasCompletas.map((item) => (
                  <option key={item.cena.id} value={item.cena.id}>
                    {item.cena.stac_id} ({item.cena.tipo_sensor})
                  </option>
                ))}
              </select>
            </div>

            <button type="button" className="map-tool-btn" onClick={enquadrarCenasSwipe}>
              Enquadrar
            </button>
            <button
              type="button"
              className="map-tool-btn map-tool-btn-danger"
              onClick={() => onAlternarSwipe(false)}
            >
              Fechar
            </button>
          </div>
        </>
      )}
    </section>
  );
}
