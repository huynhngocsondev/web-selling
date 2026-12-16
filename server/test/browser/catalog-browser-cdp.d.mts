interface NetworkRequest {
  url: string;
  method: string;
  postData?: string;
}
export interface ChromeEvents {
  'Network.requestWillBeSent': { request: NetworkRequest };
  'Fetch.requestPaused': { requestId: string; request: NetworkRequest };
  'Network.responseReceived': { response: { url: string; status: number } };
  'Runtime.consoleAPICalled': { type: string; args?: { value?: unknown; description?: string }[] };
  'Runtime.exceptionThrown': { exceptionDetails?: { exception?: { description?: string }; text?: string } };
  'Log.entryAdded': { entry?: { level: string; url?: string; text: string } };
  'Page.javascriptDialogOpening': { type: string; message: string };
  'Page.loadEventFired': { timestamp: number };
}
export interface CatalogBrowser {
  command(method: string, params?: Record<string, unknown>): Promise<unknown>;
  evaluate<T = unknown>(expression: string): Promise<T>;
  waitFor(expression: string, label: string): Promise<void>;
  setField(label: string, value: string): Promise<void>;
  clickText(selector: string, text: string): Promise<void>;
  navigate(url: string): Promise<void>;
  setViewport(width: number, height?: number): Promise<void>;
  pressKey(key: string, code: string, windowsVirtualKeyCode: number): Promise<void>;
  on<K extends keyof ChromeEvents>(method: K, handler: (event: ChromeEvents[K]) => void): void;
  responses: unknown[];
  close(): void;
}
export function connectCatalogChrome(applicationUrl: string, exactTargetUrl: string): Promise<CatalogBrowser>;
