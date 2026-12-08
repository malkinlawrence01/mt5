declare const process: { env: Record<string, string | undefined> };

declare module 'fs' {
  export function readFileSync(p: string, encoding?: string): any;
  export function writeFileSync(p: string, data: any): void;
  export function existsSync(p: string): boolean;
  export function readdirSync(p: string): string[];
  export function mkdirSync(p: string, opts?: any): void;
}

declare module 'path' {
  export function join(...p: string[]): string;
  export function dirname(p: string): string;
}

declare module 'url' {
  export function fileURLToPath(u: string): string;
}

declare module 'module' {
  export function createRequire(url: string): any;
}
