-- ============================================================================
-- Media Creative Digital — Skema Database PostgreSQL & Storage untuk Supabase
-- Versi: 2.0 (Full Relational + Storage + RLS + Idempotent Upgrade)
--
-- CARA IMPORT:
-- 1. Buka Supabase Dashboard -> SQL Editor -> New Query
-- 2. Tempel seluruh isi file ini lalu klik RUN
-- 3. Aman dijalankan ulang (idempotent) pada database baru maupun lama
-- 4. Pastikan SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY sudah diisi di server
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. Master Lini Bisnis
-- ----------------------------------------------------------------------------
create table if not exists mcd_business_lines (
  id text primary key,
  key text unique not null,
  name text not null,
  tagline text not null default '',
  invoice_prefix text not null default 'INV-MCD',
  target_margin_pct numeric not null default 50,
  description text not null default '',
  logo_url text,
  updated_at timestamptz not null default now()
);

alter table mcd_business_lines add column if not exists logo_url text;
alter table mcd_business_lines add column if not exists updated_at timestamptz not null default now();

-- ----------------------------------------------------------------------------
-- 2. Kategori Produk
-- ----------------------------------------------------------------------------
create table if not exists mcd_product_categories (
  id text primary key,
  code text unique not null,
  name text not null,
  slug text unique not null,
  business_line_key text,
  description text not null default '',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_mcd_product_categories_line on mcd_product_categories(business_line_key);

-- ----------------------------------------------------------------------------
-- 3. Produk & Layanan
-- ----------------------------------------------------------------------------
create table if not exists mcd_products (
  id text primary key,
  business_line_id text references mcd_business_lines(id) on delete set null,
  business_line_key text not null,
  business_line_name text not null,
  name text not null,
  slug text unique not null,
  category text not null default '',
  price numeric not null default 0,
  base_cost numeric not null default 0,
  partner_commission_pct numeric not null default 0,
  delivery_days text not null default '',
  summary text not null default '',
  features jsonb not null default '[]'::jsonb,
  thumbnail_url text not null default '',
  gallery_urls jsonb not null default '[]'::jsonb,
  demo_url text,
  demo_username text,
  demo_password text,
  billing_scheme text not null default 'one_time',
  sku text,
  track_stock boolean not null default false,
  stock integer,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table mcd_products add column if not exists gallery_urls jsonb not null default '[]'::jsonb;
alter table mcd_products add column if not exists demo_url text;
alter table mcd_products add column if not exists demo_username text;
alter table mcd_products add column if not exists demo_password text;
alter table mcd_products add column if not exists billing_scheme text not null default 'one_time';
alter table mcd_products add column if not exists sku text;
alter table mcd_products add column if not exists track_stock boolean not null default false;
alter table mcd_products add column if not exists stock integer;

create index if not exists idx_mcd_products_line on mcd_products(business_line_key);
create index if not exists idx_mcd_products_active on mcd_products(is_active);

-- ----------------------------------------------------------------------------
-- 4. Pengguna (Super Admin, Admin, Partner, Client)
-- ----------------------------------------------------------------------------
create table if not exists mcd_users (
  id text primary key,
  user_code text unique,
  name text not null,
  email text unique not null,
  phone text not null default '',
  role text not null check (role in ('super_admin', 'admin', 'partner_group', 'partner', 'client')),
  birth_place text,
  birth_date text,
  address jsonb,
  market_business_line_keys jsonb,
  discount_setting jsonb,
  market_discounts jsonb,
  partner_code text,
  commission_rate_pct numeric,
  is_group_leader boolean not null default false,
  parent_partner_code text,
  parent_partner_id text,
  reseller_cashback_pct numeric not null default 0,
  password_hash text not null default '',
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table mcd_users add column if not exists user_code text;
alter table mcd_users add column if not exists birth_place text;
alter table mcd_users add column if not exists birth_date text;
alter table mcd_users add column if not exists address jsonb;
alter table mcd_users add column if not exists market_business_line_keys jsonb;
alter table mcd_users add column if not exists discount_setting jsonb;
alter table mcd_users add column if not exists market_discounts jsonb;
alter table mcd_users add column if not exists is_group_leader boolean not null default false;
alter table mcd_users add column if not exists parent_partner_code text;
alter table mcd_users add column if not exists parent_partner_id text;
alter table mcd_users add column if not exists reseller_cashback_pct numeric not null default 0;
alter table mcd_users drop constraint if exists mcd_users_role_check;
alter table mcd_users add constraint mcd_users_role_check check (role in ('super_admin', 'admin', 'partner_group', 'partner', 'client'));

create index if not exists idx_mcd_users_role on mcd_users(role);
create index if not exists idx_mcd_users_partner_code on mcd_users(partner_code);
create index if not exists idx_mcd_users_parent_partner on mcd_users(parent_partner_id);

-- ----------------------------------------------------------------------------
-- 5. Rekening Kas & Bank / E-Wallet / QRIS
-- ----------------------------------------------------------------------------
create table if not exists mcd_cash_bank_accounts (
  id text primary key,
  code text unique not null,
  name text not null,
  account_type text not null,
  bank_name text not null default '',
  bank_logo_slug text,
  account_number text not null default '',
  account_holder text not null default '',
  instructions text,
  qris_image_url text,
  balance numeric not null default 0,
  show_in_dashboard boolean not null default true,
  show_in_catalog boolean not null default true,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 6. Pesanan Katalog (Orders)
-- ----------------------------------------------------------------------------
create table if not exists mcd_orders (
  id text primary key,
  invoice_number text unique not null,
  business_line_id text not null default '',
  business_line_key text not null,
  business_line_name text not null,
  product_id text not null default '',
  product_name text not null default '',
  client_name text not null,
  client_email text not null default '',
  client_phone text not null default '',
  client_user_id text,
  partner_code text,
  partner_id text,
  partner_name text,
  quantity integer not null default 1,
  unit_price numeric not null default 0,
  discount_amount numeric not null default 0,
  total_amount numeric not null default 0,
  estimated_cost numeric not null default 0,
  commission_amount numeric not null default 0,
  notes text not null default '',
  order_status text not null default 'menunggu_bayar',
  payment_status text not null default 'unpaid',
  payment_method_id text,
  payment_method_name text,
  payment_account_info text,
  payment_qris_url text,
  payment_proof_url text,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);

alter table mcd_orders add column if not exists payment_method_id text;
alter table mcd_orders add column if not exists payment_method_name text;
alter table mcd_orders add column if not exists payment_account_info text;
alter table mcd_orders add column if not exists payment_qris_url text;
alter table mcd_orders add column if not exists reseller_id text;
alter table mcd_orders add column if not exists reseller_code text;
alter table mcd_orders add column if not exists reseller_name text;

create index if not exists idx_mcd_orders_line on mcd_orders(business_line_key);
create index if not exists idx_mcd_orders_client on mcd_orders(client_user_id);
create index if not exists idx_mcd_orders_partner on mcd_orders(partner_id);
create index if not exists idx_mcd_orders_payment_status on mcd_orders(payment_status);
create index if not exists idx_mcd_orders_created_at on mcd_orders(created_at desc);

-- ----------------------------------------------------------------------------
-- 7. Sales Orders (Penjualan / SO)
-- ----------------------------------------------------------------------------
create table if not exists mcd_sales_orders (
  id text primary key,
  so_number text unique not null,
  so_date text not null,
  business_line_key text not null,
  business_line_name text not null,
  customer_code text,
  customer_name text not null,
  customer_email text not null default '',
  customer_phone text not null default '',
  partner_code text,
  partner_id text,
  partner_name text,
  source text not null default 'manual',
  client_name text,
  wp_post_id text,
  wp_post_url text,
  wp_author_username text,
  items jsonb not null default '[]'::jsonb,
  subtotal_amount numeric not null default 0,
  discount_amount numeric not null default 0,
  total_amount numeric not null default 0,
  notes text not null default '',
  status text not null default 'pending',
  linked_invoice_number text,
  created_by text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table mcd_sales_orders add column if not exists reseller_id text;
alter table mcd_sales_orders add column if not exists reseller_code text;
alter table mcd_sales_orders add column if not exists reseller_name text;

create index if not exists idx_mcd_sales_orders_line on mcd_sales_orders(business_line_key);
create index if not exists idx_mcd_sales_orders_partner on mcd_sales_orders(partner_id);
create index if not exists idx_mcd_sales_orders_status on mcd_sales_orders(status);
create index if not exists idx_mcd_sales_orders_wp_post on mcd_sales_orders(wp_post_id);
create index if not exists idx_mcd_sales_orders_date on mcd_sales_orders(so_date desc);

-- ----------------------------------------------------------------------------
-- 8. Sales Invoices (Faktur & Invoice)
-- ----------------------------------------------------------------------------
create table if not exists mcd_sales_invoices (
  id text primary key,
  invoice_number text unique not null,
  invoice_date text not null,
  due_date text not null default '',
  so_id text not null default '',
  so_number text not null default '',
  so_date text not null default '',
  business_line_key text not null,
  business_line_name text not null,
  customer_code text,
  customer_name text not null,
  customer_email text not null default '',
  customer_phone text not null default '',
  customer_address text,
  partner_code text,
  partner_id text,
  partner_name text,
  source text not null default 'manual',
  client_name text,
  wp_post_id text,
  wp_post_url text,
  wp_author_username text,
  items jsonb not null default '[]'::jsonb,
  subtotal_amount numeric not null default 0,
  discount_amount numeric not null default 0,
  total_amount numeric not null default 0,
  notes text not null default '',
  payment_status text not null default 'unpaid',
  paid_amount numeric not null default 0,
  remaining_amount numeric not null default 0,
  linked_order_id text,
  canceled_at timestamptz,
  canceled_by text,
  cancel_reason text,
  restocked_items jsonb,
  created_by text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  paid_at timestamptz
);

alter table mcd_sales_invoices add column if not exists canceled_at timestamptz;
alter table mcd_sales_invoices add column if not exists canceled_by text;
alter table mcd_sales_invoices add column if not exists cancel_reason text;
alter table mcd_sales_invoices add column if not exists restocked_items jsonb;
alter table mcd_sales_invoices add column if not exists reseller_id text;
alter table mcd_sales_invoices add column if not exists reseller_code text;
alter table mcd_sales_invoices add column if not exists reseller_name text;

create index if not exists idx_mcd_sales_invoices_line on mcd_sales_invoices(business_line_key);
create index if not exists idx_mcd_sales_invoices_partner on mcd_sales_invoices(partner_id);
create index if not exists idx_mcd_sales_invoices_customer_email on mcd_sales_invoices(customer_email);
create index if not exists idx_mcd_sales_invoices_payment_status on mcd_sales_invoices(payment_status);
create index if not exists idx_mcd_sales_invoices_date on mcd_sales_invoices(invoice_date desc);

-- ----------------------------------------------------------------------------
-- 9. Pembayaran Tagihan (Invoice Payments)
-- ----------------------------------------------------------------------------
create table if not exists mcd_invoice_payments (
  id text primary key,
  payment_number text unique not null,
  payment_date text not null,
  invoice_id text not null default '',
  invoice_number text not null default '',
  so_number text not null default '',
  customer_code text,
  customer_name text not null default '',
  customer_email text not null default '',
  customer_phone text not null default '',
  business_line_name text not null default '',
  payment_type text not null default 'lunas',
  payment_method text not null default '',
  amount numeric not null default 0,
  previous_paid_amount numeric not null default 0,
  total_paid_after numeric not null default 0,
  remaining_after numeric not null default 0,
  notes text not null default '',
  received_by text not null default '',
  status text not null default 'approved',
  proof_url text,
  submitted_by text,
  approved_by text,
  approved_at timestamptz,
  rejection_reason text,
  created_at timestamptz not null default now()
);

alter table mcd_invoice_payments add column if not exists status text not null default 'approved';
alter table mcd_invoice_payments add column if not exists proof_url text;
alter table mcd_invoice_payments add column if not exists submitted_by text;
alter table mcd_invoice_payments add column if not exists approved_by text;
alter table mcd_invoice_payments add column if not exists approved_at timestamptz;
alter table mcd_invoice_payments add column if not exists rejection_reason text;

create index if not exists idx_mcd_invoice_payments_invoice on mcd_invoice_payments(invoice_id);
create index if not exists idx_mcd_invoice_payments_status on mcd_invoice_payments(status);
create index if not exists idx_mcd_invoice_payments_date on mcd_invoice_payments(payment_date desc);

-- ----------------------------------------------------------------------------
-- 10. Biaya & Pengeluaran (Costs + Expense Transactions)
-- ----------------------------------------------------------------------------
create table if not exists mcd_costs (
  id text primary key,
  business_line_id text not null default '',
  business_line_key text not null,
  business_line_name text not null,
  order_id text,
  invoice_number text,
  category text not null,
  title text not null,
  amount numeric not null default 0,
  expense_date date not null,
  notes text not null default '',
  cash_bank_account_id text,
  cash_bank_account_name text,
  proof_url text,
  recorded_by text not null default '',
  created_at timestamptz not null default now()
);

alter table mcd_costs add column if not exists cash_bank_account_id text;
alter table mcd_costs add column if not exists cash_bank_account_name text;
alter table mcd_costs add column if not exists proof_url text;

create index if not exists idx_mcd_costs_line on mcd_costs(business_line_key);
create index if not exists idx_mcd_costs_date on mcd_costs(expense_date desc);

create table if not exists mcd_expense_transactions (
  id text primary key,
  code text unique not null,
  transaction_date text not null,
  status text not null default 'pending',
  total_amount numeric not null default 0,
  items jsonb not null default '[]'::jsonb,
  notes text,
  recorded_by text not null default '',
  approved_by text,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_mcd_expense_tx_status on mcd_expense_transactions(status);
create index if not exists idx_mcd_expense_tx_date on mcd_expense_transactions(transaction_date desc);

-- ----------------------------------------------------------------------------
-- 11. Komisi Partner
-- ----------------------------------------------------------------------------
create table if not exists mcd_commissions (
  id text primary key,
  partner_id text not null,
  partner_name text not null default '',
  partner_code text not null default '',
  order_id text not null default '',
  invoice_number text not null default '',
  business_line_name text not null default '',
  product_name text not null default '',
  order_total numeric not null default 0,
  commission_pct numeric not null default 0,
  commission_amount numeric not null default 0,
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  paid_at timestamptz
);

create index if not exists idx_mcd_commissions_partner on mcd_commissions(partner_id);
create index if not exists idx_mcd_commissions_status on mcd_commissions(status);

-- ----------------------------------------------------------------------------
-- 12. Target Penjualan Bulanan
-- ----------------------------------------------------------------------------
create table if not exists mcd_sales_targets (
  id text primary key,
  period_month text not null,
  business_line_key text not null,
  business_line_name text not null,
  target_revenue numeric not null default 0,
  target_orders integer not null default 0,
  notes text,
  updated_by text not null default '',
  updated_at timestamptz not null default now()
);

create index if not exists idx_mcd_sales_targets_period on mcd_sales_targets(period_month);

-- ----------------------------------------------------------------------------
-- 13. Pustaka Media & Log Notifikasi
-- ----------------------------------------------------------------------------
create table if not exists mcd_media_assets (
  id text primary key,
  file_name text not null,
  original_name text not null default '',
  mime_type text not null default 'application/octet-stream',
  size_bytes bigint not null default 0,
  url text not null,
  storage_provider text not null check (storage_provider in ('r2', 'supabase_storage', 'local')),
  scope text not null default 'product',
  uploaded_by text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists mcd_notifications (
  id text primary key,
  recipient_phone text not null default '',
  recipient_name text not null default '',
  event_type text not null,
  invoice_number text,
  message text not null default '',
  delivery_mode text not null default 'simulasi',
  status text not null default 'simulated',
  provider_response text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_mcd_notifications_created_at on mcd_notifications(created_at desc);

-- ----------------------------------------------------------------------------
-- 14. Pengaturan Aplikasi & Counter Penomoran + Snapshot Backup
-- ----------------------------------------------------------------------------
create table if not exists mcd_app_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists mcd_state_snapshot (
  id text primary key,
  payload jsonb not null,
  updated_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 15. Row Level Security (RLS) — Default Deny untuk Akses Publik/Anon
-- Semua akses data aplikasi berjalan melalui backend Express menggunakan
-- SUPABASE_SERVICE_ROLE_KEY yang memverifikasi role & kepemilikan data.
-- ----------------------------------------------------------------------------
alter table mcd_business_lines enable row level security;
alter table mcd_product_categories enable row level security;
alter table mcd_products enable row level security;
alter table mcd_users enable row level security;
alter table mcd_cash_bank_accounts enable row level security;
alter table mcd_orders enable row level security;
alter table mcd_sales_orders enable row level security;
alter table mcd_sales_invoices enable row level security;
alter table mcd_invoice_payments enable row level security;
alter table mcd_costs enable row level security;
alter table mcd_expense_transactions enable row level security;
alter table mcd_commissions enable row level security;
alter table mcd_sales_targets enable row level security;
alter table mcd_media_assets enable row level security;
alter table mcd_notifications enable row level security;
alter table mcd_app_settings enable row level security;
alter table mcd_state_snapshot enable row level security;

-- Explicit privileges for the backend (service_role). Safe to re-run.
grant usage on schema public to service_role;

grant select, insert, update, delete on table
  mcd_business_lines,
  mcd_product_categories,
  mcd_products,
  mcd_users,
  mcd_cash_bank_accounts,
  mcd_orders,
  mcd_sales_orders,
  mcd_sales_invoices,
  mcd_invoice_payments,
  mcd_costs,
  mcd_expense_transactions,
  mcd_commissions,
  mcd_sales_targets,
  mcd_media_assets,
  mcd_notifications,
  mcd_app_settings,
  mcd_state_snapshot
to service_role;

-- ----------------------------------------------------------------------------
-- 16. Supabase Storage Bucket (Media Produk, Foto Beranda, Logo, Bukti Bayar)
-- Catatan: Upload dilakukan lewat backend (service_role). URL gambar dapat
-- dibaca publik oleh pengunjung storefront.
-- ----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('mcd-media', 'mcd-media', true, 10485760)
on conflict (id) do update set public = true;

-- Opsional: pastikan objek di bucket mcd-media bisa dibaca publik
do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and policyname = 'Public read mcd-media'
  ) then
    create policy "Public read mcd-media"
      on storage.objects for select
      using (bucket_id = 'mcd-media');
  end if;
end
$$;

-- Segarkan schema cache PostgREST agar kolom baru (seperti sku, track_stock, stock) langsung terbaca
notify pgrst, 'reload schema';
