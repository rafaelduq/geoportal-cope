import { useCallback, useEffect, useState } from 'react';
import {
  ApiError,
  buscarHealthApi,
  emitirTokenDevApi,
  formatarMensagemErroApi,
  listarUsuariosDevApi,
  obterApiBaseUrl,
  obterUsuarioMeApi,
} from '../services/apiClient';
import type {
  DevUserOutDTO,
  HealthApiDTO,
  UsuarioMeOutDTO,
} from '../services/apiMappers';
import { limparSessaoJwt, salvarSessaoJwt } from '../services/authSession';
import type { StatusConta } from '../types/models';
import { LABEL_PERFIL } from '../utils/scenePreview';

interface LoginScreenProps {
  avisoExterno?: string | null;
  onAutenticado: (dados: {
    usuariosDev: DevUserOutDTO[];
    usuarioDev: DevUserOutDTO;
    usuarioMe: UsuarioMeOutDTO | null;
  }) => Promise<void> | void;
}

function classeStatusContaLogin(status: StatusConta): string {
  switch (status) {
    case 'ATIVA':
      return 'status-pill status-pill-ativa';
    case 'INATIVA':
      return 'status-pill status-pill-inativa';
    case 'BLOQUEADA':
      return 'status-pill status-pill-bloqueada';
  }
}

export function LoginScreen({ avisoExterno, onAutenticado }: LoginScreenProps) {
  const [health, setHealth] = useState<HealthApiDTO | null>(null);
  const [usuariosDev, setUsuariosDev] = useState<DevUserOutDTO[]>([]);
  const [usuarioSelecionadoId, setUsuarioSelecionadoId] = useState('');
  const [carregando, setCarregando] = useState(true);
  const [autenticando, setAutenticando] = useState(false);
  const [erroCarga, setErroCarga] = useState<string | null>(null);
  const [erroLogin, setErroLogin] = useState<string | null>(null);
  const [avisoSso, setAvisoSso] = useState(false);

  const oidcLoginUrl = (import.meta.env.VITE_OIDC_LOGIN_URL || '').trim();
  const apiBaseUrl = obterApiBaseUrl();

  const carregarDadosAcesso = useCallback(async () => {
    setCarregando(true);
    setErroCarga(null);
    setErroLogin(null);

    try {
      const [healthRes, usersRes] = await Promise.allSettled([
        buscarHealthApi(),
        listarUsuariosDevApi(),
      ]);

      if (healthRes.status === 'fulfilled') {
        setHealth(healthRes.value);
      } else {
        setHealth(null);
      }

      if (usersRes.status === 'fulfilled') {
        const lista = usersRes.value;
        setUsuariosDev(lista);
        setUsuarioSelecionadoId((atual) => {
          if (atual && lista.some((u) => u.id === atual)) return atual;
          const primeiroAtivo = lista.find((u) => u.status_conta === 'ATIVA');
          return primeiroAtivo?.id ?? lista[0]?.id ?? '';
        });
      } else {
        setUsuariosDev([]);
        setErroCarga(formatarMensagemErroApi(usersRes.reason));
      }
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    void carregarDadosAcesso();
  }, [carregarDadosAcesso]);

  const usuarioSelecionado =
    usuariosDev.find((u) => u.id === usuarioSelecionadoId) ?? null;

  const handleEntrarDev = async () => {
    if (!usuarioSelecionado || autenticando) return;
    setAutenticando(true);
    setErroLogin(null);

    try {
      const tokenRes = await emitirTokenDevApi({
        usuario_id: usuarioSelecionado.id,
      });

      salvarSessaoJwt(tokenRes.access_token, tokenRes.expira_em);

      let usuarioMe: UsuarioMeOutDTO | null = null;
      try {
        usuarioMe = await obterUsuarioMeApi(undefined, false);
      } catch (erroMe) {
        if (erroMe instanceof ApiError && erroMe.status === 403) {
          // Mantém a sessão bloqueada/inativa aberta para evidenciar fail-closed na UI
          usuarioMe = null;
        } else {
          limparSessaoJwt();
          throw erroMe;
        }
      }

      await onAutenticado({
        usuariosDev,
        usuarioDev: tokenRes.usuario,
        usuarioMe,
      });
    } catch (erro) {
      setErroLogin(formatarMensagemErroApi(erro));
    } finally {
      setAutenticando(false);
    }
  };

  const handleAcionarSso = () => {
    if (oidcLoginUrl) {
      window.location.assign(oidcLoginUrl);
      return;
    }
    setAvisoSso(true);
  };

  const apiOperacional = health?.status === 'ok';
  const dbOperacional = health?.banco_postgis === 'ok';
  const storageOperacional = Boolean(health?.storage_s3?.disponivel);

  return (
    <div className="login-page">
      <div className="login-shell">
        <section className="login-brand-panel" aria-label="Identidade do Geoportal do COPE">
          <div className="login-orbit-badge" aria-hidden="true">
            <svg width="34" height="34" viewBox="0 0 24 24" fill="none">
              <circle cx="12" cy="12" r="4.5" stroke="#38bdf8" strokeWidth="1.5" />
              <ellipse
                cx="12"
                cy="12"
                rx="10"
                ry="4.2"
                transform="rotate(-24 12 12)"
                stroke="#38bdf8"
                strokeWidth="1.25"
                strokeDasharray="2.5 2"
              />
              <circle cx="19.5" cy="8.5" r="1.6" fill="#22d3ee" />
            </svg>
          </div>

          <span className="badge-eo badge-stac">
            Centro de Operações Espaciais · Plataforma EO
          </span>
          <h1 className="login-title">Geoportal do COPE</h1>
          <p className="login-subtitle">
            Canal único para consulta ao acervo STAC, solicitação de imageamento,
            priorização concorrente e entrega segura de produtos SAR, ópticos e
            comerciais com renderização COG autenticada.
          </p>

          <div className="login-security-notes">
            <div className="login-note-item">
              <span className="login-note-dot" />
              <span>
                Sessão JWT mantida exclusivamente em <code>sessionStorage</code>{' '}
                (nunca em <code>localStorage</code>).
              </span>
            </div>
            <div className="login-note-item">
              <span className="login-note-dot" />
              <span>
                Tiles COG e quicklooks requisitados com <code>Authorization: Bearer</code>{' '}
                e revogação automática de memória.
              </span>
            </div>
            <div className="login-note-item">
              <span className="login-note-dot" />
              <span>
                Validação espacial em dupla camada: sanitização local e{' '}
                <code>/api/v1/aoi/validar</code>.
              </span>
            </div>
          </div>

          <div className="login-health-card" aria-label="Status da API">
            <div className="login-health-header">
              <span className="login-health-title">Conectividade do Backend</span>
              <span
                className={`status-pill ${
                  apiOperacional ? 'status-pill-ativa' : 'status-pill-inativa'
                }`}
              >
                {carregando
                  ? 'VERIFICANDO...'
                  : apiOperacional
                    ? 'ONLINE'
                    : 'INDISPONÍVEL'}
              </span>
            </div>
            <div className="login-health-endpoint mono">{apiBaseUrl}</div>
            {health && (
              <div className="login-health-pills mono">
                <span className={dbOperacional ? 'health-chip-ok' : 'health-chip-warn'}>
                  PostGIS: {health.banco_postgis ?? 'n/d'}
                </span>
                <span className={storageOperacional ? 'health-chip-ok' : 'health-chip-warn'}>
                  S3 COG: {storageOperacional ? 'ok' : 'indisponível'}
                </span>
                <span className="health-chip-neutral">
                  AUTH: {health.auth_mode ?? 'DEV_AUTH_SWITCH'}
                </span>
              </div>
            )}
          </div>
        </section>

        <section className="login-auth-panel" aria-label="Autenticação de usuário">
          {avisoExterno && (
            <div className="inline-alert inline-alert-amber" role="alert">
              {avisoExterno}
            </div>
          )}

          <div className="login-sso-box">
            <div className="login-section-head">
              <h2>Acesso Institucional</h2>
              <span className="badge-eo badge-sensor mono">OIDC / OAuth2</span>
            </div>
            <p className="muted-note">
              Autenticação corporativa federada com MFA para operação em produção.
            </p>
            <button
              type="button"
              className="btn-login-sso"
              onClick={handleAcionarSso}
            >
              Entrar com SSO COMAER / OIDC
            </button>
            {avisoSso && !oidcLoginUrl && (
              <div className="inline-alert inline-alert-cyan">
                Ambiente em modo homologação (<code>DEV_AUTH_SWITCH</code>). A
                variável <code>VITE_OIDC_LOGIN_URL</code> ainda não está configurada;
                utilize o chaveador de perfis abaixo para autenticar.
              </div>
            )}
          </div>

          <div className="login-divider">
            <span>ou selecione um perfil homologado ({health?.auth_mode ?? 'DEV_AUTH_SWITCH'})</span>
          </div>

          <div className="login-dev-box">
            <div className="login-section-head">
              <h2>Perfis de Homologação (JWT)</h2>
              <button
                type="button"
                className="btn-card-action"
                disabled={carregando}
                onClick={() => void carregarDadosAcesso()}
              >
                {carregando ? 'Carregando...' : 'Atualizar lista'}
              </button>
            </div>

            {erroCarga && (
              <div className="inline-alert inline-alert-error" role="alert">
                <strong>Falha ao listar perfis:</strong> {erroCarga}
              </div>
            )}

            {carregando ? (
              <div className="login-loading-box">
                Consultando <code>/api/v1/auth/dev-users</code> e <code>/health</code>...
              </div>
            ) : usuariosDev.length === 0 ? (
              <div className="login-loading-box">
                Nenhum perfil DEV retornado pelo backend. Verifique a conectividade e
                clique em <strong>Atualizar lista</strong>.
              </div>
            ) : (
              <div className="login-users-list" role="radiogroup" aria-label="Perfis disponíveis">
                {usuariosDev.map((u) => {
                  const selecionado = u.id === usuarioSelecionadoId;
                  return (
                    <label
                      key={u.id}
                      className={`login-user-card ${
                        selecionado ? 'login-user-card-selected' : ''
                      }`}
                    >
                      <input
                        type="radio"
                        name="dev-user-login"
                        value={u.id}
                        checked={selecionado}
                        onChange={() => setUsuarioSelecionadoId(u.id)}
                      />
                      <div className="login-user-card-body">
                        <div className="login-user-card-top">
                          <strong>{u.nome}</strong>
                          <span className={classeStatusContaLogin(u.status_conta)}>
                            {u.status_conta}
                          </span>
                        </div>
                        <div className="login-user-card-meta">
                          <span className="badge-eo badge-sensor">
                            {LABEL_PERFIL[u.perfil]}
                          </span>
                          <span className="mono">{u.escopo_descoberta_restrita}</span>
                          {u.quantidade_cenas_restritas_autorizadas > 0 && (
                            <span className="badge-eo badge-open">
                              {u.quantidade_cenas_restritas_autorizadas} restrita(s) liberada(s)
                            </span>
                          )}
                        </div>
                        <div className="login-user-card-sub">
                          <span>{u.organizacao}</span>
                          <span className="mono">{u.email}</span>
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            )}

            {erroLogin && (
              <div className="inline-alert inline-alert-error" role="alert">
                <strong>Falha na autenticação:</strong> {erroLogin}
              </div>
            )}

            <button
              type="button"
              className="btn-primary-solid login-submit-btn"
              disabled={!usuarioSelecionado || autenticando || carregando}
              onClick={() => void handleEntrarDev()}
            >
              {autenticando
                ? 'Emitindo JWT e validando sessão...'
                : usuarioSelecionado
                  ? `Entrar como ${usuarioSelecionado.nome}`
                  : 'Selecione um perfil para entrar'}
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
