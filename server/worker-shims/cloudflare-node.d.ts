declare module 'cloudflare:node' {
  export interface WorkerFetchHandler {
    fetch(
      request: Request,
      env?: Record<string, unknown>,
      ctx?: { waitUntil(promise: Promise<unknown>): void; passThroughOnException(): void },
    ): Promise<Response>;
  }

  export function httpServerHandler(options: { port: number }): WorkerFetchHandler;
}
