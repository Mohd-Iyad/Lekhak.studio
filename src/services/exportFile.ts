export interface ExportFileSystem {
  writeFile: (path: string, data: Uint8Array) => Promise<void>;
  readFile: (path: string) => Promise<Uint8Array>;
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/**
 * Writes the export and reads it back. Resolving means the bytes on disk are
 * exactly what was generated; any other outcome rejects with a usable message.
 */
export async function writeAndVerify(path: string, data: Uint8Array, fs: ExportFileSystem): Promise<void> {
  if (data.length === 0) throw new Error('The generated document was empty, so nothing was saved.');
  try {
    await fs.writeFile(path, data);
  } catch (error) {
    throw new Error(`The file could not be written to ${path}. ${String(error)}`);
  }
  let written: Uint8Array;
  try {
    written = await fs.readFile(path);
  } catch (error) {
    throw new Error(`The file was written but could not be checked at ${path}. ${String(error)}`);
  }
  if (!sameBytes(data, written)) {
    throw new Error(`The file at ${path} does not match the generated document. Please export again.`);
  }
}
