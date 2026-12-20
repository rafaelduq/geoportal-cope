import { criarEstadoInicial, VERSAO_SCHEMA_STORAGE } from '../data/seed';
import type {
  AlertaSeguranca,
  EstadoAplicacao,
  HealthCheckStatus,
  LogAuditoria,
} from '../types/models';

const MAX_LOGS_ARMAZENADOS = 500;
const MAX_ENTREGAS_ARMAZENADAS = 250;
const PREFIXO_PADRAO = 'geoportal_cope_v1';

export function obterChaveStorage(): string {
  const prefixo = (import.meta.env.VITE_STORAGE_PREFIX || PREFIXO_PADRAO).trim();
  return `${prefixo || PREFIXO_PADRAO}:state`;
}

function storageDisponivel(): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    const chaveTeste = `${obterChaveStorage()}:probe`;
    window.localStorage.setItem(chaveTeste, '1');
    window.localStorage.removeItem(chaveTeste);
    return true;
  } catch {
    return false;
  }
}

function validarEstruturaBasica(valor: unknown): valor is EstadoAplicacao {
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return false;
  const e = valor as Record<string, unknown>;
  return (
    e.versao_schema === VERSAO_SCHEMA_STORAGE &&
    typeof e.sessao_usuario_id === 'string' &&
    Array.isArray(e.usuarios) &&
    Array.isArray(e.sistemas) &&
    Array.isArray(e.cenas) &&
    Array.isArray(e.pedidos) &&
    Array.isArray(e.entregas) &&
    Array.isArray(e.logs) &&
    Array.isArray(e.alertas)
  );
}

/**
 * Repositório local encapsulado sobre `localStorage`.
 * Permite substituir a camada de persistência por APIs STAC/STAPI na Fase 2
 * sem alterar `permissions.ts`, `geoSanitizer.ts` ou os componentes de tela.
 */
export const storageRepository = {
  obterChave(): string {
    return obterChaveStorage();
  },

  carregarEstado(): EstadoAplicacao {
    if (!storageDisponivel()) {
      return criarEstadoInicial();
    }

    const chave = obterChaveStorage();
    try {
      const bruto = window.localStorage.getItem(chave);
      if (!bruto) {
        const inicial = criarEstadoInicial();
        this.salvarEstado(inicial);
        return inicial;
      }

      const parsed: unknown = JSON.parse(bruto);
      if (!validarEstruturaBasica(parsed)) {
        const inicial = criarEstadoInicial();
        this.salvarEstado(inicial);
        return inicial;
      }

      return parsed;
    } catch {
      const inicial = criarEstadoInicial();
      this.salvarEstado(inicial);
      return inicial;
    }
  },

  salvarEstado(estado: EstadoAplicacao): { ok: boolean; erro?: string } {
    if (!storageDisponivel()) {
      return { ok: false, erro: 'localStorage indisponível neste navegador.' };
    }

    const estadoLimitado: EstadoAplicacao = {
      ...estado,
      versao_schema: VERSAO_SCHEMA_STORAGE,
      atualizado_em: new Date().toISOString(),
      logs: estado.logs.slice(0, MAX_LOGS_ARMAZENADOS),
      entregas: estado.entregas.slice(0, MAX_ENTREGAS_ARMAZENADAS),
    };

    try {
      window.localStorage.setItem(obterChaveStorage(), JSON.stringify(estadoLimitado));
      return { ok: true };
    } catch (erro) {
      const mensagem =
        erro instanceof Error ? erro.message : 'Falha desconhecida ao gravar no localStorage.';
      return { ok: false, erro: mensagem };
    }
  },

  atualizarEstado(
    updater: (atual: EstadoAplicacao) => EstadoAplicacao
  ): { estado: EstadoAplicacao; ok: boolean; erro?: string } {
    const atual = this.carregarEstado();
    const proximo = updater(atual);
    const resultado = this.salvarEstado(proximo);
    return { estado: proximo, ...resultado };
  },

  resetarParaSeed(): EstadoAplicacao {
    const inicial = criarEstadoInicial();
    this.salvarEstado(inicial);
    return inicial;
  },

  obterUsuarioSessaoId(): string {
    return this.carregarEstado().sessao_usuario_id;
  },

  salvarUsuarioSessaoId(usuarioId: string): { ok: boolean; erro?: string } {
    const resultado = this.atualizarEstado((atual) => {
      const existe = atual.usuarios.some((u) => u.id === usuarioId);
      if (!existe) return atual;
      return {
        ...atual,
        sessao_usuario_id: usuarioId,
      };
    });
    return { ok: resultado.ok, erro: resultado.erro };
  },

  calcularBytesUtilizados(): number {
    if (!storageDisponivel()) return 0;
    try {
      const bruto = window.localStorage.getItem(obterChaveStorage()) ?? '';
      return new Blob([bruto]).size;
    } catch {
      return 0;
    }
  },

  verificarSaude(estado?: EstadoAplicacao): HealthCheckStatus {
    const atual = estado ?? this.carregarEstado();
    return {
      storage_disponivel: storageDisponivel(),
      chave_storage: obterChaveStorage(),
      versao_schema: atual.versao_schema,
      bytes_utilizados: this.calcularBytesUtilizados(),
      total_usuarios: atual.usuarios.length,
      total_sistemas: atual.sistemas.length,
      total_cenas: atual.cenas.length,
      total_pedidos: atual.pedidos.length,
      total_logs: atual.logs.length,
      total_alertas_abertos: atual.alertas.filter((a) => !a.resolvido).length,
      verificado_em: new Date().toISOString(),
    };
  },
};

export function gerarId(prefixo: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefixo}-${crypto.randomUUID().slice(0, 8)}`;
  }
  const aleatorio = Math.random().toString(36).slice(2, 10);
  return `${prefixo}-${Date.now().toString(36)}-${aleatorio}`;
}

export function anexarLog(
  estado: EstadoAplicacao,
  dados: Omit<LogAuditoria, 'id' | 'timestamp'>
): { estado: EstadoAplicacao; log: LogAuditoria } {
  const log: LogAuditoria = {
    ...dados,
    id: gerarId('log'),
    timestamp: new Date().toISOString(),
  };
  return {
    log,
    estado: {
      ...estado,
      logs: [log, ...estado.logs].slice(0, MAX_LOGS_ARMAZENADOS),
    },
  };
}

export function anexarAlerta(
  estado: EstadoAplicacao,
  dados: Omit<AlertaSeguranca, 'id' | 'timestamp' | 'resolvido'>
): { estado: EstadoAplicacao; alerta: AlertaSeguranca } {
  const alerta: AlertaSeguranca = {
    ...dados,
    id: gerarId('alrt'),
    timestamp: new Date().toISOString(),
    resolvido: false,
  };
  return {
    alerta,
    estado: {
      ...estado,
      alertas: [alerta, ...estado.alertas],
    },
  };
}
