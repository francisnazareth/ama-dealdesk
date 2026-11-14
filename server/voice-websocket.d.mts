import type { HttpServer } from "vite";

export function attachAtlasVoiceWebSocketServer(server: HttpServer): () => Promise<void>;
