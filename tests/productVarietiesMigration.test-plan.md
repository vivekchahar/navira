# Product varieties migration test plan

## Local automated coverage

Run the migration-contract tests without connecting to a database:

```powershell
node --test tests/productVarietiesMigration.test.js
```

These tests inspect the migration source. They do not execute SQL and do not prove PostgreSQL runtime behavior.

The contract suite checks:

- Legacy simple-product checkout, kg/non-kg quantity rules, price/charge calculation inputs, address ownership, authentication, and idempotency safeguards.
- Valid variant checkout paths and the required product → variant → purchase-unit lock phases, with IDs sorted within each phase.
- Duplicate line keys independent of quantity, and one inserted row per requested checkout line.
- No explicit insert of generated `line_total`.
- Snapshot protection for order identity and all eight required immutable order-item fields.
- `ON DELETE RESTRICT` for variant and purchase-unit references.
- Admin membership checks, fixed security-definer search paths, parent-unit-only writes, and restoration predicates.
- Buyer purchase-unit reads require active units and available, non-archived parent products; variant units additionally require an available, non-archived matching variant. The admin read policy is preserved.
- Preservation of the two production partial unique line indexes and explicit service-role grants.

## Required isolated-database integration tests

These require a disposable Supabase/PostgreSQL test database and must be run only after separate authorization. They are intentionally not run by this migration review.

1. **Simple checkout:** checkout of a product with parent-level purchase units; verify totals, charges, address snapshot, payment state, idempotency, and generated `line_total`.
2. **Variant checkout:** one available variant with an active owned unit; reject wrong-parent variants, wrong-variant units, inactive units, and unavailable/archived product or variant.
3. **Multiple varieties:** order two different variants of one parent product in the same order; verify one order item per submitted line.
4. **Duplicate lines:** reject repeated `(product_id, variant_id, purchase_unit_id)` keys even when quantities differ.
5. **Invalid input:** reject missing product/unit/variant, null/invalid quantities, invalid unit ownership, mixed parent/variant unit configuration, and fractional non-kg quantity.
6. **Admin permissions:** verify buyers cannot write variants directly; non-admin RPC calls fail; authorized admins can create/update/archive/restore; preserve existing `service_role` execution grants for replaced functions.
7. **Unit administration:** parent-unit save works for simple products, rejects products with variants, and cannot alter/deactivate variant-specific units.
8. **Restore/archive:** simple product requires an active parent-level unit; variant product requires an available, non-archived variant with an active valid unit; variant restore fails without such a unit.
9. **Historical snapshots:** verify updates to `order_id`, `product_id`, `variant_id`, `variant_name`, `purchase_unit_id`, `product_name`, `product_unit`, `quantity`, and `unit_price` fail; verify deleting referenced variants or units is restricted.
10. **Concurrency:** run competing checkouts and admin changes for overlapping and reversed product/variant/unit ID sets; verify deterministic product → variant → unit locking, no deadlocks, and no stale availability/unit validation.

## Deployment gate

Before any database execution, compare the proposed migration against the inspected production columns, constraint names/actions, trigger definition, function signatures, partial-index definitions, and effective function ACLs. Confirm that the migration version is not already applied. No historical migration or migration-history repair is part of this proposal.
