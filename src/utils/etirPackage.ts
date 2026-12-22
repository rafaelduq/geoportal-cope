import type {
  AlertaSeguranca,
  ClassificacaoCena,
  EscopoDescobertaRestrita,
  EstadoAplicacao,
  LogAuditoria,
  ModalidadePedido,
  PacoteIncidenteETIR,
  ResultadoAuditoria,
  SeveridadeAlerta,
  StatusPedido,
  TipoAlertaSeguranca,
  TipoRecursoAuditoria,
  Usuario,
} from '../types/models';
import { gerarSha256MockDeterministico } from './copeDecisionSupport';

export const LABEL_TIPO_ALERTA: Record<TipoAlertaSeguranca, string> = {
  ACESSO_NEGADO_RESTRITA: 'Acesso Negado a Cena RESTRITA',
  ACESSO_FORA_ESCOPO: 'Acesso Fora de Escopo (Fail-Closed)',
  BLOQUEIO_CONTA: 'Bloqueio Administrativo de Conta',
  TROCA_CLASSIFICACAO: 'Troca de Classificação (ABERTA ↔ RESTRITA)',
  PICO_DOWNLOAD_RECORTE: 'Pico Anômalo de Download / Recorte',
  UPLOAD_MALICIOSO_BLOQUEADO: 'Upload GeoJSON/KML Malicioso Bloqueado',
};

export const LABEL_SEVERIDADE_ALERTA: Record<SeveridadeAlerta, string> = {
  MEDIA: 'Média',
  ALTA: 'Alta',
  CRITICA: 'Crítica',
};

export const LABEL_RECURSO_AUDITORIA: Record<TipoRecursoAuditoria, string> = {
  CENA: 'Cena STAC',
  PEDIDO: 'Pedido STAPI',
  SISTEMA: 'Sistema Espacial',
  CONTA: 'Conta de Usuário',
  UPLOAD: 'Upload AOI',
  ENTREGA: 'Entrega',
  SEGURANCA: 'Segurança / ETIR',
};

export const LABEL_RESULTADO_AUDITORIA: Record<ResultadoAuditoria, string> = {
  SUCESSO: 'SUCESSO',
  NEGADO: 'NEGADO',
  BLOQUEADO: 'BLOQUEADO',
};

export const TIPOS_ALERTA_ORDENADOS: readonly TipoAlertaSeguranca[] = [
  'ACESSO_NEGADO_RESTRITA',
  'ACESSO_FORA_ESCOPO',
  'UPLOAD_MALICIOSO_BLOQUEADO',
  'TROCA_CLASSIFICACAO',
  'PICO_DOWNLOAD_RECORTE',
  'BLOQUEIO_CONTA',
];

export interface ContextoEnriquecidoIncidenteETIR {
  pacote: PacoteIncidenteETIR;
  nomeArquivoSugerido: string;
  escopoDescobertaAtor?: EscopoDescobertaRestrita;
  cenaAfetada?: {
    id: string;
    stac_id: string;
    titulo: string;
    classificacao: ClassificacaoCena;
    checksum: string;
  };
  pedidoAfetado?: {
    id: string;
    codigo: string;
    modalidade: ModalidadePedido;
    status: StatusPedido;
  };
  checksumEvidenciaPrincipal?: string;
  /** Payload JSON bruto devolvido pelo backend para preservar o manifesto SHA-256 original. */
  payloadOriginalApi?: Record<string, unknown>;
}

const MAX_EVIDENCIAS_PACOTE_ETIR = 8;

/**
 * Monta o pacote estruturado `PacoteIncidenteETIR` (schema `etir-cope-1.0`)
 * correlacionando evidências de auditoria, escopo do ator e `file:checksum`
 * quando houver vínculo com cena STAC ou entrega.
 */
export function construirPacoteIncidenteETIR(params: {
  alerta: AlertaSeguranca;
  operadorAdmin: Usuario;
  estado: EstadoAplicacao;
  agoraIso?: string;
}): ContextoEnriquecidoIncidenteETIR {
  const { alerta, operadorAdmin, estado } = params;
  const geradoEm = params.agoraIso ?? new Date().toISOString();

  const atorCompleto = estado.usuarios.find((u) => u.id === alerta.ator_id);

  const pedidoEncontrado = alerta.recurso_id
    ? estado.pedidos.find((p) => p.id === alerta.recurso_id)
    : undefined;

  const cenaDireta = alerta.recurso_id
    ? estado.cenas.find((c) => c.id === alerta.recurso_id)
    : undefined;

  const cenaPorPedido =
    !cenaDireta && pedidoEncontrado?.cena_referencia_id
      ? estado.cenas.find((c) => c.id === pedidoEncontrado.cena_referencia_id)
      : undefined;

  const cenaRef = cenaDireta ?? cenaPorPedido;
  const checksumCena = cenaRef
    ? cenaRef.assets.visual['file:checksum'] || cenaRef.sha256_mock
    : undefined;

  const cenaAfetada = cenaRef
    ? {
        id: cenaRef.id,
        stac_id: cenaRef.stac_id,
        titulo: cenaRef.titulo,
        classificacao: cenaRef.classificacao,
        checksum: checksumCena ?? cenaRef.sha256_mock,
      }
    : undefined;

  const pedidoAfetado = pedidoEncontrado
    ? {
        id: pedidoEncontrado.id,
        codigo: pedidoEncontrado.codigo,
        modalidade: pedidoEncontrado.modalidade,
        status: pedidoEncontrado.status,
      }
    : undefined;

  const logsColetados: LogAuditoria[] = [];
  const idsIncluidos = new Set<string>();

  for (const logId of alerta.log_ids_relacionados) {
    const encontrado = estado.logs.find((l) => l.id === logId);
    if (encontrado && !idsIncluidos.has(encontrado.id)) {
      logsColetados.push(encontrado);
      idsIncluidos.add(encontrado.id);
    }
  }

  for (const log of estado.logs) {
    if (logsColetados.length >= MAX_EVIDENCIAS_PACOTE_ETIR) break;
    if (idsIncluidos.has(log.id)) continue;

    const mesmoAtor = log.usuario_id === alerta.ator_id;
    const mesmoRecurso = Boolean(
      alerta.recurso_id && log.recurso_id === alerta.recurso_id
    );

    if (mesmoAtor && mesmoRecurso) {
      logsColetados.push(log);
      idsIncluidos.add(log.id);
    }
  }

  const evidenciasLogs: LogAuditoria[] = logsColetados.map((log) => {
    if (cenaAfetada && !log.sha256_mock && log.recurso_id === cenaAfetada.id) {
      return {
        ...log,
        sha256_mock: cenaAfetada.checksum,
      };
    }
    return log;
  });

  const checksumLog = evidenciasLogs.find((l) => Boolean(l.sha256_mock))?.sha256_mock;
  const checksumEvidenciaPrincipal = cenaAfetada?.checksum ?? checksumLog;

  const integridadePacote = gerarSha256MockDeterministico(
    `etir-cope-1.0|${geradoEm}|${operadorAdmin.id}|${alerta.id}|${alerta.tipo}|${evidenciasLogs
      .map((l) => l.id)
      .join(',')}|${checksumEvidenciaPrincipal ?? ''}`
  );

  const pacote: PacoteIncidenteETIR = {
    schema_versao: 'etir-cope-1.0',
    gerado_em: geradoEm,
    gerado_por: {
      id: operadorAdmin.id,
      nome: operadorAdmin.nome,
      perfil: operadorAdmin.perfil,
    },
    ambiente: 'PROTOTIPO_LOCAL',
    alerta,
    ...(atorCompleto
      ? {
          ator: {
            id: atorCompleto.id,
            nome: atorCompleto.nome,
            email: atorCompleto.email,
            orgao: atorCompleto.orgao,
            perfil: atorCompleto.perfil,
            status_conta: atorCompleto.status_conta,
            ultimo_acesso_em: atorCompleto.ultimo_acesso_em,
          },
        }
      : {}),
    evidencias_logs: evidenciasLogs,
    integridade_pacote_sha256_mock: integridadePacote,
  };

  const idSeguroArquivo = alerta.id.replace(/[^a-zA-Z0-9_-]/g, '');

  return {
    pacote,
    nomeArquivoSugerido: `etir-cope-${idSeguroArquivo || 'incidente'}.json`,
    escopoDescobertaAtor: atorCompleto?.escopo_descoberta_restrita,
    cenaAfetada,
    pedidoAfetado,
    checksumEvidenciaPrincipal,
  };
}

/**
 * Dispara o download local de um arquivo JSON formatado sem qualquer chamada de rede.
 */
export function baixarPacoteJsonNoNavegador(
  nomeArquivo: string,
  dados: unknown
): void {
  const jsonFormatado = JSON.stringify(dados, null, 2);
  const blob = new Blob([jsonFormatado], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = nomeArquivo;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Formata o volume ocupado no `localStorage` para exibição discreta no Health Check. */
export function formatarBytesStorage(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
