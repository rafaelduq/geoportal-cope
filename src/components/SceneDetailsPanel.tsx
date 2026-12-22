import { useEffect, useState } from 'react';
import {
  podeAlterarClassificacaoCena,
  podeVisualizarMiniatura,
} from '../security/permissions';
import type {
  CenaVisivelParaUsuario,
  ClassificacaoCena,
  RetornoOperacaoUI,
  SistemaEspacial,
  Usuario,
} from '../types/models';
import { useQuicklookCena } from '../services/authenticatedMedia';
import {
  formatarDataHoraPtBr,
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
  onAlterarClassificacaoCena?: (
    cenaId: string,
    novaClassificacao: ClassificacaoCena,
    motivo: string
  ) => RetornoOperacaoUI;
}

export function SceneDetailsPanel({
  usuarioAtual,
  item,
  sistema,
  onFechar,
  onCentralizarMapa,
  onCompararNoSwipe,
  onAbrirEntregas,
  onAlterarClassificacaoCena,
}: SceneDetailsPanelProps) {
  const [copiado, setCopiado] = useState(false);
  const [formClassificacaoAberto, setFormClassificacaoAberto] = useState(false);
  const [motivoReclassificacao, setMotivoReclassificacao] = useState('');
  const [erroReclassificacao, setErroReclassificacao] = useState<string | null>(null);
  const [enviandoReclassificacao, setEnviandoReclassificacao] = useState(false);

  useEffect(() => {
    setCopiado(false);
  }, [item?.cena.id]);

  useEffect(() => {
    setFormClassificacaoAberto(false);
    setMotivoReclassificacao('');
    setErroReclassificacao(null);
  }, [item?.cena.id, item?.cena.classificacao]);

  const podeVerQuicklook = Boolean(
    item && podeVisualizarMiniatura(usuarioAtual, item.cena)
  );
  const previewSrc = useQuicklookCena(item?.cena ?? null, podeVerQuicklook);

  if (!item || !podeVerQuicklook) {
    return null;
  }

  const { cena } = item;
  const checksum = cena.assets.visual['file:checksum'] || cena.sha256_mock;
  const novaClassificacaoAlvo: ClassificacaoCena =
    cena.classificacao === 'ABERTA' ? 'RESTRITA' : 'ABERTA';
  // Controle exibido exclusivamente para perfil ADMIN com conta ATIVA (double-check)
  const podeReclassificar = Boolean(
    onAlterarClassificacaoCena &&
      item.pode_alterar_classificacao &&
      podeAlterarClassificacaoCena(usuarioAtual)
  );

  const handleConfirmarReclassificacao = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (enviandoReclassificacao) return;
    setErroReclassificacao(null);

    if (!onAlterarClassificacaoCena) return;

    const motivoLimpo = motivoReclassificacao.trim();
    if (motivoLimpo.length < 10) {
      setErroReclassificacao(
        'Informe o motivo obrigatório da reclassificação (mínimo de 10 caracteres).'
      );
      return;
    }

    setEnviandoReclassificacao(true);
    try {
      const res = await Promise.resolve(
        onAlterarClassificacaoCena(
          cena.id,
          novaClassificacaoAlvo,
          motivoLimpo
        )
      );
      if (!res.ok) {
        setErroReclassificacao(
          res.erro ?? 'Não foi possível alterar a classificação da cena.'
        );
        return;
      }

      setFormClassificacaoAberto(false);
      setMotivoReclassificacao('');
      setErroReclassificacao(null);
    } finally {
      setEnviandoReclassificacao(false);
    }
  };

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
        src={previewSrc}
        alt={`Pré-visualização da cena ${cena.stac_id}`}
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

      {podeReclassificar && (
        <section
          className="governance-box"
          aria-label="Classificação de acesso da cena (exclusivo ADMIN)"
        >
          <div className="governance-header">
            <span className="governance-title">
              Classificação de Acesso da Cena (Governança ADMIN)
            </span>
            <span
              className={`badge-eo ${
                cena.classificacao === 'ABERTA' ? 'badge-open' : 'badge-restricted'
              }`}
            >
              Atual: {cena.classificacao}
            </span>
          </div>

          {!formClassificacaoAberto ? (
            <button
              type="button"
              className="btn-card-action"
              onClick={() => {
                setErroReclassificacao(null);
                setFormClassificacaoAberto(true);
              }}
            >
              Reclassificar Cena ({cena.classificacao} → {novaClassificacaoAlvo})
            </button>
          ) : (
            <form className="governance-form" onSubmit={handleConfirmarReclassificacao}>
              <div className="inline-alert inline-alert-amber">
                Esta alteração será gravada na auditoria e gerará alerta de segurança ETIR
                (<code>TROCA_CLASSIFICACAO</code>).
              </div>

              <div className="filter-group">
                <label htmlFor={`motivo-reclass-${cena.id}`} className="filter-label">
                  Motivo obrigatório da reclassificação *
                </label>
                <textarea
                  id={`motivo-reclass-${cena.id}`}
                  className="eo-textarea"
                  rows={2}
                  placeholder="Ex.: Reavaliação de sigilo operacional conforme parecer técnico do COPE..."
                  value={motivoReclassificacao}
                  onChange={(e) => setMotivoReclassificacao(e.target.value)}
                  required
                />
              </div>

              {erroReclassificacao && (
                <div className="inline-alert inline-alert-error" role="alert">
                  {erroReclassificacao}
                </div>
              )}

              <div className="governance-actions">
                <button
                  type="submit"
                  className="btn-primary-compact"
                  disabled={
                    enviandoReclassificacao ||
                    motivoReclassificacao.trim().length < 10
                  }
                >
                  {enviandoReclassificacao
                    ? 'Reclassificando...'
                    : 'Confirmar Reclassificação'}
                </button>
                <button
                  type="button"
                  className="btn-card-action"
                  disabled={enviandoReclassificacao}
                  onClick={() => {
                    setFormClassificacaoAberto(false);
                    setMotivoReclassificacao('');
                    setErroReclassificacao(null);
                  }}
                >
                  Cancelar
                </button>
              </div>
            </form>
          )}
        </section>
      )}
    </aside>
  );
}
