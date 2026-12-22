import type { StatusConta, Usuario } from '../types/models';
import { LABEL_PERFIL } from '../utils/scenePreview';

export type AbaPrincipal =
  | 'CATALOGO'
  | 'MEUS_PEDIDOS'
  | 'FILA_COPE'
  | 'CONSOLE_ADMIN';

interface TopBarProps {
  usuarios: Usuario[];
  usuarioAtual: Usuario | null;
  onTrocarUsuario: (usuarioId: string) => void;
  onResetarDemo: () => void;
  modoApi?: boolean;
  carregandoSessaoOuDados?: boolean;
  onSincronizarApi?: () => void;
  onSair?: () => void;
  totalCenasVisiveis: number;
  abaAtiva: AbaPrincipal;
  onTrocarAba: (aba: AbaPrincipal) => void;
  totalPedidosVisiveis: number;
  podeAcessarFilaCope: boolean;
  totalPendentesFilaCope: number;
  podeAcessarConsoleAdmin: boolean;
  totalAlertasAtivosAdmin: number;
  totalAlertasCriticosAdmin: number;
  resumoAlertasAdmin?: string;
}

function classeStatusConta(status: StatusConta): string {
  switch (status) {
    case 'ATIVA':
      return 'status-pill status-pill-ativa';
    case 'INATIVA':
      return 'status-pill status-pill-inativa';
    case 'BLOQUEADA':
      return 'status-pill status-pill-bloqueada';
  }
}

export function TopBar({
  usuarios,
  usuarioAtual,
  onTrocarUsuario,
  onResetarDemo,
  modoApi = false,
  carregandoSessaoOuDados = false,
  onSincronizarApi,
  onSair,
  totalCenasVisiveis,
  abaAtiva,
  onTrocarAba,
  totalPedidosVisiveis,
  podeAcessarFilaCope,
  totalPendentesFilaCope,
  podeAcessarConsoleAdmin,
  totalAlertasAtivosAdmin,
  totalAlertasCriticosAdmin,
  resumoAlertasAdmin,
}: TopBarProps) {
  const rotuloModulo =
    abaAtiva === 'CATALOGO'
      ? 'Módulo A & C · Catálogo e Entregas'
      : abaAtiva === 'MEUS_PEDIDOS'
        ? 'Módulo B · Meus Pedidos (STAPI)'
        : abaAtiva === 'FILA_COPE'
          ? 'Módulo D · Fila do Engenheiro COPE'
          : 'Módulo E · Console ADMIN & Governança ETIR';

  return (
    <header className="topbar">
      <div className="topbar-left">
        <div className="brand-block">
          <div className="brand-orbit" aria-hidden="true">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
              <circle cx="12" cy="12" r="4.5" stroke="#38bdf8" strokeWidth="1.6" />
              <ellipse
                cx="12"
                cy="12"
                rx="10"
                ry="4.2"
                transform="rotate(-24 12 12)"
                stroke="#38bdf8"
                strokeWidth="1.3"
                strokeDasharray="2.5 2"
              />
              <circle cx="19.5" cy="8.5" r="1.6" fill="#22d3ee" />
            </svg>
          </div>
          <div>
            <div className="brand-title-row">
              <h1 className="brand-title">Geoportal do COPE</h1>
              <span className="brand-module-pill">{rotuloModulo}</span>
              {modoApi && (
                <span
                  className="api-mode-pill mono"
                  title="Conectado ao backend real (JWT em sessionStorage)"
                >
                  API · JWT
                </span>
              )}
            </div>
            <p className="brand-subtitle">
              Acervo STAC 1.0.0 · {totalCenasVisiveis} cena(s) visível(is) · {totalPedidosVisiveis}{' '}
              pedido(s) no escopo
            </p>
          </div>
        </div>

        <nav className="topbar-nav" aria-label="Navegação principal do Geoportal">
          <button
            type="button"
            className={`nav-tab ${abaAtiva === 'CATALOGO' ? 'nav-tab-active' : ''}`}
            aria-current={abaAtiva === 'CATALOGO' ? 'page' : undefined}
            onClick={() => onTrocarAba('CATALOGO')}
          >
            Catálogo &amp; Mapa
          </button>

          <button
            type="button"
            className={`nav-tab ${abaAtiva === 'MEUS_PEDIDOS' ? 'nav-tab-active' : ''}`}
            aria-current={abaAtiva === 'MEUS_PEDIDOS' ? 'page' : undefined}
            onClick={() => onTrocarAba('MEUS_PEDIDOS')}
          >
            <span>Meus Pedidos</span>
            <span className="nav-count-pill">{totalPedidosVisiveis}</span>
          </button>

          {podeAcessarFilaCope && (
            <button
              type="button"
              className={`nav-tab ${abaAtiva === 'FILA_COPE' ? 'nav-tab-active' : ''}`}
              aria-current={abaAtiva === 'FILA_COPE' ? 'page' : undefined}
              onClick={() => onTrocarAba('FILA_COPE')}
              title="Triagem, priorização concorrente, liberações e ingestão simulada"
            >
              <span>Fila COPE</span>
              <span
                className={`nav-count-pill ${
                  totalPendentesFilaCope > 0 ? 'nav-count-pill-alert' : ''
                }`}
              >
                {totalPendentesFilaCope}
              </span>
            </button>
          )}

          {podeAcessarConsoleAdmin && (
            <button
              type="button"
              className={`nav-tab ${abaAtiva === 'CONSOLE_ADMIN' ? 'nav-tab-active' : ''}`}
              aria-current={abaAtiva === 'CONSOLE_ADMIN' ? 'page' : undefined}
              onClick={() => onTrocarAba('CONSOLE_ADMIN')}
              title={
                resumoAlertasAdmin ??
                'Higiene de contas, sistemas espaciais, auditoria ETIR e health check'
              }
            >
              <span>Console ADMIN</span>
              {totalAlertasAtivosAdmin > 0 && (
                <span
                  className={`nav-count-pill ${
                    totalAlertasCriticosAdmin > 0
                      ? 'nav-count-pill-critical'
                      : 'nav-count-pill-alert'
                  }`}
                  title={resumoAlertasAdmin}
                  aria-label={resumoAlertasAdmin}
                >
                  {totalAlertasCriticosAdmin > 0 && (
                    <span className="nav-critical-dot" aria-hidden="true" />
                  )}
                  {totalAlertasAtivosAdmin}
                </span>
              )}
            </button>
          )}
        </nav>
      </div>

      <div className="topbar-right">
        <div className="user-switcher">
          <label htmlFor="seletor-usuario-rapido" className="user-switcher-label">
            Sessão ativa
          </label>
          <div className="user-switcher-controls">
            <select
              id="seletor-usuario-rapido"
              aria-label="Alternar usuário ativo"
              className="user-select"
              value={usuarioAtual?.id ?? ''}
              disabled={carregandoSessaoOuDados}
              onChange={(e) => onTrocarUsuario(e.target.value)}
            >
              {usuarios.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.nome} [{LABEL_PERFIL[u.perfil]} · {u.status_conta}]
                </option>
              ))}
            </select>
            {usuarioAtual && (
              <span
                className={classeStatusConta(usuarioAtual.status_conta)}
                title={`Status da conta: ${usuarioAtual.status_conta} | Escopo: ${usuarioAtual.escopo_descoberta_restrita}`}
              >
                {usuarioAtual.status_conta}
              </span>
            )}
          </div>
        </div>

        {modoApi ? (
          <div className="topbar-session-actions">
            {onSincronizarApi && (
              <button
                type="button"
                className="btn-reset-demo"
                disabled={carregandoSessaoOuDados}
                onClick={onSincronizarApi}
                title="Recarregar sistemas e catálogo STAC do servidor"
              >
                {carregandoSessaoOuDados ? 'Sincronizando...' : 'Sincronizar'}
              </button>
            )}
            {onSair && (
              <button
                type="button"
                className="btn-logout-session"
                disabled={carregandoSessaoOuDados}
                onClick={onSair}
                title="Encerrar sessão JWT em sessionStorage e voltar à tela de acesso"
              >
                Sair
              </button>
            )}
          </div>
        ) : (
          <button
            type="button"
            className="btn-reset-demo"
            onClick={onResetarDemo}
            title="Restaurar dados iniciais simulados (seed.ts)"
          >
            Resetar Demo
          </button>
        )}
      </div>
    </header>
  );
}
