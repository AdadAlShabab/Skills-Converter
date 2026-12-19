declare const chrome: {
  action: {
    onClicked: { addListener: (cb: () => void | Promise<void>) => void };
  };
  runtime: {
    getURL: (path: string) => string;
  };
  tabs: {
    query: (q: { url: string }) => Promise<Array<{ id?: number; windowId?: number }>>;
    update: (id: number, props: { active: boolean }) => Promise<unknown>;
    create: (props: { url: string }) => Promise<unknown>;
  };
  windows: {
    update: (id: number, props: { focused: boolean }) => Promise<unknown>;
  };
  storage?: {
    local: {
      get: (key: string) => Promise<Record<string, unknown>>;
      set: (items: Record<string, unknown>) => Promise<void>;
    };
  };
};
