# Regras do Protótipo — Geoportal do COPE

## 1. Idioma e Stack
- Responder, comentar e rotular toda a interface em Português (pt-BR).
- Stack: React + Vite + TypeScript + Leaflet.
- Persistência: 100% local no navegador (`localStorage`), com dados simulados (`seed.ts`).
- Proibido colocar credenciais, tokens ou segredos hardcoded no código.

## 2. Escopo Funcional
- Canal único para consulta ao acervo, solicitação de imagens, priorização e acompanhamento de entregas (SAR, óptico e comercial).
- Perfis: `Solicitante`, `Engenheiro COPE` e `ADMIN` (não incluir CCOI).
- Sistemas espaciais cadastráveis livremente pelo `ADMIN` (nomes sugeridos entram apenas como dados iniciais de exemplo).
- Controle de acesso centralizado em `permissions.ts` puro, diferenciando cenas `ABERTA` e `RESTRITA`.

## 3. Mapa e Interface (Leaflet)
- Usar basemaps públicos que não exijam chave de API.
- Garantir que o controle deslizante (Swipe) não sobreponha nem trave os botões de zoom.

## 4. Proteção Cibernética (Fase 1 — Nível de Aplicação)
1. **Sanitização de Uploads (`src/services/geoSanitizer.ts`)**: validar `.geojson`/`.kml` (extensão, até 5 MB, JSON/XML válido, limites de lat/lon e bloqueio de `<script>`, `onload`, `javascript:`, `<iframe>`). Em caso de falha, bloquear no mapa, avisar o usuário e registrar na auditoria.
2. **Higiene de Contas no ADMIN**: manter `ultimo_acesso_em` e `status_conta` (`ATIVA` | `INATIVA` | `BLOQUEADA`), filtro de contas inativas (> 90 dias), bloqueio imediato e banner de alerta se houver > 2 `ADMIN` ativos ou contas inativas ainda habilitadas.
3. **Alertas de Segurança (ETIR)**: aba específica na auditoria do `ADMIN` destacando tentativas negadas em cenas `RESTRITA`, acesso fora do escopo, bloqueio de conta, troca de classificação (`ABERTA` ↔ `RESTRITA`) e picos de download/recorte, com botão **"Exportar Pacote de Incidente (JSON/ETIR)"**.
4. **Integridade e Health Check**: exibir `sha256_mock` nos detalhes da cena e nos modais de entrega (Download Completo, Clip & Ship e FTP), além de um card discreto de *Status do Protótipo / Health Check* no rodapé do Console `ADMIN`.
