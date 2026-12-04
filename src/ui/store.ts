// Tiny observable store bridging the simulation and the Preact UI.
type Listener = () => void;

export class Store<T extends object> {
  private listeners = new Set<Listener>();
  constructor(public state: T) {}
  get(): T { return this.state; }
  set(patch: Partial<T>) {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
  }
  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }
}
