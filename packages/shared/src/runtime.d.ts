// The shared package compiles without Node or DOM types so it stays usable from Expo.
// Declare only the cross-runtime web APIs we rely on (available in Node, browsers, and Expo).
declare class URL {
  constructor(url: string, base?: string);
  readonly origin: string;
  readonly host: string;
  readonly pathname: string;
  readonly search: string;
  readonly searchParams: { get(name: string): string | null };
  readonly hash: string;
}

declare class TextEncoder {
  encode(input?: string): Uint8Array;
}

// As browsers and Node have it. React Native's Blob cannot be built from bytes or hand them over
// (no `arrayBuffer()`): code that needs either must cope, as stripVideoLocation does by returning
// the file it was given.
declare class Blob {
  constructor(parts?: (Blob | ArrayBuffer | ArrayBufferView)[], options?: { type?: string });
  readonly size: number;
  readonly type: string;
  slice(start?: number, end?: number): Blob;
  arrayBuffer(): Promise<ArrayBuffer>;
}
