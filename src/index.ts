import { Database as WasmDatabase } from '@grafeo-db/wasm';

import { engineOptionsOf } from './engine-options';
import { assertCompactWorks } from './engine-quirks';
import { PersistenceManager, openPersisted } from './persistence';
import { ensureWasmInitialized } from './wasm-init';
import { WorkerProxy } from './worker-proxy';
import type {
  BatchEdge,
  CellType,
  CellTypes,
  Change,
  CompactReport,
  CreateOptions,
  DatabaseInfo,
  DatabaseSnapshot,
  EngineOptions,
  ExecuteAsOfOptions,
  ExecuteOptions,
  HybridSearchOptions,
  ImportRowsOptions,
  LpgEdge,
  LpgImportData,
  LpgImportResult,
  LpgNode,
  MemoryUsage,
  MmrSearchOptions,
  NodeEdge,
  NodeEdgesOptions,
  QueryLanguage,
  QueryWarning,
  RawQueryResult,
  RdfImportData,
  RdfImportResult,
  RdfLiteral,
  RdfTriple,
  SchemaEdgeType,
  SchemaEndpoint,
  SchemaInfo,
  SchemaLabel,
  SchemaProperty,
  SearchResult,
  SpatialPoint,
  StorageStats,
  TextIndexOptions,
  TextSearchOptions,
  TimePoint,
  UpsertEdgesOptions,
  UpsertNodesOptions,
  UpsertSummary,
  VectorIndexOptions,
  VectorResult,
  VectorSearchOptions,
  WriteCounters,
} from './types';

export type {
  BatchEdge,
  CellType,
  CellTypes,
  Change,
  CompactReport,
  CreateOptions,
  DatabaseInfo,
  DatabaseSnapshot,
  EngineOptions,
  ExecuteAsOfOptions,
  ExecuteOptions,
  HybridSearchOptions,
  ImportRowsOptions,
  LpgEdge,
  LpgImportData,
  LpgImportResult,
  LpgNode,
  MemoryUsage,
  MmrSearchOptions,
  NodeEdge,
  NodeEdgesOptions,
  QueryLanguage,
  QueryWarning,
  RawQueryResult,
  RdfImportData,
  RdfImportResult,
  RdfLiteral,
  RdfTriple,
  SchemaEdgeType,
  SchemaEndpoint,
  SchemaInfo,
  SchemaLabel,
  SchemaProperty,
  SearchResult,
  SpatialPoint,
  StorageStats,
  TextIndexOptions,
  TextSearchOptions,
  TimePoint,
  UpsertEdgesOptions,
  UpsertNodesOptions,
  UpsertSummary,
  VectorIndexOptions,
  VectorResult,
  VectorSearchOptions,
  WriteCounters,
};

/**
 * A Grafeo graph database running in the browser via WebAssembly.
 *
 * Use the static `create()` factory to instantiate. All methods are async
 * since they may involve WASM calls, IndexedDB I/O, or Worker messaging.
 *
 * @example
 * ```typescript
 * const db = await GrafeoDB.create({ persist: 'mydb' });
 * await db.execute("INSERT (:Person {name: 'Alice', age: 30})");
 * const result = await db.execute("MATCH (p:Person) RETURN p.name, p.age");
 * console.log(result); // [{ "p.name": "Alice", "p.age": 30 }]
 * await db.close();
 * ```
 */
export class GrafeoDB {
  private wasm: WasmDatabase | null;
  private persistence: PersistenceManager | null;
  private proxy: WorkerProxy | null;
  /** The engine settings from `create()`, for every database this instance opens. */
  private engineOptions: EngineOptions | undefined;
  private closed = false;

  private constructor(
    wasm: WasmDatabase | null,
    persistence: PersistenceManager | null,
    proxy: WorkerProxy | null,
    engineOptions?: EngineOptions,
  ) {
    this.wasm = wasm;
    this.persistence = persistence;
    this.proxy = proxy;
    this.engineOptions = engineOptions;
  }

  /** Returns the Grafeo WASM engine version (requires main-thread WASM init). */
  static version(): string {
    return WasmDatabase.version();
  }

  /** Returns the engine version. Works in both direct and worker modes. */
  async getVersion(): Promise<string> {
    if (this.proxy) {
      return this.proxy.version();
    }
    return WasmDatabase.version();
  }

  /**
   * Creates a new GrafeoDB instance.
   *
   * @param options - Configuration for persistence and worker mode.
   * @returns A ready-to-use database instance.
   */
  static async create(options?: CreateOptions): Promise<GrafeoDB> {
    if (options?.worker) {
      return GrafeoDB.createWithWorker(options);
    }

    await ensureWasmInitialized();

    const engineOptions = engineOptionsOf(options);
    let persistence: PersistenceManager | null = null;
    let wasm: WasmDatabase;

    if (options?.persist) {
      persistence = new PersistenceManager(
        options.persist,
        options.persistInterval,
        options.onPersistError,
      );
      wasm = await openPersisted(
        options.persist,
        persistence,
        WasmDatabase.version(),
        // The database's own state: it reopens whatever its size.
        (snapshot) => WasmDatabase.importSnapshot(snapshot, { ...engineOptions, maxSnapshotBytes: snapshot.byteLength }),
        () => new WasmDatabase(engineOptions),
      );
    } else {
      wasm = new WasmDatabase(engineOptions);
    }

    return new GrafeoDB(wasm, persistence, null, engineOptions);
  }

  private static async createWithWorker(
    options: CreateOptions,
  ): Promise<GrafeoDB> {
    const proxy = new WorkerProxy();
    await proxy.init(options);
    return new GrafeoDB(null, null, proxy);
  }

  /** Whether the database is still open and usable. */
  get isOpen(): boolean {
    return !this.closed;
  }

  /**
   * Executes a query and returns results as an array of objects.
   *
   * @param query - The query string (GQL by default).
   * @param options - Optional execution options (language selection).
   * @returns Array of result rows as key-value objects.
   */
  async execute<T extends Record<string, unknown> = Record<string, unknown>>(
    query: string,
    options?: ExecuteOptions,
  ): Promise<T[]> {
    this.assertOpen();

    if (this.proxy) {
      return this.proxy.execute(query, options) as Promise<T[]>;
    }

    const lang = options?.language;
    const params = options?.params;
    const hasLang = lang && lang !== 'gql';

    let result: T[];
    if (hasLang && params) {
      result = this.wasm!.executeWithLanguageAndParams(query, lang, params) as T[];
    } else if (hasLang) {
      result = this.wasm!.executeWithLanguage(query, lang) as T[];
    } else if (params) {
      result = this.wasm!.executeWithParams(query, params) as T[];
    } else {
      result = this.wasm!.execute(query) as T[];
    }

    if (this.persistence && !this.wasm!.isTransactionActive()) {
      this.persistence.scheduleSave(() => this.wasm!.exportSnapshot());
    }

    return result;
  }

  /**
   * Executes a query and returns raw columns, rows, and metadata.
   *
   * @param query - The query string.
   * @param options - Optional execution options (language selection and parameters).
   * @returns Raw result with columns, rows, and optional execution time.
   */
  async executeRaw(query: string, options?: ExecuteOptions): Promise<RawQueryResult> {
    this.assertOpen();

    if (this.proxy) {
      return this.proxy.executeRaw(query, options);
    }

    const lang = options?.language;
    const params = options?.params;
    const hasLang = lang && lang !== 'gql';

    let result;
    if (hasLang && params) {
      result = this.wasm!.executeRawWithLanguageAndParams(query, lang, params);
    } else if (hasLang) {
      result = this.wasm!.executeRawWithLanguage(query, lang);
    } else if (params) {
      result = this.wasm!.executeRawWithParams(query, params);
    } else {
      result = this.wasm!.executeRaw(query);
    }

    if (this.persistence && !this.wasm!.isTransactionActive()) {
      this.persistence.scheduleSave(() => this.wasm!.exportSnapshot());
    }

    return result as RawQueryResult;
  }

  /** Returns the number of nodes in the database. */
  async nodeCount(): Promise<number> {
    this.assertOpen();
    if (this.proxy) {
      return this.proxy.nodeCount();
    }
    return this.wasm!.nodeCount();
  }

  /** Returns the number of edges in the database. */
  async edgeCount(): Promise<number> {
    this.assertOpen();
    if (this.proxy) {
      return this.proxy.edgeCount();
    }
    return this.wasm!.edgeCount();
  }

  /**
   * Returns the edges of a node as `[neighborId, edgeId]` pairs, without a
   * query. Reads through the open transaction when there is one; a node
   * that does not exist has none.
   *
   * @param options - `direction` (`'out'` by default, `'in'` or `'both'`) and `edgeTypes`.
   */
  async getNodeEdges(id: number, options?: NodeEdgesOptions): Promise<NodeEdge[]> {
    this.assertOpen();
    if (this.proxy) {
      return this.proxy.getNodeEdges(id, options);
    }
    return this.wasm!.getNodeEdges(id, options);
  }

  /**
   * Deletes a node and all its edges in one call. Runs in the open transaction
   * when there is one, so it can be rolled back.
   *
   * @returns `false` if the node does not exist.
   * @throws If `id` is not a nonnegative safe integer.
   */
  async detachDeleteNode(id: number): Promise<boolean> {
    this.assertOpen();
    if (this.proxy) {
      return this.proxy.detachDeleteNode(id);
    }
    const deleted = this.wasm!.detachDeleteNode(id);
    if (this.persistence && !this.wasm!.isTransactionActive()) {
      this.persistence.scheduleSave(() => this.wasm!.exportSnapshot());
    }
    return deleted;
  }

  /**
   * Returns schema information: the labels, edge types and property keys in
   * use, sorted by name, with each label's and edge type's properties and
   * value types and the labels each edge type connects. Reads the whole graph.
   */
  async schema(): Promise<SchemaInfo> {
    this.assertOpen();
    if (this.proxy) {
      return this.proxy.schema() as Promise<SchemaInfo>;
    }
    return this.wasm!.schema() as SchemaInfo;
  }

  /** Returns IndexedDB storage usage statistics. */
  async storageStats(): Promise<StorageStats> {
    this.assertOpen();
    if (this.proxy) {
      return this.proxy.storageStats();
    }
    if (this.persistence) {
      return this.persistence.storageStats();
    }
    return { bytesUsed: 0, quota: 0 };
  }

  /** Exports the full database state as a snapshot. */
  async export(): Promise<DatabaseSnapshot> {
    this.assertOpen();
    if (this.proxy) {
      return this.proxy.export();
    }
    const data = this.wasm!.exportSnapshot();
    return {
      version: 1,
      data,
      timestamp: Date.now(),
    };
  }

  /** Restores the database from a previously exported snapshot. */
  async import(snapshot: DatabaseSnapshot): Promise<void> {
    this.assertOpen();
    if (this.proxy) {
      return this.proxy.import(snapshot);
    }
    const newWasm = WasmDatabase.importSnapshot(snapshot.data, this.engineOptions);
    this.wasm!.free();
    this.wasm = newWasm;
    if (this.persistence && !this.wasm!.isTransactionActive()) {
      this.persistence.scheduleSave(() => this.wasm!.exportSnapshot());
    }
  }

  /** Deletes all data from the database and IndexedDB (if persisted). */
  async clear(): Promise<void> {
    this.assertOpen();
    if (this.proxy) {
      return this.proxy.clear();
    }

    // Open the fresh WASM database before freeing the old one, so a throw
    // leaves the instance on a database that still works.
    const fresh = new WasmDatabase(this.engineOptions);
    this.wasm!.free();
    this.wasm = fresh;

    if (this.persistence) {
      await this.persistence.clear();
    }
  }

  /**
   * Returns changes since the given timestamp.
   *
   * @experimental Not yet implemented. Will be available when the WASM engine exposes change tracking.
   */
  async changesSince(_timestamp: number): Promise<Change[]> {
    this.assertOpen();
    throw new Error('changesSince() is not yet implemented: the WASM engine does not expose change tracking');
  }

  /**
   * Creates a BM25 text index on a label/property. Requires 'text-index' WASM feature.
   *
   * @param options - BM25 parameters (`k1`, `b`), the tokenizer and stop words.
   */
  async createTextIndex(
    label: string,
    property: string,
    options?: TextIndexOptions,
  ): Promise<void> {
    this.assertOpen();
    if (this.proxy) {
      return this.proxy.createTextIndex(label, property, options);
    }
    this.assertFeature('createTextIndex', 'text-index');
    this.wasm!.createTextIndex(label, property, options);
    if (this.persistence && !this.wasm!.isTransactionActive()) {
      this.persistence.scheduleSave(() => this.wasm!.exportSnapshot());
    }
  }

  /** Drops a text index. Returns true if one existed. Requires 'text-index' WASM feature. */
  async dropTextIndex(label: string, property: string): Promise<boolean> {
    this.assertOpen();
    if (this.proxy) {
      return this.proxy.dropTextIndex(label, property);
    }
    this.assertFeature('dropTextIndex', 'text-index');
    const existed = this.wasm!.dropTextIndex(label, property);
    if (this.persistence && !this.wasm!.isTransactionActive()) {
      this.persistence.scheduleSave(() => this.wasm!.exportSnapshot());
    }
    return existed;
  }

  /** Rebuilds a text index. Requires 'text-index' WASM feature. */
  async rebuildTextIndex(label: string, property: string): Promise<void> {
    this.assertOpen();
    if (this.proxy) {
      return this.proxy.rebuildTextIndex(label, property);
    }
    this.assertFeature('rebuildTextIndex', 'text-index');
    this.wasm!.rebuildTextIndex(label, property);
    if (this.persistence && !this.wasm!.isTransactionActive()) {
      this.persistence.scheduleSave(() => this.wasm!.exportSnapshot());
    }
  }

  /**
   * Full-text search returning scored results. Requires 'text-index' WASM feature.
   *
   * @param options - `filters` restricts the search to matching nodes.
   */
  async textSearch(
    label: string,
    property: string,
    query: string,
    k: number,
    options?: TextSearchOptions,
  ): Promise<SearchResult[]> {
    this.assertOpen();
    if (this.proxy) {
      return this.proxy.textSearch(label, property, query, k, options);
    }
    this.assertFeature('textSearch', 'text-index');
    return this.wasm!.textSearch(label, property, query, k, options);
  }

  /**
   * Combined BM25 + vector search. Requires 'hybrid-search' WASM feature.
   *
   * @param options - `queryVector` runs the vector half (without it only the text half
   *   runs), `fusion` and `weights` combine the halves, `ef` sets the vector half's beam
   *   width, and `filters` keeps only matching nodes before the halves are fused.
   */
  async hybridSearch(
    label: string,
    textProp: string,
    vectorProp: string,
    queryText: string,
    k: number,
    options?: HybridSearchOptions,
  ): Promise<SearchResult[]> {
    this.assertOpen();
    if (this.proxy) {
      return this.proxy.hybridSearch(label, textProp, vectorProp, queryText, k, options);
    }
    this.assertFeature('hybridSearch', 'hybrid-search');
    return this.wasm!.hybridSearch(label, textProp, vectorProp, queryText, k, options);
  }

  /** Creates an HNSW vector index. Requires 'vector-index' WASM feature. */
  async createVectorIndex(
    label: string,
    property: string,
    options?: VectorIndexOptions,
  ): Promise<void> {
    this.assertOpen();
    if (this.proxy) {
      return this.proxy.createVectorIndex(label, property, options);
    }
    this.assertFeature('createVectorIndex', 'vector-index');
    this.wasm!.createVectorIndex(label, property, options);
    if (this.persistence && !this.wasm!.isTransactionActive()) {
      this.persistence.scheduleSave(() => this.wasm!.exportSnapshot());
    }
  }

  /** Drops a vector index. Returns true if one existed. Requires 'vector-index' WASM feature. */
  async dropVectorIndex(label: string, property: string): Promise<boolean> {
    this.assertOpen();
    if (this.proxy) {
      return this.proxy.dropVectorIndex(label, property);
    }
    this.assertFeature('dropVectorIndex', 'vector-index');
    const existed = this.wasm!.dropVectorIndex(label, property);
    if (this.persistence && !this.wasm!.isTransactionActive()) {
      this.persistence.scheduleSave(() => this.wasm!.exportSnapshot());
    }
    return existed;
  }

  /** Rebuilds a vector index by re-scanning matching nodes. Requires 'vector-index' WASM feature. */
  async rebuildVectorIndex(label: string, property: string): Promise<void> {
    this.assertOpen();
    if (this.proxy) {
      return this.proxy.rebuildVectorIndex(label, property);
    }
    this.assertFeature('rebuildVectorIndex', 'vector-index');
    this.wasm!.rebuildVectorIndex(label, property);
    if (this.persistence && !this.wasm!.isTransactionActive()) {
      this.persistence.scheduleSave(() => this.wasm!.exportSnapshot());
    }
  }

  /** k-NN vector search. Requires 'vector-index' WASM feature. */
  async vectorSearch(
    label: string,
    property: string,
    query: Float32Array,
    k: number,
    options?: VectorSearchOptions,
  ): Promise<VectorResult[]> {
    this.assertOpen();
    if (this.proxy) {
      return this.proxy.vectorSearch(label, property, query, k, options);
    }
    this.assertFeature('vectorSearch', 'vector-index');
    return this.wasm!.vectorSearch(label, property, query, k, options) as VectorResult[];
  }

  /** MMR search for diverse results. Requires 'vector-index' WASM feature. */
  async mmrSearch(
    label: string,
    property: string,
    query: Float32Array,
    k: number,
    options?: MmrSearchOptions,
  ): Promise<VectorResult[]> {
    this.assertOpen();
    if (this.proxy) {
      return this.proxy.mmrSearch(label, property, query, k, options);
    }
    this.assertFeature('mmrSearch', 'vector-index');
    return this.wasm!.mmrSearch(label, property, query, k, options) as VectorResult[];
  }

  /**
   * k-NN vector search for several query vectors of one dimension at once.
   * Requires 'vector-index' WASM feature.
   *
   * @returns One result list per query, nearest first.
   */
  async batchVectorSearch(
    label: string,
    property: string,
    queries: (Float32Array | number[])[],
    k: number,
    options?: VectorSearchOptions,
  ): Promise<VectorResult[][]> {
    this.assertOpen();
    if (this.proxy) {
      return this.proxy.batchVectorSearch(label, property, queries, k, options);
    }
    this.assertFeature('batchVectorSearch', 'vector-index');
    return this.wasm!.batchVectorSearch(label, property, queries, k, options);
  }

  /**
   * Creates a named graph projection (a read-only filtered view of the graph).
   * Only nodes with matching labels and edges with matching types are visible.
   *
   * @param name - Unique projection name.
   * @param nodeLabels - Optional label filter. Omit to include all nodes.
   * @param edgeTypes - Optional edge-type filter. Omit to include all edges.
   * @returns `true` if created, `false` if a projection with that name already exists.
   */
  async createProjection(
    name: string,
    nodeLabels?: string[],
    edgeTypes?: string[],
  ): Promise<boolean> {
    this.assertOpen();
    if (this.proxy) {
      return this.proxy.createProjection(name, nodeLabels, edgeTypes);
    }
    const created = this.wasm!.createProjection(name, nodeLabels, edgeTypes);
    if (this.persistence && !this.wasm!.isTransactionActive()) {
      this.persistence.scheduleSave(() => this.wasm!.exportSnapshot());
    }
    return created;
  }

  /**
   * Drops a named graph projection.
   *
   * @returns `true` if the projection existed and was removed.
   */
  async dropProjection(name: string): Promise<boolean> {
    this.assertOpen();
    if (this.proxy) {
      return this.proxy.dropProjection(name);
    }
    const existed = this.wasm!.dropProjection(name);
    if (this.persistence && !this.wasm!.isTransactionActive()) {
      this.persistence.scheduleSave(() => this.wasm!.exportSnapshot());
    }
    return existed;
  }

  /** Returns the names of all active graph projections. */
  async listProjections(): Promise<string[]> {
    this.assertOpen();
    if (this.proxy) {
      return this.proxy.listProjections();
    }
    return this.wasm!.listProjections();
  }

  /** Sets the current schema context for subsequent queries. */
  async setSchema(name: string): Promise<void> {
    this.assertOpen();
    if (this.proxy) {
      return this.proxy.setSchema(name);
    }
    this.wasm!.setSchema(name);
  }

  /** Clears the current schema context. */
  async resetSchema(): Promise<void> {
    this.assertOpen();
    if (this.proxy) {
      return this.proxy.resetSchema();
    }
    this.wasm!.resetSchema();
  }

  /** Returns the current schema name, or undefined if none is set. */
  async currentSchema(): Promise<string | undefined> {
    this.assertOpen();
    if (this.proxy) {
      return this.proxy.currentSchema();
    }
    return this.wasm!.currentSchema();
  }

  /**
   * Drops the old row versions no open transaction can see any more and
   * reports what it did. Since Grafeo 0.6 it no longer builds a separate
   * columnar store.
   *
   * @throws With Grafeo 0.6.0-beta.1, whose `compact()` panics in WebAssembly:
   *   the call is refused and the database stays usable.
   */
  async compact(): Promise<CompactReport> {
    this.assertOpen();
    if (this.proxy) {
      return this.proxy.compact();
    }
    assertCompactWorks(WasmDatabase.version());
    const report = this.wasm!.compact() as CompactReport;
    if (this.persistence && !this.wasm!.isTransactionActive()) {
      this.persistence.scheduleSave(() => this.wasm!.exportSnapshot());
    }
    return report;
  }

  /** Clears the query plan cache. */
  async clearPlanCache(): Promise<void> {
    this.assertOpen();
    if (this.proxy) {
      return this.proxy.clearPlanCache();
    }
    this.wasm!.clearPlanCache();
  }

  /** Returns a hierarchical memory usage breakdown. */
  async memoryUsage(): Promise<MemoryUsage> {
    this.assertOpen();
    if (this.proxy) {
      return this.proxy.memoryUsage();
    }
    return this.wasm!.memoryUsage() as MemoryUsage;
  }

  /** Returns high-level database information (counts, mode, compiled features). */
  async info(): Promise<DatabaseInfo> {
    this.assertOpen();
    if (this.proxy) {
      return this.proxy.info();
    }
    return this.wasm!.info() as DatabaseInfo;
  }

  /**
   * Bulk-imports rows (array of objects) as nodes or edges.
   * The browser equivalent of Python's `import_df()`.
   *
   * @returns The number of created entities.
   */
  async importRows(
    rows: Record<string, unknown>[],
    options: ImportRowsOptions,
  ): Promise<number> {
    this.assertOpen();
    if (this.proxy) {
      return this.proxy.importRows(rows, options);
    }
    const count = this.wasm!.importRows(rows, options);
    if (this.persistence && !this.wasm!.isTransactionActive()) {
      this.persistence.scheduleSave(() => this.wasm!.exportSnapshot());
    }
    return count;
  }

  /**
   * Bulk-imports LPG nodes and edges in a single call.
   *
   * Edge `source`/`target` are zero-based indexes into the `nodes` array
   * from the same import batch.
   *
   * @returns The count of imported nodes and edges.
   */
  async importLpg(data: LpgImportData): Promise<LpgImportResult> {
    this.assertOpen();
    if (this.proxy) {
      return this.proxy.importLpg(data);
    }
    const result = this.wasm!.importLpg(data) as LpgImportResult;
    if (this.persistence && !this.wasm!.isTransactionActive()) {
      this.persistence.scheduleSave(() => this.wasm!.exportSnapshot());
    }
    return result;
  }

  /**
   * Bulk-imports RDF triples in a single call.
   * Requires `@grafeo-db/wasm` built with the `rdf` feature.
   *
   * @returns The count of imported triples.
   */
  async importRdf(data: RdfImportData): Promise<RdfImportResult> {
    this.assertOpen();
    if (this.proxy) {
      return this.proxy.importRdf(data);
    }
    this.assertFeature('importRdf', 'rdf');
    const result = this.wasm!.importRdf(data) as RdfImportResult;
    if (this.persistence && !this.wasm!.isTransactionActive()) {
      this.persistence.scheduleSave(() => this.wasm!.exportSnapshot());
    }
    return result;
  }

  /**
   * Creates one node per row, each with `labels` and the row's properties,
   * in one transaction: if one breaks a constraint, none is created. Throws
   * while a transaction is open, since the batch commits on its own.
   * Requires 'direct-api' WASM feature.
   *
   * @returns The node IDs, in row order.
   */
  async batchCreateNodesWithProps(
    labels: string | string[],
    rows: Record<string, unknown>[],
  ): Promise<number[]> {
    this.assertOpen();
    if (this.proxy) {
      return this.proxy.batchCreateNodesWithProps(labels, rows);
    }
    this.assertFeature('batchCreateNodesWithProps', 'direct-api');
    const ids = this.wasm!.batchCreateNodesWithProps(labels, rows);
    if (this.persistence && !this.wasm!.isTransactionActive()) {
      this.persistence.scheduleSave(() => this.wasm!.exportSnapshot());
    }
    return ids;
  }

  /**
   * Creates edges between existing nodes in one transaction: if one names a
   * missing node or breaks the schema, none is created. Throws while a
   * transaction is open. Requires 'direct-api' WASM feature.
   *
   * @returns The edge IDs, in input order.
   */
  async batchCreateEdges(edges: BatchEdge[]): Promise<number[]> {
    this.assertOpen();
    if (this.proxy) {
      return this.proxy.batchCreateEdges(edges);
    }
    this.assertFeature('batchCreateEdges', 'direct-api');
    const ids = this.wasm!.batchCreateEdges(edges);
    if (this.persistence && !this.wasm!.isTransactionActive()) {
      this.persistence.scheduleSave(() => this.wasm!.exportSnapshot());
    }
    return ids;
  }

  /**
   * Creates or updates one node per row, matched by the key property and all
   * of `labels`; a row without the key is skipped. Runs in the open
   * transaction when there is one. Requires 'direct-api' WASM feature.
   *
   * @param options - `key` (default `'id'`) and `replace` (replace the properties instead of merging).
   */
  async upsertNodes(
    labels: string | string[],
    rows: Record<string, unknown>[],
    options?: UpsertNodesOptions,
  ): Promise<UpsertSummary> {
    this.assertOpen();
    if (this.proxy) {
      return this.proxy.upsertNodes(labels, rows, options);
    }
    this.assertFeature('upsertNodes', 'direct-api');
    const summary = this.wasm!.upsertNodes(labels, rows, options);
    if (this.persistence && !this.wasm!.isTransactionActive()) {
      this.persistence.scheduleSave(() => this.wasm!.exportSnapshot());
    }
    return summary;
  }

  /**
   * Creates or updates one `edgeType` edge per row between existing nodes,
   * matched by the edge key. A row whose endpoint matches no node or several
   * is skipped; endpoints are never created. Runs in the open transaction
   * when there is one. Requires 'direct-api' WASM feature.
   */
  async upsertEdges(
    edgeType: string,
    rows: Record<string, unknown>[],
    options?: UpsertEdgesOptions,
  ): Promise<UpsertSummary> {
    this.assertOpen();
    if (this.proxy) {
      return this.proxy.upsertEdges(edgeType, rows, options);
    }
    this.assertFeature('upsertEdges', 'direct-api');
    const summary = this.wasm!.upsertEdges(edgeType, rows, options);
    if (this.persistence && !this.wasm!.isTransactionActive()) {
      this.persistence.scheduleSave(() => this.wasm!.exportSnapshot());
    }
    return summary;
  }

  /**
   * Begins a new transaction. Subsequent `execute*` calls see each other's
   * uncommitted writes until `commitTransaction()` or `rollbackTransaction()`.
   * Only one transaction may be active at a time.
   */
  async beginTransaction(): Promise<void> {
    this.assertOpen();
    if (this.proxy) {
      return this.proxy.beginTransaction();
    }
    // Cancel any pending pre-tx save so its timer cannot fire mid-tx and
    // capture uncommitted state via exportSnapshot() at fire time.
    this.persistence?.cancel();
    this.wasm!.beginTransaction();
  }

  /** Commits the active transaction. Persists writes if the database is persistent. */
  async commitTransaction(): Promise<void> {
    this.assertOpen();
    if (this.proxy) {
      return this.proxy.commitTransaction();
    }
    try {
      this.wasm!.commitTransaction();
    } finally {
      // A commit that fails ends the transaction too, and beginTransaction()
      // cancelled any pending save of the writes before it.
      if (this.persistence && !this.wasm!.isTransactionActive()) {
        this.persistence.scheduleSave(() => this.wasm!.exportSnapshot());
      }
    }
  }

  /** Rolls back the active transaction, discarding pending writes. */
  async rollbackTransaction(): Promise<void> {
    this.assertOpen();
    if (this.proxy) {
      return this.proxy.rollbackTransaction();
    }
    this.wasm!.rollbackTransaction();
    // After rollback the in-memory state == pre-tx state, so a single
    // post-rollback scheduleSave is sufficient: it persists the rolled-back
    // state, which equals pre-tx state.
    if (this.persistence) {
      this.persistence.scheduleSave(() => this.wasm!.exportSnapshot());
    }
  }

  /** Returns true while a transaction is active. */
  async isTransactionActive(): Promise<boolean> {
    this.assertOpen();
    if (this.proxy) {
      return this.proxy.isTransactionActive();
    }
    return this.wasm!.isTransactionActive();
  }

  /**
   * Runs a GQL query as the database was at `point` and returns its rows, as
   * `execute()` does. A query that writes throws. Reads the committed state of
   * that epoch, also while a transaction is open.
   *
   * @param point - An epoch (`bigint`), a `Date`, or `{ ago }` milliseconds.
   * @throws For a point before the history the database keeps
   *   (`historyRetention` in `create()`; `'off'` keeps none).
   */
  async executeAsOf<T extends Record<string, unknown> = Record<string, unknown>>(
    query: string,
    point: TimePoint,
    options?: ExecuteAsOfOptions,
  ): Promise<T[]> {
    this.assertOpen();
    if (this.proxy) {
      return this.proxy.executeAsOf(query, point, options) as Promise<T[]>;
    }
    return this.wasm!.executeAsOf(query, point, options?.params) as T[];
  }

  /**
   * The epoch `point` reads at: the epoch itself (the current one for a
   * later one), or the last commit at or before a time.
   *
   * @throws A `TypeError` for a point that is not a `bigint`, a `Date` or
   *   `{ ago }`; an error for a point before the history the database keeps.
   */
  async epochAsOf(point: TimePoint): Promise<bigint> {
    this.assertOpen();
    if (this.proxy) {
      return this.proxy.epochAsOf(point);
    }
    return this.wasm!.epochAsOf(point);
  }

  /** The epoch of the last commit. */
  async currentEpoch(): Promise<bigint> {
    this.assertOpen();
    if (this.proxy) {
      return this.proxy.currentEpoch();
    }
    return this.wasm!.currentEpoch();
  }

  /**
   * Exports a tamper-evident snapshot: prefixed with a `GSN1` magic header
   * and an HMAC-SHA256 tag computed with `key`. Restore with `signedImport()`
   * using the same `key`. Recommended whenever snapshots travel through
   * locations the user cannot fully trust.
   */
  async signedExport(key: Uint8Array): Promise<Uint8Array> {
    this.assertOpen();
    if (this.proxy) {
      return this.proxy.signedExport(key);
    }
    return this.wasm!.exportSnapshotSigned(key);
  }

  /**
   * Restores from a signed snapshot produced by `signedExport()`. Verifies
   * the HMAC tag in constant time; throws if the data is truncated, signed
   * with a different key, or missing the `GSN1` header.
   */
  async signedImport(data: Uint8Array, key: Uint8Array): Promise<void> {
    this.assertOpen();
    if (this.proxy) {
      return this.proxy.signedImport(data, key);
    }
    const newWasm = WasmDatabase.importSnapshotSigned(data, key, this.engineOptions);
    this.wasm!.free();
    this.wasm = newWasm;
    if (this.persistence && !this.wasm!.isTransactionActive()) {
      this.persistence.scheduleSave(() => this.wasm!.exportSnapshot());
    }
  }

  /** Releases WASM memory and closes any open resources. */
  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;

    if (this.proxy) {
      await this.proxy.close();
      this.proxy = null;
      return;
    }

    if (this.persistence) {
      await this.persistence.flush(() => this.wasm!.exportSnapshot());
      this.persistence = null;
    }

    if (this.wasm) {
      this.wasm.free();
      this.wasm = null;
    }
  }

  private assertOpen(): void {
    if (this.closed) {
      throw new Error('Database is closed');
    }
  }

  private assertFeature(methodName: string, featureName: string): void {
    if (typeof (this.wasm as unknown as Record<string, unknown>)[methodName] !== 'function') {
      throw new Error(
        `${methodName}() requires @grafeo-db/wasm built with the '${featureName}' feature`,
      );
    }
  }
}
