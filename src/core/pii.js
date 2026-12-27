import { normalizeDateString } from './parser.js';

// Sensor PII Medis Indonesia (UU PDP No. 27/2022)
// Mempertahankan konsistensi token lintas-halaman ([SEP_1] vs [SEP_2], [TGL_LAHIR_1] vs [TGL_LAHIR_2])
// agar deteksi inkonsistensi lintas-halaman tetap bekerja 100% pada teks tersensor.

export function deidentifyClaimText(rawText) {
  let txt = String(rawText || '');
  const counts = { names: 0, rms: 0, seps: 0, dobs: 0, dpjps: 0, phones: 0, addresses: 0, ids: 0 };
  const maps = { name: {}, rm: {}, sep: {}, dob: {}, dpjp: {}, phone: {}, address: {}, id: {} };

  function assign(mapObj, key, prefix, counterKey, keepMulti) {
    const norm = String(key || '').trim().replace(/\s+/g, ' ').toUpperCase();
    if (!norm) return key;
    if (!mapObj[norm]) {
      counts[counterKey]++;
      mapObj[norm] = `[${prefix}${keepMulti ? '_' + counts[counterKey] : ''}]`;
    }
    return mapObj[norm];
  }

  // 1. Nama Pasien berlabel (Nama Pasien:, Nama Peserta:, Nama:)
  txt = txt.replace(
    /((?:Nama\s*(?:Pasien|Peserta)?)\s*[:=]\s*)([A-Z][A-Za-z.,'\s]{2,48}?)(?=\s*\||\s*\n|$)/gi,
    (_, pre, val) => pre + assign(maps.name, val, 'NAMA_PASIEN', 'names', true)
  );

  // 2. Nama Pasien berawalan sapaan di narasi CPPT bebas (Tn./Ny./An./Nn./Sdr./Bp./Ibu)
  txt = txt.replace(
    /\b((?:Tn|Ny|An|Nn|Sdr|Sdri|Bp|Bpk|Ibu)\.?\s+)([A-Z][A-Za-z.']+(?:\s+[A-Z][A-Za-z.']+){0,3})(?=\s*[,.\n|)(]|\s+(?:usia|umur|datang|mengeluh|dirawat|laki|perempuan|hamil|pasien))/g,
    (_, honorific, val) => honorific + assign(maps.name, val, 'NAMA_PASIEN', 'names', true)
  );

  // 3. No. RM / Rekam Medis
  txt = txt.replace(
    /((?:No\.?\s*RM|Rekam\s*Medis)\s*[:=]\s*)([0-9\-]{4,18})/gi,
    (_, pre, val) => pre + assign(maps.rm, val, 'NO_RM', 'rms', true)
  );

  // 4. Nomor SEP BPJS (19 karakter)
  txt = txt.replace(/\b(\d{4}[RS]\d{7}V\d{6})\b/gi, (_, val) =>
    assign(maps.sep, val, 'SEP', 'seps', true)
  );

  // 5. Tanggal Lahir (angka DD/MM/YYYY, YYYY-MM-DD, maupun bulan Indonesia seperti 15 April 1952)
  txt = txt.replace(
    /((?:Tgl\.?\s*Lahir|Tanggal\s*Lahir|DOB)[^\n]{0,20}?)(\d{1,2}[\/\-]\d{1,2}[\/\-](?:19|20)\d{2}|(?:19|20)\d{2}[\/\-]\d{1,2}[\/\-]\d{1,2}|\d{1,2}\s+(?:Jan(?:uari)?|Feb(?:ruari)?|Peb(?:ruari)?|Mar(?:et)?|Apr(?:il)?|Mei|May|Jun(?:i)?|Jul(?:i)?|Agu(?:stus)?|Agt|Aug|Sep(?:t(?:ember)?)?|Okt(?:ober)?|Oct|Nov(?:ember)?|Nop|Des(?:ember)?|Dec)\s+(?:19|20)\d{2})/gi,
    (_, pre, rawDob) => pre + assign(maps.dob, normalizeDateString(rawDob), 'TGL_LAHIR', 'dobs', true)
  );

  // 6. Alamat pasien berlabel
  txt = txt.replace(
    /((?:Alamat(?:\s*Pasien)?)\s*[:=]\s*)([^\n|]{5,120})/gi,
    (_, pre, val) => pre + assign(maps.address, val, 'ALAMAT', 'addresses', true)
  );

  // 7. Nomor HP / Telepon Indonesia (08xx / +628xx / 628xx)
  txt = txt.replace(
    /(?:\+62|62|0)8\d{1,2}[\-\s]?\d{3,4}[\-\s]?\d{3,5}\b/g,
    (val) => assign(maps.phone, val.replace(/[\-\s]/g, ''), 'NO_HP', 'phones', true)
  );

  // 8. Nama DPJP / Operator / Dokter (pertahankan gelar spesialis ", Sp.X")
  txt = txt.replace(
    /((?:DPJP|Operator|Dokter)\s*[:=]\s*)(drg?\.?\s*[A-Za-z.\s]+?(?:,\s*Sp\.[A-Za-z\(\)\-]+)?)(?=\s*\(|\s*\||\s*\n|$)/gi,
    (_, pre, val) => {
      const spMatch = val.match(/(,\s*Sp\.[A-Za-z\(\)\-]+)/i);
      const tag = assign(maps.dpjp, val, 'DPJP', 'dpjps', true);
      return pre + tag + (spMatch ? spMatch[1] : '');
    }
  );

  // 9. NIK (16 digit) & No. Kartu BPJS (13 digit) termasuk format berspasi/strip
  txt = txt.replace(
    /((?:NIK|No\.?\s*KTP|No\.?\s*Kartu(?:\s*BPJS)?|NOKA)\s*[:=]\s*)([\d\-\s]{13,22})/gi,
    (_, pre, val) => {
      const digits = val.replace(/[^\d]/g, '');
      if (digits.length >= 13 && digits.length <= 16) {
        return pre + assign(maps.id, digits, 'ID_SENSITIF', 'ids', true);
      }
      return pre + val;
    }
  );
  txt = txt.replace(/\b(\d{13,16})\b/g, (_, val) =>
    assign(maps.id, val, 'ID_SENSITIF', 'ids', true)
  );

  return { maskedText: txt, counts };
}
