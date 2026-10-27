
import { supabase } from '../lib/supabaseClient'

const MIN_PRODUCT_PRICE = 0
const MAX_PRODUCT_PRICE = 10000000
const PRODUCT_SELLING_UNIT = 'kg'
const MAX_PRODUCT_IMAGE_SIZE = 5 * 1024 * 1024
const productImageExtensions = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}
const productColumns = 'id, name_en, name_hi, category, unit, price, image_url, is_available, is_archived, created_at, updated_at'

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
        .select('id, name_en, name_hi, category, unit, price, image_url, is_available, is_archived')
        .eq('is_archived', false)
        .order('name_en')

      if (error) {
        throw error
      }

      return data ?? []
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
    throw error
  }

  return data ?? []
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
  if (error) throw error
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
    throw error
  }

  return objectPath
}

export async function removeUploadedProductImage(objectPath) {
  requireSupabase()

  if (typeof objectPath !== 'string' || !objectPath.startsWith('products/')) {
    throw new Error('A product image path is required for cleanup.')
  }

  const { error } = await supabase.storage
    .from('product-images')
    .remove([objectPath])

  if (error) {
    throw error
  }
}

function parseProductPrice(price) {
  const value = typeof price === 'number'
    ? price
    : typeof price === 'string' && price.trim() !== ''
      ? Number(price)
      : Number.NaN

  if (!Number.isFinite(value)) {
    throw new Error('Enter a valid product price.')
  }
  if (value <= MIN_PRODUCT_PRICE || value > MAX_PRODUCT_PRICE) {
    throw new Error(`Product price must be greater than ${MIN_PRODUCT_PRICE} and no more than ${MAX_PRODUCT_PRICE}.`)
  }

  return value
}

export async function createAdminProduct({ nameEn, nameHi, category, price, imagePath, isAvailable }) {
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

  const { data, error } = await supabase.rpc('admin_create_product', {
    p_name_en: normalizedNameEn,
    p_name_hi: normalizedNameHi,
    p_category: normalizedCategory,
    p_unit: PRODUCT_SELLING_UNIT,
    p_price: parseProductPrice(price),
    p_image_url: imagePath || null,
    p_is_available: isAvailable,
  })

  if (error) {
    throw error
  }

  return Array.isArray(data) ? data[0] : data
}

export async function updateProductListing(productId, price, isAvailable) {
  requireSupabase()

  if (!productId) {
    throw new Error('A product ID is required to update the listing.')
  }
  if (typeof isAvailable !== 'boolean') {
    throw new Error('Product availability must be true or false.')
  }

  const { data, error } = await supabase.rpc('admin_update_product_listing', {
    p_product_id: productId,
    p_price: parseProductPrice(price),
    p_is_available: isAvailable,
  })

  if (error) {
    throw error
  }

  return data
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
