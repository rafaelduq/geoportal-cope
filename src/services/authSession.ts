/**
 * Gestão de sessão JWT exclusivamente em `sessionStorage`.
 * Nenhum token ou credencial é gravado em `localStorage`.
 */

const PREFIXO_PADRAO = 'geoportal_cope_v1';

function obterPrefixo(): string {
  const bruto = (import.meta.env.VITE_STORAGE_PREFIX || PREFIXO_PADRAO).trim();
  return bruto || PREFIXO_PADRAO;
}

function chaveToken(): string {
  return `${obterPrefixo()}:jwt_access_token`;
}

function chaveExpiracao(): string {
  return `${obterPrefixo()}:jwt_expira_em`;
}

function sessionStorageDisponivel(): boolean {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return false;
    const probe = `${obterPrefixo()}:session_probe`;
    window.sessionStorage.setItem(probe, '1');
    window.sessionStorage.removeItem(probe);
    return true;
  } catch {
    return false;
  }
}

const listenersLimpeza = new Set<() => void>();
const handlersExpiracao = new Set<(mensagem: string) => void>();

/**
 * Registra callback síncrono disparado na troca de perfil, logout ou expiração 401
 * (usado para revogar Blob URLs de tiles COG e quicklooks em memória).
 */
export function registrarLimpezaSessao(listener: () => void): () => void {
  listenersLimpeza.add(listener);
  return () => {
    listenersLimpeza.delete(listener);
  };
}

/** Dispara imediatamente os callbacks de limpeza (troca rápida de perfil / logout). */
export function notificarTrocaOuFimDeSessao(): void {
  for (const listener of listenersLimpeza) {
    try {
      listener();
    } catch {
      // Falha isolada em um listener não pode impedir a revogação dos demais.
    }
  }
}

/** Registra handler disparado pelo cliente HTTP quando uma chamada autenticada recebe 401. */
export function registrarHandlerSessaoExpirada(
  handler: (mensagem: string) => void
): () => void {
  handlersExpiracao.add(handler);
  return () => {
    handlersExpiracao.delete(handler);
  };
}

export function notificarSessaoExpirada(mensagem: string): void {
  for (const handler of handlersExpiracao) {
    try {
      handler(mensagem);
    } catch {
      // Ignora erro isolado em handler de UI.
    }
  }
}

export function obterExpiracaoSessao(): string | null {
  if (!sessionStorageDisponivel()) return null;
  try {
    return window.sessionStorage.getItem(chaveExpiracao());
  } catch {
    return null;
  }
}

export function obterTokenSessao(): string | null {
  if (!sessionStorageDisponivel()) return null;
  try {
    const token = window.sessionStorage.getItem(chaveToken());
    if (!token || token.trim().length === 0) return null;

    const expiraEm = window.sessionStorage.getItem(chaveExpiracao());
    if (expiraEm) {
      const expMs = Date.parse(expiraEm);
      if (Number.isFinite(expMs) && expMs <= Date.now()) {
        limparSessaoJwt();
        return null;
      }
    }

    return token;
  } catch {
    return null;
  }
}

export function salvarSessaoJwt(accessToken: string, expiraEm?: string): void {
  if (!sessionStorageDisponivel()) return;
  try {
    window.sessionStorage.setItem(chaveToken(), accessToken);
    if (expiraEm) {
      window.sessionStorage.setItem(chaveExpiracao(), expiraEm);
    } else {
      window.sessionStorage.removeItem(chaveExpiracao());
    }
  } catch {
    // Falha silenciosa caso o navegador restrinja sessionStorage.
  }
}

export function limparSessaoJwt(): void {
  if (sessionStorageDisponivel()) {
    try {
      window.sessionStorage.removeItem(chaveToken());
      window.sessionStorage.removeItem(chaveExpiracao());
    } catch {
      // Ignora erro de remoção.
    }
  }
  notificarTrocaOuFimDeSessao();
}
