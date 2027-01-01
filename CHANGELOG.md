# Changelog

All notable changes to `@grafeo-db/web`.

## [0.6.5] - Unreleased

Correctness release: the engine is Grafeo Core 0.6.5, in which many queries that returned wrong rows, or changed the wrong data without an error, now give the right result or a clear error. A query that ran in 0.6.4 can therefore fail or return something else; [Upgrading to 0.6](https://docs.grafeo.dev/get-started/upgrading/0.6/) shows how to change such queries. The API of this package is the same as in 0.6.4, and persisted databases load unchanged.

### Changed

Queries that ran in 0.6.4 and now fail or answer differently, from Grafeo Core 0.6.5; the full list is in Grafeo's [CHANGELOG](https://github.com/GrafeoDB/grafeo/blob/main/CHANGELOG.md).

- **A name that a subquery cannot see is an error**: a misspelled name in an `EXISTS`, `COUNT`, `VALUE`, list condition or sort key fails with `GRAFEO-Q002` ("Undefined variable"). In 0.6.4 it was null or any node, so a `DELETE` behind such a condition could remove every node.
- **A null in a `MERGE` pattern is an error**: it fails with `GRAFEO-Q002` and writes nothing, where 0.6.4 matched every node without that property. Leave out rows without a key first, and `SET` a property that may be null.
- **A `SET` reads another node as it was before the clause**: `MATCH (a:P)-[:R]->(b:P) SET a.k = b.k + 1` no longer depends on the order in which the nodes were created.
- **Names inside a repeated GQL pattern are lists**: after `((x)-[:KNOWS]->(y)){1,3}`, `y.name` and `DELETE y` are errors. Read `y[-1].name`, or name the end beside the pattern.
- **A returned name in an `ORDER BY` is the returned column**: `RETURN p.name AS p ORDER BY p.age` is an error, since a text has no `age`. Give the column another name.
- **A name stands for one thing**: one name for a node and an edge, or for a path and a node, fails with `GRAFEO-Q002` or `22G12`, also in a subquery.
- **A `CAST` or a date literal without a value is an error**: a `CAST` of text that gives no date, time or datetime fails with `22007`, and `DATE '2024-13-01'` with `42000`, where 0.6.4 gave null and a string.
- **GraphQL refuses what it ignored**: a mutation with several fields, a limit or an order beside another argument of a delete, and `where` in an update fail. In 0.6.4 `deletePerson(name: "Gus", first: 1)` deleted every Gus.

### Fixed

From Grafeo Core 0.6.5. Many of these wrong rows also reached a `DELETE` or `SET` after them, which then changed the wrong data.

- **Subqueries, `OPTIONAL MATCH` and repeated patterns find the right rows**: a name of the row around a subquery means that row's node, and labels and conditions inside a repeated pattern hold at every step.
- **`ORDER BY`, `DISTINCT` and aggregates keep the right rows and values**: a sort by a renamed variable or a computed key sorts, and two subqueries beside an aggregate no longer share a value.
- **Constraints are checked wherever they are listed**: a `UNIQUE`, `NODE KEY` or `NOT NULL` constraint could go unchecked, so duplicates may have got in; the upgrade guide has the steps to find them and to make such a constraint again.
- **GraphQL deletes and counts follow all their arguments**: `deletePerson(name: "Gus", age: 25)` deleted every Gus whatever the age.
- **SPARQL and Turtle names end where they should**: a name before a dot or a non-breaking space was stored as another name. Terms stored that way keep their wrong names; the upgrade guide shows how to find them.
- **A time parameter may have seconds in its offset**: `{ $time: '12:34:56+02:05:59' }` is a time, where 0.6.4 kept it as an object; `$zoned_datetime` works the same way.

### Upgrading

- **The engine**: `@grafeo-db/wasm` and `@grafeo-db/wasm-lite` `0.6.5`, pinned to that exact version. Both now ship `NOTICE`, `LICENSE-UNICODE` and `LICENSE-THIRD-PARTY`, the licences of the software compiled into them.
- **Persisted databases carry over**: the snapshots of 0.5.x and 0.6.x releases load unchanged, and 0.6.4 opens the snapshots 0.6.5 writes.
- **Binaries are up to 3% larger**: the full WebAssembly binary is 2.56 MB gzipped (2.49 MB in 0.6.4) and the lite one 1.77 MB (1.72 MB).

## [0.6.4] - 2026-12-20

Points and limits release: a property can hold a point, `create()` takes the limits Grafeo 0.6.4 adds, hybrid search runs its vector half, and the engine is Grafeo Core 0.6.4. Results that change on upgrade: `||` joins only strings (`CAST(x AS STRING)` keeps the text), a value where a pattern needs a node is refused (write `MATCH (x) WHERE id(x) = 1`), a statement or result that would pass `memoryLimit` fails with `GRAFEO-S001`, and `import()` refuses a snapshot larger than `memoryLimit` unless `maxSnapshotBytes` allows it. Databases persisted by 0.6.3 load unchanged, and one that holds a point cannot go back to 0.6.3.

### Added

- **A property can hold a point** (Experimental): `{ $point: { longitude, latitude } }` or `{ $point: { x, y } }`, with an optional third coordinate, goes in as a parameter and comes back with its `crs`, in every mode and in lite. `p.latitude` reads a component and `IS TYPED POINT` checks for one; `point()`, `distance()` and `withinBBox()` need the full build, and lite refuses them with `GRAFEO-Q004`.
- **Engine limits in `create()`**: `planCacheLimit`, `pathExpansionLimit`, `maxQueryLength`, `maxIdentifierLength`, `snapshotRetentionLimit` and `historyRetentionLimit`, in direct, worker, worker-client and lite mode, kept for the database's whole life as the 0.6.3 settings are. Past them a statement fails with `GRAFEO-Q009` (path expansions) or `GRAFEO-Q002` (statement or name length), and a transaction with the retryable `GRAFEO-T012`.
- **`maxSnapshotBytes` in `create()`**: the largest snapshot `import()` and `signedImport()` take, `memoryLimit` by default.
- **Hybrid search takes the query of its vector half**: `hybridSearch()` options take `queryVector`, `fusion` (`'rrf'`, the default, or `'weighted'`), `weights` and `ef`.
- **`executeRaw()` reports `cellTypes`** (Experimental): the type each cell was built with (`'node'`, `'edge'`, `'path'`, `'any'`, ...), so an object in a row is a node or an edge exactly where its type says so.
- **New types**: `SpatialPoint`, `HybridSearchOptions`, `CellType` and `CellTypes`, and `MemoryUsage.reclaim_limit_bytes`.

### Changed

Queries that ran in 0.6.3 and now fail or answer differently, from Grafeo Core 0.6.4 except the last entry; the full list is in Grafeo's [CHANGELOG](https://github.com/GrafeoDB/grafeo/blob/main/CHANGELOG.md).

- **`||` joins only strings, and a list with a list**: a string joined with another kind of value fails with `GRAFEO-Q006` (GQLSTATUS `22G12`), where 0.6.3 wrote the value as text. `CAST(n.age AS STRING) || ' years'` keeps the text.
- **A value where a pattern needs a node or an edge is refused**: `UNWIND [1] AS x MATCH (x)-->(y)`, or a value from `WITH`, `LET` or a parameter, fails with `GRAFEO-Q002`, where 0.6.3 read the integer as an id. Write `MATCH (x) WHERE id(x) = 1`.
- **A node, an edge or a path is refused as a property value**: `SET a.friend = b` fails with `22G12` and writes nothing, and arithmetic or `toString()` on a node fails too, where 0.6.3 used its id. Write `id(b)`.
- **A node built into a value is the node**: list comprehensions, `CASE`, `coalesce`, `min`, `max` and an aggregating `RETURN` give the node or edge (an object with `_id`), where 0.6.3 gave its id.
- **A statement or result that would pass `memoryLimit` fails with `GRAFEO-S001`**: WebAssembly now holds the query memory limit (`memoryUsage().query_limit_bytes`, `memoryLimit` by default), where 0.6.3 answered such a query whole.
- **Long statements, names and path searches fail at the defaults**: a statement over 16 MiB or a name over 16 KiB fails with `GRAFEO-Q002`, and a statement's path searches fail with `GRAFEO-Q009` past 100 million expansions. Pass large values as parameters, or raise the limits in `create()`.
- **A GQL path pattern that can match without end is refused**: an unbounded quantifier such as `-[:R]->{1,}` needs `TRAIL`, `ACYCLIC`, `SIMPLE` or a selector, and fails with GQLSTATUS `42001` without one.
- **`import()` and `signedImport()` refuse a snapshot larger than `memoryLimit`** unless `maxSnapshotBytes` allows it, and change nothing; 0.6.3 took any snapshot up to 128 MiB. A database persisted in IndexedDB reopens whatever its size.

### Fixed

From Grafeo Core 0.6.4, except the last entry.

- **A write to an integer no longer changes the node with that id**: `UNWIND [0] AS x DETACH DELETE x` deleted node 0 in 0.6.3; such writes now fail with `22G12` and write nothing.
- **A GQL `LIMIT` keeps its rows before a `DISTINCT`, a grouping, a `WHERE` or an `ORDER BY`**: `MATCH (n:Person) WITH n.age AS a LIMIT 10 RETURN DISTINCT a` returned too few rows in 0.6.3.
- **Hybrid search uses its vector half**: with `queryVector`, `hybridSearch()` ranks by text and vector; 0.6.3 ranked by text alone.
- **Snapshots over 128 MiB import and reload again**: `import()` and `signedImport()` take them up to `memoryLimit` (or `maxSnapshotBytes`), and a database persisted in IndexedDB reopens at any size, where 0.6.3 refused the reload and started empty with the data under `<key>__backup`.

### Upgrading

- **The engine**: `@grafeo-db/wasm` and `@grafeo-db/wasm-lite` `0.6.4`, pinned to that exact version.
- **Persisted databases carry over**: the snapshots of 0.5.x and 0.6.x releases load unchanged, and 0.6.4 still writes snapshot v5 unless the database holds a point.
- **Back to 0.6.3**: 0.6.3 opens the snapshots 0.6.4 writes, except one that holds a point: that one is snapshot v6, which 0.6.3 refuses (`GRAFEO-V001`), keeps under `<key>__backup` and starts empty. Deleting the points first makes the next save v5 again.
- **Larger binaries**: the full WebAssembly binary is 2.49 MB gzipped (2.12 MB in 0.6.3) and the lite one 1.72 MB (1.44 MB).

## [0.6.3] - 2026-11-15

Engine settings release: `create()` takes `memoryLimit`, `pathSearchBudget` and `historyRetention`, `executeAsOf()` reads the database as it was at an earlier point, and the engine is Grafeo Core 0.6.3. Results that change on upgrade: a path search over its budget fails with `GRAFEO-S001` instead of `GRAFEO-Q006`, `CLEAR GRAPH` of a missing graph fails unless `SILENT`, a SPARQL `MINUS` after another one or after a sub-SELECT removes its solutions, and RDF data counts in full against the memory limit, so an RDF database reaches it sooner. Databases persisted by 0.6.2 load unchanged.

### Added

- **Engine settings in `create()`**: `memoryLimit`, `pathSearchBudget` and `historyRetention` set the bytes the database may hold, the bytes one path search may hold and the history kept for time travel, in direct, worker, worker-client and lite mode. They hold for the database's whole life (a reload from IndexedDB, `clear()`, `import()` and `signedImport()` included), and a value the engine refuses makes `create()` throw and leaves the persisted database as it is.
- **Time travel**: `executeAsOf(query, point, { params })` runs a GQL read as the database was at a point (an epoch `bigint`, a `Date` or `{ ago }`), `epochAsOf(point)` gives the epoch a point reads at, and `currentEpoch()` the epoch of the last commit. History is held in memory only: a reload, `import()` or `signedImport()` continues at the snapshot's epoch and refuses a read before it (`GRAFEO-V001`), and `clear()` starts again at epoch 0.
- **New types**: `EngineOptions`, `TimePoint` and `ExecuteAsOfOptions`.

### Changed

Queries that ran in 0.6.2 and now fail or behave differently, all from Grafeo Core 0.6.3.

- **A path search over its budget fails with `GRAFEO-S001`**: a variable-length or shortest-path search, or a SPARQL property path, that holds more than `pathSearchBudget` (by default a quarter of `memoryLimit`, at most 256 MiB, so 192 MiB) names the budget and its setting; it was `GRAFEO-Q006`.
- **SPARQL graph operations run inside a transaction**: after `beginTransaction()`, `CREATE`, `DROP`, `CLEAR`, `COPY`, `MOVE` and `ADD` apply at the commit with the transaction's triple updates, and its later statements see them; 0.6.2 refused any SPARQL statement after one with `GRAFEO-T004`.
- **A standalone type a graph type lists stays in force** ([#764](https://github.com/GrafeoDB/grafeo/issues/764)): a type made with `CREATE NODE TYPE` or `CREATE EDGE TYPE` keeps applying by its label in every graph once a graph type lists it, which reverses 0.6.2 for this case; `DROP NODE TYPE` of it is refused while a graph type lists it.
- **The plan cache is bounded in bytes**: it holds plans up to a sixty-fourth of `memoryLimit` (12 MiB by default; at least 4 MiB and at most 64 MiB, never more than `memoryLimit`) where it held 1,000 plans whatever their size, and a plan larger than that runs uncached. `memoryUsage().caches.plan_cache_limit_bytes` reports the bound.
- **RDF data counts in full against the memory limit**: the text of every IRI, literal and blank node is counted and a term repeated across triples is held once, so `memoryUsage().rdf` rises to what the store holds and an RDF database near `memoryLimit` reaches it sooner.

### Fixed

From Grafeo Core 0.6.3, except the last entry.

- **A SPARQL `MINUS` after another `MINUS`, a `VALUES` block or a sub-SELECT removes its solutions**: such a `MINUS` was skipped and kept every solution, so these queries now return fewer rows.
- **`CLEAR GRAPH` of a missing graph fails unless `SILENT`**, as `DROP GRAPH` does, in a transaction or not; in a transaction, a `CLEAR` no longer makes a missing graph exist until the commit.
- **Index names across graphs** ([#723](https://github.com/GrafeoDB/grafeo/issues/723)): `DROP INDEX` in one graph keeps the same index name in other graphs, and `SHOW INDEXES` lists only the current graph's indexes.
- **Label and edge-type names count against the memory limit**: about 41 bytes per label and 27 per edge type were missed.
- **Plans follow the data**: a cached plan is made again once a count the planner reads doubles or halves by at least 1,000 rows (as after a bulk load into an empty database), and a plan built while the schema changed is not cached.
- **SQL/PGQ range filters on one-kind columns read the index by range again**, as in 0.6.1.
- **`MemoryUsage` matches the engine**: in the wrapper, the type now has `limit_bytes`, `query_limit_bytes`, the `buffer_manager` budget and limits, `rdf`, `cdc` and `spill`; its `buffer_manager` was typed `{ total_bytes }`, which the engine never reported.

### Upgrading

- **The engine**: `@grafeo-db/wasm` and `@grafeo-db/wasm-lite` `0.6.3`, pinned to that exact version.
- **Persisted databases carry over**: 0.6.3 still writes snapshot v5, and the snapshots of 0.5.x and 0.6.x releases load unchanged.
- **No per-query memory limit in WebAssembly**: Grafeo Core 0.6.3 caps what one statement holds in the builds that spill to disk, and the WebAssembly builds do not spill, so a large sort or grouping is bound only by `memoryLimit`.
- **Back to 0.6.2**: 0.6.2 opens the snapshots 0.6.3 writes with the same rows and indexes, except one that holds a standalone node or edge type a graph type lists ([#764](https://github.com/GrafeoDB/grafeo/issues/764)): 0.6.2 refuses it (`GRAFEO-X002`), keeps it under `<key>__backup` and starts empty.

## [0.6.2] - 2026-11-08

Catches up on Grafeo Core 0.6.2. Databases persisted by 0.6.1 load unchanged. A correctness release: a string never equals a number, a null in a pattern finds nothing, an operand of the wrong kind raises `22G12` where 0.6.1 answered null, `importRdf()` now works in the full build, and the engine is a little larger. Some queries now fail or answer differently where 0.6.1 was wrong: see Changed.

### Changed

Queries and calls that ran in 0.6.1 and now fail or answer differently, all from Grafeo Core 0.6.2.

- **A string and a number are never equal**: `'5' = 5` is false and `'5' <> 5` true, in GQL and Cypher, also in indexes, joins, `IN`, `MERGE` and upserts; `id(n) = '5'` finds nothing.
- **Lists and records holding a null** can compare as unknown: `[null] = [null]` drops the row in a `WHERE`, and a value holding a null matches nothing in a join or a lookup. `DISTINCT`, grouping and `UNIQUE` still treat nulls as one value.
- **Comparing two kinds with `<`, `<=`, `>`, `>=`**: GQL orders them as `ORDER BY` does (a string before every number), Cypher and Gremlin answer null, SQL/PGQ raises `22G04`.
- **Wrong-kind operands raise `22G12`**: `true + 1`, `-'a'`, `[1, 2, 3][1.5]`, and in GQL `'x' + 3` in either order (it gave `'x3'`). A null operand still gives null.
- **`CREATE INDEX` holds its label only**: a query on another label scans, with the same rows and a note in `EXPLAIN`. Existing indexes stay as they are, and `createPropertyIndex()` still covers every label.
- **Transactions**: `START TRANSACTION`, `COMMIT` and `ROLLBACK` through `execute()` are refused — start one with `beginTransaction()` and end it with `commitTransaction()` or `rollbackTransaction()`; `CREATE GRAPH ... AS COPY OF` is refused in a transaction.
- **Procedure arguments** outside what an argument allows, or missing, raise `22023` naming the argument; procedures stop at the query timeout instead of answering partially.
- **Edge weights**: the weighted algorithms refuse a value they cannot use, naming the edge and property (`22G12`, or `22023` for NaN, an infinity or a negative weight).
- **`max_flow` and `min_cost_max_flow`** return one row per edge that carries flow, **`topological_sort`** on a cycle raises `22000` naming a cycle, and equal-weight spanning trees come back with the lowest edge ids.
- **`INSERT` and single-node `MERGE` labels** containing `|`, `!`, `%` or parentheses are an error naming the statement.
- **A negative `SKIP` or `LIMIT` after a GQL `CALL`** raises `22G02`.
- **The memory limit is enforced**: WASM keeps the 768 MiB default, and a write that grows the store past it is refused with `GRAFEO-S001`, changes nothing, and the database and an open transaction stay usable.
- **`DATETIME '...'` with an offset** is a ZONED DATETIME at that offset (`Z` is `+00:00`); 0.6.1 gave the UTC time without it.

### Performance

From Grafeo Core 0.6.2, by its measurements.

- **Planner**: comma patterns pick their join order from sampled degrees, cycles close by lookup or intersection, and an equality on a property without an index reads its column directly.
- **Constraints**: `UNIQUE` and `NODE KEY` build an index on their first property, so an insert under one no longer reads the whole label.
- **Weighted algorithms** read each edge's weight directly instead of loading the whole edge; Dijkstra takes about a third fewer instructions.

### WASM: larger

From Grafeo Core 0.6.2, by its measurements.

- `@grafeo-db/wasm` grows from 5.1 to 5.8 MB (about 2.0 MB gzipped) and `@grafeo-db/wasm-lite` from 3.3 to 3.9 MB (about 1.4 MB gzipped), mostly `importRdf` now in the full build.

### Added

From Grafeo Core 0.6.2.

- **Query warnings on the raw result**: `executeRaw()` and the other raw calls return `warnings`, each a `QueryWarning` (`{ code, kind, message }`, `kind` a `deprecation` or a `notice`), ordered by code, empty when none. `execute()` returns rows only, so its warnings are not reported. Experimental: new warnings and kinds may come.
- **Graph procedures**: `CALL grafeo.ktruss()`, `grafeo.total_triangles()` and `grafeo.subgraph_isomorphism(pattern_edges, pattern_nodes)` (full build).
- **SQL/PGQ `||`** concatenates strings and lists.
- **Lite runs the catalog procedures**: `CALL grafeo.labels()`, `grafeo.procedures()` and the like answer in `@grafeo-db/wasm-lite`; the CSV load procedures are refused there.
- **`grafeo.pagerank` warns** (`01Y01`) when it runs out of iterations before its scores settle.
- New type: `QueryWarning`.

### Deprecated

From Grafeo Core 0.6.2. They warn, and 0.7.0 refuses them.

- **`ZONED DATETIME '...'` and `ZONED TIME '...'` literals** (`01X01`, `01X03`): write `DATETIME '...'` or `TIME '...'` with an offset.
- **`+` on two lists** in GQL and SQL/PGQ (`01X02`): use `||`.

### Fixed

From Grafeo Core 0.6.2.

- **`importRdf()` works in the full build**: the WASM `importRdf` is in every build with the RDF store, `@grafeo-db/wasm` included; the lite build still refuses it.
- **Label expressions on a path's first node and in writes**: `MATCH (x IS A)-[:R]->(t)` now checks them, and `INSERT (n IS Person)` and `MERGE (n IS Person)` set those labels. Databases written by 0.6.1 may hold unlabelled nodes from such writes: find them with `MATCH (n) WHERE size(labels(n)) = 0 RETURN n`.
- **A null in a property map** (`MATCH (n {k: NULL})`, also on an edge, in GQL, Cypher and SQL/PGQ) finds nothing; it found the elements without the key. A null in a `MERGE` pattern still matches an absent property.
- **SPARQL**: a `.` after `FILTER`, `OPTIONAL`, `MINUS`, `GRAPH` or a nested group parses again (#737); a sub-select inside `GRAPH ?g` binds `?g` (#739); `BIND(EXISTS {...} AS ?v)` evaluates (#740); inside `GRAPH ?g { ... }`, `?g` binds only after the group (#738); and a variable repeated in one triple pattern holds the same term in each position.
- **`UNIQUE`, `NODE KEY` and `MERGE`** treat `1`, `1.0e0` and the decimal `1.0`, and `[1]` and `[1.0]`, as one value; `UNIQUE` refuses `0.0` and `-0.0` as duplicates and counts every NaN, of either sign, as one.
- **Filtered vector search on a quantized index** no longer returns fewer than `k` rows when the allowed nodes lie far from the query.
- **Schema statements roll back with their transaction.**
- **Booleans order false below true** in every plan, **lists compare element by element**, Cypher `+` joins a number and a string, grouping by a parameter works, `SKIP` and `LIMIT` after a GQL `CALL` take effect, and `YIELD` of a column the procedure does not have is refused when the call is planned.
- **A graph cleared and written back keeps its size**, in a session and across reopens.

### Upgrading

- **The engine**: `@grafeo-db/wasm` and `@grafeo-db/wasm-lite` `0.6.2`, pinned to that exact version.
- **Persisted databases carry over**: 0.6.2 still writes snapshot v5, and v4 and v5 snapshots of earlier releases load unchanged. As in 0.6.1, the lite build refuses a snapshot that holds RDF triples or text or vector indexes: it keeps it under `<key>__backup` and starts empty.
- **Back to 0.6.1**: 0.6.1 opens the snapshots 0.6.2 writes with the same rows, but without the indexes a label-scoped `CREATE INDEX ... ON :Label(prop)` created. As in 0.6.1, 0.6.0 refuses a snapshot that holds a vector index created with a name (`CREATE VECTOR INDEX doc_emb ON :Doc(emb) ...`): it keeps it under `<key>__backup` and starts empty.

## [0.6.1] - 2026-11-02

Catches up on Grafeo Core 0.6.1. Databases persisted by 0.6.0 load unchanged. New `detachDeleteNode()`, a `schema()` that describes the data's shape, and a faster engine in a slightly larger download. Some queries now fail where 0.6.0 answered with a wrong value: see Changed.

### Changed

Queries and calls that ran in 0.6.0 and now fail, all from Grafeo Core 0.6.1.

- **Casts**: `CAST` of text that is no number fails with `22018`, to a `DECIMAL(p, s)` that is too small with `22003`, and a float outside the integer range, an infinity or NaN to an integer with `22003`; they gave null, the largest integer or 0. `toInteger` and `toFloat` of text that is no number still give null.
- **GQL patterns**: a quantified pattern of more than one edge without an upper bound or over 16 repetitions fails, an unbounded walk around a cycle fails at the path budget instead of stopping at 100 hops, and `{3,1}`, `*3..1` or a quantifier both inside and after an edge's brackets is a syntax error.
- **SPARQL**: an undeclared prefix other than `rdf`, `rdfs`, `xsd`, `owl` and `fn`, a variable or quoted triple in `INSERT DATA` or `DELETE DATA`, and `BIND` to a variable in scope are syntax errors; `INSERT DATA` refuses a literal subject or a predicate that is not an IRI.
- **Indexes**: `CREATE INDEX` with a name another index has fails (`IF NOT EXISTS` keeps the existing one), and `hybridSearch()` without an index it can read fails.
- **Transactions**: `SERIALIZABLE` is refused with `GRAFEO-Q004` (it ran as snapshot isolation), and `START TRANSACTION`, `COMMIT` and `ROLLBACK` inside `beginTransaction()` fail with `25000`.
- **Procedure calls** with an unknown map key or an extra positional argument fail, naming the parameters.

### WASM: faster (and larger)

From Grafeo Core 0.6.1, by its measurements.

- **Built for speed**: queries run about 1.6 times and inserts about 4.8 times as fast as in 0.6.0.
- **A larger download**: `@grafeo-db/wasm` grows from 4.7 to 5.1 MB (about 1.7 MB gzipped) and `@grafeo-db/wasm-lite` from 2.6 to 3.3 MB (about 1.1 MB gzipped).

### Added

From Grafeo Core 0.6.1.

- **`detachDeleteNode(id)`**: deletes a node with all its edges in one call and returns `false` if the node does not exist. Runs in the open transaction when there is one, so it can be rolled back. In every build, lite included.
- **`schema()` describes the data's shape**: each label and edge type lists its `properties` with the types of their values (`{ name: 'age', types: ['INT64'] }`), and each edge type its `endpoints` (`{ source: 'Person', target: 'City', count: 3 }`). It lists only what is in use, sorted by name, and reads the whole graph.
- **Typed array parameters are vectors**: a `Float32Array` or a `Float64Array` in `params` is a `VECTOR` (of 32-bit floats, as vectors are stored) and comes back as a `Float32Array`.
- **More errors carry a `gqlStatus`**: a transaction already active (`25G01`), none active (`25000`), and a signed snapshot that does not verify (`22000`). Also in worker mode.
- New types: `SchemaEndpoint`, `SchemaProperty`.

### Fixed

From Grafeo Core 0.6.1, except the one marked as a wrapper fix.

- **A commit that fails ends the transaction**: `isTransactionActive()` is `false` after it.
- **A failed commit no longer leaves earlier writes unsaved** (wrapper fix): `beginTransaction()` cancels a pending save, and only a successful commit scheduled a new one, so writes made just before the transaction stayed out of IndexedDB until the next write. In the full build, the lite build and the worker.
- **A parameter nested over 128 levels deep is refused** before it can overflow the stack and trap the WASM module.

### Upgrading

- **The engine**: `@grafeo-db/wasm` and `@grafeo-db/wasm-lite` `0.6.1`, pinned to that exact version.
- **Persisted databases carry over**: 0.6.1 still writes snapshot v5, and v4 and v5 snapshots of earlier releases load unchanged. As in 0.6.0, the lite build refuses a snapshot that holds RDF triples or text or vector indexes: it keeps it under `<key>__backup` and starts empty.
- **Back to 0.6.0**: 0.6.0 reads the snapshots 0.6.1 writes, unless one holds a vector index created with a name (`CREATE VECTOR INDEX doc_emb ON :Doc(emb) ...`). It refuses that one, keeps it under `<key>__backup` and starts empty.

### Engine highlights (via Grafeo Core 0.6.1)

- **SPARQL 1.1**: a `FILTER` inside `OPTIONAL` reads the whole solution, a group that opens with `OPTIONAL` or `MINUS` starts from one empty solution, `FILTER EXISTS` and `NOT EXISTS` only filter, and `DELETE WHERE` deletes only what a match of its whole pattern holds. Lookups from bound terms use the indexes, and a query after a small write no longer reads the whole store
- **GQL quantified patterns**: a `WHERE` inside holds for each step, a segment of several edges repeats within its bounds, `{,2}` starts at 0, and `(n:%)` matches only labeled nodes
- **SQL/PGQ graph patterns are GQL's**: label expressions, an element's own `WHERE`, quantifiers, `ANY SHORTEST` and `ALL SHORTEST`, path modes and path variables inside `GRAPH_TABLE`
- **A write above a join reads the data as the statement started**, so it no longer changes a row twice or matches what it just created
- **No more aborts** on `PROFILE` of a count over a multi-hop pattern, a SPARQL syntax error that looped until memory ran out, thousands of conditions on a path or Gremlin branches, and a two-hop pattern through a node with over 65,536 paths
- **Expressions and numbers**: aggregates inside other expressions, `LET` variables inside lists, maps and `CASE`, negative list slices, `toInteger(' 42 ')` is 42, `toInteger('4.2')` 4, Cypher `sum()` of no values is 0, and decimal `sum` and `avg` no longer depend on the order of the rows
- **Ordering and grouping**: `GROUP BY` without `ORDER BY` gives its groups in first-row order on every run, and a TIMESTAMP and a ZONED DATETIME of one instant order and group together in GQL and SQL/PGQ
- **Syntax**: GQL `//` comments, non-reserved words and double-quoted names as names, and doubled backticks in Cypher names
- **Vector search**: the most similar rows above a threshold come first, a similarity filter gives the same rows with and without the index, and embeddings written as lists are indexed
- **Indexes**: vector indexes keep their name, a text index drops as itself, a multi-property index drops whole, `CREATE VECTOR INDEX` takes `IF NOT EXISTS`, and `SHOW INDEXES` also lists the indexes made through the API
- **Faster queries**: multi-hop patterns stream, Cypher patterns over several relationships are 2 to 4 times as fast, and degree counts read the adjacency
- Known limit: SPARQL reads in a transaction are not yet snapshot isolated (planned for Core 0.6.2)
- Not wired into `@grafeo-db/web` yet: graph handles and time travel. Not in the WASM binding: the CSV and RDF file loaders. The backup, restore, WAL and file changes do not apply in the browser.

## [0.6.0] - 2026-10-24

Catches up on Grafeo Core 0.6.0. Databases persisted by 0.5.x load unchanged (details under Upgrading). Worker mode no longer hangs under Vite, and a new `@grafeo-db/web/worker-client` entry keeps the engine off the main thread. Some queries now return other results or fail where 0.5.44 answered: see Changed.

### Changed

Queries and calls that ran in 0.5.44 and now fail or give other results, from Grafeo Core 0.6.0 unless an entry is marked as a wrapper change.

- **SPARQL results hold RDF terms**: each IRI, blank node and literal comes back as an RDF/JS term, `{ termType: 'NamedNode', value: 'http://ex/a' }` or `{ termType: 'Literal', value: '30', language: '', datatype: { termType: 'NamedNode', value: 'http://www.w3.org/2001/XMLSchema#integer' } }`, where it was a plain string or number. Read `.value` for the old form. GraphQL over RDF still returns plain values.
- **`importRows()` and `importLpg()` import all or nothing**: a row that breaks a constraint throws as before, but now nothing of the import is written; 0.5.44 kept the rows before the failing one.
- **A lone `INSERT` returns no rows**: `execute("INSERT (:Person {name: 'Alix'})")` returns `[]`; 0.5.44 returned the created node (`[{ _anon_0: {...} }]`). Read created data with a `RETURN`.
- **GQL sorts nulls last**, ascending and descending, unless the query says `NULLS FIRST`; `ORDER BY x DESC` put them first. Cypher keeps openCypher's order.
- **A statement nests at most 64 levels deep** (parentheses, lists, maps, function calls, `CASE`, subqueries, operator chains) and its plan at most 128; a deeper statement fails with an error that names the limit. In 0.5.44 a very large statement could overflow the stack, after which every call into the WASM module failed, `new Database()` included. Long flat statements (an `OR` of 10,000 conditions, an `INSERT` of 10,000 patterns) now run.
- **Property values nest at most 128 levels deep**: a deeper list, map or path written through a parameter or a bulk import fails and writes nothing.
- **Exact decimals**: in GQL and SQL/PGQ a number with a point (`1.5`) is an exact decimal, so `0.1 + 0.2 = 0.3` holds; a decimal value comes back as `{ $decimal: '1.50' }` and is written the same way. A number with an exponent (`1.5e0`) stays a float, and so does Cypher's `1.5`. SPARQL follows the XPath type promotion: `5 / 2` is `2.5`.
- **Integer and decimal overflow and division by zero fail the query** with GQLSTATUS `22003` or `22012` (code `GRAFEO-Q006`), where they returned null; a float division keeps its IEEE result (`toFloat(1) / 0` is infinity).
- **Error messages start with their Grafeo code** (`GRAFEO-Q001: syntax error: ...`), and a mistake in the query is reported with the code of its kind, not `GRAFEO-X001`.
- **SPARQL `ASK` returns one row**, `[{ boolean: true }]` or `[{ boolean: false }]`; it returned the first matching row, or none for false.
- **`compact()` no longer builds a columnar store** (Core 0.6.0 dropped the separate compacted store): it drops the old row versions no open transaction can see, encodes the property columns in memory and returns a report. It no longer needs the `compact-store` feature.
- **Worker mode processes messages one at a time, in arrival order** (wrapper change), also those that arrive while the engine loads.

### Added

From Grafeo Core 0.6.0 unless an entry is marked as a wrapper addition.

- **`@grafeo-db/web/worker-client`** (wrapper addition): `GrafeoDB` with the API of the main entry, always in a Web Worker, and without importing `@grafeo-db/wasm` on the main thread. The main entry imports the engine for direct mode, and the bundler-target package fetches and compiles it (about 4 MB) as soon as it is imported, also when `create({ worker: true })` then runs everything in a worker; with the worker client only the worker loads it. Pass `{ worker }` to use a Worker your bundler builds from `@grafeo-db/web/worker-src`.
- **`executeRaw()` takes `params`**, in every language and in the lite build, through the new `executeRawWithParams` and `executeRawWithLanguageAndParams` of the engine (lists and maps included). Previously `params` was not accepted there.
- **Text index options**: `createTextIndex(label, property, { k1, b, tokenizer, stopWords })`, with the tokenizers `simple` (default), `standard` (every word, for languages such as Russian or Greek) and `cjk_bigram` (Chinese, Japanese, Korean). The database keeps the options with the index.
- **Filters for text and hybrid search**: `textSearch(..., k, { filters })` and `hybridSearch(..., k, { filters })` take the property filters of `vectorSearch()` (`{ city: 'Berlin' }`, `{ rank: { $gt: 19 } }`) and search only the matching nodes, so up to `k` matching results come back.
- **`QueryLanguage` gains `'graphql-rdf'`** (GraphQL over the triple store) **and `'sql-pgq'`** (an alias of `'sql'`), both accepted by the engine; TypeScript users no longer need a cast.
- **`getNodeEdges(id, { direction, edgeTypes })`**: the edges of a node as `[neighborId, edgeId]` pairs, without a query; `direction` is `'out'` (default), `'in'` or `'both'`. In every build, lite included.
- **Batch writes**: `batchCreateNodesWithProps(labels, rows)` and `batchCreateEdges([{ src, dst, type, properties }])` create many nodes or edges in one transaction and return their IDs; if one breaks a constraint or names a missing node, none is created. They commit on their own, so they throw while a transaction is open. Full build only.
- **Upserts**: `upsertNodes(labels, rows, { key, replace })` creates or updates nodes matched by a key property (default `id`), and `upsertEdges(edgeType, rows, { key, srcField, dstField, endpointKey, endpointLabels, replace })` does the same for edges between existing nodes; both return `{ created, updated, skipped, skippedRows }` and run in the open transaction when there is one. Full build only.
- **`batchVectorSearch(label, property, queries, k, { ef, filters })`**: several query vectors in one call, one result list per query.
- **`executeRaw()` reports more**: `counters` (nodes, edges, properties and labels written), `kind` (`'rows'`, `'boolean'` for SPARQL `ASK`, `'graph'` for `CONSTRUCT`) and, for a `PROFILE` statement, `profile` (the operator tree, experimental).
- **`compact()` in the lite build**, and `compact()` returns the engine's `CompactReport` (`{ checkpointed, versions_collected, rows_compressed, duration_ms }`).
- **Worker errors keep their `name` and `gqlStatus`** (wrapper addition): an error thrown in the worker reaches the main thread with its name and, when the engine sets it, its GQLSTATUS (`22012`, `22003`, `42001`, ...), not only its message.
- New types: `BatchEdge`, `CompactReport`, `NodeEdge`, `NodeEdgesOptions`, `SchemaEdgeType`, `TextIndexOptions`, `TextSearchOptions`, `UpsertEdgesOptions`, `UpsertNodesOptions`, `UpsertSummary`, `WorkerClientOptions`, `WriteCounters`.

### Fixed

Fixes in the wrapper.

- **Worker mode hung on "loading" under Vite** (and any bundler that turns the engine's `.wasm` import into a top-level await): `worker.ts` imported the engine statically, so the module, and with it the message handler, finished only after the WASM was fetched and compiled, and the `init` message `create({ worker: true })` posts right away was lost. The handler is now installed synchronously, the engine is a dynamic import inside the worker, and messages wait in a queue until it is ready. A failed engine load answers each waiting call with `Failed to load the Grafeo engine: ...` and is retried by the next call.
- **Bundlers did not pick up the auto-created worker**: it is now started with a single `new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })` expression, the form Vite and webpack 5 detect and bundle.
- **Worker mode deleted a persisted snapshot it could not read**: direct mode keeps such a snapshot under `<key>__backup`, but the worker cleared it. The worker now keeps it too.
- **`SchemaInfo.edge_types` had the wrong type**: `schema()` returns `[{ name, count }]` per edge type (as it does for labels), not `string[]`. The type is now `SchemaEdgeType[]`; code that read the names as strings needs `.map((t) => t.name)`.
- **The warning for an unreadable persisted snapshot names its format and the engine**: `... "my-app" (snapshot format v4) is incompatible with this WASM version (Grafeo 0.6.0) ...`.

### Upgrading

- **The engine**: `@grafeo-db/wasm` and `@grafeo-db/wasm-lite` `0.6.0`, pinned to that exact version. The Publish workflow refuses to publish a stable version on an engine pre-release.
- **Databases persisted by 0.5.x load unchanged.** The IndexedDB layout is the same, and the engine still imports the v4 snapshots that 0.5.x stored. Integration tests open a database exactly as `@grafeo-db/web` 0.5.44 stored it in IndexedDB (nodes, edges, typed properties, a property index, text and vector indexes, RDF triples) in the full build, the lite build and worker mode, and save and reopen it; the v4 snapshot exported by wasm 0.5.42 still loads too.
- **A property index from a v4 snapshot carries over without its name**: queries keep using it, but v4 never stored the name, so `SHOW INDEXES` does not list it. Create it again under a name if you need it there.
- **Grafeo 0.6.0 saves snapshot format v5**, which keeps the whole catalog (constraint and index names, text and vector index options, graph types). It reads v4 and v5. 0.5.x cannot read v5: a downgrade to `@grafeo-db/web` 0.5.x after the upgrade starts empty, keeping the database under `<key>__backup` in direct mode and deleting it in worker mode, so export it first.
- **The lite build refuses a snapshot holding data it cannot keep** (RDF triples, text or vector indexes), naming that data, where 0.5.x imported it and dropped that data silently. A database the lite build made never holds them; one imported from a full-build snapshot may. `create({ persist })` keeps such a snapshot under `<key>__backup` and starts empty; open it with the full build.

### Engine highlights (via Grafeo Core 0.6.0)

- **Faster queries**: filters and projections read only the property they need (about 2.5 to 3 times faster over many rows), an `IN` list uses the property index inside an `AND` chain, a label in `WHERE` scans only that label, a pattern with several labels scans the smallest, and a later `MATCH` joined by property values runs as a hash join
- **openCypher and ISO GQL semantics**: `MERGE` matches or creates the whole pattern; `OPTIONAL MATCH ... WHERE` keeps every row; a clause after a write in the same statement sees the whole write; shortest-path searches bind their path; `DIFFERENT EDGES`, `TRAIL`, `ACYCLIC` and `SIMPLE` hold for the whole path; `SHORTEST k` and `ANY k` keep k paths per pair
- **Unknown functions fail** instead of returning null (`Unknown function 'upperr'`, with a hint), as does a call with the wrong number of arguments
- **Vector search**: a query vector of another size, or with NaN, fails with `GRAFEO-V001` instead of trapping the WASM module; removing a vector no longer makes others unfindable
- **Text, hybrid and vector search return ties in node id order**, so identical calls give identical results
- **Gremlin `__.` anonymous traversals**, GQL `=~` regular expressions (the browser build uses `regex-lite`), `GROUP BY` on `RETURN` aliases, and `HAVING` right after `GROUP BY`
- **Graph algorithm results come in node id order**; k-core returns core numbers and Louvain merges communities level by level
- Not wired into `@grafeo-db/web` yet: graph handles (`db.graph(name)`) and time travel (`asOf`, `executeAsOf`, `epochAsOf` and the `historyRetention` option). The file format, WAL, checkpoint and backup changes do not apply in the browser.

## [0.5.44] - 2026-10-04

Catches up on Grafeo Core 0.5.43 and 0.5.44. No new wrapper API. The engine's correctness and consistency fixes apply transparently; the visible changes are that bulk imports now enforce the schema and that some queries which used to return wrong results now fail with an error.

### Changed

Queries and imports that ran in 0.5.42 and now fail or give other results, from Grafeo Core 0.5.43 and 0.5.44.

- **`importRows()` and `importLpg()` enforce the schema**: a row that breaks a constraint (a duplicate `UNIQUE` value, for example) throws, with the row named in the message (`rows[2]: ... UNIQUE constraint violation ...`); it was written anyway. Rows before the failing one are kept.
- **Stricter queries, as in openCypher**: these fail with an error instead of giving wrong or null results: an unnamed expression in `WITH`; a `CALL` subquery that reads an outer variable it does not import; `UNION` mixed with `UNION ALL`; a Cypher query that ends in a `CALL` subquery returning rows; and text after a statement, including `;`-separated statements (a trailing `;` is fine).
- **Unaliased columns are named after their expression**: `RETURN id(a), n.a + 1` yields the columns `id(a)` and `n.a + 1` (was `id(...)` and `expr`), and a result that would repeat a column name is an error asking for an alias.

### Upgrading

- **The engine**: `@grafeo-db/wasm` and `@grafeo-db/wasm-lite` `0.5.44`, pinned to that exact version (was `^`), so each release depends on exactly the wasm build it was tested against, matching the lockstep versioning. `@grafeo-db/web` follows Grafeo's version numbers: the next release is 0.6.0 (first announced as 0.5.45), which changes the storage format.
- **Persisted databases carry over**: the snapshot format is still v4. A snapshot exported by wasm 0.5.42 (nodes, edges, typed properties, a property index, RDF triples) imports into 0.5.44 unchanged.

### Engine highlights (via Grafeo Core 0.5.43)

- **GQL ran only the first statement**: `INSERT ... INSERT ...` created only the first node and `INSERT ... RETURN` ignored its `RETURN`; both now run in full
- **GQL `^` (power)**: `RETURN 2 ^ 10` returned `2`; it now computes the power
- **`ORDER BY ... LIMIT` over a whole-node `RETURN`** returned raw node IDs instead of node maps
- **`UNION` with differing branches**: SPARQL returns every variable from every branch; GQL and Cypher reject branches with different columns
- **SPARQL updates** now respect open transactions and named graphs, and `path+` returns the full transitive closure
- **`=` and `<>` on dates, times, durations and vectors** were always false or true in expressions
- **Gremlin negated text predicates**: `notRegex()`, `notContaining()`, `notStartingWith()`, `notEndingWith()`

### Engine highlights (via Grafeo Core 0.5.44)

- **Every write path checks the schema**: `SET`, `REMOVE`, `SET n:Label` and `MERGE` check property types, `NOT NULL`, `UNIQUE`, `NODE KEY` and `DEFAULT` like `INSERT`; parameterized queries are checked like the same query with literals; a missing parameter fails with `Missing parameter: $e` before anything is written
- **Constraints are stored by name**: `DROP CONSTRAINT` works, `IF NOT EXISTS` and `IF EXISTS` are supported, and `SHOW CONSTRAINTS` lists them (unnamed ones get a name such as `Person_email_unique`)
- **Transactions**: a failed statement inside a transaction is undone and the transaction goes on; a commit that fails on a write-write conflict no longer leaves the transaction active; commit and rollback cost only as much as the change
- **Nodes and edges keep their kind through every clause**: after `ORDER BY`, `DISTINCT`, `UNION`, `collect()`, grouping and the like, they no longer come back as raw IDs, as `0`, or with another entity's properties
- **`ORDER BY` uses the openCypher total order** across value types, and GQL `NULLS FIRST` and `NULLS LAST` are no longer reversed with `DESC`
- **Paths**: a variable-length edge variable is the list of the path's edges; shortest-path searches respect hop bounds and skip unreachable pairs
- **Subqueries**: `EXISTS`, `COUNT` and `VALUE` evaluate the whole pattern per row; `CALL` subqueries see the right outer variables, and the scope clause `CALL (a, b) { ... }` parses
- **`MERGE` binds every match**, one row each, instead of only the first
- **Faster lookups**: `id()` and indexed-property lookups seek directly instead of scanning, and regular expressions and `LIKE` patterns are compiled once per query
- **Dotted access into map properties** (`n.meta.route`) and Cypher pattern predicates in `WHERE` (`WHERE (d)-[:CONTAINS]->()`)
- **`REMOVE n.p` and `SET n.p = NULL` remove the property** instead of leaving it visible as null
- The WAL and checkpoint durability fixes do not apply in the browser (no filesystem)
- Not wired into the WASM binding yet: graph handles, upserts by key and write counters (planned for Grafeo 0.6.0, grafeo#441, binding parity)

## [0.5.42] - 2026-05-05

Catches up on Grafeo Core 0.5.41 + 0.5.42. Two new wrapper APIs (explicit transactions and HMAC-signed snapshots) plus a basket of transparent engine improvements: streaming top-K, IN-list index fast path, paged HNSW topology, packed RDF Ring, wasm32 simd128 distance kernels.

### Changed

- **`@grafeo-db/wasm`**: updated to 0.5.42
- **`@grafeo-db/wasm-lite`**: updated to 0.5.42

### Added

- **Explicit transactions on `GrafeoDB`**: `beginTransaction()`, `commitTransaction()`, `rollbackTransaction()`, `isTransactionActive()`. Subsequent `execute*` calls within a transaction see each other's uncommitted writes; `commitTransaction()` schedules persistence, `rollbackTransaction()` discards pending writes. Mirrored on the lite build and routed through the worker proxy. Surfaced from Grafeo Core 0.5.41.
- **Tamper-evident snapshots on `GrafeoDB`**: `signedExport(key)` and `signedImport(data, key)`. The export is prefixed with a `GSN1` magic header and an HMAC-SHA256 tag computed over magic + payload; `signedImport()` verifies the tag in constant time and refuses unsigned payloads, payloads signed with a different key, and truncated input. Recommended whenever snapshots travel through locations the user cannot fully trust (IndexedDB, server storage, shared URLs). Mirrored on the lite build and routed through the worker proxy. Surfaced from Grafeo Core 0.5.41.

### Engine highlights (via Grafeo Core 0.5.41)

- **`CALL grafeo.search.*` procedures**: text and vector search reachable as procedure calls from any query language, with scalar similarity available as a projection expression
- **wasm32 simd128 HNSW distance kernels**: 4.36x to 5.35x speedup on 384-dim f32 vectors (dot product, squared Euclidean, cosine, Manhattan). Enabled by default for wasm32 builds; runtime requires Chrome 91+, Firefox 89+, Safari 16.4+
- **RDF and CDC memory breakdown** in `memoryUsage()`: gained `rdf` (triple count, term dictionary, optional Ring index, named-graph count) and `cdc` (entity count, event count) blocks alongside the existing store/index/MVCC/cache totals (feature-gated, omitted from JSON when empty)
- **Compact-store correctness sweep**: post-`compact()` writes now visible to `MATCH`; signed Int64 columns no longer stringified after `compact()` (new `RawI64` codec); `LayeredStore` get/property/visibility methods fall through to the overlay; named graphs carry across `compact()` / `recompact()`
- **VectorScan bounded `k`**: unbounded k no longer degrades HNSW to full traversal
- **Cypher CASE WHEN aggregate substitution**: aggregates wrapped in `CASE WHEN ... THEN sum(...) ...` substitute correctly post-aggregation
- **One-way format break**: 0.5.41+ may write columns under the new `RawI64` codec discriminant; databases written by 0.5.41+ will not open in earlier 0.5.4x WASM. The existing `__backup` rescue path preserves the snapshot under a `__backup` IndexedDB key.

### Engine highlights (via Grafeo Core 0.5.42)

- **Streaming top-K operator**: bounded-heap of size k, O(k) memory regardless of input cardinality. The planner fuses literal `LIMIT k` over `Sort` into a single physical operator (~12x faster than unfused Sort+Limit at N=1M)
- **`var.prop IN [literals]` property-index fast path**: per-value index lookups unioned and deduped (~56x speedup on `WHERE id IN $ids` against a snapshot-loaded database)
- **Filter pushdown extended through `Filter`, `LeftJoin`, `Apply`, `Union`, `Unwind`**: predicates inside `OPTIONAL MATCH` and correlated subqueries now reach the scan (~8x on `feed.hydrate`-shaped queries)
- **Paged HNSW topology (vector store v2)**: `MmapTopology` serves neighbor lookups directly from `Bytes` slices; heap drops >10x under mmap, recall is bit-identical
- **Packed RDF Ring (ring v2)**: sorted term dictionary + three packed wavelet trees + two permutations + CRC32, replacing bincode
- **`MERGE ... ON CREATE/ON MATCH SET` could not reference the MERGE variable** (#317): `ON MATCH SET c.description = coalesce(c.description, 'fallback')` now binds the MERGE variable into ON CREATE / ON MATCH per ISO/IEC 39075:2024 §15.5
- **`ORDER BY` against a `WITH` alias dropped by `RETURN`** fix: e.g. `WITH x AS s ... RETURN x ORDER BY s` no longer fails with `Variable 's' not found`
- **Format upgrade on next checkpoint**: existing v1 vector-store and RDF-ring files keep loading via magic-byte detection and upgrade to v2 on the next checkpoint
- Not exposed in WASM (mmap-only, no-op in browser): per-section storage tier configuration, `db.storage_tiers()`, `db.reload_eligible()`, WAL overlay for mutable mmap'd LPG

## [0.5.40-hotfix.1] - 2026-04-20

### Added

- **Integration test: advertised query languages are compiled in**: `tests/integration/wasm-real.test.ts` now probes every language exposed through `executeWithLanguage()` (`gql`, `cypher`, `sparql`, `gremlin`, `graphql`, `sql`) and asserts the dispatcher does not return "Unknown query language". This guards against the wasm package being accidentally built with a narrow feature set (e.g. `--features ai`) instead of `--features full`.

### Fixed

- **WASM init compatibility with `--target bundler` builds**: `wasm-init.ts`, `wasm-init-lite.ts`, and `worker.ts` unconditionally called the `default` export of `@grafeo-db/wasm` / `@grafeo-db/wasm-lite`. When the underlying package is built with `wasm-pack --target bundler`, the module auto-initializes on import and exposes no `default` export, so the call threw at `create()`. The initializers now use a namespace import and only invoke `default()` when it exists; otherwise they resolve immediately. Users on wasm packages built with `--target web` (which ship a `__wbg_init` default export) are unaffected.

## [0.5.40] - 2026-04-20

Upstream 0.5.39 + 0.5.40 features. No new WASM API surface; version bump, documentation corrections, and behavioral notes.

### Changed

- **`@grafeo-db/wasm`**: updated to 0.5.40
- **`@grafeo-db/wasm-lite`**: updated to 0.5.40
- **`compact()` is now non-destructive**: the underlying Grafeo Core `compact()` builds a writable layered store (columnar base + in-memory overlay) instead of switching to read-only mode. Writes after `compact()` land in the overlay; reads merge both layers. Documentation and type-declaration comments updated to reflect this.
- **`memoryUsage()` totals**: Grafeo Core 0.5.40 broadened `memory_bytes` accounting to cover the full heap (store + indexes + MVCC + caches + string pools + buffer manager), so reported values will be larger than before at the same workload. No schema change, no API change.

### Engine highlights (via Grafeo Core 0.5.39-0.5.40)

- **Unified hybrid queries**: `text_score()` and `text_match()` usable as filter expressions in GQL/Cypher, with planner pushdown to `TextScan`/`VectorScan`, compound AND/OR joins, top-K recognition, and score projection
- **BM25 text scan operator**: top-K and threshold modes via `InvertedIndex.score_document`, `search_with_threshold`, `bm25_term_score`
- **Native Float64 / Float32Vector codecs**: CompactStore stores them directly instead of falling back to dictionary encoding; mixed `Int64+Float64` columns coalesce to Float64
- **MERGE index lookup**: `MERGE (n:Label {prop: value})` now uses property indexes when available, eliminating O(n) scan on large graphs
- **Multi-schema transaction atomicity**: `SESSION SET SCHEMA` mid-transaction no longer loses pre-switch writes on COMMIT
- **Commit failure auto-rollback**: a failed COMMIT now discards pending writes and returns the session to a clean state
- **Schema and graph names reject `/`**: `CREATE SCHEMA` / `CREATE GRAPH` now fail on names containing `/`, surfaced through `setSchema()` as a WASM error
- **Vector strict pushdown boundary**: `euclidean_distance(...) < t` and `manhattan_distance(...) < t` now correctly exclude rows at exactly the threshold
- **Compact-store correctness**: ~26 vector/text index methods no longer panic after `compact()`; `LayeredStore` sees nodes added after compaction; named graphs carry across `compact()` / `recompact()`; `nodes_by_label` drops redundant lock acquisition per chunk
- **Parser keyword anti-pattern fixes**: four `CREATE CONSTRAINT ... FOR` / `ON REPLACE` sites where identifier-fallback tokenization accepted the wrong keyword
- **Block-STM conflict partitioning** (0.5.39): groups conflicting transactions into disjoint clusters for parallel re-execution
- **Push-based pipeline execution** (0.5.39): filter, sort, aggregate, limit, and distinct queries now flow through a push pipeline, reducing per-row overhead
- **Parser overflow hardening** (0.5.39): integer overflow in Cypher, SQL/PGQ, Gremlin, GraphQL now returns errors instead of silently producing `0`; float overflow (`1e999`) in GraphQL rejected
- **Resource limits** (0.5.39): Grafeo Core now defaults to 30-second query timeout, 16 MiB property value size limit, HNSW `max_elements` bound
- **Parameters in subqueries** (0.5.39): `$param` inside `EXISTS` / `COUNT` / `VALUE` subqueries now substituted correctly
- **SSI validation race, deadlock ordering, DPccp `BitSet` overflow, DISTINCT hash collisions** (0.5.39): a sweep of transaction/planner fixes
- **Leaner WASM builds** (0.5.39): removed `grafeo-storage`, `crc32fast`, `anyhow` from WASM targets; binary size now ~650 KB gzipped
- Not yet in WASM: streaming results (`executeStream()` is Node.js-only), `metrics()` / `metricsPrometheus()` (Python/Node.js), encryption at rest, `GrafeoError` structured errors

## [0.5.38] - 2026-04-13

Hardening release, plus upstream 0.5.38 features.

**Breaking:** `changesSince()` now throws an error instead of silently returning an empty array. Code that called `changesSince()` and handled the empty result will need a try/catch or should remove the call until the WASM engine exposes change tracking. `executeRaw()` signature narrowed from `ExecuteOptions` to `Pick<ExecuteOptions, 'language'>`: code that passed `params` to `executeRaw()` will get a TypeScript error (params were silently ignored before, so removing them is the correct fix).

### Changed

- **`@grafeo-db/wasm`**: updated to 0.5.38
- **`@grafeo-db/wasm-lite`**: updated to 0.5.38
- **`changesSince()` throws**: now throws `"not yet implemented"` instead of silently returning `[]`
- **`executeRaw()` type narrowed**: signature changed from `ExecuteOptions` to `Pick<ExecuteOptions, 'language'>` to clarify that `params` is not supported for raw queries

### Added

- **`SchemaInfo` type**: `schema()` now returns a typed `SchemaInfo` instead of `unknown`, with `lpg.labels`, `lpg.edgeTypes`, and `lpg.propertyKeys` fields
- **`onPersistError` callback**: `CreateOptions` accepts an optional error handler for IndexedDB persistence failures (defaults to `console.error`)
- **Generic `execute<T>()`**: both full and lite builds support `execute<T>()` for type-safe query results
- **`LiteCreateOptions` type**: lite build now uses its own options type without the `worker` field
- **Quantized vector indexes**: `VectorIndexOptions.quantization` accepts `"scalar"`, `"binary"`, or `"product"` for up to 4x memory reduction (upstream 0.5.38)
- **Vue reactive query string**: `useQuery()` now accepts `Ref<string>` in addition to plain `string`, re-executing when the ref changes

### Fixed

- **`import()` use-after-free**: `importSnapshot()` is now called before `free()` so a failed import leaves the database usable instead of in a corrupted state (index.ts, lite.ts, worker.ts)
- **Persistence timer race**: `PersistenceManager` now tracks a `disposed` flag, preventing debounced save callbacks from firing after `close()`/`flush()`
- **WorkerProxy double-init**: calling `init()` twice now terminates the old Worker and rejects its pending promises instead of orphaning it
- **Worker double-init**: a second `init` message now frees the old WASM instance and flushes persistence instead of leaking memory
- **Vue `useGrafeo` unmount race**: if the component unmounts before `GrafeoDB.create()` resolves, the created instance is now closed instead of leaked
- **Svelte `createQuery` double-unsubscribe**: a guard flag prevents `unsubscribeDb()` from being called multiple times when stores unsubscribe concurrently
- **Snapshot migration backup**: when a persisted snapshot is incompatible with the current WASM version, it is now saved under a `__backup` key before clearing, preventing silent data loss

### Engine highlights (via Grafeo Core 0.5.38)

- **Quantized vector indexes**: `"scalar"`, `"binary"`, `"product"` quantization for up to 4x memory savings
- **EXPLAIN for all 6 query languages**: Gremlin, GraphQL, and SQL/PGQ now support `EXPLAIN`/`EXPLAIN ANALYZE` (not yet exposed in WASM bindings)
- **Unicode identifiers**: GQL, Cypher, and SQL/PGQ parsers accept Unicode letters per ISO GQL 39075
- **Parser recursion depth limits**: 128-level nesting cap prevents stack overflow on malicious input
- **Weighted hybrid search fix**: vector distances are now negated before fusion so closer vectors rank higher
- **Edge variables in multi-hop queries**: edge columns now resolve to full maps instead of raw IDs
- **GQL `!=` operator**: accepted as alias for `<>`

## [0.5.37] - 2026-04-12

_Align with Grafeo Core 0.5.37_

### Changed

- **`@grafeo-db/wasm`**: updated to 0.5.37
- **`@grafeo-db/wasm-lite`**: updated to 0.5.37

## [0.5.36] - 2026-04-11

_Align with Grafeo Core 0.5.36_

### Changed

- **`@grafeo-db/wasm`**: updated to 0.5.36
- **`@grafeo-db/wasm-lite`**: updated to 0.5.36
- **WASM type declarations**: version comment updated to v0.5.36, added 3 projection methods to both full and lite module declarations

### Added

- **Graph projection methods**: read-only filtered views of the graph, powered by the new Grafeo Core projection engine
  - `createProjection(name, nodeLabels?, edgeTypes?)`: create a named projection scoped by label and edge-type filters. Returns `true` if created, `false` if a projection with that name already exists
  - `dropProjection(name)`: remove a projection. Returns `true` if it existed
  - `listProjections()`: list the names of all active projections
- Worker and proxy layers updated to route all projection methods
- 21 new tests covering projections (direct, worker proxy, lite, persistence, closed-db guards)

### Engine highlights (via Grafeo Core 0.5.36)

- **Role-based access control**: `Identity`, `Role` (`Admin`/`ReadWrite`/`ReadOnly`), and per-graph `Grant` types for session-level permission scoping. Not yet exposed in WASM bindings
- **Graph projections**: `ProjectionSpec` filters by node labels and edge types, available across Rust, Python, Node.js, WASM, and C
- **Gremlin `repeat().times()`/`.emit()`**: fixed-depth and all-depths traversal via `VariableLengthExpand`
- **CSV/JSON Lines import**: CLI and binding-level bulk import (not applicable to WASM)
- **Unified aggregate accumulator**: push-based operator now supports all 30+ aggregate functions
- **`session_read_only()` deprecated**: use `session_with_role(Role::ReadOnly)` instead
- **Bug fixes**: parameterized query permission bypass, projection neighbor/edge-type leakage, spill serialization DISTINCT semantics, Gremlin negative `times()`, stale projections after `compact()`

## [0.5.35] - 2026-04-11

_Align with Grafeo Core 0.5.35_

### Changed

- **Storage format changed**: Grafeo Core 0.5.35 switched from bincode blobs to a block-based section format. Databases persisted to IndexedDB with 0.5.34 or earlier are **incompatible**. Export your data (`db.export()`) before upgrading, then re-import (`db.import(snapshot)`) after. If an incompatible snapshot is detected, `create()` now logs a warning and starts a fresh database instead of crashing.
- **Feature profile rename**: the `rdf` WASM feature flag has been renamed to `triple-store`. The old `rdf` alias still works in this release but is deprecated and will be removed in 0.7.0. Persona-based profiles (`lpg`, `rdf`, `analytics`, `ai`, `edge`, `enterprise`) replace the old deployment-target profiles (`embedded`, `browser`, `server`, `full`).
- **`@grafeo-db/wasm`**: updated to 0.5.35
- **`@grafeo-db/wasm-lite`**: updated to 0.5.35
- **WASM type declarations**: version comment updated to v0.5.35, added `compact()` method

### Added

- **`compact()`**: converts the database to CompactStore format for read-optimized, memory-constrained use. Requires `compact-store` WASM feature. Available in direct, worker, and proxy modes.
- **Snapshot migration guard**: `GrafeoDB.create({ persist: '...' })` now catches incompatible snapshots from older WASM versions, clears the stale IndexedDB entry, and starts fresh with a console warning.

### Engine highlights (via Grafeo Core 0.5.35)

- **Block-based container format**: `.grafeo` files use section directories with checksummed, independently addressable sections. Checkpoint writes only dirty sections, recovery loads in parallel
- **`grafeo-storage` crate**: persistence I/O extracted from `grafeo-adapters` into its own crate
- **Arrow IPC export** (`arrow-export`): zero-copy export to Arrow IPC for DuckDB, Polars, pandas interop
- **GEXF + GraphML export**: graph interchange for Gephi, Cytoscape, NetworkX
- **Incremental backup**: `backup_full()`, `backup_incremental()`, `restore_to_epoch()` in the core engine
- **CDC retention and eviction**: epoch-based and count-based retention limits for the change data capture log
- **WAL overlay**: in-memory mutation layer for mmap'd base data
- **Vector spill to disk**: vector columns drain to mmap storage under memory pressure
- **Per-section memory config**: `SectionMemoryConfig` with `max_ram` caps per section type
- **`QueryResult.rows` is now private** in the Rust API (use `rows()`/`into_rows()`), no impact on WASM/JS surface
- **`#[non_exhaustive]` on 95 public enums** in the Rust API, no impact on WASM/JS surface
- **WAL replay fix**: data written via mutations was previously lost across restarts when no explicit checkpoint was called

## [0.5.34] - 2026-04-07

_Align with Grafeo Core 0.5.34_

Test coverage, dependency updates and documentation fixes.

### Changed

- TypeScript bumped from ^5.3.0 to ^5.8.0
- vitest bumped from ^4.0.18 to ^4.1.2
- happy-dom bumped from ^20.6.1 to ^20.8.9
- `@grafeo-db/wasm` and `@grafeo-db/wasm-lite` bumped from ^0.5.31 to ^0.5.33
- README: added Worker vs Direct mode guide with bundler examples (Vite, Webpack, Next.js)
- README: added Troubleshooting section (slow queries, IndexedDB quota, worker setup)
- 201 tests passing
- **`@grafeo-db/wasm`**: updated to 0.5.34
- **`@grafeo-db/wasm-lite`**: updated to 0.5.34

### Added

- **Error handling tests**: concurrent `createGrafeo()` race (10 parallel calls), use-after-close for 8 methods, feature detection for 6 missing WASM features
- **API parity tests**: worker proxy vs main API method coverage, schema reflection after mutations, lite build export verification
- **React lifecycle test**: mount/unmount/remount with no stale state
- **Vue reactive test**: query ref change triggers result update, null db reset, db swap re-execution
- **Svelte lifecycle test**: unsubscribe closes db, resubscribe behavior, independent instances

### Fixed

- README: persistence description corrected (fires after every query, not only mutations)
- README: `CreateOptions.worker` type corrected to `boolean | Worker`
- README: version example updated from 0.5.27 to 0.5.31
- `.claude/CLAUDE.md`: stale persistence lesson corrected

## [0.5.33] - 2026-04-05

_Align with Grafeo Core 0.5.33_

### Changed

- **`@grafeo-db/wasm`**: updated to 0.5.33
- **`@grafeo-db/wasm-lite`**: updated to 0.5.33

## [0.5.32] - 2026-04-03

_Align with Grafeo Core 0.5.32_

### Changed

- **`@grafeo-db/wasm`**: updated to 0.5.32
- **`@grafeo-db/wasm-lite`**: updated to 0.5.32

## [0.5.31] - 2026-04-01

_Align with Grafeo Core 0.5.31_

### Changed

- **`@grafeo-db/wasm`**: updated to 0.5.31
- **`@grafeo-db/wasm-lite`**: updated to 0.5.31
- **WASM type declarations**: version comment updated to v0.5.31, added `info()` method

### Added

- **`info()`**: returns high-level database information (mode, counts, persistence status, version, compiled feature flags). Available in full, lite, and worker builds
- **`DatabaseInfo` type**: typed interface for the `info()` return value

### Engine highlights (via Grafeo Core 0.5.31)

- **CompactStore**: read-optimized columnar graph store for memory-constrained environments (WASM, edge workers, embedded). Per-label columnar storage with typed columns, double-indexed CSR adjacency, zone-map skip optimization. Opt-in via `compact-store` feature flag
- **SQL/PGQ UNION, INTERSECT, EXCEPT**: full set operation support between GRAPH_TABLE queries
- **GraphQL multiple root fields and variable substitution**: all root fields now translated via Union; `$variable` references emit parameters with default value propagation
- **GQL list slice and path search fixes**: `[1..3]`, `[..2]`, `[3..]` slices, `MATCH ANY p = ...` and `MATCH p = ANY SHORTEST ...` path search
- **SPARQL fixes**: MINUS, property paths, VALUES with UNDEF, `GRAPH ?g` scoping, `DESCRIBE`, string/type functions in projections, DELETE with FILTER
- **Gremlin traversal fixes**: multi-hop dead ends, `values()` all-properties, scalar union coercion, `path()` on empty traversal
- **Cypher `CREATE INDEX` / `DROP INDEX` / `SHOW INDEXES`**: indexes now registered in catalog
- **GraphQL aggregation**: `personCount`, `personAggregate`, and `_count` field patterns
- **RDF schema type propagation**: concrete types threaded through plan tree, ~5x memory reduction for triple scan columns

## [0.5.30] - 2026-03-30

_Align with Grafeo Core 0.5.28-0.5.30_

### Changed

- **`@grafeo-db/wasm`**: updated to 0.5.30
- **`@grafeo-db/wasm-lite`**: updated to 0.5.30
- **WASM type declarations**: version comment updated to v0.5.30 (no API surface changes)

### Engine highlights (via Grafeo Core 0.5.28-0.5.30)

- **`.grafeo` single-file format fix** (0.5.28): the `grafeo-file` feature was missing from the embedded profile, causing silent fallback to WAL directory format. Now works correctly for snapshot import/export
- **Integer arithmetic safety** (0.5.29): overflow (e.g. `9223372036854775807 + 1`) returns NULL instead of panicking. Checked arithmetic for all operations
- **Label intersection** (0.5.29): `MATCH (n:A) MATCH (n:B)` now correctly filters to nodes with both labels
- **EXISTS with property filters** (0.5.29): `EXISTS { (n)-[:R]->(m) WHERE m.age > 30 }` now includes the WHERE clause
- **EXISTS subquery in RETURN** (0.5.29): `RETURN EXISTS { MATCH (n)-[:R]->(:Label) } AS flag`
- **Keywords as property names** (0.5.29): `{order: 3}` and `n.order` now parse correctly
- **CASE WHEN with NULL aggregates** (0.5.29): correct handling when aggregate returns NULL
- **Aggregate detection in GQL WITH** (0.5.29): `WITH count(n) AS cnt, max(n.val) AS mx` produces correct aggregate operators
- **Gremlin fixes** (0.5.29): `hasLabel()` on edges, `coalesce()` first-non-empty semantics, `group().by()` two-pass fix, `optional()` per-row semantics, `values()` null filtering, `or()` three-valued logic
- **SPARQL functions in SELECT** (0.5.29): STRLEN, UCASE, LCASE, IF, COALESCE, REPLACE and more now work in projections. IN/NOT IN operators added. BOUND() distinguishes unbound from null
- **SQL/PGQ fixes** (0.5.29-0.5.30): unbounded variable-length paths, COUNT(column) NULL skipping, CASE in WHERE, zero-length paths, ORDER BY aggregate aliases, parameters in WHERE, HAVING inline aggregates
- **Cypher `collect(DISTINCT ...)`** (0.5.30): `size(collect(DISTINCT n.v))` correctly extracts wrapped aggregate
- **Memory optimization** (0.5.29): adjacency list struct reduced from 256 to ~144 bytes with auto-compaction
- **JSON Infinity/NaN** (0.5.29): `SUM()` overflow encoded as string `"Infinity"` instead of `null`

## [0.5.27] - 2026-03-27

_Align with Grafeo Core 0.5.27_

### Changed

- **`@grafeo-db/wasm`**: updated to 0.5.27
- **`@grafeo-db/wasm-lite`**: updated to 0.5.27
- **WASM type declarations**: updated from v0.5.21 to v0.5.27 surface (4 new methods)

### Added

- **Schema context methods**: `setSchema(name)`, `resetSchema()`, `currentSchema()` for multi-schema workflows. Persists across `execute()` calls
- **`clearPlanCache()`**: clears cached query plans, useful after schema or index changes
- Worker and proxy layers updated to route all new methods

### Engine highlights (via Grafeo Core 0.5.25-0.5.27)

- **`labels(n)`/`type(r)` in aggregation** (#187): complex expressions in GROUP BY and ORDER BY no longer fail with "Cannot resolve expression to column"
- **ORDER BY complex expressions**: `ORDER BY labels(n)[0]` no longer leaks synthetic `__expr_` columns into results
- **GROUP BY on list-valued keys**: `GROUP BY labels(n)` on multi-label nodes no longer produces extra rows
- **SPARQL GROUP BY/ORDER BY with expressions**: `GROUP BY (STR(?s))` no longer fails with "Store required for expression evaluation"
- **Vector search filter optimization**: operator filters ($gt, $lt, etc.) now scan only the narrowed allowlist instead of all nodes
- **Adjacency inline capacity**: raised SmallVec from 4 to 8, fewer heap allocations for typical node degrees

## [0.5.26] - 2026-03-26

_Align with Grafeo Core 0.5.26_

### Changed

- **`@grafeo-db/wasm`**: updated to 0.5.26
- **`@grafeo-db/wasm-lite`**: updated to 0.5.26

## [0.5.25] - 2026-03-25

_Align with Grafeo Core 0.5.25_

### Changed

- **`@grafeo-db/wasm`**: updated to 0.5.25
- **`@grafeo-db/wasm-lite`**: updated to 0.5.25

## [0.5.24] - 2026-03-24

_Align with Grafeo Core 0.5.24_

### Changed

- **`@grafeo-db/wasm`**: updated to 0.5.24
- **`@grafeo-db/wasm-lite`**: updated to 0.5.24

## [0.5.23] - 2026-03-23

_Align with Grafeo Core 0.5.23_

### Changed

- **`@grafeo-db/wasm`**: updated to 0.5.23
- **`@grafeo-db/wasm-lite`**: updated to 0.5.23

## [0.5.22] - 2026-03-14

_Align with Grafeo Core 0.5.22_

### Changed

- **`@grafeo-db/wasm`**: updated to 0.5.22
- **`@grafeo-db/wasm-lite`**: updated to 0.5.22

## [0.5.21] - 2026-03-13

_Align with Grafeo Core 0.5.21_

### Changed

- **`@grafeo-db/wasm`**: updated to 0.5.21
- **`@grafeo-db/wasm-lite`**: updated to 0.5.21
- **Node.js requirement**: bumped from >=18 to >=22 (Node 18 is EOL)
- **CI matrix**: updated to Node 22, 24, 25

### Added

- **Language-specific execute methods** in WASM type declarations: `executeCypher()`, `executeGremlin()`, `executeGraphql()`, `executeSparql()`, `executeSql()` (feature-gated convenience shortcuts)

## [0.5.20] - 2026-03-11

_Align with Grafeo Core 0.5.20_

### Added

- **Vector index methods** (requires `vector-index` WASM feature):
  - `createVectorIndex(label, property, options?)`: create HNSW index with optional dimensions, metric, m, efConstruction
  - `dropVectorIndex(label, property)`: remove a vector index
  - `rebuildVectorIndex(label, property)`: drop and recreate, preserving config
  - `vectorSearch(label, property, query, k, options?)`: k-NN search returning `[{id, distance}]`
  - `mmrSearch(label, property, query, k, options?)`: MMR search for diverse results
- **`memoryUsage()`**: returns a hierarchical breakdown of WASM heap usage (store, indexes, MVCC, caches, string pool, buffer manager)
- **`importRows(rows, options)`**: bulk-import rows as nodes or edges, the browser equivalent of Python's `import_df()`
- **New types**: `VectorIndexOptions`, `VectorSearchOptions`, `MmrSearchOptions`, `VectorResult`, `ImportRowsOptions`, `MemoryUsage`
- Worker and proxy layers updated to route all new methods

### Engine highlights (via Grafeo Core 0.5.20)

- **WASM `memoryUsage()` and `importRows()`**: memory introspection and bulk row import now available in WebAssembly bindings
- **SESSION SET GRAPH validation**: now errors when target graph does not exist

## [0.5.19] - 2026-03-11

_Align with Grafeo Core 0.5.19_

### Changed

- **`@grafeo-db/wasm`**: updated to 0.5.19
- **`@grafeo-db/wasm-lite`**: updated to 0.5.19
- **WASM type declarations**: updated from v0.5.10 to v0.5.19 surface (added `importLpg`, `importRdf`)

### Added

- **`importLpg(data)`**: bulk-import LPG nodes and edges in a single call, with index-relative edge references and automatic persistence
- **`importRdf(data)`**: bulk-import RDF triples (requires `rdf` WASM feature), supporting IRI subjects/predicates and typed/language-tagged literals
- **New types**: `LpgImportData`, `LpgImportResult`, `RdfImportData`, `RdfImportResult`
- Worker and proxy layers updated to route `importLpg` and `importRdf`

### Engine highlights (via Grafeo Core 0.5.17-0.5.19)

- **Named graphs**: `SHOW GRAPHS`, `USE GRAPH`, `SESSION SET GRAPH`, cross-graph transactions
- **Graph type enforcement**: node type inheritance, edge endpoint validation, constraints
- **LOAD DATA**: multi-format import (CSV, JSONL, Parquet) via GQL/Cypher queries
- **RDF persistence**: SPARQL mutations now WAL-logged and snapshot-persisted
- **Cypher/GQL compliance**: 1,300+ new spec tests, correlated EXISTS, CASE WHEN fixes

## [0.5.18] - 2026-03-09

_Align with Grafeo Core 0.5.18_

### Changed

- **`@grafeo-db/wasm`**: updated to 0.5.18
- **`@grafeo-db/wasm-lite`**: updated to 0.5.18

## [0.5.17] - 2026-03-08

_Align with Grafeo Core 0.5.17_

### Changed

- **`@grafeo-db/wasm`**: updated to 0.5.17
- **`@grafeo-db/wasm-lite`**: updated to 0.5.17

## [0.5.16] - 2026-03-08

_Align with Grafeo Core 0.5.16_

### Changed

- **`@grafeo-db/wasm`**: updated to 0.5.16
- **`@grafeo-db/wasm-lite`**: updated to 0.5.16

## [0.5.13] - 2026-03-04

_Align with Grafeo Core 0.5.13_

### Changed

- **`@grafeo-db/wasm`**: updated to 0.5.13

## [0.5.12] - 2026-03-02

_Align with Grafeo Core 0.5.12_

### Changed

- **`@grafeo-db/wasm`**: updated to 0.5.12

## [0.5.11] - 2026-03-02

_Align with Grafeo Core 0.5.11_

### Changed

- **Version bump**: lockstep alignment with grafeo core 0.5.11 (engine-level improvements: atomic snapshot restore, query translator fixes, EXISTS subquery support). No WASM API surface changes.

## [0.5.10] - 2026-03-01

_Align with Grafeo Core 0.5.10_

### Changed

- **`@grafeo-db/wasm`**: dependency range covers 0.5.x (was `^0.5.0`)
- **WASM type declarations**: updated from v0.5.0 to v0.5.10 surface (13 new methods)
- Worker and proxy layers updated to route all new methods

### Added

- **Parameterized queries**: `execute(query, { params: { name: 'Alice' } })` binds `$name`-style parameters via WASM `executeWithParams` / `executeWithLanguageAndParams`
- **`executeRaw()` with language**: now accepts an optional `ExecuteOptions` parameter for language selection, dispatching to `executeRawWithLanguage`
- **`'sql'` query language**: added to `QueryLanguage` type and supported in `execute()` / `executeRaw()`
- **Text index methods** (requires WASM `text-index` feature): `createTextIndex()`, `dropTextIndex()`, `rebuildTextIndex()`, `textSearch()`
- **Hybrid search** (requires WASM `hybrid-search` feature): `hybridSearch()` combining BM25 text + vector scoring
- **`SearchResult` type**: `{ id: number; score: number }` returned by `textSearch` and `hybridSearch`
- **`LiteExecuteOptions` type**: params-only options for the lite build
- **Feature-gate errors**: descriptive messages when calling text/hybrid methods on a WASM binary built without the required feature
- **Lite params support**: `GrafeoDB.execute(query, { params })` now works in the lite build

## [0.5.1] - 2026-02-12

_Version Alignment with Grafeo Core_

### Changed

- **Lockstep versioning**: `@grafeo-db/web` now follows the same version number as the core `grafeo` engine, making compatibility obvious - web 0.5.1 = grafeo 0.5.1

## [0.5.0] - 2026-02-11

_Upgrade to Grafeo WASM 0.5.0_

### Changed

- **`@grafeo-db/wasm` 0.5.0**: upgraded dependency from `^0.4.3` to `^0.5.0`
- **Peer dependency minimums**: React >=19 (was >=18), Svelte >=5 (was >=3)
- **Vitest mock alias**: WASM mock now resolved via `resolve.alias` in vitest config instead of manual imports

## [0.2.1] - 2026-02-15

_Release Prep - Framework Parity, CI, Demo_

### Changed

- **`@grafeo-db/wasm` from npm**: dependency now points to `^0.4.3` on the npm registry (was a local `file:` link)
- **vitest 4.x compatibility**: updated worker-proxy test mocks to use `function` syntax for constructor mocks
- Test count: 68 total (up from 63)

### Added

- **Svelte `createQuery`** (`src/svelte.ts`): new store factory for reactive queries with `{ data, loading, error, refetch }`, matching the React/Vue API
- **`ExecuteOptions` in Vue/Svelte**: `useQuery()` and `createQuery()` now accept `{ language }` option, aligning all three frameworks
- **CI test step**: `npm test` now runs in the GitHub Actions pipeline across Node.js 18/20/22
- **Interactive demo** (`demo/index.html`): standalone Grafeo Playground with query editor, sample data, and table results

### Removed

- README note about `@grafeo-db/wasm` not being published (it is now)

## [0.2.0] - 2026-02-08

_Upgrade to Grafeo WASM 0.4.3 - Full API Support_

### Changed

- **WASM 0.4.3**: upgraded from 0.4.2 - includes `executeWithLanguage`, `exportSnapshot`/`importSnapshot`, and `schema`
- **`importSnapshot` is now static**: creates a new `Database` instance from snapshot bytes (was an instance method). This changes the internal persistence restore and `import()` flows
- Mock updated to match 0.4.3 API surface (`executeWithLanguage`, `schema`, static `importSnapshot`)

### Added

- **Multi-language query support**: `execute(query, { language: 'cypher' })` now routes to `executeWithLanguage()` in the WASM engine. Supported: `gql`, `cypher`, `sparql`, `gremlin`, `graphql`
- **`db.schema()`**: returns schema information (labels, edge types, property keys) from the WASM engine
- **Real snapshot persistence**: `exportSnapshot()` and `importSnapshot()` are now backed by the Rust implementation (previously were stubs)

## [0.1.3] - 2026-02-08

_Test Coverage & Code Cleanup_

### Changed

- Extracted `isMutatingQuery()` to shared `src/query-utils.ts` (was duplicated in index.ts, lite.ts, worker.ts)
- Test count: 63 total (up from 35)

### Added

- **Svelte store tests** (`src/svelte.test.ts`): 6 tests covering store lifecycle, subscriber notifications, auto-close, manual close, and error handling
- **Vue composable tests** (`src/vue.test.ts`): 7 tests covering `useGrafeo()` lifecycle, unmount cleanup, error handling, `useQuery()` execution, and refetch
- **React hook tests** (`src/react.test.ts`): 6 tests covering `useGrafeo()` lifecycle, unmount cleanup, error handling, `useQuery()` execution
- **Worker proxy tests** (`src/worker-proxy.test.ts`): 9 tests covering init, execute, executeRaw, nodeCount/edgeCount, close, error responses, and worker crash handling

## [0.1.2] - 2026-02-08

_Bug Fixes & Robustness_

### Added

- `GrafeoDB.version()` static method exposing the WASM engine version
- `db.isOpen` getter for checking database state without try/catch
- Test suite for the lite build (`src/lite.test.ts`)

### Fixed

- **WASM init race condition**: concurrent `create()` calls no longer double-initialize the WASM module; uses a promise singleton pattern via shared `src/wasm-init.ts`
- **Duplicate WASM init**: `index.ts` and `lite.ts` now share a single initialization, preventing double-loading when both modules are imported
- **Unnecessary persistence writes**: `execute()` and `executeRaw()` no longer trigger IndexedDB saves for read-only queries (MATCH); only mutating queries (INSERT, CREATE, DELETE, etc) schedule persistence
- **Silent persistence failures**: `scheduleSave()` now catches errors in the debounced callback and reports them via a configurable `onError` handler (defaults to `console.error`)

## [0.1.1] - 2026-02-08

_First Working Implementation - Browser Graph Database via WebAssembly_

### Added

- **Core `GrafeoDB` class** (`src/index.ts`): async factory `create()`, `execute()` with query language option, `executeRaw()` for column/row metadata, `nodeCount()`, `edgeCount()`, `export()`/`import()` for snapshot serialization, `clear()`, `close()` with WASM memory cleanup
- **Lite build** (`src/lite.ts`): GQL-only variant targeting ~400 KB gzipped bundle, same API without language selection
- **IndexedDB persistence** (`src/persistence.ts`): debounced snapshot writes, restore-on-load via `create({ persist: 'key' })`, `storageStats()` using Storage API estimates, per-database isolation
- **Web Worker support** (`src/worker.ts`, `src/worker-proxy.ts`): off-main-thread WASM execution via `create({ worker: true })`, request/response message protocol with Promise-based proxy, identical API to direct mode
- **React hooks** (`src/react.ts`): `useGrafeo()` for database lifecycle with cleanup on unmount, `useQuery()` for reactive queries with refetch support
- **Vue composables** (`src/vue.ts`): `useGrafeo()` and `useQuery()` with `Ref<T>` reactivity and `onUnmounted` cleanup
- **Svelte stores** (`src/svelte.ts`): `createGrafeo()` returning `Readable<T>` stores with auto-cleanup on last unsubscribe
- **Shared type definitions** (`src/types.ts`): `QueryLanguage`, `CreateOptions`, `ExecuteOptions`, `StorageStats`, `DatabaseSnapshot`, `Change`, `RawQueryResult`, `WorkerRequest`/`WorkerResponse`
- **WASM type declarations** (`src/wasm.d.ts`): TypeScript module declaration for `@grafeo-db/wasm` covering `Database` class and `init()` function
- **Test suite**: 23 tests covering GrafeoDB lifecycle, CRUD operations, export/import, persistence manager with debouncing, and IndexedDB isolation
- **Build system**: tsup with 6 entry points (index, lite, react, vue, svelte, worker), ESM + CJS dual format, TypeScript declarations, source maps
- **CI**: vitest with happy-dom environment and fake-indexeddb polyfill

### Notes

- `@grafeo-db/wasm` is linked locally (not yet published to npm)
- `exportSnapshot()`/`importSnapshot()` declared in types but pending Rust implementation in the WASM crate
- `changesSince()` returns empty array pending WASM engine change tracking API
- `import.meta.url` warning in CJS build is expected (Worker is ESM-first)
