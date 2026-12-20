import type { CenaSTAC, ClassificacaoCena, PerfilUsuario, TipoSensor } from '../types/models';

export const LABEL_PERFIL: Record<PerfilUsuario, string> = {
  SOLICITANTE: 'Solicitante',
  ENGENHEIRO_COPE: 'Engenheiro COPE',
  ADMIN: 'ADMIN',
};

export const LABEL_SENSOR: Record<TipoSensor, string> = {
  SAR: 'SAR (Radar)',
  OPTICO: 'Óptico',
  COMERCIAL: 'Comercial VHR',
};

export const LABEL_CLASSIFICACAO: Record<ClassificacaoCena, string> = {
  ABERTA: 'ABERTA',
  RESTRITA: 'RESTRITA',
};

export function formatarDataHoraPtBr(iso: string): string {
  const data = new Date(iso);
  if (Number.isNaN(data.getTime())) return 'Data indisponível';
  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(data);
}

export function formatarDataCurtaPtBr(iso: string): string {
  const data = new Date(iso);
  if (Number.isNaN(data.getTime())) return 'Data indisponível';
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(data);
}

function escaparXml(texto: string): string {
  return texto
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function validarCorHex(cor: string): string {
  return /^#[0-9a-fA-F]{6}$/.test(cor) ? cor : '#38bdf8';
}

/**
 * Gera uma miniatura/overlay SVG 100% local (sem chamadas externas) para cenas
 * explicitamente autorizadas pelo permissions.ts.
 */
export function gerarDataUrlPreviewCena(cena: CenaSTAC): string {
  const cor = validarCorHex(cena.preview_cor);
  const stacId = escaparXml(cena.stac_id);
  const dataCurta = escaparXml(formatarDataCurtaPtBr(cena.data_aquisicao));
  const gsd = `${cena.resolucao_m.toFixed(1)} m`;

  let camadaSensor = '';

  if (cena.tipo_sensor === 'SAR') {
    camadaSensor = `
      <rect width="480" height="360" fill="#060d18" />
      <g opacity="0.55" stroke="${cor}" stroke-width="1.2">
        <path d="M-20 40 L500 120 M-20 95 L500 175 M-20 150 L500 230 M-20 205 L500 285 M-20 260 L500 340" fill="none" />
        <path d="M0 320 Q120 220 240 245 T480 140" stroke-width="3" fill="none" opacity="0.85" />
        <path d="M0 245 Q150 155 280 185 T480 75" stroke-width="2" fill="none" opacity="0.7" />
      </g>
      <g fill="${cor}" opacity="0.22">
        <polygon points="40,260 155,190 230,225 140,310" />
        <polygon points="240,145 375,85 430,155 310,205" />
      </g>
      <g stroke="#38bdf8" stroke-opacity="0.18" stroke-width="1">
        <line x1="0" y1="90" x2="480" y2="90" stroke-dasharray="4 6" />
        <line x1="0" y1="180" x2="480" y2="180" stroke-dasharray="4 6" />
        <line x1="0" y1="270" x2="480" y2="270" stroke-dasharray="4 6" />
        <line x1="160" y1="0" x2="160" y2="360" stroke-dasharray="4 6" />
        <line x1="320" y1="0" x2="320" y2="360" stroke-dasharray="4 6" />
      </g>
    `;
  } else if (cena.tipo_sensor === 'OPTICO') {
    const opacidadeNuvem = cena.nuvens_pct !== null ? Math.min(0.45, Math.max(0.08, cena.nuvens_pct / 100)) : 0.1;
    camadaSensor = `
      <defs>
        <linearGradient id="bgOpt" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#0b1f2e" />
          <stop offset="55%" stop-color="${cor}" stop-opacity="0.62" />
          <stop offset="100%" stop-color="#082f49" />
        </linearGradient>
      </defs>
      <rect width="480" height="360" fill="url(#bgOpt)" />
      <g fill="${cor}" opacity="0.38">
        <path d="M0 190 C90 120 180 230 270 165 C350 105 420 145 480 110 L480 360 L0 360 Z" />
      </g>
      <g fill="#22d3ee" opacity="0.16">
        <path d="M0 265 C110 215 190 295 310 235 C390 195 440 220 480 205 L480 360 L0 360 Z" />
      </g>
      <g fill="#f8fafc" opacity="${opacidadeNuvem.toFixed(2)}">
        <ellipse cx="115" cy="82" rx="68" ry="22" />
        <ellipse cx="345" cy="118" rx="84" ry="26" />
      </g>
    `;
  } else {
    camadaSensor = `
      <rect width="480" height="360" fill="#0d1324" />
      <g stroke="${cor}" stroke-opacity="0.35" stroke-width="1">
        <path d="M0 60 H480 M0 120 H480 M0 180 H480 M0 240 H480 M0 300 H480" />
        <path d="M80 0 V360 M160 0 V360 M240 0 V360 M320 0 V360 M400 0 V360" />
      </g>
      <g fill="${cor}" opacity="0.45">
        <rect x="64" y="84" width="76" height="48" rx="3" />
        <rect x="172" y="138" width="96" height="62" rx="3" />
        <rect x="296" y="72" width="110" height="54" rx="3" />
        <rect x="242" y="224" width="142" height="66" rx="3" />
      </g>
      <g stroke="#e2e8f0" stroke-opacity="0.45" stroke-width="1.5" fill="none">
        <path d="M18 42 V18 H42" />
        <path d="M438 18 H462 V42" />
        <path d="M18 318 V342 H42" />
        <path d="M438 342 H462 V318" />
      </g>
    `;
  }

  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 360" width="480" height="360">
      ${camadaSensor}
      <rect x="0" y="302" width="480" height="58" fill="#020617" fill-opacity="0.76" />
      <text x="16" y="326" fill="#f8fafc" font-family="ui-monospace, Menlo, monospace" font-size="14" font-weight="700">${stacId}</text>
      <text x="16" y="346" fill="#94a3b8" font-family="system-ui, sans-serif" font-size="12">${escaparXml(cena.tipo_sensor)} · GSD ${gsd} · ${dataCurta}</text>
    </svg>
  `.trim();

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
