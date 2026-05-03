export {};

declare global {
  interface Window {
    mappls?: {
      Map: new (elementId: string | HTMLElement, options?: Record<string, unknown>) => any;
      Marker: new (options: Record<string, unknown>) => any;
      remove?: (options: Record<string, unknown>) => void;
    };
  }
}
