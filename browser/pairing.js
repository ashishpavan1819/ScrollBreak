// Store a non-exportable Web Crypto key in the extension's own IndexedDB.
const pairingStore = (() => {
  const database = new Promise((resolve,reject) => {
    const open = indexedDB.open('scrollbreak-pairing',1);
    open.onupgradeneeded = () => open.result.createObjectStore('pairing');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  async function record(value) {
    const db = await database;
    return new Promise((resolve,reject) => {
      const tx=db.transaction('pairing',value?'readwrite':'readonly');
      const store=tx.objectStore('pairing');
      const op=value ? store.put(value,'current') : store.get('current');
      tx.oncomplete=()=>resolve(op.result);
      tx.onabort=()=>reject(tx.error);
    });
  }
  async function save(endpoint,key) {
    await record({endpoint,key:await ScrollBreakWire.cipher(key)});
    await chrome.storage.local.remove(['endpoint','key']);
  }
  async function load() {
    const saved=await record();
    if (saved) return saved;
    const legacy=await chrome.storage.local.get(['endpoint','key']);
    if (!legacy.endpoint || !legacy.key) return {};
    await save(legacy.endpoint,legacy.key);
    return record();
  }
  return {load,save};
})();
