export const notebookKey = 'codementor-notebook';
const databaseName = 'codementor-browser-backups';

async function access(mode, operation) {
  const database = await new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('notebooks');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction('notebooks', mode);
      const request = operation(transaction.objectStore('notebooks'));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
      transaction.onerror = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
}

export const readBackup = id => access('readonly', store => store.get(id));
export const writeBackup = (id, data) => access('readwrite', store => store.put(data, id));
export const removeBackup = id => access('readwrite', store => store.delete(id));
