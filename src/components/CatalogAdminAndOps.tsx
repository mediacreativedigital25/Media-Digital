import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  apiFetch,
  buildApiUrl,
  compareNewestFirst,
  formatDateTime,
  formatRupiah,
  getApiBaseUrl,
  getBillingSchemeLabel,
  getBillingSchemeSuffix,
  isSafeMediaUrl,
} from '../lib/api.ts';
import type {
  BusinessLine,
  BusinessLineKey,
  IntegrationStatus,
  MediaAsset,
  NotificationLog,
  Product,
  ProductBillingScheme,
  ProductCategory,
  PublicUser,
} from '../types/domain.ts';
import { BusinessLinesSection } from './BusinessLinesSection.tsx';
import { useAlert, useConfirm, useLoading } from './ConfirmDialog.tsx';
import { PageFilterBar } from './PageFilterBar.tsx';
import { ProductCategoriesSection } from './ProductCategoriesSection.tsx';
import { UsersManagementSection, type UserRouteState } from './UsersManagementSection.tsx';

export type ProductRouteState =
  | { view: 'list' }
  | { view: 'create' }
  | { view: 'edit'; productId: string };

interface CatalogAdminAndOpsProps {
  section:
    | 'products'
    | 'product_categories'
    | 'media'
    | 'notifications'
    | 'business_lines'
    | 'users'
    | 'infrastructure';
  authToken: string;
  currentUser: PublicUser;
  businessLines: BusinessLine[];
  productCategories?: ProductCategory[];
  products: Product[];
  mediaAssets: MediaAsset[];
  notifications: NotificationLog[];
  users: PublicUser[];
  integrationStatus: IntegrationStatus | null;
  supabaseSchemaSql?: string;
  productRoute?: ProductRouteState;
  onProductRouteChange?: (next: ProductRouteState) => void;
  userRoute?: UserRouteState;
  onUserRouteChange?: (next: UserRouteState) => void;
  onRefresh: () => Promise<void>;
}

export function CatalogAdminAndOps({
  section,
  authToken,
  currentUser,
  businessLines,
  productCategories = [],
  products,
  mediaAssets,
  notifications,
  users,
  integrationStatus,
  supabaseSchemaSql,
  productRoute,
  onProductRouteChange,
  userRoute,
  onUserRouteChange,
  onRefresh,
}: CatalogAdminAndOpsProps) {
  const confirm = useConfirm();
  const showAlert = useAlert();
  const loading = useLoading();
  // Product page form state
  const [internalProductRoute, setInternalProductRoute] = useState<ProductRouteState>({
    view: 'list',
  });
  const activeProductRoute = productRoute ?? internalProductRoute;
  const setProductRoute = (next: ProductRouteState) => {
    if (onProductRouteChange) {
      onProductRouteChange(next);
    } else {
      setInternalProductRoute(next);
    }
  };
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [pLine, setPLine] = useState<BusinessLineKey>('');
  const [pName, setPName] = useState('');
  const [pCategory, setPCategory] = useState('');
  const [pPrice, setPPrice] = useState('');
  const [pCost, setPCost] = useState('');
  const [pComm, setPComm] = useState('');
  const [pBillingScheme, setPBillingScheme] = useState<'' | ProductBillingScheme>('');
  const [pDays, setPDays] = useState('');
  const [pSummary, setPSummary] = useState('');
  const [pFeatureRows, setPFeatureRows] = useState<Array<{ id: string; value: string }>>([
    { id: 'feat-init-1', value: '' },
  ]);
  const [pThumb, setPThumb] = useState('');
  const [pGallery, setPGallery] = useState<string[]>([]);
  const [galleryUrlInput, setGalleryUrlInput] = useState('');
  const [uploadingThumb, setUploadingThumb] = useState(false);
  const [uploadingGallery, setUploadingGallery] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [pDemoUrl, setPDemoUrl] = useState('');
  const [pDemoUsername, setPDemoUsername] = useState('');
  const [pDemoPassword, setPDemoPassword] = useState('');
  const [pSku, setPSku] = useState('');
  const [pTrackStock, setPTrackStock] = useState(false);
  const [pStock, setPStock] = useState('');
  const [showDemoPassword, setShowDemoPassword] = useState(false);
  const [savingProduct, setSavingProduct] = useState(false);
  const [productError, setProductError] = useState('');

  useEffect(() => {
    if (section !== 'products') return;
    if (activeProductRoute.view === 'create') {
      setEditingProduct(null);
      setPLine('');
      setPName('');
      setPCategory('');
      setPPrice('');
      setPCost('');
      setPComm('');
      setPBillingScheme('');
      setPDays('');
      setPSummary('');
      setPFeatureRows([{ id: `feat-${Date.now()}-init`, value: '' }]);
      setPThumb('');
      setPGallery([]);
      setGalleryUrlInput('');
      setPDemoUrl('');
      setPDemoUsername('');
      setPDemoPassword('');
      setPSku('');
      setPTrackStock(false);
      setPStock('');
      setShowDemoPassword(false);
      setUploadError('');
      setProductError('');
    } else if (activeProductRoute.view === 'edit') {
      const target = products.find((p) => p.id === activeProductRoute.productId);
      if (target) {
        setEditingProduct(target);
        setPLine(target.businessLineKey);
        setPName(target.name);
        setPCategory(target.category);
        setPPrice(String(target.price));
        setPCost(String(target.baseCost));
        setPComm(String(target.partnerCommissionPct));
        setPBillingScheme(target.billingScheme || 'one_time');
        setPDays(target.deliveryDays);
        setPSummary(target.summary);
        setPFeatureRows(
          target.features.length > 0
            ? target.features.map((f, idx) => ({ id: `feat-edit-${idx}-${Date.now()}`, value: f }))
            : [{ id: `feat-${Date.now()}-empty`, value: '' }],
        );
        setPThumb(target.thumbnailUrl);
        setPGallery(Array.isArray(target.galleryUrls) ? target.galleryUrls : []);
        setGalleryUrlInput('');
        setPDemoUrl(target.demoUrl || '');
        setPDemoUsername(target.demoUsername || '');
        setPDemoPassword(target.demoPassword || '');
        setPSku(target.sku || '');
        setPTrackStock(Boolean(target.trackStock));
        setPStock(typeof target.stock === 'number' ? String(target.stock) : '0');
        setShowDemoPassword(false);
        setUploadError('');
        setProductError('');
      }
    }
  }, [section, activeProductRoute, products]);

  // Product detail modal state
  const [detailProduct, setDetailProduct] = useState<Product | null>(null);
  const [detailActiveImage, setDetailActiveImage] = useState('');
  const [detailShowPassword, setDetailShowPassword] = useState(false);
  const [detailCopiedField, setDetailCopiedField] = useState<'username' | 'password' | null>(null);

  useEffect(() => {
    if (!detailProduct) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDetailProduct(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [detailProduct]);

  function openDetailProduct(p: Product) {
    const firstSafe = isSafeMediaUrl(p.thumbnailUrl)
      ? p.thumbnailUrl
      : (p.galleryUrls || []).find((u) => isSafeMediaUrl(u)) || '';
    setDetailProduct(p);
    setDetailActiveImage(firstSafe);
    setDetailShowPassword(false);
    setDetailCopiedField(null);
  }

  function handleCopyDetailField(field: 'username' | 'password', value: string) {
    navigator.clipboard?.writeText(value);
    setDetailCopiedField(field);
    window.setTimeout(() => {
      setDetailCopiedField((curr) => (curr === field ? null : curr));
    }, 1500);
  }

  // Media upload
  const [mediaScope, setMediaScope] = useState<'product' | 'brand' | 'payment_proof'>('product');
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [mediaUploadError, setMediaUploadError] = useState('');
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);

  // WhatsApp manual test
  const [waPhone, setWaPhone] = useState('');
  const [waRecipient, setWaRecipient] = useState('');
  const [waMsg, setWaMsg] = useState('');
  const [sendingWa, setSendingWa] = useState(false);

  // SQL & WordPress webhook copy state
  const [copiedSql, setCopiedSql] = useState(false);
  const [copiedWpUrl, setCopiedWpUrl] = useState(false);
  const [copiedWpUsersUrl, setCopiedWpUsersUrl] = useState(false);
  const [copiedWpSnippet, setCopiedWpSnippet] = useState(false);
  const [infraBusy, setInfraBusy] = useState<string | null>(null);
  const [wpLogs, setWpLogs] = useState<
    Array<{
      id: string;
      at: string;
      statusCode: number;
      outcome: 'created' | 'duplicate' | 'skipped' | 'error';
      postId?: string;
      postType?: string;
      postTitle?: string;
      authorEmail?: string;
      soNumber?: string;
      invoiceNumber?: string;
      message: string;
    }>
  >([]);
  const [loadingWpLogs, setLoadingWpLogs] = useState(false);

  async function fetchWpLogs() {
    if (!authToken) return;
    setLoadingWpLogs(true);
    try {
      const res = await apiFetch<{ logs: typeof wpLogs }>('/api/integrations/wordpress/logs', {
        token: authToken,
      });
      setWpLogs(Array.isArray(res.logs) ? res.logs : []);
    } catch {
      // silent
    } finally {
      setLoadingWpLogs(false);
    }
  }

  useEffect(() => {
    if (section === 'infrastructure') {
      void fetchWpLogs();
    }
  }, [section, authToken]);

  // Standardized filter & search state per section
  const [prodSearch, setProdSearch] = useState('');
  const [prodLine, setProdLine] = useState<'all' | BusinessLineKey>('all');
  const [prodStatus, setProdStatus] = useState<'all' | 'active' | 'inactive'>('all');
  const [prodPageSize, setProdPageSize] = useState(10);

  const [mediaSearch, setMediaSearch] = useState('');
  const [mediaFilterScope, setMediaFilterScope] = useState<'all' | 'product' | 'brand' | 'payment_proof'>('all');
  const [mediaPageSize, setMediaPageSize] = useState(10);

  const [notifSearch, setNotifSearch] = useState('');
  const [notifStatus, setNotifStatus] = useState<'all' | 'sent' | 'simulated' | 'failed'>('all');
  const [notifDateFrom, setNotifDateFrom] = useState('');
  const [notifDateTo, setNotifDateTo] = useState('');
  const [notifPageSize, setNotifPageSize] = useState(10);

  const filteredProducts = useMemo(() => {
    const q = prodSearch.trim().toLowerCase();
    return products
      .filter((p) => {
        const matchLine = prodLine === 'all' || p.businessLineKey === prodLine;
        const matchStatus =
          prodStatus === 'all' || (prodStatus === 'active' ? p.isActive : !p.isActive);
        const matchQ =
          !q ||
          p.name.toLowerCase().includes(q) ||
          (p.sku || '').toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q) ||
          p.businessLineName.toLowerCase().includes(q);
        return matchLine && matchStatus && matchQ;
      })
      .sort((a, b) =>
        compareNewestFirst(a.createdAt, b.createdAt, undefined, undefined, a.sku || a.name, b.sku || b.name),
      )
      .slice(0, prodPageSize);
  }, [products, prodSearch, prodLine, prodStatus, prodPageSize]);

  const filteredMedia = useMemo(() => {
    const q = mediaSearch.trim().toLowerCase();
    return mediaAssets
      .filter((m) => {
        const matchScope = mediaFilterScope === 'all' || m.scope === mediaFilterScope;
        const matchQ =
          !q ||
          m.originalName.toLowerCase().includes(q) ||
          m.uploadedBy.toLowerCase().includes(q);
        return matchScope && matchQ;
      })
      .sort((a, b) =>
        compareNewestFirst(a.createdAt, b.createdAt, undefined, undefined, a.originalName, b.originalName),
      )
      .slice(0, mediaPageSize);
  }, [mediaAssets, mediaSearch, mediaFilterScope, mediaPageSize]);

  const filteredNotifications = useMemo(() => {
    const q = notifSearch.trim().toLowerCase();
    return notifications
      .filter((n) => {
        const day = n.createdAt.slice(0, 10);
        const matchStatus = notifStatus === 'all' || n.status === notifStatus;
        const matchFrom = !notifDateFrom || day >= notifDateFrom;
        const matchTo = !notifDateTo || day <= notifDateTo;
        const matchQ =
          !q ||
          n.recipientName.toLowerCase().includes(q) ||
          n.recipientPhone.toLowerCase().includes(q) ||
          (n.invoiceNumber || '').toLowerCase().includes(q) ||
          n.message.toLowerCase().includes(q);
        return matchStatus && matchFrom && matchTo && matchQ;
      })
      .sort((a, b) =>
        compareNewestFirst(a.createdAt, b.createdAt, undefined, undefined, a.invoiceNumber, b.invoiceNumber),
      )
      .slice(0, notifPageSize);
  }, [notifications, notifSearch, notifStatus, notifDateFrom, notifDateTo, notifPageSize]);

  const activeCategoryOptions = useMemo(() => {
    const active = pLine
      ? productCategories.filter(
          (c) => c.isActive && (!c.businessLineKey || c.businessLineKey === pLine),
        )
      : productCategories.filter((c) => c.isActive);
    const list = active.length > 0 ? active : productCategories.filter((c) => c.isActive);
    const names = list.map((c) => c.name);
    if (pCategory && !names.some((n) => n.toLowerCase() === pCategory.toLowerCase())) {
      names.push(pCategory);
    }
    return names;
  }, [productCategories, pLine, pCategory]);

  function makeFeatureRow(value = ''): { id: string; value: string } {
    return {
      id: `feat-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      value,
    };
  }

  function openNewProductPage() {
    setProductRoute({ view: 'create' });
  }

  function openEditProductPage(p: Product) {
    setProductRoute({ view: 'edit', productId: p.id });
  }

  function backToProductList() {
    setProductError('');
    setUploadError('');
    setProductRoute({ view: 'list' });
  }

  async function uploadProductImageFile(file: File): Promise<string> {
    if (file.size > 10 * 1024 * 1024) {
      throw new Error(`Ukuran file "${file.name}" melebihi batas maksimal 10 MB.`);
    }
    const formData = new FormData();
    formData.append('file', file);
    formData.append('scope', 'product');
    const res = await apiFetch<{ asset?: Partial<MediaAsset>; url?: string }>('/api/media/upload', {
      method: 'POST',
      token: authToken,
      body: formData,
    });
    const uploadedUrl = res?.asset?.url || res?.url;
    if (!uploadedUrl) {
      throw new Error('Server tidak mengembalikan URL gambar yang valid. Silakan coba lagi.');
    }
    return uploadedUrl;
  }

  async function handleThumbFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError('');
    setUploadingThumb(true);
    try {
      const url = await uploadProductImageFile(file);
      setPThumb(url);
      setPGallery((prev) => prev.filter((item) => item !== url));
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Gagal mengunggah foto utama.');
    } finally {
      setUploadingThumb(false);
      e.target.value = '';
    }
  }

  async function handleGalleryFilesChange(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setUploadError('');
    setUploadingGallery(true);
    try {
      const uploadedUrls: string[] = [];
      for (const file of files) {
        const url = await uploadProductImageFile(file);
        uploadedUrls.push(url);
      }
      setPGallery((prev) => {
        const next = [...prev];
        for (const url of uploadedUrls) {
          if (url && url !== pThumb && !next.includes(url)) {
            next.push(url);
          }
        }
        return next;
      });
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Gagal mengunggah gambar gallery.');
    } finally {
      setUploadingGallery(false);
      e.target.value = '';
    }
  }

  function handleAddGalleryUrl() {
    const clean = galleryUrlInput.trim();
    if (!clean) return;
    if (!isSafeMediaUrl(clean)) {
      setUploadError('URL gambar gallery harus berupa alamat http(s) atau path lokal yang valid.');
      return;
    }
    setUploadError('');
    if (clean === pThumb) {
      setGalleryUrlInput('');
      return;
    }
    setPGallery((prev) => (prev.includes(clean) ? prev : [...prev, clean]));
    setGalleryUrlInput('');
  }

  function handlePromoteGalleryToThumb(url: string) {
    const previousThumb = pThumb.trim();
    setPThumb(url);
    setPGallery((prev) => {
      const withoutPromoted = prev.filter((item) => item !== url);
      if (previousThumb && !withoutPromoted.includes(previousThumb)) {
        return [previousThumb, ...withoutPromoted];
      }
      return withoutPromoted;
    });
  }

  function handleRemoveGalleryImage(url: string) {
    setPGallery((prev) => prev.filter((item) => item !== url));
  }

  function handleAddFeatureRow() {
    setPFeatureRows((prev) => [...prev, makeFeatureRow('')]);
  }

  function handleUpdateFeatureRow(id: string, value: string) {
    setPFeatureRows((prev) => prev.map((row) => (row.id === id ? { ...row, value } : row)));
  }

  function handleMoveFeatureRow(index: number, direction: -1 | 1) {
    setPFeatureRows((prev) => {
      const targetIndex = index + direction;
      if (targetIndex < 0 || targetIndex >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(targetIndex, 0, moved);
      return next;
    });
  }

  function handleRemoveFeatureRow(id: string) {
    setPFeatureRows((prev) => {
      const next = prev.filter((row) => row.id !== id);
      return next.length > 0 ? next : [makeFeatureRow('')];
    });
  }

  async function handleSaveProduct(e: FormEvent) {
    e.preventDefault();
    setProductError('');
    if (!pLine.trim()) {
      setProductError('Silakan pilih Lini Bisnis terlebih dahulu.');
      return;
    }
    if (!pCategory.trim()) {
      setProductError('Silakan pilih Kategori terlebih dahulu.');
      return;
    }
    if (!pBillingScheme) {
      setProductError('Silakan pilih Skema Langganan terlebih dahulu.');
      return;
    }
    const cleanDemoUrl = pDemoUrl.trim();
    if (cleanDemoUrl && !/^https?:\/\//i.test(cleanDemoUrl)) {
      setProductError('Link Demo harus diawali dengan http:// atau https://');
      return;
    }
    const ok = await confirm({
      title: editingProduct ? 'Konfirmasi Simpan Perubahan' : 'Konfirmasi Simpan Produk',
      message: editingProduct
        ? `Apakah Anda yakin ingin menyimpan perubahan produk "${pName.trim()}"?`
        : `Apakah Anda yakin ingin menyimpan produk baru "${pName.trim()}"?`,
      confirmLabel: 'Ya, Simpan',
      cancelLabel: 'Tidak',
      variant: 'save',
    });
    if (!ok) return;

    setSavingProduct(true);
    try {
      const payload = {
        businessLineKey: pLine,
        name: pName.trim(),
        category: pCategory.trim(),
        price: Number(pPrice || 0),
        baseCost: Number(pCost || 0),
        partnerCommissionPct: Number(pComm || 0),
        billingScheme: pBillingScheme,
        deliveryDays: pDays.trim(),
        summary: pSummary.trim(),
        features: pFeatureRows.map((row) => row.value.trim()).filter(Boolean),
        thumbnailUrl: pThumb.trim(),
        galleryUrls: pGallery.filter((u) => u.trim() && u.trim() !== pThumb.trim()),
        demoUrl: cleanDemoUrl,
        demoUsername: pDemoUsername.trim(),
        demoPassword: pDemoPassword.trim(),
        sku: pSku.trim().toUpperCase(),
        trackStock: pTrackStock,
        stock: pTrackStock ? Math.max(0, Math.floor(Number(pStock || 0))) : 0,
      };
      if (editingProduct) {
        await apiFetch(`/api/products/${encodeURIComponent(editingProduct.id)}`, {
          method: 'PATCH',
          token: authToken,
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch('/api/products', {
          method: 'POST',
          token: authToken,
          body: JSON.stringify(payload),
        });
      }
      const savedMsg = editingProduct
        ? `Produk "${pName.trim()}" berhasil diperbarui.`
        : `Produk "${pName.trim()}" berhasil disimpan.`;
      setProductRoute({ view: 'list' });
      await onRefresh();
      await showAlert({
        title: 'Berhasil Disimpan',
        message: savedMsg,
        variant: 'success',
      });
    } catch (err) {
      loading.stop();
      setProductError(err instanceof Error ? err.message : 'Gagal menyimpan produk.');
    } finally {
      setSavingProduct(false);
    }
  }

  async function handleToggleProductActive(p: Product) {
    await apiFetch(`/api/products/${encodeURIComponent(p.id)}`, {
      method: 'PATCH',
      token: authToken,
      body: JSON.stringify({ isActive: !p.isActive }),
    });
    await onRefresh();
  }

  async function handleDeleteProduct(id: string, productName?: string) {
    const ok = await confirm({
      title: 'Konfirmasi Hapus Produk',
      message: productName
        ? `Apakah Anda yakin ingin menghapus produk "${productName}"?`
        : 'Apakah Anda yakin ingin menghapus produk ini?',
      confirmLabel: 'Ya, Hapus',
      cancelLabel: 'Tidak',
      variant: 'delete',
    });
    if (!ok) return;

    try {
      await apiFetch(`/api/products/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        token: authToken,
      });
      await onRefresh();
      await showAlert({
        title: 'Berhasil Dihapus',
        message: productName
          ? `Produk "${productName}" telah dihapus.`
          : 'Produk telah dihapus.',
        variant: 'success',
      });
    } catch (err) {
      loading.stop();
      await showAlert({
        title: 'Gagal Menghapus',
        message: err instanceof Error ? err.message : 'Gagal menghapus produk.',
        variant: 'error',
      });
    }
  }

  async function handleMediaUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setMediaUploadError('');
    if (file.size > 10 * 1024 * 1024) {
      setMediaUploadError('Ukuran file maksimal 10 MB.');
      e.target.value = '';
      return;
    }
    setUploadingMedia(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('scope', mediaScope);
      const res = await apiFetch<{ asset?: Partial<MediaAsset>; url?: string }>('/api/media/upload', {
        method: 'POST',
        token: authToken,
        body: formData,
      });
      if (!res?.asset?.url && !res?.url) {
        throw new Error('Server tidak mengembalikan URL media yang valid.');
      }
      await onRefresh();
    } catch (err) {
      setMediaUploadError(err instanceof Error ? err.message : 'Gagal mengunggah media.');
    } finally {
      setUploadingMedia(false);
      e.target.value = '';
    }
  }

  async function handleSendManualWa(e: FormEvent) {
    e.preventDefault();
    setSendingWa(true);
    try {
      await apiFetch('/api/notifications/send', {
        method: 'POST',
        token: authToken,
        body: JSON.stringify({
          phone: waPhone,
          recipientName: waRecipient || 'Klien',
          message: waMsg,
        }),
      });
      setWaMsg('');
      await onRefresh();
    } finally {
      setSendingWa(false);
    }
  }

  if (section === 'business_lines') {
    return (
      <BusinessLinesSection
        authToken={authToken}
        currentUser={currentUser}
        businessLines={businessLines}
        onRefresh={onRefresh}
      />
    );
  }

  if (section === 'product_categories') {
    return (
      <ProductCategoriesSection
        authToken={authToken}
        currentUser={currentUser}
        businessLines={businessLines}
        categories={productCategories}
        products={products}
        onRefresh={onRefresh}
      />
    );
  }

  if (section === 'products' && activeProductRoute.view !== 'list') {
    const isEditMode = activeProductRoute.view === 'edit';
    const editMissing = isEditMode && !editingProduct;

    return (
      <div className="space-y-4">
        <div className="rounded-xl border border-[#E6E8EC] bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="border-b border-[#E6E8EC] pb-4 dark:border-slate-800">
            <h2 className="font-display text-lg font-semibold text-[#1D2129] dark:text-white">
              {isEditMode
                ? `Ubah Produk: ${editingProduct?.name || ''}`
                : 'Tambah Produk Baru'}
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {isEditMode
                ? 'Perbarui informasi produk, harga, foto utama, gallery, dan daftar fitur.'
                : 'Lengkapi data produk baru untuk ditampilkan pada katalog Media Creative Digital.'}
            </p>
          </div>

          {editMissing ? (
            <div className="mt-6 space-y-4">
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
                Produk yang akan diubah tidak ditemukan.
              </div>
              <div className="flex justify-end border-t border-[#E6E8EC] pt-4 dark:border-slate-800">
                <button
                  type="button"
                  onClick={backToProductList}
                  className="rounded-lg border border-[#E6E8EC] px-4 py-2 text-xs font-medium hover:bg-[#F5F6F8] dark:border-slate-700 dark:hover:bg-slate-800"
                >
                  Kembali ke Katalog Produk
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSaveProduct} className="mt-5 space-y-5">
              {productError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                  {productError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium">Lini Bisnis *</label>
                  <select
                    required
                    value={pLine}
                    onChange={(e) => {
                      const nextLine = e.target.value as BusinessLineKey;
                      setPLine(nextLine);
                      if (pCategory) {
                        const catObj = productCategories.find(
                          (c) => c.name.toLowerCase() === pCategory.toLowerCase(),
                        );
                        if (
                          catObj &&
                          catObj.businessLineKey &&
                          catObj.businessLineKey !== nextLine
                        ) {
                          setPCategory('');
                        }
                      }
                    }}
                    disabled={isEditMode}
                    className={`mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 ${
                      !pLine ? 'text-slate-400' : 'text-[#1D2129] dark:text-white'
                    }`}
                  >
                    <option value="" disabled>
                      Pilih Lini Bisnis
                    </option>
                    {businessLines.map((bl) => (
                      <option
                        key={bl.id}
                        value={bl.key}
                        className="text-[#1D2129] dark:text-white"
                      >
                        {bl.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium">Kategori *</label>
                  {activeCategoryOptions.length > 0 ? (
                    <select
                      required
                      value={pCategory}
                      onChange={(e) => setPCategory(e.target.value)}
                      className={`mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 ${
                        !pCategory ? 'text-slate-400' : 'text-[#1D2129] dark:text-white'
                      }`}
                    >
                      <option value="" disabled>
                        Pilih Kategori
                      </option>
                      {activeCategoryOptions.map((catName) => (
                        <option
                          key={catName}
                          value={catName}
                          className="text-[#1D2129] dark:text-white"
                        >
                          {catName}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      required
                      value={pCategory}
                      onChange={(e) => setPCategory(e.target.value)}
                      placeholder="Masukkan nama kategori"
                      className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                    />
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
                <div className="md:col-span-2">
                  <label className="block text-xs font-medium">Nama Produk *</label>
                  <input
                    type="text"
                    required
                    value={pName}
                    onChange={(e) => setPName(e.target.value)}
                    placeholder="Masukkan nama produk"
                    className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium">Skema Langganan *</label>
                  <select
                    required
                    value={pBillingScheme}
                    onChange={(e) =>
                      setPBillingScheme(e.target.value as '' | ProductBillingScheme)
                    }
                    className={`mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 ${
                      !pBillingScheme ? 'text-slate-400' : 'text-[#1D2129] dark:text-white'
                    }`}
                  >
                    <option value="" disabled>
                      Pilih Skema Langganan
                    </option>
                    <option value="one_time" className="text-[#1D2129] dark:text-white">
                      Sekali Beli
                    </option>
                    <option value="monthly" className="text-[#1D2129] dark:text-white">
                      Bulanan
                    </option>
                    <option value="yearly" className="text-[#1D2129] dark:text-white">
                      Tahunan
                    </option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium">Estimasi Pengerjaan</label>
                  <input
                    type="text"
                    value={pDays}
                    onChange={(e) => setPDays(e.target.value)}
                    placeholder="Contoh: 1-2 Hari Kerja"
                    className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-medium">
                    Harga Jual (Rp)
                    {pBillingScheme === 'monthly'
                      ? ' / Bulan'
                      : pBillingScheme === 'yearly'
                        ? ' / Tahun'
                        : ''}{' '}
                    *
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    value={pPrice}
                    onChange={(e) => setPPrice(e.target.value)}
                    placeholder="0"
                    className="font-mono-tabular mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium">Estimasi HPP (Rp)</label>
                  <input
                    type="number"
                    min={0}
                    value={pCost}
                    onChange={(e) => setPCost(e.target.value)}
                    placeholder="0"
                    className="font-mono-tabular mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium">Komisi Partner (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={pComm}
                    onChange={(e) => setPComm(e.target.value)}
                    placeholder="0"
                    className="font-mono-tabular mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 rounded-xl border border-[#E6E8EC] bg-[#FAFAFB] p-4 sm:grid-cols-3 dark:border-slate-800 dark:bg-slate-800/40">
                <div>
                  <label className="block text-xs font-medium">SKU Produk (Opsional)</label>
                  <input
                    type="text"
                    value={pSku}
                    onChange={(e) => setPSku(e.target.value.toUpperCase())}
                    placeholder="Contoh: MCD-WEB-01"
                    className="font-mono-tabular mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-sm uppercase dark:border-slate-700 dark:bg-slate-900"
                  />
                </div>
                <div className="flex flex-col justify-center">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[#1D2129] dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={pTrackStock}
                      onChange={(e) => setPTrackStock(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-[#1677FF] focus:ring-[#1677FF]"
                    />
                    <span>Kelola Stok Produk (SKU Berstok)</span>
                  </label>
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    Aktifkan agar stok otomatis berkurang saat invoice terbit dan kembali saat invoice dibatalkan.
                  </p>
                </div>
                <div>
                  <label className="block text-xs font-medium">
                    Jumlah Stok {pTrackStock ? '*' : '(Nonaktif)'}
                  </label>
                  <input
                    type="number"
                    min={0}
                    disabled={!pTrackStock}
                    value={pTrackStock ? pStock : ''}
                    onChange={(e) => setPStock(e.target.value)}
                    placeholder={pTrackStock ? '0' : 'Tanpa batas stok'}
                    className="font-mono-tabular mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-sm disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:disabled:bg-slate-800/60"
                  />
                </div>
              </div>

              {/* Upload Foto Utama & Gallery */}
              <div className="space-y-4 rounded-xl border border-[#E6E8EC] bg-[#FAFAFB] p-4 dark:border-slate-800 dark:bg-slate-800/40">
                {uploadError && (
                  <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                    {uploadError}
                  </div>
                )}

                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold text-[#1D2129] dark:text-white">
                        Foto Utama Produk
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Otomatis dikonversi ke WebP (maks. 1600 px). Mendukung JPG, PNG, WebP, GIF, AVIF, dan HEIC/HEIF iPhone (maks. 10 MB).
                      </div>
                    </div>
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#1677FF] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0958D9]">
                      <Upload className="h-3.5 w-3.5" />
                      <span>{uploadingThumb ? 'Mengunggah...' : 'Upload Foto Utama'}</span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp,image/gif,image/avif,image/heic,image/heif,.heic,.heif"
                        disabled={uploadingThumb}
                        onChange={handleThumbFileChange}
                        className="hidden"
                      />
                    </label>
                  </div>

                  <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-start">
                    <div className="relative h-28 w-40 shrink-0 overflow-hidden rounded-lg border border-[#E6E8EC] bg-white dark:border-slate-700 dark:bg-slate-900">
                      {isSafeMediaUrl(pThumb) ? (
                        <img
                          src={pThumb}
                          alt="Preview Foto Utama"
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-slate-400">
                          <ImageIcon className="h-5 w-5" />
                          <span className="text-[10px]">Belum ada foto</span>
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        URL Gambar Utama (terisi otomatis saat upload)
                      </label>
                      <input
                        type="text"
                        value={pThumb}
                        onChange={(e) => setPThumb(e.target.value)}
                        placeholder="https://... atau unggah file di atas"
                        className="w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
                      />
                      {pThumb && (
                        <button
                          type="button"
                          onClick={() => setPThumb('')}
                          className="text-[11px] font-medium text-red-600 hover:underline dark:text-red-400"
                        >
                          Hapus foto utama
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="border-t border-[#E6E8EC] pt-4 dark:border-slate-700/80">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold text-[#1D2129] dark:text-white">
                        Gallery Produk ({pGallery.length})
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Unggah beberapa gambar sekaligus (otomatis WebP, maks. 10 MB/file, mendukung HEIC/HEIF iPhone).
                      </div>
                    </div>
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#1677FF] bg-white px-3 py-1.5 text-xs font-semibold text-[#1677FF] hover:bg-[#E6F4FF] dark:bg-slate-900 dark:hover:bg-blue-950/40">
                      <Upload className="h-3.5 w-3.5" />
                      <span>{uploadingGallery ? 'Mengunggah...' : 'Upload Gallery'}</span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp,image/gif,image/avif,image/heic,image/heif,.heic,.heif"
                        multiple
                        disabled={uploadingGallery}
                        onChange={handleGalleryFilesChange}
                        className="hidden"
                      />
                    </label>
                  </div>

                  <div className="mt-3 flex gap-2">
                    <input
                      type="text"
                      value={galleryUrlInput}
                      onChange={(e) => setGalleryUrlInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddGalleryUrl();
                        }
                      }}
                      placeholder="Atau tempel URL gambar gallery lalu klik Tambah..."
                      className="min-w-0 flex-1 rounded-lg border border-[#E6E8EC] bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                    />
                    <button
                      type="button"
                      onClick={handleAddGalleryUrl}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#E6E8EC] bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-[#F5F6F8] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Tambah</span>
                    </button>
                  </div>

                  {pGallery.length === 0 ? (
                    <div className="mt-3 flex items-center justify-center gap-2 rounded-lg border border-dashed border-[#D9DCE2] bg-white/70 px-4 py-5 text-xs text-slate-400 dark:border-slate-700 dark:bg-slate-900/40">
                      <ImageIcon className="h-4 w-4" />
                      <span>Belum ada foto tambahan di gallery.</span>
                    </div>
                  ) : (
                    <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4 md:grid-cols-5">
                      {pGallery.map((url, idx) => (
                        <div
                          key={`${url}-${idx}`}
                          className="overflow-hidden rounded-lg border border-[#E6E8EC] bg-white dark:border-slate-700 dark:bg-slate-900"
                        >
                          <div className="aspect-[4/3] bg-[#F5F6F8] dark:bg-slate-800">
                            {isSafeMediaUrl(url) ? (
                              <img
                                src={url}
                                alt={`Gallery ${idx + 1}`}
                                referrerPolicy="no-referrer"
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center text-slate-400">
                                <ImageIcon className="h-4 w-4" />
                              </div>
                            )}
                          </div>
                          <div className="flex items-center justify-between gap-1 border-t border-[#E6E8EC] px-1.5 py-1 dark:border-slate-700">
                            <button
                              type="button"
                              onClick={() => handlePromoteGalleryToThumb(url)}
                              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-slate-600 hover:bg-[#E6F4FF] hover:text-[#1677FF] dark:text-slate-300 dark:hover:bg-blue-950/40"
                              title="Jadikan foto utama"
                            >
                              <Star className="h-3 w-3" />
                              <span>Utama</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemoveGalleryImage(url)}
                              className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                              title="Hapus dari gallery"
                              aria-label={`Hapus gambar gallery ${idx + 1}`}
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium">Ringkasan Produk *</label>
                <textarea
                  rows={3}
                  required
                  value={pSummary}
                  onChange={(e) => setPSummary(e.target.value)}
                  placeholder="Tuliskan deskripsi singkat keunggulan produk"
                  className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              {/* Daftar Fitur (Mode Repeater) */}
              <div className="space-y-2.5 rounded-xl border border-[#E6E8EC] bg-[#FAFAFB] p-4 dark:border-slate-800 dark:bg-slate-800/40">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-[#1D2129] dark:text-white">
                      Daftar Fitur Produk
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Tambahkan satu per satu keunggulan atau cakupan layanan produk.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddFeatureRow}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#1677FF] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1677FF] hover:bg-[#E6F4FF] dark:bg-slate-900 dark:hover:bg-blue-950/40"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Tambah Fitur</span>
                  </button>
                </div>

                <div className="space-y-2">
                  {pFeatureRows.map((row, idx) => (
                    <div key={row.id} className="flex items-center gap-2">
                      <span className="font-mono-tabular w-6 shrink-0 text-right text-[11px] font-medium text-slate-400">
                        {idx + 1}.
                      </span>
                      <input
                        type="text"
                        value={row.value}
                        onChange={(e) => handleUpdateFeatureRow(row.id, e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddFeatureRow();
                          }
                        }}
                        placeholder="Contoh: Desain responsif mobile & desktop"
                        className="min-w-0 flex-1 rounded-lg border border-[#E6E8EC] bg-white px-3 py-1.5 text-xs focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-900"
                      />
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleMoveFeatureRow(idx, -1)}
                          className="rounded-md border border-[#E6E8EC] bg-white p-1.5 text-slate-500 hover:bg-[#F5F6F8] hover:text-[#1677FF] disabled:opacity-35 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800"
                          title="Geser ke atas"
                          aria-label={`Geser fitur ${idx + 1} ke atas`}
                        >
                          <ArrowUp className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === pFeatureRows.length - 1}
                          onClick={() => handleMoveFeatureRow(idx, 1)}
                          className="rounded-md border border-[#E6E8EC] bg-white p-1.5 text-slate-500 hover:bg-[#F5F6F8] hover:text-[#1677FF] disabled:opacity-35 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800"
                          title="Geser ke bawah"
                          aria-label={`Geser fitur ${idx + 1} ke bawah`}
                        >
                          <ArrowDown className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveFeatureRow(row.id)}
                          className="rounded-md border border-[#E6E8EC] bg-white p-1.5 text-slate-400 hover:border-red-300 hover:bg-red-50 hover:text-red-600 dark:border-slate-700 dark:bg-slate-900 dark:hover:border-red-800 dark:hover:bg-red-950/40"
                          title="Hapus fitur"
                          aria-label={`Hapus fitur ${idx + 1}`}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Akses Demo Produk */}
              <div className="space-y-3.5 rounded-xl border border-[#E6E8EC] bg-[#FAFAFB] p-4 dark:border-slate-800 dark:bg-slate-800/40">
                <div>
                  <div className="text-xs font-semibold text-[#1D2129] dark:text-white">
                    Akses Demo Produk (Opsional)
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Sediakan tautan dan akun demo agar calon klien dapat mencoba produk secara langsung.
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium">Link Demo</label>
                  <div className="mt-1 flex gap-2">
                    <input
                      type="url"
                      value={pDemoUrl}
                      onChange={(e) => setPDemoUrl(e.target.value)}
                      placeholder="https://demo.domain.com"
                      className="min-w-0 flex-1 rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
                    />
                    {/^https?:\/\//i.test(pDemoUrl.trim()) && (
                      <a
                        href={pDemoUrl.trim()}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium text-[#1677FF] hover:bg-[#E6F4FF] dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-blue-950/40"
                        title="Buka Link Demo"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>Uji Link</span>
                      </a>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div>
                    <label className="block text-xs font-medium">Username</label>
                    <input
                      type="text"
                      value={pDemoUsername}
                      onChange={(e) => setPDemoUsername(e.target.value)}
                      placeholder="Masukkan username demo"
                      autoComplete="off"
                      className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium">Password</label>
                    <div className="relative mt-1">
                      <input
                        type={showDemoPassword ? 'text' : 'password'}
                        value={pDemoPassword}
                        onChange={(e) => setPDemoPassword(e.target.value)}
                        placeholder="Masukkan password demo"
                        autoComplete="new-password"
                        className="w-full rounded-lg border border-[#E6E8EC] bg-white py-2 pl-3 pr-10 text-sm dark:border-slate-700 dark:bg-slate-900"
                      />
                      <button
                        type="button"
                        onClick={() => setShowDemoPassword((prev) => !prev)}
                        className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                        aria-label={showDemoPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                      >
                        {showDemoPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2 border-t border-[#E6E8EC] pt-4 dark:border-slate-800">
                <button
                  type="button"
                  onClick={backToProductList}
                  className="rounded-lg border border-[#E6E8EC] px-4 py-2 text-xs font-medium hover:bg-[#F5F6F8] dark:border-slate-700 dark:hover:bg-slate-800"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingProduct || uploadingThumb || uploadingGallery}
                  className="rounded-lg bg-[#1677FF] px-5 py-2 text-xs font-semibold text-white hover:bg-[#0958D9] disabled:opacity-60"
                >
                  {savingProduct ? 'Menyimpan...' : 'Simpan Produk'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    );
  }

  if (section === 'products') {
    return (
      <div className="space-y-4">
        <PageFilterBar
          searchQuery={prodSearch}
          onSearchChange={setProdSearch}
          searchPlaceholder="Cari nama produk, kategori, atau lini bisnis..."
          pageSize={prodPageSize}
          onPageSizeChange={setProdPageSize}
          filters={
            <>
              <select
                value={prodLine}
                onChange={(e) => setProdLine(e.target.value as 'all' | BusinessLineKey)}
                className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="all">Semua Lini Bisnis</option>
                {businessLines.map((bl) => (
                  <option key={bl.id} value={bl.key}>
                    {bl.name}
                  </option>
                ))}
              </select>
              <select
                value={prodStatus}
                onChange={(e) => setProdStatus(e.target.value as 'all' | 'active' | 'inactive')}
                className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="all">Semua Status</option>
                <option value="active">Aktif di Katalog</option>
                <option value="inactive">Nonaktif</option>
              </select>
            </>
          }
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={openNewProductPage}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1677FF] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0958D9] whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Tambah Produk</span>
          </button>

          <div className="font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
            Menampilkan {filteredProducts.length} produk
          </div>
        </div>

        <div className="overflow-hidden rounded-xl border border-[#E6E8EC] bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E6E8EC] bg-[#FAFAFB] text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-3 font-medium">Produk</th>
                  <th className="px-4 py-3 font-medium">Lini Bisnis</th>
                  <th className="px-4 py-3 text-right font-medium">Harga Jual</th>
                  <th className="px-4 py-3 text-right font-medium">Estimasi HPP</th>
                  <th className="px-4 py-3 text-right font-medium">Komisi Partner</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 text-right font-medium">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
                {filteredProducts.map((p) => (
                  <tr key={p.id} className="hover:bg-[#FAFAFB] dark:hover:bg-slate-800/30">
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-3">
                        {isSafeMediaUrl(p.thumbnailUrl) ? (
                          <img
                            src={p.thumbnailUrl}
                            alt={p.name}
                            referrerPolicy="no-referrer"
                            className="h-10 w-14 shrink-0 rounded-md border border-[#E6E8EC] object-cover dark:border-slate-700"
                          />
                        ) : (
                          <div className="flex h-10 w-14 shrink-0 items-center justify-center rounded-md border border-[#E6E8EC] bg-[#F5F6F8] text-slate-400 dark:border-slate-700 dark:bg-slate-800">
                            <ImageIcon className="h-4 w-4" />
                          </div>
                        )}
                        <div>
                          <div className="font-semibold text-[#1D2129] dark:text-white">
                            {p.name}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {p.sku ? `${p.sku} · ` : ''}
                            {p.category} · {p.deliveryDays}
                            {p.trackStock ? ` · Stok: ${p.stock ?? 0} unit` : ''}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 font-medium">{p.businessLineName}</td>
                    <td className="px-4 py-3 text-right">
                      <div className="font-mono-tabular font-semibold">
                        {formatRupiah(p.price)}
                        {getBillingSchemeSuffix(p.billingScheme)}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {getBillingSchemeLabel(p.billingScheme)}
                      </div>
                    </td>
                    <td className="font-mono-tabular px-4 py-3 text-right text-slate-500">
                      {formatRupiah(p.baseCost)}
                    </td>
                    <td className="font-mono-tabular px-4 py-3 text-right">
                      {p.partnerCommissionPct}%
                    </td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => handleToggleProductActive(p)}
                        className={`text-xs font-medium ${
                          p.isActive ? 'text-[#52C41A]' : 'text-slate-400'
                        }`}
                      >
                        {p.isActive ? 'Aktif di Katalog' : 'Nonaktif'}
                      </button>
                    </td>
                    <td className="px-5 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openDetailProduct(p)}
                          className="rounded-md border border-[#E6E8EC] p-1.5 text-slate-600 transition-colors hover:bg-[#F5F6F8] hover:text-[#1677FF] dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                          title={`Detail ${p.name}`}
                          aria-label={`Detail ${p.name}`}
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditProductPage(p)}
                          className="rounded-md border border-[#E6E8EC] p-1.5 text-slate-600 transition-colors hover:bg-[#F5F6F8] hover:text-[#1677FF] dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                          title={`Ubah ${p.name}`}
                          aria-label={`Ubah ${p.name}`}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        {currentUser.role === 'super_admin' && (
                          <button
                            type="button"
                            onClick={() => handleDeleteProduct(p.id, p.name)}
                            className="rounded-md border border-[#E6E8EC] p-1.5 text-slate-400 transition-colors hover:border-red-300 hover:bg-red-50 hover:text-red-600 dark:border-slate-700 dark:hover:border-red-800 dark:hover:bg-red-950/30"
                            title={`Hapus ${p.name}`}
                            aria-label={`Hapus ${p.name}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {detailProduct &&
          (() => {
            const detailImages = Array.from(
              new Set(
                [detailProduct.thumbnailUrl, ...(detailProduct.galleryUrls || [])].filter((u) =>
                  isSafeMediaUrl(u),
                ),
              ),
            );
            const activeImg = detailActiveImage && detailImages.includes(detailActiveImage)
              ? detailActiveImage
              : detailImages[0] || '';
            const safeDemoHref =
              detailProduct.demoUrl && /^https?:\/\//i.test(detailProduct.demoUrl.trim())
                ? detailProduct.demoUrl.trim()
                : '';
            const hasDemo = Boolean(
              safeDemoHref || detailProduct.demoUsername || detailProduct.demoPassword,
            );
            const estimatedMargin = Math.max(0, detailProduct.price - detailProduct.baseCost);

            return (
              <div
                className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[1px]"
                onClick={() => setDetailProduct(null)}
              >
                <div
                  role="dialog"
                  aria-modal="true"
                  aria-label={`Detail ${detailProduct.name}`}
                  onClick={(e) => e.stopPropagation()}
                  className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[#E6E8EC] bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="flex items-start justify-between gap-4 border-b border-[#E6E8EC] px-6 py-4 dark:border-slate-800">
                    <div className="min-w-0">
                      <h3 className="truncate text-base font-bold text-[#1D2129] dark:text-white">
                        {detailProduct.name}
                      </h3>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-medium text-[#1D2129] dark:text-slate-200">
                          {detailProduct.businessLineName}
                        </span>
                        <span>·</span>
                        <span>{detailProduct.category}</span>
                        <span>·</span>
                        <span>{getBillingSchemeLabel(detailProduct.billingScheme)}</span>
                        <span>·</span>
                        <span
                          className={`font-medium ${
                            detailProduct.isActive ? 'text-[#52C41A]' : 'text-slate-400'
                          }`}
                        >
                          {detailProduct.isActive ? 'Aktif di Katalog' : 'Nonaktif'}
                        </span>
                        {detailProduct.sku && (
                          <>
                            <span>·</span>
                            <span className="font-mono-tabular text-slate-600 dark:text-slate-300">
                              SKU: {detailProduct.sku}
                            </span>
                          </>
                        )}
                        {detailProduct.trackStock && (
                          <>
                            <span>·</span>
                            <span className="font-mono-tabular font-semibold text-[#1677FF]">
                              Stok: {detailProduct.stock ?? 0} unit
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setDetailProduct(null)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-[#F5F6F8] hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                      aria-label="Tutup detail produk"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
                    {/* Preview Foto & Gallery */}
                    <div className="space-y-2.5">
                      <div className="relative aspect-[16/9] w-full overflow-hidden rounded-xl border border-[#E6E8EC] bg-[#F5F6F8] dark:border-slate-800 dark:bg-slate-800/60">
                        {activeImg ? (
                          <img
                            src={activeImg}
                            alt={detailProduct.name}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 text-slate-400">
                            <ImageIcon className="h-8 w-8" />
                            <span className="text-xs">Belum ada foto produk</span>
                          </div>
                        )}
                      </div>
                      {detailImages.length > 1 && (
                        <div className="flex gap-2 overflow-x-auto pb-1">
                          {detailImages.map((imgUrl, idx) => (
                            <button
                              key={`${imgUrl}-${idx}`}
                              type="button"
                              onClick={() => setDetailActiveImage(imgUrl)}
                              className={`h-14 w-20 shrink-0 overflow-hidden rounded-lg border-2 transition-colors ${
                                activeImg === imgUrl
                                  ? 'border-[#1677FF]'
                                  : 'border-[#E6E8EC] opacity-80 hover:opacity-100 dark:border-slate-700'
                              }`}
                            >
                              <img
                                src={imgUrl}
                                alt={`${detailProduct.name} ${idx + 1}`}
                                referrerPolicy="no-referrer"
                                className="h-full w-full object-cover"
                              />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Ringkasan Harga & Operasional */}
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      <div className="rounded-xl border border-[#E6E8EC] bg-[#FAFAFB] p-3 dark:border-slate-800 dark:bg-slate-800/40">
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Harga Jual ({getBillingSchemeLabel(detailProduct.billingScheme)})
                        </div>
                        <div className="font-mono-tabular mt-1 text-sm font-bold text-[#1D2129] dark:text-white">
                          {formatRupiah(detailProduct.price)}
                          {getBillingSchemeSuffix(detailProduct.billingScheme)}
                        </div>
                      </div>
                      <div className="rounded-xl border border-[#E6E8EC] bg-[#FAFAFB] p-3 dark:border-slate-800 dark:bg-slate-800/40">
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Estimasi HPP
                        </div>
                        <div className="font-mono-tabular mt-1 text-sm font-semibold text-slate-700 dark:text-slate-200">
                          {formatRupiah(detailProduct.baseCost)}
                        </div>
                      </div>
                      <div className="rounded-xl border border-[#E6E8EC] bg-[#FAFAFB] p-3 dark:border-slate-800 dark:bg-slate-800/40">
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Margin / Komisi
                        </div>
                        <div className="font-mono-tabular mt-1 text-sm font-semibold text-[#1D2129] dark:text-white">
                          {formatRupiah(estimatedMargin)}
                        </div>
                        <div className="font-mono-tabular text-[10px] text-slate-500">
                          Komisi partner: {detailProduct.partnerCommissionPct}%
                        </div>
                      </div>
                      <div className="rounded-xl border border-[#E6E8EC] bg-[#FAFAFB] p-3 dark:border-slate-800 dark:bg-slate-800/40">
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Estimasi Pengerjaan
                        </div>
                        <div className="mt-1 text-sm font-semibold text-[#1D2129] dark:text-white">
                          {detailProduct.deliveryDays || '-'}
                        </div>
                      </div>
                    </div>

                    {/* Ringkasan / Deskripsi */}
                    <div className="space-y-1.5">
                      <div className="text-xs font-semibold text-[#1D2129] dark:text-white">
                        Ringkasan Produk
                      </div>
                      <p className="whitespace-pre-line text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                        {detailProduct.summary || 'Belum ada ringkasan produk.'}
                      </p>
                    </div>

                    {/* Daftar Fitur */}
                    <div className="space-y-2">
                      <div className="text-xs font-semibold text-[#1D2129] dark:text-white">
                        Daftar Fitur ({detailProduct.features?.length || 0})
                      </div>
                      {detailProduct.features && detailProduct.features.length > 0 ? (
                        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          {detailProduct.features.map((feat, idx) => (
                            <li
                              key={`${feat}-${idx}`}
                              className="flex items-start gap-2 rounded-lg border border-[#E6E8EC] bg-[#FAFAFB] px-3 py-2 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-200"
                            >
                              <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#52C41A]" />
                              <span>{feat}</span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-xs text-slate-400">Belum ada fitur yang ditambahkan.</p>
                      )}
                    </div>

                    {/* Akses Demo Produk */}
                    {hasDemo && (
                      <div className="space-y-3 rounded-xl border border-[#E6E8EC] bg-[#FAFAFB] p-4 dark:border-slate-800 dark:bg-slate-800/40">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="text-xs font-semibold text-[#1D2129] dark:text-white">
                            Akses Demo Produk
                          </div>
                          {safeDemoHref && (
                            <a
                              href={safeDemoHref}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1677FF] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0958D9]"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                              <span>Buka Demo</span>
                            </a>
                          )}
                        </div>
                        {safeDemoHref && (
                          <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                            {safeDemoHref}
                          </div>
                        )}
                        {(detailProduct.demoUsername || detailProduct.demoPassword) && (
                          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                            {detailProduct.demoUsername && (
                              <div className="flex items-center justify-between gap-2 rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900">
                                <div className="min-w-0">
                                  <div className="text-[10px] text-slate-400">Username</div>
                                  <div className="truncate font-mono text-xs font-medium text-[#1D2129] dark:text-white">
                                    {detailProduct.demoUsername}
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleCopyDetailField('username', detailProduct.demoUsername || '')
                                  }
                                  className="shrink-0 rounded-md border border-[#E6E8EC] p-1.5 text-slate-500 hover:bg-[#F5F6F8] hover:text-[#1677FF] dark:border-slate-700 dark:hover:bg-slate-800"
                                  title="Salin username"
                                  aria-label="Salin username"
                                >
                                  {detailCopiedField === 'username' ? (
                                    <Check className="h-3.5 w-3.5 text-[#52C41A]" />
                                  ) : (
                                    <Copy className="h-3.5 w-3.5" />
                                  )}
                                </button>
                              </div>
                            )}
                            {detailProduct.demoPassword && (
                              <div className="flex items-center justify-between gap-2 rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900">
                                <div className="min-w-0">
                                  <div className="text-[10px] text-slate-400">Password</div>
                                  <div className="truncate font-mono text-xs font-medium text-[#1D2129] dark:text-white">
                                    {detailShowPassword
                                      ? detailProduct.demoPassword
                                      : '••••••••'}
                                  </div>
                                </div>
                                <div className="flex shrink-0 items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => setDetailShowPassword((v) => !v)}
                                    className="rounded-md border border-[#E6E8EC] p-1.5 text-slate-500 hover:bg-[#F5F6F8] hover:text-[#1677FF] dark:border-slate-700 dark:hover:bg-slate-800"
                                    title={
                                      detailShowPassword ? 'Sembunyikan password' : 'Tampilkan password'
                                    }
                                    aria-label={
                                      detailShowPassword ? 'Sembunyikan password' : 'Tampilkan password'
                                    }
                                  >
                                    {detailShowPassword ? (
                                      <EyeOff className="h-3.5 w-3.5" />
                                    ) : (
                                      <Eye className="h-3.5 w-3.5" />
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleCopyDetailField('password', detailProduct.demoPassword || '')
                                    }
                                    className="rounded-md border border-[#E6E8EC] p-1.5 text-slate-500 hover:bg-[#F5F6F8] hover:text-[#1677FF] dark:border-slate-700 dark:hover:bg-slate-800"
                                    title="Salin password"
                                    aria-label="Salin password"
                                  >
                                    {detailCopiedField === 'password' ? (
                                      <Check className="h-3.5 w-3.5 text-[#52C41A]" />
                                    ) : (
                                      <Copy className="h-3.5 w-3.5" />
                                    )}
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-end gap-2 border-t border-[#E6E8EC] bg-[#FAFAFB] px-6 py-3.5 dark:border-slate-800 dark:bg-slate-900">
                    <button
                      type="button"
                      onClick={() => setDetailProduct(null)}
                      className="rounded-lg border border-[#E6E8EC] bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-[#F5F6F8] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      Tutup
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const target = detailProduct;
                        setDetailProduct(null);
                        openEditProductPage(target);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#1677FF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0958D9]"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      <span>Ubah Produk</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })()}
      </div>
    );
  }

  if (section === 'media') {
    return (
      <div className="space-y-4">
        <PageFilterBar
          searchQuery={mediaSearch}
          onSearchChange={setMediaSearch}
          searchPlaceholder="Cari nama file media atau pengunggah..."
          pageSize={mediaPageSize}
          onPageSizeChange={setMediaPageSize}
          filters={
            <select
              value={mediaFilterScope}
              onChange={(e) =>
                setMediaFilterScope(
                  e.target.value as 'all' | 'product' | 'brand' | 'payment_proof',
                )
              }
              className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="all">Semua Kategori</option>
              <option value="product">Aset Produk</option>
              <option value="brand">Aset Brand</option>
              <option value="payment_proof">Bukti Bayar</option>
            </select>
          }
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#1677FF] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0958D9]">
              <Upload className="h-3.5 w-3.5" />
              <span>{uploadingMedia ? 'Mengunggah...' : 'Unggah Media'}</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif,image/avif,image/heic,image/heif,.heic,.heif,application/pdf"
                className="hidden"
                disabled={uploadingMedia}
                onChange={handleMediaUpload}
              />
            </label>

            <select
              value={mediaScope}
              onChange={(e) =>
                setMediaScope(e.target.value as 'product' | 'brand' | 'payment_proof')
              }
              className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
            >
              <option value="product">Tujuan: Aset Produk</option>
              <option value="brand">Tujuan: Aset Brand</option>
              <option value="payment_proof">Tujuan: Bukti Bayar</option>
            </select>
          </div>

          <div className="font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
            Menampilkan {filteredMedia.length} file
          </div>
        </div>

        {mediaUploadError && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
            {mediaUploadError}
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {filteredMedia.map((asset) => (
            <div
              key={asset.id}
              className="overflow-hidden rounded-xl border border-[#E6E8EC] bg-white dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="aspect-[4/3] bg-[#F5F6F8] dark:bg-slate-800">
                {asset.mimeType.startsWith('image/') ? (
                  <img
                    src={asset.url}
                    alt={asset.originalName}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full items-center justify-center text-xs text-slate-500">
                    Dokumen PDF
                  </div>
                )}
              </div>
              <div className="p-3.5">
                <div className="truncate text-xs font-semibold text-[#1D2129] dark:text-white">
                  {asset.originalName}
                </div>
                <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400">
                  <span>
                    {asset.storageProvider === 'r2'
                      ? 'Cloudflare R2'
                      : asset.storageProvider === 'supabase_storage'
                        ? 'Supabase Storage'
                        : 'Lokal'}{' '}
                    · {Math.round(asset.sizeBytes / 1024)} KB
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(asset.url);
                      setCopiedUrl(asset.id);
                      setTimeout(() => setCopiedUrl(null), 1500);
                    }}
                    className="inline-flex items-center gap-1 font-medium text-[#1677FF] hover:underline"
                  >
                    {copiedUrl === asset.id ? (
                      <>
                        <Check className="h-3 w-3" /> Tersalin
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" /> Salin URL
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (section === 'notifications') {
    return (
      <div className="space-y-4">
        <PageFilterBar
          searchQuery={notifSearch}
          onSearchChange={setNotifSearch}
          searchPlaceholder="Cari nama penerima, nomor WhatsApp, invoice, atau isi pesan..."
          dateFrom={notifDateFrom}
          dateTo={notifDateTo}
          onDateFromChange={setNotifDateFrom}
          onDateToChange={setNotifDateTo}
          pageSize={notifPageSize}
          onPageSizeChange={setNotifPageSize}
          filters={
            <select
              value={notifStatus}
              onChange={(e) =>
                setNotifStatus(e.target.value as 'all' | 'sent' | 'simulated' | 'failed')
              }
              className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="all">Semua Status</option>
              <option value="sent">Terkirim (Fonnte)</option>
              <option value="simulated">Simulasi Preview</option>
              <option value="failed">Gagal</option>
            </select>
          }
        />

        <form
          onSubmit={handleSendManualWa}
          className="rounded-xl border border-[#E6E8EC] bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
            <input
              type="tel"
              required
              value={waPhone}
              onChange={(e) => setWaPhone(e.target.value)}
              placeholder="Nomor WhatsApp (0812...)"
              className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <input
              type="text"
              value={waRecipient}
              onChange={(e) => setWaRecipient(e.target.value)}
              placeholder="Nama Penerima"
              className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <input
              type="text"
              required
              value={waMsg}
              onChange={(e) => setWaMsg(e.target.value)}
              placeholder="Isi pesan WhatsApp manual..."
              className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <button
              type="submit"
              disabled={sendingWa}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1677FF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0958D9] disabled:opacity-60 whitespace-nowrap"
            >
              <Send className="h-3.5 w-3.5" />
              <span>{sendingWa ? 'Mengirim...' : 'Kirim WhatsApp'}</span>
            </button>
          </div>
        </form>

        <div className="overflow-hidden rounded-xl border border-[#E6E8EC] bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E6E8EC] bg-[#FAFAFB] text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-3 font-medium">Waktu</th>
                  <th className="px-4 py-3 font-medium">Tujuan</th>
                  <th className="px-4 py-3 font-medium">Ref Invoice</th>
                  <th className="px-4 py-3 font-medium">Isi Pesan</th>
                  <th className="px-5 py-3 font-medium">Status Pengiriman</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
                {filteredNotifications.map((n) => (
                  <tr key={n.id} className="hover:bg-[#FAFAFB] dark:hover:bg-slate-800/30">
                    <td className="font-mono-tabular px-5 py-3 whitespace-nowrap text-slate-500">
                      {formatDateTime(n.createdAt)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium">{n.recipientName}</div>
                      <div className="font-mono-tabular text-[11px] text-slate-400">
                        +{n.recipientPhone}
                      </div>
                    </td>
                    <td className="font-mono-tabular px-4 py-3 text-slate-500">
                      {n.invoiceNumber || '-'}
                    </td>
                    <td className="max-w-md px-4 py-3 text-slate-600 dark:text-slate-300">
                      <div className="line-clamp-2 whitespace-pre-line">{n.message}</div>
                    </td>
                    <td className="px-5 py-3">
                      <div
                        className={`font-medium ${
                          n.status === 'sent'
                            ? 'text-[#52C41A]'
                            : n.status === 'failed'
                              ? 'text-[#FF4D4F]'
                              : 'text-[#1677FF]'
                        }`}
                      >
                        {n.status === 'sent'
                          ? 'Terkirim (Fonnte)'
                          : n.status === 'failed'
                            ? 'Gagal'
                            : 'Simulasi Preview'}
                      </div>
                      <div className="text-[11px] text-slate-400 line-clamp-1">
                        {n.providerResponse}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  if (section === 'users') {
    return (
      <UsersManagementSection
        authToken={authToken}
        currentUser={currentUser}
        users={users}
        businessLines={businessLines}
        userRoute={userRoute}
        onUserRouteChange={onUserRouteChange}
        onRefresh={onRefresh}
      />
    );
  }

  // Infrastructure & Supabase Schema Reference
  const webhookBaseUrl =
    getApiBaseUrl() || (typeof window !== 'undefined' ? window.location.origin : '');
  const wpWebhookUrl = webhookBaseUrl
    ? `${webhookBaseUrl}/api/webhooks/wordpress/queinvite`
    : '/api/webhooks/wordpress/queinvite';
  const wpUsersWebhookUrl = webhookBaseUrl
    ? `${webhookBaseUrl}/api/webhooks/wordpress/users`
    : '/api/webhooks/wordpress/users';
  const wpPhpSnippet = `// Paste di plugin Code Snippets (tanpa tag <?php)
// Pilih tipe: PHP  |  Pilih lokasi: Run snippet everywhere
// Ganti ISI_DENGAN_WP_WEBHOOK_SECRET dengan nilai WP_WEBHOOK_SECRET di server.
if (!defined('QUEINVITE_WP_WEBHOOK_SECRET')) {
  define('QUEINVITE_WP_WEBHOOK_SECRET', 'ISI_DENGAN_WP_WEBHOOK_SECRET');
}

// 1. Otomatis buat SO (Confirmed), terbitkan Invoice & kirim WA saat undangan dipublish
//    + abaikan kategori Salespage, Tema Undangan, dan Demo
//    + simpan meta tagihan, tampilkan notice di editor & kolom "Tagihan" di Semua Pos
if (!function_exists('queinvite_normalize_cat')) {
  function queinvite_normalize_cat($val) {
    $s = strtolower((string) $val);
    $s = preg_replace('/[-_]+/', ' ', $s);
    $s = preg_replace('/[^a-z0-9\\s]/', '', $s);
    return trim(preg_replace('/\\s+/', ' ', $s));
  }
}

if (!function_exists('queinvite_dispatch_post_invoice')) {
  function queinvite_dispatch_post_invoice($post_id, $force = false) {
    $post = get_post($post_id);
    if (!$post || $post->post_status !== 'publish') return;
    if (wp_is_post_revision($post_id) || wp_is_post_autosave($post_id)) return;

    $allowed_types = ['post', 'invitation', 'invitations', 'undangan', 'wedding'];
    if (!in_array($post->post_type, $allowed_types, true)) return;

    // Cegah kirim ulang jika invoice sudah tersimpan (kecuali dipaksa klik Kirim Ulang)
    $existing_inv = get_post_meta($post_id, '_mcd_invoice_number', true);
    if ($existing_inv && !$force) return;

    $post_categories = [];
    $post_category_slugs = [];
    $taxonomies = ($post->post_type === 'post')
      ? ['category']
      : array_values(array_filter(
          get_object_taxonomies($post->post_type, 'names'),
          function ($tax) {
            return !in_array($tax, ['post_tag', 'post_format', 'language', 'term_language'], true) && is_taxonomy_hierarchical($tax);
          }
        ));
    foreach ($taxonomies as $tax) {
      $terms = get_the_terms($post->ID, $tax);
      if (!empty($terms) && !is_wp_error($terms)) {
        foreach ($terms as $term) {
          $post_categories[] = html_entity_decode($term->name, ENT_QUOTES, 'UTF-8');
          $post_category_slugs[] = $term->slug;
        }
      }
    }
    $post_categories = array_values(array_unique($post_categories));
    $post_category_slugs = array_values(array_unique($post_category_slugs));

    // Daftar kategori yang diabaikan (tidak dibuatkan tagihan)
    $ignored_cats = ['salespage', 'sales page', 'tema undangan', 'demo'];
    foreach (array_merge($post_categories, $post_category_slugs) as $cat_label) {
      if (in_array(queinvite_normalize_cat($cat_label), $ignored_cats, true)) {
        update_post_meta($post_id, '_mcd_invoice_status', 'ignored');
        update_post_meta($post_id, '_mcd_invoice_message', 'Kategori diabaikan: ' . $cat_label);
        return;
      }
    }

    $title = trim(html_entity_decode(get_the_title($post), ENT_QUOTES, 'UTF-8'));
    if ($title === '') {
      update_post_meta($post_id, '_mcd_invoice_status', 'error');
      update_post_meta($post_id, '_mcd_invoice_message', 'Judul postingan kosong; isi judul lalu klik Kirim Ulang.');
      set_transient('mcd_inv_notice_' . $post_id, ['type' => 'error', 'text' => 'Tagihan gagal: judul postingan masih kosong.'], 60);
      return;
    }

    $author = get_userdata($post->post_author);
    $payload = [
      'post_id'             => (string) $post->ID,
      'post_type'           => (string) $post->post_type,
      'post_title'          => $title,
      'post_url'            => get_permalink($post),
      'post_status'         => (string) $post->post_status,
      'post_date'           => get_the_date('Y-m-d', $post),
      'post_categories'     => $post_categories,
      'post_category_slugs' => $post_category_slugs,
      'author_email'        => $author ? $author->user_email : '',
      'author_username'     => $author ? $author->user_login : '',
    ];

    $res = wp_remote_post('${wpWebhookUrl}', [
      'timeout'  => 12,
      'blocking' => true,
      'headers'  => [
        'Content-Type'     => 'application/json',
        'X-Webhook-Secret' => QUEINVITE_WP_WEBHOOK_SECRET,
      ],
      'body' => wp_json_encode($payload),
    ]);

    if (is_wp_error($res)) {
      $err = $res->get_error_message();
      update_post_meta($post_id, '_mcd_invoice_status', 'error');
      update_post_meta($post_id, '_mcd_invoice_message', $err);
      set_transient('mcd_inv_notice_' . $post_id, ['type' => 'error', 'text' => 'Gagal menghubungi server tagihan: ' . $err], 60);
      return;
    }

    $code = wp_remote_retrieve_response_code($res);
    $raw_body = wp_remote_retrieve_body($res);
    $data = json_decode($raw_body, true);

    if ($code < 200 || $code >= 300) {
      $err = isset($data['error']) ? $data['error'] : ('HTTP ' . $code . ': ' . wp_trim_words(wp_strip_all_tags($raw_body), 20));
      update_post_meta($post_id, '_mcd_invoice_status', 'error');
      update_post_meta($post_id, '_mcd_invoice_message', $err);
      set_transient('mcd_inv_notice_' . $post_id, ['type' => 'error', 'text' => 'Tagihan gagal (HTTP ' . $code . '): ' . $err], 60);
      return;
    }

    if (!empty($data['skipped'])) {
      $reason = isset($data['reason']) ? $data['reason'] : 'Dilewati oleh server.';
      update_post_meta($post_id, '_mcd_invoice_status', 'ignored');
      update_post_meta($post_id, '_mcd_invoice_message', $reason);
      return;
    }

    if (!empty($data['salesInvoice']['invoiceNumber'])) {
      $inv_num = sanitize_text_field($data['salesInvoice']['invoiceNumber']);
      $inv_total = isset($data['salesInvoice']['totalAmount']) ? (float) $data['salesInvoice']['totalAmount'] : 0;
      $pay_url = isset($data['salesInvoice']['payUrl']) ? esc_url_raw($data['salesInvoice']['payUrl']) : '';
      $so_num = isset($data['salesOrder']['soNumber']) ? sanitize_text_field($data['salesOrder']['soNumber']) : '';

      update_post_meta($post_id, '_mcd_invoice_status', 'unpaid');
      update_post_meta($post_id, '_mcd_invoice_number', $inv_num);
      update_post_meta($post_id, '_mcd_invoice_total', $inv_total);
      update_post_meta($post_id, '_mcd_pay_url', $pay_url);
      update_post_meta($post_id, '_mcd_so_number', $so_num);
      update_post_meta($post_id, '_mcd_invoice_message', isset($data['message']) ? sanitize_text_field($data['message']) : 'Tagihan terbit.');

      set_transient(
        'mcd_inv_notice_' . $post_id,
        [
          'type' => 'success',
          'text' => 'Tagihan otomatis terbit: ' . $inv_num . ($so_num ? ' (' . $so_num . ')' : '') . ' · Rp ' . number_format($inv_total, 0, ',', '.'),
          'pay_url' => $pay_url,
        ],
        60
      );
    }
  }
}

add_action('wp_after_insert_post', function ($post_id, $post, $update, $post_before) {
  if (!$post || $post->post_status !== 'publish') return;
  if ($post_before && $post_before->post_status === 'publish') return;
  queinvite_dispatch_post_invoice($post_id, false);
}, 20, 4);

// Aksi manual "Kirim Ulang / Terbitkan Tagihan" dari WP Admin (terproteksi nonce)
add_action('admin_post_queinvite_resend_invoice', function () {
  $post_id = isset($_GET['post_id']) ? (int) $_GET['post_id'] : 0;
  if (!$post_id || !current_user_can('edit_post', $post_id)) {
    wp_die('Akses ditolak.');
  }
  check_admin_referer('queinvite_resend_' . $post_id);
  queinvite_dispatch_post_invoice($post_id, true);
  $ref = wp_get_referer() ?: admin_url('edit.php');
  wp_safe_redirect($ref);
  exit;
});

// Notice status tagihan di atas editor Pos setelah klik Terbitkan
add_action('admin_notices', function () {
  if (!is_admin()) return;
  $screen = function_exists('get_current_screen') ? get_current_screen() : null;
  if (!$screen || $screen->base !== 'post' || empty($_GET['post'])) return;

  $post_id = (int) $_GET['post'];
  $notice = get_transient('mcd_inv_notice_' . $post_id);
  if ($notice && is_array($notice)) {
    delete_transient('mcd_inv_notice_' . $post_id);
    $cls = ($notice['type'] === 'success') ? 'notice-success' : 'notice-error';
    echo '<div class="notice ' . $cls . ' is-dismissible"><p><strong>' . esc_html($notice['text']) . '</strong>';
    if (!empty($notice['pay_url'])) {
      echo ' &nbsp; <a href="' . esc_url($notice['pay_url']) . '" target="_blank" rel="noopener">Lihat Link Bayar &rarr;</a>';
    }
    echo '</p></div>';
    return;
  }

  $status = get_post_meta($post_id, '_mcd_invoice_status', true);
  if ($status === 'error') {
    $msg = get_post_meta($post_id, '_mcd_invoice_message', true);
    $resend_url = wp_nonce_url(
      admin_url('admin-post.php?action=queinvite_resend_invoice&post_id=' . $post_id),
      'queinvite_resend_' . $post_id
    );
    echo '<div class="notice notice-error"><p><strong>Tagihan belum terbit:</strong> ' . esc_html($msg) . ' &nbsp; <a href="' . esc_url($resend_url) . '" class="button button-small">Kirim Ulang Tagihan</a></p></div>';
  }
});

// Kolom "Tagihan" di halaman WP Admin -> Pos -> Semua Pos
add_filter('manage_post_posts_columns', function ($columns) {
  $columns['mcd_invoice'] = 'Tagihan';
  return $columns;
});
add_action('manage_post_posts_custom_column', function ($column, $post_id) {
  if ($column !== 'mcd_invoice') return;
  $post_status = get_post_status($post_id);
  $status = get_post_meta($post_id, '_mcd_invoice_status', true);
  $inv_num = get_post_meta($post_id, '_mcd_invoice_number', true);
  $inv_total = (float) get_post_meta($post_id, '_mcd_invoice_total', true);
  $so_num = get_post_meta($post_id, '_mcd_so_number', true);
  $pay_url = get_post_meta($post_id, '_mcd_pay_url', true);
  $msg = get_post_meta($post_id, '_mcd_invoice_message', true);

  if ($inv_num) {
    echo '<strong>' . esc_html($inv_num) . '</strong>';
    if ($inv_total > 0) {
      echo '<br><span style="color:#555;">Rp ' . esc_html(number_format($inv_total, 0, ',', '.')) . '</span>';
    }
    if ($so_num) {
      echo '<br><span style="color:#888;font-size:11px;">' . esc_html($so_num) . '</span>';
    }
    if ($pay_url) {
      echo '<br><a href="' . esc_url($pay_url) . '" target="_blank" rel="noopener">Link Bayar</a>';
    }
  } elseif ($status === 'ignored') {
    echo '<span style="color:#888;" title="' . esc_attr($msg) . '">Diabaikan</span>';
  } elseif ($status === 'error') {
    $resend_url = wp_nonce_url(
      admin_url('admin-post.php?action=queinvite_resend_invoice&post_id=' . $post_id),
      'queinvite_resend_' . $post_id
    );
    echo '<span style="color:#d63638;font-weight:600;" title="' . esc_attr($msg) . '">Gagal</span>';
    echo '<br><span style="color:#888;font-size:11px;">' . esc_html(wp_trim_words($msg, 8)) . '</span>';
    echo '<br><a href="' . esc_url($resend_url) . '">Kirim Ulang</a>';
  } elseif ($post_status === 'publish') {
    $resend_url = wp_nonce_url(
      admin_url('admin-post.php?action=queinvite_resend_invoice&post_id=' . $post_id),
      'queinvite_resend_' . $post_id
    );
    echo '<span style="color:#888;">Belum sinkron</span><br><a href="' . esc_url($resend_url) . '">Terbitkan Tagihan</a>';
  } else {
    echo '<span style="color:#bbb;">-</span>';
  }
}, 10, 2);

// 2. Sinkronisasi otomatis user WordPress ber-role "author" menjadi Partner (tanpa password)
if (!function_exists('queinvite_sync_single_author')) {
  function queinvite_sync_single_author($user_id) {
    $user = get_userdata($user_id);
    if (!$user || !in_array('author', (array) $user->roles, true)) return;

    $payload = [
      'wp_user_id' => (string) $user->ID,
      'email'      => $user->user_email,
      'name'       => $user->display_name ?: $user->user_login,
      'username'   => $user->user_login,
      'roles'      => array_values((array) $user->roles),
    ];

    wp_remote_post('${wpUsersWebhookUrl}', [
      'timeout'  => 10,
      'blocking' => false,
      'headers'  => [
        'Content-Type'     => 'application/json',
        'X-Webhook-Secret' => QUEINVITE_WP_WEBHOOK_SECRET,
      ],
      'body' => wp_json_encode($payload),
    ]);
  }
}
add_action('user_register', 'queinvite_sync_single_author', 10, 1);
add_action('set_user_role', 'queinvite_sync_single_author', 10, 1);

// 3. Halaman Admin WP: Tes Webhook & Sinkronisasi Batch Author lama
// Setelah kode dipasang, buka URL: /wp-admin/users.php?page=queinvite-sync-authors
add_action('admin_menu', function () {
  add_users_page(
    'Sync Partner Queinvite',
    'Sync Partner Queinvite',
    'manage_options',
    'queinvite-sync-authors',
    function () {
      if (!current_user_can('manage_options')) return;
      echo '<div class="wrap"><h1>Sinkronisasi & Tes Webhook Queinvite</h1>';

      if (isset($_POST['test_webhook']) && check_admin_referer('queinvite_sync_authors_action')) {
        $me = wp_get_current_user();
        $res = wp_remote_post('${wpWebhookUrl}', [
          'timeout' => 15,
          'headers' => [
            'Content-Type'     => 'application/json',
            'X-Webhook-Secret' => QUEINVITE_WP_WEBHOOK_SECRET,
          ],
          'body' => wp_json_encode([
            'post_id'         => 'TEST-' . time(),
            'post_type'       => 'post',
            'post_title'      => 'Tes Koneksi WeddingSaaS',
            'post_status'     => 'draft',
            'author_email'    => $me ? $me->user_email : '',
            'author_username' => $me ? $me->user_login : '',
          ]),
        ]);
        if (is_wp_error($res)) {
          echo '<div class="notice notice-error"><p>Gagal menghubungi server: ' . esc_html($res->get_error_message()) . '</p></div>';
        } else {
          $code = wp_remote_retrieve_response_code($res);
          $body = wp_remote_retrieve_body($res);
          $cls = ($code >= 200 && $code < 300) ? 'notice-success' : 'notice-error';
          echo '<div class="notice ' . $cls . '"><p><strong>HTTP ' . esc_html($code) . ':</strong> ' . esc_html($body) . '</p></div>';
        }
      }

      if (isset($_POST['run_sync']) && check_admin_referer('queinvite_sync_authors_action')) {
        $authors = get_users(['role' => 'author']);
        $users = [];
        foreach ($authors as $u) {
          $users[] = [
            'wp_user_id' => (string) $u->ID,
            'email'      => $u->user_email,
            'name'       => $u->display_name ?: $u->user_login,
            'username'   => $u->user_login,
            'roles'      => array_values((array) $u->roles),
          ];
        }
        $res = wp_remote_post('${wpUsersWebhookUrl}', [
          'timeout' => 30,
          'headers' => [
            'Content-Type'     => 'application/json',
            'X-Webhook-Secret' => QUEINVITE_WP_WEBHOOK_SECRET,
          ],
          'body' => wp_json_encode(['users' => $users]),
        ]);
        if (is_wp_error($res)) {
          echo '<div class="notice notice-error"><p>' . esc_html($res->get_error_message()) . '</p></div>';
        } else {
          $code = wp_remote_retrieve_response_code($res);
          $data = json_decode(wp_remote_retrieve_body($res), true);
          $msg = isset($data['message']) ? $data['message'] : wp_remote_retrieve_body($res);
          $cls = ($code >= 200 && $code < 300) ? 'notice-success' : 'notice-error';
          echo '<div class="notice ' . $cls . '"><p><strong>HTTP ' . esc_html($code) . ':</strong> ' . esc_html($msg) . '</p></div>';
        }
      }

      echo '<form method="post">';
      wp_nonce_field('queinvite_sync_authors_action');
      echo '<p>Klik <strong>Tes Koneksi Webhook</strong> untuk memeriksa apakah server menerima secret dan terhubung dengan benar (status <em>draft</em> tidak membuat SO).</p>';
      submit_button('Tes Koneksi Webhook', 'secondary', 'test_webhook', false);
      echo ' &nbsp; ';
      submit_button('Kirim Semua Author ke Sistem', 'primary', 'run_sync', false);
      echo '</form>';

      $post_types = get_post_types(['public' => true], 'names');
      echo '<p style="margin-top:16px;color:#555;">Post Type publik yang terdeteksi di WP ini: <code>' . esc_html(implode(', ', $post_types)) . '</code></p>';
      echo '</div>';
    }
  );
});`;

  return (
    <div className="space-y-6">

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-[#E6E8EC] bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-semibold text-slate-500">Database Utama</div>
          <div className="mt-1 font-display text-base font-bold">Supabase PostgreSQL</div>
          <div
            className={`mt-2 text-xs font-medium ${
              integrationStatus?.supabaseSyncMode === 'relational'
                ? 'text-[#52C41A]'
                : 'text-[#FAAD14]'
            }`}
          >
            {integrationStatus?.supabaseSyncMode === 'relational'
              ? 'Tabel Relasional Supabase (Aktif)'
              : integrationStatus?.supabaseSyncMode === 'snapshot'
                ? 'Snapshot JSON (Jalankan schema.sql v2)'
                : integrationStatus?.supabaseConfigured
                  ? 'Supabase Terkonfigurasi (Perlu Sinkronisasi)'
                  : 'Mode Fallback Lokal Persisten'}
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
            Env: <span className="font-mono-tabular">SUPABASE_URL</span>,{' '}
            <span className="font-mono-tabular">SUPABASE_SERVICE_ROLE_KEY</span>
            {integrationStatus?.requireSupabase ? ' · Mode Strict Aktif' : ''}
          </p>
        </div>

        <div className="rounded-xl border border-[#E6E8EC] bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-semibold text-slate-500">Penyimpanan Media</div>
          <div className="mt-1 font-display text-base font-bold">
            {integrationStatus?.activeMediaMode === 'cloudflare_r2'
              ? 'Cloudflare R2'
              : integrationStatus?.activeMediaMode === 'supabase_storage'
                ? 'Supabase Storage'
                : 'Disk Lokal (uploads/)'}
          </div>
          <div
            className={`mt-2 text-xs font-medium ${
              integrationStatus?.activeMediaMode !== 'local_uploads'
                ? 'text-[#52C41A]'
                : 'text-[#FAAD14]'
            }`}
          >
            {integrationStatus?.activeMediaMode === 'cloudflare_r2'
              ? 'Terhubung ke Bucket R2'
              : integrationStatus?.activeMediaMode === 'supabase_storage'
                ? `Bucket: ${integrationStatus.supabaseStorageBucket || 'mcd-media'}`
                : 'Mode Fallback Uploads Lokal'}
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
            Prioritas: Cloudflare R2 → Supabase Storage → Lokal
            {typeof integrationStatus?.localMediaCount === 'number' &&
            integrationStatus.localMediaCount > 0
              ? ` · ${integrationStatus.localMediaCount} file lokal belum dipindah`
              : ''}
          </p>
        </div>

        <div className="rounded-xl border border-[#E6E8EC] bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-semibold text-slate-500">Gateway Notifikasi</div>
          <div className="mt-1 font-display text-base font-bold">Fonnte WhatsApp API</div>
          <div
            className={`mt-2 text-xs font-medium ${
              integrationStatus?.fonnteConfigured ? 'text-[#52C41A]' : 'text-[#FAAD14]'
            }`}
          >
            {integrationStatus?.fonnteConfigured
              ? 'Terhubung via FONNTE_TOKEN'
              : 'Mode Simulasi Internal'}
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
            Variabel dibutuhkan: <span className="font-mono-tabular">FONNTE_TOKEN</span> (Device API Token Fonnte)
          </p>
        </div>

        <div className="rounded-xl border border-[#E6E8EC] bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-semibold text-slate-500">Integrasi Partner</div>
          <div className="mt-1 font-display text-base font-bold">WordPress Webhook</div>
          <div
            className={`mt-2 text-xs font-medium ${
              integrationStatus?.wordpressWebhookConfigured ? 'text-[#52C41A]' : 'text-[#FAAD14]'
            }`}
          >
            {integrationStatus?.wordpressWebhookConfigured
              ? 'Aktif (WP_WEBHOOK_SECRET terpasang)'
              : 'Menunggu WP_WEBHOOK_SECRET'}
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
            Otomatis terkonfirmasi, terbit{' '}
            <span className="font-medium">Invoice</span> dari produk{' '}
            <span className="font-medium">Queinvite Partner Service</span> (HET − diskon partner) &amp; kirim WA.
          </p>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-[#E6E8EC] bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E6E8EC] px-5 py-3.5 dark:border-slate-800">
          <div>
            <h2 className="font-display text-sm font-semibold">
              WordPress Queinvite Webhook (Realtime)
            </h2>
            <p className="text-xs text-slate-500">
              Setiap postingan baru berstatus publish dari Partner di WordPress otomatis dikonfirmasi, menerbitkan Invoice ke Partner, dan mengirimkan notifikasi tagihan WhatsApp.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(wpPhpSnippet);
              setCopiedWpSnippet(true);
              setTimeout(() => setCopiedWpSnippet(false), 1800);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E8EC] px-3 py-1.5 text-xs font-medium hover:bg-[#F5F6F8] dark:border-slate-700 dark:hover:bg-slate-800"
          >
            {copiedWpSnippet ? (
              <Check className="h-3.5 w-3.5 text-[#52C41A]" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            <span>{copiedWpSnippet ? 'Snippet Tersalin' : 'Salin Snippet PHP'}</span>
          </button>
        </div>
        <div className="space-y-4 p-5">
          <div>
            <div className="mb-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
              1. Endpoint Webhook Post Undangan (POST)
            </div>
            <div className="flex items-center gap-2">
              <code className="font-mono-tabular flex-1 overflow-x-auto rounded-lg border border-[#E6E8EC] bg-[#FAFAFB] px-3 py-2 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200">
                {wpWebhookUrl}
              </code>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(wpWebhookUrl);
                  setCopiedWpUrl(true);
                  setTimeout(() => setCopiedWpUrl(false), 1800);
                }}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#E6E8EC] px-3 py-2 text-xs font-medium hover:bg-[#F5F6F8] dark:border-slate-700 dark:hover:bg-slate-800"
              >
                {copiedWpUrl ? (
                  <Check className="h-3.5 w-3.5 text-[#52C41A]" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                <span>{copiedWpUrl ? 'Tersalin' : 'Salin URL'}</span>
              </button>
            </div>
          </div>

          <div>
            <div className="mb-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
              2. Endpoint Sinkronisasi User Author → Partner (POST · Single / Batch maks. 500)
            </div>
            <div className="flex items-center gap-2">
              <code className="font-mono-tabular flex-1 overflow-x-auto rounded-lg border border-[#E6E8EC] bg-[#FAFAFB] px-3 py-2 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200">
                {wpUsersWebhookUrl}
              </code>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(wpUsersWebhookUrl);
                  setCopiedWpUsersUrl(true);
                  setTimeout(() => setCopiedWpUsersUrl(false), 1800);
                }}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#E6E8EC] px-3 py-2 text-xs font-medium hover:bg-[#F5F6F8] dark:border-slate-700 dark:hover:bg-slate-800"
              >
                {copiedWpUsersUrl ? (
                  <Check className="h-3.5 w-3.5 text-[#52C41A]" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                <span>{copiedWpUsersUrl ? 'Tersalin' : 'Salin URL'}</span>
              </button>
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
              Kirim header <span className="font-mono-tabular font-medium">X-Webhook-Secret</span>{' '}
              yang sama dengan <span className="font-mono-tabular font-medium">WP_WEBHOOK_SECRET</span>{' '}
              di server. Hanya role <span className="font-medium">Author</span> yang otomatis disalin
              menjadi <span className="font-medium">Partner</span> (diskon awal 0% hingga Anda atur
              manual, role <span className="font-medium">Subscriber</span> diabaikan, password tidak
              disalin, dan duplikasi email otomatis dicegah). Pencocokan post undangan memakai urutan{' '}
              <span className="font-mono-tabular">partner_code</span> →{' '}
              <span className="font-mono-tabular">author_email</span> →{' '}
              <span className="font-mono-tabular">author_username</span>.
            </p>
          </div>
          <pre className="font-mono-tabular max-h-80 overflow-auto rounded-lg border border-[#E6E8EC] bg-[#FAFAFB] p-4 text-[11px] leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
            {wpPhpSnippet}
          </pre>

          <div className="border-t border-[#E6E8EC] pt-4 dark:border-slate-800">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Log Penerimaan Webhook Terakhir
              </div>
              <button
                type="button"
                onClick={() => void fetchWpLogs()}
                disabled={loadingWpLogs}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E8EC] px-2.5 py-1 text-[11px] font-medium hover:bg-[#F5F6F8] disabled:opacity-50 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                <RefreshCw className={`h-3 w-3 ${loadingWpLogs ? 'animate-spin' : ''}`} />
                <span>Muat Ulang</span>
              </button>
            </div>
            {wpLogs.length === 0 ? (
              <p className="text-[11px] text-slate-500">
                Belum ada permintaan webhook WordPress yang masuk ke server sejak restart terakhir.
              </p>
            ) : (
              <div className="max-h-56 overflow-auto rounded-lg border border-[#E6E8EC] dark:border-slate-800">
                <table className="w-full text-left text-[11px]">
                  <thead className="sticky top-0 border-b border-[#E6E8EC] bg-[#FAFAFB] text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                    <tr>
                      <th className="px-3 py-2 font-medium">Waktu</th>
                      <th className="px-3 py-2 font-medium">Status</th>
                      <th className="px-3 py-2 font-medium">Post / Tipe</th>
                      <th className="px-3 py-2 font-medium">Pengirim</th>
                      <th className="px-3 py-2 font-medium">Keterangan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
                    {wpLogs.map((log) => (
                      <tr key={log.id}>
                        <td className="font-mono-tabular whitespace-nowrap px-3 py-2 text-slate-500">
                          {formatDateTime(log.at)}
                        </td>
                        <td className="font-mono-tabular whitespace-nowrap px-3 py-2 font-semibold">
                          <span
                            className={
                              log.outcome === 'created' || log.outcome === 'duplicate'
                                ? 'text-[#52C41A]'
                                : log.outcome === 'skipped'
                                  ? 'text-[#FAAD14]'
                                  : 'text-[#FF4D4F]'
                            }
                          >
                            HTTP {log.statusCode}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-slate-700 dark:text-slate-200">
                          {log.postId ? `#${log.postId}` : '-'}
                          {log.postType ? ` (${log.postType})` : ''}
                          {log.postTitle ? ` · ${log.postTitle}` : ''}
                        </td>
                        <td className="px-3 py-2 text-slate-500">{log.authorEmail || '-'}</td>
                        <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                          {log.message}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>

      {currentUser.role === 'super_admin' && (
        <div className="overflow-hidden rounded-xl border border-[#E6E8EC] bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E6E8EC] px-5 py-3.5 dark:border-slate-800">
            <div>
              <h2 className="font-display text-sm font-semibold">
                Migrasi & Backup Data Supabase (Siap Import)
              </h2>
              <p className="text-xs text-slate-500">
                Unduh skema SQL v2, ekspor/impor backup JSON seluruh tabel, sinkronkan ke tabel relasional Supabase, dan pindahkan media lokal ke cloud.
              </p>
            </div>
            <div className="text-[11px] font-medium text-slate-500">
              SESSION_SECRET:{' '}
              <span
                className={
                  integrationStatus?.sessionSecretConfigured ? 'text-[#52C41A]' : 'text-[#FAAD14]'
                }
              >
                {integrationStatus?.sessionSecretConfigured ? 'Permanen' : 'Sementara (Memori)'}
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 p-5">
            <button
              type="button"
              disabled={infraBusy !== null}
              onClick={async () => {
                setInfraBusy('schema');
                try {
                  const res = await fetch(buildApiUrl('/api/integrations/supabase/schema.sql'), {
                    headers: { Authorization: `Bearer ${authToken}` },
                  });
                  if (!res.ok) throw new Error('Gagal mengunduh schema.sql.');
                  const blob = await res.blob();
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = 'mcd-supabase-schema.sql';
                  a.click();
                  URL.revokeObjectURL(url);
                } catch (err) {
                  await showAlert({
                    title: 'Gagal Mengunduh Skema',
                    message: err instanceof Error ? err.message : 'Gagal mengunduh schema.sql.',
                    variant: 'error',
                  });
                } finally {
                  setInfraBusy(null);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E8EC] px-3.5 py-2 text-xs font-medium hover:bg-[#F5F6F8] disabled:opacity-50 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Unduh schema.sql</span>
            </button>

            <button
              type="button"
              disabled={infraBusy !== null}
              onClick={async () => {
                setInfraBusy('export');
                try {
                  const res = await fetch(buildApiUrl('/api/integrations/backup/export'), {
                    headers: { Authorization: `Bearer ${authToken}` },
                  });
                  if (!res.ok) throw new Error('Gagal mengekspor backup data.');
                  const blob = await res.blob();
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `mcd-backup-${new Date().toISOString().slice(0, 10)}.json`;
                  a.click();
                  URL.revokeObjectURL(url);
                } catch (err) {
                  await showAlert({
                    title: 'Gagal Export Backup',
                    message: err instanceof Error ? err.message : 'Gagal mengekspor backup data.',
                    variant: 'error',
                  });
                } finally {
                  setInfraBusy(null);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E8EC] px-3.5 py-2 text-xs font-medium hover:bg-[#F5F6F8] disabled:opacity-50 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export Backup JSON</span>
            </button>

            <label
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#E6E8EC] px-3.5 py-2 text-xs font-medium hover:bg-[#F5F6F8] dark:border-slate-700 dark:hover:bg-slate-800 ${
                infraBusy !== null ? 'pointer-events-none opacity-50' : ''
              }`}
            >
              <Upload className="h-3.5 w-3.5" />
              <span>{infraBusy === 'import' ? 'Mengimpor...' : 'Import Backup JSON'}</span>
              <input
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={async (e: ChangeEvent<HTMLInputElement>) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  const ok = await confirm({
                    title: 'Import Backup Data?',
                    message:
                      'Seluruh data saat ini akan diganti dengan isi file backup JSON dan disinkronkan ke Supabase (jika aktif). Lanjutkan?',
                    confirmLabel: 'Ya, Import',
                    cancelLabel: 'Batal',
                    variant: 'save',
                  });
                  if (!ok) return;
                  setInfraBusy('import');
                  loading.start('Mengimpor backup data...');
                  try {
                    const formData = new FormData();
                    formData.append('file', file);
                    const data = await apiFetch<{
                      error?: string;
                      result?: { syncedTables: string[]; totalRows: number; mode: string };
                    }>('/api/integrations/backup/import', {
                      method: 'POST',
                      token: authToken,
                      body: formData,
                    });
                    await onRefresh();
                    await showAlert({
                      title: 'Import Berhasil',
                      message: `Backup berhasil diimpor (${data.result?.totalRows ?? 0} baris pada ${data.result?.syncedTables.length ?? 0} tabel, mode: ${data.result?.mode}).`,
                      variant: 'success',
                    });
                  } catch (err) {
                    loading.stop();
                    await showAlert({
                      title: 'Import Gagal',
                      message: err instanceof Error ? err.message : 'Gagal mengimpor backup.',
                      variant: 'error',
                    });
                  } finally {
                    setInfraBusy(null);
                  }
                }}
              />
            </label>

            {integrationStatus?.supabaseConfigured && (
              <button
                type="button"
                disabled={infraBusy !== null}
                onClick={async () => {
                  setInfraBusy('sync');
                  loading.start('Menyinkronkan ke tabel relasional Supabase...');
                  try {
                    const data = await apiFetch<{
                      result: { syncedTables: string[]; totalRows: number };
                    }>('/api/integrations/supabase/sync', {
                      method: 'POST',
                      token: authToken,
                    });
                    await onRefresh();
                    await showAlert({
                      title: 'Sinkronisasi Berhasil',
                      message: `${data.result.syncedTables.length} tabel (${data.result.totalRows} baris) tersimpan ke Supabase.`,
                      variant: 'success',
                    });
                  } catch (err) {
                    loading.stop();
                    await showAlert({
                      title: 'Sinkronisasi Gagal',
                      message:
                        err instanceof Error ? err.message : 'Gagal menyinkronkan ke Supabase.',
                      variant: 'error',
                    });
                  } finally {
                    setInfraBusy(null);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1677FF] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#1262d6] disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${infraBusy === 'sync' ? 'animate-spin' : ''}`} />
                <span>Sinkronkan ke Supabase</span>
              </button>
            )}

            {integrationStatus?.activeMediaMode !== 'local_uploads' &&
              (integrationStatus?.localMediaCount ?? 0) > 0 && (
                <button
                  type="button"
                  disabled={infraBusy !== null}
                  onClick={async () => {
                    setInfraBusy('media');
                    loading.start('Memindahkan media lokal ke cloud storage...');
                    try {
                      const data = await apiFetch<{
                        result: {
                          migrated: number;
                          skipped: number;
                          failed: Array<{ fileName: string; reason: string }>;
                        };
                      }>('/api/integrations/media/migrate', {
                        method: 'POST',
                        token: authToken,
                      });
                      await onRefresh();
                      await showAlert({
                        title: 'Migrasi Media Selesai',
                        message: `${data.result.migrated} file dipindah, ${data.result.skipped} dilewati, ${data.result.failed.length} gagal.`,
                        variant: data.result.failed.length > 0 ? 'info' : 'success',
                      });
                    } catch (err) {
                      loading.stop();
                      await showAlert({
                        title: 'Migrasi Media Gagal',
                        message: err instanceof Error ? err.message : 'Gagal memindahkan media.',
                        variant: 'error',
                      });
                    } finally {
                      setInfraBusy(null);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#1677FF]/40 bg-[#1677FF]/5 px-3.5 py-2 text-xs font-medium text-[#1677FF] hover:bg-[#1677FF]/10 disabled:opacity-50"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>
                    Migrasi {integrationStatus?.localMediaCount} Media Lokal ke Cloud
                  </span>
                </button>
              )}
          </div>
        </div>
      )}

      {supabaseSchemaSql && (
        <div className="overflow-hidden rounded-xl border border-[#E6E8EC] bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-[#E6E8EC] px-5 py-3.5 dark:border-slate-800">
            <div>
              <h2 className="font-display text-sm font-semibold">
                Skema SQL Supabase v2 Siap Pakai (Full Relasional + Storage + RLS)
              </h2>
              <p className="text-xs text-slate-500">
                Salin atau unduh file <span className="font-mono-tabular">supabase/schema.sql</span> lalu jalankan di Supabase SQL Editor
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(supabaseSchemaSql);
                setCopiedSql(true);
                setTimeout(() => setCopiedSql(false), 1800);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E8EC] px-3 py-1.5 text-xs font-medium hover:bg-[#F5F6F8] dark:border-slate-700"
            >
              {copiedSql ? <Check className="h-3.5 w-3.5 text-[#52C41A]" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedSql ? 'Tersalin' : 'Salin Skema SQL'}</span>
            </button>
          </div>
          <pre className="font-mono-tabular max-h-80 overflow-auto bg-[#FAFAFB] p-5 text-[11px] leading-relaxed text-slate-700 dark:bg-slate-950 dark:text-slate-300">
            {supabaseSchemaSql}
          </pre>
        </div>
      )}
    </div>
  );
}
