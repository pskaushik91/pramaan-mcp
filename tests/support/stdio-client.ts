/** A minimal JSON-RPC client over a child process's stdio, for the protocol and packaging tests. */
import { spawn, type ChildProcess } from 'node:child_process';

export interface RpcMessage {
  jsonrpc: '2.0';
  id?: number | string;
  method?: string;
  result?: Record<string, unknown> & { _meta?: Record<string, unknown> };
  error?: { code: number; message: string; data?: unknown };
  params?: Record<string, unknown>;
}

export interface ExitInfo {
  code: number | null;
  signal: NodeJS.Signals | null;
}

export class StdioClient {
  readonly stdoutLines: string[] = [];
  readonly stderr: string[] = [];
  private buffer = '';
  private nextId = 1;
  /** The id of the request sent last, for `notifications/cancelled`. */
  lastRequestId = 0;
  private waiting = new Map<number | string, (message: RpcMessage) => void>();
  readonly exited: Promise<ExitInfo>;

  constructor(readonly child: ChildProcess) {
    child.stdout!.setEncoding('utf8');
    child.stderr!.setEncoding('utf8');
    child.stdout!.on('data', (chunk: string) => this.onData(chunk));
    child.stderr!.on('data', (chunk: string) => this.stderr.push(chunk));
    this.exited = new Promise((resolve) => child.once('exit', (code, signal) => resolve({ code, signal })));
  }

  static start(command: string, args: string[], options: { shell?: boolean; env?: NodeJS.ProcessEnv; cwd?: string } = {}): StdioClient {
    return new StdioClient(spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, ...options }));
  }

  private onData(chunk: string): void {
    this.buffer += chunk;
    let newline: number;
    while ((newline = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, newline).replace(/\r$/, '');
      this.buffer = this.buffer.slice(newline + 1);
      if (line === '') continue;
      this.stdoutLines.push(line);
      try {
        const message = JSON.parse(line) as RpcMessage;
        if (message.method !== undefined && message.id !== undefined) this.answerServerRequest(message);
        else if (message.id !== undefined) this.waiting.get(message.id)?.(message);
      } catch {
        // Not JSON: left in stdoutLines for the "no stdout noise" check.
      }
    }
  }

  /** Answers to requests the server sends (a 2025-era server asks for roots); keyed by method. */
  readonly serverRequestHandlers = new Map<string, (params: Record<string, unknown> | undefined) => unknown>();
  /** The methods of the requests the server sent. */
  readonly serverRequests: string[] = [];

  private answerServerRequest(message: RpcMessage): void {
    this.serverRequests.push(message.method!);
    const handler = this.serverRequestHandlers.get(message.method!);
    const reply = handler
      ? { jsonrpc: '2.0', id: message.id, result: handler(message.params) }
      : { jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'not supported by this test client' } };
    this.child.stdin!.write(`${JSON.stringify(reply)}\n`);
  }

  /** What a failing test needs to see: whether the process is alive, what it wrote to stdout and stderr. */
  describe(): string {
    const stdout = this.stdoutLines.join(' | ').slice(0, 1000);
    return `pid ${this.child.pid}, exitCode ${this.child.exitCode}, signal ${this.child.signalCode}, stdout [${stdout}], stderr [${this.stderr.join('').slice(0, 1000)}]`;
  }

  /** Every notification the server sent, parsed, in order. */
  notifications(method: string): { params?: Record<string, unknown> }[] {
    const found: { params?: Record<string, unknown> }[] = [];
    for (const line of this.stdoutLines) {
      try {
        const message = JSON.parse(line) as RpcMessage;
        if (message.method === method && message.id === undefined) found.push(message);
      } catch {
        // not JSON
      }
    }
    return found;
  }

  notify(method: string, params?: unknown): void {
    this.child.stdin!.write(`${JSON.stringify({ jsonrpc: '2.0', method, ...(params === undefined ? {} : { params }) })}\n`);
  }

  request(method: string, params?: unknown, timeoutMs = 20_000): Promise<RpcMessage> {
    const id = this.nextId++;
    this.lastRequestId = id;
    const reply = new Promise<RpcMessage>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`no answer to ${method} in ${timeoutMs} ms; ${this.describe()}`)), timeoutMs);
      this.waiting.set(id, (message) => {
        clearTimeout(timer);
        resolve(message);
      });
    });
    this.child.stdin!.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, ...(params === undefined ? {} : { params }) })}\n`);
    return reply;
  }

  /** Closes stdin, as a client does when it is done, and waits for the process to exit. */
  async closeStdin(timeoutMs = 10_000): Promise<ExitInfo> {
    this.child.stdin!.end();
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        this.child.kill();
        reject(new Error(`the server did not exit within ${timeoutMs} ms of stdin closing; ${this.describe()}`));
      }, timeoutMs);
    });
    try {
      return await Promise.race([this.exited, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }
}
