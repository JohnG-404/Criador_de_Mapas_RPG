/** Estado observável para o React (useSyncExternalStore). */
export abstract class Store {
  private version = 0;
  private listeners = new Set<() => void>();
  getVersion = () => this.version;
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  };
  protected emit() { this.version++; this.listeners.forEach((fn) => fn()); }
}
