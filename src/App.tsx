import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Polygon } from 'geojson';
import {
  CatalogMap,
  type AlertaSombraMapa,
  type AoiAtiva,
} from './components/CatalogMap';
import {
  CatalogSidebar,
  type FiltrosCatalogo,
} from './components/CatalogSidebar';
import { SceneDetailsPanel } from './components/SceneDetailsPanel';
import { TopBar } from './components/TopBar';
import {
  estaContaAtiva,
  filtrarCenasVisiveis,
  podeExecutarAcao,
  podeSincronizarCenaNoMapa,
} from './security/permissions';
import { sanitizarArquivoGeo } from './services/geoSanitizer';
import {
  anexarAlerta,
  anexarLog,
  gerarId,
  storageRepository,
} from './services/storage';
import {
  mapearParaStapiStatus,
  type BBox,
  type CenaSTAC,
  type CenaVisivelParaUsuario,
  type EstadoAplicacao,
  type PedidoImageamento,
} from './types/models';
import {
  aoiIntersectaCena,
  criarEnvelopeSombraAproximado,
  criarFeatureCollectionDeBBox,
  formatarBBox,
} from './utils/spatial';

interface NotificacaoToast {
  tipo: 'sucesso' | 'erro' | 'info';
  titulo: string;
  mensagem: string;
}

const FILTROS_INICIAIS: FiltrosCatalogo = {
  busca: '',
  dataInicio: '',
  dataFim: '',
  tipoSensor: 'TODOS',
  sistemaId: 'TODOS',
  classificacao: 'TODAS',
};

function periodoMesAnoIntersectaFiltro(
  periodoMesAno: string,
  dataInicio: string,
  dataFim: string
): boolean {
  const match = /^(\d{2})\/(\d{4})$/.exec(periodoMesAno.trim());
  if (!match) return true;

  const mes = Number(match[1]);
  const ano = Number(match[2]);
  const inicioMes = `${ano}-${String(mes).padStart(2, '0')}-01`;
  const ultimoDia = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
  const fimMes = `${ano}-${String(mes).padStart(2, '0')}-${String(ultimoDia).padStart(2, '0')}`;

  if (dataInicio && fimMes < dataInicio) return false;
  if (dataFim && inicioMes > dataFim) return false;
  return true;
}

export function App() {
  const [estado, setEstado] = useState<EstadoAplicacao>(() =>
    storageRepository.carregarEstado()
  );
  const [filtros, setFiltros] = useState<FiltrosCatalogo>(FILTROS_INICIAIS);
  const [aoi, setAoi] = useState<AoiAtiva | null>(null);
  const [cenaSelecionadaId, setCenaSelecionadaId] = useState<string | null>(null);
  const [cenaHoverId, setCenaHoverId] = useState<string | null>(null);
  const [enquadrarCenaTrigger, setEnquadrarCenaTrigger] = useState(0);
  const [sidebarRecolhida, setSidebarRecolhida] = useState(false);

  const [swipeAtivo, setSwipeAtivo] = useState(false);
  const [swipeEsquerdaId, setSwipeEsquerdaId] = useState<string>('BASEMAP');
  const [swipeDireitaId, setSwipeDireitaId] = useState<string>('');
  const [toast, setToast] = useState<NotificacaoToast | null>(null);

  const mostrarToast = useCallback((novo: NotificacaoToast) => {
    setToast(novo);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const duracao = toast.tipo === 'erro' ? 9000 : 5000;
    const timer = window.setTimeout(() => setToast(null), duracao);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const usuarioAtual = useMemo(
    () =>
      estado.usuarios.find((u) => u.id === estado.sessao_usuario_id) ??
      estado.usuarios[0] ??
      null,
    [estado.usuarios, estado.sessao_usuario_id]
  );

  const contaAtiva = useMemo(() => estaContaAtiva(usuarioAtual), [usuarioAtual]);

  const sistemasPorId = useMemo(
    () => new Map(estado.sistemas.map((s) => [s.id, s])),
    [estado.sistemas]
  );

  const cenasOriginaisPorId = useMemo(
    () => new Map(estado.cenas.map((c) => [c.id, c])),
    [estado.cenas]
  );

  const cenasVisiveis = useMemo(
    () => filtrarCenasVisiveis(usuarioAtual, estado.cenas),
    [usuarioAtual, estado.cenas]
  );

  const itensFiltrados = useMemo(() => {
    const termo = filtros.busca.trim().toLowerCase();

    return cenasVisiveis.filter((item) => {
      const cenaOriginal = cenasOriginaisPorId.get(
        item.modo === 'COMPLETO' ? item.cena.id : item.id
      );

      if (item.modo === 'DESCOBERTA_RESTRITA') {
        if (filtros.classificacao === 'ABERTA') return false;
        if (filtros.tipoSensor !== 'TODOS' && item.tipo_sensor !== filtros.tipoSensor) {
          return false;
        }
        // Não vaza sistema_id oculto ao filtrar por sistema específico
        if (filtros.sistemaId !== 'TODOS') return false;

        if (
          (filtros.dataInicio || filtros.dataFim) &&
          !periodoMesAnoIntersectaFiltro(
            item.periodo_mes_ano,
            filtros.dataInicio,
            filtros.dataFim
          )
        ) {
          return false;
        }

        if (termo) {
          const alvo = `${item.stac_id_mascarado} ${item.regiao_label} ${item.tipo_sensor} ${item.periodo_mes_ano}`.toLowerCase();
          if (!alvo.includes(termo)) return false;
        }

        if (aoi && cenaOriginal) {
          return aoiIntersectaCena(aoi.featureCollection, aoi.bbox, cenaOriginal);
        }

        return true;
      }

      const { cena } = item;

      if (filtros.classificacao !== 'TODAS' && cena.classificacao !== filtros.classificacao) {
        return false;
      }
      if (filtros.tipoSensor !== 'TODOS' && cena.tipo_sensor !== filtros.tipoSensor) {
        return false;
      }
      if (filtros.sistemaId !== 'TODOS' && cena.sistema_id !== filtros.sistemaId) {
        return false;
      }

      const dataIsoCurta = cena.data_aquisicao.slice(0, 10);
      if (filtros.dataInicio && dataIsoCurta < filtros.dataInicio) {
        return false;
      }
      if (filtros.dataFim && dataIsoCurta > filtros.dataFim) {
        return false;
      }

      if (termo) {
        const sys = sistemasPorId.get(cena.sistema_id);
        const alvo = `${cena.titulo} ${cena.stac_id} ${cena.regiao_label} ${cena.collection} ${cena.tipo_sensor} ${sys?.nome ?? ''} ${sys?.sigla ?? ''}`.toLowerCase();
        if (!alvo.includes(termo)) return false;
      }

      if (aoi) {
        return aoiIntersectaCena(aoi.featureCollection, aoi.bbox, cena);
      }

      return true;
    });
  }, [cenasVisiveis, cenasOriginaisPorId, filtros, aoi, sistemasPorId]);

  const cenasCompletasFiltradas = useMemo(
    () =>
      itensFiltrados.filter(
        (item): item is Extract<CenaVisivelParaUsuario, { modo: 'COMPLETO' }> =>
          item.modo === 'COMPLETO' && podeSincronizarCenaNoMapa(usuarioAtual, item.cena)
      ),
    [itensFiltrados, usuarioAtual]
  );

  const alertasSombraMapa = useMemo<AlertaSombraMapa[]>(() => {
    const lista: AlertaSombraMapa[] = [];
    for (const item of itensFiltrados) {
      if (item.modo !== 'DESCOBERTA_RESTRITA') continue;
      const original = cenasOriginaisPorId.get(item.id);
      if (!original) continue;
      lista.push({
        item,
        envelopeAproximado: criarEnvelopeSombraAproximado(original.bbox),
      });
    }
    return lista;
  }, [itensFiltrados, cenasOriginaisPorId]);

  const itemSelecionado = useMemo(
    () =>
      cenasCompletasFiltradas.find((c) => c.cena.id === cenaSelecionadaId) ?? null,
    [cenasCompletasFiltradas, cenaSelecionadaId]
  );

  const pedidosLiberacaoPorCenaId = useMemo(() => {
    const mapa: Record<string, string> = {};
    if (!usuarioAtual) return mapa;
    for (const pedido of estado.pedidos) {
      if (
        pedido.modalidade === 'LIBERACAO_ACESSO' &&
        pedido.solicitante_id === usuarioAtual.id &&
        pedido.cena_referencia_id &&
        pedido.status !== 'REJEITADO'
      ) {
        mapa[pedido.cena_referencia_id] = pedido.codigo;
      }
    }
    return mapa;
  }, [estado.pedidos, usuarioAtual]);

  // Limpa seleção se a cena selecionada deixar de estar visível/autorizada
  useEffect(() => {
    if (
      cenaSelecionadaId &&
      !cenasCompletasFiltradas.some((c) => c.cena.id === cenaSelecionadaId)
    ) {
      setCenaSelecionadaId(null);
    }
  }, [cenaSelecionadaId, cenasCompletasFiltradas]);

  // Garante que seletores do Swipe contenham apenas cenas autorizadas
  useEffect(() => {
    if (!contaAtiva || cenasCompletasFiltradas.length === 0) {
      setSwipeAtivo(false);
      setSwipeDireitaId('');
      setSwipeEsquerdaId('BASEMAP');
      return;
    }

    const idsPermitidos = new Set(cenasCompletasFiltradas.map((c) => c.cena.id));
    if (!swipeDireitaId || !idsPermitidos.has(swipeDireitaId)) {
      setSwipeDireitaId(cenasCompletasFiltradas[0].cena.id);
    }
    if (swipeEsquerdaId !== 'BASEMAP' && !idsPermitidos.has(swipeEsquerdaId)) {
      setSwipeEsquerdaId('BASEMAP');
    }
  }, [contaAtiva, cenasCompletasFiltradas, swipeDireitaId, swipeEsquerdaId]);

  const handleTrocarUsuario = (novoUsuarioId: string) => {
    const proximoUsuario = estado.usuarios.find((u) => u.id === novoUsuarioId);
    const res = storageRepository.atualizarEstado((atual) => {
      if (!atual.usuarios.some((u) => u.id === novoUsuarioId)) return atual;
      return {
        ...atual,
        sessao_usuario_id: novoUsuarioId,
      };
    });

    setEstado(res.estado);
    setCenaSelecionadaId(null);
    setCenaHoverId(null);
    setSwipeAtivo(false);

    if (
      proximoUsuario &&
      proximoUsuario.perfil === 'SOLICITANTE' &&
      proximoUsuario.escopo_descoberta_restrita === 'SILENCIOSO' &&
      proximoUsuario.cenas_restritas_autorizadas_ids.length === 0 &&
      filtros.classificacao === 'RESTRITA'
    ) {
      setFiltros((prev) => ({ ...prev, classificacao: 'TODAS' }));
    }

    if (proximoUsuario && !estaContaAtiva(proximoUsuario)) {
      mostrarToast({
        tipo: 'erro',
        titulo: `Conta ${proximoUsuario.status_conta} (fail-closed)`,
        mensagem:
          'Todas as consultas, footprints, downloads e solicitações foram bloqueados para esta sessão.',
      });
    } else if (proximoUsuario) {
      mostrarToast({
        tipo: 'info',
        titulo: 'Sessão alterada',
        mensagem: `Perfil ativo: ${proximoUsuario.nome}.`,
      });
    }
  };

  const handleResetarDemo = () => {
    const inicial = storageRepository.resetarParaSeed();
    setEstado(inicial);
    setFiltros(FILTROS_INICIAIS);
    setAoi(null);
    setCenaSelecionadaId(null);
    setCenaHoverId(null);
    setSwipeAtivo(false);
    setSwipeEsquerdaId('BASEMAP');
    setSwipeDireitaId('');
    mostrarToast({
      tipo: 'sucesso',
      titulo: 'Demo restaurada',
      mensagem: 'O estado inicial (seed.ts) foi recarregado no armazenamento local.',
    });
  };

  const handleAtualizarFiltros = (parcial: Partial<FiltrosCatalogo>) => {
    setFiltros((prev) => ({ ...prev, ...parcial }));
  };

  const handleDefinirAoiBBox = useCallback(
    (bbox: BBox) => {
      if (!usuarioAtual || !contaAtiva) return;

      const novaAoi: AoiAtiva = {
        tipo: 'BBOX',
        label: formatarBBox(bbox),
        bbox,
        featureCollection: criarFeatureCollectionDeBBox(bbox),
      };
      setAoi(novaAoi);

      const res = storageRepository.atualizarEstado((atual) =>
        anexarLog(atual, {
          usuario_id: usuarioAtual.id,
          usuario_nome: usuarioAtual.nome,
          usuario_perfil: usuarioAtual.perfil,
          acao: 'DEFINICAO_AOI_BBOX',
          recurso_tipo: 'CENA',
          recurso_id: 'aoi-bbox',
          resultado: 'SUCESSO',
          detalhes: `AOI retangular definida no mapa: ${formatarBBox(bbox)}.`,
        }).estado
      );
      setEstado(res.estado);

      mostrarToast({
        tipo: 'info',
        titulo: 'AOI aplicada',
        mensagem: `Filtro espacial ativo para o BBox ${formatarBBox(bbox)}.`,
      });
    },
    [usuarioAtual, contaAtiva, mostrarToast]
  );

  const handleImportarArquivoAoi = useCallback(
    async (arquivo: File) => {
      if (!usuarioAtual || !contaAtiva) return;

      const resultado = await sanitizarArquivoGeo(arquivo);

      if (!resultado.ok) {
        const res = storageRepository.atualizarEstado((atual) => {
          const { estado: comLog, log } = anexarLog(atual, {
            usuario_id: usuarioAtual.id,
            usuario_nome: usuarioAtual.nome,
            usuario_perfil: usuarioAtual.perfil,
            acao: 'UPLOAD_AOI_BLOQUEADO',
            recurso_tipo: 'UPLOAD',
            recurso_id: resultado.nomeArquivo,
            resultado: 'BLOQUEADO',
            detalhes: `[${resultado.codigoErro}] ${resultado.motivo}${
              resultado.detalhesSeguranca ? ` (${resultado.detalhesSeguranca})` : ''
            }`,
          });

          return anexarAlerta(comLog, {
            tipo: 'UPLOAD_MALICIOSO_BLOQUEADO',
            severidade: resultado.suspeitaMaliciosa ? 'CRITICA' : 'MEDIA',
            ator_id: usuarioAtual.id,
            ator_nome: usuarioAtual.nome,
            recurso_id: resultado.nomeArquivo,
            resumo: `Upload rejeitado pelo geoSanitizer (${resultado.codigoErro}): ${resultado.motivo}`,
            log_ids_relacionados: [log.id],
          }).estado;
        });

        setEstado(res.estado);
        mostrarToast({
          tipo: 'erro',
          titulo: `Upload bloqueado (${resultado.codigoErro})`,
          mensagem: `${resultado.motivo} Renderização no mapa impedida e evento registrado na auditoria ETIR.`,
        });
        return;
      }

      setAoi({
        tipo: 'UPLOAD',
        label: `${resultado.nomeArquivo} (${resultado.totalGeometrias} geom.)`,
        bbox: resultado.bbox,
        featureCollection: resultado.featureCollection,
      });

      const res = storageRepository.atualizarEstado((atual) =>
        anexarLog(atual, {
          usuario_id: usuarioAtual.id,
          usuario_nome: usuarioAtual.nome,
          usuario_perfil: usuarioAtual.perfil,
          acao: 'UPLOAD_AOI_SANITIZADO',
          recurso_tipo: 'UPLOAD',
          recurso_id: resultado.nomeArquivo,
          resultado: 'SUCESSO',
          detalhes: `Arquivo ${resultado.formato} validado (${resultado.totalGeometrias} geometria(s), ${resultado.totalVertices} vértice(s)).`,
        }).estado
      );

      setEstado(res.estado);
      mostrarToast({
        tipo: 'sucesso',
        titulo: 'AOI importada e sanitizada',
        mensagem: `${resultado.nomeArquivo} carregado (${resultado.totalGeometrias} geometria(s), ${resultado.totalVertices} vértice(s)).`,
      });
    },
    [usuarioAtual, contaAtiva, mostrarToast]
  );

  const handleSolicitarLiberacao = useCallback(
    (cenaId: string) => {
      const cena: CenaSTAC | undefined = cenasOriginaisPorId.get(cenaId);
      const decisao = podeExecutarAcao(usuarioAtual, 'SOLICITAR_LIBERACAO_CENA', {
        cena,
      });

      if (!decisao.permitido || !usuarioAtual || !cena) {
        const resNegado = storageRepository.atualizarEstado((atual) => {
          const atorId = usuarioAtual?.id ?? 'sessao-ausente';
          const atorNome = usuarioAtual?.nome ?? 'Sessão inválida';
          const atorPerfil = usuarioAtual?.perfil ?? 'SOLICITANTE';

          const { estado: comLog, log } = anexarLog(atual, {
            usuario_id: atorId,
            usuario_nome: atorNome,
            usuario_perfil: atorPerfil,
            acao: 'SOLICITACAO_LIBERACAO_NEGADA',
            recurso_tipo: 'CENA',
            recurso_id: cenaId,
            resultado: 'NEGADO',
            detalhes: decisao.motivo,
          });

          if (decisao.gerar_alerta_etir && decisao.tipo_alerta) {
            return anexarAlerta(comLog, {
              tipo: decisao.tipo_alerta,
              severidade: 'ALTA',
              ator_id: atorId,
              ator_nome: atorNome,
              recurso_id: cenaId,
              resumo: decisao.motivo,
              log_ids_relacionados: [log.id],
            }).estado;
          }

          return comLog;
        });

        setEstado(resNegado.estado);
        mostrarToast({
          tipo: 'erro',
          titulo: 'Ação não autorizada',
          mensagem: decisao.motivo,
        });
        return;
      }

      const pedidoExistente = estado.pedidos.find(
        (p) =>
          p.modalidade === 'LIBERACAO_ACESSO' &&
          p.solicitante_id === usuarioAtual.id &&
          p.cena_referencia_id === cena.id &&
          p.status !== 'REJEITADO'
      );

      if (pedidoExistente) {
        const resReiteracao = storageRepository.atualizarEstado((atual) =>
          anexarLog(atual, {
            usuario_id: usuarioAtual.id,
            usuario_nome: usuarioAtual.nome,
            usuario_perfil: usuarioAtual.perfil,
            acao: 'REITERACAO_LIBERACAO_CENA',
            recurso_tipo: 'PEDIDO',
            recurso_id: pedidoExistente.id,
            resultado: 'SUCESSO',
            detalhes: `Reiteração de liberação para cena RESTRITA registrada no protocolo ${pedidoExistente.codigo}.`,
          }).estado
        );
        setEstado(resReiteracao.estado);
        mostrarToast({
          tipo: 'info',
          titulo: `Protocolo ${pedidoExistente.codigo} já aberto`,
          mensagem:
            'Reiteração registrada na auditoria enquanto a solicitação aguarda análise do COPE.',
        });
        return;
      }

      const agoraIso = new Date().toISOString();
      const envelope = criarEnvelopeSombraAproximado(cena.bbox);
      const aoiAprox = criarFeatureCollectionDeBBox(envelope).features[0]
        .geometry as Polygon;

      let codigoGerado = '';
      const resNovo = storageRepository.atualizarEstado((atual) => {
        const seq = String(atual.pedidos.length + 1).padStart(4, '0');
        codigoGerado = `COPE-2026-${seq}`;

        const novoPedido: PedidoImageamento = {
          id: gerarId('ped'),
          codigo: codigoGerado,
          modalidade: 'LIBERACAO_ACESSO',
          stapi_order_status: mapearParaStapiStatus('AGUARDANDO_LIBERACAO'),
          solicitante_id: usuarioAtual.id,
          titulo: `Solicitação de liberação — Cena RESTRITA (${cena.regiao_label})`,
          descricao:
            'Solicitação originada via Alerta Sombra no Catálogo Unificado.',
          aoi_geojson: aoiAprox,
          bbox: envelope,
          tipo_sensor: cena.tipo_sensor,
          janela_inicio: agoraIso,
          janela_fim: agoraIso,
          prioridade: 'ALTA',
          status: 'AGUARDANDO_LIBERACAO',
          cena_referencia_id: cena.id,
          cenas_vinculadas_ids: [],
          duplicidade_detectada: true,
          liberacao_acesso_aprovada: false,
          criado_em: agoraIso,
          atualizado_em: agoraIso,
          historico: [
            {
              id: gerarId('ev'),
              timestamp: agoraIso,
              ator_id: usuarioAtual.id,
              ator_nome: usuarioAtual.nome,
              ator_perfil: usuarioAtual.perfil,
              acao: 'SOLICITACAO_LIBERACAO_CRIADA',
              detalhes:
                'Solicitação simulada registrada pelo Alerta Sombra para análise do Engenheiro COPE.',
              status_novo: 'AGUARDANDO_LIBERACAO',
            },
          ],
        };

        const comPedido: EstadoAplicacao = {
          ...atual,
          pedidos: [novoPedido, ...atual.pedidos],
        };

        return anexarLog(comPedido, {
          usuario_id: usuarioAtual.id,
          usuario_nome: usuarioAtual.nome,
          usuario_perfil: usuarioAtual.perfil,
          acao: 'SOLICITACAO_LIBERACAO_CENA',
          recurso_tipo: 'CENA',
          recurso_id: cena.id,
          resultado: 'SUCESSO',
          detalhes: `Solicitação ${codigoGerado} registrada para liberação de acesso à cena RESTRITA (${cena.regiao_label}).`,
        }).estado;
      });

      setEstado(resNovo.estado);
      mostrarToast({
        tipo: 'sucesso',
        titulo: 'Solicitação enviada ao COPE',
        mensagem: `Protocolo ${codigoGerado} registrado localmente e gravado na trilha de auditoria.`,
      });
    },
    [cenasOriginaisPorId, usuarioAtual, estado.pedidos, mostrarToast]
  );

  const handleSelecionarCena = useCallback(
    (cenaId: string | null) => {
      if (!cenaId) {
        setCenaSelecionadaId(null);
        return;
      }
      const cena = cenasOriginaisPorId.get(cenaId);
      if (!cena || !podeSincronizarCenaNoMapa(usuarioAtual, cena)) {
        return;
      }
      setCenaSelecionadaId(cenaId);
    },
    [cenasOriginaisPorId, usuarioAtual]
  );

  const handleCentralizarCena = useCallback(
    (cenaId: string) => {
      const cena = cenasOriginaisPorId.get(cenaId);
      if (!cena || !podeSincronizarCenaNoMapa(usuarioAtual, cena)) return;
      setCenaSelecionadaId(cenaId);
      setEnquadrarCenaTrigger((n) => n + 1);
    },
    [cenasOriginaisPorId, usuarioAtual]
  );

  const handleCompararNoSwipe = useCallback(
    (cenaId: string) => {
      const itemAlvo = cenasCompletasFiltradas.find((c) => c.cena.id === cenaId);
      if (!itemAlvo) return;

      const outraCena = cenasCompletasFiltradas.find((c) => c.cena.id !== cenaId);
      setSwipeDireitaId(cenaId);
      setSwipeEsquerdaId(outraCena ? outraCena.cena.id : 'BASEMAP');
      setSwipeAtivo(true);
    },
    [cenasCompletasFiltradas]
  );

  const handleAlternarSwipe = useCallback(
    (ativo: boolean) => {
      if (!ativo) {
        setSwipeAtivo(false);
        return;
      }
      if (!contaAtiva || cenasCompletasFiltradas.length === 0) return;

      const direita =
        cenaSelecionadaId &&
        cenasCompletasFiltradas.some((c) => c.cena.id === cenaSelecionadaId)
          ? cenaSelecionadaId
          : cenasCompletasFiltradas[0].cena.id;

      const outra = cenasCompletasFiltradas.find((c) => c.cena.id !== direita);
      setSwipeDireitaId(direita);
      setSwipeEsquerdaId(outra ? outra.cena.id : 'BASEMAP');
      setSwipeAtivo(true);
    },
    [contaAtiva, cenasCompletasFiltradas, cenaSelecionadaId]
  );

  return (
    <div className="eo-app-shell">
      <TopBar
        usuarios={estado.usuarios}
        usuarioAtual={usuarioAtual}
        onTrocarUsuario={handleTrocarUsuario}
        onResetarDemo={handleResetarDemo}
        totalCenasVisiveis={cenasVisiveis.length}
      />

      <main className="eo-workspace">
        <CatalogSidebar
          usuarioAtual={usuarioAtual}
          contaAtiva={contaAtiva}
          sistemas={estado.sistemas}
          itensFiltrados={itensFiltrados}
          totalVisiveisSemFiltro={cenasVisiveis.length}
          filtros={filtros}
          onAtualizarFiltros={handleAtualizarFiltros}
          onLimparFiltros={() => setFiltros(FILTROS_INICIAIS)}
          aoiResumo={
            aoi ? { tipo: aoi.tipo, label: aoi.label, bbox: aoi.bbox } : null
          }
          onLimparAoi={() => setAoi(null)}
          cenaSelecionadaId={cenaSelecionadaId}
          cenaHoverId={cenaHoverId}
          onHoverCena={setCenaHoverId}
          onSelecionarCena={(id) => handleSelecionarCena(id)}
          onSolicitarLiberacao={handleSolicitarLiberacao}
          pedidosLiberacaoPorCenaId={pedidosLiberacaoPorCenaId}
          onCompararNoSwipe={handleCompararNoSwipe}
          recolhido={sidebarRecolhida}
          onAlternarRecolhido={() => setSidebarRecolhida((r) => !r)}
        />

        <div className="eo-map-region">
          <CatalogMap
            usuarioAtual={usuarioAtual}
            contaAtiva={contaAtiva}
            cenasCompletas={cenasCompletasFiltradas}
            alertasSombra={alertasSombraMapa}
            cenaSelecionadaId={cenaSelecionadaId}
            cenaHoverId={cenaHoverId}
            onHoverCena={setCenaHoverId}
            onSelecionarCena={handleSelecionarCena}
            onSolicitarLiberacao={handleSolicitarLiberacao}
            pedidosLiberacaoPorCenaId={pedidosLiberacaoPorCenaId}
            aoi={aoi}
            onDefinirAoiBBox={handleDefinirAoiBBox}
            onImportarArquivoAoi={handleImportarArquivoAoi}
            onLimparAoi={() => setAoi(null)}
            swipeAtivo={swipeAtivo}
            swipeEsquerdaId={swipeEsquerdaId}
            swipeDireitaId={swipeDireitaId}
            onAlternarSwipe={handleAlternarSwipe}
            onAlterarSwipeEsquerda={setSwipeEsquerdaId}
            onAlterarSwipeDireita={setSwipeDireitaId}
            enquadrarCenaTrigger={enquadrarCenaTrigger}
          />

          <SceneDetailsPanel
            usuarioAtual={usuarioAtual}
            item={itemSelecionado}
            sistema={
              itemSelecionado
                ? sistemasPorId.get(itemSelecionado.cena.sistema_id)
                : undefined
            }
            onFechar={() => setCenaSelecionadaId(null)}
            onCentralizarMapa={handleCentralizarCena}
            onCompararNoSwipe={handleCompararNoSwipe}
          />
        </div>
      </main>

      {toast && (
        <div
          className={`toast-banner toast-${toast.tipo}`}
          role={toast.tipo === 'erro' ? 'alert' : 'status'}
        >
          <div className="toast-content">
            <strong>{toast.titulo}</strong>
            <span>{toast.mensagem}</span>
          </div>
          <button
            type="button"
            className="btn-icon-subtle"
            onClick={() => setToast(null)}
            aria-label="Fechar notificação"
          >
            ✕
          </button>
        </div>
      )}
    </div>
  );
}
