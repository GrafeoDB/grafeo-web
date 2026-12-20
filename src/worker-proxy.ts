import { engineOptionsOf } from './engine-options';
import type {
  BatchEdge,
  CompactReport,
  CreateOptions,
  DatabaseInfo,
  DatabaseSnapshot,
  ExecuteAsOfOptions,
  ExecuteOptions,
  HybridSearchOptions,
  ImportRowsOptions,
  LpgImportData,
  LpgImportResult,
  MemoryUsage,
  MmrSearchOptions,
  NodeEdge,
  NodeEdgesOptions,
  RawQueryResult,
  RdfImportData,
  RdfImportResult,
  SchemaInfo,
  SearchResult,
  StorageStats,
  TextIndexOptions,
  TimePoint,
  TextSearchOptions,
  UpsertEdgesOptions,
  UpsertNodesOptions,
  UpsertSummary,
  VectorIndexOptions,
  VectorResult,
  VectorSearchOptions,
  WorkerRequest,
  WorkerResponse,
} from './types';

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
}

/**
 * Main-thread proxy that communicates with a WASM Worker.
 *
 * All calls are serialized as messages and sent to the Worker thread.
 * The API is identical to direct-mode GrafeoDB.
 */
export class WorkerProxy {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<number, PendingRequest>();

  /** Initialize the Worker and the WASM database inside it. */
  async init(options?: CreateOptions): Promise<void> {
    // Guard against double-init: terminate existing worker first
    if (this.worker) {
      this.worker.terminate();
      for (const request of this.pending.values()) {
        request.reject(new Error('Worker re-initialized'));
      }
      this.pending.clear();
      this.worker = null;
    }

    if (options?.worker instanceof Worker) {
      // Use pre-created Worker (bundler-friendly: caller handles URL resolution)
      this.worker = options.worker;
    } else {
      // Auto-create the Worker from dist/worker.js next to this module. Kept as
      // one `new Worker(new URL(..., import.meta.url))` expression, the form
      // bundlers (Vite, webpack 5) detect and bundle. import.meta.url is ESM-only.
      this.worker = new Worker(
        // eslint-disable-next-line @typescript-eslint/ban-ts-comment
        // @ts-ignore: import.meta.url is ESM-only; the CJS build warns, the worker is ESM-first
        new URL('./worker.js', import.meta.url),
        { type: 'module' },
      );
    }

    this.worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const { id, result, error, errorInfo } = event.data;
      const request = this.pending.get(id);
      if (!request) return;

      this.pending.delete(id);
      if (error !== undefined) {
        const err = new Error(error);
        if (errorInfo?.name) err.name = errorInfo.name;
        if (errorInfo?.gqlStatus) {
          (err as Error & { gqlStatus?: string }).gqlStatus = errorInfo.gqlStatus;
        }
        request.reject(err);
      } else {
        request.resolve(result);
      }
    };

    this.worker.onerror = (event) => {
      // Reject all pending requests on worker error
      const error = new Error(event.message || 'Worker error');
      for (const request of this.pending.values()) {
        request.reject(error);
      }
      this.pending.clear();
    };

    // Send only serializable options to the worker (Worker instances and
    // callbacks can't be cloned)
    const initOptions = options
      ? {
          persist: options.persist,
          persistInterval: options.persistInterval,
          ...engineOptionsOf(options),
        }
      : undefined;
    try {
      await this.send('init', [initOptions]);
    } catch (error) {
      // No database to return: stop a worker this proxy started, or it keeps
      // its engine loaded with no handle left to end it. A worker the caller
      // passed in stays theirs.
      if (!(options?.worker instanceof Worker)) {
        this.worker?.terminate();
      }
      this.worker = null;
      throw error;
    }
  }

  /** Send a message to the Worker and wait for a response. */
  private send(method: string, args: unknown[] = []): Promise<unknown> {
    return new Promise((resolve, reject) => {
      if (!this.worker) {
        reject(new Error('Worker not initialized'));
        return;
      }

      const id = this.nextId++;
      this.pending.set(id, { resolve, reject });

      const message: WorkerRequest = { id, method, args };
      this.worker.postMessage(message);
    });
  }

  async version(): Promise<string> {
    return (await this.send('version')) as string;
  }

  async execute(
    query: string,
    options?: ExecuteOptions,
  ): Promise<Record<string, unknown>[]> {
    return (await this.send('execute', [query, options])) as Record<
      string,
      unknown
    >[];
  }

  async executeRaw(query: string, options?: ExecuteOptions): Promise<RawQueryResult> {
    return (await this.send('executeRaw', [query, options])) as RawQueryResult;
  }

  async nodeCount(): Promise<number> {
    return (await this.send('nodeCount')) as number;
  }

  async edgeCount(): Promise<number> {
    return (await this.send('edgeCount')) as number;
  }

  async getNodeEdges(id: number, options?: NodeEdgesOptions): Promise<NodeEdge[]> {
    return (await this.send('getNodeEdges', [id, options])) as NodeEdge[];
  }

  async detachDeleteNode(id: number): Promise<boolean> {
    return (await this.send('detachDeleteNode', [id])) as boolean;
  }

  async schema(): Promise<SchemaInfo> {
    return (await this.send('schema')) as SchemaInfo;
  }

  async storageStats(): Promise<StorageStats> {
    return (await this.send('storageStats')) as StorageStats;
  }

  async export(): Promise<DatabaseSnapshot> {
    return (await this.send('export')) as DatabaseSnapshot;
  }

  async import(snapshot: DatabaseSnapshot): Promise<void> {
    await this.send('import', [snapshot]);
  }

  async clear(): Promise<void> {
    await this.send('clear');
  }

  async createTextIndex(label: string, property: string, options?: TextIndexOptions): Promise<void> {
    await this.send('createTextIndex', [label, property, options]);
  }

  async dropTextIndex(label: string, property: string): Promise<boolean> {
    return (await this.send('dropTextIndex', [label, property])) as boolean;
  }

  async rebuildTextIndex(label: string, property: string): Promise<void> {
    await this.send('rebuildTextIndex', [label, property]);
  }

  async textSearch(
    label: string,
    property: string,
    query: string,
    k: number,
    options?: TextSearchOptions,
  ): Promise<SearchResult[]> {
    return (await this.send('textSearch', [label, property, query, k, options])) as SearchResult[];
  }

  async hybridSearch(
    label: string,
    textProp: string,
    vectorProp: string,
    queryText: string,
    k: number,
    options?: HybridSearchOptions,
  ): Promise<SearchResult[]> {
    return (await this.send('hybridSearch', [label, textProp, vectorProp, queryText, k, options])) as SearchResult[];
  }

  async createVectorIndex(label: string, property: string, options?: VectorIndexOptions): Promise<void> {
    await this.send('createVectorIndex', [label, property, options]);
  }

  async dropVectorIndex(label: string, property: string): Promise<boolean> {
    return (await this.send('dropVectorIndex', [label, property])) as boolean;
  }

  async rebuildVectorIndex(label: string, property: string): Promise<void> {
    await this.send('rebuildVectorIndex', [label, property]);
  }

  async vectorSearch(
    label: string,
    property: string,
    query: Float32Array,
    k: number,
    options?: VectorSearchOptions,
  ): Promise<VectorResult[]> {
    return (await this.send('vectorSearch', [label, property, query, k, options])) as VectorResult[];
  }

  async mmrSearch(
    label: string,
    property: string,
    query: Float32Array,
    k: number,
    options?: MmrSearchOptions,
  ): Promise<VectorResult[]> {
    return (await this.send('mmrSearch', [label, property, query, k, options])) as VectorResult[];
  }

  async batchVectorSearch(
    label: string,
    property: string,
    queries: (Float32Array | number[])[],
    k: number,
    options?: VectorSearchOptions,
  ): Promise<VectorResult[][]> {
    return (await this.send('batchVectorSearch', [label, property, queries, k, options])) as VectorResult[][];
  }

  async createProjection(name: string, nodeLabels?: string[], edgeTypes?: string[]): Promise<boolean> {
    return (await this.send('createProjection', [name, nodeLabels, edgeTypes])) as boolean;
  }

  async dropProjection(name: string): Promise<boolean> {
    return (await this.send('dropProjection', [name])) as boolean;
  }

  async listProjections(): Promise<string[]> {
    return (await this.send('listProjections')) as string[];
  }

  async setSchema(name: string): Promise<void> {
    await this.send('setSchema', [name]);
  }

  async resetSchema(): Promise<void> {
    await this.send('resetSchema');
  }

  async currentSchema(): Promise<string | undefined> {
    return (await this.send('currentSchema')) as string | undefined;
  }

  async compact(): Promise<CompactReport> {
    return (await this.send('compact')) as CompactReport;
  }

  async clearPlanCache(): Promise<void> {
    await this.send('clearPlanCache');
  }

  async memoryUsage(): Promise<MemoryUsage> {
    return (await this.send('memoryUsage')) as MemoryUsage;
  }

  async info(): Promise<DatabaseInfo> {
    return (await this.send('info')) as DatabaseInfo;
  }

  async importRows(rows: Record<string, unknown>[], options: ImportRowsOptions): Promise<number> {
    return (await this.send('importRows', [rows, options])) as number;
  }

  async importLpg(data: LpgImportData): Promise<LpgImportResult> {
    return (await this.send('importLpg', [data])) as LpgImportResult;
  }

  async importRdf(data: RdfImportData): Promise<RdfImportResult> {
    return (await this.send('importRdf', [data])) as RdfImportResult;
  }

  async batchCreateNodesWithProps(labels: string | string[], rows: Record<string, unknown>[]): Promise<number[]> {
    return (await this.send('batchCreateNodesWithProps', [labels, rows])) as number[];
  }

  async batchCreateEdges(edges: BatchEdge[]): Promise<number[]> {
    return (await this.send('batchCreateEdges', [edges])) as number[];
  }

  async upsertNodes(
    labels: string | string[],
    rows: Record<string, unknown>[],
    options?: UpsertNodesOptions,
  ): Promise<UpsertSummary> {
    return (await this.send('upsertNodes', [labels, rows, options])) as UpsertSummary;
  }

  async upsertEdges(
    edgeType: string,
    rows: Record<string, unknown>[],
    options?: UpsertEdgesOptions,
  ): Promise<UpsertSummary> {
    return (await this.send('upsertEdges', [edgeType, rows, options])) as UpsertSummary;
  }

  async beginTransaction(): Promise<void> {
    await this.send('beginTransaction');
  }

  async commitTransaction(): Promise<void> {
    await this.send('commitTransaction');
  }

  async rollbackTransaction(): Promise<void> {
    await this.send('rollbackTransaction');
  }

  async isTransactionActive(): Promise<boolean> {
    return (await this.send('isTransactionActive')) as boolean;
  }

  async executeAsOf(
    query: string,
    point: TimePoint,
    options?: ExecuteAsOfOptions,
  ): Promise<Record<string, unknown>[]> {
    return (await this.send('executeAsOf', [query, point, options])) as Record<string, unknown>[];
  }

  async epochAsOf(point: TimePoint): Promise<bigint> {
    return (await this.send('epochAsOf', [point])) as bigint;
  }

  async currentEpoch(): Promise<bigint> {
    return (await this.send('currentEpoch')) as bigint;
  }

  async signedExport(key: Uint8Array): Promise<Uint8Array> {
    return (await this.send('signedExport', [key])) as Uint8Array;
  }

  async signedImport(data: Uint8Array, key: Uint8Array): Promise<void> {
    await this.send('signedImport', [data, key]);
  }

  async close(): Promise<void> {
    await this.send('close');
    this.worker?.terminate();
    this.worker = null;
    this.pending.clear();
  }
}
