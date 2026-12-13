/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL?: string
  /** 'true' re-enables the video-upload UI; unset/false = link-only lessons (default). */
  readonly VITE_VIDEO_UPLOAD_ENABLED?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
