/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_APP_NAME?: string;
  readonly VITE_STORAGE_MODE?: string;
  readonly VITE_STORAGE_PREFIX?: string;
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_BASEMAP_TILE_URL?: string;
  readonly VITE_MAX_GEO_UPLOAD_MB?: string;
  readonly VITE_OIDC_LOGIN_URL?: string;
  readonly VITE_STAC_API_URL?: string;
  readonly VITE_COG_TILER_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
