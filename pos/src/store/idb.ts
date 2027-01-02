const STORE = "catalog";

function withStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("medikal-pos", 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(STORE, mode);
      const request = run(tx.objectStore(STORE));
      tx.oncomplete = () => {
        db.close();
        resolve(request.result);
      };
      tx.onabort = () => {
        db.close();
        reject(tx.error);
      };
    };
  });
}

// IndexedDB and not localStorage: a large catalog exceeds the 5 MB limit there.
export const idbGet = <T>(key: string) =>
  withStore<T | undefined>("readonly", (store) => store.get(key));
export const idbPut = (key: string, value: unknown) =>
  withStore("readwrite", (store) => store.put(value, key));
export const idbDelete = (key: string) =>
  withStore("readwrite", (store) => store.delete(key));
