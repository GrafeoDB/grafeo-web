<picture>
  <source media="(max-width: 556px) and (prefers-color-scheme: dark), (min-width: 768px) and (max-width: 844px) and (prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/GrafeoDB/grafeo-web/main/.github/readme/header-narrow-dark.svg">
  <source media="(max-width: 556px), (min-width: 768px) and (max-width: 844px)" srcset="https://raw.githubusercontent.com/GrafeoDB/grafeo-web/main/.github/readme/header-narrow-light.svg">
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/GrafeoDB/grafeo-web/main/.github/readme/header-dark.svg">
  <img alt="Grafeo web: Grafeo in the browser through WebAssembly, with IndexedDB persistence. No backend." src="https://raw.githubusercontent.com/GrafeoDB/grafeo-web/main/.github/readme/header-light.svg" width="100%">
</picture>

[![CI](https://github.com/GrafeoDB/grafeo-web/actions/workflows/ci.yml/badge.svg)](https://github.com/GrafeoDB/grafeo-web/actions/workflows/ci.yml)
[![codecov](https://codecov.io/gh/GrafeoDB/grafeo-web/graph/badge.svg)](https://codecov.io/gh/GrafeoDB/grafeo-web)
[![npm](https://img.shields.io/npm/v/@grafeo-db/web.svg)](https://www.npmjs.com/package/@grafeo-db/web)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)

[Grafeo](https://github.com/GrafeoDB/grafeo) graph database in the browser.

Zero backend. Data stays on the client.

## Features

- **Zero backend**: Grafeo runs entirely in the browser via WebAssembly
- **Persistent storage**: IndexedDB keeps data across sessions
- **Non-blocking**: Web Worker execution keeps the UI responsive
- **Multi-language queries**: GQL, Cypher, SPARQL, SQL/PGQ, Gremlin, GraphQL (also over RDF)
- **Parameterized queries**: bind `$name`-style parameters safely
- **Vector search**: HNSW indexes with k-NN and MMR search
- **Full-text search**: BM25 text indexes with hybrid (text + vector) search
- **Bulk import**: LPG nodes/edges, RDF triples, or tabular rows
- **Framework integrations**: React, Vue, Svelte
- **TypeScript-first**: Complete type definitions

## Installation

```bash
npm install @grafeo-db/web
```

### Requirements

- `@grafeo-db/web` versions in lockstep with [Grafeo](https://github.com/GrafeoDB/grafeo): 0.6.2 depends on exactly `@grafeo-db/wasm` and `@grafeo-db/wasm-lite` 0.6.2, installed with it. Do not add another version of either to your app.
- A browser with WebAssembly, ES modules in workers, and IndexedDB (see [Browser Support](#browser-support)).
- A bundler that handles `.wasm` imports of ES modules (Vite with `vite-plugin-wasm`, webpack 5 with `experiments.asyncWebAssembly`, and the like): the engine packages are wasm-pack `bundler` builds.
- Node.js 22 or later to build and test this package.

## Quick Start

```typescript
import { GrafeoDB } from '@grafeo-db/web';

// In-memory database
const db = await GrafeoDB.create();

// Or persist to IndexedDB
const db = await GrafeoDB.create({ persist: 'my-database' });

// Create data
await db.execute(`INSERT (:Person {name: 'Alice', age: 30})`);
await db.execute(`INSERT (:Person {name: 'Bob', age: 25})`);
await db.execute(`
  MATCH (a:Person {name: 'Alice'}), (b:Person {name: 'Bob'})
  INSERT (a)-[:KNOWS {since: 2020}]->(b)
`);

// Query
const result = await db.execute(`
  MATCH (p:Person)-[:KNOWS]->(friend)
  RETURN p.name, friend.name
`);

for (const row of result) {
  console.log(`${row['p.name']} knows ${row['friend.name']}`);
}

// Check version
console.log(GrafeoDB.version()); // e.g. "0.6.2"

// Cleanup
await db.close();
```

## Multi-Language Queries

```typescript
// GQL (default)
await db.execute(`MATCH (p:Person) RETURN p.name`);

// Cypher
await db.execute(`MATCH (p:Person) RETURN p.name`, { language: 'cypher' });

// SPARQL
await db.execute(`SELECT ?name WHERE { ?p a :Person ; :name ?name }`, { language: 'sparql' });

// SQL/PGQ
await db.execute(
  `SELECT * FROM GRAPH_TABLE (MATCH (p:Person) COLUMNS (p.name AS name)) AS g`,
  { language: 'sql' },
);
```

Supported: `gql`, `cypher`, `sparql`, `sql` (or `sql-pgq`), `gremlin`, `graphql`, and `graphql-rdf` (GraphQL over the RDF triple store).

## Parameterized Queries

```typescript
const result = await db.execute(
  `MATCH (p:Person {name: $name}) RETURN p.age`,
  { params: { name: 'Alice' } },
);
```

Parameters work with all query languages, with `execute()` and `executeRaw()`, and in the lite build.

A point (Experimental) travels as a tagged object, in parameters and in results: `{ $point: { longitude, latitude } }` or `{ $point: { x, y } }`, with an optional third coordinate. Results name its `crs`, and `p.latitude` reads a component. A `Date` goes in as a timestamp and comes back as ISO text with microseconds:

```typescript
await db.execute(`INSERT (:Place {name: 'Amsterdam', loc: $loc, seen: $seen})`, {
  params: { loc: { $point: { longitude: 4.9041, latitude: 52.3676 } }, seen: new Date() },
});
await db.execute(`MATCH (p:Place) RETURN p.loc, p.seen`);
// [{ 'p.loc': { $point: { crs: 'wgs-84', longitude: 4.9041, latitude: 52.3676 } },
//    'p.seen': '2026-12-20T10:30:00.123000Z' }]
```

`point()`, `distance()` (metres on WGS84) and `withinBBox()` need the full build.

## API

### `GrafeoDB`

#### Core

| Method                           | Description                                                                 |
| -------------------------------- | --------------------------------------------------------------------------- |
| `GrafeoDB.create(options?)`      | Create a database instance                                                  |
| `GrafeoDB.version()`             | Get the WASM engine version                                                 |
| `db.execute(query, options?)`    | Execute a query, returns `Record<string, unknown>[]`                        |
| `db.executeRaw(query, options?)` | Execute a query, returns columns + rows + timing + `counters` + `cellTypes` |
| `db.nodeCount()`                 | Number of nodes                                                             |
| `db.edgeCount()`                 | Number of edges                                                             |
| `db.getNodeEdges(id, options?)`  | A node's edges as `[neighborId, edgeId]` pairs (`{ direction, edgeTypes }`) |
| `db.detachDeleteNode(id)`        | Delete a node with its edges; `false` if it does not exist                  |
| `db.schema()`                    | Labels, edge types, property keys, value types, labels an edge type connects |
| `db.memoryUsage()`               | Hierarchical WASM heap usage breakdown                                      |
| `db.setSchema(name)`             | Set current schema context                                                  |
| `db.resetSchema()`               | Clear current schema context                                                |
| `db.currentSchema()`             | Get current schema name (or `undefined`)                                    |
| `db.clearPlanCache()`            | Clear cached query plans                                                    |
| `db.compact()`                   | Drop row versions no transaction can see; returns a report                  |
| `db.isOpen`                      | Whether the database is still open                                          |
| `db.close()`                     | Release WASM memory and cleanup                                             |

#### Time Travel

Reads of an earlier state need `historyRetention` in `create()`. History is kept in memory only. A reload, `import()` or `signedImport()` continues at the snapshot's epoch, and a read before it fails with `GRAFEO-V001`. `clear()` starts again at epoch 0, so an epoch number from before the clear reads the new, empty database; a `Date` from before it fails with `GRAFEO-V001`.

| Method                                    | Description                                                                 |
| ----------------------------------------- | --------------------------------------------------------------------------- |
| `db.executeAsOf(query, point, options?)`  | Run a GQL read as the database was at `point`; a write throws               |
| `db.epochAsOf(point)`                     | The epoch (`bigint`) a point reads at                                       |
| `db.currentEpoch()`                       | The epoch (`bigint`) of the last commit                                     |

A point is an epoch (`bigint`), a `Date`, or `{ ago: milliseconds }`:

```typescript
const db = await GrafeoDB.create({ historyRetention: 60 * 60 * 1000 }); // keep one hour
await db.execute(`INSERT (:User {name: 'Alix'})`);
const before = await db.currentEpoch();
await db.execute(`MATCH (u:User) SET u.name = 'Gus'`);

await db.executeAsOf(`MATCH (u:User) RETURN u.name`, before);        // [{ 'u.name': 'Alix' }]
await db.executeAsOf(`MATCH (u:User) RETURN u.name`, { ago: 5000 }); // as of five seconds ago
```

#### Persistence & Snapshots

| Method                | Description                        |
| --------------------- | ---------------------------------- |
| `db.export()`         | Export full database as a snapshot |
| `db.import(snapshot)` | Restore from a snapshot            |
| `db.clear()`          | Delete all data                    |
| `db.storageStats()`   | IndexedDB usage and quota          |

#### Import, Batch Writes & Upserts

| Method                                           | Description                                                       |
| ------------------------------------------------ | ----------------------------------------------------------------- |
| `db.importRows(rows, options)`                   | Import an array of objects as nodes or edges                      |
| `db.importLpg(data)`                             | Import LPG nodes and edges in one call                            |
| `db.importRdf(data)`                             | Import RDF triples (requires `rdf` WASM feature)                  |
| `db.batchCreateNodesWithProps(labels, rows)`     | Create one node per row; returns the node IDs                     |
| `db.batchCreateEdges(edges)`                     | Create `{ src, dst, type, properties }` edges; returns the IDs    |
| `db.upsertNodes(labels, rows, options?)`         | Create or update nodes matched by a key (`{ key, replace }`)      |
| `db.upsertEdges(edgeType, rows, options?)`       | Create or update edges between existing nodes, matched by a key   |

Imports and batch writes are all or nothing: if one row breaks a constraint, the call throws and writes nothing. Batch writes commit on their own, so they throw while a transaction is open; upserts run in the open transaction. Upserts return `{ created, updated, skipped, skippedRows }`:

```typescript
await db.upsertNodes('File', [{ path: 'a.rs', size: 3 }], { key: 'path' });
await db.upsertEdges('IMPORTS', [{ id: 'a>b', src: 'a.rs', dst: 'b.rs' }], {
  endpointKey: 'path',
  endpointLabels: ['File'],
});
```

#### Vector Search (requires `vector-index` WASM feature)

| Method                                                        | Description                                   |
| ------------------------------------------------------------- | --------------------------------------------- |
| `db.createVectorIndex(label, property, options?)`             | Create an HNSW vector index                   |
| `db.dropVectorIndex(label, property)`                         | Drop a vector index                           |
| `db.rebuildVectorIndex(label, property)`                      | Drop and recreate, preserving config          |
| `db.vectorSearch(label, property, query, k, options?)`        | k-NN search returning `[{id, distance}]`      |
| `db.mmrSearch(label, property, query, k, options?)`           | MMR search for diverse results                |
| `db.batchVectorSearch(label, property, queries, k, options?)` | Several queries at once, one result list each |

#### Text & Hybrid Search (requires `text-index` / `hybrid-search` WASM features)

| Method                                                       | Description                                |
| ------------------------------------------------------------ | ------------------------------------------ |
| `db.createTextIndex(label, property, options?)`                       | Create a BM25 text index                   |
| `db.dropTextIndex(label, property)`                                   | Drop a text index                          |
| `db.rebuildTextIndex(label, property)`                                | Rebuild a text index                       |
| `db.textSearch(label, property, query, k, options?)`                  | Full-text search returning `[{id, score}]` |
| `db.hybridSearch(label, textProp, vectorProp, queryText, k, options?)` | Combined BM25 + vector search              |

Text index options: `{ k1, b, tokenizer, stopWords }`, with the tokenizers `'simple'` (default), `'standard'` (every word, for languages such as Russian or Greek) and `'cjk_bigram'` (Chinese, Japanese, Korean). Search options: `{ filters }`, the property filters `vectorSearch()` takes, applied before the search so up to `k` matching results come back. Hybrid search runs its vector half only with `queryVector`, and also takes `fusion` (`'rrf'`, the default, or `'weighted'` with `weights: [text, vector]`) and `ef`:

```typescript
await db.createTextIndex('Doc', 'body', { tokenizer: 'standard', k1: 1.5 });
await db.textSearch('Doc', 'body', 'graph', 10, { filters: { city: 'Berlin' } });
await db.hybridSearch('Doc', 'body', 'emb', 'graph', 10, { queryVector: new Float32Array([0.1, 0.9, 0.3]) });
```

### `CreateOptions`

```typescript
{
  persist?: string;            // IndexedDB key for persistence
  worker?: boolean | Worker;   // Run WASM in a Web Worker (or pass a pre-created Worker)
  persistInterval?: number;    // Debounce interval in ms (default: 1000)
  onPersistError?: (error: Error) => void; // IndexedDB write failures (default: console.error)

  // Engine settings, kept for the database's whole life (reloads, clear(), import()):
  memoryLimit?: number;        // Bytes the database may hold (default: 768 MiB)
  pathSearchBudget?: number;   // Bytes one path search may hold (default: a quarter of memoryLimit, at most 256 MiB)
  historyRetention?: 'off' | 'forever' | number; // History for executeAsOf(), in ms (default: 'off')
  historyRetentionLimit?: number;  // Bytes of replaced data the history keeps (default: no limit)
  planCacheLimit?: number;         // Bytes of cached plans, 0 for none (default: memoryLimit / 64, 4 to 64 MiB)
  pathExpansionLimit?: number;     // Edges and path elements one statement's path searches handle (default: 100 million)
  maxQueryLength?: number;         // Longest statement in bytes (default: 16 MiB)
  maxIdentifierLength?: number;    // Longest name in a statement in bytes (default: 16 KiB)
  snapshotRetentionLimit?: number; // Bytes of replaced data an open transaction may still read (default: memoryLimit / 4)
  maxSnapshotBytes?: number;       // Largest snapshot import() and signedImport() take (default: memoryLimit)
}
```

A write past `memoryLimit`, or a variable-length or shortest-path search past `pathSearchBudget`, throws `GRAFEO-S001` and changes nothing. Past `pathExpansionLimit` a statement throws `GRAFEO-Q009`, a statement or name past its length limit `GRAFEO-Q002` (parameters do not count), and a transaction past `snapshotRetentionLimit` the retryable `GRAFEO-T012`. A setting the engine refuses (`memoryLimit: 0`) makes `create()` throw and leaves a persisted database as it was. A database persisted in IndexedDB reopens whatever its size; `maxSnapshotBytes` bounds only `import()` and `signedImport()`. The lite build takes the same settings.

### `ExecuteOptions`

```typescript
{
  language?: 'gql' | 'cypher' | 'sparql' | 'sql' | 'sql-pgq' | 'gremlin' | 'graphql' | 'graphql-rdf';
  params?: Record<string, unknown>;  // $name-style parameters
}
```

## Persistence

Data persists to IndexedDB automatically:

```typescript
// First visit - creates database
const db = await GrafeoDB.create({ persist: 'my-app' });
await db.execute(`INSERT (:User {name: 'Alice'})`);

// Later visit - data is still there
const db = await GrafeoDB.create({ persist: 'my-app' });
const result = await db.execute(`MATCH (u:User) RETURN u.name`);
// -> [{ 'u.name': 'Alice' }]
```

Persistence triggers after every query execution (the debounce interval prevents excessive writes).

### Upgrading

Databases persisted by `@grafeo-db/web` 0.5 and later load without any step on your side; the query changes per release are in the [CHANGELOG](CHANGELOG.md) and Grafeo's [Upgrading to 0.6](https://docs.grafeo.dev/get-started/upgrading/0.6/). A saved database has no way back: 0.5.x cannot read the v5 snapshots 0.6 writes (export with `db.export()` first if a downgrade may be needed), 0.6.0 refuses a snapshot with a named vector index, 0.6.1 opens a 0.6.2 snapshot without the indexes `CREATE INDEX` holds on a label, 0.6.2 refuses a 0.6.3 snapshot that holds a standalone type a graph type lists, and 0.6.3 refuses a 0.6.4 snapshot that holds a point (format v6). A refused snapshot (from a newer Grafeo, or with data the lite build cannot keep) is kept under `<key>__backup` and the database starts empty; open that key with the full build to export it.

### Storage Management

```typescript
// Check storage usage
const stats = await db.storageStats();
console.log(`Using ${stats.bytesUsed} of ${stats.quota} bytes`);

// Export database
const snapshot = await db.export();

// Import into another database
const db2 = await GrafeoDB.create();
await db2.import(snapshot);

// Clear all data
await db.clear();
```

## Web Worker Mode

For large databases or complex queries, run in a Web Worker:

```typescript
const db = await GrafeoDB.create({
  worker: true,
  persist: 'large-database',
});

// Queries run in background thread - UI stays responsive
const result = await db.execute(`MATCH (a)-[*1..5]->(b) RETURN count(*)`);
```

### Worker client

`@grafeo-db/web` imports the engine for direct mode, and the engine package starts fetching and compiling its 5 MB of WebAssembly as soon as it is imported, also when every query then runs in a worker. If your app only uses worker mode, import the worker client instead: the same `GrafeoDB` API, always in a worker, and the engine is loaded by the worker alone.

```typescript
import { GrafeoDB } from '@grafeo-db/web/worker-client';

const db = await GrafeoDB.create({ persist: 'my-app' });
await db.execute(`INSERT (:Person {name: 'Alix'})`);
console.log(await db.getVersion()); // the engine version, from the worker
await db.close(); // saves, closes and stops the worker
```

It has no static `GrafeoDB.version()` (that needs the engine on the main thread): use `db.getVersion()`. To use a Worker your bundler builds, pass it as `worker`; in Vite:

```typescript
import GrafeoWorker from '@grafeo-db/web/worker-src?worker';
import { GrafeoDB } from '@grafeo-db/web/worker-client';

const db = await GrafeoDB.create({ worker: new GrafeoWorker(), persist: 'my-app' });
```

The worker installs its message handler before it loads the engine and answers the calls that arrive meanwhile in order, so the first call after `create()` is never lost, also when the bundler turns the engine's `.wasm` import into a top-level await (Vite does). Calls run one at a time, in the order they were made.

## Bulk Import

### LPG (nodes + edges)

```typescript
await db.importLpg({
  nodes: [
    { labels: ['Person'], properties: { name: 'Alice' } },
    { labels: ['Person'], properties: { name: 'Bob' } },
  ],
  edges: [
    { source: 0, target: 1, type: 'KNOWS', properties: { since: 2020 } },
  ],
});
```

Edge `source`/`target` are zero-based indexes into the `nodes` array from the same batch.

### Tabular rows

```typescript
// Import as nodes
await db.importRows(
  [{ name: 'Alice', age: 30 }, { name: 'Bob', age: 25 }],
  { mode: 'nodes', label: 'Person' },
);

// Import as edges
await db.importRows(
  [{ source: 1, target: 2, weight: 0.5 }],
  { mode: 'edges', edgeType: 'CONNECTS' },
);
```

### RDF triples (requires `rdf` WASM feature)

```typescript
await db.importRdf({
  triples: [
    { subject: 'http://ex.org/alice', predicate: 'http://ex.org/name', object: { value: 'Alice' } },
    { subject: 'http://ex.org/alice', predicate: 'http://ex.org/knows', object: 'http://ex.org/bob' },
  ],
});
```

## Framework Integrations

### React

```tsx
import { useGrafeo, useQuery } from '@grafeo-db/web/react';

function App() {
  const { db, loading, error } = useGrafeo({ persist: 'my-app' });

  if (loading) return <div>Loading...</div>;
  if (error) return <div>Error: {error.message}</div>;

  return <PersonList db={db} />;
}

function PersonList({ db }) {
  const { data, loading, refetch } = useQuery(
    db,
    `MATCH (p:Person) RETURN p.name`,
  );

  if (loading) return <div>Loading...</div>;

  return (
    <ul>
      {data.map((row, i) => (
        <li key={i}>{row['p.name']}</li>
      ))}
    </ul>
  );
}
```

### Vue

```vue
<script setup>
import { useGrafeo, useQuery } from '@grafeo-db/web/vue';

const { db, loading, error } = useGrafeo({ persist: 'my-app' });
const { data } = useQuery(db, `MATCH (p:Person) RETURN p.name`);
</script>
```

### Svelte

```svelte
<script>
  import { createGrafeo } from '@grafeo-db/web/svelte';

  const { db, loading, error } = createGrafeo({ persist: 'my-app' });
</script>

{#if $loading}Loading...{/if}
{#if $error}Error: {$error.message}{/if}
```

## Lite Build

A smaller build with GQL support only (no other query languages, RDF store, AI search features, imports, batch writes or upserts, and no worker mode):

```typescript
import { GrafeoDB } from '@grafeo-db/web/lite';

const db = await GrafeoDB.create();
await db.execute(`MATCH (n) RETURN n`);

// Parameterized queries work in lite too
await db.execute(`MATCH (p {name: $name}) RETURN p`, { params: { name: 'Alice' } });
```

## Browser Support

| Browser | Version |
| ------- | ------- |
| Chrome  | 89+     |
| Firefox | 89+     |
| Safari  | 15+     |
| Edge    | 89+     |

Requires WebAssembly, IndexedDB and Web Workers.

## Limitations

| Constraint       | Limit                                             |
| ---------------- | ------------------------------------------------- |
| Database size    | ~500 MB (IndexedDB quota)                         |
| Memory           | 768 MiB by default (`memoryLimit`): writes past it, and a statement or result that would pass it, are refused with `GRAFEO-S001`; the browser may impose a lower ceiling |
| Concurrency      | Single writer, multiple readers                   |
| `changesSince()` | Throws: the WASM engine has no change tracking yet |

For larger datasets, use [Grafeo](https://github.com/GrafeoDB/grafeo) server-side.

## Worker Mode vs Direct Mode

GrafeoDB supports two execution modes:

**Direct mode** (default): WASM runs on the main thread.

- Best for small databases (< 10 MB) and simple queries.
- Lowest latency: no message serialization overhead.
- Simpler setup: no bundler configuration for workers.
- Caveat: long-running queries block the UI thread.

```typescript
const db = await GrafeoDB.create();
```

**Worker mode**: WASM runs in a dedicated Web Worker.

- Best for large databases, complex traversals, or bulk imports.
- Keeps the UI responsive: all WASM execution happens off the main thread.
- Slightly higher latency per call due to message passing.
- Requires bundler support for `new Worker(...)` (Vite, Webpack 5, esbuild all support this).

```typescript
const db = await GrafeoDB.create({ worker: true });
```

If your bundler does not support auto-resolving the worker URL, pass a pre-created `Worker` instance:

```typescript
const worker = new Worker(new URL('@grafeo-db/web/worker-src', import.meta.url), { type: 'module' });
const db = await GrafeoDB.create({ worker });
```

**Rule of thumb**: start with direct mode. Switch to worker mode when queries take longer than 50 ms or when you notice UI jank.

## Troubleshooting

### Slow queries

- **Check node/edge count**: call `db.nodeCount()` and `db.edgeCount()`. Databases above ~100 K nodes may benefit from worker mode.
- **Avoid unbounded traversals**: queries like `MATCH (a)-[*]->(b)` with no depth limit scan the entire graph. Add a depth bound: `MATCH (a)-[*1..5]->(b)`.
- **Use indexes**: for vector or text search, create an index first (`db.createVectorIndex(...)` or `db.createTextIndex(...)`). Without an index, search scans all nodes.
- **Clear the plan cache**: if you have changed the shape of your data significantly, call `db.clearPlanCache()` to discard stale query plans.

### IndexedDB quota exceeded

IndexedDB quota varies by browser (typically ~500 MB, less in incognito/private mode).

- **Check usage**: call `db.storageStats()` to see current bytes used vs. quota.
- **Export and trim**: export with `db.export()`, delete unneeded nodes, then re-import.
- **Reduce persistence frequency**: set `persistInterval` to a higher value (e.g. `5000` ms) to reduce write pressure.

```typescript
const db = await GrafeoDB.create({ persist: 'mydb', persistInterval: 5000 });
```

### Worker setup in bundlers

If you see errors like "Failed to construct Worker" or "Module not found":

- **Vite**: Worker URLs via `import.meta.url` work out of the box.
- **Webpack 5**: Ensure `new Worker(new URL(...))` syntax is used. Webpack detects this pattern and bundles the worker entry.
- **Next.js**: Use the pre-created Worker approach shown above. Dynamic `import.meta.url` does not work in Next.js server components.
- **Create React App**: CRA is no longer maintained and its webpack 4 does not support the `new URL(...)` pattern. Move the app to Vite (with `vite-plugin-wasm`, see [Requirements](#requirements)).

## Development

```bash
npm run build             # Build all entries via tsup
npm test                  # Unit tests (vitest, mocked engine)
npm run test:integration  # Integration tests on the real engine packages and dist/ (build first)
npm run typecheck         # Type check (tsc --noEmit)
```

## Related

| Package                                                            | Use Case        |
| ------------------------------------------------------------------ | --------------- |
| [`grafeo`](https://crates.io/crates/grafeo)                        | Rust crate      |
| [`@grafeo-db/wasm`](https://www.npmjs.com/package/@grafeo-db/wasm) | Raw WASM binary |

## License

Apache-2.0
