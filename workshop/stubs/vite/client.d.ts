// Local stand-in for vite/client, just enough for type checks in this workspace.
interface ImportMetaEnv { [key: string]: any; BASE_URL: string; MODE: string; DEV: boolean; PROD: boolean; SSR: boolean }
interface ImportMeta { readonly env: ImportMetaEnv; readonly url: string }
declare module '*.css' {}
declare module '*.jpg' { const src: string; export default src; }
declare module '*.jpeg' { const src: string; export default src; }
declare module '*.png' { const src: string; export default src; }
declare module '*.webp' { const src: string; export default src; }
declare module '*.glb' { const src: string; export default src; }
declare module '*.woff' { const src: string; export default src; }
declare module '*?url' { const src: string; export default src; }
declare module '*?raw' { const src: string; export default src; }
