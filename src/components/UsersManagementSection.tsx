import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Lock, Pencil, Plus, X } from 'lucide-react';
import { apiFetch, formatDateShort } from '../lib/api.ts';
import { formatDiscountRule, formatUserAddressShort } from '../lib/discount.ts';
import type {
  BusinessLine,
  BusinessLineKey,
  DiscountType,
  PublicUser,
  UserAddress,
  UserDiscountRule,
  UserMarketDiscountMap,
  UserRole,
} from '../types/domain.ts';
import { useAlert, useConfirm, useLoading } from './ConfirmDialog.tsx';
import { PageFilterBar } from './PageFilterBar.tsx';

interface WilayahOption {
  id: string;
  name: string;
  postal_code?: string;
}

interface UsersManagementSectionProps {
  authToken: string;
  users: PublicUser[];
  businessLines: BusinessLine[];
  onRefresh: () => Promise<void>;
}

const ROLE_TEXT: Record<UserRole, string> = {
  super_admin: 'Super Admin',
  admin: 'Admin',
  partner: 'Partner Reseller',
  client: 'Client',
};

const EMPTY_ADDRESS: UserAddress = {
  provinceId: '',
  provinceName: '',
  regencyId: '',
  regencyName: '',
  districtId: '',
  districtName: '',
  villageId: '',
  villageName: '',
  postalCode: '',
  streetAddress: '',
};

const EMPTY_DISCOUNT: UserDiscountRule = {
  type: 'none',
  value: 0,
};

function computeNextPreviewCode(users: PublicUser[]): string {
  let maxSeq = 0;
  for (const u of users) {
    const m = /^1A(\d+)$/i.exec((u.userCode || '').trim());
    if (m) {
      const n = Number.parseInt(m[1], 10);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  return `1A${String(maxSeq + 1).padStart(3, '0')}`;
}

export function UsersManagementSection({
  authToken,
  users,
  businessLines,
  onRefresh,
}: UsersManagementSectionProps) {
  const confirm = useConfirm();
  const showAlert = useAlert();
  const loading = useLoading();
  const [userSearch, setUserSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState<'all' | UserRole>('all');
  const [userMarketFilter, setUserMarketFilter] = useState<'all' | BusinessLineKey>('all');
  const [userStatusFilter, setUserStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [userPageSize, setUserPageSize] = useState(10);

  // Modal Create / Edit state
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<PublicUser | null>(null);
  const [uName, setUName] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uPhone, setUPhone] = useState('');
  const [uRole, setURole] = useState<UserRole>('client');
  const [uPassword, setUPassword] = useState('');
  const [uBirthPlace, setUBirthPlace] = useState('');
  const [uBirthDate, setUBirthDate] = useState('');
  const [uPartnerCode, setUPartnerCode] = useState('');
  const [uCommission, setUCommission] = useState('15');
  const [uAddress, setUAddress] = useState<UserAddress>(EMPTY_ADDRESS);
  const [uMarkets, setUMarkets] = useState<BusinessLineKey[]>([]);
  const [uDefaultDiscount, setUDefaultDiscount] = useState<UserDiscountRule>(EMPTY_DISCOUNT);
  const [uMarketDiscounts, setUMarketDiscounts] = useState<UserMarketDiscountMap>({});
  const [savingUser, setSavingUser] = useState(false);
  const [userError, setUserError] = useState('');

  // Wilayah Indonesia cascading options
  const [provinces, setProvinces] = useState<WilayahOption[]>([]);
  const [regencies, setRegencies] = useState<WilayahOption[]>([]);
  const [districts, setDistricts] = useState<WilayahOption[]>([]);
  const [villages, setVillages] = useState<WilayahOption[]>([]);
  const [wilayahLoading, setWilayahLoading] = useState<string | null>(null);
  const [wilayahError, setWilayahError] = useState('');

  // Reset password modal
  const [resetUser, setResetUser] = useState<PublicUser | null>(null);
  const [resetPasswordVal, setResetPasswordVal] = useState('');

  const nextPreviewCode = useMemo(() => computeNextPreviewCode(users), [users]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return users
      .filter((u) => {
        const matchRole = userRoleFilter === 'all' || u.role === userRoleFilter;
        const matchMarket =
          userMarketFilter === 'all' || (u.marketBusinessLineKeys ?? []).includes(userMarketFilter);
        const matchStatus =
          userStatusFilter === 'all' || (userStatusFilter === 'active' ? u.isActive : !u.isActive);
        const addrText = formatUserAddressShort(u.address).toLowerCase();
        const matchQ =
          !q ||
          (u.userCode || '').toLowerCase().includes(q) ||
          u.name.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q) ||
          u.phone.toLowerCase().includes(q) ||
          (u.birthPlace || '').toLowerCase().includes(q) ||
          addrText.includes(q) ||
          (u.partnerCode || '').toLowerCase().includes(q);
        return matchRole && matchMarket && matchStatus && matchQ;
      })
      .slice(0, userPageSize);
  }, [users, userSearch, userRoleFilter, userMarketFilter, userStatusFilter, userPageSize]);

  // Load provinces once when modal opens
  useEffect(() => {
    if (!userModalOpen || provinces.length > 0) return;
    let active = true;
    setWilayahLoading('provinces');
    setWilayahError('');
    apiFetch<{ data: WilayahOption[] }>('/api/wilayah/provinces', { token: authToken })
      .then((res) => {
        if (active) setProvinces(Array.isArray(res.data) ? res.data : []);
      })
      .catch((err) => {
        if (active) setWilayahError(err instanceof Error ? err.message : 'Gagal memuat provinsi.');
      })
      .finally(() => {
        if (active) setWilayahLoading(null);
      });
    return () => {
      active = false;
    };
  }, [userModalOpen, provinces.length, authToken]);

  async function loadRegencies(provinceId: string) {
    if (!provinceId) {
      setRegencies([]);
      return;
    }
    setWilayahLoading('regencies');
    setWilayahError('');
    try {
      const res = await apiFetch<{ data: WilayahOption[] }>(
        `/api/wilayah/regencies/${encodeURIComponent(provinceId)}`,
        { token: authToken },
      );
      setRegencies(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      setWilayahError(err instanceof Error ? err.message : 'Gagal memuat kabupaten/kota.');
    } finally {
      setWilayahLoading(null);
    }
  }

  async function loadDistricts(regencyId: string) {
    if (!regencyId) {
      setDistricts([]);
      return;
    }
    setWilayahLoading('districts');
    setWilayahError('');
    try {
      const res = await apiFetch<{ data: WilayahOption[] }>(
        `/api/wilayah/districts/${encodeURIComponent(regencyId)}`,
        { token: authToken },
      );
      setDistricts(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      setWilayahError(err instanceof Error ? err.message : 'Gagal memuat kecamatan.');
    } finally {
      setWilayahLoading(null);
    }
  }

  async function loadVillages(districtId: string) {
    if (!districtId) {
      setVillages([]);
      return;
    }
    setWilayahLoading('villages');
    setWilayahError('');
    try {
      const res = await apiFetch<{ data: WilayahOption[] }>(
        `/api/wilayah/villages/${encodeURIComponent(districtId)}`,
        { token: authToken },
      );
      setVillages(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      setWilayahError(err instanceof Error ? err.message : 'Gagal memuat kelurahan/desa.');
    } finally {
      setWilayahLoading(null);
    }
  }

  function openCreateModal() {
    setEditingUser(null);
    setUName('');
    setUEmail('');
    setUPhone('');
    setURole('client');
    setUPassword('');
    setUBirthPlace('');
    setUBirthDate('');
    setUPartnerCode('');
    setUCommission('15');
    setUAddress(EMPTY_ADDRESS);
    setRegencies([]);
    setDistricts([]);
    setVillages([]);
    setUMarkets(businessLines.map((b) => b.key));
    setUDefaultDiscount({ type: 'none', value: 0 });
    setUMarketDiscounts({});
    setUserError('');
    setWilayahError('');
    setUserModalOpen(true);
  }

  function openEditModal(u: PublicUser) {
    setEditingUser(u);
    setUName(u.name);
    setUEmail(u.email);
    setUPhone(u.phone);
    setURole(u.role);
    setUPassword('');
    setUBirthPlace(u.birthPlace || '');
    setUBirthDate(u.birthDate || '');
    setUPartnerCode(u.partnerCode || '');
    setUCommission(String(u.commissionRatePct ?? 15));
    const addr = u.address ? { ...EMPTY_ADDRESS, ...u.address } : EMPTY_ADDRESS;
    setUAddress(addr);
    setRegencies([]);
    setDistricts([]);
    setVillages([]);
    setUMarkets(u.marketBusinessLineKeys ?? []);
    setUDefaultDiscount(u.discountSetting ? { ...u.discountSetting } : { type: 'none', value: 0 });
    setUMarketDiscounts(u.marketDiscounts ? { ...u.marketDiscounts } : {});
    setUserError('');
    setWilayahError('');
    setUserModalOpen(true);

    if (addr.provinceId) void loadRegencies(addr.provinceId);
    if (addr.regencyId) void loadDistricts(addr.regencyId);
    if (addr.districtId) void loadVillages(addr.districtId);
  }

  function handleProvinceChange(provinceId: string) {
    const found = provinces.find((p) => p.id === provinceId);
    setUAddress((prev) => ({
      ...prev,
      provinceId,
      provinceName: found?.name || '',
      regencyId: '',
      regencyName: '',
      districtId: '',
      districtName: '',
      villageId: '',
      villageName: '',
      postalCode: '',
    }));
    setDistricts([]);
    setVillages([]);
    void loadRegencies(provinceId);
  }

  function handleRegencyChange(regencyId: string) {
    const found = regencies.find((r) => r.id === regencyId);
    setUAddress((prev) => ({
      ...prev,
      regencyId,
      regencyName: found?.name || '',
      districtId: '',
      districtName: '',
      villageId: '',
      villageName: '',
      postalCode: '',
    }));
    setVillages([]);
    void loadDistricts(regencyId);
  }

  function handleDistrictChange(districtId: string) {
    const found = districts.find((d) => d.id === districtId);
    setUAddress((prev) => ({
      ...prev,
      districtId,
      districtName: found?.name || '',
      villageId: '',
      villageName: '',
      postalCode: '',
    }));
    void loadVillages(districtId);
  }

  function handleVillageChange(villageId: string) {
    const found = villages.find((v) => v.id === villageId);
    setUAddress((prev) => ({
      ...prev,
      villageId,
      villageName: found?.name || '',
      postalCode: found?.postal_code || prev.postalCode,
    }));
  }

  function toggleMarket(key: BusinessLineKey) {
    setUMarkets((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  }

  function updateMarketDiscount(key: BusinessLineKey, patch: Partial<UserDiscountRule> | null) {
    setUMarketDiscounts((prev) => {
      const next = { ...prev };
      if (patch === null) {
        delete next[key];
      } else {
        const current = next[key] ?? { type: 'percentage', value: 0 };
        next[key] = { ...current, ...patch };
      }
      return next;
    });
  }

  async function handleSaveUser(e: FormEvent) {
    e.preventDefault();
    setUserError('');
    const ok = await confirm({
      title: editingUser ? 'Konfirmasi Simpan Perubahan' : 'Konfirmasi Simpan Pengguna',
      message: editingUser
        ? `Apakah Anda yakin ingin menyimpan perubahan data pengguna "${uName.trim()}"?`
        : `Apakah Anda yakin ingin menyimpan pengguna baru "${uName.trim()}"?`,
      confirmLabel: 'Ya, Simpan',
      cancelLabel: 'Tidak',
      variant: 'save',
    });
    if (!ok) return;

    setSavingUser(true);
    try {
      const filteredMarketDiscounts: UserMarketDiscountMap = {};
      for (const k of uMarkets) {
        if (uMarketDiscounts[k]) {
          filteredMarketDiscounts[k] = uMarketDiscounts[k];
        }
      }

      if (editingUser) {
        await apiFetch(`/api/users/${encodeURIComponent(editingUser.id)}`, {
          method: 'PATCH',
          token: authToken,
          body: JSON.stringify({
            name: uName,
            email: uEmail,
            phone: uPhone,
            role: uRole,
            birthPlace: uBirthPlace,
            birthDate: uBirthDate,
            address: uAddress,
            marketBusinessLineKeys: uMarkets,
            discountSetting: uDefaultDiscount,
            marketDiscounts: filteredMarketDiscounts,
            partnerCode: uRole === 'partner' ? uPartnerCode : undefined,
            commissionRatePct: uRole === 'partner' ? Number(uCommission) || 15 : undefined,
            ...(uPassword.trim().length >= 6 ? { newPassword: uPassword.trim() } : {}),
          }),
        });
      } else {
        await apiFetch('/api/users', {
          method: 'POST',
          token: authToken,
          body: JSON.stringify({
            name: uName,
            email: uEmail,
            phone: uPhone,
            role: uRole,
            password: uPassword,
            birthPlace: uBirthPlace,
            birthDate: uBirthDate,
            address: uAddress,
            marketBusinessLineKeys: uMarkets,
            discountSetting: uDefaultDiscount,
            marketDiscounts: filteredMarketDiscounts,
            partnerCode: uRole === 'partner' ? uPartnerCode : undefined,
            commissionRatePct: uRole === 'partner' ? Number(uCommission) || 15 : undefined,
          }),
        });
      }
      const savedMsg = editingUser
        ? `Data pengguna "${uName.trim()}" berhasil diperbarui.`
        : `Pengguna baru "${uName.trim()}" berhasil disimpan.`;
      setUserModalOpen(false);
      await onRefresh();
      await showAlert({
        title: 'Berhasil Disimpan',
        message: savedMsg,
        variant: 'success',
      });
    } catch (err) {
      loading.stop();
      setUserError(err instanceof Error ? err.message : 'Gagal menyimpan data pengguna.');
    } finally {
      setSavingUser(false);
    }
  }

  async function handleToggleUserActive(u: PublicUser) {
    await apiFetch(`/api/users/${encodeURIComponent(u.id)}`, {
      method: 'PATCH',
      token: authToken,
      body: JSON.stringify({ isActive: !u.isActive }),
    });
    await onRefresh();
  }

  async function handleResetUserPassword(e: FormEvent) {
    e.preventDefault();
    if (!resetUser) return;
    await apiFetch(`/api/users/${encodeURIComponent(resetUser.id)}`, {
      method: 'PATCH',
      token: authToken,
      body: JSON.stringify({ newPassword: resetPasswordVal }),
    });
    setResetUser(null);
    setResetPasswordVal('');
    await onRefresh();
  }

  return (
    <div className="space-y-4">
      <PageFilterBar
        searchQuery={userSearch}
        onSearchChange={setUserSearch}
        searchPlaceholder="Cari kode (1A001), nama, email, WhatsApp, alamat, atau kode partner..."
        pageSize={userPageSize}
        onPageSizeChange={setUserPageSize}
        filters={
          <>
            <select
              value={userRoleFilter}
              onChange={(e) => setUserRoleFilter(e.target.value as 'all' | UserRole)}
              className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="all">Semua Role</option>
              <option value="super_admin">Super Admin</option>
              <option value="admin">Admin</option>
              <option value="partner">Partner Reseller</option>
              <option value="client">Client</option>
            </select>
            <select
              value={userMarketFilter}
              onChange={(e) => setUserMarketFilter(e.target.value)}
              className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="all">Semua Market</option>
              {businessLines.map((bl) => (
                <option key={bl.id} value={bl.key}>
                  {bl.name}
                </option>
              ))}
            </select>
            <select
              value={userStatusFilter}
              onChange={(e) => setUserStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
              className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="all">Semua Status</option>
              <option value="active">Aktif</option>
              <option value="inactive">Nonaktif</option>
            </select>
          </>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#1677FF] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0958D9] whitespace-nowrap"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Tambah Pengguna</span>
        </button>

        <div className="font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
          Menampilkan {filteredUsers.length} dari {users.length} pengguna
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-[#E6E8EC] bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E6E8EC] bg-[#FAFAFB] text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
              <tr>
                <th className="px-4 py-3 font-medium">Kode</th>
                <th className="px-4 py-3 font-medium">Nama &amp; Email</th>
                <th className="px-4 py-3 font-medium">WhatsApp &amp; TTL</th>
                <th className="px-4 py-3 font-medium">Alamat</th>
                <th className="px-4 py-3 font-medium">Role</th>
                <th className="px-4 py-3 font-medium">Market &amp; Diskon</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-5 py-3 text-right font-medium">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
              {filteredUsers.map((u) => {
                const marketKeys = u.marketBusinessLineKeys ?? [];
                return (
                  <tr key={u.id} className="hover:bg-[#FAFAFB] dark:hover:bg-slate-800/30">
                    <td className="font-mono-tabular px-4 py-3 font-bold text-[#1677FF] whitespace-nowrap">
                      {u.userCode}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-[#1D2129] dark:text-white">{u.name}</div>
                      <div className="text-[11px] text-slate-400">{u.email}</div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="font-mono-tabular text-slate-600 dark:text-slate-300">
                        +{u.phone}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {u.birthPlace || u.birthDate
                          ? `${u.birthPlace || '-'}${
                              u.birthDate ? `, ${formatDateShort(u.birthDate)}` : ''
                            }`
                          : 'TTL belum diisi'}
                      </div>
                    </td>
                    <td className="max-w-[220px] px-4 py-3 text-slate-500 dark:text-slate-400">
                      <p className="line-clamp-2">{formatUserAddressShort(u.address)}</p>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="font-medium text-[#1D2129] dark:text-white">
                        {ROLE_TEXT[u.role]}
                      </div>
                      {u.role === 'partner' && (
                        <div className="font-mono-tabular text-[11px] text-slate-400">
                          {u.partnerCode || '-'} ({u.commissionRatePct ?? 15}%)
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {marketKeys.length === 0 ? (
                        <span className="text-slate-400">
                          {u.discountSetting && u.discountSetting.type !== 'none'
                            ? `Default: ${formatDiscountRule(u.discountSetting)}`
                            : '-'}
                        </span>
                      ) : (
                        <div className="space-y-0.5 text-[11px]">
                          {marketKeys.map((key) => {
                            const blName =
                              businessLines.find((b) => b.key === key)?.name || key;
                            const rule = u.marketDiscounts?.[key] ?? u.discountSetting;
                            return (
                              <div key={key} className="whitespace-nowrap">
                                <span className="font-medium text-[#1D2129] dark:text-slate-200">
                                  {blName}:
                                </span>{' '}
                                <span className="text-[#1677FF]">
                                  {formatDiscountRule(rule)}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleToggleUserActive(u)}
                        className={`font-medium ${u.isActive ? 'text-[#52C41A]' : 'text-[#FF4D4F]'}`}
                      >
                        {u.isActive ? 'Aktif' : 'Nonaktif'}
                      </button>
                    </td>
                    <td className="px-5 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditModal(u)}
                          className="inline-flex items-center gap-1 rounded-md border border-[#E6E8EC] px-2.5 py-1 text-[11px] font-medium hover:bg-[#F5F6F8] dark:border-slate-700 dark:hover:bg-slate-800"
                        >
                          <Pencil className="h-3 w-3" />
                          <span>Ubah</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setResetUser(u);
                            setResetPasswordVal('');
                          }}
                          className="rounded-md border border-[#E6E8EC] px-2.5 py-1 text-[11px] font-medium hover:bg-[#F5F6F8] dark:border-slate-700"
                        >
                          Kata Sandi
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create / Edit Complete User Modal */}
      {userModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-[#E6E8EC] bg-white p-6 shadow-xl dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-[#E6E8EC] pb-3 dark:border-slate-800">
              <h3 className="font-display text-base font-semibold">
                {editingUser
                  ? `Ubah Pengguna (${editingUser.userCode}) — ${editingUser.name}`
                  : 'Tambah Akun Pengguna Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setUserModalOpen(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveUser} className="mt-4 space-y-5">
              {userError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {userError}
                </div>
              )}

              {/* Section 1: Identitas & TTL */}
              <div className="space-y-3 rounded-lg border border-[#E6E8EC] p-4 dark:border-slate-800">
                <div className="text-xs font-semibold text-[#1D2129] dark:text-white">
                  Identitas Pengguna &amp; Tempat Tanggal Lahir
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                  <div>
                    <label className="flex items-center gap-1 text-xs font-medium">
                      <span>Kode Pengguna</span>
                      <Lock className="h-3 w-3 text-slate-400" />
                    </label>
                    <input
                      type="text"
                      readOnly
                      value={editingUser ? editingUser.userCode : `${nextPreviewCode} (Otomatis)`}
                      className="font-mono-tabular mt-1 w-full cursor-not-allowed rounded-lg border border-[#E6E8EC] bg-[#F5F6F8] px-3 py-2 text-xs font-bold text-[#1677FF] dark:border-slate-700 dark:bg-slate-800/60"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-xs font-medium">Nama Lengkap</label>
                    <input
                      type="text"
                      required
                      value={uName}
                      onChange={(e) => setUName(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-medium">Email</label>
                    <input
                      type="email"
                      required
                      value={uEmail}
                      onChange={(e) => setUEmail(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium">Nomor WhatsApp</label>
                    <input
                      type="tel"
                      required
                      value={uPhone}
                      onChange={(e) => setUPhone(e.target.value)}
                      placeholder="0812..."
                      className="font-mono-tabular mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                  <div>
                    <label className="block text-xs font-medium">Tempat Lahir</label>
                    <input
                      type="text"
                      value={uBirthPlace}
                      onChange={(e) => setUBirthPlace(e.target.value)}
                      placeholder="Contoh: Bandung"
                      className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium">Tanggal Lahir</label>
                    <input
                      type="date"
                      value={uBirthDate}
                      onChange={(e) => setUBirthDate(e.target.value)}
                      className="font-mono-tabular mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium">Role Akses</label>
                    <select
                      value={uRole}
                      onChange={(e) => setURole(e.target.value as UserRole)}
                      className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                    >
                      <option value="client">Client</option>
                      <option value="partner">Partner Reseller</option>
                      <option value="admin">Admin Operasional</option>
                      <option value="super_admin">Super Admin</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium">
                      {editingUser ? 'Kata Sandi Baru (Opsional)' : 'Kata Sandi'}
                    </label>
                    <input
                      type="password"
                      required={!editingUser}
                      minLength={editingUser ? undefined : 6}
                      value={uPassword}
                      onChange={(e) => setUPassword(e.target.value)}
                      placeholder={editingUser ? 'Kosongkan jika tetap' : 'Min. 6 karakter'}
                      className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                </div>

                {uRole === 'partner' && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-medium">Kode Partner Unik</label>
                      <input
                        type="text"
                        value={uPartnerCode}
                        onChange={(e) => setUPartnerCode(e.target.value)}
                        placeholder="PARTNER-ABC"
                        className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs uppercase dark:border-slate-700 dark:bg-slate-800"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium">Komisi Partner (%)</label>
                      <input
                        type="number"
                        min={0}
                        max={50}
                        value={uCommission}
                        onChange={(e) => setUCommission(e.target.value)}
                        className="font-mono-tabular mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Section 2: Alamat Lengkap (Wilayah Indonesia) */}
              <div className="space-y-3 rounded-lg border border-[#E6E8EC] p-4 dark:border-slate-800">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-semibold text-[#1D2129] dark:text-white">
                    Alamat Lengkap (Wilayah Indonesia)
                  </div>
                  {wilayahLoading && (
                    <span className="text-[11px] text-[#1677FF]">Memuat data wilayah...</span>
                  )}
                </div>

                {wilayahError && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
                    {wilayahError}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-medium">Provinsi</label>
                    <select
                      value={uAddress.provinceId}
                      onChange={(e) => handleProvinceChange(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                    >
                      <option value="">Pilih Provinsi...</option>
                      {provinces.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium">Kabupaten / Kota</label>
                    <select
                      value={uAddress.regencyId}
                      disabled={!uAddress.provinceId}
                      onChange={(e) => handleRegencyChange(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800"
                    >
                      <option value="">Pilih Kabupaten/Kota...</option>
                      {regencies.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium">Kecamatan</label>
                    <select
                      value={uAddress.districtId}
                      disabled={!uAddress.regencyId}
                      onChange={(e) => handleDistrictChange(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800"
                    >
                      <option value="">Pilih Kecamatan...</option>
                      {districts.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div className="col-span-2">
                      <label className="block text-xs font-medium">Kelurahan / Desa</label>
                      <select
                        value={uAddress.villageId}
                        disabled={!uAddress.districtId}
                        onChange={(e) => handleVillageChange(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800"
                      >
                        <option value="">Pilih Kelurahan...</option>
                        {villages.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium">Kode Pos</label>
                      <input
                        type="text"
                        value={uAddress.postalCode}
                        onChange={(e) =>
                          setUAddress((prev) => ({ ...prev, postalCode: e.target.value }))
                        }
                        placeholder="40152"
                        className="font-mono-tabular mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium">
                    Alamat Jalan / Detail (No. Rumah, RT/RW, Patokan)
                  </label>
                  <input
                    type="text"
                    value={uAddress.streetAddress}
                    onChange={(e) =>
                      setUAddress((prev) => ({ ...prev, streetAddress: e.target.value }))
                    }
                    placeholder="Jl. Merdeka No. 10, RT 02/RW 04"
                    className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>

              {/* Section 3: Market (Lini Bisnis) & Settingan Diskon */}
              <div className="space-y-3 rounded-lg border border-[#E6E8EC] p-4 dark:border-slate-800">
                <div className="text-xs font-semibold text-[#1D2129] dark:text-white">
                  Market (Lini Bisnis) &amp; Settingan Diskon
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                    Pilih Market (berasal dari Lini Bisnis)
                  </label>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {businessLines.map((bl) => {
                      const active = uMarkets.includes(bl.key);
                      return (
                        <button
                          key={bl.id}
                          type="button"
                          onClick={() => toggleMarket(bl.key)}
                          className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                            active
                              ? 'border-[#1677FF] bg-[#E6F4FF] text-[#1677FF] dark:bg-blue-950/50 dark:text-blue-400'
                              : 'border-[#E6E8EC] bg-white text-slate-600 hover:bg-[#F5F6F8] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {active ? `✓ ${bl.name}` : bl.name}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Default Discount Rule */}
                <div className="rounded-lg bg-[#FAFAFB] p-3 dark:bg-slate-800/40">
                  <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    Settingan Diskon Default (berlaku bila Lini Bisnis tidak di-override)
                  </div>
                  <div className="mt-2 grid grid-cols-1 gap-2.5 sm:grid-cols-4">
                    <div>
                      <label className="block text-[11px] text-slate-500">Tipe Diskon</label>
                      <select
                        value={uDefaultDiscount.type}
                        onChange={(e) =>
                          setUDefaultDiscount((prev) => ({
                            ...prev,
                            type: e.target.value as DiscountType,
                            value: e.target.value === 'none' ? 0 : prev.value,
                          }))
                        }
                        className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                      >
                        <option value="none">Tanpa Diskon</option>
                        <option value="percentage">Persentase (%)</option>
                        <option value="fixed">Nominal (Rp)</option>
                        <option value="tiered_percentage">Persentase Bertingkat (%)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500">
                        {uDefaultDiscount.type === 'fixed' ? 'Nominal (Rp)' : 'Nilai (%)'}
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={uDefaultDiscount.type === 'fixed' ? undefined : 100}
                        disabled={uDefaultDiscount.type === 'none'}
                        value={uDefaultDiscount.value}
                        onChange={(e) =>
                          setUDefaultDiscount((prev) => ({
                            ...prev,
                            value: Number(e.target.value) || 0,
                          }))
                        }
                        className="font-mono-tabular mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-2.5 py-1.5 text-xs disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500">Min. Belanja (Rp)</label>
                      <input
                        type="number"
                        min={0}
                        step={10000}
                        disabled={uDefaultDiscount.type === 'none'}
                        value={uDefaultDiscount.minOrderAmount ?? ''}
                        onChange={(e) =>
                          setUDefaultDiscount((prev) => ({
                            ...prev,
                            minOrderAmount: e.target.value ? Number(e.target.value) : undefined,
                          }))
                        }
                        placeholder="Opsional"
                        className="font-mono-tabular mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-2.5 py-1.5 text-xs disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500">Maks. Potongan (Rp)</label>
                      <input
                        type="number"
                        min={0}
                        step={10000}
                        disabled={
                          uDefaultDiscount.type === 'none' || uDefaultDiscount.type === 'fixed'
                        }
                        value={uDefaultDiscount.maxDiscountAmount ?? ''}
                        onChange={(e) =>
                          setUDefaultDiscount((prev) => ({
                            ...prev,
                            maxDiscountAmount: e.target.value ? Number(e.target.value) : undefined,
                          }))
                        }
                        placeholder="Opsional"
                        className="font-mono-tabular mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-2.5 py-1.5 text-xs disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800"
                      />
                    </div>
                  </div>
                </div>

                {/* Per-Business-Line Discount Overrides */}
                {uMarkets.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                      Penentuan Diskon per Lini Bisnis ({uMarkets.length} Market dipilih)
                    </div>
                    <div className="space-y-2">
                      {uMarkets.map((key) => {
                        const bl = businessLines.find((b) => b.key === key);
                        const customRule = uMarketDiscounts[key];
                        const modeValue = customRule ? customRule.type : 'follow_default';
                        return (
                          <div
                            key={key}
                            className="grid grid-cols-1 items-end gap-2 rounded-lg border border-[#E6E8EC] p-2.5 sm:grid-cols-12 dark:border-slate-700"
                          >
                            <div className="sm:col-span-3">
                              <div className="text-xs font-semibold text-[#1D2129] dark:text-white">
                                {bl?.name || key}
                              </div>
                              <div className="font-mono-tabular text-[10px] text-slate-400">
                                {bl?.invoicePrefix}
                              </div>
                            </div>
                            <div className="sm:col-span-3">
                              <label className="block text-[10px] text-slate-500">
                                Aturan Diskon
                              </label>
                              <select
                                value={modeValue}
                                onChange={(e) => {
                                  const next = e.target.value;
                                  if (next === 'follow_default') {
                                    updateMarketDiscount(key, null);
                                  } else {
                                    updateMarketDiscount(key, {
                                      type: next as DiscountType,
                                      value: next === 'none' ? 0 : customRule?.value || 0,
                                    });
                                  }
                                }}
                                className="mt-0.5 w-full rounded-md border border-[#E6E8EC] bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                              >
                                <option value="follow_default">Ikuti Default</option>
                                <option value="none">Tanpa Diskon</option>
                                <option value="percentage">Persentase (%)</option>
                                <option value="fixed">Nominal (Rp)</option>
                                <option value="tiered_percentage">Persentase Bertingkat (%)</option>
                              </select>
                            </div>
                            <div className="sm:col-span-2">
                              <label className="block text-[10px] text-slate-500">
                                {customRule?.type === 'fixed' ? 'Nilai (Rp)' : 'Nilai (%)'}
                              </label>
                              <input
                                type="number"
                                min={0}
                                max={customRule?.type === 'fixed' ? undefined : 100}
                                disabled={!customRule || customRule.type === 'none'}
                                value={customRule?.value ?? ''}
                                onChange={(e) =>
                                  updateMarketDiscount(key, {
                                    value: Number(e.target.value) || 0,
                                  })
                                }
                                placeholder="-"
                                className="font-mono-tabular mt-0.5 w-full rounded-md border border-[#E6E8EC] bg-white px-2 py-1.5 text-xs disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800"
                              />
                            </div>
                            <div className="sm:col-span-2">
                              <label className="block text-[10px] text-slate-500">
                                Min. Belanja
                              </label>
                              <input
                                type="number"
                                min={0}
                                step={10000}
                                disabled={!customRule || customRule.type === 'none'}
                                value={customRule?.minOrderAmount ?? ''}
                                onChange={(e) =>
                                  updateMarketDiscount(key, {
                                    minOrderAmount: e.target.value
                                      ? Number(e.target.value)
                                      : undefined,
                                  })
                                }
                                placeholder="Opsional"
                                className="font-mono-tabular mt-0.5 w-full rounded-md border border-[#E6E8EC] bg-white px-2 py-1.5 text-xs disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800"
                              />
                            </div>
                            <div className="sm:col-span-2">
                              <label className="block text-[10px] text-slate-500">
                                Maks. Potongan
                              </label>
                              <input
                                type="number"
                                min={0}
                                step={10000}
                                disabled={
                                  !customRule ||
                                  customRule.type === 'none' ||
                                  customRule.type === 'fixed'
                                }
                                value={customRule?.maxDiscountAmount ?? ''}
                                onChange={(e) =>
                                  updateMarketDiscount(key, {
                                    maxDiscountAmount: e.target.value
                                      ? Number(e.target.value)
                                      : undefined,
                                  })
                                }
                                placeholder="Opsional"
                                className="font-mono-tabular mt-0.5 w-full rounded-md border border-[#E6E8EC] bg-white px-2 py-1.5 text-xs disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800"
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setUserModalOpen(false)}
                  className="rounded-lg border border-[#E6E8EC] px-4 py-2 text-xs font-medium dark:border-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingUser}
                  className="rounded-lg bg-[#1677FF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0958D9] disabled:opacity-60"
                >
                  {savingUser ? 'Menyimpan...' : editingUser ? 'Simpan Perubahan' : 'Buat Akun'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Set Password Modal */}
      {resetUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-xl border border-[#E6E8EC] bg-white p-6 shadow-xl dark:border-slate-700 dark:bg-slate-900">
            <h3 className="font-display text-base font-semibold">
              Atur Kata Sandi: {resetUser.name}
            </h3>
            <form onSubmit={handleResetUserPassword} className="mt-4 space-y-3">
              <input
                type="password"
                required
                minLength={6}
                value={resetPasswordVal}
                onChange={(e) => setResetPasswordVal(e.target.value)}
                placeholder="Kata sandi baru (min. 6 karakter)"
                className="w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setResetUser(null)}
                  className="rounded-lg border border-[#E6E8EC] px-3 py-1.5 text-xs dark:border-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[#1677FF] px-3.5 py-1.5 text-xs font-semibold text-white"
                >
                  Simpan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
