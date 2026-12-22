import { useEffect, useMemo, useState } from 'react';
import type {
  CenaSTAC,
  ClassificacaoCena,
  PedidoImageamento,
  RetornoOperacaoUI,
  SistemaEspacial,
  Usuario,
} from '../types/models';
import {
  estimarTamanhoCenaMb,
  gerarSha256MockDeterministico,
  simularMeteorologiaPorBBox,
  sugerirStacIdIngestao,
} from '../utils/copeDecisionSupport';
import { LABEL_SENSOR } from '../utils/scenePreview';
import { formatarBBox } from '../utils/spatial';

export interface DadosIngestaoSimulada {
  sistemaId: string;
  stacId: string;
  titulo: string;
  regiaoLabel: string;
  classificacao: ClassificacaoCena;
  origemRestricao?: string;
  nuvensPct: number | null;
  tamanhoMb: number;
  autorizarSolicitante: boolean;
  observacao?: string;
}

interface SimulatedIngestionModalProps {
  aberto: boolean;
  pedido: PedidoImageamento | null;
  solicitante?: Usuario;
  sistemas: SistemaEspacial[];
  cenasExistentes: CenaSTAC[];
  sistemaInicialId?: string;
  onFechar: () => void;
  onConfirmarIngestao: (
    pedidoId: string,
    dados: DadosIngestaoSimulada
  ) => RetornoOperacaoUI;
}

export function SimulatedIngestionModal({
  aberto,
  pedido,
  solicitante,
  sistemas,
  cenasExistentes,
  sistemaInicialId,
  onFechar,
  onConfirmarIngestao,
}: SimulatedIngestionModalProps) {
  const sistemasAtivos = useMemo(
    () => sistemas.filter((s) => s.ativo),
    [sistemas]
  );

  const [sistemaId, setSistemaId] = useState('');
  const [stacId, setStacId] = useState('');
  const [titulo, setTitulo] = useState('');
  const [regiaoLabel, setRegiaoLabel] = useState('');
  const [classificacao, setClassificacao] = useState<ClassificacaoCena>('ABERTA');
  const [autorizarSolicitante, setAutorizarSolicitante] = useState(true);
  const [nuvensPct, setNuvensPct] = useState(6);
  const [tamanhoMb, setTamanhoMb] = useState(320);
  const [observacao, setObservacao] = useState('');
  const [origemRestricao, setOrigemRestricao] = useState('CONTROLE_OPERACIONAL_COPE');
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    if (!aberto || !pedido) return;

    const sistemaPadrao =
      sistemasAtivos.find((s) => s.id === sistemaInicialId) ??
      sistemasAtivos.find((s) => s.id === pedido.sistema_preferencial_id) ??
      sistemasAtivos.find((s) => s.tipo_sensor === pedido.tipo_sensor) ??
      sistemasAtivos[0];

    setSistemaId(sistemaPadrao?.id ?? '');
    setStacId(
      sistemaPadrao ? sugerirStacIdIngestao(sistemaPadrao, cenasExistentes) : ''
    );
    setTitulo(pedido.titulo);
    setRegiaoLabel(simularMeteorologiaPorBBox(pedido.bbox).regiaoClimatica);
    setClassificacao('ABERTA');
    setAutorizarSolicitante(true);
    setNuvensPct(pedido.max_nuvens_pct !== undefined ? Math.min(6, pedido.max_nuvens_pct) : 6);
    setTamanhoMb(
      sistemaPadrao
        ? estimarTamanhoCenaMb(pedido.bbox, sistemaPadrao.resolucao_m)
        : 320
    );
    setObservacao('');
    setErro(null);
  }, [aberto, pedido, sistemaInicialId, sistemasAtivos, cenasExistentes]);

  useEffect(() => {
    if (!aberto) return;
    const handleKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onFechar();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [aberto, onFechar]);

  const sistemaSelecionado = useMemo(
    () => sistemasAtivos.find((s) => s.id === sistemaId),
    [sistemasAtivos, sistemaId]
  );

  const checksumPreview = useMemo(() => {
    if (!pedido || !sistemaSelecionado) return '';
    const idNormalizado = stacId.trim().toUpperCase() || 'NOVO_ITEM';
    return gerarSha256MockDeterministico(
      `${idNormalizado}|${pedido.codigo}|${sistemaSelecionado.id}|${pedido.bbox.join(',')}|${tamanhoMb}`
    );
  }, [pedido, sistemaSelecionado, stacId, tamanhoMb]);

  if (!aberto || !pedido) return null;

  const handleTrocarSistema = (novoId: string) => {
    setSistemaId(novoId);
    const sys = sistemasAtivos.find((s) => s.id === novoId);
    if (sys) {
      setStacId(sugerirStacIdIngestao(sys, cenasExistentes));
      setTamanhoMb(estimarTamanhoCenaMb(pedido.bbox, sys.resolucao_m));
    }
  };

  const handleSubmit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (enviando) return;
    setErro(null);

    if (!sistemaSelecionado) {
      setErro('Selecione um sistema espacial ativo para catalogar a cena.');
      return;
    }

    const stacIdLimpo = stacId.trim().toUpperCase();
    if (stacIdLimpo.length < 4) {
      setErro('Informe um identificador STAC válido (mínimo 4 caracteres).');
      return;
    }

    if (cenasExistentes.some((c) => c.stac_id.toUpperCase() === stacIdLimpo)) {
      setErro(`O identificador STAC "${stacIdLimpo}" já existe no acervo.`);
      return;
    }

    if (titulo.trim().length < 5) {
      setErro('Informe o título da cena catalogada (mínimo 5 caracteres).');
      return;
    }

    if (regiaoLabel.trim().length < 3) {
      setErro('Informe a região / recorte geográfico da cena.');
      return;
    }

    const tamanhoValido = Number(tamanhoMb);
    if (!Number.isFinite(tamanhoValido) || tamanhoValido < 10 || tamanhoValido > 5000) {
      setErro('O tamanho estimado do produto deve estar entre 10 MB e 5000 MB.');
      return;
    }

    const nuvensValor =
      sistemaSelecionado.tipo_sensor === 'SAR'
        ? null
        : Math.max(0, Math.min(100, Math.round(Number(nuvensPct) || 0)));

    setEnviando(true);
    try {
      const res = await Promise.resolve(
        onConfirmarIngestao(pedido.id, {
          sistemaId: sistemaSelecionado.id,
          stacId: stacIdLimpo,
          titulo: titulo.trim(),
          regiaoLabel: regiaoLabel.trim(),
          classificacao,
          origemRestricao:
            classificacao === 'RESTRITA'
              ? origemRestricao.trim() || 'CONTROLE_OPERACIONAL_COPE'
              : undefined,
          nuvensPct: nuvensValor,
          tamanhoMb: tamanhoValido,
          autorizarSolicitante:
            classificacao === 'RESTRITA' ? autorizarSolicitante : false,
          observacao: observacao.trim() || undefined,
        })
      );

      if (!res.ok) {
        setErro(res.erro ?? 'Falha ao catalogar a cena simulada.');
        return;
      }

      onFechar();
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) onFechar();
      }}
    >
      <section
        className="modal-card modal-card-wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="titulo-modal-ingestao"
      >
        <header className="modal-header">
          <div>
            <div className="details-badges-row">
              <span className="badge-eo badge-protocolo mono">{pedido.codigo}</span>
              <span className="badge-eo badge-stac">EM_COLETA → ENTREGUE</span>
              <span className="badge-eo badge-sensor">Catalogação STAC 1.0.0</span>
            </div>
            <h2 id="titulo-modal-ingestao" className="modal-title">
              Simular Ingestão e Catalogar Nova Cena
            </h2>
          </div>
          <button
            type="button"
            className="btn-icon-subtle"
            onClick={onFechar}
            aria-label="Fechar modal de ingestão simulada"
          >
            ✕
          </button>
        </header>

        <form className="modal-body-scroll" onSubmit={handleSubmit}>
          <div className="inline-alert inline-alert-cyan">
            A nova cena <code>CenaSTAC</code> herdará a AOI / BBox do pedido{' '}
            <strong className="mono">{pedido.codigo}</strong> ({formatarBBox(pedido.bbox)}),
            receberá hash <code>sha256_mock</code> em <code>assets.visual[&apos;file:checksum&apos;]</code>{' '}
            e concluirá a ordem STAPI como <code>completed</code> (<code>ENTREGUE</code>).
          </div>

          <div className="form-grid-2">
            <div className="filter-group">
              <label htmlFor="ing-sistema" className="filter-label">
                Sistema Espacial de Atendimento *
              </label>
              <select
                id="ing-sistema"
                className="eo-select"
                value={sistemaId}
                onChange={(e) => handleTrocarSistema(e.target.value)}
                required
              >
                {sistemasAtivos.length === 0 ? (
                  <option value="">Nenhum sistema ativo disponível</option>
                ) : (
                  sistemasAtivos.map((sys) => (
                    <option key={sys.id} value={sys.id}>
                      {sys.sigla} — {sys.nome} ({LABEL_SENSOR[sys.tipo_sensor]} · {sys.resolucao_m} m)
                    </option>
                  ))
                )}
              </select>
            </div>

            <div className="filter-group">
              <label htmlFor="ing-stac-id" className="filter-label">
                Identificador STAC (stac_id) *
              </label>
              <input
                id="ing-stac-id"
                type="text"
                className="eo-input mono"
                value={stacId}
                onChange={(e) => setStacId(e.target.value)}
                placeholder="Ex.: SAR_COPE_2026_007"
                required
              />
            </div>
          </div>

          <div className="form-grid-2">
            <div className="filter-group">
              <label htmlFor="ing-titulo" className="filter-label">
                Título da Cena Catalogada *
              </label>
              <input
                id="ing-titulo"
                type="text"
                className="eo-input"
                value={titulo}
                onChange={(e) => setTitulo(e.target.value)}
                required
              />
            </div>

            <div className="filter-group">
              <label htmlFor="ing-regiao" className="filter-label">
                Região / Recorte Geográfico *
              </label>
              <input
                id="ing-regiao"
                type="text"
                className="eo-input"
                value={regiaoLabel}
                onChange={(e) => setRegiaoLabel(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="filter-group">
            <span className="filter-label">Classificação Inicial da Cena *</span>
            <div className="form-grid-2">
              <label className="mode-radio-card">
                <input
                  type="radio"
                  name="ing-classificacao"
                  checked={classificacao === 'ABERTA'}
                  onChange={() => setClassificacao('ABERTA')}
                />
                <div>
                  <strong>ABERTA</strong>
                  <span>Visível no acervo geral para todos os perfis com conta ativa.</span>
                </div>
              </label>

              <label className="mode-radio-card">
                <input
                  type="radio"
                  name="ing-classificacao"
                  checked={classificacao === 'RESTRITA'}
                  onChange={() => setClassificacao('RESTRITA')}
                />
                <div>
                  <strong>RESTRITA</strong>
                  <span>
                    Protegida conforme política de acesso; exige autorização pontual para
                    solicitantes.
                  </span>
                </div>
              </label>
            </div>
          </div>

          {classificacao === 'RESTRITA' && (
            <>
              <div className="filter-group">
                <label htmlFor="ing-origem-restricao" className="filter-label">
                  Origem da restrição
                </label>
                <input
                  id="ing-origem-restricao"
                  type="text"
                  className="eo-input"
                  value={origemRestricao}
                  onChange={(e) => setOrigemRestricao(e.target.value)}
                  placeholder="CONTROLE_OPERACIONAL_COPE"
                />
              </div>
              <label className="mode-radio-card">
                <input
                  type="checkbox"
                  checked={autorizarSolicitante}
                  onChange={(e) => setAutorizarSolicitante(e.target.checked)}
                />
                <div>
                  <strong>
                    Autorizar acesso pontual imediato desta cena RESTRITA ao solicitante do pedido
                    (<code>cenas_restritas_autorizadas_ids</code>)
                  </strong>
                  <span>
                    Disponibiliza a entrega para{' '}
                    <strong>{solicitante?.nome ?? 'o solicitante'}</strong> mantendo a cena protegida
                    para os demais usuários.
                  </span>
                </div>
              </label>
            </>
          )}

          <div className="form-grid-2">
            <div className="filter-group">
              <label htmlFor="ing-nuvens" className="filter-label">
                Cobertura de Nuvens Medida (%)
              </label>
              {sistemaSelecionado?.tipo_sensor === 'SAR' ? (
                <div className="sensor-sar-note">
                  N/A — Sensor SAR todo-tempo (<code>nuvens_pct = null</code>).
                </div>
              ) : (
                <input
                  id="ing-nuvens"
                  type="number"
                  min={0}
                  max={100}
                  className="eo-input"
                  value={nuvensPct}
                  onChange={(e) =>
                    setNuvensPct(Math.max(0, Math.min(100, Number(e.target.value) || 0)))
                  }
                />
              )}
            </div>

            <div className="filter-group">
              <label htmlFor="ing-tamanho" className="filter-label">
                Tamanho Estimado do Produto (MB) *
              </label>
              <input
                id="ing-tamanho"
                type="number"
                min={10}
                max={5000}
                step="0.1"
                className="eo-input"
                value={tamanhoMb}
                onChange={(e) => setTamanhoMb(Number(e.target.value) || 0)}
                required
              />
            </div>
          </div>

          <div className="filter-group">
            <label htmlFor="ing-obs" className="filter-label">
              Observação de Ingestão / Controle de Qualidade (opcional)
            </label>
            <textarea
              id="ing-obs"
              className="eo-textarea"
              rows={2}
              placeholder="Ex.: Validação radiométrica e geométrica concluída sem artefatos."
              value={observacao}
              onChange={(e) => setObservacao(e.target.value)}
            />
          </div>

          <div className="checksum-box">
            <div className="checksum-header">
              <span className="checksum-label">
                Integridade Prévia · file:checksum (sha256_mock)
              </span>
              <span className="muted-note mono">BBox: {formatarBBox(pedido.bbox)}</span>
            </div>
            <code className="checksum-value mono">
              {checksumPreview || 'Selecione um sistema espacial para calcular o checksum.'}
            </code>
          </div>

          {erro && (
            <div className="inline-alert inline-alert-error" role="alert">
              {erro}
            </div>
          )}

          <footer className="modal-footer modal-footer-inline">
            <button type="button" className="btn-card-action" disabled={enviando} onClick={onFechar}>
              Cancelar
            </button>
            <button
              type="submit"
              className="btn-primary-solid"
              disabled={!sistemaSelecionado || enviando}
            >
              {enviando
                ? 'Catalogando cena...'
                : 'Catalogar Cena e Concluir (ENTREGUE)'}
            </button>
          </footer>
        </form>
      </section>
    </div>
  );
}
