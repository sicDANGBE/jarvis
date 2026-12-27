/** Smallest valid asar archive: one empty file. */
export function asarArchive(): Buffer {
  const header = Buffer.from(JSON.stringify({ files: { "main.js": { size: 0, offset: "0" } } }));
  const padded = Buffer.alloc(Math.ceil(header.length / 4) * 4);
  header.copy(padded);
  const sizes = Buffer.alloc(16);
  [4, padded.length + 8, padded.length + 4, header.length].forEach((value, index) =>
    sizes.writeUInt32LE(value, index * 4),
  );
  return Buffer.concat([sizes, padded]);
}
