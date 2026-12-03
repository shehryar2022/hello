import type { FieldValue, Firestore } from 'firebase-admin/firestore';
import {
  getAdminDb,
  isServiceAccountConfigured,
  loadFirebasePublicConfig,
} from './firebaseAdmin.js';

export interface DbDocSnapshot {
  exists: boolean;
  data?: Record<string, unknown>;
}

export interface DbWriteOpts {
  merge?: boolean;
  serverTimestampFields?: string[];
  requireExists?: boolean;
  requireMissing?: boolean;
}

export interface DbQueryOpts {
  orderByField: string;
  direction: 'ASC' | 'DESC';
  limit: number;
}

export interface DbQueryRow {
  id: string;
  data: Record<string, unknown>;
}

export interface DbTx {
  get(docPath: string): Promise<DbDocSnapshot>;
  set(docPath: string, data: Record<string, unknown>, opts?: DbWriteOpts): void;
  update(docPath: string, fields: Record<string, unknown>, opts?: DbWriteOpts): void;
  delete(docPath: string): void;
}

export interface DbAdapter {
  getDoc(docPath: string): Promise<DbDocSnapshot>;
  setDoc(docPath: string, data: Record<string, unknown>, opts?: DbWriteOpts): Promise<void>;
  updateDoc(docPath: string, fields: Record<string, unknown>, opts?: DbWriteOpts): Promise<void>;
  deleteDoc(docPath: string): Promise<void>;
  queryCollection(colPath: string, opts: DbQueryOpts): Promise<DbQueryRow[]>;
  queryPublishedAiVideos?(limit?: number): Promise<DbQueryRow[]>;
  queryArrayContains?(colPath: string, field: string, value: string, limit?: number): Promise<DbQueryRow[]>;
  deleteCollectionDocs(colPath: string): Promise<void>;
  runTransaction<T>(fn: (tx: DbTx) => Promise<T>): Promise<T>;
}

export function isFirestorePermissionDenied(err: unknown): boolean {
  const typed = err as { code?: string | number; httpStatus?: number } | null;
  const code = typed?.code ?? '';
  const msg = err instanceof Error ? err.message : String(err || '');
  return (
    typed?.httpStatus === 403 ||
    code === 7 ||
    code === '7' ||
    code === 'PERMISSION_DENIED' ||
    code === 'permission-denied' ||
    /PERMISSION_DENIED|Missing or insufficient permissions/i.test(`${code} ${msg}`)
  );
}

// ==================== ADMIN SDK ADAPTER (WHEN SERVICE ACCOUNT PRESENT) ====================

let cachedFieldValue: typeof FieldValue | null = null;

async function getFieldValue(): Promise<typeof FieldValue> {
  if (cachedFieldValue) return cachedFieldValue;
  const mod = await import('firebase-admin/firestore');
  cachedFieldValue = mod.FieldValue;
  return cachedFieldValue;
}

function withAdminServerTimestamps(
  data: Record<string, unknown>,
  serverTimestampFields: string[] | undefined,
  fieldValue: typeof FieldValue | null,
): Record<string, unknown> {
  if (!serverTimestampFields || serverTimestampFields.length === 0 || !fieldValue) {
    return data;
  }
  const copy = { ...data };
  for (const field of serverTimestampFields) {
    copy[field] = fieldValue.serverTimestamp();
  }
  return copy;
}

export function createAdminDbAdapter(dbOrGetter: Firestore | (() => Promise<Firestore>)): DbAdapter {
  const resolveDb = async (): Promise<Firestore> =>
    typeof dbOrGetter === 'function' ? dbOrGetter() : dbOrGetter;

  return {
    async getDoc(docPath) {
      const db = await resolveDb();
      const snap = await db.doc(docPath).get();
      return {
        exists: snap.exists,
        data: snap.exists ? ((snap.data() || {}) as Record<string, unknown>) : undefined,
      };
    },
    async setDoc(docPath, data, opts) {
      const db = await resolveDb();
      const fv = opts?.serverTimestampFields?.length ? await getFieldValue() : null;
      const payload = withAdminServerTimestamps(data, opts?.serverTimestampFields, fv);
      await db.doc(docPath).set(payload, opts?.merge ? { merge: true } : {});
    },
    async updateDoc(docPath, fields, opts) {
      const db = await resolveDb();
      const fv = opts?.serverTimestampFields?.length ? await getFieldValue() : null;
      const payload = withAdminServerTimestamps(fields, opts?.serverTimestampFields, fv);
      await db.doc(docPath).update(payload);
    },
    async deleteDoc(docPath) {
      const db = await resolveDb();
      await db.doc(docPath).delete();
    },
    async queryCollection(colPath, opts) {
      const db = await resolveDb();
      const snap = await db
        .collection(colPath)
        .orderBy(opts.orderByField, opts.direction === 'DESC' ? 'desc' : 'asc')
        .limit(opts.limit)
        .get();
      return snap.docs.map((d) => ({
        id: d.id,
        data: (d.data() || {}) as Record<string, unknown>,
      }));
    },
    async queryPublishedAiVideos(limit = 50) {
      const db = await resolveDb();
      const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
      const snap = await db
        .collection('aiAdVideos')
        .where('published', '==', true)
        .where('validationStatus', '==', 'validated')
        .limit(safeLimit)
        .get();
      return snap.docs.map((d) => ({
        id: d.id,
        data: (d.data() || {}) as Record<string, unknown>,
      }));
    },
    async queryArrayContains(colPath, field, value, limit = 100) {
      const db = await resolveDb();
      const snap = await db
        .collection(colPath)
        .where(field, 'array-contains', value)
        .limit(limit)
        .get();
      return snap.docs.map((d) => ({
        id: d.id,
        data: (d.data() || {}) as Record<string, unknown>,
      }));
    },
    async deleteCollectionDocs(colPath) {
      const db = await resolveDb();
      const colRef = db.collection(colPath);
      while (true) {
        const snap = await colRef.limit(100).get();
        if (snap.empty) break;
        const batch = db.batch();
        for (const d of snap.docs) {
          batch.delete(d.ref);
        }
        await batch.commit();
      }
    },
    async runTransaction<T>(fn: (tx: DbTx) => Promise<T>): Promise<T> {
      const [db, fv] = await Promise.all([resolveDb(), getFieldValue()]);
      return db.runTransaction(async (adminTx) => {
        const wrapped: DbTx = {
          async get(docPath) {
            const snap = await adminTx.get(db.doc(docPath));
            return {
              exists: snap.exists,
              data: snap.exists ? ((snap.data() || {}) as Record<string, unknown>) : undefined,
            };
          },
          set(docPath, data, opts) {
            const payload = withAdminServerTimestamps(data, opts?.serverTimestampFields, fv);
            adminTx.set(db.doc(docPath), payload, opts?.merge ? { merge: true } : {});
          },
          update(docPath, fields, opts) {
            const payload = withAdminServerTimestamps(fields, opts?.serverTimestampFields, fv);
            adminTx.update(db.doc(docPath), payload);
          },
          delete(docPath) {
            adminTx.delete(db.doc(docPath));
          },
        };
        return fn(wrapped);
      });
    },
  };
}

// ==================== FIRESTORE REST API ADAPTER (ZERO-CONFIG WITH USER ID TOKEN) ====================

interface FirestoreRestValue {
  nullValue?: null;
  booleanValue?: boolean;
  integerValue?: string;
  doubleValue?: number;
  timestampValue?: string;
  stringValue?: string;
  arrayValue?: { values?: FirestoreRestValue[] };
  mapValue?: { fields?: Record<string, FirestoreRestValue> };
}

function toFirestoreValue(val: unknown): FirestoreRestValue {
  if (val === null || val === undefined) {
    return { nullValue: null };
  }
  if (typeof val === 'boolean') {
    return { booleanValue: val };
  }
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return { integerValue: '0' };
    if (Number.isInteger(val)) return { integerValue: String(val) };
    return { doubleValue: val };
  }
  if (typeof val === 'string') {
    return { stringValue: val };
  }
  if (val instanceof Date) {
    return { timestampValue: val.toISOString() };
  }
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((item) => toFirestoreValue(item)) } };
  }
  if (typeof val === 'object') {
    return { mapValue: { fields: encodeFirestoreFields(val as Record<string, unknown>) } };
  }
  return { stringValue: String(val) };
}

function encodeFirestoreFields(obj: Record<string, unknown>): Record<string, FirestoreRestValue> {
  const fields: Record<string, FirestoreRestValue> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    fields[k] = toFirestoreValue(v);
  }
  return fields;
}

function fromFirestoreValue(val: FirestoreRestValue | undefined): unknown {
  if (!val || 'nullValue' in val) return null;
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('stringValue' in val) return String(val.stringValue);
  if ('timestampValue' in val) return String(val.timestampValue);
  if ('arrayValue' in val) {
    return (val.arrayValue?.values || []).map((item) => fromFirestoreValue(item));
  }
  if ('mapValue' in val) {
    return decodeFirestoreFields(val.mapValue?.fields || {});
  }
  return null;
}

function decodeFirestoreFields(fields: Record<string, FirestoreRestValue> | undefined): Record<string, unknown> {
  if (!fields) return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    out[k] = fromFirestoreValue(v);
  }
  return out;
}

function expandDottedMap(dotted: Record<string, unknown>): Record<string, unknown> {
  const root: Record<string, unknown> = {};
  for (const [pathKey, val] of Object.entries(dotted)) {
    if (val === undefined) continue;
    const parts = pathKey.split('.');
    let cursor = root;
    for (let i = 0; i < parts.length - 1; i++) {
      const seg = parts[i];
      if (!cursor[seg] || typeof cursor[seg] !== 'object' || Array.isArray(cursor[seg])) {
        cursor[seg] = {};
      }
      cursor = cursor[seg] as Record<string, unknown>;
    }
    cursor[parts[parts.length - 1]] = val;
  }
  return root;
}

function makeRestError(code: string, message: string, httpStatus?: number): Error & { code: string; httpStatus?: number } {
  return Object.assign(new Error(message), { code, httpStatus });
}

async function parseFirestoreError(resp: Response, fallbackMsg: string): Promise<Error & { code: string; httpStatus?: number }> {
  const text = await resp.text().catch(() => '');
  let parsedStatus = '';
  let parsedMessage = fallbackMsg;
  try {
    const json = JSON.parse(text) as { error?: { status?: string; message?: string } };
    if (json?.error?.status) parsedStatus = json.error.status;
    if (json?.error?.message) parsedMessage = json.error.message;
  } catch {
    if (text) parsedMessage = text;
  }
  const code = parsedStatus || (resp.status === 403 ? 'PERMISSION_DENIED' : `HTTP_${resp.status}`);
  return makeRestError(code, parsedMessage, resp.status);
}

interface RestWritePayload {
  update?: {
    name: string;
    fields: Record<string, FirestoreRestValue>;
  };
  delete?: string;
  updateMask?: {
    fieldPaths: string[];
  };
  updateTransforms?: Array<{
    fieldPath: string;
    setToServerValue: 'REQUEST_TIME';
  }>;
  currentDocument?: {
    exists: boolean;
  };
}

function buildWriteOperation(params: {
  fullDocName: string;
  data: Record<string, unknown>;
  isUpdate: boolean;
  opts?: DbWriteOpts;
}): RestWritePayload {
  const { fullDocName, data, isUpdate, opts } = params;
  const transformSet = new Set(opts?.serverTimestampFields || []);
  const cleanData: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) {
    if (transformSet.has(k) || v === undefined) continue;
    cleanData[k] = v;
  }

  const expanded = isUpdate ? expandDottedMap(cleanData) : cleanData;
  const write: RestWritePayload = {
    update: {
      name: fullDocName,
      fields: encodeFirestoreFields(expanded),
    },
  };

  if (isUpdate || opts?.merge) {
    const maskKeys = Object.keys(cleanData);
    if (maskKeys.length > 0) {
      write.updateMask = { fieldPaths: maskKeys };
    } else if (transformSet.size > 0) {
      // Transform-only update needs empty updateMask in Firestore REST API
      write.updateMask = { fieldPaths: [] };
    }
  }

  if (transformSet.size > 0) {
    write.updateTransforms = Array.from(transformSet).map((fieldPath) => ({
      fieldPath,
      setToServerValue: 'REQUEST_TIME',
    }));
  }

  if (isUpdate || opts?.requireExists) {
    write.currentDocument = { exists: true };
  } else if (opts?.requireMissing) {
    write.currentDocument = { exists: false };
  }

  return write;
}

export function createRestDbAdapter(projectId: string, idToken: string): DbAdapter {
  const docRootName = `projects/${projectId}/databases/(default)/documents`;
  const baseUrl = `https://firestore.googleapis.com/v1/${docRootName}`;

  const authHeaders = (json = true): Record<string, string> => ({
    Authorization: `Bearer ${idToken}`,
    ...(json ? { 'Content-Type': 'application/json' } : {}),
  });

  const commitWrites = async (writes: RestWritePayload[], transaction?: string): Promise<void> => {
    const resp = await fetch(`${baseUrl}:commit`, {
      method: 'POST',
      headers: authHeaders(true),
      body: JSON.stringify({
        writes,
        ...(transaction ? { transaction } : {}),
      }),
    });
    if (!resp.ok) {
      throw await parseFirestoreError(resp, 'Firestore commit failed.');
    }
  };

  const getSingleDoc = async (docPath: string, transaction?: string): Promise<DbDocSnapshot> => {
    const cleanPath = docPath.replace(/^\/+/, '');
    const qs = transaction ? `?transaction=${encodeURIComponent(transaction)}` : '';
    const resp = await fetch(`${baseUrl}/${cleanPath}${qs}`, {
      method: 'GET',
      headers: authHeaders(false),
    });
    if (resp.status === 404) {
      return { exists: false };
    }
    if (!resp.ok) {
      throw await parseFirestoreError(resp, `Failed to read ${cleanPath}`);
    }
    const json = (await resp.json()) as { fields?: Record<string, FirestoreRestValue> };
    return {
      exists: true,
      data: decodeFirestoreFields(json.fields),
    };
  };

  return {
    async getDoc(docPath) {
      return getSingleDoc(docPath);
    },

    async setDoc(docPath, data, opts) {
      const cleanPath = docPath.replace(/^\/+/, '');
      const write = buildWriteOperation({
        fullDocName: `${docRootName}/${cleanPath}`,
        data,
        isUpdate: false,
        opts,
      });
      await commitWrites([write]);
    },

    async updateDoc(docPath, fields, opts) {
      const cleanPath = docPath.replace(/^\/+/, '');
      const write = buildWriteOperation({
        fullDocName: `${docRootName}/${cleanPath}`,
        data: fields,
        isUpdate: true,
        opts,
      });
      await commitWrites([write]);
    },

    async deleteDoc(docPath) {
      const cleanPath = docPath.replace(/^\/+/, '');
      const resp = await fetch(`${baseUrl}/${cleanPath}`, {
        method: 'DELETE',
        headers: authHeaders(false),
      });
      if (resp.status === 404) return;
      if (!resp.ok) {
        throw await parseFirestoreError(resp, `Failed to delete ${cleanPath}`);
      }
    },

    async queryCollection(colPath, opts) {
      const segments = colPath.replace(/^\/+/, '').split('/').filter(Boolean);
      const collectionId = segments[segments.length - 1];
      const parentPath = segments.slice(0, -1).join('/');
      const queryUrl = parentPath ? `${baseUrl}/${parentPath}:runQuery` : `${baseUrl}:runQuery`;

      const resp = await fetch(queryUrl, {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId }],
            orderBy: [
              {
                field: { fieldPath: opts.orderByField },
                direction: opts.direction === 'DESC' ? 'DESCENDING' : 'ASCENDING',
              },
            ],
            limit: opts.limit,
          },
        }),
      });
      if (!resp.ok) {
        throw await parseFirestoreError(resp, `Failed to query ${colPath}`);
      }
      const rows = (await resp.json()) as Array<{
        document?: { name?: string; fields?: Record<string, FirestoreRestValue> };
      }>;
      const out: DbQueryRow[] = [];
      for (const row of rows) {
        if (!row.document?.name) continue;
        const id = row.document.name.split('/').pop() || '';
        if (!id) continue;
        out.push({
          id,
          data: decodeFirestoreFields(row.document.fields),
        });
      }
      return out;
    },

    async queryPublishedAiVideos(limit = 50) {
      const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
      const resp = await fetch(`${baseUrl}:runQuery`, {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'aiAdVideos' }],
            where: {
              compositeFilter: {
                op: 'AND',
                filters: [
                  {
                    fieldFilter: {
                      field: { fieldPath: 'published' },
                      op: 'EQUAL',
                      value: { booleanValue: true },
                    },
                  },
                  {
                    fieldFilter: {
                      field: { fieldPath: 'validationStatus' },
                      op: 'EQUAL',
                      value: { stringValue: 'validated' },
                    },
                  },
                ],
              },
            },
            limit: safeLimit,
          },
        }),
      });
      if (!resp.ok) {
        throw await parseFirestoreError(resp, 'Failed to query aiAdVideos');
      }
      const rows = (await resp.json()) as Array<{
        document?: { name?: string; fields?: Record<string, FirestoreRestValue> };
      }>;
      const out: DbQueryRow[] = [];
      for (const row of rows) {
        if (!row.document?.name) continue;
        const id = row.document.name.split('/').pop() || '';
        if (!id) continue;
        out.push({
          id,
          data: decodeFirestoreFields(row.document.fields),
        });
      }
      return out;
    },

    async queryArrayContains(colPath, field, value, limit = 100) {
      const segments = colPath.replace(/^\/+/, '').split('/').filter(Boolean);
      const collectionId = segments[segments.length - 1];
      const parentPath = segments.slice(0, -1).join('/');
      const queryUrl = parentPath ? `${baseUrl}/${parentPath}:runQuery` : `${baseUrl}:runQuery`;

      const resp = await fetch(queryUrl, {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId }],
            where: {
              fieldFilter: {
                field: { fieldPath: field },
                op: 'ARRAY_CONTAINS',
                value: { stringValue: value },
              },
            },
            limit,
          },
        }),
      });
      if (!resp.ok) {
        throw await parseFirestoreError(resp, `Failed to query ${colPath}`);
      }
      const rows = (await resp.json()) as Array<{
        document?: { name?: string; fields?: Record<string, FirestoreRestValue> };
      }>;
      const out: DbQueryRow[] = [];
      for (const row of rows) {
        if (!row.document?.name) continue;
        const id = row.document.name.split('/').pop() || '';
        if (!id) continue;
        out.push({
          id,
          data: decodeFirestoreFields(row.document.fields),
        });
      }
      return out;
    },

    async deleteCollectionDocs(colPath) {
      const segments = colPath.replace(/^\/+/, '').split('/').filter(Boolean);
      const collectionId = segments[segments.length - 1];
      const parentPath = segments.slice(0, -1).join('/');
      const queryUrl = parentPath ? `${baseUrl}/${parentPath}:runQuery` : `${baseUrl}:runQuery`;

      while (true) {
        const resp = await fetch(queryUrl, {
          method: 'POST',
          headers: authHeaders(true),
          body: JSON.stringify({
            structuredQuery: {
              from: [{ collectionId }],
              limit: 100,
            },
          }),
        });
        if (!resp.ok) {
          throw await parseFirestoreError(resp, `Failed to list ${colPath}`);
        }
        const rows = (await resp.json()) as Array<{ document?: { name?: string } }>;
        const docNames = rows
          .map((r) => r.document?.name)
          .filter((name): name is string => Boolean(name));
        if (docNames.length === 0) break;
        await commitWrites(docNames.map((name) => ({ delete: name })));
        if (docNames.length < 100) break;
      }
    },

    async runTransaction<T>(fn: (tx: DbTx) => Promise<T>): Promise<T> {
      const maxAttempts = 3;
      let lastErr: unknown;

      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        const beginResp = await fetch(`${baseUrl}:beginTransaction`, {
          method: 'POST',
          headers: authHeaders(true),
          body: JSON.stringify({ options: { readWrite: {} } }),
        });
        if (!beginResp.ok) {
          throw await parseFirestoreError(beginResp, 'Unable to start Firestore transaction.');
        }
        const { transaction } = (await beginResp.json()) as { transaction: string };
        const writes: RestWritePayload[] = [];

        const tx: DbTx = {
          async get(docPath) {
            return getSingleDoc(docPath, transaction);
          },
          set(docPath, data, opts) {
            const cleanPath = docPath.replace(/^\/+/, '');
            writes.push(
              buildWriteOperation({
                fullDocName: `${docRootName}/${cleanPath}`,
                data,
                isUpdate: false,
                opts,
              }),
            );
          },
          update(docPath, fields, opts) {
            const cleanPath = docPath.replace(/^\/+/, '');
            writes.push(
              buildWriteOperation({
                fullDocName: `${docRootName}/${cleanPath}`,
                data: fields,
                isUpdate: true,
                opts,
              }),
            );
          },
          delete(docPath) {
            const cleanPath = docPath.replace(/^\/+/, '');
            writes.push({ delete: `${docRootName}/${cleanPath}` });
          },
        };

        try {
          const result = await fn(tx);
          if (writes.length > 0) {
            await commitWrites(writes, transaction);
          } else {
            await fetch(`${baseUrl}:rollback`, {
              method: 'POST',
              headers: authHeaders(true),
              body: JSON.stringify({ transaction }),
            }).catch(() => null);
          }
          return result;
        } catch (err) {
          await fetch(`${baseUrl}:rollback`, {
            method: 'POST',
            headers: authHeaders(true),
            body: JSON.stringify({ transaction }),
          }).catch(() => null);
          lastErr = err;
          const typed = err as { httpStatus?: number; code?: string };
          const retryable =
            typed?.httpStatus === 409 ||
            typed?.code === 'ABORTED';
          if (retryable && attempt < maxAttempts - 1) {
            await new Promise((r) => setTimeout(r, 60 * (attempt + 1)));
            continue;
          }
          throw err;
        }
      }

      throw lastErr;
    },
  };
}

export function getServerFirestoreAdapter(idToken: string): DbAdapter {
  if (isServiceAccountConfigured()) {
    return createAdminDbAdapter(getAdminDb);
  }
  const { projectId } = loadFirebasePublicConfig();
  return createRestDbAdapter(projectId, idToken);
}
