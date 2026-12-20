import type { Feature, FeatureCollection, Geometry } from 'geojson';
import {
  estaContaAtiva,
  obterModoExibicaoCena,
  projetarCenaParaUsuario,
} from '../security/permissions';
import type {
  BBox,
  CenaSTAC,
  CenaVisivelParaUsuario,
  ModalidadePedido,
  PrioridadePedido,
  StapiOrderStatus,
  StatusPedido,
  TipoSensor,
  Usuario,
} from '../types/models';
import { aoiIntersectaCena } from './spatial';

export const LABEL_MODALIDADE_PEDIDO: Record<ModalidadePedido, string> = {
  NOVA_COLETA: 'Nova Coleta (Tasking)',
  ATENDIMENTO_ACERVO: 'Atendimento via Acervo',
  LIBERACAO_ACESSO: 'Liberação de Acesso',
};

export const LABEL_PRIORIDADE_PEDIDO: Record<PrioridadePedido, string> = {
  BAIXA: 'Baixa — Rotina / Planejamento',
  MEDIA: 'Média — Monitoramento Tático',
  ALTA: 'Alta — Urgência Operacional',
  CRITICA: 'Crítica — Pronta Resposta',
};

export const LABEL_PRIORIDADE_CURTA: Record<PrioridadePedido, string> = {
  BAIXA: 'Baixa',
  MEDIA: 'Média',
  ALTA: 'Alta',
  CRITICA: 'Crítica',
};

export const LABEL_STATUS_PEDIDO: Record<StatusPedido, string> = {
  SOLICITADO: 'Solicitado',
  TRIAGEM: 'Em Triagem',
  APROVADO: 'Aprovado',
  EM_COLETA: 'Em Coleta',
  AGUARDANDO_LIBERACAO: 'Aguardando Liberação',
  ATENDIDO_ACERVO: 'Atendido via Acervo',
  ENTREGUE: 'Entregue',
  REJEITADO: 'Rejeitado',
};

export const LABEL_STAPI_STATUS: Record<StapiOrderStatus, string> = {
  pending: 'pending',
  accepted: 'accepted',
  running: 'running',
  completed: 'completed',
  rejected: 'rejected',
};

export function converterFeatureCollectionParaGeometria(fc: FeatureCollection): Geometry {
  if (fc.features.length === 1) {
    return fc.features[0].geometry;
  }
  return {
    type: 'GeometryCollection',
    geometries: fc.features.map((feature) => feature.geometry),
  };
}

export function converterGeometriaParaFeatureCollection(
  geometria: Geometry,
  origem: string = 'PEDIDO'
): FeatureCollection {
  if (geometria.type === 'GeometryCollection') {
    const features: Feature[] = geometria.geometries.map((sub, indice) => ({
      type: 'Feature',
      properties: { origem, indice: indice + 1 },
      geometry: sub,
    }));
    return {
      type: 'FeatureCollection',
      features,
    };
  }

  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { origem },
        geometry: geometria,
      },
    ],
  };
}

const PREFIXO_ORGAO = 'Órgão demandante: ';
const SEPARADOR_FINALIDADE = ' | Finalidade: ';

export function formatarDescricaoComOrgao(
  orgaoDemandante: string,
  finalidade: string
): string {
  const orgaoLimpo = orgaoDemandante.trim();
  const finalidadeLimpa = finalidade.trim();
  return `${PREFIXO_ORGAO}${orgaoLimpo}${SEPARADOR_FINALIDADE}${finalidadeLimpa}`;
}

export function extrairOrgaoEFinalidade(
  descricao: string,
  orgaoFallback: string
): { orgaoDemandante: string; finalidade: string } {
  if (descricao.startsWith(PREFIXO_ORGAO)) {
    const idx = descricao.indexOf(SEPARADOR_FINALIDADE);
    if (idx !== -1) {
      const orgao = descricao.slice(PREFIXO_ORGAO.length, idx).trim();
      const finalidade = descricao.slice(idx + SEPARADOR_FINALIDADE.length).trim();
      return {
        orgaoDemandante: orgao || orgaoFallback,
        finalidade: finalidade || descricao,
      };
    }
  }
  return {
    orgaoDemandante: orgaoFallback,
    finalidade: descricao,
  };
}

export interface ResultadoAntiduplicidadeAcervo {
  cenasAutorizadas: Array<Extract<CenaVisivelParaUsuario, { modo: 'COMPLETO' }>>;
  cenasDescobertaRestrita: Array<
    Extract<CenaVisivelParaUsuario, { modo: 'DESCOBERTA_RESTRITA' }>
  >;
  /**
   * IDs de cenas RESTRITA ocultas (ex.: perfil SILENCIOSO) que intersectam AOI e janela.
   * Uso estritamente interno para gravação de triagem silenciosa do COPE; nunca exibir na UI.
   */
  idsOcultosTriagemSilenciosa: string[];
}

function dataCenaDentroDaJanela(
  dataIso: string,
  janelaInicio: string,
  janelaFim: string
): boolean {
  const dataCurta = dataIso.slice(0, 10);
  if (janelaInicio && dataCurta < janelaInicio) return false;
  if (janelaFim && dataCurta > janelaFim) return false;
  return true;
}

/**
 * Cruza AOI + janela temporal com o acervo respeitando rigorosamente o permissions.ts.
 * - Cenas autorizadas: sugerem ATENDIMENTO_ACERVO.
 * - Cenas RESTRITA em DESCOBERTA_LIBERACAO: sugerem LIBERACAO_ACESSO (somente projeção mascarada).
 * - Cenas OCULTO (SILENCIOSO): jamais retornam dados à UI; apenas ID interno para triagem COPE.
 */
export function analisarAntiduplicidadeAcervo(params: {
  usuario: Usuario | null;
  cenas: readonly CenaSTAC[];
  aoi: FeatureCollection;
  aoiBbox: BBox;
  janelaInicio: string;
  janelaFim: string;
  tipoSensorPreferencial: TipoSensor;
}): ResultadoAntiduplicidadeAcervo {
  const vazio: ResultadoAntiduplicidadeAcervo = {
    cenasAutorizadas: [],
    cenasDescobertaRestrita: [],
    idsOcultosTriagemSilenciosa: [],
  };

  if (!estaContaAtiva(params.usuario)) {
    return vazio;
  }

  const cenasAutorizadas: Array<Extract<CenaVisivelParaUsuario, { modo: 'COMPLETO' }>> = [];
  const cenasDescobertaRestrita: Array<
    Extract<CenaVisivelParaUsuario, { modo: 'DESCOBERTA_RESTRITA' }>
  > = [];
  const idsOcultosTriagemSilenciosa: string[] = [];

  for (const cena of params.cenas) {
    if (!aoiIntersectaCena(params.aoi, params.aoiBbox, cena)) {
      continue;
    }

    if (!dataCenaDentroDaJanela(cena.data_aquisicao, params.janelaInicio, params.janelaFim)) {
      continue;
    }

    const modo = obterModoExibicaoCena(params.usuario, cena);
    if (modo === 'OCULTO') {
      idsOcultosTriagemSilenciosa.push(cena.id);
      continue;
    }

    const projecao = projetarCenaParaUsuario(params.usuario, cena);
    if (!projecao) {
      continue;
    }

    if (projecao.modo === 'COMPLETO') {
      cenasAutorizadas.push(projecao);
    } else {
      cenasDescobertaRestrita.push(projecao);
    }
  }

  cenasAutorizadas.sort((a, b) => {
    const aMesmoSensor = a.cena.tipo_sensor === params.tipoSensorPreferencial ? 0 : 1;
    const bMesmoSensor = b.cena.tipo_sensor === params.tipoSensorPreferencial ? 0 : 1;
    if (aMesmoSensor !== bMesmoSensor) return aMesmoSensor - bMesmoSensor;
    return Date.parse(b.cena.data_aquisicao) - Date.parse(a.cena.data_aquisicao);
  });

  cenasDescobertaRestrita.sort((a, b) => {
    const aMesmoSensor = a.tipo_sensor === params.tipoSensorPreferencial ? 0 : 1;
    const bMesmoSensor = b.tipo_sensor === params.tipoSensorPreferencial ? 0 : 1;
    return aMesmoSensor - bMesmoSensor;
  });

  return {
    cenasAutorizadas,
    cenasDescobertaRestrita,
    idsOcultosTriagemSilenciosa,
  };
}
