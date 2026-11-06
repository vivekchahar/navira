export interface ProductPurchaseUnit {
  id: string
  product_id: string
  variant_id: string | null
  unit_name: string
  price: number
  is_active: boolean
  sort_order: number
}

export interface ProductVariant {
  id: string
  product_id: string
  name_en: string
  name_hi: string
  is_available: boolean
  is_archived: boolean
  sort_order: number
  purchase_units: ProductPurchaseUnit[]
}

export interface NaviraProduct {
  id: string
  name_en: string
  name_hi: string
  category: string
  unit: string
  price: number
  image_url: string | null
  is_available: boolean
  is_archived: boolean
  purchase_units: ProductPurchaseUnit[]
  variants: ProductVariant[]
  product_type?: 'simple' | 'varieties'
}

export interface CheckoutItemInput {
  product_id: string
  variant_id: string | null
  purchase_unit_id: string | null
  quantity: number
}

export interface OrderItemSnapshot extends CheckoutItemInput {
  id: string
  order_id: string
  product_name: string
  variant_name: string | null
  product_unit: string
  unit_price: number
}
