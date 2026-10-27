# Navira Project Context

> Master handover document for developers and AI coding assistants.
>
> **Evidence policy:** Repository facts below were inspected from the current source tree on 2026-10-18. Database facts are included only when supported by user-provided Supabase SQL exports, function definitions, screenshots, or successful query results. Anything not verified is explicitly labeled. No credentials, tokens, buyer personal data, or `.env.local` values are included.
>
> **Implementation update (2026-10-23):** A buyer/admin Product Requests feature and a new reviewed migration are present in the source tree. The migration has not been applied; no live database behavior is asserted for this feature.

## 1. PROJECT OVERVIEW

### Identity

- **Product:** Navira
- **Tagline:** **Fresh Supply. Better Business.**
- **Parent company:** Glacier Farm Private Limited
- **Business:** B2B fresh-produce procurement for businesses that need a simple way to browse produce, specify quantities, provide a delivery address, and place repeatable orders.
- **Initial market:** Agra, India. The current header and hero copy use Agra as the service area.
- **Primary users:** Fresh-produce buyers such as thelewalas, shops, small marts, restaurants, and hotels. The source also contains supplier and procurement-operations concepts.
- **Language experience:** Hindi-first content is present throughout the UI, with English support. The source currently defaults to English unless a prior choice is stored in `localStorage`.

### Current product shape

Navira is a client-rendered React SPA backed by Supabase. The buyer path is the most complete path:

1. Browse available products.
2. Search and filter by category.
3. Add quantities to a cart.
4. Sign up or log in.
5. Create and manage delivery addresses.
6. Review checkout details.
7. Submit an order through the Supabase `create_order` RPC.
8. View the returned order, order history, and order details.

Several professional, supplier, commercial, help, and policy screens are present as explanatory prototype views rather than complete operational portals. The admin product workspace supports product search/filtering and soft-archive/restore workflows; archive support depends on applying the unapplied migration described in [Product Schema](#5-database-schema).

## 2. PRODUCT REQUIREMENTS

### Implemented buyer functionality

The following functionality is implemented in `src/App.jsx` and related service files:

- **Catalogue:** Loads non-archived products from the Supabase `products` table through `src/services/products.js`, including unavailable listings so buyers can see their status.
- **Search:** Header search and shop search state filter the visible product list.
- **Categories:** Six category cards are presented on the home screen: vegetables, fruits, leafy greens, roots and tubers, exotics, and seasonal. Category selection navigates to the shop.
- **Product cards:** Show localized names, prices, availability, quantities, and fallback artwork when a usable `image_url` is unavailable.
- **Cart:** Quantities are held in React state. Only available kg products contribute to the subtotal; unavailable, archived, and non-kg cart entries are shown with individual removal actions.
- **Checkout:** Requires an authenticated session, a saved buyer address, a delivery window, a payment method, and an idempotency key before calling the RPC.
- **Delivery addresses:** Authenticated buyers can list, add, edit, delete, and mark their own addresses as default. The UI validates Indian phone numbers and six-digit PIN codes.
- **Order placement:** `src/services/orders.js` calls `supabase.rpc('create_order', ...)`. The database function is the authoritative source for final prices, delivery charges, handling charges, totals, address snapshots, and order items.
- **Order history:** Authenticated buyers can list their orders through the `orders` table.
- **Order details:** Authenticated buyers can load one order and its `order_items`.
- **Product requests:** The buyer UI supports requesting missing produce by product name, decimal kg quantity, and optional specifications; buyers can view their own request status and buyer-visible updates. Retry keys are persisted in session storage and unique per authenticated buyer in the proposed database schema. The feature requires applying `supabase/migrations/20261023020300_product_requests.sql`; its database behavior has not been verified.
- **Authentication:** Supabase email/password sign-up, email-confirmation handling, password sign-in, session restoration, persistent local session, and sign-out are implemented.
- **Language selection:** The header exposes visible `हिंदी` and `English` controls. The selected language is stored under `navira-language`.
- **Units:** New admin-created products use `kg`. Non-kg legacy products are shown with their stored unit but cannot be edited, restored, or ordered until the unit and per-kg price are verified. The buyer quantity input accepts positive decimal values for kg products and sends the numeric quantity unchanged to `create_order`; fractional checkout support remains unverified until the live `order_items.quantity` type and current RPC definition are inspected.

### Present but prototype or placeholder functionality

The following surfaces are in the source but are explicitly labeled as prototype or not connected:

- `#restaurant` and `#mart`: professional buyer views with example quantities and explanatory copy. Buttons such as “Edit list” are present but do not implement a purchasing workflow.
- `#supplier`: supplier portal concept with registration and demand examples. Supplier verification and real supplier operations are not connected.
- `#admin`: authenticated admin workspace with product management, a read-only orders dashboard, and product-request review screens. Product request RPCs and database policies require applying the reviewed, unapplied product-request migration.
- `#pricing`: commercial approach and transaction-pilot explanation, not a billing system.
- `#contact`: help/contact placeholder. A real support number and support hours are not connected.
- `#terms`, `#privacy`, `#refund-policy`, and `#delivery-policy`: reserved policy pages with placeholder/legal-review copy.
- Repeat order: `demoPreviousOrder` contains example product names and quantities. It maps those names to currently loaded products and adds them to the cart; it is not a persisted previous-order recommender.
- Product prices and the home catalogue may include sample/demo records. The UI discloses that prices should be confirmed before purchase.

### Not established by this repository

- No pre-existing database migration history, Supabase CLI configuration, or infrastructure-as-code files were found. A reviewed, unapplied product-archive migration is now in `supabase/migrations/`.
- No automated browser or database integration suite is present. `npm test` runs focused Node tests for request validation, status transitions, and translation-key coverage only.
- Supplier onboarding, quote comparison, fulfilment, payment processing, delivery tracking, refunds, cancellation, and admin authorization are not demonstrated as production functionality.

## 3. TECHNOLOGY STACK

### Runtime and dependencies

From `package.json`:

- React `^19.2.8`
- React DOM `^19.2.8`
- `@supabase/supabase-js` `^2.117.3`
- Vite `^8.3.0` (installed build reported Vite `8.3.4`)
- `@vitejs/plugin-react` `^6.1.1`
- Oxlint `^1.81.0`
- JavaScript and JSX; no TypeScript source files are used by the application.

The repository contains an installed `node_modules` directory and generated `dist` output, but these are build artifacts/dependencies rather than source of truth.

### Commands

Run commands from:

```text
C:\Users\hp\Documents\newway\agri-procurement
```

```powershell
npm install
npm run dev
npm run lint
npm run build
npm run preview
```

The package scripts are:

| Script | Command | Purpose |
|---|---|---|
| `dev` | `vite` | Start the Vite development server |
| `lint` | `oxlint` | Run Oxlint |
| `build` | `vite build` | Create a production build |
| `test` | `node --test tests/productRequests.test.js` | Run focused request validation tests |
| `preview` | `vite preview` | Serve the production build locally |

### Repository structure

```text
agri-procurement/
├── index.html
├── package.json
├── package-lock.json
├── vite.config.js
├── .env.local                 # ignored; never document its values
├── public/
│   ├── favicon.svg
│   └── icons.svg
├── src/
│   ├── main.jsx               # React entry point
│   ├── App.jsx                # app shell, routes, screens, business flow
│   ├── App.css                # application layout and responsive styling
│   ├── index.css              # global CSS reset and design tokens
│   ├── assets/hero.png        # local hero asset
│   ├── i18n/translations.js   # supplemental English/Hindi translations
│   ├── lib/supabaseClient.js  # Supabase client creation
│   └── services/
│       ├── products.js        # catalogue and admin product operations
│       ├── orders.js          # order RPC, order list, order detail queries
│       ├── adminOrders.js     # admin order RPC calls
│       ├── productRequests.js # buyer and admin product-request RPC calls
│       └── productRequestValidation.js # client validation and status choices
├── supabase/migrations/       # reviewed migrations; application status must be verified
├── tests/productRequests.test.js # focused validation and translation tests
├── README.md                  # still contains the original Vite template text
├── test-supabase.js           # local product-connection probe; do not print env values
└── PROJECT_CONTEXT.md         # this handover document
```

### Vite configuration note

`vite.config.js` enables the React plugin and sets `envDir: '..'`. This means Vite resolves environment files relative to the parent directory rather than using its default project-root environment directory. The project also contains an ignored `.env.local` file at the project root. Do not change this arrangement speculatively; verify the effective environment loading behavior before changing it.

## 4. CURRENT ARCHITECTURE

### Frontend entry and rendering

- `index.html` has `<div id="root"></div>` and loads `/src/main.jsx`.
- `src/main.jsx` imports global CSS and renders `<App />` using React 19 `createRoot` inside `StrictMode`.
- `App.jsx` contains the app shell and screen components in one file.
- Navigation is hash-based rather than React Router-based. `window.location.hash` is parsed by `getRoute()`, and a `hashchange` listener updates the current route.
- The browser title and `document.documentElement.lang` are updated when language or route changes.

### Routes currently dispatched by `App.jsx`

| Hash route | Screen |
|---|---|
| `#home` or empty hash | Home |
| `#shop` | Product shop |
| `#cart` | Cart |
| `#checkout` | Checkout |
| `#addresses` | Buyer address book |
| `#orders` | Buyer order list |
| `#order-detail/<id>` | Buyer order detail |
| `#login` | Login |
| `#register` | Registration |
| `#restaurant` | Restaurant prototype |
| `#mart` | Small-mart prototype |
| `#supplier` | Supplier prototype |
| `#admin` | Admin product-management workspace (requires the reviewed archive migration for archive/restore features) |
| `#pricing` | Commercial/pricing prototype |
| `#contact` | Help/contact placeholder |
| `#terms` | Terms placeholder |
| `#privacy` | Privacy placeholder |
| `#refund-policy` | Refund placeholder |
| `#delivery-policy` | Delivery-policy placeholder |

### Application state

`App` owns:

- Active language
- Current hash route
- Loaded products and product-loading/error state
- Product request identity to prevent stale responses from replacing current data
- Cart quantities keyed by product ID
- Selected category and search text
- Submitted order response
- Supabase authentication session
- Authentication callback state and notices

The cart is in memory only. A checkout idempotency key is persisted in `sessionStorage` per authenticated user and cart signature to reduce duplicate order creation on retries.

### Supabase client and services

`src/lib/supabaseClient.js`:

- Reads `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`.
- Throws if either required value is missing.
- Creates a Supabase client with implicit auth flow, URL-session detection, persisted sessions, and automatic token refresh.

`src/services/products.js`:

- Selects `id, name_en, name_hi, category, unit, price, image_url, is_available, is_archived` for the buyer catalogue and filters to `is_archived = false`; unavailable products remain visible.
- Loads all product rows, including archived rows, for admin management.
- Calls `admin_archive_product` and `admin_restore_product` for soft archive/restore; those RPCs must validate membership in `admin_users` inside the database.
- Orders by `name_en`.
- Deduplicates concurrent product requests with a module-level promise.
- Clears the cached request after completion so later retries can run.

`src/services/orders.js`:

- `createOrder()` calls the `create_order` RPC with `p_items`, `p_delivery_address_id`, `p_delivery_window`, `p_payment_method`, and `p_idempotency_key`.
- It accepts either a direct returned object or the first element of an array response, and rejects an invalid response without an order ID.
- `getBuyerOrders()` selects all visible `orders` rows, newest first.
- `getBuyerOrder()` loads one visible order and then its visible `order_items`.

### Authentication flow

The implemented flow uses Supabase Auth:

1. On app startup, `supabase.auth.onAuthStateChange()` updates React session state.
2. `supabase.auth.getSession()` restores a persisted session.
3. Registration calls `supabase.auth.signUp()` with `full_name` metadata and an email redirect to the application origin.
4. If email confirmation is required, the UI offers a resend-confirmation action.
5. Sign-in calls `supabase.auth.signInWithPassword()`.
6. The implicit callback hash is checked and cleared from the URL after verification handling.
7. Sign-out calls `supabase.auth.signOut()`.

### Order lifecycle

1. A buyer selects available products and quantities.
2. The client calculates only the visible pre-submit subtotal.
3. The buyer selects a buyer-owned saved address, delivery window (`morning` or `later`), and payment method (`cod` or `upi`).
4. The client creates or restores a checkout idempotency key.
5. The client sends product IDs and quantities plus the address ID and checkout options to `create_order`.
6. The RPC authenticates the caller, checks address ownership, validates products and quantities, locks product rows, calculates prices from database product records, reads `order_settings`, snapshots the address into `orders`, inserts order items, and returns the created order.
7. The UI clears the cart only after the RPC returns a valid order.
8. The confirmation screen and order detail screen display charge and total fields returned by the database.

## 5. DATABASE SCHEMA

### Evidence and confidence

The database details in this section come from user-provided Supabase SQL exports and live read-only catalog results. The local repository has no baseline schema dump or prior migration history. Re-run the verification queries in a Supabase SQL Editor before applying schema-dependent changes.

### `public.buyer_addresses` — verified columns

The supplied information-schema export verified these columns, types, nullability, and defaults:

| Column | Type | Nullable | Default |
|---|---|---:|---|
| `id` | `uuid` | No | `gen_random_uuid()` |
| `user_id` | `uuid` | No | none |
| `label` | `text` | No | `'Business'::text` |
| `recipient_name` | `text` | No | none |
| `phone` | `text` | No | none |
| `address_line1` | `text` | No | none |
| `address_line2` | `text` | Yes | none |
| `area` | `text` | No | none |
| `city` | `text` | No | `'Agra'::text` |
| `state` | `text` | No | `'Uttar Pradesh'::text` |
| `pincode` | `text` | No | none |
| `is_default` | `boolean` | No | `false` |
| `created_at` | `timestamp with time zone` | No | `now()` |

Important naming distinction: this table uses `address_line1`, `address_line2`, and `pincode` without underscores between the word and number/code.

The repository maps its UI form names to these database names:

- UI `address_line_1` → database `address_line1`
- UI `address_line_2` → database `address_line2`
- UI `pin_code` → database `pincode`

### `public.orders` — verified columns

The supplied information-schema export verified:

| Column | Type | Nullable | Default |
|---|---|---:|---|
| `id` | `uuid` | No | `gen_random_uuid()` |
| `buyer_id` | `uuid` | No | none |
| `delivery_address_id` | `uuid` | No | none |
| `order_status` | `text` | No | `'pending'::text` |
| `payment_status` | `text` | No | `'unpaid'::text` |
| `delivery_window` | `text` | No | none |
| `payment_method` | `text` | No | `'cod'::text` |
| `subtotal` | `numeric` | No | none |
| `delivery_charge` | `numeric` | No | none |
| `handling_charge` | `numeric` | No | none |
| `total` | `numeric` | No | none |
| `address_label` | `text` | No | none |
| `recipient_name` | `text` | No | none |
| `recipient_phone` | `text` | No | none |
| `address_line_1` | `text` | No | none |
| `address_line_2` | `text` | Yes | none |
| `address_area` | `text` | No | none |
| `address_city` | `text` | No | none |
| `address_state` | `text` | No | none |
| `address_pin_code` | `text` | No | none |
| `idempotency_key` | `uuid` | No | none |
| `created_at` | `timestamp with time zone` | No | `now()` |
| `updated_at` | `timestamp with time zone` | No | `now()` |
| `confirmed_at` | `timestamp with time zone` | Yes | none |
| `cancelled_at` | `timestamp with time zone` | Yes | none |

The order address fields are a snapshot schema and intentionally use different names from the source address record.

### `public.order_items` — verified

The source and supplied database exports verify that the order RPC inserts/selects:

- `order_id`
- `product_id`
- `product_name`
- `product_unit`
- `quantity`
- `unit_price`

The supplied generated-column export additionally verifies:

| Column | Type | Generated definition |
|---|---|---|
| `line_total` | `numeric(12,2)` | stored generated value: `round((quantity * unit_price), 2)` |

The live column query verifies that `quantity` is `numeric`; the quantity constraint requires `0 < quantity <= 10000`. The `(order_id, product_id)` unique index and product FK with `ON DELETE RESTRICT` are present. The supplied trigger export verifies a `BEFORE UPDATE` trigger named `order_items_prevent_snapshot_changes` calling `prevent_order_item_snapshot_changes()`. The function rejects changes to the order-item snapshot identity, product, name, unit, quantity, or unit price.

### `public.products` — live schema verified; archive migration pending

`src/services/products.js` requires these fields from `products`:

- `id` — `uuid`, primary key
- `name_en`, `name_hi`, `category`, `unit` — non-null `text`
- `price` — non-null `numeric`
- `image_url` — nullable `text`
- `is_available` — non-null `boolean`, default `true`
- `created_at`, `updated_at` — non-null `timestamptz`, default `now()`
- `is_archived` — added by the migration below; absent from the live table until it is applied

The unit defaults to `kg`; verified constraints require a positive price and `lower(trim(unit)) = 'kg'`. RLS is enabled (not forced). The current buyer SELECT policy is limited to available products, and there is no admin-wide product SELECT policy.

`supabase/migrations/20260623000100_product_archive_support.sql` adds `is_archived BOOLEAN NOT NULL DEFAULT FALSE`, makes non-archived unavailable products visible to buyers, adds an admin-only product read policy, and adds admin-checked archive/restore RPCs. It also updates product price validation and adds archive rejection to `create_order`, with a locked post-validation check to prevent availability/archive changes racing checkout. The migration has not been executed. Existing product constraints, order-item foreign keys, `create_order` idempotency index, table grants, and existing RPC grants are left unchanged.

### `public.product_requests` — migration proposed, deployment unverified

`supabase/migrations/20261023020300_product_requests.sql` defines a new UUID-keyed request table with an `auth.users` buyer reference, trimmed product name, numeric kg quantity (maximum 100,000 kg, three decimal places), optional requirements, sourcing status, timestamps, internal admin note, buyer-visible message, and a per-buyer idempotency key. It adds buyer/status indexes, a unique `(buyer_id, idempotency_key)` constraint, and an `updated_at` trigger.

The migration enables RLS with an own-request SELECT policy only. Authenticated table SELECT is column-limited to exclude both buyer IDs and internal notes; table-level privileges and `admin_note` column SELECT are explicitly revoked. Direct table writes are revoked. The `SECURITY DEFINER` RPCs use a fixed `public, pg_temp` search path and check identity/membership in the function. Submission/listing derive the buyer from `auth.uid()`; admin listing/updating checks `public.admin_users` in each function. The trusted migration execution role becomes table and function owner; no `ALTER OWNER TO postgres` assumption is encoded because no repository migration precedent or deployment-role evidence was found. Verify the actual owner can access the required tables and is trusted before release. The migration fails before DDL if the request table or same-name functions already exist, so a pre-existing deployment requires a separately reviewed compatibility migration rather than silently being treated as compatible.

The admin updater enforces `pending → reviewing|unable_to_source`, `reviewing → sourcing|available|unable_to_source`, and `sourcing → available|unable_to_source`. Terminal statuses may still have their buyer-visible message/internal note updated without changing status. Omitted or blank message/note values preserve current values; the UI documents this and does not support clearing a stored field.

This is only checked-in migration evidence. The live table, function ownership, grants, RLS behavior, migration execution role, and runtime authorization have not been checked. Apply and verify in a non-production Supabase project before release.

### `public.order_settings` — partially verified

The `create_order` function declares `v_settings public.order_settings`, selects the row where `id = true`, and reads:

- `delivery_charge`
- `handling_charge`

The verified columns are `id boolean`, `delivery_charge numeric`, `handling_charge numeric`, `effective_at timestamptz`, and `updated_at timestamptz`. Both charge fields have nonnegative constraints; `id` is constrained to the singleton `true` row. RLS is enabled (not forced), with no public SELECT policy. Table access is limited to `postgres` and `service_role`; the existing `create_order` function reads settings under its definer privileges.

### Row-level security — verified policies

The supplied policy export verified:

#### `buyer_addresses`

- Authenticated buyers can insert only when `auth.uid() = user_id`.
- Authenticated buyers can select only rows where `auth.uid() = user_id`.
- Authenticated buyers can update only their own rows, both in the row predicate and check.
- Authenticated buyers can delete only rows where `auth.uid() = user_id`.

#### `orders`

- Authenticated buyers can select only rows where `buyer_id = auth.uid()`.

#### `order_items`

- Authenticated buyers can select an item only when its parent order belongs to `auth.uid()`.

The live catalog reports RLS enabled and not forced for `products`, `admin_users`, `buyer_addresses`, `order_items`, `order_settings`, and `orders`. The policies include authenticated self-read on `admin_users`, owner-scoped buyer address/order reads and writes, buyer reads through parent orders for `order_items`, and the product SELECT policy described above. No `order_settings` policy was present.

### `create_order` — verified function contract

Verified signature:

```text
public.create_order(jsonb, uuid, text, text, uuid)
```

Named parameters:

```text
p_items jsonb
p_delivery_address_id uuid
p_delivery_window text
p_payment_method text
p_idempotency_key uuid
```

Verified properties:

- Returns `orders`.
- Language is PL/pgSQL.
- `SECURITY DEFINER` is enabled.
- Explicit search path is `public, pg_temp`.
- The verified function grants are `authenticated`, `postgres`, and `service_role`; unauthenticated execution is rejected inside the function because `auth.uid()` must not be null.
- Authentication is required.
- A non-null idempotency key is required.
- Items must be a non-empty JSON array.
- Delivery window must be `morning` or `later`.
- Payment method must be `cod` or `upi`.
- The address must belong to the current buyer.
- Duplicate products are rejected.
- Quantities must be greater than zero and no more than 10000.
- Kilogram quantities may be fractional to three decimal places; `order_items.quantity` is `numeric`.
- Product rows are locked before prices are read; the pending migration also rechecks availability, unit, and archive state after locking.
- Prices and subtotal are calculated in the database from current product rows.
- Charges are read from `order_settings`.
- The address is copied into the order snapshot columns.
- Order items are inserted from the validated product rows.
- A unique violation is handled by looking up the existing order for the buyer and idempotency key and returning it when found.

### Safe live verification queries

Run these in the Supabase Dashboard SQL Editor for the intended project. They do not expose credentials or buyer data when used as shown.

Verify the function:

```sql
select pg_get_functiondef(
  'public.create_order(jsonb, uuid, text, text, uuid)'::regprocedure
);
```

Verify address/order columns:

```sql
select
  table_schema,
  table_name,
  ordinal_position,
  column_name,
  data_type,
  udt_name,
  is_nullable,
  column_default
from information_schema.columns
where table_schema = 'public'
  and table_name in ('buyer_addresses', 'orders', 'order_items', 'products', 'order_settings')
order by table_name, ordinal_position;
```

Verify RLS policies:

```sql
select
  schemaname,
  tablename,
  policyname,
  permissive,
  roles,
  cmd,
  qual,
  with_check
from pg_policies
where schemaname = 'public'
  and tablename in ('buyer_addresses', 'orders', 'order_items', 'order_settings')
order by tablename, policyname;
```

Never paste service-role keys or full buyer/address rows into an issue, chat, or documentation file.

## 6. ORDER CREATION AND PRICING

### Frontend responsibilities

- The cart subtotal includes only currently available kg products; the checkout client refreshes the buyer catalogue before submitting.
- The frontend sends product IDs and quantities, not trusted client-calculated prices.
- The frontend sends the selected address ID, delivery window, payment method, and idempotency key.
- The frontend does not query `order_settings`.
- Hardcoded pre-submit estimates of **₹90 delivery** and **₹20 handling** were removed.
- Before order creation, delivery charge, handling charge, and total are represented as unavailable/pending rather than misleading numeric estimates.
- The UI states that final prices and charges are calculated by the database when the order is created.
- After a successful RPC call, the confirmation UI uses the returned `subtotal`, `delivery_charge`, `handling_charge`, and `total`.

### Database responsibilities

`create_order` is authoritative for:

- Authentication and address ownership.
- Product existence, availability, and kg-only purchase validation.
- Archived-product rejection after the unapplied migration is applied.
- Quantity validation and duplicate detection.
- Server-side product price calculation.
- Delivery and handling charge lookup.
- Order total calculation.
- Address snapshot creation.
- Order-item snapshot creation.
- Idempotent retries.

### Verified order result

The user provided a successful Navira confirmation screenshot and subsequent Supabase query result for an order:

- An order row existed in `public.orders`.
- Two order-item rows existed in `public.order_items`.
- Subtotal was ₹76.00.
- Delivery charge was ₹0.00.
- Handling charge was ₹0.00.
- Total was ₹76.00.
- Status was pending.
- Payment status was `not_required`.

The exact order ID is intentionally not repeated here because it is a buyer/order identifier and is not needed for future implementation.

### Remaining pricing uncertainty

- The live `order_settings` schema and policy set are not fully represented in the local repository.
- The current reported charge values are zero; future charge changes must be made and verified in the database, not in client code.
- Do not add a client-side settings read unless its RLS policy is explicitly verified as safe for the intended authenticated buyers.

## 7. AUTHENTICATION AND SECURITY

### Implemented controls

- Supabase Auth manages registration, email confirmation, sign-in, session restoration, refresh, and sign-out.
- The application uses the publishable client key environment variable, not a service-role key in source.
- Buyer address reads and writes are scoped by `user_id` in the client and protected by RLS.
- Orders are readable only by their owning buyer through the verified `orders` policy.
- Order items are readable only through a buyer-owned parent order according to the verified policy.
- The order RPC independently checks `auth.uid()` and address ownership. Do not rely on client-side filtering alone.
- The admin UI checks membership before loading. The reviewed archive/restore RPCs independently validate `auth.uid()` against `public.admin_users`.
- The RPC uses an explicit `search_path` and `SECURITY DEFINER`, which must be preserved unless a deliberate security review changes the design.

### Rules for future changes

- Never commit `.env.local`, tokens, passwords, API keys, or service-role credentials.
- Never expose service-role credentials to the browser.
- Never disable RLS to make buyer addresses or orders load.
- Never broaden buyer queries beyond the authenticated user.
- Never trust client prices or totals when placing an order.
- When diagnosing a database issue, request schema/function/policy query output rather than guessing column names.
- Avoid logging auth tokens, full session objects, buyer addresses, phone numbers, or order payloads.

### Security items requiring review

- The supplied function metadata reported that `create_order` is executable by `anon`, `authenticated`, and `service_role`. The function rejects anonymous calls internally, but execution privileges and the security-definer surface should be reviewed before production launch.
- `order_settings` has RLS enabled, but its SELECT policies were not verified in the supplied evidence.
- No complete database privilege, foreign-key, index, or trigger inventory was supplied.

## 8. BRANDING AND UI

### Brand and design

- Forest/charcoal green and warm cream/paper colors are defined in `src/index.css` and `src/App.css`.
- Navira uses a text wordmark, a rounded mark, rust accent color, cards, bordered panels, and responsive layouts.
- The hero uses local artwork/fallback styling rather than relying on an unverified external produce image.
- Google Fonts are referenced in CSS for Source Sans 3 and Noto Sans Devanagari. If offline rendering matters, test the fallback font behavior.

### Header

The current `Header` in `src/App.jsx` exposes text labels rather than icon-only navigation:

- English: `Cart`, `Account`, `Language`
- Hindi: `कार्ट`, `खाता`, `भाषा`
- The cart retains its item-count badge.
- Hindi and English language buttons remain visible.
- Orders, account, cart, search, location, and sign-out actions retain their existing routes/actions.
- The Agra location label does not show the previously removed trailing sign/chevron.

### Localization

- Base UI copy is in the `copy` object in `src/App.jsx`.
- Supplemental route, order, status, prototype, policy, and fee copy is in `src/i18n/translations.js`.
- `translate(language, key)` falls back to English, then the key.
- `localStorage` key: `navira-language`.
- HTML language is updated to `en` or `hi`.
- Product names use `name_en` or `name_hi`.
- Display units use `kg` or `किलो`.

### Accessibility and responsive expectations

- Form labels, `aria-label` values, `role="alert"`/`role="status"`, focus outlines, and keyboard buttons are present in the current source.
- Header controls use readable text labels and touch-friendly padding.
- CSS includes a mobile breakpoint at 720px and prevents the core layout from being narrower than 320px.
- Manual testing is still required on narrow mobile widths for wrapping, overflow, and touch-target spacing.

## 9. COMPLETED WORK

### Confirmed source-level work

- Restored the real React entry point in `src/main.jsx` after the temporary minimal-render diagnostic.
- Preserved the existing Navira app rather than replacing it with a static mockup.
- Added/maintained the English/Hindi translation system in `src/i18n/translations.js`.
- Removed hardcoded ₹90 delivery and ₹20 handling estimates from `src/App.jsx`.
- Kept final charges authoritative from the database RPC response.
- Changed header navigation from icon-only/symbol-like controls to visible text labels.
- Removed the extra sign/chevron after Agra.
- Standardized displayed produce units to kilograms without changing the backend quantity payload.
- Added product-image fallback artwork for missing/unusable image URLs.
- Preserved authentication, address management, cart, checkout, orders, and Supabase integration.

### Validation evidence

- `npm run lint` was run from the project directory on 2026-10-18 and exited with code 0.
- Lint emitted four warnings in `src/App.jsx` for `react(set-state-in-effect)` at lines 490, 539, 981, and 1024. These are warnings, not lint failures.
- `npm run build` was run from the project directory on 2026-10-18 and exited with code 0.
- The build produced `dist/index.html`, CSS, and JavaScript output.
- Vite emitted a non-fatal warning that the minified JavaScript chunk is larger than 500 kB.
- A manual authenticated order placement was shown to succeed, and a later Supabase query confirmed one order and two order items. This is a manually observed flow, not an automated regression test.

### Not independently verified by this document

- Automated end-to-end coverage.
- Signup/email delivery in the current deployment.
- Payment processing or UPI settlement.
- Supplier/admin authorization.
- Mobile-device browser behavior across multiple devices.
- Production deployment configuration.

## 10. CURRENT BUGS AND BLOCKERS

### Historical order-placement bug

Exact reported error:

```text
record "v_address" has no field "address_line_1"
```

Cause identified from the earlier live function definition: the `v_address` record is typed as `public.buyer_addresses`, whose verified source columns are `address_line1`, `address_line2`, `area`, and `pincode`. The `orders` snapshot destination columns are separately named `address_line_1`, `address_line_2`, `address_area`, and `address_pin_code`.

Required source-to-snapshot mapping:

```text
v_address.address_line1  -> orders.address_line_1
v_address.address_line2  -> orders.address_line_2
v_address.area           -> orders.address_area
v_address.city           -> orders.address_city
v_address.state          -> orders.address_state
v_address.pincode        -> orders.address_pin_code
```

**Status:** The issue was historically unresolved until the corrected function definition was verified and a successful authenticated order was placed. The supplied later function definition used the corrected source names, and the subsequent successful order screen plus database counts/order result provide evidence that the live fix was applied. Before future database work treats this as permanently closed, re-run the `pg_get_functiondef` query above and execute a fresh test order with a new idempotency key. If either check fails, reopen this blocker. Do not replace the function from memory.

### Known current issues and technical warnings

- Four non-fatal Oxlint `react(set-state-in-effect)` warnings remain in `src/App.jsx`.
- Vite emits a non-fatal >500 kB minified chunk warning.
- The full live schema for `products` and `order_settings` is not captured in the repository.
- The source contains prototype screens and placeholder policy/support content.
- Product records may lack usable `image_url` values; the UI fallback artwork is intentional.
- The observed Banana record is still priced at ₹30 per dozen. Do not change its stored unit to kg until the business supplies a per-kg price; changing only the unit would silently reinterpret its price.
- The live `order_items.quantity` type and current `create_order` definition were not inspectable with the frontend publishable key. Do not claim decimal quantities are accepted end-to-end until both are checked in the Supabase SQL Editor and checkout is verified with a fractional test order.
- Automated coverage currently exercises only pure request validation, UI status choices, and translation-key presence. It does not test React flows, Supabase RPC execution, RLS, function grants/owners, retries against concurrent database calls, or existing checkout/archive/order regressions.
- `vite.config.js` uses `envDir: '..'`; environment loading should be verified before changing deployment or local setup.

## 11. TESTING AND VALIDATION

### Commands and latest results

Run from the project root:

```powershell
npm run lint
npm run build
npm test
```

Latest observed results on 2026-10-23:

| Check | Exit code | Result |
|---|---:|---|
| `npm run lint` | 0 | Passed with four existing `react(set-state-in-effect)` warnings |
| `npm run build` | 0 | Passed; Vite emitted a non-fatal chunk-size warning |
| `npm test` | 0 | Focused validation, retry-storage, migration-contract-text, status-transition, and English/Hindi translation tests passed; no SQL or Supabase calls are made |

The initial command attempt from the parent directory failed with “Missing script”; that was a working-directory mistake, not a project failure. Always `Set-Location` to the project root before running npm commands.

### Manual buyer test checklist

1. Start the app with `npm run dev`.
2. Confirm the root page renders and the browser is serving this project.
3. Switch between Hindi and English; refresh and confirm the selected language persists.
4. Register a buyer with a test email and confirm the email flow if enabled.
5. Log in and log out.
6. Create a delivery address with a valid Indian phone number and six-digit PIN.
7. Edit, set default, and delete a buyer-owned address.
8. Search products and open each category.
9. Add multiple products, change quantities, remove a product, and refresh.
10. Confirm the cart subtotal is correct.
11. Confirm pre-submit delivery/handling amounts are not misleading numeric estimates.
12. Open checkout and select a saved address, delivery window, and payment method.
13. Place an order with a fresh idempotency key.
14. Confirm the success screen uses database-returned subtotal, charges, total, status, and payment status.
15. Confirm order history lists the order.
16. Open order details and confirm order items and address snapshot are visible only to the owner.
17. Refresh order detail and order history pages.
18. Retry the same checkout attempt and verify the RPC idempotency behavior does not create a duplicate.
19. Test an unauthorized account cannot read another buyer’s address/order.
20. Test narrow mobile widths for header wrapping, horizontal overflow, cards, checkout controls, and footer.

### Product-request release checks

The following database and browser checks remain mandatory after applying the reviewed migration to a non-production Supabase project:

1. Verify an unauthenticated caller cannot execute submission, buyer listing, admin listing, or admin update RPCs.
2. Submit a valid buyer request; verify the server stores the authenticated `auth.uid()` rather than accepting a client buyer ID.
3. Reject whitespace/invalid names, zero/negative/non-finite quantities, quantities above 100,000 kg, and more than three decimal places.
4. Simulate a lost response after commit and retry with the same saved key; verify only one row exists. Reusing the key with changed request fields must fail.
5. Confirm Buyer A can only read Buyer A's requests and cannot read or update Buyer B's request; verify buyer responses and direct selects cannot expose `admin_note`.
6. Confirm a non-admin is rejected by both admin RPCs, while an `admin_users` member can list, filter, paginate, and update requests.
7. Attempt invalid and disallowed status transitions through the RPC; confirm they fail and allowed forward transitions succeed.
8. Verify buyer-visible messages appear only to the requester and internal notes remain admin-only; exercise both language choices.
9. Regression-test checkout/idempotency, product image behavior, product archive/restore, order history/details, and buyer/admin portal separation.

### Database-specific order verification

After a successful test order, use a fresh ID from the UI and run a scoped query in the Supabase SQL Editor. Avoid including personal address values in screenshots or documentation. Verify:

- One order row exists.
- Expected subtotal, delivery charge, handling charge, and total exist.
- The address snapshot columns are populated.
- Expected order-item rows exist.
- Reusing the same idempotency key returns the existing order rather than creating a duplicate.

## 12. ENVIRONMENT SETUP

### Prerequisites

- Node.js compatible with the installed Vite/React toolchain.
- npm.
- A Supabase project configured by the developer.
- A browser for manual validation.

### Installation and startup

```powershell
Set-Location -LiteralPath 'C:\Users\hp\Documents\newway\agri-procurement'
npm install
npm run dev
```

Use `npm run build` for a production build and `npm run preview` to preview that build.

### Required environment variable names

Configure these names in the environment location actually loaded by the current Vite configuration:

```text
VITE_SUPABASE_URL
VITE_SUPABASE_PUBLISHABLE_KEY
```

Do not copy actual values into documentation, source code, screenshots, issue reports, or prompts. Developers must configure their own local values. Never use a service-role key in browser-exposed `VITE_*` variables.

### Environment troubleshooting

- Confirm the effective Vite `envDir` before assuming `.env.local` in the project root is loaded.
- Restart Vite after changing environment variables.
- Verify only the Supabase hostname/project identity when diagnosing project mismatch; do not print keys.
- If the application reports missing Supabase configuration, inspect configuration placement rather than weakening code checks.

## 13. KNOWN LIMITATIONS AND TECHNICAL DEBT

- The app is a single large `src/App.jsx`; extracting screens/services would improve maintainability but should be done incrementally.
- There is no TypeScript type safety for database rows, RPC inputs, or translated keys.
- There is no generated Supabase types file.
- There is no prior local migration history or Supabase CLI configuration; the new product-archive migration is a reviewed deployment artifact and remains unapplied.
- Product `image_url` availability is data-dependent; CSS fallback artwork is not a substitute for a managed product-image pipeline.
- Prices are described as sample/demo information in the UI and require business validation before launch.
- Delivery and handling configuration is database-backed but currently reported as zero; there is no admin settings UI in this repository.
- The frontend intentionally does not read `order_settings` because safe read access was not established.
- Auth callback handling uses the implicit flow; review the desired Supabase auth flow before production hardening.
- Orders are hash-routed and do not use a dedicated routing library.
- Prototype supplier, restaurant, mart, pricing, support, and policy pages are not complete operational systems.
- The current lint warnings and bundle-size warning remain.
- Only focused local product-request validation tests exist; browser, database authorization, and regression suites remain absent.
- No deployment/CI configuration was found.
- No verified payment gateway, delivery orchestration, notification, cancellation, refund, or reconciliation integration is present.

## 14. NEXT STEPS AND PRIORITIES

1. **Reverify the order schema mismatch fix.**
   - Run `pg_get_functiondef('public.create_order(jsonb, uuid, text, text, uuid)'::regprocedure)`.
   - Confirm the function reads `v_address.address_line1`, `address_line2`, `area`, and `pincode`.
   - Place a fresh authenticated test order with a new idempotency key.
   - Confirm the order and order items in Supabase.
   - Do not mark this priority complete without both the definition check and successful order/database verification.

2. **Capture a versioned live schema baseline.**
   - Export columns, constraints, indexes, triggers, grants, policies, and function definitions for `products`, `buyer_addresses`, `orders`, `order_items`, and `order_settings`.
   - Store only non-sensitive schema metadata in a reviewed migration/documentation location.
   - Do not export buyer rows or secrets.

3. **Resolve environment-loading ambiguity.**
   - Confirm whether `envDir: '..'` is intentional.
   - Verify development, build, preview, and deployment environments use the same variable names.
   - Make a minimal config change only after evidence shows the current behavior is wrong.

4. **Add automated buyer-flow coverage.**
   - Prefer browser E2E coverage for this React SPA.
   - Cover authentication, address ownership, cart, checkout, order placement, order history, order detail, language switching, and idempotent retry.
   - Use isolated test users/data and never commit credentials.

5. **Improve database type and migration discipline.**
   - Add reviewed Supabase migrations and generated client types.
   - Add explicit foreign keys/constraints/index documentation after verifying the live database.
   - Keep RPC signature and security properties under migration review.

6. **Review security-definer execution privileges.**
   - Confirm whether `anon` execution is required.
   - Preserve the internal authentication check.
   - Restrict privileges only through a deliberate migration and security review, never as an ad hoc frontend fix.

7. **Reduce technical debt incrementally.**
   - Address the four lint warnings after behavior is covered.
   - Consider code splitting for the >500 kB bundle.
   - Extract services/components only with targeted regression tests.

8. **Define production operations.**
   - Replace the prototype supplier flow with an authenticated role-based workflow.
   - Define payment, fulfilment, delivery, cancellation, refund, notifications, and support operations.

## 15. HANDOVER INSTRUCTIONS FOR ANOTHER AI

1. Read `PROJECT_CONTEXT.md` before editing.
2. Inspect the current repository and relevant source files before making claims.
3. Treat source code and supplied live SQL evidence as separate evidence sources.
4. Ask for diagnostic SQL results when a live database schema, policy, function, or trigger is uncertain.
5. Never guess a Supabase column name from a UI label.
6. Propose the smallest safe change and explain risks before changing database or auth behavior.
7. Never overwrite the working Navira UI with a static mockup.
8. Preserve authentication, RLS, address ownership, order idempotency, database pricing, and order snapshot behavior.
9. Never expose `.env.local`, API keys, service-role keys, tokens, buyer data, phone numbers, or addresses.
10. Do not disable RLS to fix a read failure.
11. Run `npm run lint` and `npm run build` from the project directory after source changes.
12. For order changes, perform an authenticated fresh-order test and verify the persisted order and order items.
13. Update this document after meaningful architectural, database, security, or workflow changes.
14. Keep this document factual: label unverified assumptions and avoid claiming end-to-end success without evidence.

## 16. PROJECT CHANGELOG

Only changes supported by repository evidence or the supplied conversation evidence are recorded here.

### 2026-10-18 — confirmed

- The React entry point is the real `StrictMode`/`createRoot` entry in `src/main.jsx`.
- The current buyer flow includes Supabase-backed product loading, authentication, address management, checkout, orders, and order details.
- The hardcoded client estimates of ₹90 delivery and ₹20 handling were removed; pre-submit charges are pending until the database creates the order.
- Header navigation uses visible text labels for cart, account, and language in both supported languages.
- Supabase exports verified buyer-address and order columns, RLS policies, generated `order_items.line_total`, and the `create_order` security/search-path metadata.
- The historical `v_address.address_line_1` order-placement error was diagnosed as a source-record/snapshot-column naming mismatch.
- A later supplied function definition used the corrected source fields, and an authenticated manual order plus subsequent database query verified one order and two order items with a ₹76.00 subtotal, ₹0.00 delivery, ₹0.00 handling, and ₹76.00 total.
- `npm run lint` exited 0 with four warnings; `npm run build` exited 0 with a non-fatal chunk-size warning.

Earlier UI/localization work is present in the repository and conversation history, but exact completion dates are not independently recorded here.

## 17. QUICK REFERENCE

### Project

```text
Root: C:\Users\hp\Documents\newway\agri-procurement
Entry: src/main.jsx
App shell: src/App.jsx
Global CSS: src/index.css
App CSS: src/App.css
Translations: src/i18n/translations.js
Supabase client: src/lib/supabaseClient.js
Products service: src/services/products.js
Orders service: src/services/orders.js
Product requests service: src/services/productRequests.js
Product request validation: src/services/productRequestValidation.js
```

### Commands

```powershell
Set-Location -LiteralPath 'C:\Users\hp\Documents\newway\agri-procurement'
npm install
npm run dev
npm run lint
npm run build
npm run preview
```

### Database names

```text
Tables:
  public.products
  public.buyer_addresses
  public.orders
  public.order_items
  public.order_settings
  public.product_requests (defined by unapplied migration only)

RPC:
  public.create_order(jsonb, uuid, text, text, uuid)
  public.submit_product_request(text, numeric, text, uuid)
  public.list_my_product_requests(integer, integer)
  public.admin_list_product_requests(integer, integer, text)
  public.admin_update_product_request(uuid, text, text, text)
```

### Current order blocker/check

Historical error:

```text
record "v_address" has no field "address_line_1"
```

Verify the current function before changing anything:

```sql
select pg_get_functiondef(
  'public.create_order(jsonb, uuid, text, text, uuid)'::regprocedure
);
```

Expected source fields inside the function:

```text
address_line1
address_line2
area
city
state
pincode
```

Then place a new authenticated order and verify the persisted order and order items. Do not modify the RPC, schema, RLS, or frontend based only on the historical error.

### Immediate next action

Re-run the function-definition query and perform one fresh authenticated checkout with a new idempotency key. Record only schema/result metadata, not buyer personal data or credentials.
