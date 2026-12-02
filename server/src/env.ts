import path from 'node:path';

const e = process.env;

export const env = {
  PORT: Number(e.PORT ?? 8080),
  HOST: e.HOST ?? '0.0.0.0',
  DATA_DIR: path.resolve(e.DATA_DIR ?? './data'),
  /** Root of the Jellyfin libraries. Filme/ and Serien/ are created below it. */
  MEDIA_DIR: path.resolve(e.MEDIA_DIR ?? './media'),
  /** ARM's COMPLETED_PATH as mounted into this container (optional). */
  ARM_COMPLETED_DIR: e.ARM_COMPLETED_DIR ? path.resolve(e.ARM_COMPLETED_DIR) : '',
  WEB_DIR: path.resolve(e.WEB_DIR ?? '../web/dist'),
  APP_PASSWORD: e.APP_PASSWORD ?? '',
  // Defaults for settings (can be changed in the UI)
  JELLYFIN_URL: e.JELLYFIN_URL ?? '',
  JELLYFIN_API_KEY: e.JELLYFIN_API_KEY ?? '',
  TMDB_API_KEY: e.TMDB_API_KEY ?? '',
  ARM_URL: e.ARM_URL ?? '',
  OPAC_URL: e.OPAC_URL ?? 'https://opac.winbiap.de/langenau',
  MVW_URL: e.MVW_URL ?? 'https://mediathekviewweb.de',
};
