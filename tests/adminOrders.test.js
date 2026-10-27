import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import test from 'node:test'
import AdminOrderDetails, { getAdminOrderAddress } from '../src/components/AdminOrderDetails.js'
import { createAdminOrderDetailsLoader } from '../src/services/adminOrderDetailsService.js'
import { translations } from '../src/i18n/translations.js'

const migration = await readFile(
  new URL('../supabase/migrations/20261024000100_admin_order_snapshot_details.sql', import.meta.url),
  'utf8',
)
const detailsMigration = await readFile(
  new URL('../supabase/migrations/20261026141600_admin_order_details_rpc_contract.sql', import.meta.url),
  'utf8',
)
const adminOrdersService = await readFile(
  new URL('../src/services/adminOrders.js', import.meta.url),
  'utf8',
)
const adminApp = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8')
const detailsComponent = await readFile(
  new URL('../src/components/AdminOrderDetails.js', import.meta.url),
  'utf8',
)

const order = {
  recipient_name: 'Asha Buyer',
  recipient_phone: '9000000000',
  address_label: 'Business',
  address_line_1: '12 Market Road',
  address_line_2: null,
  address_area: 'Central Market',
  address_city: 'Agra',
  address_state: 'Uttar Pradesh',
  address_pin_code: '282001',
  delivery_window: 'morning',
  payment_method: 'cod',
  payment_status: 'not_required',
  delivery_charge: 25,
  handling_charge: 10,
}

test('admin order snapshot mapping uses only the saved recipient and address fields', () => {
  assert.equal(
    getAdminOrderAddress(order),
    'Business, 12 Market Road, Central Market, Agra, Uttar Pradesh, 282001',
  )

  const markup = renderToStaticMarkup(
    React.createElement(AdminOrderDetails, {
      order,
      t: translations.en,
      language: 'en',
      formatPrice: (value) => `₹${value}`,
    }),
  )

  for (const value of [
    'Asha Buyer',
    '9000000000',
    '12 Market Road',
    'Central Market',
    '282001',
    'Tomorrow, 6:30–8:00 AM',
    'Cash on delivery',
    'Pending',
    '₹25',
    '₹10',
  ]) {
    assert.ok(markup.includes(value), `Expected rendered admin order details to include ${value}`)
  }
})

test('admin order snapshot rendering does not fabricate missing historical values', () => {
  const markup = renderToStaticMarkup(
    React.createElement(AdminOrderDetails, {
      order: { ...order, recipient_name: null, recipient_phone: null, address_line_1: null },
      t: translations.en,
      language: 'en',
      formatPrice: (value) => value == null ? '—' : `₹${value}`,
    }),
  )

  assert.match(markup, /<dd>—<\/dd>/)
  assert.doesNotMatch(markup, /buyer_id|buyer profile|saved address/i)
})

test('admin order details service requests by UUID and preserves the RPC row fields', async () => {
  const orderId = 'order-uuid-1'
  const details = {
    id: orderId,
    order_number: '98765',
    created_at: '2026-10-26T08:00:00Z',
    order_status: 'preparing',
    payment_status: 'not_required',
    recipient_name: 'Asha Buyer',
    recipient_phone: '9000000000',
    delivery_window: 'morning',
    payment_method: 'cod',
    address_label: 'Business',
    address_line_1: '12 Market Road',
    address_line_2: null,
    address_area: 'Central Market',
    address_city: 'Agra',
    address_state: 'Uttar Pradesh',
    address_pin_code: '282001',
    subtotal: 250,
    delivery_charge: 25,
    handling_charge: 10,
    total: 285,
  }
  const calls = []
  const loadDetails = createAdminOrderDetailsLoader(async (...args) => {
    calls.push(args)
    return { data: [details], error: null }
  })

  assert.deepEqual(await loadDetails(orderId), details)
  assert.deepEqual(calls, [[
    'admin_get_order_details',
    { p_order_id: orderId },
  ]])
})

test('admin order details service surfaces RPC errors and handles missing or invalid rows', async () => {
  const rpcFailure = createAdminOrderDetailsLoader(async () => ({
    data: null,
    error: new Error('denied'),
  }))
  await assert.rejects(() => rpcFailure('order-uuid-1'), /denied/)

  const noOrder = createAdminOrderDetailsLoader(async () => ({ data: [], error: null }))
  assert.equal(await noOrder('order-uuid-1'), null)

  const duplicateRows = createAdminOrderDetailsLoader(async () => ({
    data: [{ id: 'order-uuid-1' }, { id: 'order-uuid-1' }],
    error: null,
  }))
  await assert.rejects(() => duplicateRows('order-uuid-1'), /invalid response/i)
})

test('admin order details RPC is read-only, admin-authorized, and returns the required columns', () => {
  assert.match(detailsMigration, /^BEGIN;/)
  assert.match(detailsMigration, /CREATE OR REPLACE FUNCTION public\.admin_get_order_details\(p_order_id uuid\)/i)
  assert.match(detailsMigration, /RETURNS TABLE\s*\([\s\S]*id uuid,[\s\S]*order_number text,[\s\S]*created_at timestamptz,[\s\S]*order_status text,[\s\S]*payment_status text,[\s\S]*recipient_name text,[\s\S]*recipient_phone text,[\s\S]*delivery_window text,[\s\S]*payment_method text,[\s\S]*address_label text,[\s\S]*address_line_1 text,[\s\S]*address_line_2 text,[\s\S]*address_area text,[\s\S]*address_city text,[\s\S]*address_state text,[\s\S]*address_pin_code text,[\s\S]*subtotal numeric,[\s\S]*delivery_charge numeric,[\s\S]*handling_charge numeric,[\s\S]*total numeric/i)
  assert.doesNotMatch(detailsMigration.match(/RETURNS TABLE\s*\(([\s\S]*?)\)\s*LANGUAGE/i)?.[1] || '', /buyer_id/i)
  assert.match(detailsMigration, /SECURITY DEFINER[\s\S]*SET search_path TO 'public', 'pg_temp'/i)
  assert.match(detailsMigration, /IF auth\.uid\(\) IS NULL THEN[\s\S]*ERRCODE = '42501'[\s\S]*IF NOT EXISTS \([\s\S]*FROM public\.admin_users AS admins[\s\S]*WHERE admins\.user_id = auth\.uid\(\)[\s\S]*ERRCODE = '42501'/i)
  assert.match(detailsMigration, /FROM public\.orders AS orders\s+WHERE orders\.id = p_order_id/i)
  assert.match(detailsMigration, /orders\.order_number::text/i)
  assert.match(detailsMigration, /REVOKE ALL ON FUNCTION public\.admin_get_order_details\(uuid\) FROM PUBLIC, anon, authenticated, service_role/i)
  assert.match(detailsMigration, /GRANT EXECUTE ON FUNCTION public\.admin_get_order_details\(uuid\) TO authenticated/i)
  assert.match(detailsMigration, /COMMIT;\s*$/)
  assert.doesNotMatch(detailsMigration, /\b(INSERT|UPDATE|DELETE)\s+INTO?\s+public\.orders\b/i)
})

test('admin detail panel loads by selected order UUID and maps returned properties directly', () => {
  assert.match(adminOrdersService, /createAdminOrderDetailsLoader\(\(\.\.\.args\) => supabase\.rpc\(\.\.\.args\)\)/)
  assert.match(adminOrdersService, /export const getAdminOrderDetails = loadOrderDetails/)
  assert.match(adminApp, /getAdminOrderDetails\(selectedOrderId\)/)
  assert.match(adminApp, /selectedOrderDetails\?\.id === order\.id/)
  assert.match(adminApp, /<AdminOrderDetails order=\{selectedOrderDetails\}/)
  for (const property of ['id', 'order_number', 'created_at', 'order_status', 'subtotal', 'total']) {
    assert.match(adminApp, new RegExp(`detailOrder\\.${property}\\b`))
  }
  for (const property of [
    'recipient_name',
    'recipient_phone',
    'address_label',
    'address_line_1',
    'address_line_2',
    'address_area',
    'address_city',
    'address_state',
    'address_pin_code',
    'delivery_window',
    'payment_method',
    'payment_status',
    'delivery_charge',
    'handling_charge',
  ]) {
    assert.match(detailsComponent, new RegExp(`order\\.${property}\\b`))
  }
  assert.match(adminApp, /getAdminOrderItems\(order\.id\)/)
  assert.match(adminApp, /updateAdminOrderStatus/)
})

test('forward migration replaces only the reviewed RPC contract and retains admin authorization', () => {
  assert.match(migration, /DROP FUNCTION public\.admin_list_orders\(integer, integer, text\)/i)
  assert.match(migration, /RETURNS TABLE[\s\S]*recipient_name text[\s\S]*recipient_phone text[\s\S]*address_line_1 text[\s\S]*address_pin_code text[\s\S]*delivery_window text[\s\S]*payment_method text[\s\S]*delivery_charge numeric[\s\S]*handling_charge numeric/i)
  assert.match(migration, /SECURITY DEFINER[\s\S]*SET search_path TO 'public', 'pg_temp'/i)
  assert.match(migration, /IF auth\.uid\(\) IS NULL THEN[\s\S]*FROM public\.admin_users AS admins[\s\S]*WHERE admins\.user_id = auth\.uid\(\)/i)
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.admin_list_orders\(integer, integer, text\) FROM PUBLIC, anon/i)
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.admin_list_orders\(integer, integer, text\) TO authenticated, service_role/i)
  assert.match(migration, /\('orders', 'order_number', 'int8'\)/i)
  assert.match(migration, /v_owner <> current_user/i)
  assert.match(migration, /aclexplode\(v_function_acl\)/i)
  assert.match(migration, /acl\.grantee = v_authenticated_oid[\s\S]*acl\.privilege_type = 'EXECUTE'/i)
  assert.match(migration, /acl\.grantee = v_service_role_oid[\s\S]*acl\.privilege_type = 'EXECUTE'/i)
  assert.match(migration, /acl\.grantee IN \(0, v_anon_oid\)/i)
  assert.match(migration, /v_owner <> 'postgres'/i)
  assert.doesNotMatch(migration, /has_function_privilege/i)
  assert.match(migration, /Existing admin_list_orders direct ACL differs from the reviewed postgres-owner, authenticated, service_role, and no-PUBLIC-or-anon policy/i)
  assert.match(migration, /BEGIN;[\s\S]*COMMIT;/i)
})
