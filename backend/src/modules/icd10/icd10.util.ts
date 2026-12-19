export const ICD10_CHAPTERS: Record<string, [string, string]> = {
  A: ['I', 'Bệnh nhiễm trùng và ký sinh trùng'], B: ['I', 'Bệnh nhiễm trùng và ký sinh trùng'],
  C: ['II', 'Khối u'], D: ['II/III', 'Khối u / Bệnh máu và cơ quan tạo máu'],
  E: ['IV', 'Bệnh nội tiết, dinh dưỡng và chuyển hóa'], F: ['V', 'Rối loạn tâm thần và hành vi'],
  G: ['VI', 'Bệnh hệ thần kinh'], H: ['VII/VIII', 'Bệnh mắt / Bệnh tai và xương chũm'],
  I: ['IX', 'Bệnh hệ tuần hoàn'], J: ['X', 'Bệnh hệ hô hấp'], K: ['XI', 'Bệnh hệ tiêu hóa'],
  L: ['XII', 'Bệnh da và mô dưới da'], M: ['XIII', 'Bệnh hệ cơ xương khớp và mô liên kết'],
  N: ['XIV', 'Bệnh hệ tiết niệu sinh dục'], O: ['XV', 'Thai nghén, sinh đẻ và hậu sản'],
  P: ['XVI', 'Bệnh lý chu sinh'], Q: ['XVII', 'Dị tật bẩm sinh'], R: ['XVIII', 'Triệu chứng, dấu hiệu bất thường'],
  S: ['XIX', 'Chấn thương'], T: ['XIX', 'Chấn thương, ngộ độc'], V: ['XX', 'Nguyên nhân bên ngoài'],
  W: ['XX', 'Nguyên nhân bên ngoài'], X: ['XX', 'Nguyên nhân bên ngoài'], Y: ['XX', 'Nguyên nhân bên ngoài'],
  Z: ['XXI', 'Yếu tố ảnh hưởng sức khỏe'], U: ['XXII', 'Mã mục đích đặc biệt'],
};
export const normalizeText = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().trim();
export function parseIcd10(rawCode: string, rawName: string) {
  const code = rawCode.trim().toUpperCase();
  const marker = code.endsWith('†') ? '†' : code.endsWith('*') ? '*' : '';
  const codeNormalized = code.replace(/[†*]$/, '');
  if (!/^[A-Z][0-9]{2}(\.[0-9A-Z]{1,3})?$/.test(codeNormalized) || !rawName.trim()) return null;
  const [chapterCode, chapterName] = ICD10_CHAPTERS[codeNormalized[0]] ?? ['', ''];
  const parentCode = codeNormalized.includes('.')
    ? (codeNormalized.split('.')[1].length > 1 ? codeNormalized.slice(0, -1) : codeNormalized.split('.')[0])
    : null;
  return { code, codeNormalized, name: rawName.trim(), nameNormalized: normalizeText(rawName),
    chapterCode, chapterName, blockCode: codeNormalized.slice(0, 3), parentCode,
    level: codeNormalized.length === 3 ? 1 : codeNormalized.split('.')[1].length + 1, marker };
}
