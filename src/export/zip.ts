import { Zip, ZipPassThrough } from 'fflate'

/** Build a ZIP (stored, no recompression: images are already compressed). */
export async function makeZip(files: Array<{ name: string; blob: Blob }>, onProgress?: (done: number) => void): Promise<Blob> {
  const parts: BlobPart[] = []
  let failed: unknown = null
  const zip = new Zip((err, chunk) => {
    if (err) failed = err
    else parts.push(chunk as Uint8Array<ArrayBuffer>)
  })
  for (let i = 0; i < files.length; i++) {
    const entry = new ZipPassThrough(files[i].name)
    zip.add(entry)
    entry.push(new Uint8Array(await files[i].blob.arrayBuffer()), true)
    onProgress?.(i + 1)
    if (failed) throw failed
  }
  zip.end()
  if (failed) throw failed
  return new Blob(parts, { type: 'application/zip' })
}
