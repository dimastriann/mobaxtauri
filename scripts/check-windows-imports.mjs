// Verify a Windows PE binary's import table does not reference forbidden DLLs.
// Used by the release workflow: newer Rust toolchains bind WaitOnAddress and
// WakeByAddressAll (Rust std thread parking) to vertdll.dll, whose export
// crashes on some Windows 11 builds.
//
// Usage: node scripts/check-windows-imports.mjs <binary> [forbidden.dll ...]

import { readFileSync } from 'node:fs';

const [binaryPath, ...forbidden] = process.argv.slice(2);

if (!binaryPath) {
  console.error('usage: node scripts/check-windows-imports.mjs <binary> [forbidden.dll ...]');
  process.exit(2);
}

const forbiddenNames = forbidden.map((name) => name.toLowerCase());

function readImports(buffer) {
  if (buffer.length < 0x40 || buffer.toString('ascii', 0, 2) !== 'MZ') {
    throw new Error('not a PE file (missing MZ header)');
  }
  const peOffset = buffer.readUInt32LE(0x3c);
  if (buffer.toString('ascii', peOffset, peOffset + 4) !== 'PE\0\0') {
    throw new Error('not a PE file (missing PE signature)');
  }
  const coffOffset = peOffset + 4;
  const numberOfSections = buffer.readUInt16LE(coffOffset + 2);
  const sizeOfOptionalHeader = buffer.readUInt16LE(coffOffset + 16);
  const optionalOffset = coffOffset + 20;
  const magic = buffer.readUInt16LE(optionalOffset);
  const pe32Plus = magic === 0x20b;
  if (magic !== 0x10b && !pe32Plus) {
    throw new Error(`unknown PE optional header magic 0x${magic.toString(16)}`);
  }
  const dataDirectoryOffset = optionalOffset + (pe32Plus ? 112 : 96);
  const importTableRva = buffer.readUInt32LE(dataDirectoryOffset + 8);

  const sections = [];
  const sectionTableOffset = optionalOffset + sizeOfOptionalHeader;
  for (let index = 0; index < numberOfSections; index += 1) {
    const entry = sectionTableOffset + index * 40;
    const virtualAddress = buffer.readUInt32LE(entry + 12);
    const virtualSize = buffer.readUInt32LE(entry + 8);
    const rawPointer = buffer.readUInt32LE(entry + 20);
    const rawSize = buffer.readUInt32LE(entry + 16);
    sections.push({ virtualAddress, virtualSize, rawPointer, rawSize });
  }

  const rvaToOffset = (rva) => {
    for (const section of sections) {
      const span = Math.max(section.virtualSize, section.rawSize);
      if (rva >= section.virtualAddress && rva < section.virtualAddress + span) {
        return rva - section.virtualAddress + section.rawPointer;
      }
    }
    return null;
  };

  const readAscii = (offset) => {
    let end = offset;
    while (end < buffer.length && buffer[end] !== 0) end += 1;
    return buffer.toString('ascii', offset, end);
  };

  const dlls = [];
  if (importTableRva !== 0) {
    const importOffset = rvaToOffset(importTableRva);
    if (importOffset === null) throw new Error('import table RVA is outside the sections');
    for (let offset = importOffset; offset + 20 <= buffer.length; offset += 20) {
      const originalFirstThunk = buffer.readUInt32LE(offset);
      const nameRva = buffer.readUInt32LE(offset + 12);
      const firstThunk = buffer.readUInt32LE(offset + 16);
      if (originalFirstThunk === 0 && nameRva === 0 && firstThunk === 0) break;
      const nameOffset = rvaToOffset(nameRva);
      if (nameOffset === null) continue;
      dlls.push(readAscii(nameOffset));
    }
  }
  return dlls;
}

let imports;
try {
  imports = readImports(readFileSync(binaryPath));
} catch (error) {
  console.error(`Failed to inspect ${binaryPath}: ${error.message}`);
  process.exit(2);
}

console.log(`Inspected ${binaryPath}: ${imports.length} imported DLL(s)`);

const found = imports.filter((dll) => forbiddenNames.includes(dll.toLowerCase()));
if (found.length > 0) {
  console.error(`Forbidden imports found in ${binaryPath}: ${found.join(', ')}`);
  process.exit(1);
}

console.log('No forbidden imports found.');
