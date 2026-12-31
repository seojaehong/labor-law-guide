import JSZip from 'jszip';
import { validateDocArchive } from '../laws/doc-io';

const ENTRY_LIMIT = 2 * 1024 * 1024;
export const LEAVE_EXPANDED_LIMIT = 5 * 1024 * 1024;

async function limitedEntry(entry: JSZip.JSZipObject, limit: number): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const chunks: Uint8Array[] = []; let size = 0; let stopped = false;
    const stream = (entry as JSZip.JSZipObject & { internalStream(type: 'uint8array'): JSZip.JSZipStreamHelper<Uint8Array> }).internalStream('uint8array');
    stream.on('data', chunk => {
      if (stopped) return;
      size += chunk.byteLength;
      if (size > limit) { stopped = true; stream.pause(); reject(new Error('엑셀의 실제 압축 해제 크기가 제한을 초과했습니다. 파일을 나누어 주세요.')); return; }
      chunks.push(chunk);
    }).on('error', reject).on('end', () => {
      if (stopped) return;
      const bytes = new Uint8Array(size); let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
      resolve(bytes);
    }).resume();
  });
}

const columnNumber = (letters: string) => [...letters].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0);

/** ExcelJS receives only a canonical STORE archive of entries already bounded in actual bytes. */
export async function boundedLeaveArchive(data: ArrayBuffer | Uint8Array): Promise<ArrayBuffer> {
  validateDocArchive(data);
  const input = await JSZip.loadAsync(data);
  const output = new JSZip(); let total = 0; let cells = 0;
  for (const entry of Object.values(input.files)) {
    if (entry.dir) continue;
    const bytes = await limitedEntry(entry, Math.min(ENTRY_LIMIT, LEAVE_EXPANDED_LIMIT - total));
    total += bytes.byteLength;
    let plain: string | undefined;
    if (/^\/?xl\/worksheets\/[^/]+\.xml$/i.test(entry.name)) {
      const xml = new TextDecoder().decode(bytes);
      if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('지원하지 않는 엑셀 XML 선언입니다.');
      if ((xml.match(/<(?:\w+:)?row\b/g) ?? []).length > 5001) throw new Error('엑셀은 5,000명 이하로 나누어 주세요.');
      const rows = xml.match(/<(?:\w+:)?row\b[^>]*>[\s\S]*?<\/(?:\w+:)?row>/g) ?? [];
      cells += (xml.match(/<(?:\w+:)?c\b/g) ?? []).length;
      // 병합은 태그 하나로 넓은 칸을 만들 수 있어 넓이로 센다
      const merges = [...xml.matchAll(/<(?:\w+:)?mergeCell\b[^>]*?\sref\s*=\s*["']([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?["']/g)];
      if (merges.length > 1000 || merges.length !== (xml.match(/<(?:\w+:)?mergeCell\b/g) ?? []).length) throw new Error('병합한 칸이 너무 많거나 읽을 수 없습니다. 이름과 입사일만 새 파일에 옮겨 주세요.');
      for (const [, a, b, c = a, d = b] of merges) {
        cells += (Math.abs(columnNumber(c) - columnNumber(a)) + 1) * (Math.abs(Number(d) - Number(b)) + 1);
      }
      if (cells > 50000) throw new Error('엑셀은 전체 50,000셀 이하로 나누어 주세요.');
      for (const row of rows) {
        const count = (row.match(/<(?:\w+:)?c\b/g) ?? []).length;
        if (count > 100) throw new Error('엑셀은 행당 100셀 이하로 나누어 주세요.');
      }
      plain = xml.replace(/<((?:\w+:)?dataValidations)\b(?:[^>]*\/>|[\s\S]*?<\/\1\s*>)/g, '');
      if (/<(?:\w+:)?dataValidation\b/.test(plain)) throw new Error('엑셀의 입력 제한 규칙을 읽을 수 없습니다. 이름과 입사일만 새 파일에 옮겨 주세요.');
    }
    // 이름 관리자의 넓은 범위도 ExcelJS 가 칸마다 펼친다. 명단을 읽는 데는 쓰지 않는다
    if (/^\/?xl\/workbook\.xml$/i.test(entry.name)) {
      plain = new TextDecoder().decode(bytes).replace(/<((?:\w+:)?definedNames)\b(?:[^>]*\/>|[\s\S]*?<\/\1\s*>)/g, '');
      if (/<(?:\w+:)?definedName\b/.test(plain)) throw new Error('엑셀의 이름 정의를 읽을 수 없습니다. 이름과 입사일만 새 파일에 옮겨 주세요.');
    }
    // 입력 제한 규칙은 읽지 않는데, ExcelJS 가 범위의 칸마다 펼쳐 화면이 멈출 수 있어 뺀다
    output.file(entry.name, plain ?? bytes);
  }
  return output.generateAsync({ type: 'arraybuffer', compression: 'STORE' });
}
