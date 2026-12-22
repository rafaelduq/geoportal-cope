import { useEffect, useState } from 'react';
import type { CenaSTAC } from '../types/models';
import { gerarDataUrlPreviewCena } from '../utils/scenePreview';
import { apiRequestBlob, obterModoPersistencia } from './apiClient';
import { obterTokenSessao, registrarLimpezaSessao } from './authSession';

const cacheQuicklookUrl = new Map<string, string>();
const promessasEmVoo = new Map<string, Promise<string | null>>();
const idsSemQuicklook = new Set<string>();
let geracaoSessao = 0;
let controllerSessao = new AbortController();

/**
 * Revoga todos os Blob URLs de quicklooks cacheados e aborta requisições em voo.
 * Registrado automaticamente na troca de perfil, logout ou expiração 401.
 */
export function limparCacheMidiaAutenticada(): void {
  geracaoSessao += 1;
  controllerSessao.abort();
  controllerSessao = new AbortController();

  for (const blobUrl of cacheQuicklookUrl.values()) {
    URL.revokeObjectURL(blobUrl);
  }
  cacheQuicklookUrl.clear();
  promessasEmVoo.clear();
  idsSemQuicklook.clear();
}

registrarLimpezaSessao(limparCacheMidiaAutenticada);

function buscarQuicklookAutenticado(cenaId: string): Promise<string | null> {
  const cached = cacheQuicklookUrl.get(cenaId);
  if (cached) return Promise.resolve(cached);

  if (idsSemQuicklook.has(cenaId)) return Promise.resolve(null);

  const emVoo = promessasEmVoo.get(cenaId);
  if (emVoo) return emVoo;

  const geracaoAtual = geracaoSessao;
  const signal = controllerSessao.signal;

  const promessa = apiRequestBlob(
    `/api/v1/tiles/${encodeURIComponent(cenaId)}/quicklook.png`,
    {
      signal,
      timeoutMs: 20_000,
    }
  )
    .then(({ blob, status }) => {
      if (geracaoAtual !== geracaoSessao || signal.aborted) {
        return null;
      }
      if (status === 204 || !blob || blob.size === 0) {
        idsSemQuicklook.add(cenaId);
        return null;
      }
      const objectUrl = URL.createObjectURL(blob);
      cacheQuicklookUrl.set(cenaId, objectUrl);
      return objectUrl;
    })
    .catch(() => {
      if (geracaoAtual === geracaoSessao && !signal.aborted) {
        idsSemQuicklook.add(cenaId);
      }
      return null;
    })
    .finally(() => {
      if (geracaoAtual === geracaoSessao) {
        promessasEmVoo.delete(cenaId);
      }
    });

  promessasEmVoo.set(cenaId, promessa);
  return promessa;
}

/**
 * Retorna a URL da miniatura/quicklook da cena:
 * - Em modo `localStorage` ou sem permissão: SVG local (`gerarDataUrlPreviewCena`).
 * - Em modo `api` com permissão: fallback SVG imediato enquanto busca
 *   `GET /api/v1/tiles/{cena_id}/quicklook.png` via `fetch` autenticado + Blob URL.
 * Nunca deve ser invocado para cenas `DESCOBERTA_RESTRITA`.
 */
export function useQuicklookCena(
  cena: CenaSTAC | null,
  podeVisualizar: boolean
): string {
  const modoApi = obterModoPersistencia() === 'api';
  const cenaId = cena?.id ?? null;

  const [blobUrl, setBlobUrl] = useState<string | null>(() => {
    if (!modoApi || !podeVisualizar || !cenaId) return null;
    return cacheQuicklookUrl.get(cenaId) ?? null;
  });

  useEffect(() => {
    if (!modoApi || !podeVisualizar || !cenaId || !obterTokenSessao()) {
      setBlobUrl(null);
      return;
    }

    const jaEmCache = cacheQuicklookUrl.get(cenaId);
    if (jaEmCache) {
      setBlobUrl(jaEmCache);
      return;
    }

    let cancelado = false;
    setBlobUrl(null);

    buscarQuicklookAutenticado(cenaId).then((url) => {
      if (!cancelado) {
        setBlobUrl(url);
      }
    });

    return () => {
      cancelado = true;
    };
  }, [modoApi, podeVisualizar, cenaId]);

  if (!cena || !podeVisualizar) return '';
  return blobUrl ?? gerarDataUrlPreviewCena(cena);
}
