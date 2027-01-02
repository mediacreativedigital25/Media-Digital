import * as XLSX from 'xlsx';
import type {
  BusinessLine,
  BusinessLineKey,
  DiscountType,
  PublicUser,
  UserDiscountRule,
  UserMarketDiscountMap,
  UserRole,
} from '../types/domain.ts';

export interface ParsedImportUserRow {
  rowNumber: number;
  userCode?: string;
  name: string;
  email: string;
  phone: string;
  role: UserRole;
  rawRole: string;
  isActive?: boolean;
  password?: string;
  partnerCode?: string;
  commissionRatePct?: number;
  marketBusinessLineKeys?: BusinessLineKey[];
  discountSetting?: Partial<UserDiscountRule>;
  marketDiscounts?: UserMarketDiscountMap;
  birthPlace?: string;
  birthDate?: string;
  address?: {
    provinceName?: string;
    regencyName?: string;
    districtName?: string;
    villageName?: string;
    postalCode?: string;
    streetAddress?: string;
  };
  validationError?: string;
}

const SHEET_HEADERS = [
  'Kode Pengguna',
  'Nama Lengkap',
  'Email',
  'WhatsApp',
  'Role',
  'Status',
  'Kode Partner',
  'Komisi Partner (%)',
  'Market Lini Bisnis',
  'Tipe Diskon Default',
  'Nilai Diskon Default',
  'Min Belanja Diskon',
  'Maks Potongan Diskon',
  'Diskon Per Lini (JSON)',
  'Tempat Lahir',
  'Tanggal Lahir',
  'Provinsi',
  'Kabupaten/Kota',
  'Kecamatan',
  'Kelurahan/Desa',
  'Kode Pos',
  'Alamat Jalan',
  'Kata Sandi',
] as const;

const SHEET_COL_WIDTHS = [
  { wch: 14 }, // Kode Pengguna
  { wch: 24 }, // Nama Lengkap
  { wch: 28 }, // Email
  { wch: 18 }, // WhatsApp
  { wch: 15 }, // Role
  { wch: 12 }, // Status
  { wch: 18 }, // Kode Partner
  { wch: 18 }, // Komisi Partner (%)
  { wch: 24 }, // Market Lini Bisnis
  { wch: 20 }, // Tipe Diskon Default
  { wch: 18 }, // Nilai Diskon Default
  { wch: 18 }, // Min Belanja Diskon
  { wch: 20 }, // Maks Potongan Diskon
  { wch: 28 }, // Diskon Per Lini (JSON)
  { wch: 16 }, // Tempat Lahir
  { wch: 14 }, // Tanggal Lahir
  { wch: 18 }, // Provinsi
  { wch: 20 }, // Kabupaten/Kota
  { wch: 18 }, // Kecamatan
  { wch: 18 }, // Kelurahan/Desa
  { wch: 12 }, // Kode Pos
  { wch: 30 }, // Alamat Jalan
  { wch: 18 }, // Kata Sandi
];

function escapeCsvCell(value: unknown): string {
  const str = value === undefined || value === null ? '' : String(value);
  if (/[",\r\n;]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function getTodayDateStr(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
}

function buildUserSheetRows(users: PublicUser[]): Array<Array<string | number>> {
  return users.map((u) => {
    const marketDiscountsStr =
      u.marketDiscounts && Object.keys(u.marketDiscounts).length > 0
        ? JSON.stringify(u.marketDiscounts)
        : '';
    return [
      String(u.userCode || ''),
      String(u.name || ''),
      String(u.email || ''),
      String(u.phone || ''),
      String(u.role),
      u.isActive ? 'Aktif' : 'Nonaktif',
      String(u.partnerCode || ''),
      u.role === 'partner' || u.role === 'partner_group' ? u.commissionRatePct ?? 15 : '',
      (u.marketBusinessLineKeys || []).join('|'),
      String(u.discountSetting?.type || 'none'),
      u.discountSetting?.value ?? 0,
      u.discountSetting?.minOrderAmount ?? '',
      u.discountSetting?.maxDiscountAmount ?? '',
      marketDiscountsStr,
      String(u.birthPlace || ''),
      String(u.birthDate || ''),
      String(u.address?.provinceName || ''),
      String(u.address?.regencyName || ''),
      String(u.address?.districtName || ''),
      String(u.address?.villageName || ''),
      String(u.address?.postalCode || ''),
      String(u.address?.streetAddress || ''),
      '',
    ];
  });
}

function downloadWorkbookXls(
  aoaRows: Array<Array<string | number>>,
  sheetName: string,
  filename: string,
): void {
  const ws = XLSX.utils.aoa_to_sheet(aoaRows);
  ws['!cols'] = SHEET_COL_WIDTHS;
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  const out = XLSX.write(wb, { bookType: 'xls', type: 'array' }) as ArrayBuffer;
  const blob = new Blob([out], { type: 'application/vnd.ms-excel' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportUsersToXls(
  users: PublicUser[],
  filenamePrefix = 'pengguna-role',
): void {
  const aoa: Array<Array<string | number>> = [
    [...SHEET_HEADERS],
    ...buildUserSheetRows(users),
  ];
  downloadWorkbookXls(
    aoa,
    'Pengguna & Role',
    `${filenamePrefix}-${getTodayDateStr()}.xls`,
  );
}

export function downloadUsersTemplateXls(businessLines: BusinessLine[]): void {
  const lineKeys = businessLines.slice(0, 2).map((b) => b.key).join('|') || 'queinvite';
  const firstKey = businessLines[0]?.key || 'queinvite';
  const aoa: Array<Array<string | number>> = [
    [...SHEET_HEADERS],
    [
      '',
      'Contoh Partner Studio',
      'partner.contoh@example.com',
      '6281234567890',
      'partner',
      'Aktif',
      'PARTNER-CONTOH',
      15,
      lineKeys,
      'percentage',
      20,
      0,
      '',
      '',
      'Bandung',
      '1995-05-20',
      'Jawa Barat',
      'Kota Bandung',
      'Coblong',
      'Dago',
      '40135',
      'Jl. Ir. H. Juanda No. 10',
      'rahasia123',
    ],
    [
      '',
      'Contoh Client Klien',
      'client.contoh@example.com',
      '6281298765432',
      'client',
      'Aktif',
      '',
      '',
      firstKey,
      'none',
      0,
      '',
      '',
      '',
      'Jakarta',
      '1997-08-17',
      'DKI Jakarta',
      'Jakarta Selatan',
      'Kebayoran Baru',
      'Senayan',
      '12190',
      'Jl. Asia Afrika No. 8',
      '',
    ],
  ];
  downloadWorkbookXls(aoa, 'Template Role', 'template-import-pengguna-role.xls');
}

export function exportUsersToCsv(
  users: PublicUser[],
  filenamePrefix = 'pengguna-role',
): void {
  const lines: string[] = [
    SHEET_HEADERS.map(escapeCsvCell).join(','),
    ...buildUserSheetRows(users).map((row) => row.map(escapeCsvCell).join(',')),
  ];

  const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${filenamePrefix}-${getTodayDateStr()}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportUsersToJson(
  users: PublicUser[],
  filenamePrefix = 'pengguna-role',
): void {
  const payload = {
    exportedAt: new Date().toISOString(),
    total: users.length,
    users,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${filenamePrefix}-${getTodayDateStr()}.json`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function detectCsvDelimiter(headerLine: string): ',' | ';' {
  let commas = 0;
  let semis = 0;
  let inQuotes = false;
  for (let i = 0; i < headerLine.length; i += 1) {
    const ch = headerLine[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes) {
      if (ch === ',') commas += 1;
      else if (ch === ';') semis += 1;
    }
  }
  return semis > commas ? ';' : ',';
}

function parseCsvMatrix(text: string): string[][] {
  const cleaned = text.replace(/^\uFEFF/, '');
  const firstNewline = cleaned.search(/\r?\n/);
  const firstLine = firstNewline === -1 ? cleaned : cleaned.slice(0, firstNewline);
  const delimiter = detectCsvDelimiter(firstLine);

  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          currentCell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        currentCell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      currentRow.push(currentCell.trim());
      currentCell = '';
    } else if (ch === '\r') {
      if (cleaned[i + 1] === '\n') i += 1;
      currentRow.push(currentCell.trim());
      if (currentRow.some((cell) => cell !== '')) rows.push(currentRow);
      currentRow = [];
      currentCell = '';
    } else if (ch === '\n') {
      currentRow.push(currentCell.trim());
      if (currentRow.some((cell) => cell !== '')) rows.push(currentRow);
      currentRow = [];
      currentCell = '';
    } else {
      currentCell += ch;
    }
  }

  currentRow.push(currentCell.trim());
  if (currentRow.some((cell) => cell !== '')) {
    rows.push(currentRow);
  }
  return rows;
}

export function normalizeRoleValue(raw?: string): UserRole | null {
  const val = (raw || '').trim().toLowerCase().replace(/[\s_-]+/g, '_');
  if (!val) return null;
  if (val === 'super_admin' || val === 'superadmin') return 'super_admin';
  if (val === 'admin' || val === 'admin_operasional' || val === 'administrator') return 'admin';
  if (val === 'partner_group' || val === 'partner_grup' || val === 'grup_partner') return 'partner_group';
  if (val === 'partner' || val === 'partner_reseller' || val === 'reseller') return 'partner';
  if (val === 'client' || val === 'klien' || val === 'pelanggan' || val === 'customer') return 'client';
  return null;
}

function normalizeStatusValue(raw: unknown): boolean {
  if (typeof raw === 'boolean') return raw;
  const val = String(raw ?? '').trim().toLowerCase();
  if (!val) return true;
  if (['nonaktif', 'inactive', 'false', '0', 'tidak', 'no', 'disabled'].includes(val)) {
    return false;
  }
  return true;
}

function normalizeDiscountType(raw?: string): DiscountType {
  const val = (raw || '').trim().toLowerCase();
  if (val === 'percentage' || val === 'persentase' || val === 'persen' || val === '%') {
    return 'percentage';
  }
  if (val === 'fixed' || val === 'nominal' || val === 'rp') {
    return 'fixed';
  }
  if (val === 'tiered_percentage' || val === 'bertingkat') {
    return 'tiered_percentage';
  }
  return 'none';
}

function normalizeHeaderKey(header: string): string {
  return header.trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function mapRawObjectToImportRow(
  raw: Record<string, unknown>,
  rowNumber: number,
  validBusinessLines: BusinessLine[],
): ParsedImportUserRow {
  const byNorm = new Map<string, unknown>();
  for (const [k, v] of Object.entries(raw)) {
    byNorm.set(normalizeHeaderKey(k), v);
  }
  const pick = (...keys: string[]): string => {
    for (const k of keys) {
      const val = byNorm.get(normalizeHeaderKey(k));
      if (val !== undefined && val !== null && String(val).trim() !== '') {
        return String(val).trim();
      }
    }
    return '';
  };

  const name = pick('Nama Lengkap', 'Nama', 'name', 'fullName');
  const email = pick('Email', 'email').toLowerCase();
  const phone = pick('WhatsApp', 'No WA', 'No. HP', 'Telepon', 'phone');
  const rawRole = pick('Role', 'Role Akses', 'role');
  const parsedRole = normalizeRoleValue(rawRole);
  const role: UserRole = parsedRole ?? 'client';

  const statusVal = byNorm.get('status') ?? byNorm.get('isactive');
  const isActive =
    statusVal !== undefined && String(statusVal).trim() !== ''
      ? normalizeStatusValue(statusVal)
      : undefined;

  const partnerCode = pick('Kode Partner', 'partnerCode', 'partner_code').toUpperCase() || undefined;
  const commStr = pick('Komisi Partner (%)', 'Komisi Partner', 'commissionRatePct', 'komisi');
  const commNum = commStr !== '' ? Number(commStr) : undefined;

  const marketColumnPresent =
    byNorm.has('marketbusinesslinekeys') ||
    byNorm.has('marketlinibisnis') ||
    byNorm.has('market') ||
    byNorm.has('linibisnis') ||
    byNorm.has('markets');
  const rawMarkets =
    byNorm.get('marketbusinesslinekeys') ??
    pick('Market Lini Bisnis', 'Market', 'Lini Bisnis', 'markets');
  const validKeys = new Set(validBusinessLines.map((b) => b.key.toLowerCase()));
  const nameToKey = new Map(validBusinessLines.map((b) => [b.name.trim().toLowerCase(), b.key]));
  const rawMarketList = Array.isArray(rawMarkets)
    ? rawMarkets.map((x) => String(x))
    : String(rawMarkets || '')
        .split(/[|,]/)
        .map((s) => s.trim())
        .filter(Boolean);
  const marketBusinessLineKeys = marketColumnPresent
    ? Array.from(
        new Set(
          rawMarketList
            .map((token) => {
              const low = token.toLowerCase();
              if (validKeys.has(low)) return low as BusinessLineKey;
              return nameToKey.get(low) ?? null;
            })
            .filter((k): k is BusinessLineKey => Boolean(k)),
        ),
      )
    : undefined;

  // Default discount
  let discountSetting: Partial<UserDiscountRule> | undefined;
  const rawDiscountObj = byNorm.get('discountsetting');
  if (rawDiscountObj && typeof rawDiscountObj === 'object') {
    discountSetting = rawDiscountObj as Partial<UserDiscountRule>;
  } else {
    const dTypeStr = pick('Tipe Diskon Default', 'Tipe Diskon', 'discountType');
    const dValStr = pick('Nilai Diskon Default', 'Nilai Diskon', 'discountValue');
    const dMinStr = pick('Min Belanja Diskon', 'minOrderAmount');
    const dMaxStr = pick('Maks Potongan Diskon', 'maxDiscountAmount');
    if (dTypeStr || dValStr || dMinStr || dMaxStr) {
      const dType = normalizeDiscountType(dTypeStr);
      discountSetting = {
        type: dType,
        value: dType === 'none' ? 0 : Math.max(0, Number(dValStr) || 0),
        ...(dMinStr !== '' && Number.isFinite(Number(dMinStr))
          ? { minOrderAmount: Math.max(0, Number(dMinStr)) }
          : {}),
        ...(dMaxStr !== '' && Number.isFinite(Number(dMaxStr))
          ? { maxDiscountAmount: Math.max(0, Number(dMaxStr)) }
          : {}),
      };
    }
  }

  let marketDiscounts: UserMarketDiscountMap | undefined;
  const rawMarketDiscounts =
    byNorm.get('marketdiscounts') ?? pick('Diskon Per Lini (JSON)', 'marketDiscountsJson');
  if (rawMarketDiscounts && typeof rawMarketDiscounts === 'object') {
    marketDiscounts = rawMarketDiscounts as UserMarketDiscountMap;
  } else if (typeof rawMarketDiscounts === 'string' && rawMarketDiscounts.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(rawMarketDiscounts) as UserMarketDiscountMap;
      if (parsed && typeof parsed === 'object') marketDiscounts = parsed;
    } catch {
      // ignore malformed JSON override cell
    }
  }

  const rawAddressObj = byNorm.get('address');
  const addressFromObj =
    rawAddressObj && typeof rawAddressObj === 'object'
      ? (rawAddressObj as ParsedImportUserRow['address'])
      : undefined;
  const address = addressFromObj ?? {
    provinceName: pick('Provinsi', 'provinceName') || undefined,
    regencyName: pick('Kabupaten/Kota', 'Kabupaten', 'Kota', 'regencyName') || undefined,
    districtName: pick('Kecamatan', 'districtName') || undefined,
    villageName: pick('Kelurahan/Desa', 'Kelurahan', 'Desa', 'villageName') || undefined,
    postalCode: pick('Kode Pos', 'postalCode') || undefined,
    streetAddress: pick('Alamat Jalan', 'Alamat', 'streetAddress') || undefined,
  };
  const hasAnyAddr = Object.values(address).some(Boolean);

  const password = pick('Kata Sandi', 'Password', 'password') || undefined;

  let validationError: string | undefined;
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    validationError = 'Email tidak valid atau kosong.';
  } else if (rawRole && !parsedRole) {
    validationError = `Role "${rawRole}" tidak dikenali (gunakan: super_admin, admin, partner_group, partner, client).`;
  } else if (password && password.length < 6) {
    validationError = 'Kata sandi di file minimal 6 karakter (atau kosongkan).';
  }

  return {
    rowNumber,
    userCode: pick('Kode Pengguna', 'userCode') || undefined,
    name,
    email,
    phone,
    role,
    rawRole,
    isActive,
    password,
    partnerCode,
    commissionRatePct:
      commNum !== undefined && Number.isFinite(commNum) ? commNum : undefined,
    marketBusinessLineKeys,
    discountSetting,
    marketDiscounts,
    birthPlace: pick('Tempat Lahir', 'birthPlace') || undefined,
    birthDate: pick('Tanggal Lahir', 'birthDate') || undefined,
    address: hasAnyAddr ? address : undefined,
    validationError,
  };
}

export async function parseUsersImportFile(
  file: File,
  businessLines: BusinessLine[],
): Promise<ParsedImportUserRow[]> {
  const lowerName = file.name.toLowerCase();

  // Excel (.xls / .xlsx)
  if (lowerName.endsWith('.xls') || lowerName.endsWith('.xlsx')) {
    const buffer = await file.arrayBuffer();
    if (buffer.byteLength === 0) {
      throw new Error('File Excel kosong.');
    }
    let workbook: XLSX.WorkBook;
    try {
      workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
    } catch {
      throw new Error('Gagal membaca file Excel (.xls / .xlsx). Pastikan file tidak korup.');
    }
    const firstSheetName = workbook.SheetNames[0];
    if (!firstSheetName) {
      throw new Error('File Excel tidak memiliki worksheet.');
    }
    const sheet = workbook.Sheets[firstSheetName];
    const jsonRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
      defval: '',
      raw: false,
      dateNF: 'yyyy-mm-dd',
    });
    const nonEmptyRows = jsonRows.filter((obj) =>
      Object.values(obj).some((val) => String(val ?? '').trim() !== ''),
    );
    if (nonEmptyRows.length === 0) {
      throw new Error('Tidak ada baris data pengguna yang ditemukan pada sheet Excel.');
    }
    return nonEmptyRows.map((obj, idx) => mapRawObjectToImportRow(obj, idx + 2, businessLines));
  }

  const text = await file.text();
  const trimmed = text.trim();
  if (!trimmed) {
    throw new Error('File kosong.');
  }

  if (lowerName.endsWith('.json') || trimmed.startsWith('{') || trimmed.startsWith('[')) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      throw new Error('Format JSON tidak valid.');
    }
    const list = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { users?: unknown[] }).users)
        ? (parsed as { users: unknown[] }).users
        : null;
    if (!list) {
      throw new Error('File JSON harus berisi array pengguna atau objek { users: [...] }.');
    }
    return list
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((item, idx) => mapRawObjectToImportRow(item, idx + 1, businessLines));
  }

  const matrix = parseCsvMatrix(text);
  if (matrix.length < 2) {
    throw new Error('File CSV harus memiliki baris header dan minimal 1 baris data.');
  }

  const headers = matrix[0];
  const rows: ParsedImportUserRow[] = [];
  for (let i = 1; i < matrix.length; i += 1) {
    const cells = matrix[i];
    if (cells.every((c) => !c)) continue;
    const obj: Record<string, unknown> = {};
    for (let col = 0; col < headers.length; col += 1) {
      if (headers[col]) {
        obj[headers[col]] = cells[col] ?? '';
      }
    }
    rows.push(mapRawObjectToImportRow(obj, i + 1, businessLines));
  }

  if (rows.length === 0) {
    throw new Error('Tidak ada baris data pengguna yang ditemukan pada file CSV.');
  }
  return rows;
}
