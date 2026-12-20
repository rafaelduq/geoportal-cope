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
import {
  DeliveryModal,
  type ParametrosExecucaoEntrega,
  type ResultadoExecucaoEntrega,
} from './components/DeliveryModal';
import { MyOrdersView } from './components/MyOrdersView';
import {
  NewOrderModal,
  type DadosSubmissaoPedido,
  type ResultadoUploadAoiModal,
} from './components/NewOrderModal';
import { SceneDetailsPanel } from './components/SceneDetailsPanel';
import { TopBar, type AbaPrincipal } from './components/TopBar';
import {
  estaContaAtiva,
  filtrarCenasVisiveis,
  podeAcessarCenaCompleta,
  podeBaixarCena,
  podeExecutarAcao,
  podeRecortarCena,
  podeSincronizarCenaNoMapa,
  podeUsarFtpCena,
  podeVisualizarPedido,
  type AcaoSistema,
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
  type RegistroEntrega,
} from './types/models';
import {
  converterFeatureCollectionParaGeometria,
  converterGeometriaParaFeatureCollection,
  formatarDescricaoComOrgao,
} from './utils/antiduplicidade';
import {
  avaliarPicoExtracaoUsuario,
  LABEL_MODAL_ENTREGA,
} from './utils/deliveryCalculations';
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
  const [abaAtiva, setAbaAtiva] = useState<AbaPrincipal>('CATALOGO');
  const [novoPedidoModalAberto, setNovoPedidoModalAberto] = useState(false);
  const [entregaModalContexto, setEntregaModalContexto] = useState<{
    cenaId: string;
    aoiPreferencial?: { label: string; bbox: BBox };
    protocoloPedido?: string;
  } | null>(null);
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

  const pedidosVisiveis = useMemo(
    () => estado.pedidos.filter((p) => podeVisualizarPedido(usuarioAtual, p)),
    [estado.pedidos, usuarioAtual]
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

  // Limpa seleção e fecha modais protegidos se o usuário perder permissão
  useEffect(() => {
    if (
      cenaSelecionadaId &&
      !cenasCompletasFiltradas.some((c) => c.cena.id === cenaSelecionadaId)
    ) {
      setCenaSelecionadaId(null);
    }
  }, [cenaSelecionadaId, cenasCompletasFiltradas]);

  useEffect(() => {
    if (!contaAtiva) {
      setNovoPedidoModalAberto(false);
      setEntregaModalContexto(null);
      return;
    }
    if (entregaModalContexto) {
      const cenaAlvo = cenasOriginaisPorId.get(entregaModalContexto.cenaId);
      if (!cenaAlvo || !podeAcessarCenaCompleta(usuarioAtual, cenaAlvo)) {
        setEntregaModalContexto(null);
      }
    }
  }, [contaAtiva, entregaModalContexto, cenasOriginaisPorId, usuarioAtual]);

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
    setNovoPedidoModalAberto(false);
    setEntregaModalContexto(null);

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
    setAbaAtiva('CATALOGO');
    setNovoPedidoModalAberto(false);
    setEntregaModalContexto(null);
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

  const handleAbrirNovoPedido = useCallback(() => {
    const decisao = podeExecutarAcao(usuarioAtual, 'CRIAR_PEDIDO');
    if (!decisao.permitido) {
      const resNegado = storageRepository.atualizarEstado((atual) => {
        const atorId = usuarioAtual?.id ?? 'sessao-ausente';
        const atorNome = usuarioAtual?.nome ?? 'Sessão inválida';
        const atorPerfil = usuarioAtual?.perfil ?? 'SOLICITANTE';

        const { estado: comLog, log } = anexarLog(atual, {
          usuario_id: atorId,
          usuario_nome: atorNome,
          usuario_perfil: atorPerfil,
          acao: 'ABERTURA_PEDIDO_NEGADA',
          recurso_tipo: 'PEDIDO',
          recurso_id: 'novo-pedido',
          resultado: 'NEGADO',
          detalhes: decisao.motivo,
        });

        if (decisao.gerar_alerta_etir && decisao.tipo_alerta) {
          return anexarAlerta(comLog, {
            tipo: decisao.tipo_alerta,
            severidade: 'ALTA',
            ator_id: atorId,
            ator_nome: atorNome,
            recurso_id: 'novo-pedido',
            resumo: decisao.motivo,
            log_ids_relacionados: [log.id],
          }).estado;
        }
        return comLog;
      });
      setEstado(resNegado.estado);
      mostrarToast({
        tipo: 'erro',
        titulo: 'Criação de pedido bloqueada',
        mensagem: decisao.motivo,
      });
      return;
    }

    setNovoPedidoModalAberto(true);
  }, [usuarioAtual, mostrarToast]);

  const handleSanitizarArquivoAoiPedido = useCallback(
    async (arquivo: File): Promise<ResultadoUploadAoiModal> => {
      if (!usuarioAtual || !contaAtiva) {
        return { ok: false, erro: 'Sessão inativa ou bloqueada.' };
      }

      const resultado = await sanitizarArquivoGeo(arquivo);

      if (!resultado.ok) {
        const res = storageRepository.atualizarEstado((atual) => {
          const { estado: comLog, log } = anexarLog(atual, {
            usuario_id: usuarioAtual.id,
            usuario_nome: usuarioAtual.nome,
            usuario_perfil: usuarioAtual.perfil,
            acao: 'UPLOAD_AOI_PEDIDO_BLOQUEADO',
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
            resumo: `Upload rejeitado no formulário de pedido (${resultado.codigoErro}): ${resultado.motivo}`,
            log_ids_relacionados: [log.id],
          }).estado;
        });

        setEstado(res.estado);
        mostrarToast({
          tipo: 'erro',
          titulo: `Upload bloqueado (${resultado.codigoErro})`,
          mensagem: `${resultado.motivo} Evento registrado na auditoria ETIR.`,
        });
        return { ok: false, erro: resultado.motivo };
      }

      const aoiNova: AoiAtiva = {
        tipo: 'UPLOAD',
        label: `${resultado.nomeArquivo} (${resultado.totalGeometrias} geom.)`,
        bbox: resultado.bbox,
        featureCollection: resultado.featureCollection,
      };
      setAoi(aoiNova);

      const res = storageRepository.atualizarEstado((atual) =>
        anexarLog(atual, {
          usuario_id: usuarioAtual.id,
          usuario_nome: usuarioAtual.nome,
          usuario_perfil: usuarioAtual.perfil,
          acao: 'UPLOAD_AOI_PEDIDO_SANITIZADO',
          recurso_tipo: 'UPLOAD',
          recurso_id: resultado.nomeArquivo,
          resultado: 'SUCESSO',
          detalhes: `AOI para pedido validada (${resultado.formato}, ${resultado.totalGeometrias} geometria(s), ${resultado.totalVertices} vértice(s)).`,
        }).estado
      );
      setEstado(res.estado);

      return {
        ok: true,
        aoi: {
          origem: 'UPLOAD',
          label: aoiNova.label,
          bbox: aoiNova.bbox,
          featureCollection: aoiNova.featureCollection,
        },
      };
    },
    [usuarioAtual, contaAtiva, mostrarToast]
  );

  const handleSubmeterPedido = useCallback(
    (dados: DadosSubmissaoPedido): boolean => {
      const decisaoCriar = podeExecutarAcao(usuarioAtual, 'CRIAR_PEDIDO');
      if (!decisaoCriar.permitido || !usuarioAtual) {
        mostrarToast({
          tipo: 'erro',
          titulo: 'Ação bloqueada',
          mensagem: decisaoCriar.motivo,
        });
        return false;
      }

      const cenaRef = dados.cenaReferenciaId
        ? cenasOriginaisPorId.get(dados.cenaReferenciaId)
        : undefined;

      if (dados.modalidade === 'LIBERACAO_ACESSO') {
        const decisaoLib = podeExecutarAcao(usuarioAtual, 'SOLICITAR_LIBERACAO_CENA', {
          cena: cenaRef,
        });
        if (!decisaoLib.permitido || !cenaRef) {
          const resNegado = storageRepository.atualizarEstado((atual) => {
            const { estado: comLog, log } = anexarLog(atual, {
              usuario_id: usuarioAtual.id,
              usuario_nome: usuarioAtual.nome,
              usuario_perfil: usuarioAtual.perfil,
              acao: 'SOLICITACAO_LIBERACAO_NEGADA',
              recurso_tipo: 'CENA',
              recurso_id: dados.cenaReferenciaId ?? 'indefinido',
              resultado: 'NEGADO',
              detalhes: decisaoLib.motivo,
            });
            if (decisaoLib.gerar_alerta_etir && decisaoLib.tipo_alerta) {
              return anexarAlerta(comLog, {
                tipo: decisaoLib.tipo_alerta,
                severidade: 'ALTA',
                ator_id: usuarioAtual.id,
                ator_nome: usuarioAtual.nome,
                recurso_id: dados.cenaReferenciaId,
                resumo: decisaoLib.motivo,
                log_ids_relacionados: [log.id],
              }).estado;
            }
            return comLog;
          });
          setEstado(resNegado.estado);
          mostrarToast({
            tipo: 'erro',
            titulo: 'Liberação não autorizada',
            mensagem: decisaoLib.motivo,
          });
          return false;
        }

        const jaAberto = estado.pedidos.find(
          (p) =>
            p.modalidade === 'LIBERACAO_ACESSO' &&
            p.solicitante_id === usuarioAtual.id &&
            p.cena_referencia_id === cenaRef.id &&
            p.status !== 'REJEITADO'
        );
        if (jaAberto) {
          const resReiteracao = storageRepository.atualizarEstado((atual) =>
            anexarLog(atual, {
              usuario_id: usuarioAtual.id,
              usuario_nome: usuarioAtual.nome,
              usuario_perfil: usuarioAtual.perfil,
              acao: 'REITERACAO_LIBERACAO_CENA',
              recurso_tipo: 'PEDIDO',
              recurso_id: jaAberto.id,
              resultado: 'SUCESSO',
              detalhes: `Reiteração via formulário de pedido para protocolo ${jaAberto.codigo}.`,
            }).estado
          );
          setEstado(resReiteracao.estado);
          setAbaAtiva('MEUS_PEDIDOS');
          mostrarToast({
            tipo: 'info',
            titulo: `Protocolo ${jaAberto.codigo} já existente`,
            mensagem: 'Reiteração registrada na auditoria; acompanhe em Meus Pedidos.',
          });
          return true;
        }
      }

      if (dados.modalidade === 'ATENDIMENTO_ACERVO') {
        const decisaoCena = podeExecutarAcao(usuarioAtual, 'VISUALIZAR_CENA', {
          cena: cenaRef,
        });
        if (!decisaoCena.permitido || !cenaRef) {
          mostrarToast({
            tipo: 'erro',
            titulo: 'Cena incompatível ou não autorizada',
            mensagem: decisaoCena.motivo,
          });
          return false;
        }
      }

      const agoraIso = new Date().toISOString();
      const geometriaAoi = converterFeatureCollectionParaGeometria(
        dados.aoi.featureCollection
      );
      const descricaoCompleta = formatarDescricaoComOrgao(
        dados.orgaoDemandante,
        dados.finalidade
      );

      let codigoGerado = '';

      const res = storageRepository.atualizarEstado((atual) => {
        let seqNum = atual.pedidos.length + 1;
        do {
          codigoGerado = `COPE-2026-${String(seqNum).padStart(4, '0')}`;
          seqNum += 1;
        } while (atual.pedidos.some((p) => p.codigo === codigoGerado));

        const novoId = gerarId('ped');

        if (dados.modalidade === 'ATENDIMENTO_ACERVO' && cenaRef) {
          const novoPedido: PedidoImageamento = {
            id: novoId,
            codigo: codigoGerado,
            modalidade: 'ATENDIMENTO_ACERVO',
            stapi_order_status: mapearParaStapiStatus('ATENDIDO_ACERVO'),
            solicitante_id: usuarioAtual.id,
            titulo: dados.titulo,
            descricao: descricaoCompleta,
            aoi_geojson: geometriaAoi,
            bbox: dados.aoi.bbox,
            tipo_sensor: dados.tipoSensor,
            sistema_preferencial_id: dados.sistemaPreferencialId,
            janela_inicio: new Date(`${dados.janelaInicio}T00:00:00.000Z`).toISOString(),
            janela_fim: new Date(`${dados.janelaFim}T23:59:59.000Z`).toISOString(),
            max_nuvens_pct: dados.maxNuvensPct,
            prioridade: dados.prioridade,
            status: 'ATENDIDO_ACERVO',
            cena_referencia_id: cenaRef.id,
            cenas_vinculadas_ids: [cenaRef.id],
            duplicidade_detectada: true,
            criado_em: agoraIso,
            atualizado_em: agoraIso,
            historico: [
              {
                id: gerarId('ev'),
                timestamp: agoraIso,
                ator_id: usuarioAtual.id,
                ator_nome: usuarioAtual.nome,
                ator_perfil: usuarioAtual.perfil,
                acao: 'PEDIDO_CRIADO_ATENDIMENTO_ACERVO',
                detalhes: `Nova coleta evitada: pedido vinculado diretamente à cena existente ${cenaRef.stac_id}.`,
                status_novo: 'ATENDIDO_ACERVO',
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
            acao: 'PEDIDO_ATENDIDO_ACERVO',
            recurso_tipo: 'PEDIDO',
            recurso_id: novoId,
            resultado: 'SUCESSO',
            detalhes: `Protocolo ${codigoGerado} atendido pelo acervo existente (${cenaRef.stac_id}).`,
          }).estado;
        }

        if (dados.modalidade === 'LIBERACAO_ACESSO' && cenaRef) {
          const novoPedido: PedidoImageamento = {
            id: novoId,
            codigo: codigoGerado,
            modalidade: 'LIBERACAO_ACESSO',
            stapi_order_status: mapearParaStapiStatus('AGUARDANDO_LIBERACAO'),
            solicitante_id: usuarioAtual.id,
            titulo: dados.titulo,
            descricao: descricaoCompleta,
            aoi_geojson: geometriaAoi,
            bbox: dados.aoi.bbox,
            tipo_sensor: dados.tipoSensor,
            sistema_preferencial_id: dados.sistemaPreferencialId,
            janela_inicio: new Date(`${dados.janelaInicio}T00:00:00.000Z`).toISOString(),
            janela_fim: new Date(`${dados.janelaFim}T23:59:59.000Z`).toISOString(),
            max_nuvens_pct: dados.maxNuvensPct,
            prioridade: dados.prioridade,
            status: 'AGUARDANDO_LIBERACAO',
            cena_referencia_id: cenaRef.id,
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
                  'Solicitação de liberação de acesso à cena RESTRITA encaminhada ao COPE.',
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
            acao: 'PEDIDO_LIBERACAO_CRIADO',
            recurso_tipo: 'PEDIDO',
            recurso_id: novoId,
            resultado: 'SUCESSO',
            detalhes: `Protocolo ${codigoGerado} aberto para liberação de cena RESTRITA (${cenaRef.regiao_label}).`,
          }).estado;
        }

        // NOVA_COLETA (incluindo antiduplicidade silenciosa sem expor cena RESTRITA ao solicitante)
        const temDuplicidadeSilenciosa = Boolean(dados.idOcultoTriagemSilenciosa);
        const novoPedido: PedidoImageamento = {
          id: novoId,
          codigo: codigoGerado,
          modalidade: 'NOVA_COLETA',
          stapi_order_status: mapearParaStapiStatus('SOLICITADO'),
          solicitante_id: usuarioAtual.id,
          titulo: dados.titulo,
          descricao: descricaoCompleta,
          aoi_geojson: geometriaAoi,
          bbox: dados.aoi.bbox,
          tipo_sensor: dados.tipoSensor,
          sistema_preferencial_id: dados.sistemaPreferencialId,
          janela_inicio: new Date(`${dados.janelaInicio}T00:00:00.000Z`).toISOString(),
          janela_fim: new Date(`${dados.janelaFim}T23:59:59.000Z`).toISOString(),
          max_nuvens_pct: dados.maxNuvensPct,
          prioridade: dados.prioridade,
          status: 'SOLICITADO',
          cena_referencia_id: dados.cenaReferenciaId,
          cenas_vinculadas_ids: [],
          duplicidade_detectada: dados.duplicidadeDetectadaInterna,
          justificativa_duplicidade: dados.justificativaDuplicidade,
          criado_em: agoraIso,
          atualizado_em: agoraIso,
          historico: [
            {
              id: gerarId('ev'),
              timestamp: agoraIso,
              ator_id: usuarioAtual.id,
              ator_nome: usuarioAtual.nome,
              ator_perfil: usuarioAtual.perfil,
              acao: 'PEDIDO_CRIADO',
              detalhes: dados.justificativaDuplicidade
                ? 'Solicitação de nova coleta registrada com justificativa de exceção para análise do COPE.'
                : 'Solicitação de nova coleta registrada na fila STAPI para triagem do COPE.',
              status_novo: 'SOLICITADO',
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
          acao: 'PEDIDO_NOVA_COLETA_CRIADO',
          recurso_tipo: 'PEDIDO',
          recurso_id: novoId,
          resultado: 'SUCESSO',
          detalhes: temDuplicidadeSilenciosa
            ? `Protocolo ${codigoGerado} registrado (triagem interna sinalizada para o COPE).`
            : `Protocolo ${codigoGerado} registrado como NOVA_COLETA (${dados.tipoSensor}).`,
        }).estado;
      });

      setEstado(res.estado);
      setAbaAtiva('MEUS_PEDIDOS');
      mostrarToast({
        tipo: 'sucesso',
        titulo: `Pedido ${codigoGerado} registrado`,
        mensagem:
          dados.modalidade === 'ATENDIMENTO_ACERVO'
            ? 'Atendimento imediato vinculado pelo acervo existente. Você já pode baixar ou recortar a imagem.'
            : dados.modalidade === 'LIBERACAO_ACESSO'
              ? 'Solicitação de liberação de acesso enviada para análise do COPE.'
              : 'Solicitação de nova coleta registrada na esteira STAPI.',
      });
      return true;
    },
    [usuarioAtual, cenasOriginaisPorId, estado.pedidos, mostrarToast]
  );

  const handleVerAoiPedidoNoMapa = useCallback(
    (pedido: PedidoImageamento) => {
      if (!contaAtiva) return;
      setAoi({
        tipo: 'BBOX',
        label: `AOI ${pedido.codigo}`,
        bbox: pedido.bbox,
        featureCollection: converterGeometriaParaFeatureCollection(
          pedido.aoi_geojson,
          pedido.codigo
        ),
      });
      setAbaAtiva('CATALOGO');
      mostrarToast({
        tipo: 'info',
        titulo: `AOI de ${pedido.codigo} exibida no mapa`,
        mensagem: `Área ${formatarBBox(pedido.bbox)} aplicada ao Catálogo & Mapa.`,
      });
    },
    [contaAtiva, mostrarToast]
  );

  const handleAbrirCenaDoPedidoNoMapa = useCallback(
    (cenaId: string) => {
      const cena = cenasOriginaisPorId.get(cenaId);
      const decisao = podeExecutarAcao(usuarioAtual, 'SINCRONIZAR_CENA_MAPA', {
        cena,
      });
      if (!decisao.permitido || !cena) {
        mostrarToast({
          tipo: 'erro',
          titulo: 'Acesso não autorizado',
          mensagem: 'Você não possui permissão para visualizar esta cena no mapa.',
        });
        return;
      }
      setAbaAtiva('CATALOGO');
      setCenaSelecionadaId(cena.id);
      setEnquadrarCenaTrigger((n) => n + 1);
    },
    [cenasOriginaisPorId, usuarioAtual, mostrarToast]
  );

  const handleAbrirModalEntrega = useCallback(
    (
      cenaId: string,
      aoiPreferencial?: { label: string; bbox: BBox },
      protocoloPedido?: string
    ) => {
      const cena = cenasOriginaisPorId.get(cenaId);
      const decisao = podeExecutarAcao(usuarioAtual, 'BAIXAR_CENA', { cena });

      if (!decisao.permitido || !cena) {
        const resNegado = storageRepository.atualizarEstado((atual) => {
          const atorId = usuarioAtual?.id ?? 'sessao-ausente';
          const atorNome = usuarioAtual?.nome ?? 'Sessão inválida';
          const atorPerfil = usuarioAtual?.perfil ?? 'SOLICITANTE';

          const { estado: comLog, log } = anexarLog(atual, {
            usuario_id: atorId,
            usuario_nome: atorNome,
            usuario_perfil: atorPerfil,
            acao: 'ACESSO_ENTREGA_NEGADO',
            recurso_tipo: 'ENTREGA',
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
          titulo: 'Entrega bloqueada (permissions.ts)',
          mensagem:
            cena?.classificacao === 'RESTRITA'
              ? 'Esta cena é classificada como RESTRITA e aguarda liberação formal do COPE. Tentativa registrada na auditoria ETIR.'
              : decisao.motivo,
        });
        return;
      }

      const referenciaAoi =
        aoiPreferencial ??
        (aoi ? { label: aoi.label, bbox: aoi.bbox } : undefined);

      setEntregaModalContexto({
        cenaId: cena.id,
        aoiPreferencial: referenciaAoi,
        protocoloPedido,
      });
    },
    [cenasOriginaisPorId, usuarioAtual, aoi, mostrarToast]
  );

  const handleExecutarEntrega = useCallback(
    (params: ParametrosExecucaoEntrega): ResultadoExecucaoEntrega => {
      if (!entregaModalContexto) {
        return { ok: false, motivoErro: 'Nenhuma cena selecionada para entrega.' };
      }

      const cena = cenasOriginaisPorId.get(entregaModalContexto.cenaId);
      const acao: AcaoSistema =
        params.modalidade === 'DOWNLOAD_COMPLETO'
          ? 'BAIXAR_CENA'
          : params.modalidade === 'CLIP_AND_SHIP'
            ? 'RECORTAR_CENA'
            : 'USAR_FTP_CENA';

      const decisao = podeExecutarAcao(usuarioAtual, acao, { cena });
      if (!decisao.permitido || !usuarioAtual || !cena) {
        const resNegado = storageRepository.atualizarEstado((atual) => {
          const atorId = usuarioAtual?.id ?? 'sessao-ausente';
          const atorNome = usuarioAtual?.nome ?? 'Sessão inválida';
          const atorPerfil = usuarioAtual?.perfil ?? 'SOLICITANTE';

          const { estado: comLog, log } = anexarLog(atual, {
            usuario_id: atorId,
            usuario_nome: atorNome,
            usuario_perfil: atorPerfil,
            acao: `${params.modalidade}_NEGADO`,
            recurso_tipo: 'ENTREGA',
            recurso_id: entregaModalContexto.cenaId,
            resultado: 'NEGADO',
            detalhes: decisao.motivo,
          });

          if (decisao.gerar_alerta_etir && decisao.tipo_alerta) {
            return anexarAlerta(comLog, {
              tipo: decisao.tipo_alerta,
              severidade: 'ALTA',
              ator_id: atorId,
              ator_nome: atorNome,
              recurso_id: entregaModalContexto.cenaId,
              resumo: decisao.motivo,
              log_ids_relacionados: [log.id],
            }).estado;
          }
          return comLog;
        });

        setEstado(resNegado.estado);
        mostrarToast({
          tipo: 'erro',
          titulo: 'Entrega negada',
          mensagem: decisao.motivo,
        });
        return { ok: false, motivoErro: decisao.motivo };
      }

      const checksum = cena.assets.visual['file:checksum'] || cena.sha256_mock;
      const agoraIso = new Date().toISOString();
      const registro: RegistroEntrega = {
        id: gerarId('ent'),
        timestamp: agoraIso,
        usuario_id: usuarioAtual.id,
        cena_id: cena.id,
        stac_id: cena.stac_id,
        modalidade: params.modalidade,
        bbox_recorte: params.bboxRecorte,
        tamanho_mb: params.tamanhoMb,
        sha256_mock: checksum,
      };

      let alertaPicoGerado = false;

      const res = storageRepository.atualizarEstado((atual) => {
        const entregasAtualizadas = [registro, ...atual.entregas];
        const detalheExtra =
          params.modalidade === 'CLIP_AND_SHIP' && params.bboxRecorte
            ? `Recorte ${formatarBBox(params.bboxRecorte)} · ${params.tamanhoMb.toFixed(1)} MB`
            : params.modalidade === 'FTP' && params.destinoFtpLabel
              ? `Fila ${params.destinoFtpLabel} · ${params.tamanhoMb.toFixed(1)} MB`
              : `Produto completo · ${params.tamanhoMb.toFixed(1)} MB`;

        const comEntrega: EstadoAplicacao = {
          ...atual,
          entregas: entregasAtualizadas,
        };

        const { estado: comLog } = anexarLog(comEntrega, {
          usuario_id: usuarioAtual.id,
          usuario_nome: usuarioAtual.nome,
          usuario_perfil: usuarioAtual.perfil,
          acao: params.modalidade,
          recurso_tipo: 'ENTREGA',
          recurso_id: cena.id,
          resultado: 'SUCESSO',
          detalhes: `${LABEL_MODAL_ENTREGA[params.modalidade]} (${cena.stac_id}) — ${detalheExtra}.`,
          sha256_mock: checksum,
        });

        const pico = avaliarPicoExtracaoUsuario(
          comLog.entregas,
          comLog.logs,
          usuarioAtual.id,
          Date.parse(agoraIso)
        );

        if (!pico.dispararAlerta) {
          return comLog;
        }

        alertaPicoGerado = true;

        const { estado: comLogPico, log: logPico } = anexarLog(comLog, {
          usuario_id: usuarioAtual.id,
          usuario_nome: usuarioAtual.nome,
          usuario_perfil: usuarioAtual.perfil,
          acao: 'DETECCAO_PICO_EXTRACAO',
          recurso_tipo: 'SEGURANCA',
          recurso_id: cena.id,
          resultado: 'SUCESSO',
          detalhes: `Pico de entregas detectado: ${pico.totalRecentes} operação(ões) em 2 min totalizando ${pico.volumeTotalMb.toFixed(1)} MB.`,
          sha256_mock: checksum,
        });

        return anexarAlerta(comLogPico, {
          tipo: 'PICO_DOWNLOAD_RECORTE',
          severidade: pico.totalRecentes >= 5 ? 'CRITICA' : 'ALTA',
          ator_id: usuarioAtual.id,
          ator_nome: usuarioAtual.nome,
          recurso_id: cena.id,
          resumo: `Pico de extração detectado (${pico.totalRecentes} downloads/recortes em sequência rápida, ${pico.volumeTotalMb.toFixed(1)} MB acumulados).`,
          log_ids_relacionados: Array.from(
            new Set([logPico.id, ...pico.logIdsRelacionados])
          ),
        }).estado;
      });

      setEstado(res.estado);
      mostrarToast({
        tipo: alertaPicoGerado ? 'info' : 'sucesso',
        titulo: alertaPicoGerado
          ? 'Entrega concluída · Alerta ETIR de pico registrado'
          : 'Entrega simulada concluída',
        mensagem: `${LABEL_MODAL_ENTREGA[params.modalidade]} (${params.tamanhoMb.toFixed(1)} MB) registrada com SHA-256 verificado.`,
      });

      return {
        ok: true,
        registro,
        alertaPicoGerado,
      };
    },
    [entregaModalContexto, cenasOriginaisPorId, usuarioAtual, mostrarToast]
  );

  const cenaEntregaModal = useMemo(
    () =>
      entregaModalContexto
        ? (cenasOriginaisPorId.get(entregaModalContexto.cenaId) ?? null)
        : null,
    [entregaModalContexto, cenasOriginaisPorId]
  );

  return (
    <div className="eo-app-shell">
      <TopBar
        usuarios={estado.usuarios}
        usuarioAtual={usuarioAtual}
        onTrocarUsuario={handleTrocarUsuario}
        onResetarDemo={handleResetarDemo}
        totalCenasVisiveis={cenasVisiveis.length}
        abaAtiva={abaAtiva}
        onTrocarAba={setAbaAtiva}
        totalPedidosVisiveis={pedidosVisiveis.length}
      />

      {abaAtiva === 'CATALOGO' ? (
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
            onAbrirNovoPedido={handleAbrirNovoPedido}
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
              onAbrirNovoPedido={handleAbrirNovoPedido}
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
              onAbrirEntregas={(cenaId) => handleAbrirModalEntrega(cenaId)}
            />
          </div>
        </main>
      ) : (
        <main className="eo-workspace">
          <MyOrdersView
            usuarioAtual={usuarioAtual}
            contaAtiva={contaAtiva}
            usuarios={estado.usuarios}
            sistemas={estado.sistemas}
            cenas={estado.cenas}
            pedidos={estado.pedidos}
            temAoiMapa={Boolean(aoi)}
            onAbrirNovoPedido={handleAbrirNovoPedido}
            onVerAoiNoMapa={handleVerAoiPedidoNoMapa}
            onAbrirCenaNoMapa={handleAbrirCenaDoPedidoNoMapa}
            onAbrirEntregasCena={(cenaId, bboxPedido, protocoloPedido) =>
              handleAbrirModalEntrega(
                cenaId,
                { label: `AOI ${protocoloPedido}`, bbox: bboxPedido },
                protocoloPedido
              )
            }
          />
        </main>
      )}

      <NewOrderModal
        aberto={novoPedidoModalAberto}
        usuarioAtual={usuarioAtual}
        contaAtiva={contaAtiva}
        sistemas={estado.sistemas}
        cenas={estado.cenas}
        aoiMapa={aoi}
        dataInicioPadrao={filtros.dataInicio}
        dataFimPadrao={filtros.dataFim}
        pedidosLiberacaoPorCenaId={pedidosLiberacaoPorCenaId}
        onFechar={() => setNovoPedidoModalAberto(false)}
        onIrDesenharAoiNoMapa={() => {
          setNovoPedidoModalAberto(false);
          setAbaAtiva('CATALOGO');
          mostrarToast({
            tipo: 'info',
            titulo: 'Defina sua AOI no mapa',
            mensagem:
              'Clique em "Desenhar AOI (BBox)" ou importe um arquivo .geojson/.kml e depois clique em "+ Novo Pedido com AOI".',
          });
        }}
        onSanitizarArquivoAoiPedido={handleSanitizarArquivoAoiPedido}
        onSubmeterPedido={handleSubmeterPedido}
      />

      <DeliveryModal
        aberto={Boolean(entregaModalContexto && cenaEntregaModal)}
        usuarioAtual={usuarioAtual}
        cena={cenaEntregaModal}
        sistema={
          cenaEntregaModal
            ? sistemasPorId.get(cenaEntregaModal.sistema_id)
            : undefined
        }
        aoiReferencia={entregaModalContexto?.aoiPreferencial ?? null}
        protocoloPedido={entregaModalContexto?.protocoloPedido}
        podeBaixar={
          cenaEntregaModal ? podeBaixarCena(usuarioAtual, cenaEntregaModal) : false
        }
        podeRecortar={
          cenaEntregaModal ? podeRecortarCena(usuarioAtual, cenaEntregaModal) : false
        }
        podeFtp={
          cenaEntregaModal ? podeUsarFtpCena(usuarioAtual, cenaEntregaModal) : false
        }
        onFechar={() => setEntregaModalContexto(null)}
        onExecutarEntrega={handleExecutarEntrega}
      />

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
