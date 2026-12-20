# Geoportal do COPE — Protótipo Local

Protótipo frontend (local-first) para centralização de consulta ao acervo de imagens, solicitação de imageamento, priorização de demandas e distribuição de produtos de sensoriamento remoto.

## Características do Protótipo
- **Execução:** 100% local via Vite + React + TypeScript + Leaflet.
- **Dados:** simulados (`seed.ts`) e persistidos em `localStorage`.
- **Segurança (Fase 1):** sanitização de `.geojson`/`.kml`, higiene de contas no Console ADMIN, painel de alertas com exportação JSON/ETIR e selo `sha256_mock` nas entregas.
- **Aviso:** não utilizar dados operacionais reais, imagens sigilosas ou credenciais corporativas neste ambiente de prototipagem.

## Como rodar (após a Etapa 1)
```bash
npm install
npm run dev
