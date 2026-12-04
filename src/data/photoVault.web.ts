import type { PhotoVault } from './photoVault';

/**
 * Web build: the browser has no app documents directory, so a photo is kept as
 * a data URL inside the local database row. That makes it survive a page reload
 * like the native copy survives an app restart.
 */
export const photoVault: PhotoVault = {
  async save(sourceUri) {
    if (sourceUri.startsWith('data:')) return sourceUri;
    const blob = await (await fetch(sourceUri)).blob();
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  },
  async read(uri) {
    return (await fetch(uri)).arrayBuffer();
  },
  async remove() {
    // Nothing to delete: the data lives in the row that is being removed.
  },
};
