import { useMemo, useState } from 'react';
import {
  avaliarHigieneContas,
  diasDesdeUltimoAcesso,
  filtrarCenasVisiveis,
  podeAcessarAuditoriaETIR,
  podeAlterarClassificacaoCena,
  podeAprovarLiberacaoAcesso,
  podeCriarPedido,
  podeGerenciarContas,
  podeGerenciarPedidos,
  podeGerenciarSistemas,
  podeVisualizarPedido,
} from './security/permissions';
import { storageRepository } from './services/storage';
import type { EstadoAplicacao, StatusConta } from './types/models';

const LABEL_PERFIL = {
  SOLICITANTE: 'Solicitante',
  ENGENHEIRO_COPE: 'Engenheiro COPE',
  ADMIN: 'ADMIN',
} as const;

const LABEL_MODALIDADE_PEDIDO = {
  NOVA_COLETA: 'Nova coleta (Tasking)',
  ATENDIMENTO_ACERVO: 'Atendimento pelo acervo',
  LIBERACAO_ACESSO: 'Liberação de acesso',
} as const;

function classeBadgeStatusConta(status: StatusConta): string {
  switch (status) {
    case 'ATIVA':
      return 'badge badge-success';
    case 'INATIVA':
      return 'badge badge-warning';
    case 'BLOQUEADA':
      return 'badge badge-danger';
  }
}

export function App() {
  const [estado, setEstado] = useState<EstadoAplicacao>(() =>
    storageRepository.carregarEstado()
  );

  const usuarioAtual = useMemo(
    () =>
      estado.usuarios.find((u) => u.id === estado.sessao_usuario_id) ??
      estado.usuarios[0] ??
      null,
    [estado.usuarios, estado.sessao_usuario_id]
  );

  const cenasVisiveis = useMemo(
    () => filtrarCenasVisiveis(usuarioAtual, estado.cenas),
    [usuarioAtual, estado.cenas]
  );

  const pedidosVisiveis = useMemo(
    () => estado.pedidos.filter((p) => podeVisualizarPedido(usuarioAtual, p)),
    [usuarioAtual, estado.pedidos]
  );

  const higieneContas = useMemo(
    () => avaliarHigieneContas(estado.usuarios),
    [estado.usuarios]
  );

  const healthCheck = useMemo(
    () => storageRepository.verificarSaude(estado),
    [estado]
  );

  const permissoesResumo = useMemo(
    () => [
      { label: 'Criar pedido', ok: podeCriarPedido(usuarioAtual) },
      { label: 'Gerenciar / priorizar pedidos', ok: podeGerenciarPedidos(usuarioAtual) },
      { label: 'Aprovar liberação de acesso', ok: podeAprovarLiberacaoAcesso(usuarioAtual) },
      {
        label: 'Trocar classificação ABERTA/RESTRITA',
        ok: podeAlterarClassificacaoCena(usuarioAtual),
      },
      { label: 'Cadastrar sistemas espaciais', ok: podeGerenciarSistemas(usuarioAtual) },
      { label: 'Higiene de contas', ok: podeGerenciarContas(usuarioAtual) },
      { label: 'Auditoria e Alertas ETIR', ok: podeAcessarAuditoriaETIR(usuarioAtual) },
    ],
    [usuarioAtual]
  );

  const handleTrocarUsuario = (novoUsuarioId: string) => {
    const resultado = storageRepository.atualizarEstado((atual) => {
      if (!atual.usuarios.some((u) => u.id === novoUsuarioId)) return atual;
      return {
        ...atual,
        sessao_usuario_id: novoUsuarioId,
      };
    });
    setEstado(resultado.estado);
  };

  const handleResetarSeed = () => {
    setEstado(storageRepository.resetarParaSeed());
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-title-group">
          <h1 className="topbar-title">Geoportal do COPE</h1>
          <p className="topbar-subtitle">
            Etapa 1 — Fundação, tipos STAC/STAPI, permissions.ts, geoSanitizer.ts e storage.ts
          </p>
        </div>

        <div className="topbar-actions">
          <span className="badge badge-info">Protótipo Local (localStorage)</span>
          <button type="button" onClick={handleResetarSeed}>
            Restaurar seed inicial
          </button>
        </div>
      </header>

      <main className="container">
        <section className="card" aria-labelledby="sec-sessao">
          <h2 id="sec-sessao">Troca de perfil (simulação local)</h2>
          <div className="field-row" style={{ marginBottom: '1rem' }}>
            <label className="field-label" htmlFor="seletor-usuario">
              Usuário ativo na sessão:
            </label>
            <select
              id="seletor-usuario"
              value={usuarioAtual?.id ?? ''}
              onChange={(e) => handleTrocarUsuario(e.target.value)}
            >
              {estado.usuarios.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.nome} — [{LABEL_PERFIL[u.perfil]} | {u.status_conta}]
                </option>
              ))}
            </select>
          </div>

          {usuarioAtual && usuarioAtual.status_conta !== 'ATIVA' && (
            <div className="banner banner-danger" role="alert" style={{ marginBottom: '1rem' }}>
              <strong>Regra fail-closed ativa:</strong> a conta está com status{' '}
              <strong>{usuarioAtual.status_conta}</strong>. Todas as cenas, pedidos e ações foram
              bloqueados pelo <code className="mono">permissions.ts</code>.
            </div>
          )}

          {usuarioAtual && (
            <dl className="meta-list">
              <div className="meta-item">
                <dt>Perfil</dt>
                <dd>{LABEL_PERFIL[usuarioAtual.perfil]}</dd>
              </div>
              <div className="meta-item">
                <dt>Status da conta</dt>
                <dd>
                  <span className={classeBadgeStatusConta(usuarioAtual.status_conta)}>
                    {usuarioAtual.status_conta}
                  </span>
                </dd>
              </div>
              <div className="meta-item">
                <dt>Escopo RESTRITA</dt>
                <dd className="mono">{usuarioAtual.escopo_descoberta_restrita}</dd>
              </div>
              <div className="meta-item">
                <dt>Último acesso</dt>
                <dd>{diasDesdeUltimoAcesso(usuarioAtual)} dia(s) atrás</dd>
              </div>
            </dl>
          )}
        </section>

        {podeGerenciarContas(usuarioAtual) &&
          (higieneContas.excessoAdmins || higieneContas.inativasAindaHabilitadas.length > 0) && (
            <section
              className="banner banner-warning"
              aria-label="Alertas preliminares de higiene de contas"
            >
              <strong>Prévia de Higiene de Contas (Console ADMIN na Etapa 5):</strong>{' '}
              {higieneContas.excessoAdmins && (
                <span>
                  {higieneContas.adminsAtivos.length} contas ADMIN ativas detectadas (limite
                  recomendado: 2).{' '}
                </span>
              )}
              {higieneContas.inativasAindaHabilitadas.length > 0 && (
                <span>
                  {higieneContas.inativasAindaHabilitadas.length} conta(s) com mais de 90 dias sem
                  acesso ainda habilitada(s).
                </span>
              )}
            </section>
          )}

        <section className="card" aria-labelledby="sec-permissoes">
          <h2 id="sec-permissoes">Permissões calculadas (permissions.ts puro)</h2>
          <div className="perm-grid">
            {permissoesResumo.map((perm) => (
              <div key={perm.label} className="perm-item">
                <span>{perm.label}</span>
                <span className={perm.ok ? 'badge badge-success' : 'badge badge-danger'}>
                  {perm.ok ? 'Permitido' : 'Negado'}
                </span>
              </div>
            ))}
          </div>
        </section>

        <section className="card" aria-labelledby="sec-cenas">
          <h2 id="sec-cenas">
            Visibilidade de cenas STAC ({cenasVisiveis.length} de {estado.cenas.length} visíveis —
            Trava 1)
          </h2>

          {cenasVisiveis.length === 0 ? (
            <div className="empty-state">
              Nenhuma cena disponível para este usuário (conta bloqueada, inativa ou sem escopo).
            </div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Modo</th>
                    <th>Identificador</th>
                    <th>Sensor</th>
                    <th>Classificação</th>
                    <th>Região / Detalhes</th>
                    <th>Integridade (file:checksum)</th>
                  </tr>
                </thead>
                <tbody>
                  {cenasVisiveis.map((item) => {
                    if (item.modo === 'DESCOBERTA_RESTRITA') {
                      return (
                        <tr key={item.id}>
                          <td>
                            <span className="badge badge-warning">DESCOBERTA</span>
                          </td>
                          <td className="mono">{item.stac_id_mascarado}</td>
                          <td>{item.tipo_sensor}</td>
                          <td>
                            <span className="badge badge-danger">RESTRITA</span>
                          </td>
                          <td>
                            <strong>{item.regiao_label}</strong> ({item.periodo_mes_ano}) —{' '}
                            <span className="muted">
                              Sem miniatura nem footprint no mapa. Ação: Solicitar Liberação.
                            </span>
                          </td>
                          <td className="muted">Omitido (protegido)</td>
                        </tr>
                      );
                    }

                    return (
                      <tr key={item.cena.id}>
                        <td>
                          <span className="badge badge-info">COMPLETO</span>
                        </td>
                        <td className="mono">{item.cena.stac_id}</td>
                        <td>{item.cena.tipo_sensor}</td>
                        <td>
                          <span
                            className={
                              item.cena.classificacao === 'ABERTA'
                                ? 'badge badge-success'
                                : 'badge badge-danger'
                            }
                          >
                            {item.cena.classificacao}
                          </span>
                        </td>
                        <td>
                          <strong>{item.cena.titulo}</strong> — {item.cena.regiao_label}
                        </td>
                        <td className="mono">{item.cena.sha256_mock.slice(0, 22)}...</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="card" aria-labelledby="sec-pedidos">
          <h2 id="sec-pedidos">
            Pedidos visíveis ({pedidosVisiveis.length} de {estado.pedidos.length} — Trava 2)
          </h2>

          {pedidosVisiveis.length === 0 ? (
            <div className="empty-state">Nenhum pedido visível para esta conta.</div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Código</th>
                    <th>Modalidade</th>
                    <th>Status Interno</th>
                    <th>STAPI Status</th>
                    <th>Prioridade</th>
                    <th>Título</th>
                  </tr>
                </thead>
                <tbody>
                  {pedidosVisiveis.map((p) => (
                    <tr key={p.id}>
                      <td className="mono">{p.codigo}</td>
                      <td>{LABEL_MODALIDADE_PEDIDO[p.modalidade]}</td>
                      <td>
                        <span className="badge badge-info">{p.status}</span>
                      </td>
                      <td className="mono">{p.stapi_order_status}</td>
                      <td>{p.prioridade}</td>
                      <td>{p.titulo}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>

      <footer className="footer">
        <span>
          Health Check local: <strong>{healthCheck.storage_disponivel ? 'OK' : 'Indisponível'}</strong>{' '}
          | Chave: <code className="mono">{healthCheck.chave_storage}</code> | Schema v
          {healthCheck.versao_schema}
        </span>
        <span>
          {healthCheck.bytes_utilizados} bytes em uso | {healthCheck.total_cenas} cenas |{' '}
          {healthCheck.total_pedidos} pedidos | {healthCheck.total_logs} logs |{' '}
          {healthCheck.total_alertas_abertos} alerta(s) aberto(s)
        </span>
      </footer>
    </div>
  );
}
