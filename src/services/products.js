
import { supabase } from '../lib/supabaseClient'
import { isMissingPurchaseUnitSchema, validatePurchaseUnitDrafts, withLegacyPurchaseUnits } from './purchaseUnits.js'
import { attachPurchaseUnitsToVariants, validateProductVariantDrafts } from './productVarieties.js'

const MAX_PRODUCT_IMAGE_SIZE = 5 * 1024 * 1024
const productImageExtensions = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}
const productColumns = 'id, name_en, name_hi, category, unit, price, image_url, is_available, is_archived, created_at, updated_at, purchase_units:product_purchase_units(id, product_id, variant_id, unit_name, price, is_active, sort_order, created_at, updated_at), variants:product_variants(id, product_id, name_en, name_hi, is_available, is_archived, sort_order, created_at, updated_at)'
const buyerProductColumns = 'id, name_en, name_hi, category, unit, price, image_url, is_available, is_archived, purchase_units:product_purchase_units(id, product_id, variant_id, unit_name, price, is_active, sort_order), variants:product_variants(id, product_id, name_en, name_hi, is_available, is_archived, sort_order, created_at, updated_at)'
const adminProductColumnsWithoutVariants = 'id, name_en, name_hi, category, unit, price, image_url, is_available, is_archived, created_at, updated_at, purchase_units:product_purchase_units(id, product_id, unit_name, price, is_active, sort_order, created_at, updated_at)'
const buyerProductColumnsWithoutVariants = 'id, name_en, name_hi, category, unit, price, image_url, is_available, is_archived, purchase_units:product_purchase_units(id, product_id, unit_name, price, is_active, sort_order)'
const legacyAdminProductColumns = 'id, name_en, name_hi, category, unit, price, image_url, is_available, is_archived, created_at, updated_at'
const legacyBuyerProductColumns = 'id, name_en, name_hi, category, unit, price, image_url, is_available, is_archived'

let productsRequest

function requireSupabase() {
  if (!supabase) {
    throw new Error('Supabase configuration is missing or invalid. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in .env.local.')
  }
}

export async function getProducts() {
  requireSupabase()

  if (!productsRequest) {
    productsRequest = (async () => {
      const { data, error } = await supabase
        .from('products')
        .select(buyerProductColumns)
        .eq('is_archived', false)
        .eq('is_available', true)
        .order('name_en')

      if (error) {
        if (isMissingProductVariantsSchema(error) || isMissingProductVariantIdColumn(error)) {
          const withoutVariants = await supabase
            .from('products')
            .select(buyerProductColumnsWithoutVariants)
            .eq('is_archived', false)
            .eq('is_available', true)
            .order('name_en')

          if (!withoutVariants.error) return attachPurchaseUnitsToVariants(withoutVariants.data)
          if (!isMissingPurchaseUnitSchema(withoutVariants.error)) throw withoutVariants.error
        }

        if (isMissingPurchaseUnitSchema(error)) {
          const legacyResult = await supabase
            .from('products')
            .select(legacyBuyerProductColumns)
            .eq('is_archived', false)
            .eq('is_available', true)
            .order('name_en')

          if (legacyResult.error) throw legacyResult.error
          return withLegacyPurchaseUnits(legacyResult.data)
        }
        throw error
      }

      return attachPurchaseUnitsToVariants(data)
    })()
  }

  try {
    return await productsRequest
  } finally {
    productsRequest = undefined
  }
}

export async function getAdminProducts() {
  requireSupabase()

  const { data, error } = await supabase
    .from('products')
    .select(productColumns)
    .order('name_en')

  if (error) {
    if (isMissingProductVariantsSchema(error) || isMissingProductVariantIdColumn(error)) {
      const withoutVariants = await supabase
        .from('products')
        .select(adminProductColumnsWithoutVariants)
        .order('name_en')

      if (!withoutVariants.error) return attachPurchaseUnitsToVariants(withoutVariants.data)
      if (!isMissingPurchaseUnitSchema(withoutVariants.error)) throw withoutVariants.error
    }

    if (isMissingPurchaseUnitSchema(error)) {
      const legacyResult = await supabase
        .from('products')
        .select(legacyAdminProductColumns)
        .order('name_en')

      if (legacyResult.error) throw legacyResult.error
      return withLegacyPurchaseUnits(legacyResult.data)
    }
    throw error
  }

  return attachPurchaseUnitsToVariants(data)
}

export async function findAdminProductByImagePath(imagePath) {
  requireSupabase()

  if (typeof imagePath !== 'string' || !imagePath.startsWith('products/')) {
    throw new Error('A product image path is required for reconciliation.')
  }

  const { data: userData, error: userError } = await supabase.auth.getUser()
  if (userError) throw userError
  if (!userData.user) throw new Error('An administrator session is required to reconcile a product image.')

  const { data: membership, error: membershipError } = await supabase
    .from('admin_users')
    .select('user_id')
    .eq('user_id', userData.user.id)
    .maybeSingle()
  if (membershipError) throw membershipError
  if (!membership) throw new Error('Administrator access is required to reconcile a product image.')

  const { data, error } = await supabase
    .from('products')
    .select(productColumns)
    .eq('image_url', imagePath)
    .limit(2)
  if (error) {
    if (isMissingProductVariantsSchema(error) || isMissingProductVariantIdColumn(error)) {
      const withoutVariants = await supabase
        .from('products')
        .select(adminProductColumnsWithoutVariants)
        .eq('image_url', imagePath)
        .limit(2)
      if (!withoutVariants.error) {
        if ((withoutVariants.data ?? []).length > 1) {
          throw new Error('The image path is referenced by multiple products and needs administrator review.')
        }
        return withoutVariants.data?.[0] ?? null
      }
      if (!isMissingPurchaseUnitSchema(withoutVariants.error)) throw withoutVariants.error
    }

    if (isMissingPurchaseUnitSchema(error)) {
      const legacyResult = await supabase
        .from('products')
        .select(legacyAdminProductColumns)
        .eq('image_url', imagePath)
        .limit(2)
      if (legacyResult.error) throw legacyResult.error
      const legacyProducts = withLegacyPurchaseUnits(legacyResult.data ?? [])
      if (legacyProducts.length > 1) {
        throw new Error('The image path is referenced by multiple products and needs administrator review.')
      }
      return legacyProducts[0] ?? null
    }
    throw error
  }
  if ((data ?? []).length > 1) {
    throw new Error('The image path is referenced by multiple products and needs administrator review.')
  }

  return data?.[0] ?? null
}

export async function uploadProductImage(file) {
  requireSupabase()

  const extension = productImageExtensions[file?.type]
  if (!extension) {
    throw new Error('Choose a JPG, PNG, or WebP image.')
  }
  if (file.size > MAX_PRODUCT_IMAGE_SIZE) {
    throw new Error('Product images must be 5 MB or smaller.')
  }

  const objectPath = `products/${crypto.randomUUID()}.${extension}`
  const { error } = await supabase.storage
    .from('product-images')
    .upload(objectPath, file, {
      cacheControl: '3600',
      contentType: file.type,
      upsert: false,
    })

  if (error) {
    try {
      await removeUploadedProductImage(objectPath)
    } catch (cleanupError) {
      throw new Error(`${error.message || 'Product image upload failed.'} Image cleanup also failed: ${cleanupError?.message || 'Unknown cleanup error.'}`)
    }
    throw error
  }

  return objectPath
}

export async function removeUploadedProductImage(objectPath) {
  requireSupabase()

  if (typeof objectPath !== 'string' || !objectPath.startsWith('products/')) {
    throw new Error('A product image path is required for cleanup.')
  }

  const { data: referencedProducts, error: referenceError } = await supabase
    .from('products')
    .select('id')
    .eq('image_url', objectPath)
    .limit(1)
  if (referenceError) throw referenceError
  if ((referencedProducts || []).length > 0) {
    throw new Error('The product image is still referenced by a product and cannot be removed.')
  }

  const { error } = await supabase.storage
    .from('product-images')
    .remove([objectPath])

  if (error) {
    throw error
  }
}

export async function createAdminProduct({ nameEn, nameHi, category, units, imagePath, isAvailable }) {
  requireSupabase()

  const normalizedNameEn = String(nameEn || '').trim()
  const normalizedNameHi = String(nameHi || '').trim()
  const normalizedCategory = String(category || '').trim()
  if (!normalizedNameEn || !normalizedNameHi || !normalizedCategory) {
    throw new Error('English name, Hindi name, and category are required.')
  }
  if (typeof isAvailable !== 'boolean') {
    throw new Error('Product availability must be true or false.')
  }
  if (imagePath != null && (typeof imagePath !== 'string' || !imagePath.startsWith('products/'))) {
    throw new Error('The product image path is invalid.')
  }

  const validatedUnits = validateUnits(units)
  const { data, error } = await supabase.rpc('admin_create_product_with_units', {
    p_name_en: normalizedNameEn,
    p_name_hi: normalizedNameHi,
    p_category: normalizedCategory,
    p_units: validatedUnits,
    p_image_url: imagePath || null,
    p_is_available: isAvailable,
  })

  if (error) {
    throw error
  }

  const createdProduct = Array.isArray(data) ? data[0] : data
  if (!createdProduct?.id) return createdProduct

  return getAdminProductById(createdProduct.id)
}

export async function createAdminProductWithVariants({
  nameEn,
  nameHi,
  category,
  variants,
  imagePath,
  isAvailable,
  requestId,
}) {
  requireSupabase()

  const normalizedNameEn = String(nameEn || '').trim()
  const normalizedNameHi = String(nameHi || '').trim()
  const normalizedCategory = String(category || '').trim()
  if (!normalizedNameEn || !normalizedNameHi || !normalizedCategory) {
    throw new Error('English name, Hindi name, and category are required.')
  }
  if (typeof isAvailable !== 'boolean') {
    throw new Error('Product availability must be true or false.')
  }
  if (imagePath != null && (typeof imagePath !== 'string' || !imagePath.startsWith('products/'))) {
    throw new Error('The product image path is invalid.')
  }
  if (!isUuid(requestId)) {
    throw new Error('A product creation request ID is required.')
  }

  const validatedVariants = validateProductVariantList(variants, false)
  const { data, error } = await supabase.rpc('admin_create_product_with_variants', {
    p_name_en: normalizedNameEn,
    p_name_hi: normalizedNameHi,
    p_category: normalizedCategory,
    p_variants: validatedVariants,
    p_image_url: imagePath || null,
    p_is_available: isAvailable,
    p_request_id: requestId,
  })

  if (error) throw error

  const createdProduct = Array.isArray(data) ? data[0] : data
  if (!createdProduct?.id) return createdProduct
  return getAdminProductById(createdProduct.id)
}

export async function createAdminProductVariant(productId, variant) {
  requireSupabase()
  if (!isUuid(productId)) {
    throw new Error('A product ID is required to create a variety.')
  }

  const [validatedVariant] = validateProductVariantList([variant], false)
  const { data, error } = await supabase.rpc('admin_create_product_variant', {
    p_product_id: productId,
    p_name_en: validatedVariant.name_en,
    p_name_hi: validatedVariant.name_hi,
    p_is_available: validatedVariant.is_available,
    p_sort_order: validatedVariant.sort_order,
    p_units: validatedVariant.purchase_units,
  })
  if (error) throw error

  const createdVariant = Array.isArray(data) ? data[0] : data
  if (!createdVariant?.id) throw new Error('The create-variety RPC returned no variety row.')
  const savedProduct = await getAdminProductById(productId)
  const savedVariant = getProductVariants(savedProduct).find((variant) => variant.id === createdVariant.id)
  if (!savedVariant) throw new Error('The created variety could not be reloaded.')
  return savedVariant
}

export async function convertAdminSimpleProductToFirstVariant(productId, variant) {
  requireSupabase()
  if (!isUuid(productId)) {
    throw new Error('A product ID is required to convert to a variety.')
  }

  const [validatedVariant] = validateProductVariantList([variant], true)
  const { data, error } = await supabase.rpc('admin_convert_simple_product_to_first_variant', {
    p_product_id: productId,
    p_name_en: validatedVariant.name_en,
    p_name_hi: validatedVariant.name_hi,
    p_is_available: validatedVariant.is_available,
    p_sort_order: validatedVariant.sort_order,
    p_units: validatedVariant.purchase_units,
  })
  if (error) throw error

  const createdVariant = Array.isArray(data) ? data[0] : data
  if (!createdVariant?.id) throw new Error('The simple-product conversion RPC returned no variety row.')
  const savedProduct = await getAdminProductById(productId)
  const savedVariant = getProductVariants(savedProduct).find((candidate) => candidate.id === createdVariant.id)
  if (!savedVariant) throw new Error('The converted variety could not be reloaded.')
  return savedVariant
}

export async function updateAdminProductVariant(variant) {
  requireSupabase()
  if (!isUuid(variant?.id)) {
    throw new Error('A variety ID is required to update a variety.')
  }

  const [validatedVariant] = validateProductVariantList([variant], true)
  const { data, error } = await supabase.rpc('admin_update_product_variant', {
    p_variant_id: variant.id,
    p_name_en: validatedVariant.name_en,
    p_name_hi: validatedVariant.name_hi,
    p_is_available: validatedVariant.is_available,
    p_is_archived: Boolean(variant.is_archived),
    p_sort_order: validatedVariant.sort_order,
    p_units: validatedVariant.purchase_units,
  })
  if (error) throw error

  const updatedVariant = Array.isArray(data) ? data[0] : data
  if (!updatedVariant?.id) throw new Error('The update-variety RPC returned no variety row.')
  const savedProduct = await getAdminProductById(updatedVariant.product_id)
  const savedVariant = getProductVariants(savedProduct).find((variant) => variant.id === updatedVariant.id)
  if (!savedVariant) throw new Error('The updated variety could not be reloaded.')
  return savedVariant
}

export async function archiveAdminProductVariant(variantId) {
  return updateAdminProductVariantArchiveState('admin_archive_product_variant', variantId)
}

export async function restoreAdminProductVariant(variantId) {
  return updateAdminProductVariantArchiveState('admin_restore_product_variant', variantId)
}

async function updateAdminProductVariantArchiveState(rpcName, variantId) {
  requireSupabase()
  if (!isUuid(variantId)) {
    throw new Error('A variety ID is required to change its archive status.')
  }
  const { data, error } = await supabase.rpc(rpcName, { p_variant_id: variantId })
  if (error) throw error
  const savedVariant = Array.isArray(data) ? data[0] : data
  if (!savedVariant?.id) throw new Error('The variety archive RPC returned no variety row.')
  return savedVariant
}

async function getAdminProductById(productId) {
  let result = await supabase
    .from('products')
    .select(productColumns)
    .eq('id', productId)
    .single()

  if (result.error && (isMissingProductVariantsSchema(result.error) || isMissingProductVariantIdColumn(result.error))) {
    result = await supabase
      .from('products')
      .select(adminProductColumnsWithoutVariants)
      .eq('id', productId)
      .single()
  }

  if (result.error && isMissingPurchaseUnitSchema(result.error)) {
    result = await supabase
      .from('products')
      .select(legacyAdminProductColumns)
      .eq('id', productId)
      .single()
    if (result.error) throw result.error
    return withLegacyPurchaseUnits([result.data])[0]
  }

  if (result.error) throw result.error
  return attachPurchaseUnitsToVariants([result.data])[0]
}

export async function updateAdminProductAvailability(productId, isAvailable) {
  requireSupabase()

  if (!productId) {
    throw new Error('A product ID is required to update the listing.')
  }
  if (typeof isAvailable !== 'boolean') {
    throw new Error('Product availability must be true or false.')
  }

  const { data, error } = await supabase.rpc('admin_update_product_availability', {
    p_product_id: productId,
    p_is_available: isAvailable,
  })

  if (error) {
    throw error
  }

  return data
}

export async function updateAdminProductDetails({
  productId,
  nameEn,
  nameHi,
  category,
  imagePath,
  isAvailable,
}) {
  requireSupabase()
  if (!isUuid(productId)) throw new Error('A product ID is required to update product details.')

  const normalizedNameEn = String(nameEn || '').trim()
  const normalizedNameHi = String(nameHi || '').trim()
  const normalizedCategory = String(category || '').trim()
  if (!normalizedNameEn || !normalizedNameHi || !normalizedCategory) {
    throw new Error('English name, Hindi name, and category are required.')
  }
  if (typeof isAvailable !== 'boolean') throw new Error('Product availability must be true or false.')
  if (imagePath != null && (typeof imagePath !== 'string' || !imagePath.startsWith('products/'))) {
    throw new Error('The product image path is invalid.')
  }

  const { data, error } = await supabase.rpc('admin_update_product_details', {
    p_product_id: productId,
    p_name_en: normalizedNameEn,
    p_name_hi: normalizedNameHi,
    p_category: normalizedCategory,
    p_image_url: imagePath || null,
    p_is_available: isAvailable,
  })
  if (error) throw error

  const updatedProduct = Array.isArray(data) ? data[0] : data
  if (!updatedProduct?.id || updatedProduct.id !== productId) {
    throw new Error('The product update RPC returned an invalid product row.')
  }
  return updatedProduct
}

export async function saveAdminProductUnits(productId, units) {
  requireSupabase()
  if (!productId) throw new Error('A product ID is required to save purchase units.')

  const validatedUnits = validateUnits(units, true)
  const { data, error } = await supabase.rpc('admin_save_product_purchase_units', {
    p_product_id: productId,
    p_units: validatedUnits,
  })
  if (error) throw error
  return data ?? []
}

export async function archiveProductListing(productId) {
  requireSupabase()

  if (!productId) {
    throw new Error('A product ID is required to archive the listing.')
  }

  const { data, error } = await supabase.rpc('admin_archive_product', {
    p_product_id: productId,
  })

  if (error) {
    throw error
  }

  return Array.isArray(data) ? data[0] : data
}

export async function restoreProductListing(productId) {
  requireSupabase()

  if (!productId) {
    throw new Error('A product ID is required to restore the listing.')
  }

  const { data, error } = await supabase.rpc('admin_restore_product', {
    p_product_id: productId,
  })

  if (error) {
    throw error
  }

  return Array.isArray(data) ? data[0] : data
}

function validateUnits(units, includeIds = false) {
  const validation = validatePurchaseUnitDrafts(units)
  if (validation.error) throw new Error(validation.error)
  return validation.value.map(({ option_id, ...unit }) => includeIds
    ? { ...unit, option_id }
    : unit)
}

function isUuid(value) {
  return typeof value === 'string'
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
}

function validateProductVariantList(variants, includeOptionIds) {
  const validation = validateProductVariantDrafts(variants)
  if (validation.error) throw new Error(validation.error)
  if (validation.value.length === 0) throw new Error('At least one variety is required.')

  return validation.value.map((variant) => {
    const unitsValidation = validatePurchaseUnitDrafts(variant.purchase_units)
    if (unitsValidation.error) throw new Error(unitsValidation.error)
    const purchaseUnits = unitsValidation.value.map(({ option_id, ...unit }) => (
      includeOptionIds ? { ...unit, option_id } : unit
    ))
    return {
      name_en: variant.name_en,
      name_hi: variant.name_hi,
      is_available: variant.is_available,
      is_archived: variant.is_archived,
      sort_order: variant.sort_order,
      purchase_units: purchaseUnits,
    }
  })
}

function isMissingProductVariantsSchema(error) {
  const message = String(error?.message || '')
  return ['42P01', 'PGRST200', 'PGRST205'].includes(error?.code)
    && /product_variants|relationship[\s\S]*variants/i.test(message)
}

function isMissingProductVariantIdColumn(error) {
  const message = String(error?.message || '')
  return ['42703', 'PGRST204'].includes(error?.code)
    && /variant_id[\s\S]*product_purchase_units|product_purchase_units[\s\S]*variant_id/i.test(message)
}

export function getProductVariants(product) {
  return (product?.variants || []).filter(Boolean).sort((left, right) => (
    Number(left.sort_order ?? 0) - Number(right.sort_order ?? 0)
    || String(left.name_en || '').localeCompare(String(right.name_en || ''))
  ))
}

export function getProductVariant(product, variantId) {
  return getProductVariants(product).find((variant) => variant.id === variantId) || null
}

export function getVariantPurchaseUnits(product, variantId) {
  const variant = getProductVariant(product, variantId)
  if (variant && Array.isArray(variant.purchase_units)) {
    return [...variant.purchase_units].sort((left, right) => (
      Number(left.sort_order ?? 0) - Number(right.sort_order ?? 0)
      || String(left.unit_name).localeCompare(String(right.unit_name))
    ))
  }

  return [...(product?.purchase_units || [])].filter((unit) => {
    if (variantId == null) return unit.variant_id == null
    return unit.variant_id === variantId
  }).sort((left, right) => (
    Number(left.sort_order ?? 0) - Number(right.sort_order ?? 0)
    || String(left.unit_name).localeCompare(String(right.unit_name))
  ))
}
