// 把 dist/ 打成宝塔上传用 zip：条目相对 dist 根、统一正斜杠。
// 刻意不用 PowerShell Compress-Archive——PS5.1 写出的条目用反斜杠，
// Linux unzip 会解出带 '\' 的怪文件名。零依赖，store 不压缩（dist 仅 1.5MB）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const distPath = path.join(root, 'dist');
const releasesDir = path.join(root, 'releases');

function timestamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

function crc32(buf) {
  let crc = -1;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ -1) >>> 0;
}

function createZipEntry(filePath, relativePath) {
  const content = fs.readFileSync(filePath);
  const crc = crc32(content);
  const fileNameBytes = Buffer.from(relativePath, 'utf-8');

  const localFileHeader = Buffer.alloc(30 + fileNameBytes.length);
  localFileHeader.writeUInt32LE(0x04034b50, 0);
  localFileHeader.writeUInt16LE(20, 4);
  localFileHeader.writeUInt16LE(0, 6);
  localFileHeader.writeUInt16LE(0, 8);
  localFileHeader.writeUInt16LE(0, 10);
  localFileHeader.writeUInt16LE(0, 12);
  localFileHeader.writeUInt32LE(crc, 14);
  localFileHeader.writeUInt32LE(content.length, 18);
  localFileHeader.writeUInt32LE(content.length, 22);
  localFileHeader.writeUInt16LE(fileNameBytes.length, 26);
  localFileHeader.writeUInt16LE(0, 28);
  fileNameBytes.copy(localFileHeader, 30);

  return {
    localFileHeader,
    content,
    centralDirectory: {
      versionMadeBy: 0x0317,
      versionNeeded: 20,
      flags: 0,
      compression: 0,
      modTime: 0,
      modDate: 0,
      crc,
      compressedSize: content.length,
      uncompressedSize: content.length,
      fileName: relativePath,
    },
  };
}

// cdRecord 是 addFiles 时扁平化的中央目录字段（含 fileName/offset）
function createCentralDirectoryEntry(cdRecord, offset) {
  const fileNameBytes = Buffer.from(cdRecord.fileName, 'utf-8');
  const cdEntry = Buffer.alloc(46 + fileNameBytes.length);

  cdEntry.writeUInt32LE(0x02014b50, 0);
  cdEntry.writeUInt16LE(cdRecord.versionMadeBy, 4);
  cdEntry.writeUInt16LE(cdRecord.versionNeeded, 6);
  cdEntry.writeUInt16LE(cdRecord.flags, 8);
  cdEntry.writeUInt16LE(cdRecord.compression, 10);
  cdEntry.writeUInt16LE(cdRecord.modTime, 12);
  cdEntry.writeUInt16LE(cdRecord.modDate, 14);
  cdEntry.writeUInt32LE(cdRecord.crc, 16);
  cdEntry.writeUInt32LE(cdRecord.compressedSize, 20);
  cdEntry.writeUInt32LE(cdRecord.uncompressedSize, 24);
  cdEntry.writeUInt16LE(fileNameBytes.length, 28);
  cdEntry.writeUInt16LE(0, 30);
  cdEntry.writeUInt16LE(0, 32);
  cdEntry.writeUInt16LE(0, 34);
  cdEntry.writeUInt16LE(0, 36);
  cdEntry.writeUInt32LE(0, 38);
  cdEntry.writeUInt32LE(offset, 42);
  fileNameBytes.copy(cdEntry, 46);

  return cdEntry;
}

function createEndOfCentralDirectory(entries, cdOffset, cdSize) {
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdSize, 12);
  eocd.writeUInt32LE(cdOffset, 16);
  eocd.writeUInt16LE(0, 20);
  return eocd;
}

function pack() {
  if (!fs.existsSync(distPath) || !fs.existsSync(path.join(distPath, 'index.html'))) {
    console.error('❌ dist 不存在或缺少 index.html，请先执行 npm run assemble');
    process.exit(1);
  }

  fs.mkdirSync(releasesDir, { recursive: true });
  const zipPath = path.join(releasesDir, `gswdb-${timestamp()}.zip`);

  const zipBuffer = [];
  const cdEntries = [];
  const entryNames = [];
  let offset = 0;

  function addFiles(dir, prefix) {
    for (const file of fs.readdirSync(dir).sort()) {
      const fullPath = path.join(dir, file);
      // 关键：zip 条目永远用正斜杠，宝塔 Linux 解压才能得到正确目录
      const relativePath = prefix ? `${prefix}/${file}` : file;
      if (fs.statSync(fullPath).isDirectory()) {
        addFiles(fullPath, relativePath);
      } else {
        const entry = createZipEntry(fullPath, relativePath);
        zipBuffer.push(entry.localFileHeader);
        zipBuffer.push(entry.content);
        cdEntries.push({ ...entry.centralDirectory, offset });
        entryNames.push(relativePath);
        offset += entry.localFileHeader.length + entry.content.length;
      }
    }
  }

  addFiles(distPath, '');

  const cdOffset = offset;
  for (const cdEntry of cdEntries) {
    const cdBuf = createCentralDirectoryEntry(cdEntry, cdEntry.offset);
    zipBuffer.push(cdBuf);
    offset += cdBuf.length;
  }
  zipBuffer.push(createEndOfCentralDirectory(cdEntries, cdOffset, offset - cdOffset));

  fs.writeFileSync(zipPath, Buffer.concat(zipBuffer));
  const sizeKB = (fs.statSync(zipPath).size / 1024).toFixed(1);
  if (!entryNames.includes('index.html')) {
    console.error('❌ zip 内缺少根 index.html，解压层级可能错误，中止');
    process.exit(1);
  }
  console.log(`✅ 已生成 ${path.relative(root, zipPath)}（${entryNames.length} 个文件，${sizeKB} KB）`);
  console.log('   条目均相对 dist 根（无 dist/ 前缀、无反斜杠），根 index.html 已核对');
}

pack();
