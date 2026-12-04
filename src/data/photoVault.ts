import { Directory, File, Paths } from 'expo-file-system';

/**
 * Durable photo storage on device.
 *
 * The camera and picker return files in a cache directory the OS may clear at any
 * time. Before a photo is referenced anywhere it is copied into the app's document
 * directory, which survives restarts and low-storage cleanup, so a queued upload
 * can never point at a file that has disappeared.
 */
export interface PhotoVault {
  save(sourceUri: string, photoId: string): Promise<string>;
  read(uri: string): Promise<ArrayBuffer>;
  remove(uri: string): Promise<void>;
}

const dir = () => new Directory(Paths.document, 'photos');

export const photoVault: PhotoVault = {
  async save(sourceUri, photoId) {
    const target = dir();
    if (!target.exists) target.create({ intermediates: true, idempotent: true });
    const destination = new File(target, `${photoId}.jpg`);
    if (!destination.exists) await new File(sourceUri).copy(destination);
    return destination.uri;
  },
  async read(uri) {
    const bytes = await new File(uri).bytes();
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  },
  async remove(uri) {
    const file = new File(uri);
    if (file.exists) file.delete();
  },
};
