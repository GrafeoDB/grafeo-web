/**
 * Supported query languages.
 *
 * `'graphql-rdf'` is GraphQL over the RDF triple store, and `'sql-pgq'` is an
 * alias of `'sql'` (SQL/PGQ). The lite build accepts GQL only.
 */
export type QueryLanguage =
  | 'gql'
  | 'cypher'
  | 'sparql'
  | 'graphql'
  | 'graphql-rdf'
  | 'gremlin'
  | 'sql'
  | 'sql-pgq';

/**
 * Engine settings the database opens with. They hold for the whole life of
 * the database: a persisted database reopens with the settings given to
 * `create()`, never with those of the session that saved it, and `clear()`,
 * `import()` and `signedImport()` keep them. The engine checks them: a value
 * it refuses makes `create()` throw and leaves a persisted database as it is.
 */
export interface EngineOptions {
  /**
   * How many bytes the database may hold, a positive whole number (768 MiB by
   * default). A write past it throws `GRAFEO-S001` and changes nothing; reads
   * keep working. A database opened above it reads, and refuses writes that
   * need memory.
   */
  memoryLimit?: number;
  /**
   * How many bytes one path search may hold, a positive whole number: the
   * paths a variable-length or shortest-path search keeps at once, or what an
   * RDF property path search visits. A quarter of `memoryLimit` by default,
   * at most 256 MiB, never more than `memoryLimit`. A search over it throws
   * `GRAFEO-S001`. Needs Grafeo 0.6.3 or later.
   */
  pathSearchBudget?: number;
  /**
   * How much history the database keeps for `executeAsOf()` and
   * `epochAsOf()`: `'off'` (the default), `'forever'` or a number of
   * milliseconds. History is held in memory only: a reload, `import()` or
   * `clear()` starts without it.
   */
  historyRetention?: 'off' | 'forever' | number;
  /**
   * How many bytes of replaced data the history may keep, a positive whole
   * number, on top of the `historyRetention` window. No limit by default.
   * Needs Grafeo 0.6.4 or later.
   */
  historyRetentionLimit?: number;
  /**
   * How many bytes of cached query plans the database keeps, a whole number:
   * 0 keeps none. A sixty-fourth of `memoryLimit` by default (at least 4 MiB,
   * at most 64 MiB). Needs Grafeo 0.6.4 or later.
   */
  planCacheLimit?: number;
  /**
   * How many edges and path elements one statement's path searches may
   * handle, a positive whole number (100 million by default). Past it the
   * statement throws `GRAFEO-Q009`. Needs Grafeo 0.6.4 or later.
   */
  pathExpansionLimit?: number;
  /**
   * The longest statement, in bytes (16 MiB by default); a longer one throws
   * `GRAFEO-Q002` before it runs. Parameters do not count. Needs Grafeo 0.6.4
   * or later.
   */
  maxQueryLength?: number;
  /**
   * The longest name in a statement, in bytes (16 KiB by default); a longer
   * one throws `GRAFEO-Q002`. Needs Grafeo 0.6.4 or later.
   */
  maxIdentifierLength?: number;
  /**
   * How many bytes of replaced data an open transaction may still read, at
   * least 1 MiB (a quarter of `memoryLimit` by default). Past it the
   * transaction's next call throws the retryable `GRAFEO-T012` and rolls it
   * back. Needs Grafeo 0.6.4 or later.
   */
  snapshotRetentionLimit?: number;
  /**
   * The largest snapshot `import()` and `signedImport()` take, a positive
   * whole number of bytes (`memoryLimit` by default). They throw for a larger
   * snapshot, or for a value that is not one, and change nothing. A database
   * persisted in IndexedDB reopens whatever its size. Needs Grafeo 0.6.4 or
   * later.
   */
  maxSnapshotBytes?: number;
}

/**
 * A point property value, as results return it and parameters take it
 * (Grafeo 0.6.4 or later): WGS84 or Cartesian, with an optional third
 * coordinate. Results always name the `crs`; a parameter may leave it out.
 * `point()` and `distance()` need the full build.
 *
 * @experimental As in Grafeo 0.6.4.
 */
export interface SpatialPoint {
  $point:
    | { crs?: 'wgs-84' | 'wgs-84-3d'; longitude: number; latitude: number; height?: number }
    | { crs?: 'cartesian' | 'cartesian-3d'; x: number; y: number; z?: number };
}

/**
 * The type a result cell was built with: `'node'`, `'edge'`, `'path'`,
 * `'any'` or another type's name, or a list, tuple, struct or map of them.
 */
export type CellType =
  | string
  | { list: CellType }
  | { tuple: CellType[] }
  | { struct: Record<string, CellType> }
  | { map: CellType };

/**
 * The types of a result's cells: the rows before the first run have
 * `columns`, the rows of a run from its `from` row on its own.
 */
export interface CellTypes {
  columns: CellType[];
  runs: { from: number; columns: CellType[] }[];
}

/**
 * A point in the database's history: an epoch (a `bigint`, as
 * `currentEpoch()` returns it), a `Date`, or `{ ago }` milliseconds before now.
 */
export type TimePoint = bigint | Date | { ago: number };

/** Options for `executeAsOf()`. */
export interface ExecuteAsOfOptions {
  /** Named parameters to bind into the query. */
  params?: Record<string, unknown>;
}

/** Options for creating a GrafeoDB instance. */
export interface CreateOptions extends EngineOptions {
  /** IndexedDB key for persistent storage. Omit for in-memory only. */
  persist?: string;
  /** Run WASM execution in a dedicated Web Worker. Pass `true` for auto-creation, or a pre-created Worker instance for bundler-friendly usage. */
  worker?: boolean | Worker;
  /** Debounce interval (ms) for IndexedDB writes. Default: 1000. */
  persistInterval?: number;
  /** Called when an IndexedDB persistence error occurs. Defaults to `console.error`. */
  onPersistError?: (error: Error) => void;
}

/** Options for creating a GrafeoDB lite instance (no worker support). */
export interface LiteCreateOptions extends EngineOptions {
  /** IndexedDB key for persistent storage. Omit for in-memory only. */
  persist?: string;
  /** Debounce interval (ms) for IndexedDB writes. Default: 1000. */
  persistInterval?: number;
  /** Called when an IndexedDB persistence error occurs. Defaults to `console.error`. */
  onPersistError?: (error: Error) => void;
}

/** Options for query execution. */
export interface ExecuteOptions {
  /** Query language to use. Default: 'gql'. */
  language?: QueryLanguage;
  /** Named parameters to bind into the query (e.g. `{ name: 'Alice' }` for `$name`). */
  params?: Record<string, unknown>;
}

/** Options for lite query execution (GQL only, no language selection). */
export interface LiteExecuteOptions {
  /** Named parameters to bind into the query. */
  params?: Record<string, unknown>;
}

/** IndexedDB storage usage statistics. */
export interface StorageStats {
  /** Bytes currently used by this database. */
  bytesUsed: number;
  /** Total quota available. */
  quota: number;
}

/** A serialized database snapshot for export/import. */
export interface DatabaseSnapshot {
  /** Snapshot format version. */
  version: number;
  /** Serialized database state. */
  data: Uint8Array;
  /** Timestamp when the snapshot was created. */
  timestamp: number;
}

/** A tracked change from the database. */
export interface Change {
  type: 'insert' | 'update' | 'delete';
  timestamp: number;
  data: unknown;
}

/** A scored search result from text or hybrid search. */
export interface SearchResult {
  id: number;
  score: number;
}

/** What a statement wrote, as `executeRaw()` reports it. */
export interface WriteCounters {
  nodesCreated: number;
  nodesDeleted: number;
  edgesCreated: number;
  edgesDeleted: number;
  propertiesSet: number;
  labelsAdded: number;
  labelsRemoved: number;
}

/** A warning a statement raised, as `executeRaw()` reports it. */
export interface QueryWarning {
  /** The GQLSTATUS code of the warning, class `01`. */
  code: string;
  /** What the warning is: a `deprecation` or a `notice`. */
  kind: 'deprecation' | 'notice';
  message: string;
}

/** Raw query result with column metadata. */
export interface RawQueryResult {
  columns: string[];
  rows: unknown[][];
  executionTimeMs?: number;
  /** Whether the result holds rows, a boolean (SPARQL `ASK`) or a graph (SPARQL `CONSTRUCT`). */
  kind?: 'rows' | 'boolean' | 'graph';
  /** What the statement wrote; all zero for a read. */
  counters?: WriteCounters;
  /**
   * What the statement raised, each `{ code, kind, message }`, ordered by code; always present, empty when none.
   *
   * @experimental New in 0.6.2; new warnings and kinds may come.
   */
  warnings: QueryWarning[];
  /**
   * The operator tree of a `PROFILE` statement, as data.
   *
   * @experimental Its operators and keys may still change in Grafeo 0.6.x.
   */
  profile?: unknown;
  /**
   * The type each cell was built with, so an object in a row is a node or an
   * edge exactly where its type says so.
   *
   * @experimental New in Grafeo 0.6.4; it may change or be removed.
   */
  cellTypes?: CellTypes;
}

/** What `compact()` did, as the engine reports it. */
export interface CompactReport {
  /** Whether a checkpoint was written (always `false` in the browser: the database is in memory). */
  checkpointed: boolean;
  /** Old row versions dropped because no open transaction can see them any more. */
  versions_collected: number;
  /** Rows whose property columns were encoded in memory. */
  rows_compressed: number;
  /** How long the compaction took, in milliseconds. */
  duration_ms: number;
}

/** Options for `getNodeEdges()`. */
export interface NodeEdgesOptions {
  /** Which edges: `'out'` (the default), `'in'` or `'both'` (a self-loop is listed once). */
  direction?: 'out' | 'in' | 'both';
  /** Keep only edges of these types. */
  edgeTypes?: string[];
}

/** An edge of a node, as `[neighborId, edgeId]`. */
export type NodeEdge = [neighborId: number, edgeId: number];

/** An edge for `batchCreateEdges()`, between existing node IDs. */
export interface BatchEdge {
  src: number;
  dst: number;
  type: string;
  properties?: Record<string, unknown>;
}

/** Options for `upsertNodes()`. */
export interface UpsertNodesOptions {
  /** The property that identifies a node, together with the labels. Default: `'id'`. */
  key?: string;
  /** Replace a matched node's properties with the row's, instead of merging the row's in. */
  replace?: boolean;
}

/** Options for `upsertEdges()`. */
export interface UpsertEdgesOptions {
  /** The property that identifies an edge. Default: `'id'`. */
  key?: string;
  /** The row field that holds the source node's key. Default: `'src'`. */
  srcField?: string;
  /** The row field that holds the target node's key. Default: `'dst'`. */
  dstField?: string;
  /** The node property the `srcField` and `dstField` values match. Default: `'id'`. */
  endpointKey?: string;
  /** Labels an endpoint must have, all of them. */
  endpointLabels?: string[];
  /** Replace a matched edge's properties with the row's, instead of merging the row's in. */
  replace?: boolean;
}

/** What `upsertNodes()` or `upsertEdges()` did. */
export interface UpsertSummary {
  created: number;
  updated: number;
  skipped: number;
  /** Indexes of the skipped rows: rows without the key, or edges whose endpoints match no node or several. */
  skippedRows: number[];
}

/** Options for creating a BM25 text index. */
export interface TextIndexOptions {
  /** BM25 term-frequency saturation, at least 0. Default: 1.2. */
  k1?: number;
  /** BM25 length normalization, 0 to 1. Default: 0.75. */
  b?: number;
  /**
   * Tokenizer: `'simple'` (the default), `'standard'` (every word, for
   * languages such as Russian or Greek) or `'cjk_bigram'` (pairs of
   * characters, for Chinese, Japanese and Korean).
   */
  tokenizer?: 'simple' | 'standard' | 'cjk_bigram';
  /** Stop words to use in place of the tokenizer's own. */
  stopWords?: string[];
}

/** Options for text and hybrid search. */
export interface TextSearchOptions {
  /**
   * Property filters, as `vectorSearch()` takes them: equality
   * (`{ city: 'Berlin' }`) or operators (`{ rank: { $gt: 19 } }`). Only
   * matching nodes are searched, so up to `k` matching results come back.
   */
  filters?: Record<string, unknown>;
}

/** Options for hybrid search: `filters`, and the vector half (Grafeo 0.6.4 or later). */
export interface HybridSearchOptions extends TextSearchOptions {
  /** The query of the vector half; without it only the text half runs. */
  queryVector?: Float32Array | number[];
  /** How the halves are combined: `'rrf'` (Reciprocal Rank Fusion, the default) or `'weighted'`. */
  fusion?: 'rrf' | 'weighted';
  /** The weights of a `'weighted'` fusion. Default: `[0.5, 0.5]`. */
  weights?: [text: number, vector: number];
  /** Search beam width of the vector half. Default: the index's. */
  ef?: number;
}

/** A node to import via importLpg(). */
export interface LpgNode {
  labels: string[];
  properties?: Record<string, unknown>;
}

/** An edge to import via importLpg(). Source/target are zero-based indexes into the nodes array. */
export interface LpgEdge {
  source: number;
  target: number;
  type: string;
  properties?: Record<string, unknown>;
}

/** Input for bulk LPG import. */
export interface LpgImportData {
  nodes: LpgNode[];
  edges: LpgEdge[];
}

/** Result of a bulk LPG import. */
export interface LpgImportResult {
  nodes: number;
  edges: number;
}

/** An RDF literal object with optional datatype or language tag. */
export interface RdfLiteral {
  value: string;
  datatype?: string;
  language?: string;
}

/** An RDF triple for bulk import. Object can be an IRI string or a structured literal. */
export interface RdfTriple {
  subject: string;
  predicate: string;
  object: string | RdfLiteral;
}

/** Input for bulk RDF import. */
export interface RdfImportData {
  triples: RdfTriple[];
}

/** Result of a bulk RDF import. */
export interface RdfImportResult {
  triples: number;
}

/** Options for creating a vector index. */
export interface VectorIndexOptions {
  /** Number of dimensions. Inferred from data if omitted. */
  dimensions?: number;
  /** Distance metric: "cosine", "euclidean", "dot_product", or "manhattan". */
  metric?: 'cosine' | 'euclidean' | 'dot_product' | 'manhattan';
  /** HNSW links per node. */
  m?: number;
  /** HNSW build beam width. */
  efConstruction?: number;
  /** Quantization strategy for memory reduction: "scalar", "binary", or "product". */
  quantization?: 'scalar' | 'binary' | 'product';
}

/** Options for vector k-NN search. */
export interface VectorSearchOptions {
  /** Search beam width (higher = more accurate but slower). */
  ef?: number;
  /** Property filters to apply before search. */
  filters?: Record<string, unknown>;
}

/** Options for MMR (Maximal Marginal Relevance) search. */
export interface MmrSearchOptions {
  /** Number of candidates to fetch before re-ranking. */
  fetchK?: number;
  /** Balance between relevance (1.0) and diversity (0.0). */
  lambda?: number;
  /** Search beam width. */
  ef?: number;
  /** Property filters to apply before search. */
  filters?: Record<string, unknown>;
}

/** A vector search result with node ID and distance. */
export interface VectorResult {
  id: number;
  distance: number;
}

/** Options for importRows(). */
export interface ImportRowsOptions {
  /** Import mode: "nodes" or "edges". */
  mode: 'nodes' | 'edges';
  /** Node label(s). Required for mode "nodes". */
  label?: string | string[];
  /** Edge type. Required for mode "edges". */
  edgeType?: string;
  /** Source column name (default "source"). For mode "edges". */
  source?: string;
  /** Target column name (default "target"). For mode "edges". */
  target?: string;
}

/** High-level database information returned by info(). */
export interface DatabaseInfo {
  /** Database mode ("Lpg" or "Rdf"). */
  mode: string;
  /** Number of nodes. */
  node_count: number;
  /** Number of edges. */
  edge_count: number;
  /** Whether the database is backed by a file. */
  is_persistent: boolean;
  /** Database file path, if persistent. */
  path: string | null;
  /** Whether WAL is enabled. */
  wal_enabled: boolean;
  /** Engine version string. */
  version: string;
  /** Compiled feature flags (e.g. "gql", "cypher", "algos", "vector-index"). */
  features: string[];
}

/** Hierarchical memory usage breakdown. */
export interface MemoryUsage {
  total_bytes: number;
  /** The memory limit (`memoryLimit`), in bytes. */
  limit_bytes: number;
  /** What one statement and its result may hold, in bytes; past it the statement throws `GRAFEO-S001` (from Grafeo 0.6.4). */
  query_limit_bytes: number;
  /** How many bytes deleted rows may hold before a commit reclaims them (Grafeo 0.6.4 or later). */
  reclaim_limit_bytes?: number;
  store: { total_bytes: number; [key: string]: unknown };
  indexes: { total_bytes: number; [key: string]: unknown };
  mvcc: { total_bytes: number; [key: string]: unknown };
  /** The plan cache; Grafeo 0.6.3 adds `plan_cache_limit_bytes`. */
  caches: { total_bytes: number; [key: string]: unknown };
  string_pool: { total_bytes: number; [key: string]: unknown };
  buffer_manager: { budget_bytes: number; allocated_bytes: number; hard_limit_bytes: number; [key: string]: unknown };
  /** RDF triples and terms; present when the database holds any. */
  rdf?: { total_bytes: number; [key: string]: unknown };
  /** Change data capture; WebAssembly builds have none, so Grafeo 0.6.4 leaves it out. */
  cdc?: { total_bytes: number; [key: string]: unknown };
  /** Always zero in WebAssembly builds, which do not spill. */
  spill: { total_bytes: number; [key: string]: unknown };
  [key: string]: unknown;
}

/** A property of a label or edge type in schema(): its name and the types its values have, such as `'STRING'` or `'INT64'`. */
export interface SchemaProperty {
  name: string;
  types: string[];
}

/** A pair of labels an edge type connects in schema(), and the number of its edges between them. */
export interface SchemaEndpoint {
  source: string;
  target: string;
  count: number;
}

/** A label entry returned by schema(). */
export interface SchemaLabel {
  name: string;
  count: number;
  properties: SchemaProperty[];
}

/** An edge type entry returned by schema(). */
export interface SchemaEdgeType {
  name: string;
  count: number;
  properties: SchemaProperty[];
  endpoints: SchemaEndpoint[];
}

/** Schema information returned by schema(). */
export interface SchemaInfo {
  mode: string;
  labels: SchemaLabel[];
  edge_types: SchemaEdgeType[];
  property_keys: string[];
}

/** Message sent from main thread to worker. */
export interface WorkerRequest {
  id: number;
  method: string;
  args: unknown[];
}

/** Message sent from worker to main thread. */
export interface WorkerResponse {
  id: number;
  result?: unknown;
  error?: string;
  /** Extra fields of the error (its `name`, and `gqlStatus` when the engine sets it). */
  errorInfo?: { name?: string; gqlStatus?: string };
}
