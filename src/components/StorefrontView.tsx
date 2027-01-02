import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type TouchEvent,
} from 'react';
import {
  ArrowRight,
  ArrowUp,
  Check,
  ChevronDown,
  Code2,
  Copy,
  Cpu,
  CreditCard,
  ExternalLink,
  FileCheck2,
  FileText,
  Headphones,
  Layers,
  Menu,
  MessageSquare,
  Minus,
  Moon,
  Plus,
  Printer,
  Rocket,
  Search,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Sun,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { CartItem } from '../lib/cart.ts';
import {
  apiFetch,
  formatDateTime,
  formatRupiah,
  getBillingSchemeLabel,
  getBillingSchemeSuffix,
  isSafeMediaUrl,
  resolveMediaUrl,
} from '../lib/api.ts';
import type {
  BusinessLine,
  BusinessLineKey,
  CashBankAccount,
  HomepageMediaSettings,
  NotificationLog,
  OrderRecord,
  Product,
  PublicBusinessSettings,
  PublicUser,
} from '../types/domain.ts';
import { BankLogoBadge } from './BankLogoBadge.tsx';
import { NavbarAvatarMenu } from './NavbarAvatarMenu.tsx';
import { ScrollReveal } from './ScrollReveal.tsx';

const DEFAULT_HERO_IMAGE = '/src/assets/images/hero_digital_studio_1798303124426.jpg';

const LINE_SHOWCASE_IMAGES: Record<string, string> = {
  queinvite: '/src/assets/images/product_queinvite_mockup_1798303126318.jpg',
  guestly: '/src/assets/images/product_guestly_checkin_1798303125189.jpg',
  webapp: '/src/assets/images/product_webapp_system_1798303126154.jpg',
};

const ADVANTAGES = [
  {
    index: '01',
    icon: Layers,
    title: 'Solusi Sesuai Kebutuhan',
    body: 'Mulai dari undangan digital, sistem manajemen acara, website profesional, hingga aplikasi bisnis yang dikembangkan sesuai kebutuhan.',
  },
  {
    index: '02',
    icon: FileCheck2,
    title: 'Proses Kerja Transparan',
    body: 'Informasi layanan, biaya, ruang lingkup pekerjaan, dan tahapan pengerjaan disampaikan secara jelas sejak awal.',
  },
  {
    index: '03',
    icon: Cpu,
    title: 'Teknologi dan Inovasi',
    body: 'Mengembangkan produk digital dengan teknologi modern untuk membantu bisnis bekerja lebih efektif dan berkembang.',
  },
  {
    index: '04',
    icon: Headphones,
    title: 'Dukungan dan Pengembangan',
    body: 'Mendapatkan dukungan teknis, pemeliharaan, serta pengembangan sesuai kesepakatan layanan.',
  },
];

const HOW_WE_WORK_STEPS = [
  {
    index: '01',
    icon: Layers,
    title: 'Pilih Produk atau Layanan',
    body: 'Jelajahi katalog dan temukan solusi digital yang sesuai dengan kebutuhan Anda, mulai dari undangan digital hingga pengembangan aplikasi.',
  },
  {
    index: '02',
    icon: MessageSquare,
    title: 'Konsultasi & Tentukan Kebutuhan',
    body: 'Sampaikan kebutuhan, konsep, fitur, dan tujuan proyek. Tim kami akan membantu menentukan solusi serta cakupan layanan yang tepat.',
  },
  {
    index: '03',
    icon: CreditCard,
    title: 'Pemesanan & Pembayaran',
    body: 'Lakukan pemesanan melalui platform kami. Informasi layanan, rincian biaya, dan invoice disediakan secara transparan.',
  },
  {
    index: '04',
    icon: Code2,
    title: 'Proses Pengerjaan',
    body: 'Tim kami mulai mengerjakan pesanan sesuai spesifikasi dan kesepakatan. Anda dapat memantau perkembangan pengerjaan sesuai layanan yang dipilih.',
  },
  {
    index: '05',
    icon: ShieldCheck,
    title: 'Pengujian & Quality Check',
    body: 'Setiap fitur, tampilan, dan alur penggunaan diuji untuk memastikan hasil berjalan stabil, responsif, dan bebas dari kendala teknis.',
  },
  {
    index: '06',
    icon: FileCheck2,
    title: 'Review & Penyempurnaan',
    body: 'Hasil pengerjaan diperiksa bersama untuk memastikan kesesuaiannya dengan kebutuhan dan kesepakatan, disertai penyempurnaan sesuai cakupan layanan.',
  },
  {
    index: '07',
    icon: Rocket,
    title: 'Serah Terima & Implementasi',
    body: 'Setelah disetujui, hasil layanan diserahkan dan siap digunakan beserta panduan penggunaan serta bantuan tahap awal penerapan.',
  },
  {
    index: '08',
    icon: Headphones,
    title: 'Dukungan & Pengembangan',
    body: 'Tim kami siap mendampingi melalui dukungan teknis, pemeliharaan, dan pengembangan lanjutan sesuai kesepakatan layanan.',
  },
];

const FAQ_ITEMS = [
  {
    question: 'Apa itu Media Creative Digital?',
    answer:
      'Media Creative Digital adalah penyedia produk dan layanan digital terpadu yang mengelola solusi undangan digital, sistem registrasi acara, pembuatan website profesional, hingga pengembangan aplikasi bisnis dalam satu alur pemesanan dan layanan.',
  },
  {
    question: 'Apa saja produk dan layanan yang tersedia?',
    answer:
      'Saat ini tersedia tiga lini utama: Queinvite (undangan digital dan RSVP), Guestly (manajemen tamu dan QR check-in acara), serta Web & App Development (website company profile, katalog online, dan aplikasi operasional kustom).',
  },
  {
    question: 'Apakah Media Creative Digital melayani pembuatan website custom?',
    answer:
      'Ya. Selain paket website company profile dan katalog, tim kami melayani pembuatan website kustom yang desain, struktur halaman, dan fiturnya disesuaikan dengan kebutuhan bisnis maupun identitas brand Anda.',
  },
  {
    question: 'Apakah bisa membuat aplikasi sesuai kebutuhan bisnis?',
    answer:
      'Bisa. Melalui lini Web & App Development, kami merancang sistem operasional dan aplikasi berbasis web sesuai alur kerja, hak akses pengguna, serta kebutuhan integrasi perusahaan Anda.',
  },
  {
    question: 'Bagaimana cara melakukan pemesanan layanan?',
    answer:
      'Pilih paket yang diinginkan pada bagian Katalog Produk & Layanan untuk melihat detailnya, lalu klik Keranjang untuk menggabungkan beberapa produk atau Pesan Langsung untuk masuk ke halaman Checkout. Nomor invoice akan langsung diterbitkan setelah Anda klik Buat Pesanan.',
  },
  {
    question: 'Bagaimana sistem pembayaran dan invoice?',
    answer:
      'Setiap pesanan menerbitkan invoice resmi lengkap dengan rincian biaya serta pilihan metode pembayaran aktif seperti transfer bank atau QRIS. Setelah melakukan pembayaran, bukti transfer dapat diunggah langsung melalui halaman invoice untuk diverifikasi admin.',
  },
  {
    question: 'Berapa lama proses pengerjaan website atau aplikasi?',
    answer:
      'Perkiraan waktu pengerjaan tertera pada masing-masing produk di katalog — misalnya 1–3 hari kerja untuk paket undangan digital atau registrasi acara, 7–10 hari kerja untuk website company profile, dan menyesuaikan ruang lingkup untuk aplikasi kustom.',
  },
  {
    question: 'Apakah tersedia maintenance dan dukungan teknis?',
    answer:
      'Ya. Dukungan teknis, panduan penggunaan, dan pemeliharaan tersedia sesuai ruang lingkup serta kesepakatan layanan pada masing-masing proyek atau paket yang dipilih.',
  },
  {
    question: 'Apakah Media Creative Digital melayani pelanggan di luar kota?',
    answer:
      'Tentu. Seluruh proses mulai dari pemesanan, penerbitan invoice, konfirmasi melalui WhatsApp, hingga peninjauan hasil dan serah terima dapat dilakukan secara daring dari mana saja.',
  },
  {
    question: 'Bagaimana cara menghubungi Media Creative Digital?',
    answer:
      'Anda dapat langsung berkonsultasi melalui WhatsApp di 0851-5863-6606, memesan langsung melalui katalog produk, atau memantau tagihan di bagian Cek Invoice. Klien maupun partner terdaftar juga dapat masuk melalui Daftar / Login.',
  },
];

const WHATSAPP_NUMBER_DISPLAY = '085158636606';
const WHATSAPP_CONSULT_URL =
  'https://wa.me/6285158636606?text=Halo%20Media%20Creative%20Digital%2C%20saya%20tertarik%20dengan%20produk%20dan%20layanan%20yang%20ditawarkan.%20Saya%20ingin%20mendapatkan%20informasi%20dan%20konsultasi%20lebih%20lanjut.';

interface PublicSalesInvoiceSummary {
  invoiceNumber: string;
  invoiceDate: string;
  dueDate: string;
  paidAmount: number;
  remainingAmount: number;
  paymentStatus: string;
  cancelReason?: string;
  items?: Array<{
    productName: string;
    qty: number;
    unitPrice: number;
    subtotal: number;
  }>;
}

interface StorefrontViewProps {
  businessLines: BusinessLine[];
  products: Product[];
  partnerCodes: Array<{ code: string; name: string }>;
  paymentMethods: CashBankAccount[];
  homepageMedia?: HomepageMediaSettings | null;
  businessSettings?: PublicBusinessSettings | null;
  currentUser: PublicUser | null;
  authToken: string | null;
  isDark?: boolean;
  initialInvoiceNumber?: string;
  cartItems: CartItem[];
  onAddToCart: (productId: string, quantity: number) => void;
  onUpdateCartQty: (productId: string, quantity: number) => void;
  onRemoveFromCart: (productId: string) => void;
  onStartCheckout: (directItem?: CartItem) => void;
  onOpenPayPage?: (invoiceNumber?: string) => void;
  onPublicInvoiceChange?: (invoiceNumber?: string) => void;
  onToggleTheme?: () => void;
  onOpenLogin: () => void;
  onEnterPortal: () => void;
  onOpenSetting: () => void;
  onLogout: () => void;
}

export function StorefrontView({
  businessLines,
  products,
  paymentMethods,
  homepageMedia,
  businessSettings,
  currentUser,
  authToken,
  isDark = false,
  initialInvoiceNumber,
  cartItems,
  onAddToCart,
  onUpdateCartQty,
  onRemoveFromCart,
  onStartCheckout,
  onOpenPayPage,
  onPublicInvoiceChange,
  onToggleTheme,
  onOpenLogin,
  onEnterPortal,
  onOpenSetting,
  onLogout,
}: StorefrontViewProps) {
  const [selectedLine, setSelectedLine] = useState<'all' | BusinessLineKey>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeProduct, setActiveProduct] = useState<Product | null>(null);
  const [activePreviewImage, setActivePreviewImage] = useState('');
  const [detailQty, setDetailQty] = useState(1);
  const [cartOpen, setCartOpen] = useState(false);
  const [cartToast, setCartToast] = useState<string | null>(null);
  const [sheetDragY, setSheetDragY] = useState(0);
  const dragStartYRef = useRef<number | null>(null);
  const [copiedDemoField, setCopiedDemoField] = useState<string | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const brandName = businessSettings?.businessName?.trim() || 'Media Creative Digital';
  const brandTagline =
    businessSettings?.tagline?.trim() || 'Digital Solutions & Creative Technology';
  const brandLogoUrl =
    businessSettings?.logoUrl && isSafeMediaUrl(businessSettings.logoUrl)
      ? businessSettings.logoUrl
      : '';
  const brandWhatsappRaw = businessSettings?.whatsapp?.trim() || WHATSAPP_NUMBER_DISPLAY;
  const brandWhatsappDigits = (() => {
    const digits = brandWhatsappRaw.replace(/\D/g, '');
    if (!digits) return '6285158636606';
    if (digits.startsWith('0')) return `62${digits.slice(1)}`;
    return digits;
  })();
  const brandConsultUrl = businessSettings?.whatsapp?.trim()
    ? `https://wa.me/${brandWhatsappDigits}?text=${encodeURIComponent(`Halo ${brandName}, saya tertarik dengan produk dan layanan yang ditawarkan. Saya ingin mendapatkan informasi dan konsultasi lebih lanjut.`)}`
    : WHATSAPP_CONSULT_URL;
  const brandDirectWaUrl = `https://wa.me/${brandWhatsappDigits}`;
  const heroImageUrl =
    homepageMedia?.heroImageUrl && isSafeMediaUrl(homepageMedia.heroImageUrl)
      ? homepageMedia.heroImageUrl
      : DEFAULT_HERO_IMAGE;
  const lineShowcaseImages: Record<string, string> = {
    queinvite:
      homepageMedia?.queinviteImageUrl && isSafeMediaUrl(homepageMedia.queinviteImageUrl)
        ? homepageMedia.queinviteImageUrl
        : LINE_SHOWCASE_IMAGES.queinvite,
    guestly:
      homepageMedia?.guestlyImageUrl && isSafeMediaUrl(homepageMedia.guestlyImageUrl)
        ? homepageMedia.guestlyImageUrl
        : LINE_SHOWCASE_IMAGES.guestly,
    webapp:
      homepageMedia?.webappImageUrl && isSafeMediaUrl(homepageMedia.webappImageUrl)
        ? homepageMedia.webappImageUrl
        : LINE_SHOWCASE_IMAGES.webapp,
  };

  useEffect(() => {
    setFailedImages({});
  }, [
    homepageMedia?.heroImageUrl,
    homepageMedia?.queinviteImageUrl,
    homepageMedia?.guestlyImageUrl,
    homepageMedia?.webappImageUrl,
  ]);
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [activeNavSection, setActiveNavSection] = useState<
    'beranda' | 'lini-bisnis' | 'cara-kerja' | 'katalog' | 'faq'
  >('beranda');
  const [headerScrolled, setHeaderScrolled] = useState(false);
  const [showBackToTop, setShowBackToTop] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  const progressBarRef = useRef<HTMLDivElement>(null);
  const overlayOpenRef = useRef(false);
  const smoothScrollStateRef = useRef<{
    currentY: number;
    targetY: number;
    wheelRafId: number | null;
    anchorRafId: number | null;
    isWheelAnimating: boolean;
  }>({
    currentY: 0,
    targetY: 0,
    wheelRafId: null,
    anchorRafId: null,
    isWheelAnimating: false,
  });

  const scrollToY = useCallback((targetTop: number) => {
    const state = smoothScrollStateRef.current;
    if (state.wheelRafId !== null) {
      cancelAnimationFrame(state.wheelRafId);
      state.wheelRafId = null;
      state.isWheelAnimating = false;
    }
    if (state.anchorRafId !== null) {
      cancelAnimationFrame(state.anchorRafId);
      state.anchorRafId = null;
    }

    const maxScroll = Math.max(
      0,
      document.documentElement.scrollHeight - window.innerHeight,
    );
    const clampedTarget = Math.min(maxScroll, Math.max(0, targetTop));
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced) {
      window.scrollTo({ top: clampedTarget, behavior: 'auto' });
      state.currentY = clampedTarget;
      state.targetY = clampedTarget;
      return;
    }

    const startY = window.scrollY;
    const distance = clampedTarget - startY;
    if (Math.abs(distance) < 2) {
      window.scrollTo({ top: clampedTarget, behavior: 'instant' as ScrollBehavior });
      state.currentY = clampedTarget;
      state.targetY = clampedTarget;
      return;
    }

    const duration = Math.min(820, Math.max(460, Math.abs(distance) * 0.42));
    const startTime = performance.now();

    const step = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / duration);
      // Smooth quintic ease-out-in feel (cubic easeInOut)
      const eased =
        progress < 0.5
          ? 4 * progress * progress * progress
          : 1 - Math.pow(-2 * progress + 2, 3) / 2;
      const nextY = startY + distance * eased;
      window.scrollTo({ top: nextY, behavior: 'instant' as ScrollBehavior });
      state.currentY = nextY;
      state.targetY = nextY;

      if (progress < 1) {
        state.anchorRafId = requestAnimationFrame(step);
      } else {
        state.anchorRafId = null;
        state.currentY = clampedTarget;
        state.targetY = clampedTarget;
      }
    };

    state.anchorRafId = requestAnimationFrame(step);
  }, []);

  const scrollToSection = useCallback(
    (sectionId: string) => {
      if (sectionId === 'beranda') {
        scrollToY(0);
        return;
      }
      const el = document.getElementById(sectionId);
      if (!el) return;
      const top = el.getBoundingClientRect().top + window.scrollY - 82;
      scrollToY(top);
    },
    [scrollToY],
  );

  useEffect(() => {
    const trackedIds = ['beranda', 'lini-bisnis', 'katalog', 'cara-kerja', 'faq'] as const;

    const handleScroll = () => {
      const y = window.scrollY;
      setHeaderScrolled(y > 8);
      setShowBackToTop(y > 480);

      const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
      if (progressBarRef.current) {
        const ratio = maxScroll > 0 ? Math.min(1, Math.max(0, y / maxScroll)) : 0;
        progressBarRef.current.style.transform = `scaleX(${ratio})`;
      }

      if (!smoothScrollStateRef.current.isWheelAnimating && smoothScrollStateRef.current.anchorRafId === null) {
        smoothScrollStateRef.current.currentY = y;
        smoothScrollStateRef.current.targetY = y;
      }

      const offset = 120;
      let current: (typeof trackedIds)[number] = 'beranda';
      for (const id of trackedIds) {
        const el = document.getElementById(id);
        if (!el) continue;
        const top = el.getBoundingClientRect().top;
        if (top <= offset) current = id;
      }
      setActiveNavSection(current);
    };

    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const canScrollContainer = (el: HTMLElement | null, deltaY: number): boolean => {
      let node: HTMLElement | null = el;
      while (node && node !== document.body && node !== document.documentElement) {
        if (node.getAttribute('role') === 'dialog') {
          return true;
        }
        const tag = node.tagName;
        if (tag === 'TEXTAREA' || tag === 'SELECT') {
          return true;
        }
        const style = window.getComputedStyle(node);
        const oy = style.overflowY;
        if ((oy === 'auto' || oy === 'scroll') && node.scrollHeight > node.clientHeight + 2) {
          if (deltaY < 0 && node.scrollTop > 0) return true;
          if (deltaY > 0 && node.scrollTop + node.clientHeight < node.scrollHeight - 1) return true;
        }
        node = node.parentElement;
      }
      return false;
    };

    const stepWheel = () => {
      const state = smoothScrollStateRef.current;
      const diff = state.targetY - state.currentY;
      if (Math.abs(diff) < 0.6) {
        state.currentY = state.targetY;
        window.scrollTo({ top: state.targetY, behavior: 'instant' as ScrollBehavior });
        state.wheelRafId = null;
        state.isWheelAnimating = false;
        return;
      }
      state.currentY += diff * 0.14;
      window.scrollTo({ top: state.currentY, behavior: 'instant' as ScrollBehavior });
      state.wheelRafId = requestAnimationFrame(stepWheel);
    };

    const handleWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) return;
      if (overlayOpenRef.current) return;

      let deltaY = e.deltaY;
      if (e.deltaMode === 1) deltaY *= 36;
      else if (e.deltaMode === 2) deltaY *= window.innerHeight;

      if (Math.abs(deltaY) < 0.5) return;
      if (canScrollContainer(e.target as HTMLElement | null, deltaY)) return;

      e.preventDefault();

      const state = smoothScrollStateRef.current;
      if (state.anchorRafId !== null) {
        cancelAnimationFrame(state.anchorRafId);
        state.anchorRafId = null;
      }
      if (!state.isWheelAnimating) {
        state.currentY = window.scrollY;
        state.targetY = window.scrollY;
      }

      const maxScroll = Math.max(
        0,
        document.documentElement.scrollHeight - window.innerHeight,
      );
      state.targetY = Math.min(maxScroll, Math.max(0, state.targetY + deltaY));
      state.isWheelAnimating = true;

      if (state.wheelRafId === null) {
        state.wheelRafId = requestAnimationFrame(stepWheel);
      }
    };

    window.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      window.removeEventListener('wheel', handleWheel);
      const state = smoothScrollStateRef.current;
      if (state.wheelRafId !== null) {
        cancelAnimationFrame(state.wheelRafId);
        state.wheelRafId = null;
        state.isWheelAnimating = false;
      }
      if (state.anchorRafId !== null) {
        cancelAnimationFrame(state.anchorRafId);
        state.anchorRafId = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!mobileNavOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileNavOpen(false);
    };
    const handleClickOutside = (e: MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setMobileNavOpen(false);
      }
    };
    document.addEventListener('keydown', handleKey);
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('keydown', handleKey);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [mobileNavOpen]);

  useEffect(() => {
    const scriptId = 'mcd-faq-jsonld';
    const existing = document.getElementById(scriptId);
    if (existing) existing.remove();

    const script = document.createElement('script');
    script.id = scriptId;
    script.type = 'application/ld+json';
    script.textContent = JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: FAQ_ITEMS.map((item) => ({
        '@type': 'Question',
        name: item.question,
        acceptedAnswer: {
          '@type': 'Answer',
          text: item.answer,
        },
      })),
    });
    document.head.appendChild(script);

    return () => {
      script.remove();
    };
  }, []);

  // Active Invoice modal state (either newly created or searched)
  const [issuedOrder, setIssuedOrder] = useState<OrderRecord | null>(null);
  const [issuedSalesSummary, setIssuedSalesSummary] =
    useState<PublicSalesInvoiceSummary | null>(null);
  const [issuedWaLog, setIssuedWaLog] = useState<NotificationLog | null>(null);

  // Invoice lookup modal
  const [lookupOpen, setLookupOpen] = useState(false);
  const [lookupInvoice, setLookupInvoice] = useState('');
  const [lookupPhone, setLookupPhone] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState('');
  overlayOpenRef.current = Boolean(
    activeProduct || cartOpen || lookupOpen || issuedOrder || mobileNavOpen,
  );

  // Proof upload
  const [proofUploading, setProofUploading] = useState(false);
  const [proofMessage, setProofMessage] = useState('');

  const prevInitialInvoiceRef = useRef<string | undefined>(undefined);
  const issuedOrderInvoiceRef = useRef<string | undefined>(undefined);
  issuedOrderInvoiceRef.current = issuedOrder?.invoiceNumber;

  useEffect(() => {
    const targetInv = initialInvoiceNumber?.trim();
    const prevTarget = prevInitialInvoiceRef.current;
    prevInitialInvoiceRef.current = targetInv;

    if (!targetInv) {
      if (prevTarget) {
        setLookupOpen(false);
        setIssuedOrder(null);
        setIssuedSalesSummary(null);
      }
      return;
    }

    if (
      issuedOrderInvoiceRef.current &&
      issuedOrderInvoiceRef.current.toUpperCase() === targetInv.toUpperCase()
    ) {
      return;
    }

    let cancelled = false;
    setLookupInvoice(targetInv);
    setLookupError('');

    if (authToken) {
      setLookupLoading(true);
      apiFetch<{ order: OrderRecord; salesInvoiceSummary?: PublicSalesInvoiceSummary }>(
        `/api/public/invoices/${encodeURIComponent(targetInv)}`,
        { token: authToken },
      )
        .then((res) => {
          if (cancelled) return;
          setLookupOpen(false);
          setIssuedOrder(res.order);
          setIssuedSalesSummary(res.salesInvoiceSummary ?? null);
          setIssuedWaLog(null);
          setProofMessage('');
        })
        .catch(() => {
          if (cancelled) return;
          setLookupOpen(true);
        })
        .finally(() => {
          if (!cancelled) setLookupLoading(false);
        });
    } else {
      setLookupOpen(true);
    }

    return () => {
      cancelled = true;
    };
  }, [initialInvoiceNumber, authToken]);

  useEffect(() => {
    if (!activeProduct && !cartOpen && !lookupOpen && !issuedOrder) return;
    const prevHtml = document.documentElement.style.overflow;
    const prevBody = document.body.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (cartOpen) setCartOpen(false);
        if (activeProduct) {
          setActiveProduct(null);
          setSheetDragY(0);
        }
      }
    };
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('keydown', handleKey);
      document.documentElement.style.overflow = prevHtml;
      document.body.style.overflow = prevBody;
    };
  }, [activeProduct, cartOpen, lookupOpen, issuedOrder]);

  useEffect(() => {
    if (!cartToast) return;
    const timer = window.setTimeout(() => setCartToast(null), 4000);
    return () => window.clearTimeout(timer);
  }, [cartToast]);

  // Checkout strictly shows only payment methods configured as active & showInCatalog
  const catalogPaymentMethods = useMemo(
    () => paymentMethods.filter((m) => m.isActive && m.showInCatalog),
    [paymentMethods],
  );

  const resolvedCartRows = useMemo(() => {
    return cartItems
      .map((item) => {
        const product = products.find((p) => p.id === item.productId && p.isActive);
        if (!product) return null;
        const maxQty = product.trackStock ? Math.max(1, product.stock ?? 1) : 100;
        const qty = Math.max(1, Math.min(maxQty, item.quantity));
        return {
          product,
          qty,
          subtotal: product.price * qty,
        };
      })
      .filter((row): row is { product: Product; qty: number; subtotal: number } => Boolean(row));
  }, [cartItems, products]);

  const totalCartCount = useMemo(
    () => resolvedCartRows.reduce((sum, r) => sum + r.qty, 0),
    [resolvedCartRows],
  );

  const totalCartAmount = useMemo(
    () => resolvedCartRows.reduce((sum, r) => sum + r.subtotal, 0),
    [resolvedCartRows],
  );

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      const matchesLine = selectedLine === 'all' || p.businessLineKey === selectedLine;
      const matchesSearch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.businessLineName.toLowerCase().includes(q) ||
        p.summary.toLowerCase().includes(q);
      return matchesLine && matchesSearch;
    });
  }, [products, selectedLine, searchQuery]);

  function openProductDetail(product: Product) {
    setActiveProduct(product);
    setActivePreviewImage(product.thumbnailUrl);
    setDetailQty(1);
    setSheetDragY(0);
  }

  function closeProductDetail() {
    setActiveProduct(null);
    setSheetDragY(0);
    dragStartYRef.current = null;
  }

  function handleSheetTouchStart(e: TouchEvent<HTMLDivElement>) {
    dragStartYRef.current = e.touches[0]?.clientY ?? null;
  }

  function handleSheetTouchMove(e: TouchEvent<HTMLDivElement>) {
    if (dragStartYRef.current === null) return;
    const delta = (e.touches[0]?.clientY ?? 0) - dragStartYRef.current;
    if (delta > 0) {
      setSheetDragY(Math.min(delta, 240));
    }
  }

  function handleSheetTouchEnd() {
    if (sheetDragY > 85) {
      closeProductDetail();
    } else {
      setSheetDragY(0);
    }
    dragStartYRef.current = null;
  }

  async function handleLookupInvoice(e: FormEvent) {
    e.preventDefault();
    setLookupError('');
    setLookupLoading(true);
    try {
      const params = new URLSearchParams();
      if (lookupPhone.trim()) params.set('phone', lookupPhone.trim());
      const res = await apiFetch<{
        order: OrderRecord;
        salesInvoiceSummary?: PublicSalesInvoiceSummary;
      }>(
        `/api/public/invoices/${encodeURIComponent(lookupInvoice.trim())}?${params.toString()}`,
        { token: authToken },
      );
      setLookupOpen(false);
      setIssuedOrder(res.order);
      setIssuedSalesSummary(res.salesInvoiceSummary ?? null);
      setIssuedWaLog(null);
      setProofMessage('');
      onPublicInvoiceChange?.(res.order.invoiceNumber);
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : 'Invoice tidak ditemukan.');
    } finally {
      setLookupLoading(false);
    }
  }

  function jumpToCatalog(line: 'all' | BusinessLineKey) {
    setSelectedLine(line);
    scrollToSection('katalog');
  }

  async function handleUploadProof(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !issuedOrder) return;
    if (file.size > 10 * 1024 * 1024) {
      setProofMessage('Ukuran file bukti transfer maksimal 10 MB.');
      e.target.value = '';
      return;
    }
    setProofUploading(true);
    setProofMessage('');
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('clientPhone', issuedOrder.clientPhone);

      const res = await apiFetch<{ order: OrderRecord }>(
        `/api/public/orders/${encodeURIComponent(issuedOrder.id)}/payment-proof`,
        {
          method: 'POST',
          token: authToken,
          body: formData,
        },
      );
      setIssuedOrder(res.order);
      setProofMessage('Bukti transfer berhasil diunggah dan notifikasi verifikasi telah dikirim.');
    } catch (err) {
      setProofMessage(err instanceof Error ? err.message : 'Gagal mengunggah bukti transfer.');
    } finally {
      setProofUploading(false);
      e.target.value = '';
    }
  }

  return (
    <div className="min-h-screen bg-white text-[#1D2129] transition-colors duration-200 dark:bg-[#0F172A] dark:text-[#F8FAFC]">
      {/* Modern Corporate Navigation */}
      <header
        ref={headerRef}
        className={`no-print sticky top-0 z-30 border-b transition-colors duration-200 ${
          headerScrolled
            ? 'border-[#DCE2EB] bg-white/95 shadow-sm backdrop-blur-md dark:border-slate-700/80 dark:bg-[#0F172A]/95'
            : 'border-[#E6E8EC] bg-white/90 backdrop-blur-md dark:border-slate-800 dark:bg-[#0F172A]/90'
        }`}
      >
        <div className="mx-auto flex h-[72px] max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 lg:gap-8">
          {/* Kiri: Brand Wordmark */}
          <a
            href="#beranda"
            onClick={(e) => {
              e.preventDefault();
              setSelectedLine('all');
              setMobileNavOpen(false);
              scrollToSection('beranda');
            }}
            className="flex min-w-0 items-center gap-2.5 truncate font-display text-[15px] font-bold tracking-tight text-[#1D2129] whitespace-nowrap transition-colors hover:text-[#1677FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1677FF] focus-visible:ring-offset-2 sm:text-base lg:text-lg dark:text-white dark:hover:text-[#60A5FA] dark:focus-visible:ring-offset-[#0F172A]"
          >
            {brandLogoUrl && (
              <img
                src={brandLogoUrl}
                alt={brandName}
                referrerPolicy="no-referrer"
                className="h-8 w-8 shrink-0 rounded-lg border border-[#E6E8EC] bg-white object-contain p-0.5 dark:border-slate-700"
              />
            )}
            <span className="truncate">{brandName}</span>
          </a>

          {/* Tengah: Navigasi Desktop */}
          <nav
            aria-label="Navigasi utama"
            className="hidden items-center gap-6 text-sm font-medium lg:flex"
          >
            {(
              [
                { id: 'beranda', label: 'Beranda', href: '#beranda' },
                { id: 'lini-bisnis', label: 'Lini Bisnis', href: '#lini-bisnis' },
                { id: 'cara-kerja', label: 'Cara Kerja', href: '#cara-kerja' },
                { id: 'katalog', label: 'Katalog', href: '#katalog' },
                { id: 'faq', label: 'FAQ', href: '#faq' },
              ] as const
            ).map((item) => {
              const isActive = activeNavSection === item.id;
              return (
                <a
                  key={item.id}
                  href={item.href}
                  aria-current={isActive ? 'location' : undefined}
                  onClick={(e) => {
                    e.preventDefault();
                    if (item.id === 'beranda' || item.id === 'katalog') {
                      setSelectedLine('all');
                    }
                    scrollToSection(item.id);
                  }}
                  className={`relative py-1 whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1677FF] focus-visible:ring-offset-4 dark:focus-visible:ring-offset-[#0F172A] ${
                    isActive
                      ? 'font-semibold text-[#1677FF] dark:text-[#60A5FA]'
                      : 'text-slate-600 hover:text-[#1677FF] dark:text-slate-300 dark:hover:text-[#60A5FA]'
                  }`}
                >
                  {item.label}
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 -bottom-0.5 h-0.5 rounded-full bg-[#1677FF] dark:bg-[#60A5FA]"
                    />
                  )}
                </a>
              );
            })}
            <button
              type="button"
              onClick={() => {
                if (onOpenPayPage) {
                  onOpenPayPage();
                } else {
                  setLookupOpen(true);
                  setLookupError('');
                }
              }}
              className="py-1 text-slate-600 whitespace-nowrap shrink-0 transition-colors hover:text-[#1677FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1677FF] focus-visible:ring-offset-4 dark:text-slate-300 dark:hover:text-[#60A5FA] dark:focus-visible:ring-offset-[#0F172A]"
            >
              Cek Invoice
            </button>
          </nav>

          {/* Kanan: Keranjang (Icon), Theme Toggle, Daftar / Login (Desktop), & Hamburger (Mobile/Tablet) */}
          <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
            <button
              type="button"
              onClick={() => setCartOpen(true)}
              aria-label={`Buka Keranjang (${totalCartCount} item)`}
              title="Keranjang"
              className="relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E6E8EC] bg-white text-slate-600 transition-colors hover:border-[#1677FF] hover:text-[#1677FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1677FF] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-[#60A5FA] dark:hover:text-[#60A5FA]"
            >
              <ShoppingCart className="h-4 w-4 shrink-0" />
              {totalCartCount > 0 && (
                <span className="font-mono-tabular absolute -right-1.5 -top-1.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-md bg-[#1677FF] px-1 text-[10px] font-bold leading-none text-white ring-2 ring-white dark:bg-[#3B82F6] dark:ring-slate-900">
                  {totalCartCount > 99 ? '99+' : totalCartCount}
                </span>
              )}
            </button>

            {onToggleTheme && (
              <button
                type="button"
                onClick={onToggleTheme}
                aria-label={isDark ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
                title={isDark ? 'Mode terang' : 'Mode gelap'}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E6E8EC] bg-white text-slate-600 transition-colors hover:border-[#1677FF] hover:text-[#1677FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1677FF] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-[#60A5FA] dark:hover:text-[#60A5FA]"
              >
                {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>
            )}

            {currentUser ? (
              <div className="shrink-0">
                <NavbarAvatarMenu
                  user={currentUser}
                  onOpenPortal={onEnterPortal}
                  onOpenSetting={onOpenSetting}
                  onLogout={onLogout}
                  showUserText={false}
                />
              </div>
            ) : (
              <button
                type="button"
                onClick={onOpenLogin}
                className="hidden min-h-[36px] items-center justify-center rounded-lg bg-[#1677FF] px-4 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors hover:bg-[#0958D9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1677FF] focus-visible:ring-offset-2 lg:inline-flex dark:bg-[#3B82F6] dark:hover:bg-[#2563EB] dark:focus-visible:ring-offset-[#0F172A]"
              >
                Daftar / Login
              </button>
            )}

            <button
              type="button"
              onClick={() => setMobileNavOpen((prev) => !prev)}
              aria-label={mobileNavOpen ? 'Tutup menu navigasi' : 'Buka menu navigasi'}
              aria-expanded={mobileNavOpen}
              aria-controls="mobile-nav-drawer"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E6E8EC] bg-white text-slate-700 transition-colors hover:border-[#1677FF] hover:text-[#1677FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1677FF] lg:hidden dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-[#60A5FA] dark:hover:text-[#60A5FA]"
            >
              {mobileNavOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Mobile / Tablet Navigation Drawer */}
        {mobileNavOpen && (
          <nav
            id="mobile-nav-drawer"
            aria-label="Navigasi seluler"
            className="border-t border-[#E6E8EC] bg-white px-4 pb-5 pt-3 shadow-md lg:hidden dark:border-slate-800 dark:bg-[#0F172A]"
          >
            <div className="flex flex-col space-y-1">
              {(
                [
                  { id: 'beranda', label: 'Beranda', href: '#beranda' },
                  { id: 'lini-bisnis', label: 'Lini Bisnis', href: '#lini-bisnis' },
                  { id: 'cara-kerja', label: 'Cara Kerja', href: '#cara-kerja' },
                  { id: 'katalog', label: 'Katalog', href: '#katalog' },
                  { id: 'faq', label: 'FAQ', href: '#faq' },
                ] as const
              ).map((item) => {
                const isActive = activeNavSection === item.id;
                return (
                  <a
                    key={item.id}
                    href={item.href}
                    aria-current={isActive ? 'location' : undefined}
                    onClick={(e) => {
                      e.preventDefault();
                      setMobileNavOpen(false);
                      if (item.id === 'beranda' || item.id === 'katalog') {
                        setSelectedLine('all');
                      }
                      scrollToSection(item.id);
                    }}
                    className={`rounded-lg px-3 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1677FF] ${
                      isActive
                        ? 'bg-[#EEF5FF] font-semibold text-[#1677FF] dark:bg-[rgba(59,130,246,0.16)] dark:text-[#60A5FA]'
                        : 'text-slate-700 hover:bg-[#F4F7FC] hover:text-[#1677FF] dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-[#60A5FA]'
                    }`}
                  >
                    {item.label}
                  </a>
                );
              })}

              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  if (onOpenPayPage) {
                    onOpenPayPage();
                  } else {
                    setLookupOpen(true);
                    setLookupError('');
                  }
                }}
                className="rounded-lg px-3 py-2.5 text-left text-sm font-medium text-slate-700 transition-colors hover:bg-[#F4F7FC] hover:text-[#1677FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1677FF] dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-[#60A5FA]"
              >
                Cek Invoice
              </button>
            </div>

            {!currentUser && (
              <div className="mt-4 border-t border-[#E6E8EC] pt-4 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setMobileNavOpen(false);
                    onOpenLogin();
                  }}
                  className="inline-flex min-h-[40px] w-full items-center justify-center rounded-lg bg-[#1677FF] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0958D9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1677FF] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB]"
                >
                  Daftar / Login
                </button>
              </div>
            )}
          </nav>
        )}

        {/* GPU Scroll Reading Progress Indicator */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] overflow-hidden bg-transparent"
        >
          <div
            ref={progressBarRef}
            className="h-full w-full origin-left bg-[#1677FF] will-change-transform dark:bg-[#60A5FA]"
            style={{ transform: 'scaleX(0)' }}
          />
        </div>
      </header>

      {/* Section 1: Centered Hero (Bigspring Light rhythm in blue) */}
      <section
        id="beranda"
        className="no-print bg-white px-6 pb-16 pt-12 md:pb-24 md:pt-16 dark:bg-[#0F172A]"
      >
        <div className="mx-auto max-w-4xl text-center">
          <h1
            className="mx-auto max-w-3xl font-display text-[clamp(2rem,4vw,3.15rem)] font-bold leading-[1.15] tracking-tight text-[#1D2129] dark:text-white"
            style={{ textWrap: 'balance' }}
          >
            Membangun Solusi Digital untuk Mengembangkan Bisnis dan Ide Anda
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-slate-600 md:text-[17px] dark:text-slate-300">
            Satu ekosistem digital untuk berbagai kebutuhan, mulai dari undangan digital, manajemen
            acara, website profesional, hingga pengembangan aplikasi bisnis yang inovatif.
          </p>

          <div className="mt-7 flex flex-wrap items-center justify-center gap-2.5">
            <a
              href="#katalog"
              onClick={(e) => {
                e.preventDefault();
                scrollToSection('katalog');
              }}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#1677FF] px-4 py-2 text-xs font-semibold text-white whitespace-nowrap transition-colors hover:bg-[#0958D9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1677FF] focus-visible:ring-offset-2 dark:bg-[#3B82F6] dark:hover:bg-[#2563EB] dark:focus-visible:ring-offset-[#0F172A]"
            >
              <span>Lihat Katalog Produk</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </a>
            <button
              type="button"
              onClick={() => {
                if (onOpenPayPage) {
                  onOpenPayPage();
                } else {
                  setLookupOpen(true);
                  setLookupError('');
                }
              }}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#E6E8EC] bg-white px-4 py-2 text-xs font-medium text-[#1D2129] whitespace-nowrap transition-colors hover:border-[#1677FF] hover:text-[#1677FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1677FF] dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100 dark:hover:border-[#60A5FA] dark:hover:text-[#60A5FA]"
            >
              <FileText className="h-3.5 w-3.5 text-[#1677FF] dark:text-[#60A5FA]" />
              <span>Cek Status Invoice</span>
            </button>
          </div>
        </div>

        <div className="mx-auto mt-12 max-w-5xl">
          <div className="overflow-hidden rounded-lg border border-[#E6E8EC] bg-[#F4F7FC] dark:border-slate-800 dark:bg-slate-800">
            {failedImages['hero'] ? (
              <div className="flex aspect-[16/9] max-h-[460px] w-full flex-col items-center justify-center bg-gradient-to-br from-[#EEF5FF] to-[#E0ECFF] p-8 text-center dark:from-slate-800 dark:to-slate-900">
                <Layers className="h-10 w-10 text-[#1677FF] dark:text-[#60A5FA]" />
                <p className="mt-3 font-display text-lg font-semibold text-[#1D2129] dark:text-white">
                  Media Creative Digital
                </p>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                  Queinvite · Guestly · Web &amp; App Development
                </p>
              </div>
            ) : (
              <img
                src={heroImageUrl}
                alt="Ruang kerja kreatif dan pengembangan digital Media Creative Digital"
                referrerPolicy="no-referrer"
                onError={() => setFailedImages((prev) => ({ ...prev, hero: true }))}
                className="aspect-[16/9] max-h-[460px] w-full object-cover"
              />
            )}
          </div>
        </div>
      </section>

      {/* Section 2: Clean Feature Grid (Bigspring Light soft tinted band) */}
      <section
        id="keunggulan"
        className="no-print border-y border-[#E6E8EC] bg-[#F4F7FC] px-6 py-16 md:py-20 dark:border-slate-800 dark:bg-[#131D31]"
      >
        <div className="mx-auto max-w-6xl">
          <ScrollReveal>
            <div className="mx-auto max-w-2xl text-center">
              <p className="text-sm font-medium text-[#1677FF] dark:text-[#60A5FA]">
                Keunggulan Media Creative Digital
              </p>
              <h2
                className="mt-2 font-display text-2xl font-bold tracking-tight text-[#1D2129] sm:text-3xl dark:text-white"
                style={{ textWrap: 'balance' }}
              >
                Lebih dari Sekadar Layanan Digital
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-slate-600 sm:text-base dark:text-slate-300">
                Kami menghadirkan pengalaman pengembangan solusi digital yang terencana, transparan,
                dan berorientasi pada kebutuhan bisnis Anda.
              </p>
            </div>
          </ScrollReveal>

          <ScrollReveal delayMs={80}>
            <div className="mt-12 grid grid-cols-2 gap-3.5 sm:gap-5 md:grid-cols-3 lg:grid-cols-4">
              {ADVANTAGES.map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.index}
                    className="flex flex-col rounded-lg border border-[#E6E8EC] bg-white p-4 text-left transition-colors sm:p-5 lg:p-6 dark:border-slate-800 dark:bg-[#1E293B]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#E6F4FF] text-[#1677FF] sm:h-10 sm:w-10 dark:bg-[rgba(59,130,246,0.16)] dark:text-[#60A5FA]">
                        <Icon className="h-4 w-4 sm:h-5 sm:w-5" />
                      </div>
                      <span className="font-mono-tabular text-xs font-medium text-slate-400 dark:text-slate-500">
                        {item.index}
                      </span>
                    </div>
                    <h3 className="mt-4 font-display text-sm font-semibold leading-snug text-[#1D2129] sm:mt-5 sm:text-base dark:text-white">
                      {item.title}
                    </h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-600 sm:mt-2 sm:text-sm dark:text-slate-300">
                      {item.body}
                    </p>
                  </div>
                );
              })}
            </div>
          </ScrollReveal>
        </div>
      </section>

      {/* Section 3: Alternating Z-Pattern Business Line Showcase */}
      {businessLines.length > 0 && (
        <section id="lini-bisnis" className="no-print">
          {businessLines.map((bl, idx) => {
            const isTintedBand = idx % 2 === 1;
            const imageOnLeft = idx % 2 === 1;
            const lineProducts = products.filter((p) => p.businessLineKey === bl.key);
            const lowestPrice =
              lineProducts.length > 0 ? Math.min(...lineProducts.map((p) => p.price)) : null;
            const showcaseImg =
              lineShowcaseImages[bl.key] ||
              lineProducts.find((p) => isSafeMediaUrl(p.thumbnailUrl))?.thumbnailUrl ||
              '';
            const imgKey = `bl-${bl.key}`;

            return (
              <div
                key={bl.id}
                className={`border-b border-[#E6E8EC] px-6 py-16 md:py-20 dark:border-slate-800 ${
                  isTintedBand
                    ? 'bg-[#F4F7FC] dark:bg-[#131D31]'
                    : 'bg-white dark:bg-[#0F172A]'
                }`}
              >
                <div className="mx-auto grid max-w-6xl grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-14">
                  <ScrollReveal
                    className={`lg:col-span-5 ${imageOnLeft ? 'lg:order-2' : 'lg:order-1'}`}
                  >
                    <div className="mb-4 flex items-center gap-3">
                      {isSafeMediaUrl(bl.logoUrl) && !failedImages[`logo-${bl.key}`] && (
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[#E6E8EC] bg-white p-1.5 shadow-sm dark:border-slate-700 dark:bg-slate-800">
                          <img
                            src={bl.logoUrl}
                            alt={`Logo ${bl.name}`}
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setFailedImages((prev) => ({ ...prev, [`logo-${bl.key}`]: true }))
                            }
                            className="h-full w-full object-contain"
                          />
                        </div>
                      )}
                      <p className="text-sm font-medium text-[#1677FF] dark:text-[#60A5FA]">
                        {bl.tagline}
                      </p>
                    </div>
                    <h2
                      className="font-display text-2xl font-bold leading-snug tracking-tight text-[#1D2129] sm:text-3xl dark:text-white"
                      style={{ textWrap: 'balance' }}
                    >
                      {bl.name}
                    </h2>
                    <p className="mt-4 text-sm leading-relaxed text-slate-600 sm:text-base dark:text-slate-300">
                      {bl.description}
                    </p>

                    {lineProducts.length > 0 && (
                      <div className="mt-5 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span className="tabular-nums font-medium text-[#1D2129] dark:text-slate-200">
                          {lineProducts.length} paket tersedia
                        </span>
                        {lowestPrice !== null && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-tabular">
                              Mulai {formatRupiah(lowestPrice)}
                            </span>
                          </>
                        )}
                      </div>
                    )}

                    <div className="mt-6">
                      <button
                        type="button"
                        onClick={() => jumpToCatalog(bl.key)}
                        className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#1677FF] transition-colors hover:text-[#0958D9] whitespace-nowrap dark:text-[#60A5FA] dark:hover:text-[#93C5FD]"
                      >
                        <span>
                          Lihat paket {bl.key === 'webapp' ? 'Web & App' : bl.name}
                        </span>
                        <ArrowRight className="h-4 w-4" />
                      </button>
                    </div>
                  </ScrollReveal>

                  <ScrollReveal
                    delayMs={90}
                    className={`lg:col-span-7 ${imageOnLeft ? 'lg:order-1' : 'lg:order-2'}`}
                  >
                    <div className="overflow-hidden rounded-lg border border-[#E6E8EC] bg-[#EEF5FF] dark:border-slate-700/80 dark:bg-slate-800">
                      {showcaseImg && !failedImages[imgKey] ? (
                        <img
                          src={showcaseImg}
                          alt={`${bl.name} — ${bl.tagline}`}
                          referrerPolicy="no-referrer"
                          onError={() => setFailedImages((prev) => ({ ...prev, [imgKey]: true }))}
                          className="aspect-[16/10] w-full object-cover"
                        />
                      ) : (
                        <div className="flex aspect-[16/10] w-full flex-col items-center justify-center bg-gradient-to-br from-[#EEF5FF] to-[#DBEAFE] p-8 text-center dark:from-slate-800 dark:to-slate-900">
                          <Layers className="h-9 w-9 text-[#1677FF] dark:text-[#60A5FA]" />
                          <div className="mt-3 font-display text-lg font-semibold text-[#1D2129] dark:text-white">
                            {bl.name}
                          </div>
                          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                            {bl.tagline}
                          </p>
                        </div>
                      )}
                    </div>
                  </ScrollReveal>
                </div>
              </div>
            );
          })}
        </section>
      )}

      {/* Section: Explore Our Solutions CTA */}
      <section
        id="explore-solutions"
        className="no-print border-b border-[#E6E8EC] bg-white px-6 py-14 md:py-16 dark:border-slate-800 dark:bg-[#0F172A]"
      >
        <div className="mx-auto max-w-6xl">
          <ScrollReveal>
            <div className="rounded-lg border border-[#DCE8FA] bg-[#EEF5FF] px-6 py-12 text-center sm:px-10 md:py-14 dark:border-slate-700/80 dark:bg-[#162238]">
              <p className="text-xs font-semibold tracking-[0.12em] text-[#1677FF] dark:text-[#60A5FA]">
                EXPLORE OUR SOLUTIONS
              </p>
              <h2
                className="mx-auto mt-3 max-w-2xl font-display text-2xl font-bold tracking-tight text-[#1D2129] sm:text-3xl dark:text-white"
                style={{ textWrap: 'balance' }}
              >
                Temukan Solusi Digital yang Tepat untuk Anda
              </h2>
              <p className="mx-auto mt-3 max-w-2xl text-sm leading-relaxed text-slate-600 sm:text-base dark:text-slate-300">
                Jelajahi berbagai produk dan layanan Media Creative Digital. Temukan solusi yang
                sesuai dengan kebutuhan personal, acara, maupun pengembangan bisnis Anda.
              </p>
              <div className="mt-6">
                <button
                  type="button"
                  onClick={() => jumpToCatalog('all')}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#1677FF] px-4 py-2 text-xs font-semibold text-white whitespace-nowrap transition-colors hover:bg-[#0958D9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1677FF] focus-visible:ring-offset-2 dark:bg-[#3B82F6] dark:hover:bg-[#2563EB] dark:focus-visible:ring-offset-[#162238]"
                >
                  <span>Jelajahi Semua Produk &amp; Layanan</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </ScrollReveal>
        </div>
      </section>

      {/* Section 4: Catalog Section */}
      <main
        id="katalog"
        className="no-print border-b border-[#E6E8EC] bg-[#F4F7FC] px-6 py-16 md:py-20 dark:border-slate-800 dark:bg-[#131D31]"
      >
        <div className="mx-auto max-w-6xl">
          <ScrollReveal>
          <div className="flex flex-col justify-between gap-5 border-b border-[#E6E8EC] pb-6 lg:flex-row lg:items-end dark:border-slate-700/80">
            <div>
              <h2 className="font-display text-2xl font-bold tracking-tight text-[#1D2129] sm:text-3xl dark:text-white">
                Katalog Produk &amp; Layanan
              </h2>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
                Pilih lini bisnis atau cari paket sesuai kebutuhan acara dan perusahaan Anda.
              </p>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[#E6E8EC] bg-white p-1 dark:border-slate-700 dark:bg-[#1E293B]">
                <button
                  type="button"
                  onClick={() => setSelectedLine('all')}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    selectedLine === 'all'
                      ? 'bg-[#1677FF] text-white dark:bg-[#3B82F6]'
                      : 'text-slate-600 hover:text-[#1D2129] dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  Semua Lini
                </button>
                {businessLines.map((bl) => {
                  const hasLogo =
                    isSafeMediaUrl(bl.logoUrl) && !failedImages[`logo-${bl.key}`];
                  return (
                    <button
                      key={bl.id}
                      type="button"
                      onClick={() => setSelectedLine(bl.key)}
                      className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                        selectedLine === bl.key
                          ? 'bg-[#1677FF] text-white dark:bg-[#3B82F6]'
                          : 'text-slate-600 hover:text-[#1D2129] dark:text-slate-300 dark:hover:text-white'
                      }`}
                    >
                      {hasLogo && (
                        <img
                          src={bl.logoUrl}
                          alt=""
                          aria-hidden="true"
                          referrerPolicy="no-referrer"
                          className="h-4 w-4 rounded-sm bg-white/90 object-contain p-0.5"
                        />
                      )}
                      <span>{bl.key === 'webapp' ? 'Web & App' : bl.name}</span>
                    </button>
                  );
                })}
              </div>

              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari produk atau paket..."
                  className="w-full rounded-lg border border-[#E6E8EC] bg-white py-2 pl-9 pr-3 text-sm text-[#1D2129] placeholder:text-slate-400 focus:border-[#1677FF] focus:outline-none sm:w-56 dark:border-slate-700 dark:bg-[#1E293B] dark:text-slate-100 dark:focus:border-[#60A5FA]"
                />
              </div>
            </div>
          </div>
          </ScrollReveal>

          {filteredProducts.length === 0 ? (
            <div className="mt-10 rounded-lg border border-[#E6E8EC] bg-white p-10 text-center dark:border-slate-700/80 dark:bg-[#1E293B]">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                Produk tidak ditemukan untuk filter saat ini.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSelectedLine('all');
                  setSearchQuery('');
                }}
                className="mt-4 rounded-lg border border-[#E6E8EC] bg-white px-4 py-2 text-xs font-medium text-[#1677FF] transition-colors hover:bg-[#F4F7FC] dark:border-slate-600 dark:bg-slate-800 dark:text-[#60A5FA] dark:hover:bg-slate-700"
              >
                Tampilkan Semua Produk
              </button>
            </div>
          ) : (
            <div className="mt-8 grid grid-cols-2 gap-3.5 sm:gap-5 md:grid-cols-3 lg:grid-cols-4">
              {filteredProducts.map((product) => {
                const thumbKey = `prod-${product.id}`;
                return (
                  <article
                    key={product.id}
                    className="group flex min-w-0 flex-col overflow-hidden rounded-lg border border-[#E6E8EC] bg-white transition-transform duration-150 hover:-translate-y-0.5 dark:border-slate-700/80 dark:bg-[#1E293B]"
                  >
                    <button
                      type="button"
                      onClick={() => openProductDetail(product)}
                      className="aspect-[4/3] w-full overflow-hidden bg-[#EEF5FF] text-left focus-visible:outline-none dark:bg-slate-800"
                    >
                      {isSafeMediaUrl(product.thumbnailUrl) && !failedImages[thumbKey] ? (
                        <img
                          src={product.thumbnailUrl}
                          alt={product.name}
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setFailedImages((prev) => ({ ...prev, [thumbKey]: true }))
                          }
                          className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                        />
                      ) : (
                        <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-[#EEF5FF] to-[#DBEAFE] p-3 text-center text-xs text-[#1677FF] sm:p-4 sm:text-sm dark:from-slate-800 dark:to-slate-900 dark:text-[#60A5FA]">
                          <Layers className="h-5 w-5 sm:h-6 sm:w-6" />
                          <span className="mt-1.5 font-medium">{product.businessLineName}</span>
                        </div>
                      )}
                    </button>

                    <div className="flex flex-1 flex-col p-3.5 sm:p-4 lg:p-5">
                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-500 sm:text-xs dark:text-slate-400">
                        <span className="font-medium text-[#1677FF] dark:text-[#60A5FA]">
                          {product.businessLineName}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{product.category}</span>
                        <span aria-hidden="true" className="hidden sm:inline">
                          ·
                        </span>
                        <span className="hidden sm:inline">{product.deliveryDays}</span>
                      </div>

                      <button
                        type="button"
                        onClick={() => openProductDetail(product)}
                        className="mt-1.5 line-clamp-2 text-left font-display text-sm font-semibold leading-snug text-[#1D2129] transition-colors hover:text-[#1677FF] sm:mt-2 sm:text-base dark:text-white dark:hover:text-[#60A5FA]"
                      >
                        {product.name}
                      </button>
                      <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-slate-600 sm:text-sm dark:text-slate-300">
                        {product.summary}
                      </p>

                      <div className="mt-auto flex flex-col gap-2.5 border-t border-[#E6E8EC] pt-3.5 sm:pt-4 dark:border-slate-700/80">
                        <div className="min-w-0">
                          <div className="truncate text-[10px] text-slate-500 sm:text-[11px] dark:text-slate-400">
                            {getBillingSchemeLabel(product.billingScheme)} · {product.deliveryDays}
                          </div>
                          <div className="font-mono-tabular truncate text-sm font-semibold text-[#1D2129] sm:text-base dark:text-white">
                            {formatRupiah(product.price)}
                            {getBillingSchemeSuffix(product.billingScheme)}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => openProductDetail(product)}
                          className="w-full rounded-lg bg-[#1677FF] px-3 py-2 text-xs font-semibold text-white whitespace-nowrap transition-colors hover:bg-[#0958D9] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB]"
                        >
                          Lihat Detail
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </main>

      {/* Section: How We Work (8 Steps) */}
      <section
        id="cara-kerja"
        className="no-print border-b border-[#E6E8EC] bg-white px-6 py-16 md:py-20 dark:border-slate-800 dark:bg-[#0F172A]"
      >
        <div className="mx-auto max-w-6xl">
          <ScrollReveal>
            <div className="mx-auto max-w-2xl text-center">
              <p className="text-xs font-semibold tracking-[0.12em] text-[#1677FF] dark:text-[#60A5FA]">
                HOW WE WORK
              </p>
              <p className="mt-2 text-sm font-medium text-slate-600 dark:text-slate-300">
                Cara Kerja Kami
              </p>
              <h2
                className="mt-1 font-display text-2xl font-bold tracking-tight text-[#1D2129] sm:text-3xl dark:text-white"
                style={{ textWrap: 'balance' }}
              >
                Dari Ide Menjadi Solusi Digital
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-slate-600 sm:text-base dark:text-slate-300">
                Kami menghadirkan proses kerja yang mudah, transparan, dan terarah untuk membantu
                mewujudkan kebutuhan digital Anda.
              </p>
            </div>
          </ScrollReveal>

          <ScrollReveal delayMs={80}>
            <div className="mt-12 grid grid-cols-2 gap-3.5 sm:gap-5 md:grid-cols-3 lg:grid-cols-4 lg:gap-6">
              {HOW_WE_WORK_STEPS.map((step) => {
                const Icon = step.icon;
                return (
                  <div
                    key={step.index}
                    className="flex h-full flex-col rounded-lg border border-[#E6E8EC] bg-[#FAFAFB] p-4 text-left sm:p-5 lg:p-6 dark:border-slate-800 dark:bg-[#1E293B]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#E6F4FF] text-[#1677FF] sm:h-10 sm:w-10 dark:bg-[rgba(59,130,246,0.16)] dark:text-[#60A5FA]">
                        <Icon className="h-4 w-4 sm:h-5 sm:w-5" />
                      </div>
                      <span className="font-mono-tabular text-xs font-semibold text-slate-400 dark:text-slate-500">
                        {step.index}
                      </span>
                    </div>
                    <h3 className="mt-4 font-display text-sm font-semibold leading-snug text-[#1D2129] sm:mt-5 sm:text-base dark:text-white">
                      {step.title}
                    </h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-600 sm:mt-2 sm:text-sm dark:text-slate-300">
                      {step.body}
                    </p>
                  </div>
                );
              })}
            </div>
          </ScrollReveal>
        </div>
      </section>

      {/* Section: Frequently Asked Questions (FAQ) */}
      <section
        id="faq"
        className="no-print bg-[#F4F7FC] px-6 py-16 md:py-20 dark:bg-[#131D31]"
      >
        <div className="mx-auto max-w-3xl">
          <ScrollReveal>
            <div className="text-center">
              <h2
                className="font-display text-2xl font-bold tracking-tight text-[#1D2129] sm:text-3xl dark:text-white"
                style={{ textWrap: 'balance' }}
              >
                Pertanyaan yang Sering Diajukan
              </h2>
              <p className="mx-auto mt-3 max-w-2xl text-sm leading-relaxed text-slate-600 sm:text-base dark:text-slate-300">
                Temukan jawaban seputar produk, layanan, proses pemesanan, dan pengembangan solusi
                digital bersama Media Creative Digital.
              </p>
            </div>
          </ScrollReveal>

          <ScrollReveal delayMs={80}>
            <div className="mt-10 divide-y divide-[#E6E8EC] overflow-hidden rounded-lg border border-[#E6E8EC] bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-[#1E293B]">
              {FAQ_ITEMS.map((item, idx) => {
                const isOpen = openFaqIndex === idx;
                const triggerId = `faq-trigger-${idx}`;
                const panelId = `faq-panel-${idx}`;

                return (
                  <div key={item.question}>
                    <h3 className="m-0">
                      <button
                        id={triggerId}
                        type="button"
                        aria-expanded={isOpen}
                        aria-controls={panelId}
                        onClick={() => setOpenFaqIndex((prev) => (prev === idx ? null : idx))}
                        className={`flex min-h-[56px] w-full items-center justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-[#F4F7FC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#1677FF] sm:px-6 sm:py-5 dark:hover:bg-slate-800/70 dark:focus-visible:ring-[#60A5FA] ${
                          isOpen
                            ? 'bg-[#F4F7FC]/70 text-[#1677FF] dark:bg-slate-800/50 dark:text-[#60A5FA]'
                            : 'text-[#1D2129] dark:text-white'
                        }`}
                      >
                        <span className="font-display text-sm font-semibold leading-snug sm:text-[15px]">
                          {item.question}
                        </span>
                        <ChevronDown
                          aria-hidden="true"
                          className={`h-4 w-4 shrink-0 text-slate-500 transition-transform duration-200 motion-reduce:transition-none dark:text-slate-400 ${
                            isOpen ? 'rotate-180 text-[#1677FF] dark:text-[#60A5FA]' : ''
                          }`}
                        />
                      </button>
                    </h3>

                    <div
                      id={panelId}
                      role="region"
                      aria-labelledby={triggerId}
                      className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none ${
                        isOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
                      }`}
                    >
                      <div className="overflow-hidden">
                        <p className="px-5 pb-5 pt-1 text-sm leading-relaxed text-slate-600 sm:px-6 sm:pb-6 dark:text-slate-300">
                          {item.answer}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </ScrollReveal>
        </div>
      </section>

      {/* Section: CTA / Konsultasi WhatsApp */}
      <section
        id="konsultasi"
        className="no-print bg-[#0F2547] px-6 py-20 md:py-24 dark:bg-[#0B1B36]"
      >
        <ScrollReveal>
          <div className="mx-auto max-w-3xl text-center">
            <h2
              className="font-display text-[clamp(1.875rem,3.8vw,2.75rem)] font-bold leading-[1.2] tracking-tight text-white"
              style={{ textWrap: 'balance' }}
            >
              Punya Ide? Mari Wujudkan Bersama Kami.
            </h2>
            <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-slate-300 md:text-[17px]">
              Dari undangan digital, manajemen acara, website profesional, hingga aplikasi bisnis.
              Kami siap membantu menghadirkan solusi digital yang tepat untuk kebutuhan Anda.
            </p>

            <div className="mt-8 flex flex-col items-center justify-center gap-3.5">
              <a
                href={brandConsultUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[36px] items-center justify-center gap-2 rounded-lg bg-[#16A34A] px-4 py-2 text-xs font-semibold text-white whitespace-nowrap transition-[background-color,transform] duration-200 hover:-translate-y-0.5 hover:bg-[#15803D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#0F2547] motion-reduce:transition-none dark:focus-visible:ring-offset-[#0B1B36]"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                  className="h-4 w-4 shrink-0"
                >
                  <path d="M20.52 3.48A11.86 11.86 0 0 0 12.06 0C5.49 0 .14 5.35.14 11.92c0 2.1.55 4.15 1.59 5.96L0 24l6.3-1.65a11.9 11.9 0 0 0 5.76 1.47h.01c6.57 0 11.92-5.35 11.92-11.92 0-3.19-1.24-6.18-3.47-8.42Zm-8.46 18.32h-.01a9.89 9.89 0 0 1-5.04-1.38l-.36-.21-3.74.98 1-3.65-.24-.37a9.88 9.88 0 0 1-1.52-5.25c0-5.46 4.44-9.9 9.91-9.9 2.64 0 5.13 1.03 7 2.9a9.84 9.84 0 0 1 2.9 7c0 5.46-4.44 9.88-9.9 9.88Zm5.43-7.41c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.16-.17.2-.35.22-.64.07-.3-.15-1.26-.46-2.39-1.48-.88-.79-1.48-1.76-1.65-2.06-.17-.3-.02-.46.13-.6.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.07-.15-.67-1.62-.92-2.22-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.48 0 1.46 1.07 2.88 1.21 3.08.15.2 2.1 3.2 5.08 4.49.71.3 1.26.49 1.69.62.71.23 1.36.2 1.87.12.57-.09 1.76-.72 2.01-1.41.25-.7.25-1.29.17-1.41-.07-.12-.27-.2-.57-.35Z" />
                </svg>
                <span>Konsultasi via WhatsApp</span>
              </a>

              <p className="font-mono-tabular text-xs text-slate-300">
                WhatsApp: {brandWhatsappRaw}
              </p>
            </div>
          </div>
        </ScrollReveal>
      </section>

      {/* Footer */}
      <footer className="no-print border-t border-[#E6E8EC] bg-white dark:border-slate-800 dark:bg-[#0B1120]">
        <div className="mx-auto max-w-6xl px-6 pb-8 pt-14 md:pt-16">
          <div className="grid grid-cols-1 gap-10 sm:grid-cols-2 lg:grid-cols-12 lg:gap-8">
            {/* Kolom 1 — Brand Identity */}
            <div className="sm:col-span-2 lg:col-span-4 lg:pr-6">
              <div className="flex items-center gap-2.5">
                {brandLogoUrl && (
                  <img
                    src={brandLogoUrl}
                    alt={brandName}
                    referrerPolicy="no-referrer"
                    className="h-9 w-9 shrink-0 rounded-lg border border-[#E6E8EC] bg-white object-contain p-0.5 dark:border-slate-700"
                  />
                )}
                <div className="font-display text-lg font-bold tracking-tight text-[#1D2129] dark:text-white">
                  {brandName}
                </div>
              </div>
              <p className="mt-1 text-xs font-semibold text-[#1677FF] dark:text-[#60A5FA]">
                {brandTagline}
              </p>
              <p className="mt-3 max-w-sm text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                {brandName} merupakan penyedia solusi teknologi digital yang mengembangkan
                berbagai produk dan layanan, mulai dari undangan digital, sistem manajemen acara,
                website profesional, hingga aplikasi bisnis untuk membantu individu dan perusahaan
                berkembang di era digital.
              </p>
              {businessSettings?.address && (
                <p className="mt-3 max-w-sm text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  {businessSettings.address}
                </p>
              )}
            </div>

            {/* Kolom 2 — Produk Digital */}
            <nav aria-label="Produk Digital" className="lg:col-span-2">
              <h3 className="font-display text-sm font-semibold text-[#1D2129] dark:text-slate-100">
                Produk Digital
              </h3>
              <ul className="mt-4 space-y-2.5 text-sm text-slate-600 dark:text-slate-400">
                <li>
                  <button
                    type="button"
                    onClick={() => jumpToCatalog('queinvite')}
                    className="text-left transition-colors hover:text-[#1677FF] focus-visible:outline-none focus-visible:underline dark:hover:text-[#60A5FA]"
                  >
                    Queinvite
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => jumpToCatalog('guestly')}
                    className="text-left transition-colors hover:text-[#1677FF] focus-visible:outline-none focus-visible:underline dark:hover:text-[#60A5FA]"
                  >
                    Guestly
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => jumpToCatalog('all')}
                    className="text-left transition-colors hover:text-[#1677FF] focus-visible:outline-none focus-visible:underline dark:hover:text-[#60A5FA]"
                  >
                    Produk Digital Lainnya
                  </button>
                </li>
              </ul>
            </nav>

            {/* Kolom 3 — Layanan Kami */}
            <nav aria-label="Layanan Kami" className="lg:col-span-3">
              <h3 className="font-display text-sm font-semibold text-[#1D2129] dark:text-slate-100">
                Layanan Kami
              </h3>
              <ul className="mt-4 space-y-2.5 text-sm text-slate-600 dark:text-slate-400">
                <li>
                  <button
                    type="button"
                    onClick={() => jumpToCatalog('webapp')}
                    className="text-left transition-colors hover:text-[#1677FF] focus-visible:outline-none focus-visible:underline dark:hover:text-[#60A5FA]"
                  >
                    Website Development
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => jumpToCatalog('webapp')}
                    className="text-left transition-colors hover:text-[#1677FF] focus-visible:outline-none focus-visible:underline dark:hover:text-[#60A5FA]"
                  >
                    Custom Application Development
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => jumpToCatalog('all')}
                    className="text-left transition-colors hover:text-[#1677FF] focus-visible:outline-none focus-visible:underline dark:hover:text-[#60A5FA]"
                  >
                    Business Digital Solutions
                  </button>
                </li>
                <li>
                  <a
                    href="#konsultasi"
                    onClick={(e) => {
                      e.preventDefault();
                      scrollToSection('konsultasi');
                    }}
                    className="transition-colors hover:text-[#1677FF] focus-visible:outline-none focus-visible:underline dark:hover:text-[#60A5FA]"
                  >
                    Konsultasi Digital
                  </a>
                </li>
              </ul>
            </nav>

            {/* Kolom 4 — Perusahaan & Bantuan */}
            <nav aria-label="Perusahaan dan Bantuan" className="lg:col-span-3">
              <h3 className="font-display text-sm font-semibold text-[#1D2129] dark:text-slate-100">
                Perusahaan &amp; Bantuan
              </h3>
              <ul className="mt-4 space-y-2.5 text-sm text-slate-600 dark:text-slate-400">
                <li>
                  <a
                    href="#beranda"
                    onClick={(e) => {
                      e.preventDefault();
                      scrollToSection('beranda');
                    }}
                    className="transition-colors hover:text-[#1677FF] focus-visible:outline-none focus-visible:underline dark:hover:text-[#60A5FA]"
                  >
                    Beranda
                  </a>
                </li>
                <li>
                  <a
                    href="#cara-kerja"
                    onClick={(e) => {
                      e.preventDefault();
                      scrollToSection('cara-kerja');
                    }}
                    className="transition-colors hover:text-[#1677FF] focus-visible:outline-none focus-visible:underline dark:hover:text-[#60A5FA]"
                  >
                    Cara Kerja
                  </a>
                </li>
                <li>
                  <a
                    href="#lini-bisnis"
                    onClick={(e) => {
                      e.preventDefault();
                      scrollToSection('lini-bisnis');
                    }}
                    className="transition-colors hover:text-[#1677FF] focus-visible:outline-none focus-visible:underline dark:hover:text-[#60A5FA]"
                  >
                    Lini Bisnis
                  </a>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => jumpToCatalog('all')}
                    className="text-left transition-colors hover:text-[#1677FF] focus-visible:outline-none focus-visible:underline dark:hover:text-[#60A5FA]"
                  >
                    Katalog Produk
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => {
                      if (onOpenPayPage) {
                        onOpenPayPage();
                      } else {
                        setLookupOpen(true);
                        setLookupError('');
                      }
                    }}
                    className="text-left transition-colors hover:text-[#1677FF] focus-visible:outline-none focus-visible:underline dark:hover:text-[#60A5FA]"
                  >
                    Cek Invoice
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={currentUser ? onEnterPortal : onOpenLogin}
                    className="text-left transition-colors hover:text-[#1677FF] focus-visible:outline-none focus-visible:underline dark:hover:text-[#60A5FA]"
                  >
                    Portal Pelanggan
                  </button>
                </li>
              </ul>

              <div className="mt-5 pt-4 border-t border-[#E6E8EC] dark:border-slate-800">
                <a
                  href={brandDirectWaUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 text-sm font-medium text-[#1D2129] transition-colors hover:text-[#1677FF] focus-visible:outline-none focus-visible:underline dark:text-slate-200 dark:hover:text-[#60A5FA]"
                >
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                    className="h-4 w-4 shrink-0 text-[#16A34A]"
                  >
                    <path d="M20.52 3.48A11.86 11.86 0 0 0 12.06 0C5.49 0 .14 5.35.14 11.92c0 2.1.55 4.15 1.59 5.96L0 24l6.3-1.65a11.9 11.9 0 0 0 5.76 1.47h.01c6.57 0 11.92-5.35 11.92-11.92 0-3.19-1.24-6.18-3.47-8.42Zm-8.46 18.32h-.01a9.89 9.89 0 0 1-5.04-1.38l-.36-.21-3.74.98 1-3.65-.24-.37a9.88 9.88 0 0 1-1.52-5.25c0-5.46 4.44-9.9 9.91-9.9 2.64 0 5.13 1.03 7 2.9a9.84 9.84 0 0 1 2.9 7c0 5.46-4.44 9.88-9.9 9.88Zm5.43-7.41c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.16-.17.2-.35.22-.64.07-.3-.15-1.26-.46-2.39-1.48-.88-.79-1.48-1.76-1.65-2.06-.17-.3-.02-.46.13-.6.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.07-.15-.67-1.62-.92-2.22-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.48 0 1.46 1.07 2.88 1.21 3.08.15.2 2.1 3.2 5.08 4.49.71.3 1.26.49 1.69.62.71.23 1.36.2 1.87.12.57-.09 1.76-.72 2.01-1.41.25-.7.25-1.29.17-1.41-.07-.12-.27-.2-.57-.35Z" />
                  </svg>
                  <span className="font-mono-tabular">{brandWhatsappRaw}</span>
                </a>
                {businessSettings?.email && (
                  <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                    {businessSettings.email}
                  </p>
                )}
              </div>
            </nav>
          </div>

          <div className="mt-12 flex flex-col justify-between gap-2 border-t border-[#E6E8EC] pt-6 text-xs text-slate-500 sm:flex-row sm:items-center dark:border-slate-800 dark:text-slate-400">
            <span>© {new Date().getFullYear()} {brandName}. All rights reserved.</span>
            <span>Built with Love, Shared with Happiness.</span>
          </div>
        </div>
      </footer>

      {/* Swipe-Up Product Detail Popup */}
      {activeProduct && (
        <div
          className="mcd-dialog-backdrop-in fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55 p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="product-detail-title"
          onClick={closeProductDetail}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={
              sheetDragY > 0
                ? { transform: `translateY(${sheetDragY}px)`, transition: 'none' }
                : undefined
            }
            className="mcd-sheet-up flex max-h-[90vh] w-full flex-col overflow-hidden rounded-t-lg border border-[#E6E8EC] bg-white shadow-xl sm:max-w-2xl sm:rounded-lg dark:border-slate-700 dark:bg-slate-900"
          >
            {/* Swipe handle & Header */}
            <div
              onTouchStart={handleSheetTouchStart}
              onTouchMove={handleSheetTouchMove}
              onTouchEnd={handleSheetTouchEnd}
              className="shrink-0 border-b border-[#E6E8EC] px-5 pb-3.5 pt-2.5 sm:pt-4 dark:border-slate-800"
            >
              <div className="mx-auto mb-2.5 h-1 w-10 rounded-full bg-slate-300 sm:hidden dark:bg-slate-700" />
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-[#1677FF] dark:text-[#60A5FA]">
                    {activeProduct.businessLineName} · {activeProduct.category} ·{' '}
                    {activeProduct.deliveryDays}
                  </div>
                  <h2
                    id="product-detail-title"
                    className="mt-1 font-display text-lg font-bold text-[#1D2129] sm:text-xl dark:text-white"
                  >
                    {activeProduct.name}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={closeProductDetail}
                  aria-label="Tutup detail produk"
                  className="shrink-0 rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
              {(() => {
                const images = Array.from(
                  new Set(
                    [activeProduct.thumbnailUrl, ...(activeProduct.galleryUrls || [])].filter((u) =>
                      isSafeMediaUrl(u),
                    ),
                  ),
                );
                const current = isSafeMediaUrl(activePreviewImage)
                  ? activePreviewImage
                  : images[0] || '';
                return (
                  <div className="space-y-2.5">
                    <div className="aspect-[16/10] overflow-hidden rounded-lg border border-[#E6E8EC] bg-[#EEF5FF] dark:border-slate-800 dark:bg-slate-800">
                      {current ? (
                        <img
                          src={current}
                          alt={activeProduct.name}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full flex-col items-center justify-center text-xs text-slate-400">
                          <Layers className="h-6 w-6 text-[#1677FF]" />
                          <span className="mt-1.5">{activeProduct.businessLineName}</span>
                        </div>
                      )}
                    </div>
                    {images.length > 1 && (
                      <div className="grid grid-cols-5 gap-2">
                        {images.map((imgUrl, idx) => (
                          <button
                            key={`${imgUrl}-${idx}`}
                            type="button"
                            onClick={() => setActivePreviewImage(imgUrl)}
                            className={`aspect-[4/3] overflow-hidden rounded-md border-2 transition-colors ${
                              current === imgUrl
                                ? 'border-[#1677FF]'
                                : 'border-[#E6E8EC] hover:border-slate-400 dark:border-slate-700'
                            }`}
                          >
                            <img
                              src={imgUrl}
                              alt={`${activeProduct.name} ${idx + 1}`}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })()}

              <div className="flex flex-wrap items-baseline justify-between gap-2 rounded-lg border border-[#E6E8EC] bg-[#FAFAFB] px-4 py-3 dark:border-slate-800 dark:bg-slate-800/50">
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {getBillingSchemeLabel(activeProduct.billingScheme)}
                  </div>
                  <div className="font-mono-tabular text-xl font-bold text-[#1677FF] dark:text-[#60A5FA]">
                    {formatRupiah(activeProduct.price)}
                    {getBillingSchemeSuffix(activeProduct.billingScheme)}
                  </div>
                </div>
                {activeProduct.trackStock && (
                  <div className="font-mono-tabular text-xs text-slate-600 dark:text-slate-300">
                    Tersedia: {Math.max(0, activeProduct.stock ?? 0)}
                  </div>
                )}
              </div>

              <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                {activeProduct.summary}
              </p>

              {activeProduct.features.length > 0 && (
                <div>
                  <h3 className="text-xs font-semibold text-[#1D2129] dark:text-slate-200">
                    Cakupan Layanan
                  </h3>
                  <ul className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {activeProduct.features.map((feat) => (
                      <li
                        key={feat}
                        className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300"
                      >
                        <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#52C41A]" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {(activeProduct.demoUrl ||
                activeProduct.demoUsername ||
                activeProduct.demoPassword) && (
                <div className="space-y-2.5 rounded-lg border border-[#E6E8EC] bg-[#FAFAFB] p-3.5 dark:border-slate-800 dark:bg-slate-800/50">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-[#1D2129] dark:text-slate-200">
                      Akses Demo
                    </h3>
                    {activeProduct.demoUrl && /^https?:\/\//i.test(activeProduct.demoUrl) && (
                      <a
                        href={activeProduct.demoUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-md bg-[#1677FF] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#0958D9]"
                      >
                        <ExternalLink className="h-3 w-3" />
                        <span>Buka Demo</span>
                      </a>
                    )}
                  </div>

                  {(activeProduct.demoUsername || activeProduct.demoPassword) && (
                    <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                      {activeProduct.demoUsername && (
                        <div className="flex items-center justify-between gap-2 rounded-md border border-[#E6E8EC] bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-900">
                          <div className="min-w-0 truncate">
                            <span className="text-slate-400">Username: </span>
                            <span className="font-mono-tabular font-medium text-[#1D2129] dark:text-slate-100">
                              {activeProduct.demoUsername}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard.writeText(activeProduct.demoUsername!);
                              setCopiedDemoField('username');
                              setTimeout(() => setCopiedDemoField(null), 1500);
                            }}
                            className="shrink-0 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-[#1677FF] dark:hover:bg-slate-800"
                            aria-label="Salin username demo"
                          >
                            {copiedDemoField === 'username' ? (
                              <Check className="h-3 w-3 text-[#52C41A]" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                          </button>
                        </div>
                      )}
                      {activeProduct.demoPassword && (
                        <div className="flex items-center justify-between gap-2 rounded-md border border-[#E6E8EC] bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-900">
                          <div className="min-w-0 truncate">
                            <span className="text-slate-400">Password: </span>
                            <span className="font-mono-tabular font-medium text-[#1D2129] dark:text-slate-100">
                              {activeProduct.demoPassword}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard.writeText(activeProduct.demoPassword!);
                              setCopiedDemoField('password');
                              setTimeout(() => setCopiedDemoField(null), 1500);
                            }}
                            className="shrink-0 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-[#1677FF] dark:hover:bg-slate-800"
                            aria-label="Salin password demo"
                          >
                            {copiedDemoField === 'password' ? (
                              <Check className="h-3 w-3 text-[#52C41A]" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Sticky Bottom Bar: Qty + Keranjang + Pesan Langsung */}
            <div className="shrink-0 border-t border-[#E6E8EC] bg-white px-5 py-3.5 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center justify-between gap-3">
                  <div className="inline-flex items-center rounded-lg border border-[#E6E8EC] bg-[#FAFAFB] dark:border-slate-700 dark:bg-slate-800">
                    <button
                      type="button"
                      onClick={() => setDetailQty((q) => Math.max(1, q - 1))}
                      disabled={detailQty <= 1}
                      aria-label="Kurangi jumlah"
                      className="inline-flex h-8 w-8 items-center justify-center text-slate-600 hover:text-[#1677FF] disabled:opacity-40 dark:text-slate-300"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <span className="font-mono-tabular min-w-[2rem] text-center text-xs font-semibold">
                      {detailQty}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const maxQty = activeProduct.trackStock
                          ? Math.max(1, activeProduct.stock ?? 1)
                          : 50;
                        setDetailQty((q) => Math.min(maxQty, q + 1));
                      }}
                      aria-label="Tambah jumlah"
                      className="inline-flex h-8 w-8 items-center justify-center text-slate-600 hover:text-[#1677FF] dark:text-slate-300"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="text-right sm:text-left">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Subtotal</div>
                    <div className="font-mono-tabular text-sm font-bold text-[#1D2129] dark:text-white">
                      {formatRupiah(activeProduct.price * detailQty)}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
                  <button
                    type="button"
                    onClick={() => {
                      onAddToCart(activeProduct.id, detailQty);
                      setCartToast(`${activeProduct.name} masuk ke Keranjang`);
                      closeProductDetail();
                    }}
                    className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-[#1677FF] bg-[#EEF5FF] px-3 text-xs font-semibold text-[#1677FF] whitespace-nowrap transition-colors hover:bg-[#DCE8FA] dark:border-[#60A5FA] dark:bg-blue-950/40 dark:text-[#60A5FA] dark:hover:bg-blue-950/70"
                  >
                    <ShoppingCart className="h-3.5 w-3.5" />
                    <span>Keranjang</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const chosen = activeProduct;
                      const chosenQty = detailQty;
                      closeProductDetail();
                      onStartCheckout({ productId: chosen.id, quantity: chosenQty });
                    }}
                    className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg bg-[#1677FF] px-3.5 text-xs font-semibold text-white whitespace-nowrap transition-colors hover:bg-[#0958D9] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB]"
                  >
                    <span>Pesan Langsung</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Cart Drawer (Keranjang) */}
      {cartOpen && (
        <div
          className="mcd-dialog-backdrop-in fixed inset-0 z-50 flex justify-end bg-slate-950/50"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cart-drawer-title"
          onClick={() => setCartOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="mcd-drawer-right flex h-full w-full max-w-md flex-col border-l border-[#E6E8EC] bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between border-b border-[#E6E8EC] px-5 py-4 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <ShoppingCart className="h-4 w-4 text-[#1677FF] dark:text-[#60A5FA]" />
                <h2
                  id="cart-drawer-title"
                  className="font-display text-base font-bold text-[#1D2129] dark:text-white"
                >
                  Keranjang
                </h2>
                {totalCartCount > 0 && (
                  <span className="font-mono-tabular text-xs text-slate-500">
                    ({totalCartCount} item)
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setCartOpen(false)}
                aria-label="Tutup Keranjang"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              {resolvedCartRows.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center py-12 text-center">
                  <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-[#EEF5FF] text-[#1677FF] dark:bg-blue-950/40 dark:text-[#60A5FA]">
                    <ShoppingBag className="h-6 w-6" />
                  </div>
                  <p className="mt-4 text-sm font-semibold text-[#1D2129] dark:text-white">
                    Keranjang masih kosong
                  </p>
                  <p className="mt-1 max-w-xs text-xs text-slate-500 dark:text-slate-400">
                    Pilih beberapa produk atau layanan dari katalog untuk memesan dalam satu invoice.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setCartOpen(false);
                      scrollToSection('katalog');
                    }}
                    className="mt-4 rounded-lg bg-[#1677FF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0958D9]"
                  >
                    Lihat Katalog
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  {resolvedCartRows.map(({ product, qty, subtotal }) => (
                    <div
                      key={product.id}
                      className="flex gap-3 rounded-lg border border-[#E6E8EC] bg-[#FAFAFB] p-3 dark:border-slate-800 dark:bg-slate-800/50"
                    >
                      <div className="h-16 w-16 shrink-0 overflow-hidden rounded-lg border border-[#E6E8EC] bg-[#EEF5FF] dark:border-slate-700 dark:bg-slate-800">
                        {isSafeMediaUrl(product.thumbnailUrl) ? (
                          <img
                            src={product.thumbnailUrl}
                            alt={product.name}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-[#1677FF]">
                            <Layers className="h-4 w-4" />
                          </div>
                        )}
                      </div>
                      <div className="flex min-w-0 flex-1 flex-col">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                              {product.businessLineName}
                            </div>
                            <div className="truncate text-xs font-semibold text-[#1D2129] dark:text-white">
                              {product.name}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => onRemoveFromCart(product.id)}
                            aria-label={`Hapus ${product.name}`}
                            className="shrink-0 rounded p-1 text-slate-400 hover:bg-red-50 hover:text-[#FF4D4F] dark:hover:bg-red-950/30"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        <div className="mt-2 flex items-center justify-between gap-2">
                          <div className="inline-flex items-center rounded-lg border border-[#E6E8EC] bg-white dark:border-slate-700 dark:bg-slate-900">
                            <button
                              type="button"
                              onClick={() => onUpdateCartQty(product.id, qty - 1)}
                              disabled={qty <= 1}
                              aria-label="Kurangi"
                              className="inline-flex h-7 w-7 items-center justify-center text-slate-600 hover:text-[#1677FF] disabled:opacity-40 dark:text-slate-300"
                            >
                              <Minus className="h-3 w-3" />
                            </button>
                            <span className="font-mono-tabular min-w-[1.75rem] text-center text-xs font-semibold">
                              {qty}
                            </span>
                            <button
                              type="button"
                              onClick={() => onUpdateCartQty(product.id, qty + 1)}
                              disabled={
                                product.trackStock
                                  ? qty >= Math.max(1, product.stock ?? 1)
                                  : qty >= 100
                              }
                              aria-label="Tambah"
                              className="inline-flex h-7 w-7 items-center justify-center text-slate-600 hover:text-[#1677FF] disabled:opacity-40 dark:text-slate-300"
                            >
                              <Plus className="h-3 w-3" />
                            </button>
                          </div>
                          <div className="font-mono-tabular text-xs font-semibold text-[#1D2129] dark:text-white">
                            {formatRupiah(subtotal)}
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {resolvedCartRows.length > 0 && (
              <div className="border-t border-[#E6E8EC] bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Total Tagihan ({totalCartCount} item)
                  </span>
                  <span className="font-mono-tabular text-base font-bold text-[#1677FF] dark:text-[#60A5FA]">
                    {formatRupiah(totalCartAmount)}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setCartOpen(false);
                    onStartCheckout();
                  }}
                  className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-[#1677FF] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#0958D9] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB]"
                >
                  <span>Checkout</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Cart Added Toast Notification */}
      {cartToast && !activeProduct && !cartOpen && (
        <div className="no-print fixed bottom-5 left-5 right-5 z-40 mx-auto flex max-w-md items-center justify-between gap-3 rounded-lg border border-[#DCE8FA] bg-white px-4 py-3 text-xs shadow-lg dark:border-slate-700 dark:bg-slate-900">
          <div className="flex min-w-0 items-center gap-2">
            <Check className="h-4 w-4 shrink-0 text-[#52C41A]" />
            <span className="truncate font-medium text-[#1D2129] dark:text-white">
              {cartToast}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setCartToast(null);
                setCartOpen(true);
              }}
              className="rounded-lg bg-[#1677FF] px-2.5 py-1.5 font-semibold text-white hover:bg-[#0958D9]"
            >
              Keranjang
            </button>
          </div>
        </div>
      )}

      {/* Invoice Lookup Modal */}
      {lookupOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-lg border border-[#E6E8EC] bg-white p-6 shadow-xl dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-[#E6E8EC] pb-3 dark:border-slate-800">
              <h3 className="font-display text-lg font-semibold">Cek Tagihan &amp; Bayar</h3>
              <button
                type="button"
                onClick={() => {
                  setLookupOpen(false);
                  if (initialInvoiceNumber) onPublicInvoiceChange?.(undefined);
                }}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
              Masukkan nomor WhatsApp pemesan untuk melihat rincian tagihan, metode pembayaran, dan unggah bukti transfer tanpa perlu login.
            </p>
            <form onSubmit={handleLookupInvoice} className="mt-4 space-y-3.5">
              {lookupError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                  {lookupError}
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Nomor Invoice
                </label>
                <input
                  type="text"
                  required
                  value={lookupInvoice}
                  onChange={(e) => setLookupInvoice(e.target.value)}
                  placeholder="Contoh: IN2026120001 atau INV-QI-202612-007"
                  className="font-mono-tabular mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-sm uppercase focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Nomor WhatsApp Pemesan
                </label>
                <input
                  type="tel"
                  required
                  autoFocus={Boolean(initialInvoiceNumber)}
                  value={lookupPhone}
                  onChange={(e) => setLookupPhone(e.target.value)}
                  placeholder="087811229900"
                  className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-sm focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <button
                type="submit"
                disabled={lookupLoading}
                className="w-full rounded-lg bg-[#1677FF] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0958D9] disabled:opacity-60"
              >
                {lookupLoading ? 'Membuka Tagihan...' : 'Buka Rincian Tagihan & Bayar'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Issued Invoice & Payment Proof Modal */}
      {issuedOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-lg border border-[#E6E8EC] bg-white p-6 shadow-xl dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-4 border-b border-[#E6E8EC] pb-4 dark:border-slate-800">
              <div>
                <p className="text-xs font-medium text-[#1677FF]">
                  Media Creative Digital · Invoice Resmi
                </p>
                <h2 className="font-mono-tabular mt-1 text-xl font-bold text-[#1D2129] dark:text-white">
                  {issuedOrder.invoiceNumber}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Diterbitkan {formatDateTime(issuedOrder.createdAt)}
                  {issuedSalesSummary?.dueDate ? ` · Jatuh tempo ${issuedSalesSummary.dueDate}` : ''}
                </p>
              </div>
              <div className="no-print flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E8EC] px-3 py-1.5 text-xs font-medium hover:bg-[#F5F6F8] dark:border-slate-700 dark:hover:bg-slate-800"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>Cetak</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIssuedOrder(null);
                    setIssuedSalesSummary(null);
                    onPublicInvoiceChange?.(undefined);
                  }}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-4 text-xs sm:grid-cols-2">
              <div className="rounded-lg border border-[#E6E8EC] p-3.5 dark:border-slate-800">
                <div className="text-slate-400">Ditagihkan Kepada</div>
                <div className="mt-1 text-sm font-semibold text-[#1D2129] dark:text-white">
                  {issuedOrder.clientName}
                </div>
                <div className="mt-0.5 text-slate-600 dark:text-slate-300">
                  {issuedOrder.clientEmail}
                </div>
                <div className="font-mono-tabular mt-0.5 text-slate-600 dark:text-slate-300">
                  +{issuedOrder.clientPhone}
                </div>
              </div>
              <div className="rounded-lg border border-[#E6E8EC] p-3.5 dark:border-slate-800">
                <div className="text-slate-400">Status Tagihan &amp; Pembayaran</div>
                <div className="mt-1 text-sm font-semibold text-[#1D2129] dark:text-white">
                  {issuedOrder.paymentStatus === 'void' || issuedOrder.orderStatus === 'dibatalkan'
                    ? 'Dibatalkan (Void)'
                    : issuedOrder.paymentStatus === 'paid'
                      ? 'Lunas ✅'
                      : issuedOrder.paymentStatus === 'dp' || issuedOrder.paymentStatus === 'cicil'
                        ? 'Pembayaran Sebagian (DP / Cicil)'
                        : issuedOrder.paymentStatus === 'submitted'
                          ? 'Menunggu Verifikasi Admin'
                          : 'Menunggu Pembayaran'}
                </div>
                {issuedSalesSummary && issuedSalesSummary.paidAmount > 0 && (
                  <div className="mt-1 space-y-0.5 text-slate-600 dark:text-slate-300">
                    <div>
                      Sudah dibayar:{' '}
                      <span className="font-mono-tabular font-semibold text-emerald-600 dark:text-emerald-400">
                        {formatRupiah(issuedSalesSummary.paidAmount)}
                      </span>
                    </div>
                    {issuedSalesSummary.remainingAmount > 0 && (
                      <div>
                        Sisa tagihan:{' '}
                        <span className="font-mono-tabular font-semibold text-amber-600 dark:text-amber-400">
                          {formatRupiah(issuedSalesSummary.remainingAmount)}
                        </span>
                      </div>
                    )}
                  </div>
                )}
                {issuedOrder.partnerCode && (
                  <div className="mt-1 text-slate-500">
                    Kode Partner: {issuedOrder.partnerCode}
                  </div>
                )}
              </div>
            </div>

            {(issuedOrder.paymentStatus === 'void' || issuedOrder.orderStatus === 'dibatalkan') && (
              <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
                <div className="font-semibold">Pesanan / Invoice Dibatalkan</div>
                <p className="mt-0.5">
                  {issuedSalesSummary?.cancelReason
                    ? `Keterangan: ${issuedSalesSummary.cancelReason}`
                    : 'Pesanan ini telah dibatalkan. Hubungi Info & Layanan 085158636606 jika memerlukan bantuan.'}
                </p>
              </div>
            )}

            <div className="mt-4 overflow-hidden rounded-lg border border-[#E6E8EC] dark:border-slate-800">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#FAFAFB] text-slate-500 dark:bg-slate-800/70 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Produk / Layanan</th>
                    <th className="px-4 py-2.5 text-right font-medium">Qty</th>
                    <th className="px-4 py-2.5 text-right font-medium">Harga Satuan</th>
                    <th className="px-4 py-2.5 text-right font-medium">Subtotal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
                  {issuedSalesSummary?.items && issuedSalesSummary.items.length > 0 ? (
                    issuedSalesSummary.items.map((item, idx) => (
                      <tr key={`${item.productName}-${idx}`}>
                        <td className="px-4 py-3">
                          <div className="font-medium text-[#1D2129] dark:text-white">
                            {item.productName}
                          </div>
                        </td>
                        <td className="font-mono-tabular px-4 py-3 text-right">{item.qty}</td>
                        <td className="font-mono-tabular px-4 py-3 text-right">
                          {formatRupiah(item.unitPrice)}
                        </td>
                        <td className="font-mono-tabular px-4 py-3 text-right font-semibold">
                          {formatRupiah(item.subtotal)}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td className="px-4 py-3">
                        <div className="font-medium text-[#1D2129] dark:text-white">
                          {issuedOrder.productName}
                        </div>
                        {issuedOrder.notes && (
                          <div className="mt-0.5 text-slate-500">{issuedOrder.notes}</div>
                        )}
                      </td>
                      <td className="font-mono-tabular px-4 py-3 text-right">
                        {issuedOrder.quantity}
                      </td>
                      <td className="font-mono-tabular px-4 py-3 text-right">
                        {formatRupiah(issuedOrder.unitPrice)}
                      </td>
                      <td className="font-mono-tabular px-4 py-3 text-right font-semibold">
                        {formatRupiah(issuedOrder.totalAmount)}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {issuedWaLog && (
              <div className="no-print mt-4 rounded-lg border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200">
                <div className="font-semibold">
                  Notifikasi WhatsApp Fonnte ({issuedWaLog.deliveryMode === 'fonnte_live' ? 'Terkirim via Fonnte' : 'Mode Simulasi Preview'})
                </div>
                <p className="mt-1 whitespace-pre-line text-[11px] opacity-90">
                  Tujuan +{issuedWaLog.recipientPhone} — {issuedWaLog.providerResponse}
                </p>
              </div>
            )}

            {issuedOrder.paymentStatus !== 'paid' &&
              issuedOrder.paymentStatus !== 'void' &&
              issuedOrder.orderStatus !== 'dibatalkan' && (() => {
              const payableAmount =
                issuedSalesSummary && issuedSalesSummary.remainingAmount > 0
                  ? issuedSalesSummary.remainingAmount
                  : issuedOrder.totalAmount;
              const matchedOrderMethod = issuedOrder.paymentMethodId
                ? catalogPaymentMethods.find((m) => m.id === issuedOrder.paymentMethodId) ??
                  paymentMethods.find((m) => m.id === issuedOrder.paymentMethodId)
                : undefined;
              const resolvedQrisAccounts: Array<{ id: string; label: string; imageUrl: string }> = [];
              if (isSafeMediaUrl(issuedOrder.paymentQrisUrl)) {
                resolvedQrisAccounts.push({
                  id: issuedOrder.paymentMethodId || 'order-qris',
                  label: issuedOrder.paymentMethodName || 'QRIS Pembayaran',
                  imageUrl: resolveMediaUrl(issuedOrder.paymentQrisUrl!),
                });
              } else if (
                matchedOrderMethod?.accountType === 'qris' &&
                isSafeMediaUrl(resolveMediaUrl(matchedOrderMethod.qrisImageUrl))
              ) {
                resolvedQrisAccounts.push({
                  id: matchedOrderMethod.id,
                  label: matchedOrderMethod.name,
                  imageUrl: resolveMediaUrl(matchedOrderMethod.qrisImageUrl!),
                });
              } else if (!issuedOrder.paymentMethodId) {
                for (const m of catalogPaymentMethods) {
                  const resolvedQris = resolveMediaUrl(m.qrisImageUrl);
                  if (m.accountType === 'qris' && isSafeMediaUrl(resolvedQris)) {
                    resolvedQrisAccounts.push({
                      id: m.id,
                      label: m.name,
                      imageUrl: resolvedQris,
                    });
                  }
                }
              }

              return (
                <div className="mt-4 rounded-lg border border-[#E6E8EC] bg-[#FAFAFB] p-4 dark:border-slate-800 dark:bg-slate-800/50">
                  <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                    <div className="flex-1">
                      <div className="text-xs font-semibold text-[#1D2129] dark:text-white">
                        Instruksi Pembayaran &amp; Unggah Bukti Bayar
                      </div>
                      {issuedOrder.paymentAccountInfo ? (
                        <div className="mt-1.5 flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                          <BankLogoBadge
                            bankLogoSlug={matchedOrderMethod?.bankLogoSlug}
                            bankName={
                              matchedOrderMethod?.bankName ||
                              issuedOrder.paymentMethodName ||
                              issuedOrder.paymentAccountInfo
                            }
                            accountType={matchedOrderMethod?.accountType}
                            size="sm"
                          />
                          <span>
                            Metode terpilih: <strong>{issuedOrder.paymentMethodName}</strong> —{' '}
                            <span className="font-mono-tabular font-medium">
                              {issuedOrder.paymentAccountInfo}
                            </span>{' '}
                            sesuai nominal invoice.
                          </span>
                        </div>
                      ) : catalogPaymentMethods.length > 0 ? (
                        <ul className="mt-1.5 space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                          {catalogPaymentMethods.map((m) => (
                            <li key={m.id} className="flex items-center gap-2">
                              <BankLogoBadge
                                bankLogoSlug={m.bankLogoSlug}
                                bankName={m.bankName}
                                accountType={m.accountType}
                                size="sm"
                              />
                              <span>
                                <strong>{m.name}</strong>: {m.bankName}{' '}
                                {m.accountNumber && m.accountNumber !== '-' ? (
                                  <span className="font-mono-tabular">{m.accountNumber}</span>
                                ) : null}{' '}
                                a.n. {m.accountHolder}
                              </span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          Hubungi admin Media Creative Digital untuk informasi rekening pembayaran.
                        </p>
                      )}

                      {resolvedQrisAccounts.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-3">
                          {resolvedQrisAccounts.map((qris) => (
                            <div
                              key={qris.id}
                              className="flex flex-col items-center rounded-lg border border-[#E6E8EC] bg-white p-3 dark:border-slate-700 dark:bg-slate-900"
                            >
                              <div className="mb-1.5 text-[11px] font-semibold text-[#1D2129] dark:text-white">
                                Scan {qris.label}
                              </div>
                              <img
                                src={qris.imageUrl}
                                alt={`QRIS ${qris.label}`}
                                referrerPolicy="no-referrer"
                                className="h-44 w-44 rounded-md border border-[#E6E8EC] bg-white object-contain p-1.5 dark:border-slate-700"
                              />
                              <div className="mt-1.5 text-[10px] text-slate-500">
                                Nominal: {formatRupiah(payableAmount)}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                    <label className="no-print inline-flex shrink-0 cursor-pointer items-center gap-2 rounded-lg bg-[#1677FF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0958D9]">
                      <Upload className="h-3.5 w-3.5" />
                      <span>{proofUploading ? 'Mengunggah...' : 'Unggah Bukti Transfer'}</span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif,.heic,.heif,application/pdf"
                        className="hidden"
                        disabled={proofUploading}
                        onChange={handleUploadProof}
                      />
                    </label>
                  </div>
                  {proofMessage && (
                    <p className="no-print mt-2 text-xs font-medium text-[#1677FF]">{proofMessage}</p>
                  )}
                  {issuedOrder.paymentProofUrl && isSafeMediaUrl(resolveMediaUrl(issuedOrder.paymentProofUrl)) && (
                    <p className="no-print mt-2 text-xs text-slate-600 dark:text-slate-300">
                      Bukti bayar tersimpan:{' '}
                      <a
                        href={resolveMediaUrl(issuedOrder.paymentProofUrl)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[#1677FF] underline"
                      >
                        Lihat file bukti
                      </a>
                    </p>
                  )}
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* Floating Smooth Back-to-Top Button */}
      {!activeProduct && !cartOpen && !lookupOpen && !issuedOrder && (
        <button
          type="button"
          onClick={() => scrollToSection('beranda')}
          aria-label="Kembali ke atas"
          title="Kembali ke atas"
          className={`no-print fixed bottom-5 right-5 z-20 inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#E6E8EC] bg-white/95 text-[#1D2129] shadow-md backdrop-blur transition-[opacity,transform,border-color,color] duration-200 hover:border-[#1677FF] hover:text-[#1677FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1677FF] motion-reduce:transition-none dark:border-slate-700 dark:bg-slate-800/95 dark:text-slate-100 dark:hover:border-[#60A5FA] dark:hover:text-[#60A5FA] ${
            showBackToTop
              ? 'pointer-events-auto translate-y-0 opacity-100'
              : 'pointer-events-none translate-y-3 opacity-0'
          }`}
        >
          <ArrowUp className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
