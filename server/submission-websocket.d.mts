import type { HttpServer } from "vite";

export function attachSubmissionWebSocketServer(server: HttpServer): () => void;
