import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HybridSearchOptions } from './types';

// Mock the WASM module before importing GrafeoDB
vi.mock('@grafeo-db/wasm', () => import('./__mocks__/wasm'));

const { GrafeoDB } = await import('./index');
type GrafeoDBInstance = Awaited<ReturnType<typeof GrafeoDB.create>>;

describe('GrafeoDB', () => {
  let db: GrafeoDBInstance;

  beforeEach(async () => {
    db = await GrafeoDB.create();
  });

  afterEach(async () => {
    await db.close();
  });

  describe('version()', () => {
    it('returns the WASM engine version', () => {
      expect(typeof GrafeoDB.version()).toBe('string');
    });
  });

  describe('create()', () => {
    it('creates an in-memory database', async () => {
      const instance = await GrafeoDB.create();
      expect(instance).toBeDefined();
      await instance.close();
    });

    it('creates a database with persistence option', async () => {
      const instance = await GrafeoDB.create({ persist: 'test-db' });
      expect(instance).toBeDefined();
      await instance.close();
    });
  });

  describe('snapshot migration', () => {
    it('recovers from incompatible persisted snapshot', async () => {
      // First, persist a snapshot
      const pdb = await GrafeoDB.create({ persist: 'migration-test' });
      await pdb.execute("INSERT (:Person {name: 'Alice'})");
      await pdb.close();

      // Make importSnapshot throw to simulate format incompatibility
      const { Database } = await import('./__mocks__/wasm');
      const originalImport = Database.importSnapshot;
      Database.importSnapshot = () => {
        throw new Error('Incompatible snapshot format');
      };

      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      try {
        // Should recover gracefully instead of crashing
        const recovered = await GrafeoDB.create({ persist: 'migration-test' });
        expect(recovered).toBeDefined();
        expect(recovered.isOpen).toBe(true);
        // Fresh db should have 0 nodes
        expect(await recovered.nodeCount()).toBe(0);

        expect(warnSpy).toHaveBeenCalledWith(
          expect.stringContaining('incompatible with this WASM version'),
          expect.any(Error),
        );

        // Verify backup was saved under the __backup key
        const { PersistenceManager } = await import('./persistence');
        const backupPm = new PersistenceManager('migration-test__backup');
        const backup = await backupPm.load();
        expect(backup).not.toBeNull();
        expect(backup).toBeInstanceOf(Uint8Array);
        await backupPm.clear();

        await recovered.close();
      } finally {
        Database.importSnapshot = originalImport;
        warnSpy.mockRestore();
      }
    });
  });

  describe('execute()', () => {
    it('inserts and queries nodes', async () => {
      await db.execute("INSERT (:Person {name: 'Alice', age: 30})");
      const results = await db.execute(
        'MATCH (p:Person) RETURN p.name, p.age',
      );

      expect(results).toHaveLength(1);
      expect(results[0]['p.name']).toBe('Alice');
      expect(results[0]['p.age']).toBe(30);
    });

    it('returns empty array for no matches', async () => {
      const results = await db.execute(
        'MATCH (p:Person) RETURN p.name',
      );
      expect(results).toEqual([]);
    });

    it('inserts multiple nodes', async () => {
      await db.execute("INSERT (:Person {name: 'Alice', age: 30})");
      await db.execute("INSERT (:Person {name: 'Bob', age: 25})");

      const results = await db.execute(
        'MATCH (p:Person) RETURN p.name',
      );
      expect(results).toHaveLength(2);
    });

    it('throws on invalid query', async () => {
      await expect(db.execute('INVALID QUERY')).rejects.toThrow();
    });
  });

  describe('executeRaw()', () => {
    it('returns columns and rows', async () => {
      await db.execute("INSERT (:Person {name: 'Alice'})");
      const result = await db.executeRaw(
        'MATCH (p:Person) RETURN p.name',
      );

      expect(result.columns).toContain('p.name');
      expect(result.rows).toHaveLength(1);
      expect(result.executionTimeMs).toBeDefined();
    });

    it('always returns warnings, empty when the statement raised none (0.6.2)', async () => {
      await db.execute("INSERT (:Person {name: 'Alice'})");
      const result = await db.executeRaw('MATCH (p:Person) RETURN p.name');
      expect(result.warnings).toEqual([]);
    });
  });

  describe('nodeCount() / edgeCount()', () => {
    it('tracks node and edge counts', async () => {
      expect(await db.nodeCount()).toBe(0);
      expect(await db.edgeCount()).toBe(0);

      await db.execute("INSERT (:Person {name: 'Alice'})");
      expect(await db.nodeCount()).toBe(1);

      await db.execute(
        "INSERT (:Person {name: 'Bob'})-[:KNOWS]->(:Person {name: 'Charlie'})",
      );
      expect(await db.nodeCount()).toBe(3);
      expect(await db.edgeCount()).toBe(1);
    });
  });

  describe('export() / import()', () => {
    it('exports and imports database state', async () => {
      await db.execute("INSERT (:Person {name: 'Alice', age: 30})");
      const snapshot = await db.export();

      expect(snapshot.version).toBe(1);
      expect(snapshot.data).toBeInstanceOf(Uint8Array);
      expect(snapshot.timestamp).toBeLessThanOrEqual(Date.now());

      // Create a fresh database and import
      const db2 = await GrafeoDB.create();
      await db2.import(snapshot);

      const results = await db2.execute(
        'MATCH (p:Person) RETURN p.name',
      );
      expect(results).toHaveLength(1);
      expect(results[0]['p.name']).toBe('Alice');
      await db2.close();
    });

    it('does not corrupt database on failed import', async () => {
      await db.execute("INSERT (:Person {name: 'Alice'})");

      // Import with corrupted data should throw but leave db usable
      const badSnapshot = { version: 1, data: new Uint8Array([0xFF]), timestamp: Date.now() };
      const { Database } = await import('./__mocks__/wasm');
      const originalImport = Database.importSnapshot;
      Database.importSnapshot = () => { throw new Error('Corrupt snapshot'); };

      try {
        await expect(db.import(badSnapshot)).rejects.toThrow('Corrupt snapshot');

        // Database should still be usable after failed import
        const results = await db.execute('MATCH (p:Person) RETURN p.name');
        expect(results).toHaveLength(1);
        expect(results[0]['p.name']).toBe('Alice');
      } finally {
        Database.importSnapshot = originalImport;
      }
    });
  });

  describe('clear()', () => {
    it('removes all data', async () => {
      await db.execute("INSERT (:Person {name: 'Alice'})");
      expect(await db.nodeCount()).toBe(1);

      await db.clear();
      expect(await db.nodeCount()).toBe(0);
    });

    // clear() deletes the stored snapshot instead of scheduling a save.
    it('also removes the persisted snapshot', async () => {
      const { PersistenceManager } = await import('./persistence');
      const persist = 'full-clear-persisted';
      await new PersistenceManager(persist).clear();
      try {
        const first = await GrafeoDB.create({ persist });
        await first.execute("INSERT (:Person {name: 'Alice'})");
        await first.close();

        const second = await GrafeoDB.create({ persist });
        expect(await second.nodeCount()).toBe(1);
        await second.clear();
        await second.close();

        const third = await GrafeoDB.create({ persist });
        expect(await third.nodeCount()).toBe(0);
        await third.close();
      } finally {
        await new PersistenceManager(persist).clear();
      }
    });
  });

  describe('close()', () => {
    it('is idempotent', async () => {
      const instance = await GrafeoDB.create();
      await instance.close();
      await instance.close(); // should not throw
    });

    it('prevents further operations', async () => {
      const instance = await GrafeoDB.create();
      await instance.close();

      await expect(
        instance.execute('MATCH (n) RETURN n'),
      ).rejects.toThrow('Database is closed');
    });
  });

  describe('execute() with params', () => {
    it('passes params through to WASM executeWithParams', async () => {
      await db.execute("INSERT (:Person {name: 'Alice', age: 30})");
      const results = await db.execute(
        'MATCH (p:Person) RETURN p.name, p.age',
        { params: { name: 'Alice' } },
      );
      expect(results).toHaveLength(1);
    });

    it('passes language + params to executeWithLanguageAndParams', async () => {
      await db.execute("INSERT (:Person {name: 'Bob'})");
      const results = await db.execute(
        'MATCH (p:Person) RETURN p.name',
        { language: 'cypher', params: { name: 'Bob' } },
      );
      expect(results).toHaveLength(1);
    });

    it('supports sql language', async () => {
      await db.execute("INSERT (:Person {name: 'Alice'})");
      const results = await db.execute(
        'MATCH (p:Person) RETURN p.name',
        { language: 'sql' },
      );
      expect(results).toHaveLength(1);
    });
  });

  describe('executeRaw() with language', () => {
    it('dispatches to executeRawWithLanguage', async () => {
      await db.execute("INSERT (:Person {name: 'Alice'})");
      const result = await db.executeRaw(
        'MATCH (p:Person) RETURN p.name',
        { language: 'cypher' },
      );
      expect(result.columns).toContain('p.name');
      expect(result.rows).toHaveLength(1);
    });
  });

  describe('text search', () => {
    it('createTextIndex does not throw', async () => {
      await expect(db.createTextIndex('Person', 'name')).resolves.toBeUndefined();
    });

    it('dropTextIndex returns boolean', async () => {
      const result = await db.dropTextIndex('Person', 'name');
      expect(typeof result).toBe('boolean');
    });

    it('rebuildTextIndex does not throw', async () => {
      await expect(db.rebuildTextIndex('Person', 'name')).resolves.toBeUndefined();
    });

    it('textSearch returns array', async () => {
      const results = await db.textSearch('Person', 'name', 'Alice', 5);
      expect(Array.isArray(results)).toBe(true);
    });

    it('hybridSearch returns array', async () => {
      const results = await db.hybridSearch('Person', 'name', 'embedding', 'Alice', 5);
      expect(Array.isArray(results)).toBe(true);
    });

    it('hybridSearch passes the vector half and fusion options', async () => {
      const wasm = (db as unknown as { wasm: Record<string, (...a: unknown[]) => unknown> }).wasm;
      const spy = vi.spyOn(wasm, 'hybridSearch');
      const options: HybridSearchOptions = { queryVector: [0.1, 0.9], fusion: 'weighted', weights: [0.2, 0.8], ef: 64 };
      await db.hybridSearch('Person', 'name', 'embedding', 'Alice', 5, options);
      expect(spy).toHaveBeenCalledWith('Person', 'name', 'embedding', 'Alice', 5, options);
    });

    it('createTextIndex triggers persistence when persisted', async () => {
      const pdb = await GrafeoDB.create({ persist: 'text-idx-test' });
      await expect(pdb.createTextIndex('Person', 'name')).resolves.toBeUndefined();
      await pdb.close();
    });

    it('dropTextIndex triggers persistence when persisted', async () => {
      const pdb = await GrafeoDB.create({ persist: 'text-idx-test2' });
      const result = await pdb.dropTextIndex('Person', 'name');
      expect(typeof result).toBe('boolean');
      await pdb.close();
    });

    it('rebuildTextIndex triggers persistence when persisted', async () => {
      const pdb = await GrafeoDB.create({ persist: 'text-idx-test3' });
      await expect(pdb.rebuildTextIndex('Person', 'name')).resolves.toBeUndefined();
      await pdb.close();
    });

    it('textSearch throws when feature missing', async () => {
      const instance = await GrafeoDB.create();
      // Override with a non-function to simulate WASM built without text-index
      const wasm = (instance as unknown as { wasm: Record<string, unknown> }).wasm;
      Object.defineProperty(wasm, 'textSearch', { value: undefined, configurable: true });

      await expect(
        instance.textSearch('Person', 'name', 'Alice', 5),
      ).rejects.toThrow("textSearch() requires @grafeo-db/wasm built with the 'text-index' feature");

      await instance.close();
    });

    it('hybridSearch throws when feature missing', async () => {
      const instance = await GrafeoDB.create();
      const wasm = (instance as unknown as { wasm: Record<string, unknown> }).wasm;
      Object.defineProperty(wasm, 'hybridSearch', { value: undefined, configurable: true });

      await expect(
        instance.hybridSearch('Person', 'name', 'embedding', 'Alice', 5),
      ).rejects.toThrow("hybridSearch() requires @grafeo-db/wasm built with the 'hybrid-search' feature");

      await instance.close();
    });
  });

  describe('vector index methods', () => {
    it('createVectorIndex does not throw', async () => {
      await expect(db.createVectorIndex('Doc', 'embedding')).resolves.toBeUndefined();
    });

    it('createVectorIndex accepts options', async () => {
      await expect(
        db.createVectorIndex('Doc', 'embedding', { dimensions: 384, metric: 'cosine' }),
      ).resolves.toBeUndefined();
    });

    it('dropVectorIndex returns boolean', async () => {
      const result = await db.dropVectorIndex('Doc', 'embedding');
      expect(typeof result).toBe('boolean');
    });

    it('rebuildVectorIndex does not throw', async () => {
      await expect(db.rebuildVectorIndex('Doc', 'embedding')).resolves.toBeUndefined();
    });

    it('vectorSearch returns array', async () => {
      const results = await db.vectorSearch('Doc', 'embedding', new Float32Array([1, 0, 0]), 5);
      expect(Array.isArray(results)).toBe(true);
    });

    it('mmrSearch returns array', async () => {
      const results = await db.mmrSearch('Doc', 'embedding', new Float32Array([1, 0, 0]), 5);
      expect(Array.isArray(results)).toBe(true);
    });

    it('vectorSearch throws when feature missing', async () => {
      const instance = await GrafeoDB.create();
      const wasm = (instance as unknown as { wasm: Record<string, unknown> }).wasm;
      Object.defineProperty(wasm, 'vectorSearch', { value: undefined, configurable: true });

      await expect(
        instance.vectorSearch('Doc', 'embedding', new Float32Array([1]), 5),
      ).rejects.toThrow("vectorSearch() requires @grafeo-db/wasm built with the 'vector-index' feature");

      await instance.close();
    });

    it('mmrSearch throws when feature missing', async () => {
      const instance = await GrafeoDB.create();
      const wasm = (instance as unknown as { wasm: Record<string, unknown> }).wasm;
      Object.defineProperty(wasm, 'mmrSearch', { value: undefined, configurable: true });

      await expect(
        instance.mmrSearch('Doc', 'embedding', new Float32Array([1]), 5),
      ).rejects.toThrow("mmrSearch() requires @grafeo-db/wasm built with the 'vector-index' feature");

      await instance.close();
    });
  });

  describe('graph projections', () => {
    it('createProjection returns true on first call', async () => {
      const created = await db.createProjection('social', ['Person'], ['KNOWS']);
      expect(created).toBe(true);
    });

    it('createProjection returns false for duplicate name', async () => {
      await db.createProjection('social', ['Person'], ['KNOWS']);
      const duplicate = await db.createProjection('social', ['Person'], ['KNOWS']);
      expect(duplicate).toBe(false);
    });

    it('createProjection works without filters', async () => {
      const created = await db.createProjection('all');
      expect(created).toBe(true);
    });

    it('dropProjection returns true when it existed', async () => {
      await db.createProjection('social', ['Person']);
      const dropped = await db.dropProjection('social');
      expect(dropped).toBe(true);
    });

    it('dropProjection returns false when not found', async () => {
      const dropped = await db.dropProjection('nonexistent');
      expect(dropped).toBe(false);
    });

    it('listProjections returns created projection names', async () => {
      await db.createProjection('social', ['Person'], ['KNOWS']);
      await db.createProjection('docs', ['Document']);
      const names = await db.listProjections();
      expect(names).toContain('social');
      expect(names).toContain('docs');
      expect(names).toHaveLength(2);
    });

    it('listProjections returns empty array initially', async () => {
      const names = await db.listProjections();
      expect(names).toEqual([]);
    });

    it('triggers persistence on createProjection', async () => {
      const pdb = await GrafeoDB.create({ persist: 'proj-create-test' });
      const created = await pdb.createProjection('social', ['Person']);
      expect(created).toBe(true);
      await pdb.close();
    });

    it('triggers persistence on dropProjection', async () => {
      const pdb = await GrafeoDB.create({ persist: 'proj-drop-test' });
      await pdb.createProjection('social', ['Person']);
      const dropped = await pdb.dropProjection('social');
      expect(dropped).toBe(true);
      await pdb.close();
    });

    it('throws when database is closed', async () => {
      const instance = await GrafeoDB.create();
      await instance.close();
      await expect(instance.createProjection('x')).rejects.toThrow('Database is closed');
      await expect(instance.dropProjection('x')).rejects.toThrow('Database is closed');
      await expect(instance.listProjections()).rejects.toThrow('Database is closed');
    });
  });

  describe('schema()', () => {
    it('returns typed schema info', async () => {
      await db.execute("INSERT (:Person {name: 'Alice'})");
      const schema = await db.schema();
      expect(schema).toHaveProperty('mode');
      expect(schema).toHaveProperty('labels');
      expect(schema).toHaveProperty('edge_types');
      expect(schema).toHaveProperty('property_keys');
      expect(Array.isArray(schema.labels)).toBe(true);
      expect(schema.labels[0]).toHaveProperty('name');
      expect(schema.labels[0]).toHaveProperty('count');
      expect(schema.labels[0]).toHaveProperty('properties');
    });
  });

  describe('schema() of an INSERT with an edge property', () => {
    it('lists the edge with its properties and endpoints, and its keys among the property keys', async () => {
      await db.execute("INSERT (:Person {name: 'Alix'})-[:KNOWS {since: 2020}]->(:Person {name: 'Gus'})");
      expect(await db.schema()).toEqual({
        mode: 'lpg',
        labels: [{ name: 'Person', count: 2, properties: [{ name: 'name', types: ['STRING'] }] }],
        edge_types: [
          {
            name: 'KNOWS',
            count: 1,
            properties: [{ name: 'since', types: ['INT64'] }],
            endpoints: [{ source: 'Person', target: 'Person', count: 1 }],
          },
        ],
        property_keys: ['name', 'since'],
      });
    });

    it('leaves out what was deleted', async () => {
      await db.execute("INSERT (:Person {name: 'Alix'})-[:KNOWS {since: 2020}]->(:Person {name: 'Gus'})");
      await db.detachDeleteNode(0);
      expect(await db.schema()).toEqual({
        mode: 'lpg',
        labels: [{ name: 'Person', count: 1, properties: [{ name: 'name', types: ['STRING'] }] }],
        edge_types: [],
        property_keys: ['name'],
      });
    });
  });

  describe('schema context', () => {
    it('setSchema/currentSchema/resetSchema round-trips', async () => {
      expect(await db.currentSchema()).toBeUndefined();

      await db.setSchema('my_schema');
      expect(await db.currentSchema()).toBe('my_schema');

      await db.resetSchema();
      expect(await db.currentSchema()).toBeUndefined();
    });

    it('throws when database is closed', async () => {
      const instance = await GrafeoDB.create();
      await instance.close();
      await expect(instance.setSchema('x')).rejects.toThrow('Database is closed');
      await expect(instance.resetSchema()).rejects.toThrow('Database is closed');
      await expect(instance.currentSchema()).rejects.toThrow('Database is closed');
    });
  });

  describe('compact()', () => {
    it('returns the engine report', async () => {
      await expect(db.compact()).resolves.toEqual({
        checkpointed: false,
        versions_collected: 0,
        rows_compressed: 0,
        duration_ms: 0,
      });
    });

    it('triggers persistence when persisted', async () => {
      const pdb = await GrafeoDB.create({ persist: 'compact-test' });
      await expect(pdb.compact()).resolves.toMatchObject({ checkpointed: false });
      await pdb.close();
    });

    it('throws when database is closed', async () => {
      const instance = await GrafeoDB.create();
      await instance.close();
      await expect(instance.compact()).rejects.toThrow('Database is closed');
    });

    // Grafeo 0.6.0-beta.1 panics in compact() (it reads the system clock, which
    // wasm32 lacks) and the panic leaves the Database unusable.
    it('refuses on an engine whose compact() panics, and the database stays usable', async () => {
      const { Database } = await import('./__mocks__/wasm');
      const versionSpy = vi.spyOn(Database, 'version').mockReturnValue('0.6.0-beta.1');
      const instance = await GrafeoDB.create();
      const wasm = (instance as unknown as { wasm: { compact: () => unknown } }).wasm;
      const compactSpy = vi.spyOn(wasm, 'compact');
      try {
        await expect(instance.compact()).rejects.toThrow(
          'compact() is not available with Grafeo 0.6.0-beta.1',
        );
        expect(compactSpy).not.toHaveBeenCalled();
        await instance.execute("INSERT (:Person {name: 'Alix'})");
        expect(await instance.nodeCount()).toBe(1);
      } finally {
        versionSpy.mockRestore();
        await instance.close();
      }
    });
  });

  describe('executeRaw() with params', () => {
    it('dispatches to executeRawWithParams', async () => {
      const wasm = (db as unknown as { wasm: Record<string, (...a: unknown[]) => unknown> }).wasm;
      const spy = vi.spyOn(wasm, 'executeRawWithParams');
      await db.executeRaw('MATCH (p:Person) RETURN p.name', { params: { name: 'Alix' } });
      expect(spy).toHaveBeenCalledWith('MATCH (p:Person) RETURN p.name', { name: 'Alix' });
    });

    it('dispatches to executeRawWithLanguageAndParams', async () => {
      const wasm = (db as unknown as { wasm: Record<string, (...a: unknown[]) => unknown> }).wasm;
      const spy = vi.spyOn(wasm, 'executeRawWithLanguageAndParams');
      await db.executeRaw('MATCH (p:Person) RETURN p.name', {
        language: 'cypher',
        params: { name: 'Alix' },
      });
      expect(spy).toHaveBeenCalledWith('MATCH (p:Person) RETURN p.name', 'cypher', { name: 'Alix' });
    });

    it('treats gql with params as plain GQL', async () => {
      const wasm = (db as unknown as { wasm: Record<string, (...a: unknown[]) => unknown> }).wasm;
      const spy = vi.spyOn(wasm, 'executeRawWithParams');
      await db.executeRaw('MATCH (n) RETURN n', { language: 'gql', params: { x: 1 } });
      expect(spy).toHaveBeenCalledWith('MATCH (n) RETURN n', { x: 1 });
    });
  });

  describe('text index options and search filters', () => {
    it('passes text index options and search filters to the engine', async () => {
      const wasm = (db as unknown as { wasm: Record<string, (...a: unknown[]) => unknown> }).wasm;
      const create = vi.spyOn(wasm, 'createTextIndex');
      const text = vi.spyOn(wasm, 'textSearch');
      const hybrid = vi.spyOn(wasm, 'hybridSearch');

      await db.createTextIndex('Doc', 'body', { tokenizer: 'cjk_bigram', k1: 1.5 });
      await db.textSearch('Doc', 'body', 'graph', 5, { filters: { city: 'Berlin' } });
      await db.hybridSearch('Doc', 'body', 'emb', 'graph', 5, { filters: { rank: { $gt: 19 } } });

      expect(create).toHaveBeenCalledWith('Doc', 'body', { tokenizer: 'cjk_bigram', k1: 1.5 });
      expect(text).toHaveBeenCalledWith('Doc', 'body', 'graph', 5, { filters: { city: 'Berlin' } });
      expect(hybrid).toHaveBeenCalledWith('Doc', 'body', 'emb', 'graph', 5, {
        filters: { rank: { $gt: 19 } },
      });
    });
  });

  describe('query languages', () => {
    it.each(['graphql-rdf', 'sql-pgq'] as const)('accepts %s', async (language) => {
      const wasm = (db as unknown as { wasm: Record<string, (...a: unknown[]) => unknown> }).wasm;
      const spy = vi.spyOn(wasm, 'executeWithLanguage');
      await db.execute('MATCH (n) RETURN n', { language });
      expect(spy).toHaveBeenCalledWith('MATCH (n) RETURN n', language);
    });
  });

  describe('clearPlanCache()', () => {
    it('does not throw', async () => {
      await expect(db.clearPlanCache()).resolves.toBeUndefined();
    });

    it('throws when database is closed', async () => {
      const instance = await GrafeoDB.create();
      await instance.close();
      await expect(instance.clearPlanCache()).rejects.toThrow('Database is closed');
    });
  });

  describe('memoryUsage()', () => {
    it('returns a memory breakdown object', async () => {
      const usage = await db.memoryUsage();
      expect(usage).toHaveProperty('total_bytes');
      expect(usage).toHaveProperty('store');
      expect(usage).toHaveProperty('indexes');
    });
  });

  describe('info()', () => {
    it('returns database information with mode, version, and features', async () => {
      const dbInfo = await db.info();
      expect(dbInfo.mode).toBe('Lpg');
      expect(typeof dbInfo.version).toBe('string');
      expect(Array.isArray(dbInfo.features)).toBe(true);
      expect(dbInfo.features).toContain('gql');
    });

    it('reflects current node and edge counts', async () => {
      await db.execute("INSERT (:Person {name: 'Alice'})");
      const dbInfo = await db.info();
      expect(dbInfo.node_count).toBe(1);
      expect(dbInfo.edge_count).toBe(0);
    });

    it('throws when database is closed', async () => {
      const instance = await GrafeoDB.create();
      await instance.close();
      await expect(instance.info()).rejects.toThrow('Database is closed');
    });
  });

  describe('importRows()', () => {
    it('imports nodes from row objects', async () => {
      const count = await db.importRows(
        [{ name: 'Alice', age: 30 }, { name: 'Bob', age: 25 }],
        { mode: 'nodes', label: 'Person' },
      );
      expect(count).toBe(2);
    });

    it('imports edges from row objects', async () => {
      const count = await db.importRows(
        [{ source: 0, target: 1, since: 2020 }],
        { mode: 'edges', edgeType: 'KNOWS' },
      );
      expect(count).toBe(1);
    });

    // 0.5.44: direct writes are checked like INSERT, so the engine throws on a
    // row that breaks a constraint, naming the row.
    it('rejects with the engine error and stays usable', async () => {
      const wasm = (db as unknown as { wasm: { importRows: (...args: unknown[]) => number } }).wasm;
      vi.spyOn(wasm, 'importRows').mockImplementationOnce(() => {
        throw new Error('rows[2]: GRAFEO-V001: Invalid value: UNIQUE constraint violation');
      });

      await expect(
        db.importRows([{ email: 'a' }, { email: 'b' }, { email: 'a' }], { mode: 'nodes', label: 'Person' }),
      ).rejects.toThrow(/rows\[2\].*UNIQUE constraint violation/);

      expect(db.isOpen).toBe(true);
      await db.execute("INSERT (:Person {name: 'Alice'})");
      expect(await db.nodeCount()).toBe(1);
    });
  });

  describe('importLpg()', () => {
    it('bulk-imports nodes and edges', async () => {
      const result = await db.importLpg({
        nodes: [
          { labels: ['Person'], properties: { name: 'Alice', age: 30 } },
          { labels: ['Person'], properties: { name: 'Bob', age: 25 } },
        ],
        edges: [
          { source: 0, target: 1, type: 'KNOWS', properties: { since: 2020 } },
        ],
      });

      expect(result).toEqual({ nodes: 2, edges: 1 });
      expect(await db.nodeCount()).toBe(2);
      expect(await db.edgeCount()).toBe(1);
    });

    it('imports nodes without properties', async () => {
      const result = await db.importLpg({
        nodes: [{ labels: ['Tag'] }],
        edges: [],
      });

      expect(result).toEqual({ nodes: 1, edges: 0 });
      expect(await db.nodeCount()).toBe(1);
    });

    it('rejects an out-of-bounds edge index with the engine error', async () => {
      await expect(
        db.importLpg({
          nodes: [{ labels: ['Person'] }],
          edges: [{ source: 0, target: 5, type: 'KNOWS' }],
        }),
      ).rejects.toThrow('edges[0].target index 5 out of bounds (0..1)');

      expect(db.isOpen).toBe(true);
    });
  });

  describe('importRdf()', () => {
    it('bulk-imports RDF triples', async () => {
      const result = await db.importRdf({
        triples: [
          {
            subject: 'http://example.org/Alice',
            predicate: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type',
            object: 'http://example.org/Person',
          },
          {
            subject: 'http://example.org/Alice',
            predicate: 'http://example.org/name',
            object: { value: 'Alice' },
          },
        ],
      });

      expect(result).toEqual({ triples: 2 });
    });

    it('throws when rdf feature missing', async () => {
      const instance = await GrafeoDB.create();
      const wasm = (instance as unknown as { wasm: Record<string, unknown> }).wasm;
      Object.defineProperty(wasm, 'importRdf', { value: undefined, configurable: true });

      await expect(
        instance.importRdf({ triples: [] }),
      ).rejects.toThrow("importRdf() requires @grafeo-db/wasm built with the 'rdf' feature");

      await instance.close();
    });
  });

  describe('batch writes and upserts (0.6)', () => {
    it('batchCreateNodesWithProps returns the node IDs in row order', async () => {
      expect(await db.batchCreateNodesWithProps('Person', [{ name: 'Alix' }, { name: 'Gus' }])).toEqual([0, 1]);
      expect(await db.nodeCount()).toBe(2);
    });

    it('batchCreateEdges returns the edge IDs and refuses a missing node', async () => {
      await db.batchCreateNodesWithProps(['Person'], [{ name: 'Alix' }, { name: 'Gus' }]);
      expect(await db.batchCreateEdges([{ src: 0, dst: 1, type: 'KNOWS', properties: { since: 2020 } }])).toEqual([0]);
      await expect(db.batchCreateEdges([{ src: 0, dst: 9, type: 'KNOWS' }])).rejects.toThrow(/Node not found: 9/);
      expect(await db.edgeCount()).toBe(1);
    });

    it('batch writes throw while a transaction is open', async () => {
      await db.beginTransaction();
      await expect(db.batchCreateNodesWithProps('Person', [{}])).rejects.toThrow(/commits on its own/);
      await expect(db.batchCreateEdges([])).rejects.toThrow(/commits on its own/);
      await db.rollbackTransaction();
    });

    it('upsertNodes returns its summary', async () => {
      await db.upsertNodes('File', [{ path: 'a.rs', size: 1 }], { key: 'path' });
      expect(
        await db.upsertNodes('File', [{ path: 'a.rs', size: 3 }, { path: 'b.rs' }, { size: 0 }], { key: 'path' }),
      ).toEqual({ created: 1, updated: 1, skipped: 1, skippedRows: [2] });
    });

    it('upsertEdges passes the rows and options on', async () => {
      const wasm = (db as unknown as { wasm: { upsertEdges: (...a: unknown[]) => unknown } }).wasm;
      const spy = vi.spyOn(wasm, 'upsertEdges');
      const options = { key: 'id', endpointKey: 'path', endpointLabels: ['File'] };
      await db.upsertEdges('IMPORTS', [{ id: 'e1', src: 'a.rs', dst: 'b.rs' }], options);
      expect(spy).toHaveBeenCalledWith('IMPORTS', [{ id: 'e1', src: 'a.rs', dst: 'b.rs' }], options);
    });

    it.each(['batchCreateNodesWithProps', 'batchCreateEdges', 'upsertNodes', 'upsertEdges'] as const)(
      '%s throws when the direct-api feature is missing',
      async (method) => {
        const instance = await GrafeoDB.create();
        const wasm = (instance as unknown as { wasm: Record<string, unknown> }).wasm;
        Object.defineProperty(wasm, method, { value: undefined, configurable: true });
        const call = instance[method] as (...args: unknown[]) => Promise<unknown>;
        await expect(call.call(instance, 'X', [])).rejects.toThrow(
          `${method}() requires @grafeo-db/wasm built with the 'direct-api' feature`,
        );
        await instance.close();
      },
    );
  });

  describe('getNodeEdges() (0.6)', () => {
    it('lists [neighborId, edgeId] pairs by direction and type', async () => {
      await db.batchCreateNodesWithProps('Person', [{ name: 'Alix' }, { name: 'Gus' }]);
      await db.batchCreateEdges([
        { src: 0, dst: 1, type: 'KNOWS' },
        { src: 1, dst: 0, type: 'LIKES' },
      ]);
      expect(await db.getNodeEdges(0)).toEqual([[1, 0]]);
      expect(await db.getNodeEdges(0, { direction: 'both' })).toEqual([[1, 0], [1, 1]]);
      expect(await db.getNodeEdges(0, { direction: 'in', edgeTypes: ['LIKES'] })).toEqual([[1, 1]]);
      expect(await db.getNodeEdges(42)).toEqual([]);
    });
  });

  describe('detachDeleteNode() (0.6.1)', () => {
    it('deletes the node with its edges and says whether it was there', async () => {
      await db.batchCreateNodesWithProps('Person', [{ name: 'Alix' }, { name: 'Gus' }]);
      await db.batchCreateEdges([{ src: 0, dst: 1, type: 'KNOWS' }]);
      expect(await db.detachDeleteNode(0)).toBe(true);
      expect(await db.nodeCount()).toBe(1);
      expect(await db.edgeCount()).toBe(0);
      expect(await db.detachDeleteNode(42)).toBe(false);
    });

    it('runs in the open transaction', async () => {
      await db.execute("INSERT (:Person {name: 'Alix'})");
      await db.beginTransaction();
      expect(await db.detachDeleteNode(0)).toBe(true);
      await db.rollbackTransaction();
      expect(await db.nodeCount()).toBe(1);
    });

    it('keeps the IDs of the other nodes and edges, and never reuses the deleted one', async () => {
      await db.batchCreateNodesWithProps('Person', [{ name: 'Alix' }, { name: 'Gus' }, { name: 'Vincent' }]);
      await db.batchCreateEdges([
        { src: 0, dst: 1, type: 'KNOWS' },
        { src: 1, dst: 2, type: 'KNOWS' },
      ]);
      expect(await db.detachDeleteNode(0)).toBe(true);
      expect(await db.detachDeleteNode(0)).toBe(false);
      expect(await db.getNodeEdges(1)).toEqual([[2, 1]]);
      expect(await db.batchCreateNodesWithProps('Person', [{ name: 'Jules' }])).toEqual([3]);
      await expect(db.batchCreateEdges([{ src: 0, dst: 1, type: 'KNOWS' }])).rejects.toThrow('Node not found: 0');
      expect(await db.nodeCount()).toBe(3);
      expect(await db.edgeCount()).toBe(1);
    });

    it('stays deleted through a snapshot', async () => {
      await db.batchCreateNodesWithProps('Person', [{ name: 'Alix' }, { name: 'Gus' }]);
      await db.detachDeleteNode(0);
      await db.import(await db.export());
      expect(await db.nodeCount()).toBe(1);
      expect(await db.detachDeleteNode(0)).toBe(false);
      expect(await db.detachDeleteNode(1)).toBe(true);
    });

    it('refuses what is no node ID', async () => {
      await expect(db.detachDeleteNode(-1)).rejects.toThrow('-1 is not a node ID');
      await expect(db.detachDeleteNode(1.5)).rejects.toThrow('1.5 is not a node ID');
    });
  });

  describe('batchVectorSearch() (0.6)', () => {
    it('returns one result list per query', async () => {
      const results = await db.batchVectorSearch('Doc', 'emb', [new Float32Array([1, 0]), [0, 1]], 3);
      expect(results).toHaveLength(2);
    });

    it('throws when the vector-index feature is missing', async () => {
      const instance = await GrafeoDB.create();
      const wasm = (instance as unknown as { wasm: Record<string, unknown> }).wasm;
      Object.defineProperty(wasm, 'batchVectorSearch', { value: undefined, configurable: true });
      await expect(instance.batchVectorSearch('Doc', 'emb', [[1, 0]], 3)).rejects.toThrow(
        "batchVectorSearch() requires @grafeo-db/wasm built with the 'vector-index' feature",
      );
      await instance.close();
    });
  });

  describe('changesSince()', () => {
    it('throws not-implemented error', async () => {
      await expect(db.changesSince(0)).rejects.toThrow('not yet implemented');
    });
  });

  describe('storageStats()', () => {
    it('returns stats for non-persistent db', async () => {
      const stats = await db.storageStats();
      expect(stats).toEqual({ bytesUsed: 0, quota: 0 });
    });
  });

  describe('transactions', () => {
    it('beginTransaction/commitTransaction round-trip', async () => {
      expect(await db.isTransactionActive()).toBe(false);
      await db.beginTransaction();
      expect(await db.isTransactionActive()).toBe(true);
      await db.commitTransaction();
      expect(await db.isTransactionActive()).toBe(false);
    });

    it('rollbackTransaction reverts writes made during the transaction', async () => {
      await db.execute("INSERT (:Person {name: 'Alice'})");
      expect(await db.nodeCount()).toBe(1);

      await db.beginTransaction();
      await db.execute("INSERT (:Person {name: 'Bob'})");
      expect(await db.nodeCount()).toBe(2);
      await db.rollbackTransaction();

      expect(await db.nodeCount()).toBe(1);
      expect(await db.isTransactionActive()).toBe(false);
    });

    it('commitTransaction makes writes durable', async () => {
      await db.beginTransaction();
      await db.execute("INSERT (:Person {name: 'Alice'})");
      await db.commitTransaction();

      expect(await db.nodeCount()).toBe(1);
      expect(await db.isTransactionActive()).toBe(false);
    });

    it('beginTransaction throws when one is already active', async () => {
      await db.beginTransaction();
      await expect(db.beginTransaction()).rejects.toThrow(/already active/i);
      await db.rollbackTransaction();
    });

    it('commitTransaction/rollbackTransaction throw when none is active', async () => {
      await expect(db.commitTransaction()).rejects.toThrow(/no active transaction/i);
      await expect(db.rollbackTransaction()).rejects.toThrow(/no active transaction/i);
    });

    it('all transaction methods throw when database is closed', async () => {
      const instance = await GrafeoDB.create();
      await instance.close();
      await expect(instance.beginTransaction()).rejects.toThrow('Database is closed');
      await expect(instance.commitTransaction()).rejects.toThrow('Database is closed');
      await expect(instance.rollbackTransaction()).rejects.toThrow('Database is closed');
      await expect(instance.isTransactionActive()).rejects.toThrow('Database is closed');
    });
  });

  describe('signed snapshots', () => {
    const key = new Uint8Array([
      0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08,
      0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x0e, 0x0f, 0x10,
    ]);

    it('signedExport returns a Uint8Array prefixed with GSN1', async () => {
      await db.execute("INSERT (:Person {name: 'Alice'})");
      const signed = await db.signedExport(key);
      expect(signed).toBeInstanceOf(Uint8Array);
      expect(new TextDecoder().decode(signed.slice(0, 4))).toBe('GSN1');
    });

    it('signedExport + signedImport round-trips database state', async () => {
      await db.execute("INSERT (:Person {name: 'Alice', age: 30})");
      const signed = await db.signedExport(key);

      const db2 = await GrafeoDB.create();
      await db2.signedImport(signed, key);
      const results = await db2.execute('MATCH (p:Person) RETURN p.name');
      expect(results).toHaveLength(1);
      expect(results[0]['p.name']).toBe('Alice');
      await db2.close();
    });

    it('signedImport rejects payload signed with a different key', async () => {
      await db.execute("INSERT (:Person {name: 'Alice'})");
      const signed = await db.signedExport(key);

      const wrongKey = new Uint8Array(key);
      wrongKey[0] ^= 0xff;

      const db2 = await GrafeoDB.create();
      await expect(db2.signedImport(signed, wrongKey)).rejects.toThrow();
      await db2.close();
    });

    it('signedImport rejects an unsigned snapshot', async () => {
      await db.execute("INSERT (:Person {name: 'Alice'})");
      const unsigned = await db.export();
      const db2 = await GrafeoDB.create();
      await expect(db2.signedImport(unsigned.data, key)).rejects.toThrow();
      await db2.close();
    });

    it('signedExport throws when database is closed', async () => {
      const instance = await GrafeoDB.create();
      await instance.close();
      await expect(instance.signedExport(key)).rejects.toThrow('Database is closed');
    });

    it('signedImport throws when database is closed', async () => {
      const instance = await GrafeoDB.create();
      await instance.close();
      await expect(instance.signedImport(new Uint8Array([0]), key)).rejects.toThrow('Database is closed');
    });
  });

  describe('transaction persistence deferral', () => {
    interface PersistenceShape {
      scheduleSave: (...args: unknown[]) => void;
      cancel: () => void;
    }

    function getPersistence(instance: GrafeoDBInstance): PersistenceShape {
      return (instance as unknown as { persistence: PersistenceShape }).persistence;
    }

    it('execute() inside a tx does not call scheduleSave', async () => {
      const pdb = await GrafeoDB.create({ persist: 'tx-defer-execute' });
      try {
        const persistence = getPersistence(pdb);
        await pdb.beginTransaction();
        const saveSpy = vi.spyOn(persistence, 'scheduleSave');
        await pdb.execute("INSERT (:Person {name: 'Alice'})");
        expect(saveSpy).not.toHaveBeenCalled();
        await pdb.rollbackTransaction();
        saveSpy.mockRestore();
      } finally {
        await pdb.close();
        const { PersistenceManager } = await import('./persistence');
        await new PersistenceManager('tx-defer-execute').clear();
      }
    });

    it('beginTransaction() calls cancel on the persistence manager', async () => {
      const pdb = await GrafeoDB.create({ persist: 'tx-defer-cancel' });
      try {
        const persistence = getPersistence(pdb);
        const cancelSpy = vi.spyOn(persistence, 'cancel');
        // Pre-tx execute schedules a pending save
        await pdb.execute("INSERT (:Person {name: 'Alice'})");
        await pdb.beginTransaction();
        expect(cancelSpy).toHaveBeenCalled();
        await pdb.rollbackTransaction();
        cancelSpy.mockRestore();
      } finally {
        await pdb.close();
        const { PersistenceManager } = await import('./persistence');
        await new PersistenceManager('tx-defer-cancel').clear();
      }
    });

    it('commitTransaction() calls scheduleSave', async () => {
      const pdb = await GrafeoDB.create({ persist: 'tx-defer-commit' });
      try {
        const persistence = getPersistence(pdb);
        await pdb.beginTransaction();
        const saveSpy = vi.spyOn(persistence, 'scheduleSave');
        await pdb.commitTransaction();
        expect(saveSpy).toHaveBeenCalled();
        saveSpy.mockRestore();
      } finally {
        await pdb.close();
        const { PersistenceManager } = await import('./persistence');
        await new PersistenceManager('tx-defer-commit').clear();
      }
    });

    // Grafeo 0.6.1: a commit that fails ends the transaction. beginTransaction()
    // cancelled any pending save of the writes before it, so they need a new one.
    it('a failed commit schedules a save of the writes before the transaction', async () => {
      const pdb = await GrafeoDB.create({ persist: 'tx-failed-commit' });
      try {
        const persistence = getPersistence(pdb);
        await pdb.execute("INSERT (:Person {name: 'Alix'})");
        await pdb.beginTransaction();
        const wasm = (pdb as unknown as { wasm: { commitTransaction(): void; rollbackTransaction(): void } }).wasm;
        vi.spyOn(wasm, 'commitTransaction').mockImplementationOnce(() => {
          wasm.rollbackTransaction();
          throw new Error('write conflict');
        });
        const saveSpy = vi.spyOn(persistence, 'scheduleSave');
        await expect(pdb.commitTransaction()).rejects.toThrow('write conflict');
        expect(await pdb.isTransactionActive()).toBe(false);
        expect(saveSpy).toHaveBeenCalledTimes(1);
        saveSpy.mockRestore();
      } finally {
        await pdb.close();
        const { PersistenceManager } = await import('./persistence');
        await new PersistenceManager('tx-failed-commit').clear();
      }
    });

    it('a commit that fails and leaves the transaction open schedules no save', async () => {
      const pdb = await GrafeoDB.create({ persist: 'tx-failed-commit-open' });
      try {
        const persistence = getPersistence(pdb);
        await pdb.beginTransaction();
        const wasm = (pdb as unknown as { wasm: { commitTransaction(): void } }).wasm;
        vi.spyOn(wasm, 'commitTransaction').mockImplementationOnce(() => {
          throw new Error('refused');
        });
        const saveSpy = vi.spyOn(persistence, 'scheduleSave');
        await expect(pdb.commitTransaction()).rejects.toThrow('refused');
        expect(await pdb.isTransactionActive()).toBe(true);
        expect(saveSpy).not.toHaveBeenCalled();
        saveSpy.mockRestore();
      } finally {
        await pdb.close();
        const { PersistenceManager } = await import('./persistence');
        await new PersistenceManager('tx-failed-commit-open').clear();
      }
    });

    it('rollbackTransaction() calls scheduleSave (post-rollback state must land on disk)', async () => {
      const pdb = await GrafeoDB.create({ persist: 'tx-defer-rollback' });
      try {
        const persistence = getPersistence(pdb);
        await pdb.beginTransaction();
        const saveSpy = vi.spyOn(persistence, 'scheduleSave');
        await pdb.rollbackTransaction();
        expect(saveSpy).toHaveBeenCalled();
        saveSpy.mockRestore();
      } finally {
        await pdb.close();
        const { PersistenceManager } = await import('./persistence');
        await new PersistenceManager('tx-defer-rollback').clear();
      }
    });

    it('after commit, subsequent execute() resumes calling scheduleSave normally', async () => {
      const pdb = await GrafeoDB.create({ persist: 'tx-defer-resume' });
      try {
        await pdb.beginTransaction();
        await pdb.commitTransaction();
        const persistence = getPersistence(pdb);
        const saveSpy = vi.spyOn(persistence, 'scheduleSave');
        await pdb.execute("INSERT (:Person {name: 'Alice'})");
        expect(saveSpy).toHaveBeenCalled();
        saveSpy.mockRestore();
      } finally {
        await pdb.close();
        const { PersistenceManager } = await import('./persistence');
        await new PersistenceManager('tx-defer-resume').clear();
      }
    });

    it('execute() schedules save after import() during a tx (no stale flag leak)', async () => {
      const pdb = await GrafeoDB.create({ persist: 'tx-stale-flag-import' });
      try {
        const persistence = getPersistence(pdb);
        await pdb.execute("INSERT (:Person {name: 'Alice'})");
        const snapshot = await pdb.export();
        await pdb.beginTransaction();
        await pdb.import(snapshot);
        const saveSpy = vi.spyOn(persistence, 'scheduleSave');
        await pdb.execute("INSERT (:Person {name: 'Bob'})");
        expect(saveSpy).toHaveBeenCalled();
        saveSpy.mockRestore();
      } finally {
        await pdb.close();
        const { PersistenceManager } = await import('./persistence');
        await new PersistenceManager('tx-stale-flag-import').clear();
      }
    });

    it('execute() schedules save after signedImport() during a tx', async () => {
      const pdb = await GrafeoDB.create({ persist: 'tx-stale-flag-signed' });
      try {
        const persistence = getPersistence(pdb);
        const key = new Uint8Array([1, 2, 3, 4]);
        await pdb.execute("INSERT (:Person {name: 'Alice'})");
        const signed = await pdb.signedExport(key);
        await pdb.beginTransaction();
        await pdb.signedImport(signed, key);
        const saveSpy = vi.spyOn(persistence, 'scheduleSave');
        await pdb.execute("INSERT (:Person {name: 'Bob'})");
        expect(saveSpy).toHaveBeenCalled();
        saveSpy.mockRestore();
      } finally {
        await pdb.close();
        const { PersistenceManager } = await import('./persistence');
        await new PersistenceManager('tx-stale-flag-signed').clear();
      }
    });

    it('execute() schedules save after clear() during a tx', async () => {
      const pdb = await GrafeoDB.create({ persist: 'tx-stale-flag-clear' });
      try {
        const persistence = getPersistence(pdb);
        await pdb.execute("INSERT (:Person {name: 'Alice'})");
        await pdb.beginTransaction();
        await pdb.clear();
        const saveSpy = vi.spyOn(persistence, 'scheduleSave');
        await pdb.execute("INSERT (:Person {name: 'Bob'})");
        expect(saveSpy).toHaveBeenCalled();
        saveSpy.mockRestore();
      } finally {
        await pdb.close();
        const { PersistenceManager } = await import('./persistence');
        await new PersistenceManager('tx-stale-flag-clear').clear();
      }
    });
  });

  describe('persistence scheduling (every write path that saves)', () => {
    const key = new Uint8Array(16).fill(7);

    // `setup` runs before the spy is attached, so only `write` is measured.
    // Every query schedules a save, reads included: detecting mutations from
    // query text proved unreliable (MATCH ... DELETE / SET were missed).
    // clear() deletes the stored snapshot instead (see 'clear()').
    const writes: Array<{
      name: string;
      setup?: (d: GrafeoDBInstance) => Promise<unknown>;
      write: (d: GrafeoDBInstance) => Promise<unknown>;
    }> = [
      { name: 'execute (INSERT)', write: (d) => d.execute("INSERT (:Person {name: 'Alix'})") },
      {
        name: 'execute (MATCH ... DELETE)',
        setup: (d) => d.execute("INSERT (:Temp {name: 'del'})"),
        write: (d) => d.execute('MATCH (n:Temp) DELETE n'),
      },
      {
        name: 'execute (MATCH ... SET)',
        setup: (d) => d.execute("INSERT (:Temp {name: 'upd', age: 1})"),
        write: (d) => d.execute('MATCH (n:Temp) SET n.age = 2'),
      },
      { name: 'execute (read-only, by design)', write: (d) => d.execute('MATCH (n) RETURN n') },
      { name: 'executeRaw', write: (d) => d.executeRaw("INSERT (:Person {name: 'Alix'})") },
      { name: 'import', write: async (d) => d.import(await d.export()) },
      { name: 'createTextIndex', write: (d) => d.createTextIndex('Person', 'name') },
      { name: 'dropTextIndex', write: (d) => d.dropTextIndex('Person', 'name') },
      { name: 'rebuildTextIndex', write: (d) => d.rebuildTextIndex('Person', 'name') },
      { name: 'createVectorIndex', write: (d) => d.createVectorIndex('Doc', 'embedding') },
      { name: 'dropVectorIndex', write: (d) => d.dropVectorIndex('Doc', 'embedding') },
      { name: 'rebuildVectorIndex', write: (d) => d.rebuildVectorIndex('Doc', 'embedding') },
      { name: 'createProjection', write: (d) => d.createProjection('social', ['Person']) },
      {
        name: 'dropProjection',
        setup: (d) => d.createProjection('social', ['Person']),
        write: (d) => d.dropProjection('social'),
      },
      { name: 'compact', write: (d) => d.compact() },
      {
        name: 'importRows',
        write: (d) => d.importRows([{ name: 'Alix' }], { mode: 'nodes', label: 'Person' }),
      },
      {
        name: 'importLpg',
        write: (d) => d.importLpg({ nodes: [{ labels: ['Person'] }], edges: [] }),
      },
      {
        name: 'importRdf',
        write: (d) =>
          d.importRdf({ triples: [{ subject: 'http://ex/a', predicate: 'http://ex/p', object: 'http://ex/b' }] }),
      },
      { name: 'batchCreateNodesWithProps', write: (d) => d.batchCreateNodesWithProps('Person', [{ name: 'Alix' }]) },
      {
        name: 'batchCreateEdges',
        setup: (d) => d.batchCreateNodesWithProps('Person', [{}, {}]),
        write: (d) => d.batchCreateEdges([{ src: 0, dst: 1, type: 'KNOWS' }]),
      },
      {
        name: 'detachDeleteNode',
        setup: (d) => d.execute("INSERT (:Person {name: 'Alix'})"),
        write: (d) => d.detachDeleteNode(0),
      },
      { name: 'upsertNodes', write: (d) => d.upsertNodes('Person', [{ id: 'a' }]) },
      { name: 'upsertEdges', write: (d) => d.upsertEdges('KNOWS', [{ id: 'e', src: 'a', dst: 'b' }]) },
      {
        name: 'commitTransaction',
        setup: async (d) => {
          await d.beginTransaction();
          await d.execute("INSERT (:Person {name: 'Alix'})");
        },
        write: (d) => d.commitTransaction(),
      },
      {
        name: 'rollbackTransaction',
        setup: async (d) => {
          await d.beginTransaction();
          await d.execute("INSERT (:Person {name: 'Alix'})");
        },
        write: (d) => d.rollbackTransaction(),
      },
      { name: 'signedImport', write: async (d) => d.signedImport(await d.signedExport(key), key) },
    ];

    it.each(writes)('$name schedules a save', async ({ name, setup, write }) => {
      const persistKey = `persist-save-${name}`;
      const pdb = await GrafeoDB.create({ persist: persistKey });
      try {
        await setup?.(pdb);
        const persistence = (pdb as unknown as { persistence: { scheduleSave: () => void } }).persistence;
        const saveSpy = vi.spyOn(persistence, 'scheduleSave');
        await write(pdb);
        expect(saveSpy).toHaveBeenCalledTimes(1);
        saveSpy.mockRestore();
      } finally {
        await pdb.close();
        const { PersistenceManager } = await import('./persistence');
        await new PersistenceManager(persistKey).clear();
      }
    });
  });
});

// Worker-mode tests for proxy delegation branches
describe('GrafeoDB (worker mode)', () => {
  interface MockWorkerInstance {
    postMessage: ReturnType<typeof vi.fn>;
    terminate: ReturnType<typeof vi.fn>;
    onmessage: ((event: MessageEvent) => void) | null;
    onerror: ((event: ErrorEvent) => void) | null;
  }

  let mockWorker: MockWorkerInstance;

  beforeEach(() => {
    vi.stubGlobal(
      'Worker',
      vi.fn(function () {
        mockWorker = {
          postMessage: vi.fn(),
          terminate: vi.fn(),
          onmessage: null,
          onerror: null,
        };
        return mockWorker;
      }),
    );
  });

  function respondToLast(result?: unknown, error?: string): void {
    const calls = mockWorker.postMessage.mock.calls;
    const lastMsg = calls[calls.length - 1][0] as { id: number };
    const response = { id: lastMsg.id, result, error };
    mockWorker.onmessage?.({ data: response } as MessageEvent);
  }

  async function createWorkerDb(): Promise<Awaited<ReturnType<typeof GrafeoDB.create>>> {
    const initPromise = GrafeoDB.create({ worker: true });
    respondToLast(true);
    return initPromise;
  }

  it('delegates createTextIndex through proxy', async () => {
    const wdb = await createWorkerDb();
    const promise = wdb.createTextIndex('Person', 'name');
    respondToLast(undefined);
    await promise;

    const lastCall = mockWorker.postMessage.mock.calls.at(-1)![0];
    expect(lastCall.method).toBe('createTextIndex');

    const closePromise = wdb.close();
    respondToLast(undefined);
    await closePromise;
  });

  it('delegates dropTextIndex through proxy', async () => {
    const wdb = await createWorkerDb();
    const promise = wdb.dropTextIndex('Person', 'name');
    respondToLast(true);
    const result = await promise;
    expect(result).toBe(true);

    const closePromise = wdb.close();
    respondToLast(undefined);
    await closePromise;
  });

  it('delegates rebuildTextIndex through proxy', async () => {
    const wdb = await createWorkerDb();
    const promise = wdb.rebuildTextIndex('Person', 'name');
    respondToLast(undefined);
    await promise;

    const closePromise = wdb.close();
    respondToLast(undefined);
    await closePromise;
  });

  it('delegates textSearch through proxy', async () => {
    const wdb = await createWorkerDb();
    const mockResults = [{ id: 1, score: 0.9 }];
    const promise = wdb.textSearch('Person', 'name', 'Alice', 5);
    respondToLast(mockResults);
    const result = await promise;
    expect(result).toEqual(mockResults);

    const closePromise = wdb.close();
    respondToLast(undefined);
    await closePromise;
  });

  it('delegates createVectorIndex through proxy', async () => {
    const wdb = await createWorkerDb();
    const promise = wdb.createVectorIndex('Doc', 'embedding', { dimensions: 384 });
    respondToLast(undefined);
    await promise;

    const lastCall = mockWorker.postMessage.mock.calls.at(-1)![0];
    expect(lastCall.method).toBe('createVectorIndex');

    const closePromise = wdb.close();
    respondToLast(undefined);
    await closePromise;
  });

  it('delegates vectorSearch through proxy', async () => {
    const wdb = await createWorkerDb();
    const mockResults = [{ id: 1, distance: 0.12 }];
    const promise = wdb.vectorSearch('Doc', 'embedding', new Float32Array([1, 0]), 5);
    respondToLast(mockResults);
    const result = await promise;
    expect(result).toEqual(mockResults);

    const closePromise = wdb.close();
    respondToLast(undefined);
    await closePromise;
  });

  it('delegates memoryUsage through proxy', async () => {
    const wdb = await createWorkerDb();
    const mockUsage = { total_bytes: 1024, store: { total_bytes: 512 } };
    const promise = wdb.memoryUsage();
    respondToLast(mockUsage);
    const result = await promise;
    expect(result).toEqual(mockUsage);

    const closePromise = wdb.close();
    respondToLast(undefined);
    await closePromise;
  });

  it('delegates info through proxy', async () => {
    const wdb = await createWorkerDb();
    const mockInfo = { mode: 'Lpg', node_count: 5, edge_count: 3, version: '0.5.31', features: ['gql'] };
    const promise = wdb.info();
    respondToLast(mockInfo);
    const result = await promise;
    expect(result).toEqual(mockInfo);

    const lastCall = mockWorker.postMessage.mock.calls.at(-1)![0];
    expect(lastCall.method).toBe('info');

    const closePromise = wdb.close();
    respondToLast(undefined);
    await closePromise;
  });

  it('delegates importRows through proxy', async () => {
    const wdb = await createWorkerDb();
    const promise = wdb.importRows([{ name: 'Alice' }], { mode: 'nodes', label: 'Person' });
    respondToLast(1);
    const result = await promise;
    expect(result).toBe(1);

    const lastCall = mockWorker.postMessage.mock.calls.at(-1)![0];
    expect(lastCall.method).toBe('importRows');

    const closePromise = wdb.close();
    respondToLast(undefined);
    await closePromise;
  });

  it('delegates importLpg through proxy', async () => {
    const wdb = await createWorkerDb();
    const mockResult = { nodes: 2, edges: 1 };
    const promise = wdb.importLpg({
      nodes: [
        { labels: ['Person'], properties: { name: 'Alice' } },
        { labels: ['Person'], properties: { name: 'Bob' } },
      ],
      edges: [{ source: 0, target: 1, type: 'KNOWS' }],
    });
    respondToLast(mockResult);
    const result = await promise;
    expect(result).toEqual(mockResult);

    const lastCall = mockWorker.postMessage.mock.calls.at(-1)![0];
    expect(lastCall.method).toBe('importLpg');

    const closePromise = wdb.close();
    respondToLast(undefined);
    await closePromise;
  });

  it('delegates importRdf through proxy', async () => {
    const wdb = await createWorkerDb();
    const mockResult = { triples: 3 };
    const promise = wdb.importRdf({
      triples: [
        {
          subject: 'http://example.org/Alice',
          predicate: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type',
          object: 'http://example.org/Person',
        },
      ],
    });
    respondToLast(mockResult);
    const result = await promise;
    expect(result).toEqual(mockResult);

    const lastCall = mockWorker.postMessage.mock.calls.at(-1)![0];
    expect(lastCall.method).toBe('importRdf');

    const closePromise = wdb.close();
    respondToLast(undefined);
    await closePromise;
  });

  it('delegates setSchema through proxy', async () => {
    const wdb = await createWorkerDb();
    const promise = wdb.setSchema('my_schema');
    respondToLast(undefined);
    await promise;

    const lastCall = mockWorker.postMessage.mock.calls.at(-1)![0];
    expect(lastCall.method).toBe('setSchema');
    expect(lastCall.args).toEqual(['my_schema']);

    const closePromise = wdb.close();
    respondToLast(undefined);
    await closePromise;
  });

  it('delegates resetSchema through proxy', async () => {
    const wdb = await createWorkerDb();
    const promise = wdb.resetSchema();
    respondToLast(undefined);
    await promise;

    const lastCall = mockWorker.postMessage.mock.calls.at(-1)![0];
    expect(lastCall.method).toBe('resetSchema');

    const closePromise = wdb.close();
    respondToLast(undefined);
    await closePromise;
  });

  it('delegates currentSchema through proxy', async () => {
    const wdb = await createWorkerDb();
    const promise = wdb.currentSchema();
    respondToLast('my_schema');
    const result = await promise;
    expect(result).toBe('my_schema');

    const closePromise = wdb.close();
    respondToLast(undefined);
    await closePromise;
  });

  it('delegates clearPlanCache through proxy', async () => {
    const wdb = await createWorkerDb();
    const promise = wdb.clearPlanCache();
    respondToLast(undefined);
    await promise;

    const lastCall = mockWorker.postMessage.mock.calls.at(-1)![0];
    expect(lastCall.method).toBe('clearPlanCache');

    const closePromise = wdb.close();
    respondToLast(undefined);
    await closePromise;
  });

  it('delegates compact through proxy', async () => {
    const wdb = await createWorkerDb();
    const promise = wdb.compact();
    respondToLast(undefined);
    await promise;

    const lastCall = mockWorker.postMessage.mock.calls.at(-1)![0];
    expect(lastCall.method).toBe('compact');

    const closePromise = wdb.close();
    respondToLast(undefined);
    await closePromise;
  });

  it('delegates createProjection through proxy', async () => {
    const wdb = await createWorkerDb();
    const promise = wdb.createProjection('social', ['Person'], ['KNOWS']);
    respondToLast(true);
    const result = await promise;
    expect(result).toBe(true);

    const lastCall = mockWorker.postMessage.mock.calls.at(-1)![0];
    expect(lastCall.method).toBe('createProjection');
    expect(lastCall.args).toEqual(['social', ['Person'], ['KNOWS']]);

    const closePromise = wdb.close();
    respondToLast(undefined);
    await closePromise;
  });

  it('delegates dropProjection through proxy', async () => {
    const wdb = await createWorkerDb();
    const promise = wdb.dropProjection('social');
    respondToLast(true);
    const result = await promise;
    expect(result).toBe(true);

    const lastCall = mockWorker.postMessage.mock.calls.at(-1)![0];
    expect(lastCall.method).toBe('dropProjection');

    const closePromise = wdb.close();
    respondToLast(undefined);
    await closePromise;
  });

  it('delegates listProjections through proxy', async () => {
    const wdb = await createWorkerDb();
    const promise = wdb.listProjections();
    respondToLast(['social', 'docs']);
    const result = await promise;
    expect(result).toEqual(['social', 'docs']);

    const lastCall = mockWorker.postMessage.mock.calls.at(-1)![0];
    expect(lastCall.method).toBe('listProjections');

    const closePromise = wdb.close();
    respondToLast(undefined);
    await closePromise;
  });

  it('delegates beginTransaction through proxy', async () => {
    const wdb = await createWorkerDb();
    const promise = wdb.beginTransaction();
    respondToLast(undefined);
    await promise;

    const lastCall = mockWorker.postMessage.mock.calls.at(-1)![0];
    expect(lastCall.method).toBe('beginTransaction');

    const closePromise = wdb.close();
    respondToLast(undefined);
    await closePromise;
  });

  it('delegates commitTransaction through proxy', async () => {
    const wdb = await createWorkerDb();
    const promise = wdb.commitTransaction();
    respondToLast(undefined);
    await promise;

    const lastCall = mockWorker.postMessage.mock.calls.at(-1)![0];
    expect(lastCall.method).toBe('commitTransaction');

    const closePromise = wdb.close();
    respondToLast(undefined);
    await closePromise;
  });

  it('delegates rollbackTransaction through proxy', async () => {
    const wdb = await createWorkerDb();
    const promise = wdb.rollbackTransaction();
    respondToLast(undefined);
    await promise;

    const lastCall = mockWorker.postMessage.mock.calls.at(-1)![0];
    expect(lastCall.method).toBe('rollbackTransaction');

    const closePromise = wdb.close();
    respondToLast(undefined);
    await closePromise;
  });

  it('delegates isTransactionActive through proxy', async () => {
    const wdb = await createWorkerDb();
    const promise = wdb.isTransactionActive();
    respondToLast(true);
    const result = await promise;
    expect(result).toBe(true);

    const lastCall = mockWorker.postMessage.mock.calls.at(-1)![0];
    expect(lastCall.method).toBe('isTransactionActive');

    const closePromise = wdb.close();
    respondToLast(undefined);
    await closePromise;
  });

  it('delegates signedExport through proxy', async () => {
    const wdb = await createWorkerDb();
    const key = new Uint8Array([1, 2, 3, 4]);
    const mockSigned = new Uint8Array([0x47, 0x53, 0x4e, 0x31, 0x00]);
    const promise = wdb.signedExport(key);
    respondToLast(mockSigned);
    const result = await promise;
    expect(result).toEqual(mockSigned);

    const lastCall = mockWorker.postMessage.mock.calls.at(-1)![0];
    expect(lastCall.method).toBe('signedExport');
    expect(lastCall.args[0]).toEqual(key);

    const closePromise = wdb.close();
    respondToLast(undefined);
    await closePromise;
  });

  it('delegates signedImport through proxy', async () => {
    const wdb = await createWorkerDb();
    const key = new Uint8Array([1, 2, 3, 4]);
    const signed = new Uint8Array([0x47, 0x53, 0x4e, 0x31, 0x00]);
    const promise = wdb.signedImport(signed, key);
    respondToLast(undefined);
    await promise;

    const lastCall = mockWorker.postMessage.mock.calls.at(-1)![0];
    expect(lastCall.method).toBe('signedImport');
    expect(lastCall.args[0]).toEqual(signed);
    expect(lastCall.args[1]).toEqual(key);

    const closePromise = wdb.close();
    respondToLast(undefined);
    await closePromise;
  });

  it('delegates hybridSearch through proxy', async () => {
    const wdb = await createWorkerDb();
    const mockResults = [{ id: 2, score: 0.8 }];
    const promise = wdb.hybridSearch('Person', 'name', 'vec', 'Alice', 5);
    respondToLast(mockResults);
    const result = await promise;
    expect(result).toEqual(mockResults);

    const closePromise = wdb.close();
    respondToLast(undefined);
    await closePromise;
  });

  // Each method must reach the worker under its own name, with its arguments,
  // and hand back what the worker answers.
  const snapshot = { version: 1, data: new Uint8Array([4]), timestamp: 1 };
  const queryVector = new Float32Array([1, 0]);
  const delegations: Array<{
    method: string;
    call: (d: GrafeoDBInstance) => Promise<unknown>;
    args: unknown[];
    result?: unknown;
  }> = [
    { method: 'version', call: (d) => d.getVersion(), args: [], result: '0.5.44' },
    {
      method: 'execute',
      call: (d) => d.execute('MATCH (n) RETURN n', { language: 'cypher' }),
      args: ['MATCH (n) RETURN n', { language: 'cypher' }],
      result: [{ n: 1 }],
    },
    {
      method: 'executeRaw',
      call: (d) => d.executeRaw('MATCH (n) RETURN n'),
      args: ['MATCH (n) RETURN n', undefined],
      result: { columns: ['n'], rows: [[1]] },
    },
    { method: 'nodeCount', call: (d) => d.nodeCount(), args: [], result: 3 },
    { method: 'edgeCount', call: (d) => d.edgeCount(), args: [], result: 2 },
    { method: 'schema', call: (d) => d.schema(), args: [], result: { lpg: { labels: ['Person'] } } },
    { method: 'storageStats', call: (d) => d.storageStats(), args: [], result: { bytesUsed: 10, quota: 100 } },
    { method: 'export', call: (d) => d.export(), args: [], result: snapshot },
    { method: 'import', call: (d) => d.import(snapshot), args: [snapshot] },
    { method: 'clear', call: (d) => d.clear(), args: [] },
    {
      method: 'dropVectorIndex',
      call: (d) => d.dropVectorIndex('Doc', 'embedding'),
      args: ['Doc', 'embedding'],
      result: true,
    },
    {
      method: 'rebuildVectorIndex',
      call: (d) => d.rebuildVectorIndex('Doc', 'embedding'),
      args: ['Doc', 'embedding'],
    },
    {
      method: 'mmrSearch',
      call: (d) => d.mmrSearch('Doc', 'embedding', queryVector, 3),
      args: ['Doc', 'embedding', queryVector, 3, undefined],
      result: [{ id: 1, distance: 0.1 }],
    },
    {
      method: 'batchVectorSearch',
      call: (d) => d.batchVectorSearch('Doc', 'embedding', [queryVector], 3, { ef: 50 }),
      args: ['Doc', 'embedding', [queryVector], 3, { ef: 50 }],
      result: [[{ id: 1, distance: 0.1 }]],
    },
    {
      method: 'getNodeEdges',
      call: (d) => d.getNodeEdges(0, { direction: 'both' }),
      args: [0, { direction: 'both' }],
      result: [[1, 0]],
    },
    { method: 'detachDeleteNode', call: (d) => d.detachDeleteNode(3), args: [3], result: true },
    {
      method: 'batchCreateNodesWithProps',
      call: (d) => d.batchCreateNodesWithProps(['Person'], [{ name: 'Alix' }]),
      args: [['Person'], [{ name: 'Alix' }]],
      result: [0],
    },
    {
      method: 'batchCreateEdges',
      call: (d) => d.batchCreateEdges([{ src: 0, dst: 1, type: 'KNOWS' }]),
      args: [[{ src: 0, dst: 1, type: 'KNOWS' }]],
      result: [0],
    },
    {
      method: 'upsertNodes',
      call: (d) => d.upsertNodes('File', [{ path: 'a' }], { key: 'path' }),
      args: ['File', [{ path: 'a' }], { key: 'path' }],
      result: { created: 1, updated: 0, skipped: 0, skippedRows: [] },
    },
    {
      method: 'upsertEdges',
      call: (d) => d.upsertEdges('IMPORTS', [{ id: 'e' }], { endpointKey: 'path' }),
      args: ['IMPORTS', [{ id: 'e' }], { endpointKey: 'path' }],
      result: { created: 0, updated: 0, skipped: 1, skippedRows: [0] },
    },
  ];

  it.each(delegations)('delegates $method through proxy', async ({ method, call, args, result }) => {
    const wdb = await createWorkerDb();
    const promise = call(wdb);
    respondToLast(result);
    expect(await promise).toEqual(result);

    const lastCall = mockWorker.postMessage.mock.calls.at(-1)![0];
    expect(lastCall.method).toBe(method);
    expect(lastCall.args).toEqual(args);

    const closePromise = wdb.close();
    respondToLast(undefined);
    await closePromise;
  });

  it('rejects with the error the worker reports', async () => {
    const wdb = await createWorkerDb();
    const promise = wdb.importRows([{ email: 'a' }], { mode: 'nodes', label: 'Person' });
    respondToLast(undefined, 'rows[0]: GRAFEO-V001: Invalid value: UNIQUE constraint violation');
    await expect(promise).rejects.toThrow(/rows\[0\].*UNIQUE constraint violation/);

    const closePromise = wdb.close();
    respondToLast(undefined);
    await closePromise;
  });
});
