import { useEffect, useState } from 'react';
import { podeVisualizarMiniatura } from '../security/permissions';
import type {
  CenaVisivelParaUsuario,
  SistemaEspacial,
  Usuario,
} from '../types/models';
import {
  formatarDataHoraPtBr,
  gerarDataUrlPreviewCena,
  LABEL_SENSOR,
} from '../utils/scenePreview';
import { formatarBBox } from '../utils/spatial';

interface SceneDetailsPanelProps {
  usuarioAtual: Usuario | null;
  item: Extract<CenaVisivelParaUsuario, { modo: 'COMPLETO' }> | null;
  sistema?: SistemaEspacial;
  onFechar: () => void;
  onCentralizarMapa: (cenaId: string) => void;
  onCompararNoSwipe: (cenaId: string) => void;
  onAbrirEntregas: (cenaId: string) => void;
}

export function SceneDetailsPanel({
  usuarioAtual,
  item,
  sistema,
  onFechar,
  onCentralizarMapa,
  onCompararNoSwipe,
  onAbrirEntregas,
}: SceneDetailsPanelProps) {
  const [copiado, setCopiado] = useState(false);

  useEffect(() => {
    setCopiado(false);
  }, [item?.cena.id]);

  if (!item || !podeVisualizarMiniatura(usuarioAtual, item.cena)) {
    return null;
  }

  const { cena } = item;
  const checksum = cena.assets.visual['file:checksum'] || cena.sha256_mock;

  const handleCopiarSha = async () => {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(checksum);
      } else {
        const temp = document.createElement('textarea');
        temp.value = checksum;
        temp.setAttribute('readonly', '');
        temp.style.position = 'fixed';
        temp.style.opacity = '0';
        document.body.appendChild(temp);
        temp.select();
        document.execCommand('copy');
        document.body.removeChild(temp);
      }
      setCopiado(true);
      window.setTimeout(() => setCopiado(false), 2200);
    } catch {
      setCopiado(false);
    }
  };

  return (
    <aside className="scene-details-drawer" aria-label="Detalhes STAC da cena selecionada">
      <div className="details-header">
        <div>
          <div className="details-badges-row">
            <span
              className={`badge-eo ${
                cena.classificacao === 'ABERTA' ? 'badge-open' : 'badge-restricted'
              }`}
            >
              {cena.classificacao}
            </span>
            <span className="badge-eo badge-sensor">{LABEL_SENSOR[cena.tipo_sensor]}</span>
            <span className="badge-eo badge-stac mono">STAC {cena.stac_version}</span>
          </div>
          <h2 className="details-title">{cena.titulo}</h2>
          <div className="details-stac-id mono">
            {cena.stac_id} · {cena.collection}
          </div>
        </div>

        <button
          type="button"
          className="btn-icon-subtle"
          onClick={onFechar}
          aria-label="Fechar detalhes da cena"
        >
          ✕
        </button>
      </div>

      <img
        src={gerarDataUrlPreviewCena(cena)}
        alt={`Pré-visualização simulada de ${cena.stac_id}`}
        className="details-preview-img"
      />

      <dl className="details-meta-grid">
        <div className="details-meta-cell">
          <dt>Região</dt>
          <dd>{cena.regiao_label}</dd>
        </div>
        <div className="details-meta-cell">
          <dt>Aquisição (datetime)</dt>
          <dd>{formatarDataHoraPtBr(cena.properties.datetime)}</dd>
        </div>
        <div className="details-meta-cell">
          <dt>Sistema espacial</dt>
          <dd>
            {sistema ? `${sistema.sigla} — ${sistema.nome}` : cena.properties['cope:sistema_id']}
          </dd>
        </div>
        <div className="details-meta-cell">
          <dt>Espectro / Banda</dt>
          <dd>{sistema ? sistema.banda_ou_espectro : 'Não informado'}</dd>
        </div>
        <div className="details-meta-cell">
          <dt>GSD (Resolução)</dt>
          <dd>{cena.properties.gsd} m</dd>
        </div>
        <div className="details-meta-cell">
          <dt>Cobertura de nuvens</dt>
          <dd>
            {cena.properties['eo:cloud_cover'] !== undefined
              ? `${cena.properties['eo:cloud_cover']}%`
              : 'N/A (Sensor SAR)'}
          </dd>
        </div>
        <div className="details-meta-cell">
          <dt>Tamanho do asset</dt>
          <dd>{cena.tamanho_mb.toFixed(1)} MB</dd>
        </div>
        <div className="details-meta-cell">
          <dt>BBox (EPSG:4326)</dt>
          <dd className="mono">{formatarBBox(cena.bbox)}</dd>
        </div>
      </dl>

      <div className="details-asset-info">
        <span className="details-asset-label">Asset principal STAC:</span>
        <span className="mono">{cena.assets.visual.type}</span>
      </div>

      <div className="checksum-box">
        <div className="checksum-header">
          <span className="checksum-label">Integridade · file:checksum (sha256_mock)</span>
          <button type="button" className="btn-copy-sha" onClick={handleCopiarSha}>
            {copiado ? 'Copiado!' : 'Copiar SHA-256'}
          </button>
        </div>
        <code className="checksum-value mono">{checksum}</code>
      </div>

      <button
        type="button"
        className="btn-details-delivery"
        disabled={!item.pode_baixar && !item.pode_recortar && !item.pode_ftp}
        onClick={() => onAbrirEntregas(cena.id)}
      >
        Entregas Otimizadas (Download / Clip &amp; Ship / FTP)
      </button>

      <div className="details-actions-row">
        <button
          type="button"
          className="btn-details-primary"
          onClick={() => onCentralizarMapa(cena.id)}
        >
          Centralizar no mapa
        </button>
        <button
          type="button"
          className="btn-details-secondary"
          onClick={() => onCompararNoSwipe(cena.id)}
        >
          Comparar no Swipe
        </button>
      </div>
    </aside>
  );
}
