import alloSvg from 'idn-finlogos/icons/allo';
import astraPaySvg from 'idn-finlogos/icons/astra-pay';
import bankBjbSvg from 'idn-finlogos/icons/bank-bjb';
import bankBpdAcehSvg from 'idn-finlogos/icons/bank-bpd-aceh';
import bankBpdBaliSvg from 'idn-finlogos/icons/bank-bpd-bali';
import bankBpdDiySvg from 'idn-finlogos/icons/bank-bpd-diy';
import bankBpdJatengSvg from 'idn-finlogos/icons/bank-bpd-jateng';
import bankBpdJatimSvg from 'idn-finlogos/icons/bank-bpd-jatim';
import bankBpdSumselBabelSvg from 'idn-finlogos/icons/bank-bpd-sumsel-babel';
import bankBpdSumutSvg from 'idn-finlogos/icons/bank-bpd-sumut';
import bankDkiSvg from 'idn-finlogos/icons/bank-dki-old';
import bankNagariSvg from 'idn-finlogos/icons/bank-nagari';
import bcaSvg from 'idn-finlogos/icons/bca';
import bcaSyariahSvg from 'idn-finlogos/icons/bca-syariah';
import biFastSvg from 'idn-finlogos/icons/bi-fast';
import bluBcaSvg from 'idn-finlogos/icons/blu-bca';
import bniSvg from 'idn-finlogos/icons/bni';
import briSvg from 'idn-finlogos/icons/bri';
import bsiSvg from 'idn-finlogos/icons/bsi';
import btnSvg from 'idn-finlogos/icons/btn';
import btnSyariahSvg from 'idn-finlogos/icons/btn-syariah';
import cimbNiagaSvg from 'idn-finlogos/icons/cimb-niaga';
import cimbNiagaSyariahSvg from 'idn-finlogos/icons/cimb-niaga-syariah';
import citibankSvg from 'idn-finlogos/icons/citibank';
import danaSvg from 'idn-finlogos/icons/dana';
import danamonSvg from 'idn-finlogos/icons/danamon';
import danamonSyariahSvg from 'idn-finlogos/icons/danamon-syariah';
import dbsSvg from 'idn-finlogos/icons/dbs';
import dokuSvg from 'idn-finlogos/icons/doku';
import flipSvg from 'idn-finlogos/icons/flip';
import gopaySvg from 'idn-finlogos/icons/gopay';
import hsbcSvg from 'idn-finlogos/icons/hsbc';
import jagoSvg from 'idn-finlogos/icons/jago';
import jeniusSvg from 'idn-finlogos/icons/jenius';
import kbBukopinSvg from 'idn-finlogos/icons/kb-bukopin';
import kebHanaBankSvg from 'idn-finlogos/icons/keb-hana-bank';
import kromSvg from 'idn-finlogos/icons/krom';
import lineBankSvg from 'idn-finlogos/icons/line-bank';
import linkajaSvg from 'idn-finlogos/icons/linkaja';
import mandiriSvg from 'idn-finlogos/icons/mandiri';
import maybankSvg from 'idn-finlogos/icons/maybank';
import megaSvg from 'idn-finlogos/icons/mega';
import megaSyariahSvg from 'idn-finlogos/icons/mega-syariah';
import midtransSvg from 'idn-finlogos/icons/midtrans';
import muamalatSvg from 'idn-finlogos/icons/muamalat';
import neobankSvg from 'idn-finlogos/icons/neobank';
import ocbcNispSvg from 'idn-finlogos/icons/ocbc-nisp';
import ovoSvg from 'idn-finlogos/icons/ovo';
import paninDubaiSyariahSvg from 'idn-finlogos/icons/panin-dubai-syariah';
import paninbankSvg from 'idn-finlogos/icons/paninbank';
import permataSvg from 'idn-finlogos/icons/permata';
import qrisSvg from 'idn-finlogos/icons/qris';
import seabankSvg from 'idn-finlogos/icons/seabank';
import shopeePaySvg from 'idn-finlogos/icons/shopee-pay';
import sinarmasSvg from 'idn-finlogos/icons/sinarmas';
import superbankSvg from 'idn-finlogos/icons/superbank';
import uobSvg from 'idn-finlogos/icons/uob';
import xenditSvg from 'idn-finlogos/icons/xendit';
import type { CashBankAccountType } from '../types/domain.ts';

export type FinLogoGroup = 'bank' | 'ewallet' | 'qris' | 'gateway';

export interface FinLogoOption {
  slug: string;
  name: string;
  group: FinLogoGroup;
  defaultAccountType: CashBankAccountType;
  aliases: string[];
  dataUri: string;
}

function svgToDataUri(rawSvg: string): string {
  let svg = rawSvg.trim();
  if (!svg.includes('xmlns=')) {
    svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  const hasWidth = /<svg[^>]*\bwidth=/.test(svg);
  const hasHeight = /<svg[^>]*\bheight=/.test(svg);
  if (!hasWidth || !hasHeight) {
    const vbMatch = svg.match(/viewBox=["']\s*[\d.-]+\s+[\d.-]+\s+([\d.-]+)\s+([\d.-]+)\s*["']/);
    if (vbMatch) {
      const w = vbMatch[1];
      const h = vbMatch[2];
      const dims = `${hasWidth ? '' : ` width="${w}"`}${hasHeight ? '' : ` height="${h}"`}`;
      svg = svg.replace('<svg', `<svg${dims}`);
    }
  }
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export const FINLOGO_OPTIONS: FinLogoOption[] = [
  // Bank Umum & BUMN
  {
    slug: 'bca',
    name: 'Bank BCA',
    group: 'bank',
    defaultAccountType: 'bank',
    aliases: ['bca', 'bank central asia', 'transfer bca', 'bca va'],
    dataUri: svgToDataUri(bcaSvg),
  },
  {
    slug: 'mandiri',
    name: 'Bank Mandiri',
    group: 'bank',
    defaultAccountType: 'bank',
    aliases: ['mandiri', 'bank mandiri', 'transfer mandiri', 'livin'],
    dataUri: svgToDataUri(mandiriSvg),
  },
  {
    slug: 'bri',
    name: 'Bank BRI',
    group: 'bank',
    defaultAccountType: 'bank',
    aliases: ['bri', 'bank bri', 'bank rakyat indonesia', 'brimo'],
    dataUri: svgToDataUri(briSvg),
  },
  {
    slug: 'bni',
    name: 'Bank BNI',
    group: 'bank',
    defaultAccountType: 'bank',
    aliases: ['bni', 'bank bni', 'bank negara indonesia', 'wondr'],
    dataUri: svgToDataUri(bniSvg),
  },
  {
    slug: 'bsi',
    name: 'Bank BSI',
    group: 'bank',
    defaultAccountType: 'bank',
    aliases: ['bsi', 'bank syariah indonesia', 'syariah indonesia'],
    dataUri: svgToDataUri(bsiSvg),
  },
  {
    slug: 'btn',
    name: 'Bank BTN',
    group: 'bank',
    defaultAccountType: 'bank',
    aliases: ['btn', 'bank tabungan negara'],
    dataUri: svgToDataUri(btnSvg),
  },
  {
    slug: 'cimb-niaga',
    name: 'CIMB Niaga',
    group: 'bank',
    defaultAccountType: 'bank',
    aliases: ['cimb', 'cimb niaga', 'octo'],
    dataUri: svgToDataUri(cimbNiagaSvg),
  },
  {
    slug: 'permata',
    name: 'Permata Bank',
    group: 'bank',
    defaultAccountType: 'bank',
    aliases: ['permata', 'permata bank', 'bank permata'],
    dataUri: svgToDataUri(permataSvg),
  },
  {
    slug: 'danamon',
    name: 'Bank Danamon',
    group: 'bank',
    defaultAccountType: 'bank',
    aliases: ['danamon', 'bank danamon'],
    dataUri: svgToDataUri(danamonSvg),
  },
  {
    slug: 'ocbc-nisp',
    name: 'OCBC NISP',
    group: 'bank',
    defaultAccountType: 'bank',
    aliases: ['ocbc', 'ocbc nisp'],
    dataUri: svgToDataUri(ocbcNispSvg),
  },
  {
    slug: 'maybank',
    name: 'Maybank Indonesia',
    group: 'bank',
    defaultAccountType: 'bank',
    aliases: ['maybank', 'bii'],
    dataUri: svgToDataUri(maybankSvg),
  },
  {
    slug: 'paninbank',
    name: 'PaninBank',
    group: 'bank',
    defaultAccountType: 'bank',
    aliases: ['panin', 'panin bank', 'paninbank'],
    dataUri: svgToDataUri(paninbankSvg),
  },
  {
    slug: 'mega',
    name: 'Bank Mega',
    group: 'bank',
    defaultAccountType: 'bank',
    aliases: ['mega', 'bank mega'],
    dataUri: svgToDataUri(megaSvg),
  },
  {
    slug: 'kb-bukopin',
    name: 'KB Bukopin',
    group: 'bank',
    defaultAccountType: 'bank',
    aliases: ['bukopin', 'kb bukopin', 'kb bank'],
    dataUri: svgToDataUri(kbBukopinSvg),
  },
  {
    slug: 'sinarmas',
    name: 'Bank Sinarmas',
    group: 'bank',
    defaultAccountType: 'bank',
    aliases: ['sinarmas', 'bank sinarmas'],
    dataUri: svgToDataUri(sinarmasSvg),
  },
  {
    slug: 'uob',
    name: 'UOB Indonesia',
    group: 'bank',
    defaultAccountType: 'bank',
    aliases: ['uob', 'tmrw'],
    dataUri: svgToDataUri(uobSvg),
  },
  {
    slug: 'hsbc',
    name: 'HSBC Indonesia',
    group: 'bank',
    defaultAccountType: 'bank',
    aliases: ['hsbc'],
    dataUri: svgToDataUri(hsbcSvg),
  },
  {
    slug: 'citibank',
    name: 'Citibank',
    group: 'bank',
    defaultAccountType: 'bank',
    aliases: ['citibank', 'citi'],
    dataUri: svgToDataUri(citibankSvg),
  },
  {
    slug: 'dbs',
    name: 'Bank DBS / digibank',
    group: 'bank',
    defaultAccountType: 'bank',
    aliases: ['dbs', 'digibank'],
    dataUri: svgToDataUri(dbsSvg),
  },
  {
    slug: 'keb-hana-bank',
    name: 'KEB Hana Bank',
    group: 'bank',
    defaultAccountType: 'bank',
    aliases: ['hana', 'keb hana'],
    dataUri: svgToDataUri(kebHanaBankSvg),
  },
  // Bank Digital & Syariah
  {
    slug: 'jago',
    name: 'Bank Jago',
    group: 'bank',
    defaultAccountType: 'bank',
    aliases: ['jago', 'bank jago'],
    dataUri: svgToDataUri(jagoSvg),
  },
  {
    slug: 'seabank',
    name: 'SeaBank',
    group: 'bank',
    defaultAccountType: 'bank',
    aliases: ['seabank', 'sea bank'],
    dataUri: svgToDataUri(seabankSvg),
  },
  {
    slug: 'blu-bca',
    name: 'blu by BCA Digital',
    group: 'bank',
    defaultAccountType: 'bank',
    aliases: ['blu', 'blu bca', 'bca digital'],
    dataUri: svgToDataUri(bluBcaSvg),
  },
  {
    slug: 'jenius',
    name: 'Jenius (BTPN)',
    group: 'bank',
    defaultAccountType: 'bank',
    aliases: ['jenius', 'btpn', 'smbc'],
    dataUri: svgToDataUri(jeniusSvg),
  },
  {
    slug: 'allo',
    name: 'Allo Bank',
    group: 'bank',
    defaultAccountType: 'bank',
    aliases: ['allo', 'allo bank'],
    dataUri: svgToDataUri(alloSvg),
  },
  {
    slug: 'line-bank',
    name: 'LINE Bank',
    group: 'bank',
    defaultAccountType: 'bank',
    aliases: ['line bank'],
    dataUri: svgToDataUri(lineBankSvg),
  },
  {
    slug: 'superbank',
    name: 'Superbank',
    group: 'bank',
    defaultAccountType: 'bank',
    aliases: ['superbank'],
    dataUri: svgToDataUri(superbankSvg),
  },
  {
    slug: 'krom',
    name: 'Krom Bank',
    group: 'bank',
    defaultAccountType: 'bank',
    aliases: ['krom', 'krom bank'],
    dataUri: svgToDataUri(kromSvg),
  },
  {
    slug: 'neobank',
    name: 'Bank Neo Commerce (BNC)',
    group: 'bank',
    defaultAccountType: 'bank',
    aliases: ['neobank', 'neo commerce', 'bnc'],
    dataUri: svgToDataUri(neobankSvg),
  },
  {
    slug: 'bca-syariah',
    name: 'BCA Syariah',
    group: 'bank',
    defaultAccountType: 'bank',
    aliases: ['bca syariah'],
    dataUri: svgToDataUri(bcaSyariahSvg),
  },
  {
    slug: 'muamalat',
    name: 'Bank Muamalat',
    group: 'bank',
    defaultAccountType: 'bank',
    aliases: ['muamalat', 'bank muamalat'],
    dataUri: svgToDataUri(muamalatSvg),
  },
  {
    slug: 'btn-syariah',
    name: 'BTN Syariah',
    group: 'bank',
    defaultAccountType: 'bank',
    aliases: ['btn syariah'],
    dataUri: svgToDataUri(btnSyariahSvg),
  },
  {
    slug: 'cimb-niaga-syariah',
    name: 'CIMB Niaga Syariah',
    group: 'bank',
    defaultAccountType: 'bank',
    aliases: ['cimb syariah', 'cimb niaga syariah'],
    dataUri: svgToDataUri(cimbNiagaSyariahSvg),
  },
  {
    slug: 'danamon-syariah',
    name: 'Danamon Syariah',
    group: 'bank',
    defaultAccountType: 'bank',
    aliases: ['danamon syariah'],
    dataUri: svgToDataUri(danamonSyariahSvg),
  },
  {
    slug: 'mega-syariah',
    name: 'Bank Mega Syariah',
    group: 'bank',
    defaultAccountType: 'bank',
    aliases: ['mega syariah'],
    dataUri: svgToDataUri(megaSyariahSvg),
  },
  {
    slug: 'panin-dubai-syariah',
    name: 'Panin Dubai Syariah',
    group: 'bank',
    defaultAccountType: 'bank',
    aliases: ['panin dubai', 'panin syariah'],
    dataUri: svgToDataUri(paninDubaiSyariahSvg),
  },
  // Bank Daerah (BPD)
  {
    slug: 'bank-bjb',
    name: 'Bank BJB',
    group: 'bank',
    defaultAccountType: 'bank',
    aliases: ['bjb', 'bank bjb'],
    dataUri: svgToDataUri(bankBjbSvg),
  },
  {
    slug: 'bank-dki-old',
    name: 'Bank DKI',
    group: 'bank',
    defaultAccountType: 'bank',
    aliases: ['bank dki', 'dki'],
    dataUri: svgToDataUri(bankDkiSvg),
  },
  {
    slug: 'bank-bpd-jateng',
    name: 'Bank Jateng',
    group: 'bank',
    defaultAccountType: 'bank',
    aliases: ['jateng', 'bank jateng', 'bpd jateng'],
    dataUri: svgToDataUri(bankBpdJatengSvg),
  },
  {
    slug: 'bank-bpd-jatim',
    name: 'Bank Jatim',
    group: 'bank',
    defaultAccountType: 'bank',
    aliases: ['jatim', 'bank jatim', 'bpd jatim'],
    dataUri: svgToDataUri(bankBpdJatimSvg),
  },
  {
    slug: 'bank-bpd-bali',
    name: 'Bank BPD Bali',
    group: 'bank',
    defaultAccountType: 'bank',
    aliases: ['bpd bali', 'bank bali'],
    dataUri: svgToDataUri(bankBpdBaliSvg),
  },
  {
    slug: 'bank-bpd-diy',
    name: 'Bank BPD DIY',
    group: 'bank',
    defaultAccountType: 'bank',
    aliases: ['bpd diy', 'bank diy'],
    dataUri: svgToDataUri(bankBpdDiySvg),
  },
  {
    slug: 'bank-bpd-sumut',
    name: 'Bank Sumut',
    group: 'bank',
    defaultAccountType: 'bank',
    aliases: ['sumut', 'bank sumut', 'bpd sumut'],
    dataUri: svgToDataUri(bankBpdSumutSvg),
  },
  {
    slug: 'bank-nagari',
    name: 'Bank Nagari (Sumbar)',
    group: 'bank',
    defaultAccountType: 'bank',
    aliases: ['nagari', 'bank nagari'],
    dataUri: svgToDataUri(bankNagariSvg),
  },
  {
    slug: 'bank-bpd-sumsel-babel',
    name: 'Bank Sumsel Babel',
    group: 'bank',
    defaultAccountType: 'bank',
    aliases: ['sumsel babel', 'bank sumsel'],
    dataUri: svgToDataUri(bankBpdSumselBabelSvg),
  },
  {
    slug: 'bank-bpd-aceh',
    name: 'Bank Aceh Syariah',
    group: 'bank',
    defaultAccountType: 'bank',
    aliases: ['bank aceh', 'bpd aceh'],
    dataUri: svgToDataUri(bankBpdAcehSvg),
  },
  // QRIS & Switching
  {
    slug: 'qris',
    name: 'QRIS Nasional',
    group: 'qris',
    defaultAccountType: 'qris',
    aliases: ['qris', 'qris nasional', 'qr'],
    dataUri: svgToDataUri(qrisSvg),
  },
  {
    slug: 'bi-fast',
    name: 'BI-FAST',
    group: 'qris',
    defaultAccountType: 'virtual_account',
    aliases: ['bi-fast', 'bi fast'],
    dataUri: svgToDataUri(biFastSvg),
  },
  // E-Wallet & Payment Gateway
  {
    slug: 'gopay',
    name: 'GoPay',
    group: 'ewallet',
    defaultAccountType: 'ewallet',
    aliases: ['gopay', 'go-pay'],
    dataUri: svgToDataUri(gopaySvg),
  },
  {
    slug: 'ovo',
    name: 'OVO',
    group: 'ewallet',
    defaultAccountType: 'ewallet',
    aliases: ['ovo'],
    dataUri: svgToDataUri(ovoSvg),
  },
  {
    slug: 'dana',
    name: 'DANA',
    group: 'ewallet',
    defaultAccountType: 'ewallet',
    aliases: ['dana'],
    dataUri: svgToDataUri(danaSvg),
  },
  {
    slug: 'shopee-pay',
    name: 'ShopeePay',
    group: 'ewallet',
    defaultAccountType: 'ewallet',
    aliases: ['shopeepay', 'shopee pay'],
    dataUri: svgToDataUri(shopeePaySvg),
  },
  {
    slug: 'linkaja',
    name: 'LinkAja',
    group: 'ewallet',
    defaultAccountType: 'ewallet',
    aliases: ['linkaja', 'link aja'],
    dataUri: svgToDataUri(linkajaSvg),
  },
  {
    slug: 'astra-pay',
    name: 'AstraPay',
    group: 'ewallet',
    defaultAccountType: 'ewallet',
    aliases: ['astrapay', 'astra pay'],
    dataUri: svgToDataUri(astraPaySvg),
  },
  {
    slug: 'doku',
    name: 'DOKU',
    group: 'gateway',
    defaultAccountType: 'virtual_account',
    aliases: ['doku'],
    dataUri: svgToDataUri(dokuSvg),
  },
  {
    slug: 'midtrans',
    name: 'Midtrans',
    group: 'gateway',
    defaultAccountType: 'virtual_account',
    aliases: ['midtrans'],
    dataUri: svgToDataUri(midtransSvg),
  },
  {
    slug: 'xendit',
    name: 'Xendit',
    group: 'gateway',
    defaultAccountType: 'virtual_account',
    aliases: ['xendit'],
    dataUri: svgToDataUri(xenditSvg),
  },
  {
    slug: 'flip',
    name: 'Flip',
    group: 'gateway',
    defaultAccountType: 'bank',
    aliases: ['flip'],
    dataUri: svgToDataUri(flipSvg),
  },
];

export const FINLOGO_GROUP_LABELS: Record<FinLogoGroup, string> = {
  bank: 'Bank Transfer & Digital',
  qris: 'QRIS & Switching',
  ewallet: 'E-Wallet',
  gateway: 'Payment Gateway / VA',
};

const BY_SLUG = new Map<string, FinLogoOption>(
  FINLOGO_OPTIONS.map((opt) => [opt.slug.toLowerCase(), opt]),
);

// Sort longest alias first so "bca syariah" matches before "bca", etc.
const ALIAS_SORTED = FINLOGO_OPTIONS.flatMap((opt) =>
  [opt.name, opt.slug, ...opt.aliases].map((term) => ({
    term: term.toLowerCase(),
    opt,
  })),
).sort((a, b) => b.term.length - a.term.length);

export function resolveFinLogo(
  slug?: string | null,
  bankNameOrLabel?: string | null,
  accountType?: CashBankAccountType,
): FinLogoOption | null {
  if (slug) {
    const exact = BY_SLUG.get(slug.trim().toLowerCase());
    if (exact) return exact;
  }

  const hay = (bankNameOrLabel || '').trim().toLowerCase();
  if (hay) {
    for (const entry of ALIAS_SORTED) {
      if (hay === entry.term || hay.includes(entry.term)) {
        return entry.opt;
      }
    }
  }

  if (accountType === 'qris') {
    return BY_SLUG.get('qris') ?? null;
  }
  return null;
}
