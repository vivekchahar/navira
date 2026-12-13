import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from './lib/supabaseClient'
import { archiveAdminProductVariant, archiveProductListing, convertAdminSimpleProductToFirstVariant, createAdminProduct, createAdminProductVariant, createAdminProductWithVariants, findAdminProductByImagePath, getAdminProducts, getProducts, removeUploadedProductImage, restoreAdminProductVariant, restoreProductListing, saveAdminProductUnits, updateAdminProductAvailability, updateAdminProductDetails, updateAdminProductVariant, uploadProductImage } from './services/products'
import { createOrder, getBuyerOrder, getBuyerOrders, getMostRecentBuyerOrderWithItems } from './services/orders'
import { preparePreviousOrderCart } from './services/repeatOrder'
import { clearCheckoutAttempt, createCheckoutSignature, finalizeCheckoutSuccess, prepareCheckoutAttempt, runWithCheckoutSubmissionLock } from './services/checkoutAttempt'
import { isKilogramUnit, isValidPurchaseUnitQuantity, validatePurchaseUnitDrafts } from './services/purchaseUnits.js'
import { formatDeliveryWindow, MAX_DELIVERY_INSTRUCTION_LENGTH, normalizeDeliveryInstruction } from './services/deliveryWindows.js'
import {
  demoVarietyProducts,
  appendProductVariantDraft,
  createProductVariantDraft,
  getBuyerPurchaseUnits,
  getBuyerVisibleVariants,
  getProductVariants,
  isBuyerProductVisible,
  makeCartLineKey,
  mergeUpdatedProductDetails,
  moveProductVariantDraft,
  parseCartLine,
  removeProductVariantDraft,
  saveAdminProductVariant,
  updateProductVariantDraft,
  validateProductVariantDrafts,
} from './services/productVarieties.js'
import { normalizeIndianPhone } from './services/phoneAuth'
import { createBuyerAddressPayload, hasGpsPin, isValidCoordinatePair } from './services/addressCoordinates.js'
import { logSessionRestoreFailure } from './services/sessionRestoreDiagnostic'
import { getAdminOrderDetails, getAdminOrderItems, getAdminOrders, updateAdminOrderStatus } from './services/adminOrders'
import { getMyNotifications, getMyUnreadNotificationCount, markAllMyNotificationsRead, markMyNotificationRead } from './services/notifications'
import { getAdminOrderStatusLabel, ORDER_STATUSES } from './services/orderStatus.js'
import { createWhatsAppUrl, NAVIRA_CONTACTS } from './services/whatsappMessages.js'
import AdminOrderDetails from './components/AdminOrderDetails.js'
import AdminOrderStatusControl from './components/AdminOrderStatusControl.jsx'
import LocationPicker from './components/LocationPicker.jsx'
import {
  DeliveryPage,
  HelpContactPage,
  PrivacyPage,
  RefundPage,
  SupplierRegistrationPage,
  TermsPage,
} from './components/InformationPages.jsx'
import {
  allowedProductRequestStatuses,
  createAdminProductRequestUpdate,
  prepareProductRequestRetry,
  PRODUCT_REQUEST_STATUSES,
  validateProductRequest,
} from './services/productRequestValidation'
import {
  getAdminProductRequests,
  getMyProductRequests,
  submitProductRequest,
  updateAdminProductRequest,
} from './services/productRequests'
import { translations } from './i18n/translations'
import { EmptyState as UIEmptyState, Skeleton } from './components/ui.jsx'
import './App.css'

const BRAND_NAME = 'Navira'
const PARENT_COMPANY = 'Glacier Farm Private Limited'

const copy = {
  hi: {
    language: 'हिंदी', otherLanguage: 'English', home: 'घर', shop: 'सब्ज़ी मँगाएँ', orders: 'मेरे ऑर्डर', help: 'मदद लें', login: 'लॉग इन', start: 'ऑर्डर शुरू करें',
    greeting: 'नमस्कार, राकेश', hero: 'आज की सब्ज़ी आसानी से मँगाएँ', heroText: 'आलू, प्याज़, टमाटर और फल चुनें। मात्रा देखें, पूरा हिसाब समझें और फिर ऑर्डर की पुष्टि करें।',
    repeat: 'फिर से मँगाएँ', today: 'आज उपलब्ध सामान', categories: 'श्रेणी', vegetables: 'सब्ज़ियाँ', fruits: 'फल', all: 'सब देखें', current: 'आज की कीमत', available: 'आज उपलब्ध', unavailable: 'अभी उपलब्ध नहीं', add: 'जोड़ें', remove: 'हटाएँ',
    cart: 'आपकी टोकरी', headerCart: 'कार्ट', account: 'खाता', languageLabel: 'भाषा', items: 'सामान', delivery: 'डिलीवरी का खर्च', handling: 'हैंडलिंग', feeNotCalculated: 'ऑर्डर बनाते समय तय होगा', total: 'कुल पैसे', checkout: 'आगे बढ़ें', confirm: 'ऑर्डर पक्का करें', address: 'डिलीवरी की जगह', window: 'डिलीवरी का समय', review: 'ऑर्डर जाँचें', sample: 'डेमो जानकारी',
    support: 'मदद चाहिए? फोन करें', empty: 'अभी टोकरी खाली है', browse: 'सामान देखें', recent: 'आपका पिछला ऑर्डर', noProducts: 'अभी कोई उत्पाद उपलब्ध नहीं है। बाद में फिर देखें।', loadingProducts: 'उत्पाद लोड हो रहे हैं...', productsError: 'Supabase से उत्पाद लोड नहीं हो सके। कनेक्शन और टेबल की अनुमति जाँचें, फिर दोबारा कोशिश करें।', configError: 'Supabase सेटिंग नहीं मिली। .env.local में VITE_SUPABASE_URL और VITE_SUPABASE_PUBLISHABLE_KEY सेट करके Vite फिर शुरू करें।', retry: 'फिर कोशिश करें', priceNote: 'कीमतें डेटाबेस से हैं। नमूना रिकॉर्ड काल्पनिक हैं, मौजूदा मंडी भाव नहीं; खरीद से पहले कीमत की पुष्टि करें।', demoNote: 'यह प्रोटोटाइप है। ऑर्डर अभी सर्वर पर जमा नहीं किया जा रहा है।',
    fullName: 'पूरा नाम', email: 'ईमेल', password: 'पासवर्ड', confirmPassword: 'पासवर्ड फिर लिखें', register: 'रजिस्टर करें', showPassword: 'पासवर्ड दिखाएँ', hidePassword: 'पासवर्ड छिपाएँ', noAccount: 'नया खरीदार हैं?', haveAccount: 'पहले से खाता है?', createAccount: 'खाता बनाएँ', loginAction: 'लॉग इन करें', signedOut: 'आप लॉग आउट हो गए हैं।', signOutError: 'लॉग आउट नहीं हो सका। कृपया फिर कोशिश करें।', confirmationSent: 'खाता बन गया है। लॉग इन करने से पहले अपने ईमेल में आया पुष्टि लिंक खोलें।', authRequired: 'नाम, ईमेल और पासवर्ड भरें।', invalidEmail: 'ईमेल का सही पता भरें।', registrationError: 'खाता नहीं बन सका। कृपया जानकारी जाँचकर फिर कोशिश करें।', loginError: 'लॉग इन नहीं हो सका। ईमेल और पासवर्ड जाँचें।', passwordMismatch: 'दोनों पासवर्ड एक जैसे होने चाहिए।', passwordLength: 'पासवर्ड कम से कम 6 अक्षरों का होना चाहिए।', accountReady: 'आप पहले से लॉग इन हैं।',
    addresses: 'डिलीवरी पते', manageAddresses: 'डिलीवरी पते सँभालें', addressBookTitle: 'आपके डिलीवरी पते', addAddress: 'नया पता जोड़ें', editAddress: 'पता बदलें', label: 'पते का नाम', recipientName: 'प्राप्तकर्ता का नाम', phone: 'मोबाइल नंबर', addressLine1: 'पता लाइन 1', addressLine2: 'पता लाइन 2 (वैकल्पिक)', area: 'इलाका / मोहल्ला', city: 'शहर', state: 'राज्य', pinCode: 'पिन कोड', defaultAddress: 'इसे डिफ़ॉल्ट डिलीवरी पता बनाएँ', saveAddress: 'पता सेव करें', updateAddress: 'पता अपडेट करें', cancel: 'रद्द करें', edit: 'बदलें', delete: 'हटाएँ', setDefault: 'डिफ़ॉल्ट बनाएँ', defaultLabel: 'डिफ़ॉल्ट पता', loadingAddresses: 'पते लोड हो रहे हैं...', addressesRetry: 'पते फिर से लोड करें', noAddresses: 'अभी कोई डिलीवरी पता सेव नहीं है।', loginToManageAddresses: 'डिलीवरी पते सँभालने के लिए पहले लॉग इन करें।', goToLogin: 'लॉग इन करें', addressRequired: 'नाम, मोबाइल, पता, इलाका, शहर, राज्य और पिन कोड भरें।', invalidPhone: '10 अंकों का सही भारतीय मोबाइल नंबर भरें।', invalidPin: 'पिन कोड 6 अंकों का होना चाहिए।', addressSaved: 'डिलीवरी पता सेव हो गया।', addressUpdated: 'डिलीवरी पता अपडेट हो गया।', addressDeleted: 'डिलीवरी पता हटा दिया गया।', defaultUpdated: 'डिफ़ॉल्ट पता अपडेट हो गया।', addressSaveError: 'पता सेव नहीं हो सका। कृपया फिर कोशिश करें।', addressUpdateError: 'पता अपडेट नहीं हो सका। कृपया फिर कोशिश करें।', addressDeleteError: 'पता हटाया नहीं जा सका। कृपया फिर कोशिश करें।', addressLoadError: 'डिलीवरी पते लोड नहीं हो सके। कृपया फिर कोशिश करें।', confirmDeleteAddress: 'क्या आप यह डिलीवरी पता हटाना चाहते हैं?',
  },
  en: {
    language: 'English', otherLanguage: 'हिंदी', home: 'Home', shop: 'Shop produce', orders: 'My orders', help: 'Get help', login: 'Log in', start: 'Start ordering',
    greeting: 'Namaste, Rakesh', hero: 'Order today’s produce simply', heroText: 'Choose potatoes, onions, tomatoes, and fruit. Review quantities and the full amount before confirming.',
    repeat: 'Order again', today: 'Available today', categories: 'Category', vegetables: 'Vegetables', fruits: 'Fruit', all: 'View all', current: 'Today’s price', available: 'Available today', unavailable: 'Not available yet', add: 'Add', remove: 'Remove',
    cart: 'Your cart', headerCart: 'Cart', account: 'Account', languageLabel: 'Language', items: 'Items', delivery: 'Delivery charge', handling: 'Handling', feeNotCalculated: 'Calculated when the order is placed', total: 'Total payable', checkout: 'Continue', confirm: 'Confirm order', address: 'Delivery location', window: 'Delivery window', review: 'Review order', sample: 'Demo information',
    support: 'Need help? Call support', empty: 'Your cart is empty', browse: 'Browse produce', recent: 'Your previous order', noProducts: 'No products are available right now. Please check again later.', loadingProducts: 'Products are loading...', productsError: 'Products could not be loaded from Supabase. Check the connection and table access, then retry.', configError: 'Supabase configuration is missing. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in .env.local, then restart Vite.', retry: 'Retry', priceNote: 'Prices come from the database. Sample records are fictional, not current mandi prices; verify prices before buying.', demoNote: 'This is a prototype. The order is not being submitted to a server.',
    fullName: 'Full name', email: 'Email', password: 'Password', confirmPassword: 'Confirm password', register: 'Register', showPassword: 'Show password', hidePassword: 'Hide password', noAccount: 'New buyer?', haveAccount: 'Already have an account?', createAccount: 'Create an account', loginAction: 'Log in', signedOut: 'You have been signed out.', signOutError: 'We could not sign you out. Please try again.', confirmationSent: 'Your account was created. Open the confirmation link in your email before logging in.', authRequired: 'Enter your name, email, and password.', invalidEmail: 'Enter a valid email address.', registrationError: 'We could not create your account. Check your details and try again.', loginError: 'We could not log you in. Check your email and password.', passwordMismatch: 'The passwords must match.', passwordLength: 'Your password must be at least 6 characters.', accountReady: 'You are already signed in.',
    addresses: 'Delivery addresses', manageAddresses: 'Manage delivery addresses', addressBookTitle: 'Your delivery addresses', addAddress: 'Add a new address', editAddress: 'Edit address', label: 'Address label', recipientName: 'Recipient name', phone: 'Mobile number', addressLine1: 'Address line 1', addressLine2: 'Address line 2 (optional)', area: 'Area / neighbourhood', city: 'City', state: 'State', pinCode: 'PIN code', defaultAddress: 'Make this the default delivery address', saveAddress: 'Save address', updateAddress: 'Update address', cancel: 'Cancel', edit: 'Edit', delete: 'Delete', setDefault: 'Make default', defaultLabel: 'Default address', loadingAddresses: 'Loading addresses...', addressesRetry: 'Retry loading addresses', noAddresses: 'No delivery addresses are saved yet.', loginToManageAddresses: 'Log in before managing delivery addresses.', goToLogin: 'Log in', addressRequired: 'Enter the name, mobile number, address, area, city, state, and PIN code.', invalidPhone: 'Enter a valid 10-digit Indian mobile number.', invalidPin: 'PIN code must contain 6 digits.', addressSaved: 'Delivery address saved.', addressUpdated: 'Delivery address updated.', addressDeleted: 'Delivery address deleted.', defaultUpdated: 'Default address updated.', addressSaveError: 'The address could not be saved. Please try again.', addressUpdateError: 'The address could not be updated. Please try again.', addressDeleteError: 'The address could not be deleted. Please try again.', addressLoadError: 'Delivery addresses could not be loaded. Please try again.', confirmDeleteAddress: 'Do you want to delete this delivery address?',
  },
}

function getRoute() {
  const value = window.location.hash.replace(/^#\/?/, '')
  if (value) return value

  const path = window.location.pathname.replace(/^\/+|\/+$/g, '')
  return path || 'home'
}

function getAuthCallback() {
  const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  const queryParams = new URLSearchParams(window.location.search)
  const hasImplicitSession = hashParams.has('access_token') || hashParams.has('refresh_token')
  const hasAuthError = hashParams.has('error') || queryParams.has('error')

  if (!hasImplicitSession && !hasAuthError) {
    return null
  }

  return {
    error: hashParams.get('error_description') || queryParams.get('error_description') || hashParams.get('error') || queryParams.get('error'),
  }
}

function getOrderDetailId(route) {
  return route.startsWith('order-detail/') ? route.slice('order-detail/'.length) : null
}

function App() {
  const [language, setLanguage] = useState(() => localStorage.getItem('navira-language') || 'en')
  const [route, setRoute] = useState(getRoute)
  const [products, setProducts] = useState([])
  const varietyDemoMode = false
  const [productsLoading, setProductsLoading] = useState(true)
  const [productsError, setProductsError] = useState(null)
  const productRequestId = useRef(0)
  const [cart, setCart] = useState({})
  const [selectedPurchaseUnits, setSelectedPurchaseUnits] = useState({})
  const [selectedVariants, setSelectedVariants] = useState({})
  const [repeatOrderStatus, setRepeatOrderStatus] = useState({ phase: 'idle', orderId: null, skipped: [] })
  const repeatOrderLock = useRef(false)
  const [category, setCategory] = useState('सब देखें')
  const [search, setSearch] = useState('')
  const [orderSubmitted, setOrderSubmitted] = useState(null)
  const [session, setSession] = useState(null)
  const [sessionResolution, setSessionResolution] = useState('loading')
  const [sessionResolutionError, setSessionResolutionError] = useState('')
  const sessionUserIdRef = useRef(null)
  const [verifiedAdminUserId, setVerifiedAdminUserId] = useState(null)
  const [adminMembershipStatus, setAdminMembershipStatus] = useState('checking')
  const [adminMembershipError, setAdminMembershipError] = useState('')
  const [adminMembershipRetry, setAdminMembershipRetry] = useState(0)
  const [authNotice, setAuthNotice] = useState('')
  const [authCallbackState, setAuthCallbackState] = useState(() => (getAuthCallback() ? 'checking' : 'idle'))
  const t = useMemo(() => ({ ...copy[language], ...translations[language] }), [language])

  useEffect(() => {
    const routeTitle = {
      home: t.routeHome,
      shop: t.shop,
      cart: t.routeCart,
      checkout: t.routeCheckout,
      login: t.routeLogin,
      register: t.routeRegister,
      orders: t.routeOrders,
      addresses: t.routeAddresses,
      'request-product': t.routeRequestProduct,
      'my-product-requests': t.routeMyProductRequests,
      restaurant: t.restaurantBuyer,
      mart: t.smallMartBuyer,
      supplier: t.supplierPortal,
      admin: t.adminProcurement,
      pricing: t.commercialApproach,
      contact: t.helpContact,
      'supplier-registration': t.supplierRegistration,
      terms: t.termsTitle,
      privacy: t.privacyTitle,
      'refund-policy': t.refundTitle,
      'delivery-policy': t.deliveryTitle,
    }[route] || BRAND_NAME

    document.title = `${BRAND_NAME} | ${routeTitle}`
    document.documentElement.lang = language

    const publicRoutes = new Set([
      'home',
      'shop',
      'pricing',
      'contact',
      'supplier-registration',
    ])

    let canonical = document.querySelector('link[rel="canonical"]')

    if (publicRoutes.has(route)) {
      if (!canonical) {
        canonical = document.createElement('link')
        canonical.setAttribute('rel', 'canonical')
        document.head.appendChild(canonical)
      }

      const path = route === 'home' ? '/' : `/${route}`
      canonical.setAttribute('href', `https://navira.website${path}`)
    } else if (canonical) {
      canonical.remove()
    }
  }, [language, route, t])

  useEffect(() => {
    let active = true
    const { data: authState } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (active) {
        setSessionResolution('ready')
        setSessionResolutionError('')
        const nextUserId = nextSession?.user?.id || null
        if (!nextUserId || sessionUserIdRef.current !== nextUserId) {
          sessionUserIdRef.current = nextUserId
          setVerifiedAdminUserId(null)
          setAdminMembershipStatus(nextUserId ? 'checking' : 'signed-out')
          setAdminMembershipError('')
        }
        setSession(nextSession)
      }
    })

    void supabase.auth.getSession()
      .then(async ({ data, error }) => {
        if (!active) return
        if (error) {
          logSessionRestoreFailure(error, import.meta.env.DEV)
          console.error('Unable to restore Supabase session', error)
          setSessionResolution('error')
          setSessionResolutionError(error.message || '')
          return
        }
        const restoredUserId = data.session?.user?.id || null
        if (!restoredUserId || sessionUserIdRef.current !== restoredUserId) {
          sessionUserIdRef.current = restoredUserId
          setVerifiedAdminUserId(null)
          setAdminMembershipStatus(restoredUserId ? 'checking' : 'signed-out')
          setAdminMembershipError('')
        }
        setSession(data.session)
        setSessionResolution('ready')
      })
      .catch((error) => {
        if (active) {
          logSessionRestoreFailure(error, import.meta.env.DEV)
          console.error('Unable to restore Supabase session', error)
          setSessionResolution('error')
          setSessionResolutionError(error?.message || '')
        }
      })

    return () => {
      active = false
      authState.subscription.unsubscribe()
    }
  }, [])

  useEffect(() => {
    let active = true
    const userId = session?.user?.id

    if (!userId) {
      return () => {
        active = false
      }
    }

    const verifyAdminMembership = async () => {
      try {
        const { data: userData, error: userError } = await supabase.auth.getUser()
        if (userError) throw userError
        if (!userData.user || userData.user.id !== userId) {
          if (active) setAdminMembershipStatus('signed-out')
          return
        }

        const { data: membership, error: membershipError } = await supabase
          .from('admin_users')
          .select('user_id')
          .eq('user_id', userData.user.id)
          .maybeSingle()
        if (membershipError) throw membershipError

        if (active) {
          setVerifiedAdminUserId(membership ? userData.user.id : null)
          setAdminMembershipStatus(membership ? 'verified' : 'denied')
        }
      } catch (error) {
        console.error('Unable to verify administrator membership', error)
        if (active) {
          setAdminMembershipStatus('error')
          setAdminMembershipError(error?.message || '')
        }
      }
    }

    void verifyAdminMembership()
    return () => {
      active = false
    }
  }, [adminMembershipRetry, session?.user?.id])

  useEffect(() => {
    const callback = getAuthCallback()
    if (!callback) return undefined

    let active = true
    const clearCallbackUrl = () => {
      window.history.replaceState({}, document.title, `${window.location.pathname}${window.location.search}`)
    }

    void supabase.auth.getSession()
      .then(async ({ data, error }) => {
        if (!active) return
        clearCallbackUrl()
        if (error || callback.error || !data.session) {
          const detail = error?.message || callback.error
          setAuthCallbackState(detail || 'Email verification did not complete')
          return
        }
        const { error: signOutError } = await supabase.auth.signOut({ scope: 'local' })
        if (signOutError) {
          clearCallbackUrl()
          setAuthCallbackState(signOutError.message)
          return
        }
        setAuthCallbackState('verified')
        setAuthNotice(language === 'hi' ? 'Navira खाते का ईमेल सत्यापित हो गया है। अब लॉग इन करें।' : 'Your Navira account email was verified. You can now log in.')
        window.location.hash = 'login'
      })
      .catch((error) => {
        if (!active) return
        clearCallbackUrl()
        setAuthCallbackState(error?.message || 'Email verification could not be completed')
      })

    return () => {
      active = false
    }
  }, [language])

  const fetchProducts = useCallback(async () => {
    const requestId = ++productRequestId.current

    try {
      const data = await getProducts()
      if (requestId === productRequestId.current) {
        setProducts(data)
      }
    } catch (error) {
      console.error('Unable to load products', error)
      if (requestId === productRequestId.current) {
        setProducts([])
        setProductsError(error)
      }
    } finally {
      if (requestId === productRequestId.current) {
        setProductsLoading(false)
      }
    }
  }, [])

  const refreshProducts = useCallback(async () => {
    const requestId = ++productRequestId.current
    setProductsLoading(true)
    setProductsError(null)

    try {
      const data = await getProducts()
      if (requestId === productRequestId.current) {
        setProducts(data)
      }
      return data
    } catch (error) {
      console.error('Unable to refresh products before checkout', error)
      if (requestId === productRequestId.current) {
        setProductsError(error)
      }
      throw error
    } finally {
      if (requestId === productRequestId.current) {
        setProductsLoading(false)
      }
    }
  }, [])

  const loadProducts = () => {
    setProductsLoading(true)
    setProductsError(null)
    void fetchProducts()
  }

  useEffect(() => {
    const onHashChange = () => setRoute(getRoute())
    window.addEventListener('hashchange', onHashChange)
    window.addEventListener('popstate', onHashChange)
    return () => {
      window.removeEventListener('hashchange', onHashChange)
      window.removeEventListener('popstate', onHashChange)
    }
  }, [])

  useEffect(() => {
    let active = true
    void Promise.resolve().then(() => {
      if (active) {
        return fetchProducts()
      }
    })
    return () => {
      active = false
      productRequestId.current += 1
    }
  }, [fetchProducts])

  const changeLanguage = (next) => {
    setLanguage(next)
    localStorage.setItem('navira-language', next)
  }

  const catalogProducts = varietyDemoMode ? demoVarietyProducts : products
  const catalogProductsById = useMemo(
    () => new Map(catalogProducts.map((product) => [product.id, product])),
    [catalogProducts],
  )
  const cartItems = useMemo(() => Object.entries(cart).flatMap(([cartKey, cartItem]) => {
    const { productId, variantId } = parseCartLine(cartKey, cartItem)
    const product = catalogProductsById.get(productId)
    if (!product) return []
    const variant = variantId ? getProductVariants(product).find((candidate) => candidate.id === variantId) || null : null
    return [{ product, cartItem, cartKey, variantId, variant }]
  }), [cart, catalogProductsById])
  const missingCartIds = useMemo(
    () => Object.entries(cart)
      .filter(([cartKey, cartItem]) => !catalogProductsById.has(parseCartLine(cartKey, cartItem).productId))
      .map(([cartKey, cartItem]) => ({
        cartKey,
        cartItem,
        productId: parseCartLine(cartKey, cartItem).productId,
      })),
    [cart, catalogProductsById],
  )
  const itemCount = Object.values(cart).filter((item) => item?.quantity > 0).length
  const subtotal = cartItems.reduce((sum, { product, cartItem, variantId }) => {
    const purchaseUnit = getBuyerPurchaseUnits(product, variantId)
      .find((unit) => unit.id === cartItem.purchase_unit_id)
    return purchaseUnit && isBuyerProductVisible(product)
      ? sum + Number(purchaseUnit.price) * cartItem.quantity
      : sum
  }, 0)
  const deliveryCharge = null
  const handlingCharge = null
  const total = null

  const getSelectedVariantId = (product) => {
    const variants = getBuyerVisibleVariants(product)
    return variants.some((variant) => variant.id === selectedVariants[product.id])
      ? selectedVariants[product.id]
      : variants[0]?.id || ''
  }

  const getSelectedPurchaseUnitId = (product, variantId = null) => {
    const key = variantId ? `${product.id}:${variantId}` : product.id
    const cartLine = Object.entries(cart).find(([cartKey, cartItem]) => {
      const parsed = parseCartLine(cartKey, cartItem)
      return parsed.productId === product.id
        && parsed.variantId === variantId
        && (!selectedPurchaseUnits[key] || parsed.purchaseUnitId === selectedPurchaseUnits[key])
    })?.[1]

    const units = getBuyerPurchaseUnits(product, variantId)
    const selectedId = selectedPurchaseUnits[key] || cartLine?.purchase_unit_id
    return units.find((unit) => unit.id === selectedId)?.id || units[0]?.id || ''
  }

  const choosePurchaseUnit = (product, purchaseUnitId, variantId = null) => {
    const key = variantId ? `${product.id}:${variantId}` : product.id
    setSelectedPurchaseUnits((current) => ({ ...current, [key]: purchaseUnitId }))
    if (!variantId) {
      setCart((current) => current[product.id]
        ? { ...current, [product.id]: { ...current[product.id], purchase_unit_id: purchaseUnitId } }
        : current)
    }
    setOrderSubmitted(null)
  }

  const updateQuantity = (product, quantity, purchaseUnitId = getSelectedPurchaseUnitId(product), variantId = null) => {
    const nextQuantity = Number(quantity)
    const purchaseUnit = getBuyerPurchaseUnits(product, variantId).find((unit) => unit.id === purchaseUnitId)
    if (!Number.isFinite(nextQuantity) || nextQuantity < 0 || (nextQuantity !== 0 && (!purchaseUnit || !isValidPurchaseUnitQuantity(nextQuantity, purchaseUnit.unit_name)))) return
    if (nextQuantity > 0) {
      const key = variantId ? `${product.id}:${variantId}` : product.id
      setSelectedPurchaseUnits((selected) => ({ ...selected, [key]: purchaseUnitId }))
    }

    setCart((current) => {
      const cartKey = makeCartLineKey(product.id, variantId, purchaseUnitId)
      if (nextQuantity === 0) {
        const next = { ...current }
        delete next[cartKey]
        if (variantId) delete next[makeCartLineKey(product.id, variantId)]
        return next
      }
      return {
        ...current,
        [cartKey]: {
          product_id: product.id,
          variant_id: variantId || null,
          purchase_unit_id: purchaseUnitId,
          quantity: nextQuantity,
        },
      }
    })
    setOrderSubmitted(null)
  }


  const repeatPreviousOrder = async (selectedOrderId = null) => {
    if (!session?.user?.id || repeatOrderLock.current) return

    repeatOrderLock.current = true
    const buyerId = session.user.id
    setRepeatOrderStatus({ phase: 'loading', orderId: selectedOrderId, skipped: [] })
    try {
      let previousOrder
      if (selectedOrderId) {
        const selectedOrder = await getBuyerOrder(selectedOrderId)
        if (!selectedOrder || selectedOrder.order.id !== selectedOrderId) {
          setRepeatOrderStatus({ phase: 'empty', orderId: selectedOrderId, skipped: [] })
          return
        }
        previousOrder = { ...selectedOrder.order, items: selectedOrder.items }
      } else {
        previousOrder = await getMostRecentBuyerOrderWithItems()
      }
      if (!previousOrder) {
        setRepeatOrderStatus({ phase: 'empty', orderId: selectedOrderId, skipped: [] })
        return
      }
      if (!previousOrder.items?.length) {
        setRepeatOrderStatus({ phase: 'empty', orderId: selectedOrderId, skipped: [] })
        return
      }

      const currentProducts = await getProducts()
      if (sessionUserIdRef.current !== buyerId) {
        setRepeatOrderStatus({ phase: 'idle', orderId: null, skipped: [] })
        return
      }

      setProducts(currentProducts)
      setProductsError(null)
      const { cart: previousCart, skipped } = preparePreviousOrderCart(previousOrder, currentProducts)
      const addedCount = Object.keys(previousCart).length
      if (addedCount > 0) {
        clearCheckoutAttempt(window.sessionStorage, `navira-checkout:${buyerId}`)
      }
      setRepeatOrderStatus({ phase: 'complete', orderId: selectedOrderId, addedCount, skipped })

      if (addedCount > 0) {
        setSelectedPurchaseUnits((current) => ({
          ...current,
          ...Object.fromEntries(Object.entries(previousCart).map(([productId, item]) => [productId, item.purchase_unit_id])),
        }))
        setCart((currentCart) => ({ ...currentCart, ...previousCart }))
        navigate('cart')
      }
    } catch (repeatError) {
      console.error('Unable to repeat buyer order', repeatError)
      setRepeatOrderStatus({
        phase: 'error',
        orderId: selectedOrderId,
        detail: repeatError?.code === 'checkoutAttemptStorageCleanupFailed'
          ? t.checkoutAttemptStorageError
          : repeatError?.message || '',
        skipped: [],
      })
    } finally {
      repeatOrderLock.current = false
    }
  }

  const navigate = (nextRoute) => {
    const normalizedRoute = nextRoute || 'home'
    const pathname = normalizedRoute === 'home' ? '/' : `/${normalizedRoute}`
    window.history.pushState({}, '', pathname)
    setRoute(normalizedRoute)
  }

  const isVerifiedAdmin = Boolean(
    session?.user?.id
    && adminMembershipStatus === 'verified'
    && verifiedAdminUserId === session.user.id,
  )
  const membershipResolved = Boolean(
    session?.user?.id
    && (
      adminMembershipStatus === 'denied'
      || (adminMembershipStatus === 'verified' && verifiedAdminUserId === session.user.id)
    ),
  )
  const portalRoute = session && membershipResolved
    ? isVerifiedAdmin
      ? 'admin'
      : ['admin', 'register'].includes(route)
        ? 'shop'
        : route
    : route
  const showBuyerNavigation = portalRoute !== 'admin' && !['login', 'register'].includes(portalRoute)

  useEffect(() => {
      if (!session || sessionResolution !== 'ready' || !membershipResolved) return
      if (portalRoute !== route) {
        const pathname = portalRoute === 'home' ? '/' : `/${portalRoute}`
        window.history.replaceState({}, '', pathname)
      }
    }, [membershipResolved, portalRoute, route, session, sessionResolution])

  const signOut = async () => {
    const { error } = await supabase.auth.signOut()
    if (error) {
      console.error('Unable to sign out buyer', error)
      setAuthNotice(t.signOutError)
      return
    }
    setVerifiedAdminUserId(null)
    setAdminMembershipStatus('signed-out')
    setAdminMembershipError('')
    setAuthNotice(t.signedOut)
    navigate('login')
  }

  if (authCallbackState === 'checking') {
    return <section className="page-section"><div className="content-width narrow-content"><div className="empty-state"><h1>{t.verifyChecking}</h1><p className="notice-line">{t.verifyPleaseWait}</p></div></div></section>
  }

  if (authCallbackState !== 'idle' && authCallbackState !== 'verified') {
    return <section className="page-section"><div className="content-width narrow-content"><div className="empty-state"><h1>{t.verifyFailed}</h1><p className="auth-feedback error" role="alert">{authCallbackState}</p><button className="primary-button" type="button" onClick={() => navigate('login')}>{t.goToLogin}</button></div></div></section>
  }

  if (sessionResolution === 'loading') {
    return <section className="page-section"><div className="content-width narrow-content"><div className="empty-state"><h1>{t.sessionChecking}</h1></div></div></section>
  }

  if (sessionResolution === 'error') {
    return <section className="page-section"><div className="content-width narrow-content"><div className="empty-state"><h1>{t.sessionCheckFailed}</h1><p className="auth-feedback error" role="alert">{sessionResolutionError}</p><button className="secondary-button" type="button" onClick={() => window.location.reload()}>{t.retry}</button></div></div></section>
  }

  if (session && !membershipResolved && adminMembershipStatus !== 'error') {
    return <section className="page-section"><div className="content-width narrow-content"><div className="empty-state"><h1>{t.adminCheckingAccess}</h1></div></div></section>
  }

  if (session && adminMembershipStatus === 'error') {
    return <section className="page-section"><div className="content-width narrow-content"><div className="empty-state"><h1>{t.adminMembershipCheckFailed}</h1><p className="auth-feedback error" role="alert">{adminMembershipError}</p><button className="secondary-button" type="button" onClick={() => { setAdminMembershipStatus('checking'); setAdminMembershipRetry((current) => current + 1) }}>{t.retry}</button></div></div></section>
  }

  return (
    <div className={`site-frame${portalRoute === 'admin' ? ' admin-site-frame' : ''}${showBuyerNavigation ? ' has-bottom-navigation' : ''}`}>
      {portalRoute !== 'admin' && <Header language={language} changeLanguage={changeLanguage} route={portalRoute} t={t} session={session} signOut={signOut} search={search} setSearch={setSearch} navigate={navigate} />}
      <main>
        {portalRoute === 'home' && <Home t={t} language={language} products={catalogProducts} productsLoading={productsLoading && !varietyDemoMode} productsError={productsError} retryProducts={loadProducts} navigate={navigate} repeatPreviousOrder={repeatPreviousOrder} repeatOrderStatus={repeatOrderStatus} session={session} category={category} setCategory={setCategory} search={search} cart={cart} updateQuantity={updateQuantity} getSelectedPurchaseUnitId={getSelectedPurchaseUnitId} getSelectedVariantId={getSelectedVariantId} choosePurchaseUnit={choosePurchaseUnit} chooseVariant={(product, variantId) => setSelectedVariants((current) => ({ ...current, [product.id]: variantId }))} varietyDemoMode={varietyDemoMode} />}
      {portalRoute === 'shop' && <Shop t={t} language={language} products={catalogProducts} productsLoading={productsLoading && !varietyDemoMode} productsError={varietyDemoMode ? null : productsError} retryProducts={loadProducts} category={category} setCategory={setCategory} search={search} setSearch={setSearch} cart={cart} updateQuantity={updateQuantity} getSelectedPurchaseUnitId={getSelectedPurchaseUnitId} getSelectedVariantId={getSelectedVariantId} choosePurchaseUnit={choosePurchaseUnit} chooseVariant={(product, variantId) => setSelectedVariants((current) => ({ ...current, [product.id]: variantId }))} />}
      {portalRoute === 'cart' && <Cart t={t} language={language} cartItems={cartItems} missingCartIds={missingCartIds} updateQuantity={updateQuantity} subtotal={subtotal} deliveryCharge={deliveryCharge} handlingCharge={handlingCharge} total={total} navigate={navigate} repeatOrderStatus={repeatOrderStatus} varietyDemoMode={varietyDemoMode} />}
      {portalRoute === 'checkout' && <Checkout t={t} language={language} session={session} cartItems={cartItems} missingCartIds={missingCartIds} cart={cart} updateQuantity={updateQuantity} subtotal={subtotal} deliveryCharge={deliveryCharge} handlingCharge={handlingCharge} total={total} orderSubmitted={orderSubmitted} setOrderSubmitted={setOrderSubmitted} setCart={setCart} refreshProducts={refreshProducts} navigate={navigate} varietyDemoMode={varietyDemoMode} />}
        {portalRoute === 'addresses' && <AddressBook t={t} session={session} navigate={navigate} />}
        {['request-product', 'my-product-requests'].includes(portalRoute) && <ProductRequestsHub route={portalRoute} t={t} language={language} session={session} navigate={navigate} />}
        {portalRoute === 'orders' && <Orders t={t} language={language} session={session} navigate={navigate} repeatPreviousOrder={repeatPreviousOrder} repeatOrderStatus={repeatOrderStatus} />}
        {portalRoute.startsWith('order-detail') && <OrderDetail t={t} language={language} session={session} orderId={getOrderDetailId(portalRoute)} navigate={navigate} />}
        {portalRoute === 'restaurant' && <ProfessionalView role="restaurant" t={t} language={language} />}
        {portalRoute === 'mart' && <ProfessionalView role="mart" t={t} language={language} />}
        {portalRoute === 'supplier' && <SupplierView t={t} language={language} />}
        {portalRoute === 'admin' && <AdminView t={t} language={language} session={session} verifiedAdminUserId={verifiedAdminUserId} adminMembershipStatus={adminMembershipStatus} adminMembershipError={adminMembershipError} navigate={navigate} onSignOut={signOut} />}
        {portalRoute === 'pricing' && <PricingView t={t} />}
        {portalRoute === 'contact' && <HelpContactPage language={language} />}
        {portalRoute === 'supplier-registration' && <SupplierRegistrationPage language={language} />}
        {portalRoute === 'login' && <AuthPage key={`${portalRoute}-${Boolean(session)}`} initialMode="login" t={t} session={session} notice={authNotice} navigate={navigate} signOut={signOut} onAuthenticated={() => navigate('shop')} />}
        {portalRoute === 'register' && <AuthPage key={`${portalRoute}-${Boolean(session)}`} initialMode="register" t={t} session={session} notice={authNotice} navigate={navigate} signOut={signOut} />}
        {portalRoute === 'terms' && <TermsPage language={language} />}
        {portalRoute === 'privacy' && <PrivacyPage language={language} />}
        {portalRoute === 'refund-policy' && <RefundPage language={language} />}
        {portalRoute === 'delivery-policy' && <DeliveryPage language={language} />}
      </main>
      {portalRoute !== 'admin' && <Footer t={t} navigate={navigate} />}
      {showBuyerNavigation && <BuyerBottomNavigation route={portalRoute} t={t} itemCount={itemCount} subtotal={subtotal} />}
    </div>
  )
}

function Header({ language, changeLanguage, route, t, session, signOut, search, setSearch, navigate }) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [notifications, setNotifications] = useState([])
  const [notificationDataOwnerId, setNotificationDataOwnerId] = useState(null)
  const [unreadNotificationCount, setUnreadNotificationCount] = useState(0)
  const [notificationCountOwnerId, setNotificationCountOwnerId] = useState(null)
  const [notificationsLoading, setNotificationsLoading] = useState(false)
  const [notificationsError, setNotificationsError] = useState('')
  const [notificationsErrorOwnerId, setNotificationsErrorOwnerId] = useState(null)
  const [notificationsNotice, setNotificationsNotice] = useState('')
  const [notificationsNoticeOwnerId, setNotificationsNoticeOwnerId] = useState(null)
  const [notificationActionId, setNotificationActionId] = useState('')
  const [markingAllNotifications, setMarkingAllNotifications] = useState(false)
  const menuRef = useRef(null)
  const menuButtonRef = useRef(null)
  const notificationsRef = useRef(null)
  const notificationsButtonRef = useRef(null)
  const notificationUserId = session?.user?.id

  const loadNotifications = useCallback(async () => {
    if (!notificationUserId) return
    try {
      const [rows, unreadCount] = await Promise.all([
        getMyNotifications(),
        getMyUnreadNotificationCount(),
      ])
      setNotifications(rows)
      setNotificationDataOwnerId(notificationUserId)
      setUnreadNotificationCount(unreadCount)
      setNotificationCountOwnerId(notificationUserId)
    } catch (error) {
      console.error('Unable to load buyer notifications', error)
      setNotificationsError(`${t.notificationsLoadError} ${error?.message || ''}`.trim())
      setNotificationsErrorOwnerId(notificationUserId)
    } finally {
      setNotificationsLoading(false)
    }
  }, [notificationUserId, t.notificationsLoadError])

  useEffect(() => {
    if (!notificationsOpen || !notificationUserId) return undefined
    let active = true
    Promise.all([getMyNotifications(), getMyUnreadNotificationCount()])
      .then(([rows, unreadCount]) => {
        if (!active) return
        setNotifications(rows)
        setNotificationDataOwnerId(notificationUserId)
        setUnreadNotificationCount(unreadCount)
        setNotificationCountOwnerId(notificationUserId)
      })
      .catch((error) => {
        console.error('Unable to load buyer notifications', error)
        if (active) {
          setNotificationsError(`${t.notificationsLoadError} ${error?.message || ''}`.trim())
          setNotificationsErrorOwnerId(notificationUserId)
        }
      })
      .finally(() => {
        if (active) setNotificationsLoading(false)
      })

    return () => { active = false }
  }, [notificationUserId, notificationsOpen, t.notificationsLoadError])

  useEffect(() => {
    let active = true

    if (!notificationUserId) return () => { active = false }

    void getMyUnreadNotificationCount()
      .then((count) => {
        if (active) {
          setUnreadNotificationCount(count)
          setNotificationCountOwnerId(notificationUserId)
        }
      })
      .catch((error) => {
        console.error('Unable to load buyer unread notification count', error)
        if (active) {
          setNotificationsError(`${t.notificationsLoadError} ${error?.message || ''}`.trim())
          setNotificationsErrorOwnerId(notificationUserId)
        }
      })

    return () => { active = false }
  }, [notificationUserId, t.notificationsLoadError])

  const markNotificationRead = async (notificationId) => {
    if (notificationActionId) return
    setNotificationActionId(notificationId)
    setNotificationsError('')
    setNotificationsErrorOwnerId(null)
    setNotificationsNotice('')
    try {
      const changed = await markMyNotificationRead(notificationId)
      if (changed) {
        setNotifications((current) => current.map((notification) => (
          notification.id === notificationId && !notification.read_at
            ? { ...notification, read_at: new Date().toISOString() }
            : notification
        )))
        setUnreadNotificationCount((current) => Math.max(0, current - 1))
        setNotificationsNotice(t.notificationsMarkedRead)
        setNotificationsNoticeOwnerId(notificationUserId)
      } else {
        await loadNotifications()
      }
    } catch (error) {
      console.error('Unable to mark buyer notification as read', error)
      setNotificationsError(`${t.notificationsReadError} ${error?.message || ''}`.trim())
      setNotificationsErrorOwnerId(notificationUserId)
    } finally {
      setNotificationActionId('')
    }
  }

  const markAllNotificationsRead = async () => {
    if (
      markingAllNotifications
      || notificationCountOwnerId !== notificationUserId
      || unreadNotificationCount === 0
    ) return
    setMarkingAllNotifications(true)
    setNotificationsError('')
    setNotificationsErrorOwnerId(null)
    setNotificationsNotice('')
    try {
      await markAllMyNotificationsRead()
      const readAt = new Date().toISOString()
      setNotifications((current) => current.map((notification) => (
        notification.read_at ? notification : { ...notification, read_at: readAt }
      )))
      setUnreadNotificationCount(0)
      setNotificationsNotice(t.notificationsMarkedAllRead)
      setNotificationsNoticeOwnerId(notificationUserId)
    } catch (error) {
      console.error('Unable to mark all buyer notifications as read', error)
      setNotificationsError(`${t.notificationsReadError} ${error?.message || ''}`.trim())
      setNotificationsErrorOwnerId(notificationUserId)
    } finally {
      setMarkingAllNotifications(false)
    }
  }

  const openNotificationContext = (notification) => {
    setNotificationsOpen(false)
    if (notification.notification_type === 'order_status_changed' && notification.related_order_id) {
      navigate(`order-detail/${notification.related_order_id}`)
    } else if (notification.notification_type === 'product_request_updated') {
      navigate('my-product-requests')
    }
  }

  const notificationStatusLabel = (notification) => (
    notification.notification_type === 'product_request_updated'
      ? getProductRequestStatusLabel(notification.payload?.status, t)
      : translateOrderValue(notification.payload?.status, t, 'status')
  )
  const activeNotificationsError = notificationsErrorOwnerId === notificationUserId
    ? notificationsError
    : ''
  const activeNotificationList = notificationDataOwnerId === notificationUserId
    ? notifications
    : []
  const showingNotificationsLoading = notificationsLoading
    || Boolean(notificationUserId && !activeNotificationsError && notificationDataOwnerId !== notificationUserId)

  useEffect(() => {
    if (!menuOpen && !notificationsOpen) return undefined

    const handlePointerDown = (event) => {
      if (menuOpen && !menuRef.current?.contains(event.target) && !menuButtonRef.current?.contains(event.target)) {
        setMenuOpen(false)
      }
      if (notificationsOpen && !notificationsRef.current?.contains(event.target)) {
        setNotificationsOpen(false)
      }
    }
    const handleKeyDown = (event) => {
      if (event.key !== 'Escape') return
      if (notificationsOpen) {
        setNotificationsOpen(false)
        notificationsButtonRef.current?.focus()
        return
      }
      setMenuOpen(false)
      menuButtonRef.current?.focus()
    }

    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [menuOpen, notificationsOpen])

  const closeMenu = () => {
    setMenuOpen(false)
    menuButtonRef.current?.focus()
  }
  const toggleMenu = () => {
    if (!menuOpen) setNotificationsOpen(false)
    setMenuOpen(!menuOpen)
  }
  const toggleNotifications = () => {
    if (!notificationsOpen) {
      setMenuOpen(false)
      setNotificationsLoading(Boolean(notificationUserId))
      setNotificationsError('')
      setNotificationsErrorOwnerId(null)
      setNotificationsNotice('')
      setNotificationsNoticeOwnerId(null)
    }
    setNotificationsOpen(!notificationsOpen)
  }
  const submitSearch = (event) => {
    event.preventDefault()
    navigate('shop')
  }
  return (
    <header className="site-header">
      <div className="header-inner">
        <div className="header-top-row">
          <a className="wordmark" href="#home" aria-label={`${BRAND_NAME} home`}>
            <span className="wordmark-mark" aria-hidden="true"><span /></span>
            <span className="wordmark-copy"><strong>{BRAND_NAME}</strong><small>{t.routeHome}</small></span>
          </a>
          <div className="notification-anchor" ref={notificationsRef}>
            <button
              ref={notificationsButtonRef}
              className="notification-mark"
              type="button"
              aria-label={t.notificationsTitle}
              aria-expanded={notificationsOpen}
              aria-controls="header-notifications-panel"
              onClick={toggleNotifications}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></svg>
              {notificationUserId === notificationCountOwnerId && unreadNotificationCount > 0 && (
                <span className="notification-count" aria-label={t.notificationsUnreadCount.replace('{count}', String(unreadNotificationCount))}>
                  {unreadNotificationCount > 99 ? '99+' : unreadNotificationCount}
                </span>
              )}
            </button>
            <section
              className="notification-panel"
              id="header-notifications-panel"
              aria-labelledby="header-notifications-title"
              hidden={!notificationsOpen}
            >
              <h2 id="header-notifications-title">{t.notificationsTitle}</h2>
              {notificationUserId === notificationCountOwnerId && unreadNotificationCount > 0 && (
                <button
                  className="text-button notification-mark-all"
                  type="button"
                  onClick={markAllNotificationsRead}
                  disabled={markingAllNotifications || notificationsLoading}
                >
                  {markingAllNotifications ? t.notificationsMarkingAllRead : t.notificationsMarkAllRead}
                </button>
              )}
              {!notificationUserId ? (
                <div className="notification-empty-state" role="status">
                  <strong>{t.notificationsSignIn}</strong>
                </div>
              ) : showingNotificationsLoading ? (
                <p className="notification-state" role="status">{t.notificationsLoading}</p>
              ) : activeNotificationsError ? (
                <div className="notification-state">
                  <p className="auth-feedback error" role="alert">{activeNotificationsError}</p>
                  <button className="secondary-button" type="button" onClick={() => {
                    setNotificationsLoading(true)
                    setNotificationsError('')
                    setNotificationsErrorOwnerId(null)
                    void loadNotifications()
                  }}>
                    {t.notificationsRetry}
                  </button>
                </div>
              ) : activeNotificationList.length === 0 ? (
                <div className="notification-empty-state" role="status">
                  <strong>{t.notificationsAllCaughtUp}</strong>
                  <p>{t.notificationsEmpty}</p>
                </div>
              ) : (
                <div className="notification-list">
                  {activeNotificationList.map((notification) => {
                    const date = new Date(notification.created_at)
                    const validDate = !Number.isNaN(date.getTime())
                    const title = notification.notification_type === 'order_status_changed'
                      ? t.notificationOrderStatus
                      : t.notificationProductRequest
                    const contextLabel = notification.notification_type === 'order_status_changed'
                      ? t.notificationViewOrder
                      : t.notificationViewProductRequests
                    return (
                      <article className={`notification-item${notification.read_at ? ' read' : ' unread'}`} key={notification.id}>
                        <button className="notification-item-content" type="button" onClick={() => openNotificationContext(notification)}>
                          <strong>{title}</strong>
                          <span>{t.notificationStatus.replace('{status}', notificationStatusLabel(notification))}</span>
                          {notification.payload?.buyer_message && <span>{notification.payload.buyer_message}</span>}
                          {validDate && (
                            <time dateTime={date.toISOString()}>
                              {new Intl.DateTimeFormat(language === 'hi' ? 'hi-IN' : 'en-IN', {
                                dateStyle: 'medium',
                                timeStyle: 'short',
                              }).format(date)}
                            </time>
                          )}
                          <span className="notification-context-label">{contextLabel}</span>
                        </button>
                        {!notification.read_at && (
                          <button
                            className="text-button notification-mark-read"
                            type="button"
                            onClick={() => void markNotificationRead(notification.id)}
                            disabled={Boolean(notificationActionId) || markingAllNotifications}
                          >
                            {notificationActionId === notification.id ? t.notificationsMarkingRead : t.notificationsMarkRead}
                          </button>
                        )}
                      </article>
                    )
                  })}
                </div>
              )}
              {notificationUserId === notificationsNoticeOwnerId && notificationsNotice && (
                <p className="notification-feedback" role="status">{notificationsNotice}</p>
              )}
            </section>
          </div>
          <button
            ref={menuButtonRef}
            className="account-menu-toggle"
            type="button"
            aria-label={menuOpen ? t.closeMenu : t.openMenu}
            aria-expanded={menuOpen}
            aria-controls="buyer-navigation-menu"
            onClick={toggleMenu}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21v-1a8 8 0 0 1 16 0v1" /></svg>
          </button>
        </div>
        <form className="header-search" onSubmit={submitSearch} role="search">
          <span className="search-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="10.8" cy="10.8" r="7.1" /><path d="m16 16 5 5" /></svg></span>
          <input
            aria-label={language === 'hi' ? 'सामान खोजें' : 'Search produce'}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={language === 'hi' ? 'सब्ज़ी, फल खोजें...' : 'Search vegetables, fruits...'}
          />
          <span className="microphone-mark" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="12" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 18v3m-4 0h8" /></svg></span>
        </form>
        <nav
          ref={menuRef}
          className="header-menu"
          id="buyer-navigation-menu"
          aria-label={t.buyerNavigation}
          hidden={!menuOpen}
        >
          <div className="language-switch" aria-label={language === 'hi' ? 'भाषा चुनें' : 'Language selection'}>
            <span className="header-tool-label">{t.languageLabel}</span>
            <button type="button" className={language === 'hi' ? 'current' : ''} aria-pressed={language === 'hi'} onClick={() => changeLanguage('hi')}>हिंदी</button>
            <button type="button" className={language === 'en' ? 'current' : ''} aria-pressed={language === 'en'} onClick={() => changeLanguage('en')}>English</button>
          </div>
          {session ? (
            <>
              <a className={`header-menu-link${route === 'orders' ? ' current' : ''}`} href="#orders" onClick={closeMenu}>{t.routeOrders}</a>
              <a className={`header-menu-link${route === 'addresses' ? ' current' : ''}`} href="#addresses" onClick={closeMenu}>{t.routeAddresses}</a>
              <a className={`header-menu-link${['request-product', 'my-product-requests'].includes(route) ? ' current' : ''}`} href="#request-product" onClick={closeMenu}>{t.routeRequestProduct}</a>
              <button className="logout-button" type="button" onClick={() => { closeMenu(); signOut() }}>{t.logOut}</button>
            </>
          ) : (
            <a className="header-menu-link" href="#login" onClick={closeMenu}>{t.login}</a>
          )}
        </nav>
      </div>
    </header>
  )
}

function Home({ t, language, products, productsLoading, productsError, retryProducts, navigate, repeatPreviousOrder, repeatOrderStatus, session, category, setCategory, search, cart, updateQuantity, getSelectedPurchaseUnitId, getSelectedVariantId, choosePurchaseUnit, chooseVariant, varietyDemoMode }) {
  const categories = [
    { value: 'सब देखें', key: 'categoryAll', icon: true },
    { value: 'सब्ज़ियाँ', key: 'categoryVegetables', image: '/images/vegetable.jpeg' },
    { value: 'फल', key: 'categoryFruits', image: '/images/fruits.jpeg' },
    { value: 'हरी सब्ज़ियाँ', key: 'categoryLeafy', image: '/images/leafy-greens-cutout.png' },
    { value: 'आलू और प्याज़', key: 'categoryPotatoOnion', image: '/images/potato%20onion.jpeg' },
    { value: 'मौसमी', key: 'categorySeasonal', image: '/images/seosonal.jpeg' },
  ]
  const openCategory = (value) => {
    setCategory(value)
    navigate('shop')
  }
  const visibleProducts = products.filter((product) =>
    isBuyerProductVisible(product)
    && matchesCategory(product.category, category, product)
    && `${product.name_hi || ''} ${product.name_en || ''}`.toLowerCase().includes(search.toLowerCase()),
  )
  const displayName = typeof session?.user?.user_metadata?.full_name === 'string'
    ? session.user.user_metadata.full_name.trim().split(/\s+/)[0]
    : ''
  return <>
    {session ? (
      <section className="home-welcome">
        <div className="content-width">
          <h1>{displayName ? t.homeGreeting.replace('{name}', displayName) : t.homeGreetingGuest}</h1>
          <article className="repeat-order-card">
            <div>
              <h2>{t.repeat}</h2>
              <p>{t.repeatLastOrderDescription}</p>
            </div>
            {session && <button className="home-repeat-action" type="button" onClick={repeatPreviousOrder} disabled={repeatOrderStatus.phase === 'loading'}>
              {repeatOrderStatus.phase === 'loading' ? t.repeatOrderLoading : repeatOrderStatus.phase === 'error' ? t.retry : t.repeat}
            </button>}
            <RepeatOrderFeedback t={t} result={repeatOrderStatus} />
          </article>
        </div>
      </section>
    ) : (
      <section className="home-hero">
        <div className="content-width hero-layout">
          <div className="hero-copy">
            <h1>{language === 'hi' ? 'हर दिन ताज़ा सामान, आपके कारोबार के लिए।' : <>Fresh produce<br />for your business,<br />every day.</>}</h1>
            <p className="hero-subtitle">{t.heroSubtitle}</p>
            <button className="primary-button" type="button" onClick={() => navigate('shop')}>
              {t.shopNow}<span aria-hidden="true"> →</span>
            </button>
          </div>
          <img className="hero-produce-image" src="/images/hero-produce-cutout.png" alt={language === 'hi' ? 'ताज़ी सब्ज़ियों और फलों से भरी लकड़ी की पेटी' : 'A wooden crate filled with fresh vegetables and fruit'} />
        </div>
      </section>
    )}
    {import.meta.env.DEV && varietyDemoMode && <div className="content-width"><p className="demo-mode-banner" role="status">{t.varietyDemoWarning}</p></div>}
    <section className="category-section" id="categories" aria-label={t.categories}>
      <div className="content-width">
        <div className="category-scroll">
          {categories.map((item) => {
            return <button
              className={`home-category${category === item.value ? ' selected' : ''}`}
              type="button"
              key={item.value}
              onClick={() => openCategory(item.value)}
            >
              {item.icon ? (
                <span className="home-category-icon" aria-hidden="true">
                  <svg viewBox="0 0 64 64" focusable="false">
                    <rect x="13" y="13" width="16" height="16" rx="4" />
                    <rect x="35" y="13" width="16" height="16" rx="4" />
                    <rect x="13" y="35" width="16" height="16" rx="4" />
                    <rect x="35" y="35" width="16" height="16" rx="4" />
                  </svg>
                </span>
              ) : (
                <img className={`home-category-image${item.key === 'categoryLeafy' ? ' home-category-image-leafy' : ''}`} src={item.image} alt="" />
              )}
              <span>{t[item.key]}</span>
            </button>
          })}
        </div>
      </div>
    </section>
    <section className="section-block catalogue-section">
      <div className="content-width">
        <div className="section-heading">
          <h2>{t.popularItems}</h2>
          <button className="text-button" type="button" onClick={() => openCategory('सब देखें')}>
            {t.seeAll}<span aria-hidden="true"> ›</span>
          </button>
        </div>
        {productsLoading ? <p className="catalogue-state">{t.loadingProducts}</p>
          : productsError ? <div className="catalogue-state"><p>{getProductsErrorMessage(productsError, language)}</p><button className="secondary-button" type="button" onClick={retryProducts}>{t.retry}</button></div>
            : !visibleProducts.length ? <p className="catalogue-state">{products.length ? t.noMatchingProducts : t.noProducts}</p>
              : <div className="home-product-list">{visibleProducts.slice(0, 8).map((product) => (
                <HomeProductCard key={product.id} product={product} language={language} t={t} cart={cart} selectedUnitId={getSelectedPurchaseUnitId(product)} selectedVariantId={getSelectedVariantId(product)} choosePurchaseUnit={choosePurchaseUnit} chooseVariant={chooseVariant} updateQuantity={updateQuantity} />
              ))}</div>}
      </div>
    </section>
  </>
}

function HomeProductCard({ product, language, t, cart, selectedUnitId, selectedVariantId, choosePurchaseUnit, chooseVariant, updateQuantity }) {
  const name = getProductName(product, language)
  return <article className="home-product-card">
    <ProductImage product={product} imageClassName="home-product-image" placeholderClassName="home-product-image" language={language} />
    <div className="home-product-details">
      <div className="home-product-title"><h3>{name}</h3><span className="minimum-order">{t.minimumNotSpecified}</span></div>
      <p className="home-product-meta">{t.productDetailsNotListed}</p>
      <ProductAvailability product={product} selectedVariantId={selectedVariantId} t={t} />
      <ProductPurchaseOptions product={product} language={language} t={t} cart={cart} selectedUnitId={selectedUnitId} selectedVariantId={selectedVariantId} choosePurchaseUnit={choosePurchaseUnit} chooseVariant={chooseVariant} updateQuantity={updateQuantity} />
    </div>
  </article>
}

function BuyerBottomNavigation({ route, t, itemCount, subtotal }) {
  const destinations = [
    ['home', 'bottomHome', <><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" /></>],
    ['shop', 'bottomCategories', <><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></>],
    ['orders', 'bottomOrders', <><path d="M6 3h12a2 2 0 0 1 2 2v16l-8-4-8 4V5a2 2 0 0 1 2-2Z" /><path d="M9 8h6M9 12h6" /></>],
  ]
  const cartLabel = (itemCount === 1 ? t.cartPillSingle : t.cartPillItems)
    .replace('{count}', String(itemCount))
    .replace('{amount}', formatPrice(subtotal))
  return <nav className="buyer-bottom-navigation" aria-label={t.buyerNavigation}>
    <div className="bottom-navigation-links">{destinations.map(([destination, label, icon]) => (
      <a className={`bottom-navigation-link${route === destination ? ' active' : ''}`} href={`#${destination}`} key={destination} aria-current={route === destination ? 'page' : undefined}>
        <svg className="bottom-nav-icon" viewBox="0 0 24 24" aria-hidden="true">{icon}</svg>
        <span>{t[label]}</span>
      </a>
    ))}</div>
    {itemCount > 0 && <a className="bottom-cart-button" href="#cart" aria-label={cartLabel}>
      <svg className="bottom-cart-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4h2l2.2 10.2a2 2 0 0 0 2 1.6h8.5a2 2 0 0 0 1.9-1.4L21 8H6" /><circle cx="10" cy="20" r="1.2" /><circle cx="18" cy="20" r="1.2" /></svg>
      <span>{cartLabel}</span>
    </a>}
  </nav>
}

function Shop({ t, language, products, productsLoading, productsError, retryProducts, category, setCategory, search, setSearch, cart, updateQuantity, getSelectedPurchaseUnitId, getSelectedVariantId, choosePurchaseUnit, chooseVariant }) {
  const categories = [
    ['सब देखें', 'categoryAll'],
    ['सब्ज़ियाँ', 'categoryVegetables'],
    ['फल', 'categoryFruits'],
    ['हरी सब्ज़ियाँ', 'categoryLeafy'],
    ['आलू और प्याज़', 'categoryPotatoOnion'],
    ['कंद-मूल', 'categoryRootsTubers'],
    ['विदेशी', 'categoryExotics'],
    ['मौसमी', 'categorySeasonal'],
  ]
  const filteredProducts = products.filter((product) => isBuyerProductVisible(product) && matchesCategory(product.category, category, product) && `${product.name_hi || ''} ${product.name_en || ''}`.toLowerCase().includes(search.toLowerCase()))
  return <section className="page-section shop-page"><div className="content-width">
    <div className="shop-heading-row"><h1>{t.todayFreshProduce}</h1><a className="shop-cart-link" href="#cart">{t.cart} ({Object.keys(cart).length})</a></div>
    <nav className="shop-category-bar" aria-label={t.categories}>
      <div className="shop-category-scroll">{categories.map(([value, labelKey]) => <button type="button" key={value} className={category === value ? 'selected' : ''} aria-pressed={category === value} onClick={() => setCategory(value)}>{t[labelKey]}</button>)}</div>
    </nav>
    {productsLoading ? <div className="shop-loading-list" role="status" aria-label={t.loadingProducts}>
      {Array.from({ length: 4 }, (_, index) => <div className="shop-loading-card" key={index}><Skeleton variant="image" /><div className="shop-loading-copy"><Skeleton variant="title" /><Skeleton variant="text" /><Skeleton variant="text" /></div></div>)}
    </div> : productsError ? <div className="catalogue-state"><p>{getProductsErrorMessage(productsError, language)}</p><button className="secondary-button" type="button" onClick={retryProducts}>{t.retry}</button></div> : !filteredProducts.length ? <UIEmptyState
      className="shop-empty-state"
      icon={<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 9h16l-1.5 11h-13L4 9Z" /><path d="M8 9l4-6 4 6" /><path d="M9 13h6" /></svg>}
      title={products.length ? t.noMatchingProducts : t.noProducts}
      action={<button className="secondary-button" type="button" onClick={products.length ? () => { setSearch(''); setCategory(categories[0][0]) } : retryProducts}>{products.length ? t.clearShopFilters : t.retry}</button>}
    /> : <div className="shop-list">{filteredProducts.map((product) => <ProductRow key={product.id} product={product} cart={cart} selectedUnitId={getSelectedPurchaseUnitId(product)} selectedVariantId={getSelectedVariantId(product)} choosePurchaseUnit={choosePurchaseUnit} chooseVariant={chooseVariant} updateQuantity={updateQuantity} t={t} language={language} />)}</div>}
  </div></section>
}

function ProductRow({ product, cart, selectedUnitId, selectedVariantId, choosePurchaseUnit, chooseVariant, updateQuantity, t, language }) {
  const name = getProductName(product, language)
  return <article className="product-row"><ProductImage product={product} imageClassName="shop-product-image" placeholderClassName="shop-product-image" language={language} /><div className="product-info"><div className="product-title"><div><h2>{name}</h2></div><ProductAvailability product={product} selectedVariantId={selectedVariantId} t={t} /></div><ProductPurchaseOptions product={product} language={language} t={t} cart={cart} selectedUnitId={selectedUnitId} selectedVariantId={selectedVariantId} choosePurchaseUnit={choosePurchaseUnit} chooseVariant={chooseVariant} updateQuantity={updateQuantity} shopMode /></div></article>
}

function ProductAvailability({ product, selectedVariantId, t }) {
  const variants = getBuyerVisibleVariants(product)
  const variant = variants.find((candidate) => candidate.id === selectedVariantId) || variants[0] || null
  const available = getBuyerPurchaseUnits(product, variant?.id || null).length > 0
  return <span className={`availability${available ? '' : ' unavailable'}`}><span className="availability-dot" aria-hidden="true" />{available ? t.availableToday : t.outOfStock}</span>
}

function ProductPurchaseOptions({ product, language, t, cart, selectedUnitId, selectedVariantId, choosePurchaseUnit, chooseVariant, updateQuantity, shopMode = false }) {
  const variants = getBuyerVisibleVariants(product)
  const variant = variants.find((candidate) => candidate.id === selectedVariantId) || variants[0] || null
  const variantId = variant?.id || null
  const purchaseUnits = getBuyerPurchaseUnits(product, variantId)
  const selectedUnit = purchaseUnits.find((unit) => unit.id === selectedUnitId) || purchaseUnits[0]
  const cartItem = selectedUnit && Object.entries(cart).find(([cartKey, item]) => {
    const parsed = parseCartLine(cartKey, item)
    return parsed.productId === product.id
      && parsed.variantId === variantId
      && item.purchase_unit_id === selectedUnit.id
  })?.[1]
  const quantity = cartItem?.quantity || 0

  if (!purchaseUnits.length || !selectedUnit) return null

  return <div className="product-purchase-options">
    {variants.length > 1 && <div className="variety-selection">
      <span className="variety-selection-label">{t.selectVariety}</span>
      <div className="variety-card-grid" role="group" aria-label={t.selectVariety}>
        {variants.map((item) => {
          const itemUnits = getBuyerPurchaseUnits(product, item.id)
          const unit = itemUnits.find((candidate) => String(candidate.unit_name).trim().toLowerCase() === String(selectedUnit.unit_name).trim().toLowerCase()) || itemUnits[0]
          const isSelected = item.id === variantId
          return <button
            className={`variety-card${isSelected ? ' selected' : ''}`}
            type="button"
            key={item.id}
            aria-pressed={isSelected}
            onClick={() => chooseVariant(product, item.id)}
          >
            <strong className="variety-card-name">{getProductName(item, language)}</strong>
            {unit && <span className="variety-card-price">{formatPrice(unit.price, language)} / {getProductUnit(unit.unit_name, language, t)}</span>}
          </button>
        })}
      </div>
    </div>}
    <PurchaseUnitOptions product={product} language={language} t={t} selectedUnitId={selectedUnit.id} variantId={variantId} choosePurchaseUnit={choosePurchaseUnit} showPrices={variants.length <= 1} />
    <div className="product-actions">
      <QuantityControl key={`${variantId || 'simple'}:${selectedUnit.id}`} product={product} purchaseUnit={selectedUnit} quantity={quantity} updateQuantity={updateQuantity} variantId={variantId} t={t} language={language} showQuickAdd={shopMode} />
      {quantity > 0 && <strong className="line-total">{t.lineTotal
        .replace('{quantity}', formatProductRequestQuantity(quantity, language))
        .replace('{unit}', getProductUnit(selectedUnit.unit_name, language, t))
        .replace('{total}', formatPrice(quantity * Number(selectedUnit.price), language))}</strong>}
    </div>
  </div>
}

function PurchaseUnitOptions({ product, language, t, selectedUnitId, variantId = null, choosePurchaseUnit, showPrices = true }) {
  const purchaseUnits = getBuyerPurchaseUnits(product, variantId)
  const unitLabel = (unit) => getProductUnit(unit.unit_name, language, t)
  const unitPriceLabel = (unit) => `${formatPrice(unit.price, language)} / ${unitLabel(unit)}`
  if (purchaseUnits.length === 1) {
    const [unit] = purchaseUnits
    return <div className="purchase-unit-options"><span className="purchase-unit-single">{showPrices ? <strong>{unitPriceLabel(unit)}</strong> : <span>{unitLabel(unit)}</span>}</span></div>
  }
  return <div className="purchase-unit-options" role="group" aria-label={language === 'hi' ? 'खरीद की इकाई और कीमत' : 'Purchase units and prices'}>
    {purchaseUnits.map((unit) => <button type="button" key={unit.id} className={selectedUnitId === unit.id ? 'selected' : ''} aria-pressed={selectedUnitId === unit.id} onClick={() => choosePurchaseUnit(product, unit.id, variantId)}>
      {showPrices ? <strong>{unitPriceLabel(unit)}</strong> : <span>{unitLabel(unit)}</span>}
    </button>)}
  </div>
}

function QuantityControl({ product, purchaseUnit, quantity, updateQuantity, variantId = null, t, language, prominentRemove = false, showQuickAdd = false }) {
  const productName = getProductName(product, language)
  const unitLabel = getProductUnit(purchaseUnit.unit_name, language, t)
  const supportsFractions = isKilogramUnit(purchaseUnit.unit_name)
  const [draft, setDraft] = useState(quantity ? String(quantity) : '')
  const [hasEdited, setHasEdited] = useState(false)
  const [error, setError] = useState('')

  const applyQuantity = (nextQuantity) => {
    updateQuantity(product, nextQuantity, purchaseUnit.id, variantId)
    setDraft(nextQuantity > 0 ? String(nextQuantity) : '')
    setHasEdited(false)
    setError('')
  }

  const adjustQuantity = (delta) => {
    const currentDraft = Number(draft)
    const baseQuantity = hasEdited && isValidPurchaseUnitQuantity(draft, purchaseUnit.unit_name) ? currentDraft : quantity
    const nextQuantity = Math.max(0, baseQuantity + delta)
    if (nextQuantity === 0 || isValidPurchaseUnitQuantity(nextQuantity, purchaseUnit.unit_name)) {
      applyQuantity(nextQuantity)
    } else {
      setError(t.quantityInvalid)
    }
  }

  const commitQuantity = () => {
    if (!hasEdited) return
    const nextQuantity = Number(draft)
    if (!isValidPurchaseUnitQuantity(draft, purchaseUnit.unit_name)) {
      setDraft(quantity > 0 ? String(quantity) : '')
      setHasEdited(false)
      setError(!supportsFractions && Number.isFinite(nextQuantity) && !Number.isInteger(nextQuantity) ? t.quantityWholeUnit : t.quantityInvalid)
      return
    }
    applyQuantity(nextQuantity)
  }

  const quickAddLabel = (amount) => t.quickAddQuantity.replace('{quantity}', String(amount)).replace('{unit}', t.productUnitKg)
  const quickAddActionLabel = (amount) => t.quickAddQuantityAction.replace('{quantity}', String(amount)).replace('{unit}', t.productUnitKg)
  return <div className={`quantity-entry${quantity === 0 ? ' quantity-entry-empty' : ''}`}>
    {quantity === 0
      ? <button className="product-add-button" type="button" aria-label={`${t.addToCart} ${productName}`} onClick={() => applyQuantity(1)}>{t.addToCart}</button>
      : <>
        <div className="quantity-control">
          <button type="button" aria-label={`${t.remove} 1 ${unitLabel} ${productName}`} disabled={quantity <= 0} onClick={() => applyQuantity(Math.max(0, quantity - 1))}>−</button>
          <label className="visually-hidden" htmlFor={`quantity-${product.id}-${purchaseUnit.id}`}>{`${t.quantity} (${productName}, ${unitLabel})`}</label>
          <input id={`quantity-${product.id}-${purchaseUnit.id}`} type="number" inputMode={supportsFractions ? 'decimal' : 'numeric'} min={supportsFractions ? '0' : '1'} max="10000" step={supportsFractions ? '0.001' : '1'} placeholder="0" value={draft} onChange={(event) => { setDraft(event.target.value); setHasEdited(true); setError('') }} onBlur={commitQuantity} />
          <button type="button" aria-label={`${t.add} 1 ${unitLabel} ${productName}`} disabled={quantity >= 10000} onClick={() => adjustQuantity(1)}>+</button>
        </div>
        {showQuickAdd && supportsFractions && <div className="quick-add-quantities" role="group" aria-label={t.quickAddQuantities}>
          {[10, 25, 50].map((amount) => <button type="button" key={amount} aria-label={quickAddActionLabel(amount)} onClick={() => adjustQuantity(amount)}>{quickAddLabel(amount)}</button>)}
        </div>}
        <span className="quantity-unit">{unitLabel}</span>
        <button className={`remove-quantity${prominentRemove ? ' remove-quantity-prominent' : ''}`} type="button" onClick={() => applyQuantity(0)}>
          {prominentRemove && <svg className="remove-quantity-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 7h16M10 11v6m4-6v6M5.5 7l1 13h11l1-13M9 7V4h6v3" /></svg>}
          {t.remove}
        </button>
      </>}
    {error && <span className="quantity-error" role="alert">{error}</span>}
  </div>
}

function ProductImage({ product, imageClassName, placeholderClassName, language = 'en' }) {
  const imageUrl = getValidImageUrl(product.image_url)
  const [imageState, setImageState] = useState({ imageUrl, available: Boolean(imageUrl) })
  const imageAvailable = imageState.imageUrl === imageUrl ? imageState.available : Boolean(imageUrl)
  const artwork = getProduceArtwork(product)

  if (!imageAvailable) {
    return <div className={`${placeholderClassName} product-image-fallback produce-art-${artwork}`} role="img" aria-label={getProductName(product, language)} />
  }

  return <img className={imageClassName} src={imageUrl} alt={getProductName(product, language)} onError={() => setImageState({ imageUrl, available: false })} />
}

function getProduceArtwork(product) {
  const name = `${product.name_en || ''} ${product.name_hi || ''}`.toLowerCase()
  if (name.includes('banana') || name.includes('केला')) return 'banana'
  if (name.includes('onion') || name.includes('प्याज़') || name.includes('प्याज')) return 'onion'
  if (name.includes('potato') || name.includes('आलू')) return 'potato'
  if (name.includes('tomato') || name.includes('टमाटर')) return 'tomato'
  return 'mixed'
}

function getValidImageUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return null

  try {
    const url = new URL(value.trim())
    if (url.protocol === 'https:' || url.protocol === 'http:') return url.href
  } catch {}

  const objectPath = value.trim()
  if (!objectPath.startsWith('products/') || objectPath.split('/').includes('..')) return null
  return supabase.storage.from('product-images').getPublicUrl(objectPath).data.publicUrl
}

function getProductsErrorMessage(error, language) {
  const isMissingConfiguration = error?.message?.includes('Supabase configuration')
  if (language === 'hi') {
    return isMissingConfiguration
      ? copy.hi.configError
      : copy.hi.productsError
  }
  return isMissingConfiguration
    ? copy.en.configError
    : copy.en.productsError
}

function formatPrice(value, _language = 'en') {
  if (value === null || value === undefined || value === '' || !Number.isFinite(Number(value))) {
    return '—'
  }

  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(Number(value))
}

function formatProductRequestQuantity(value, language = 'en') {
  return new Intl.NumberFormat(language === 'hi' ? 'hi-IN' : 'en-IN', {
    maximumFractionDigits: 3,
  }).format(value)
}

function getProductName(product, language) {
  if (language === 'hi') return product.name_hi || product.name_en
  return product.name_en || product.name_hi
}

function getProductUnit(unit, _language, t) {
  const normalizedUnit = String(unit || '').toLowerCase()
  if (isKilogramUnit(normalizedUnit)) return t.productUnitKg
  if (normalizedUnit === 'dozen' || normalizedUnit === 'dozens') return t.productUnitDozen
  if (normalizedUnit === 'piece' || normalizedUnit === 'pieces') return t.productUnitPiece
  return unit || t.productUnitKg
}

function getBuyerFacingOrderNumber(order) {
  const orderNumber = order?.order_number
  if (orderNumber == null || orderNumber === '') {
    return order?.id || ''
  }
  return String(orderNumber)
}

function translateOrderValue(value, t, kind) {
  const normalized = String(value || '').toLowerCase().replace(/[\s-]/g, '_')
  const key = kind === 'payment'
    ? {
        pending: 'paymentPending',
        unpaid: 'paymentPending',
        not_required: 'paymentPending',
        paid: 'paymentPaid',
        succeeded: 'paymentPaid',
        failed: 'paymentFailed',
        refunded: 'paymentRefunded',
      }[normalized]
    : {
        pending: 'statusPending',
        confirmed: 'statusConfirmed',
        preparing: 'adminOrderStatusPreparing',
        ready: 'adminOrderStatusReady',
        out_for_delivery: 'adminOrderStatusOutForDelivery',
        delivered: 'statusDelivered',
        cancelled: 'statusCancelled',
        canceled: 'statusCancelled',
      }[normalized]
  return key ? t[key] : value
}

function getOrderTimelineStep(orderStatus) {
  const normalized = String(orderStatus || '').toLowerCase().replace(/[\s-]/g, '_')
  if (normalized === 'cancelled' || normalized === 'canceled') return -1
  if (normalized === 'delivered') return 3
  if (normalized === 'out_for_delivery') return 2
  if (normalized === 'preparing' || normalized === 'ready') return 1
  return 0
}

function matchesCategory(category, selectedCategory, product = {}) {
  if (selectedCategory === 'सब देखें') return true
  const normalized = String(category || '').toLowerCase()
  const productName = `${product.name_en || ''} ${product.name_hi || ''}`.toLowerCase()
  if (selectedCategory === 'आलू और प्याज़') {
    return productName.includes('potato') || productName.includes('onion') || productName.includes('आलू') || productName.includes('प्याज़') || productName.includes('प्याज')
  }
  if (selectedCategory === 'सब्ज़ियाँ') return normalized.includes('vegetable') || normalized.includes('सब्ज')
  if (selectedCategory === 'फल') return normalized.includes('fruit') || normalized.includes('फल')
  if (selectedCategory === 'हरी सब्ज़ियाँ') return normalized.includes('leaf') || normalized.includes('हरी') || normalized.includes('green')
  if (selectedCategory === 'कंद-मूल') return normalized.includes('root') || normalized.includes('tuber') || normalized.includes('कंद') || normalized.includes('मूल')
  if (selectedCategory === 'विदेशी') return normalized.includes('exotic') || normalized.includes('विदेशी')
  if (selectedCategory === 'मौसमी') return normalized.includes('seasonal') || normalized.includes('मौसमी')
  return false
}

function Cart({ t, language, cartItems, missingCartIds, updateQuantity, subtotal, deliveryCharge, handlingCharge, total, navigate, repeatOrderStatus, varietyDemoMode }) {
  const hasCartItems = cartItems.length > 0 || missingCartIds.length > 0
  return (
    <section className="page-section cart-page">
      <div className="content-width narrow-content">
        <div className="page-heading">
          <div><p className="section-kicker">{t.cart}</p><h1>{t.cartReview}</h1></div>
          <a className="text-button" href="#shop">{t.addMoreProduce}</a>
        </div>
        {import.meta.env.DEV && varietyDemoMode && <p className="demo-mode-banner" role="status">{t.varietyDemoWarning}</p>}
        <RepeatOrderFeedback t={t} result={repeatOrderStatus} />
        {hasCartItems ? (
          <>
            <div className="cart-list">
              {cartItems.map(({ product, cartItem, cartKey, variantId, variant }) => {
                const selectedUnit = getBuyerPurchaseUnits(product, variantId).find((unit) => unit.id === cartItem.purchase_unit_id)
                const canOrder = isBuyerProductVisible(product) && selectedUnit
                const invalidMessage = !product.is_available || product.is_archived || (variantId && (!variant || variant.is_archived || !variant.is_available)) ? t.currentlyUnavailable : t.purchaseUnitUnavailable
                return (
                  <article className="cart-line" key={cartKey}>
                    <ProductImage product={product} imageClassName="cart-product-image" placeholderClassName="cart-product-image" language={language} />
                    <div className="cart-product-detail">
                      <strong>{getProductName(product, language)}{variant ? ` · ${getProductName(variant, language)}` : ''}</strong>
                      {canOrder && <span>{formatPrice(selectedUnit.price, language)} / {getProductUnit(selectedUnit.unit_name, language, t)}</span>}
                    </div>
                    {canOrder ? (
                      <QuantityControl key={`${variantId || 'simple'}:${selectedUnit.id}`} product={product} purchaseUnit={selectedUnit} quantity={cartItem.quantity} updateQuantity={updateQuantity} variantId={variantId} t={t} language={language} prominentRemove />
                    ) : (
                      <div className="cart-invalid-item">
                        <p className="product-unavailable-message">{invalidMessage}</p>
                        <button className="text-button" type="button" onClick={() => updateQuantity(product, 0, cartItem.purchase_unit_id, variantId)}>{t.remove}</button>
                      </div>
                    )}
                    {canOrder && <strong className="cart-line-total">{formatPrice(cartItem.quantity * Number(selectedUnit.price), language)}</strong>}
                  </article>
                )
              })}
              {missingCartIds.map(({ cartKey, cartItem, productId }) => (
                <article className="cart-line cart-invalid-item" key={cartKey}>
                  <div><strong>{t.removedProduct}</strong><p className="product-unavailable-message">{t.productNoLongerAvailable}</p></div>
                  <button className="text-button" type="button" onClick={() => updateQuantity({ id: productId }, 0, cartItem.purchase_unit_id, cartItem.variant_id)}>{t.remove}</button>
                </article>
              ))}
            </div>
            <div className="cart-summary-dock" role="group" aria-label={t.orderSummary}>
              <Summary t={t} language={language} subtotal={subtotal} deliveryCharge={deliveryCharge} handlingCharge={handlingCharge} total={total} estimated />
              {import.meta.env.DEV && <p className="notice-line">{t.finalCharges}</p>}
              <button className="primary-button full-button" type="button" onClick={() => navigate('checkout')} disabled={varietyDemoMode}>{import.meta.env.DEV && varietyDemoMode ? t.varietyDemoCheckoutBlocked : t.checkout}</button>
            </div>
          </>
        ) : <EmptyState t={t} navigate={navigate} />}
      </div>
    </section>
  )
}

function RepeatOrderFeedback({ t, result }) {
  if (result.phase === 'loading') {
    return <p className="catalogue-state" role="status">{t.repeatOrderLoading}</p>
  }
  if (result.phase === 'empty') {
    return <p className="notice-line" role="status">{t.noPreviousOrder}</p>
  }
  if (result.phase === 'error') {
    return <p className="auth-feedback error" role="alert">{t.repeatOrderError}{result.detail ? ` ${result.detail}` : ''}</p>
  }
  if (result.phase !== 'complete') return null

  return (
    <div className="notice-line" role="status">
      <p>{result.addedCount ? t.repeatOrderAdded.replace('{count}', String(result.addedCount)) : t.repeatOrderNoAvailableItems}</p>
      {result.skipped.length > 0 && <p>{t.repeatOrderSkipped} {result.skipped.join(', ')}</p>}
    </div>
  )
}

function Summary({ t, language = 'en', subtotal, deliveryCharge, handlingCharge, total, estimated = false }) {
  const suffix = estimated ? t.estimateSuffix : ''
  const displayAmount = (value) => value === null || value === undefined || value === '' ? t.feeNotCalculated : formatPrice(value, language)
  return <div className="summary"><div><span>{t.items}</span><strong>{formatPrice(subtotal, language)}</strong></div><div><span>{t.delivery}{suffix}</span><strong>{displayAmount(deliveryCharge)}</strong></div><div><span>{t.handling}{suffix}</span><strong>{displayAmount(handlingCharge)}</strong></div><div className="summary-total"><span>{t.total}{suffix}</span><strong>{displayAmount(total)}</strong></div></div>
}

function Checkout({ t, language, session, cartItems, missingCartIds, cart, subtotal, deliveryCharge, handlingCharge, total, orderSubmitted, setOrderSubmitted, setCart, updateQuantity, refreshProducts, navigate, varietyDemoMode }) {
  const [addresses, setAddresses] = useState([])
  const [selectedAddressId, setSelectedAddressId] = useState('')
  const [addressSelectionOpen, setAddressSelectionOpen] = useState(false)
  const [deliveryWindow, setDeliveryWindow] = useState('morning')
  const [deliveryInstruction, setDeliveryInstruction] = useState('')
  const [deliveryInstructionTouched, setDeliveryInstructionTouched] = useState(false)
  const [paymentMethod, setPaymentMethod] = useState('cod')
  const [loadingAddresses, setLoadingAddresses] = useState(Boolean(session))
  const [addressLoadError, setAddressLoadError] = useState('')
  const [addressReloadKey, setAddressReloadKey] = useState(0)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [checkoutAttempt, setCheckoutAttempt] = useState(null)
  const [checkoutAttemptError, setCheckoutAttemptError] = useState('')
  const [checkoutAttemptRetry, setCheckoutAttemptRetry] = useState(0)
  const checkoutAttemptReadySignature = useRef('')
  const submittingRef = useRef(false)
  const cartItemCount = Object.keys(cart).length
  const selectedAddress = addresses.find((address) => address.id === selectedAddressId)
  const checkoutSignature = useMemo(() => createCheckoutSignature({
    buyerId: session?.user?.id,
    items: cart,
    deliveryAddressId: selectedAddressId,
    deliveryWindow,
    deliveryInstruction: normalizeDeliveryInstruction(deliveryInstruction),
    paymentMethod,
  }), [cart, deliveryInstruction, deliveryWindow, paymentMethod, selectedAddressId, session?.user?.id])
  const checkoutAttemptMatches = checkoutAttempt?.checkoutSignature === checkoutSignature
  const customDeliveryInstructionError = deliveryWindow === 'custom'
    && deliveryInstructionTouched
    && !normalizeDeliveryInstruction(deliveryInstruction)

  useEffect(() => {
    let active = true
    const loadAddresses = async () => {
      await Promise.resolve()
      if (!active) return

      if (!session) {
        setAddresses([])
        setSelectedAddressId('')
        setAddressLoadError('')
        setLoadingAddresses(false)
        return
      }

      setLoadingAddresses(true)
      setAddressLoadError('')
      try {
        const user = await getVerifiedUser()
        const { data, error: fetchError } = await supabase
        .from('buyer_addresses')
        .select('id, label, recipient_name, phone, address_line1, address_line2, area, city, state, pincode, is_default, latitude, longitude')
        .eq('user_id', user.id)
        .order('is_default', { ascending: false })
        .order('created_at', { ascending: false })
        if (fetchError) throw fetchError
        if (!active) return
        const loadedAddresses = data || []
        setAddresses(loadedAddresses)
        setSelectedAddressId((current) => current || loadedAddresses[0]?.id || '')
      } catch (loadError) {
        console.error('Unable to load checkout addresses', loadError)
        if (active) {
          setAddresses([])
          setAddressLoadError(`${t.addressLoadError}${loadError?.message ? ` ${loadError.message}` : ''}`)
        }
      } finally {
        if (active) setLoadingAddresses(false)
      }
    }

    void loadAddresses()
    return () => {
      active = false
    }
  }, [addressReloadKey, session, t.addressLoadError])

  useEffect(() => {
    checkoutAttemptReadySignature.current = ''
    let active = true
    const prepareAttempt = async () => {
      await Promise.resolve()
      if (!active || !session || !cartItemCount || !selectedAddressId || orderSubmitted) return

      const storageKey = `navira-checkout:${session.user.id}`
      try {
        const attempt = prepareCheckoutAttempt({
          storage: window.sessionStorage,
          storageKey,
          checkoutSignature,
          createIdempotencyKey: () => window.crypto.randomUUID(),
        })
        if (active) {
          checkoutAttemptReadySignature.current = checkoutSignature
          setCheckoutAttempt(attempt)
          setCheckoutAttemptError('')
        }
      } catch (storageError) {
        console.error('Unable to prepare checkout attempt', storageError)
        if (active) {
          setCheckoutAttempt(null)
          setCheckoutAttemptError(t.checkoutAttemptStorageError)
        }
      }
    }

    void prepareAttempt()
    return () => {
      active = false
    }
  }, [checkoutSignature, cartItemCount, orderSubmitted, selectedAddressId, session, checkoutAttemptRetry, t.checkoutAttemptStorageError])

  const submitOrder = () => runWithCheckoutSubmissionLock(submittingRef, async () => {
    setError('')
    if (import.meta.env.DEV) {
      if (varietyDemoMode) {
        setError(t.varietyDemoCheckoutBlocked)
        return
      }
    }
    if (varietyDemoMode) return
    if (!session) {
      setError(t.logInToPlaceOrder)
      return
    }
    if (!cartItemCount) {
      setError(language === 'hi' ? 'आपकी टोकरी खाली है।' : 'Your cart is empty.')
      return
    }
    if (deliveryWindow === 'custom' && !normalizeDeliveryInstruction(deliveryInstruction)) {
      setDeliveryInstructionTouched(true)
      return
    }
    if (
      !selectedAddressId
      || !deliveryWindow
      || !paymentMethod
      || !checkoutAttemptMatches
      || !checkoutAttempt?.idempotencyKey
      || checkoutAttemptReadySignature.current !== checkoutSignature
    ) {
      setError(language === 'hi' ? 'पता, डिलीवरी समय और भुगतान का तरीका चुनें।' : 'Choose an address, delivery window, and payment method.')
      return
    }

    setSubmitting(true)
    try {
      const currentProducts = await refreshProducts()
      const productsById = new Map(currentProducts.map((product) => [product.id, product]))
      const invalidProductIds = Object.entries(cart).filter(([cartKey, cartItem]) => {
        const { productId, variantId } = parseCartLine(cartKey, cartItem)
        const product = productsById.get(productId)
        const variant = variantId ? getProductVariants(product).find((candidate) => candidate.id === variantId) : null
        const selectedUnit = getBuyerPurchaseUnits(product, variantId)
          .find((unit) => unit.id === cartItem.purchase_unit_id)
        return !product
          || !isBuyerProductVisible(product)
          || (variantId != null && !variant)
          || !selectedUnit
          || !isValidPurchaseUnitQuantity(cartItem.quantity, selectedUnit.unit_name)
      }).map(([cartKey]) => cartKey)
      if (invalidProductIds.length) {
        const hasArchivedProduct = invalidProductIds.some((cartKey) => !productsById.has(parseCartLine(cartKey, cart[cartKey]).productId))
        const hasUnavailableProduct = invalidProductIds.some((cartKey) => {
          const { productId, variantId } = parseCartLine(cartKey, cart[cartKey])
          const product = productsById.get(productId)
          const variant = variantId ? getProductVariants(product).find((candidate) => candidate.id === variantId) : null
          return product && (!product.is_available || product.is_archived || (variantId && (!variant || !variant.is_available || variant.is_archived)))
        })
        const hasUnavailableUnit = invalidProductIds.some((cartKey) => {
          const cartItem = cart[cartKey]
          const { productId, variantId } = parseCartLine(cartKey, cartItem)
          const product = productsById.get(productId)
          return product && !getBuyerPurchaseUnits(product, variantId).some((unit) => unit.id === cartItem?.purchase_unit_id)
        })
        const hasInvalidQuantity = invalidProductIds.some((cartKey) => {
          const cartItem = cart[cartKey]
          const { productId, variantId } = parseCartLine(cartKey, cartItem)
          const product = productsById.get(productId)
          const unit = getBuyerPurchaseUnits(product, variantId).find((candidate) => candidate.id === cartItem?.purchase_unit_id)
          return unit && !isValidPurchaseUnitQuantity(cartItem?.quantity, unit.unit_name)
        })
        setError([
          hasArchivedProduct ? t.productNoLongerAvailable : '',
          hasUnavailableProduct ? t.currentlyUnavailable : '',
          hasUnavailableUnit ? t.purchaseUnitUnavailable : '',
          hasInvalidQuantity ? t.quantityInvalid : '',
        ].filter(Boolean).join(' '))
        return
      }

      const order = await createOrder({
        items: Object.entries(cart).map(([cartKey, cartItem]) => {
          const { productId, variantId } = parseCartLine(cartKey, cartItem)
          const product = productsById.get(productId)
          return {
            product_id: productId,
            variant_id: variantId || null,
            ...(product?.uses_legacy_purchase_units || !cartItem.purchase_unit_id ? {} : { purchase_unit_id: cartItem.purchase_unit_id }),
            quantity: cartItem.quantity,
          }
        }),
        deliveryAddressId: selectedAddressId,
        deliveryWindow,
        deliveryInstruction: normalizeDeliveryInstruction(deliveryInstruction),
        paymentMethod,
        idempotencyKey: checkoutAttempt.idempotencyKey,
      })
      const storageKey = `navira-checkout:${session.user.id}`
      let confirmedOrder = order
      let cleanupError
      try {
        const finalized = finalizeCheckoutSuccess(order, window.sessionStorage, storageKey)
        confirmedOrder = finalized.order
        cleanupError = finalized.cleanupError
      } catch (storageError) {
        cleanupError = storageError
      }
      if (cleanupError) {
        console.warn('Order succeeded but its checkout attempt could not be cleared', cleanupError)
      }
      checkoutAttemptReadySignature.current = ''
      setCheckoutAttempt(null)
      setCart({})
      setOrderSubmitted(confirmedOrder)
    } catch (submitError) {
      console.error('Unable to create order', submitError)
      const detail = submitError?.code === 'invalid_delivery_window'
        ? t.deliveryWindowInvalid
        : submitError?.message
      setError(`${t.orderCouldNotBePlaced}${detail ? ` ${detail}` : ''}`)
    } finally {
      setSubmitting(false)
    }
  })

  const retryAddressLoad = () => {
    setAddressLoadError('')
    setLoadingAddresses(true)
    setAddressReloadKey((current) => current + 1)
  }

  if (!session) {
    return <section className="page-section"><div className="content-width narrow-content"><div className="page-heading"><div><p className="section-kicker">{t.login}</p><h1>{t.logInToPlaceOrder}</h1></div></div><div className="empty-state"><button className="primary-button" type="button" onClick={() => navigate('login')}>{t.goToLogin}</button></div></div></section>
  }

  return (
    <section className="page-section checkout-page">
      <div className="content-width narrow-content checkout-content">
        <div className="page-heading">
          <div>
            <p className="section-kicker">{t.stepTwo}</p>
            <h1>{t.deliveryDetails}</h1>
          </div>
        </div>
        {orderSubmitted ? (
          <div className="confirmation checkout-confirmation">
            <div className="confirmation-check" aria-hidden="true">
              <svg viewBox="0 0 48 48" focusable="false"><path d="m13 24 7 7 15-16" /></svg>
            </div>
            <p className="section-kicker">{t.orderPlaced}</p>
            <h2>{t.orderPlacedSuccess}</h2>
            <p><strong>{t.orderId}:</strong> {getBuyerFacingOrderNumber(orderSubmitted)}</p>
            <p className="confirmation-delivery"><strong>{t.expectedDelivery}:</strong> {formatDeliveryWindow(orderSubmitted, t)}</p>
            <Summary t={t} language={language} subtotal={orderSubmitted.subtotal} deliveryCharge={orderSubmitted.delivery_charge} handlingCharge={orderSubmitted.handling_charge} total={orderSubmitted.total} />
            <p className="notice-line"><strong>{t.status}:</strong> {translateOrderValue(orderSubmitted.order_status, t, 'status')} · <strong>{t.payment}:</strong> {translateOrderValue(orderSubmitted.payment_status, t, 'payment')}</p>
            <div className="checkout-confirmation-actions">
              <button className="primary-button" type="button" onClick={() => navigate(`order-detail/${orderSubmitted.id}`)}>{t.viewOrder}</button>
              <a className="secondary-button" href="#shop">{t.backToShop}</a>
            </div>
            <a className="text-button whatsapp-order-help" href={createWhatsAppUrl(NAVIRA_CONTACTS[0], t.whatsappOrderMessage.replace('{orderNumber}', getBuyerFacingOrderNumber(orderSubmitted)))} target="_blank" rel="noopener noreferrer">{t.whatsappOrderHelp}</a>
          </div>
        ) : (
          <>
            <section className="checkout-card checkout-address-card" aria-labelledby="checkout-address-heading">
              <div className="checkout-card-heading">
                <h2 id="checkout-address-heading">{t.address}</h2>
                {addresses.length > 0 && !loadingAddresses && <button className="text-button" type="button" onClick={() => setAddressSelectionOpen((open) => !open)} aria-expanded={addressSelectionOpen}>{t.changeAddress}</button>}
              </div>
              <p className="checkout-card-description">{t.chooseSavedAddress}</p>
              {loadingAddresses ? (
                <div className="checkout-address-loading" aria-busy="true">
                  <p className="visually-hidden" role="status">{t.loadingAddresses}</p>
                  <Skeleton className="checkout-skeleton-line" />
                  <Skeleton className="checkout-skeleton-line checkout-skeleton-line-short" />
                </div>
              ) : addressLoadError ? (
                <div className="checkout-inline-error">
                  <p className="auth-feedback error" role="alert">{addressLoadError}</p>
                  <button className="secondary-button" type="button" onClick={retryAddressLoad} disabled={loadingAddresses}>{t.addressesRetry}</button>
                </div>
              ) : addresses.length ? (
                <>
                  {!addressSelectionOpen && selectedAddress && (
                    <div className="selected-address">
                      <div className="selected-address-heading">
                        <strong>{selectedAddress.label}</strong>
                        {hasGpsPin(selectedAddress) && <span className="gps-pinned-badge">{t.gpsPinned}</span>}
                      </div>
                      <span>{selectedAddress.recipient_name} · {selectedAddress.phone}</span>
                      <span>{[selectedAddress.address_line1, selectedAddress.address_line2, selectedAddress.area, selectedAddress.city, selectedAddress.state, selectedAddress.pincode].filter(Boolean).join(', ')}</span>
                      {!hasGpsPin(selectedAddress) && <a className="text-button checkout-gps-prompt" href="#addresses">{t.addGpsPrompt}</a>}
                    </div>
                  )}
                  {addressSelectionOpen && (
                    <fieldset className="checkout-radio-list address-options">
                      <legend className="visually-hidden">{t.chooseAddress}</legend>
                      {addresses.map((address) => (
                        <label className={`checkout-radio-card address-option${selectedAddressId === address.id ? ' selected' : ''}`} key={address.id}>
                          <input type="radio" name="checkout-address" value={address.id} checked={selectedAddressId === address.id} onChange={() => { setSelectedAddressId(address.id); setAddressSelectionOpen(false) }} disabled={submitting} />
                          <span><strong>{address.label}{hasGpsPin(address) && <span className="gps-pinned-badge">{t.gpsPinned}</span>}</strong><span>{address.recipient_name} · {address.phone}</span><span>{[address.address_line1, address.address_line2, address.area, address.city, address.state, address.pincode].filter(Boolean).join(', ')}</span></span>
                        </label>
                      ))}
                    </fieldset>
                  )}
                </>
              ) : (
                <div className="checkout-inline-error">
                  <p className="auth-feedback error" role="alert">{t.noAddresses}</p>
                  <a className="secondary-button" href="#addresses">{t.manageAddresses}</a>
                </div>
              )}
            </section>

            <section className="checkout-card" aria-labelledby="checkout-window-heading">
              <h2 id="checkout-window-heading">{t.window}</h2>
              <fieldset className="checkout-radio-list">
                <legend className="visually-hidden">{t.window}</legend>
                <label className={`checkout-radio-card${deliveryWindow === 'early_morning' ? ' selected' : ''}`}>
                  <input type="radio" name="delivery-window" value="early_morning" checked={deliveryWindow === 'early_morning'} onChange={() => { setDeliveryWindow('early_morning'); setDeliveryInstructionTouched(false) }} disabled={submitting} />
                  <span>{t.earlyMorningWindow}</span>
                </label>
                <label className={`checkout-radio-card${deliveryWindow === 'morning' ? ' selected' : ''}`}>
                  <input type="radio" name="delivery-window" value="morning" checked={deliveryWindow === 'morning'} onChange={() => { setDeliveryWindow('morning'); setDeliveryInstructionTouched(false) }} disabled={submitting} />
                  <span>{t.morningWindow}</span>
                </label>
                <label className={`checkout-radio-card${deliveryWindow === 'later' ? ' selected' : ''}`}>
                  <input type="radio" name="delivery-window" value="later" checked={deliveryWindow === 'later'} onChange={() => { setDeliveryWindow('later'); setDeliveryInstructionTouched(false) }} disabled={submitting} />
                  <span>{t.laterWindow}</span>
                </label>
                <label className={`checkout-radio-card${deliveryWindow === 'custom' ? ' selected' : ''}`}>
                  <input type="radio" name="delivery-window" value="custom" checked={deliveryWindow === 'custom'} onChange={() => { setDeliveryWindow('custom'); setDeliveryInstructionTouched(false) }} disabled={submitting} />
                  <span>{t.customTiming}</span>
                </label>
              </fieldset>
              {deliveryWindow === 'custom' && (
                <div className="custom-delivery-instruction">
                  <label htmlFor="custom-delivery-instruction">{t.customDeliveryInstructionLabel}</label>
                  <input
                    id="custom-delivery-instruction"
                    type="text"
                    value={deliveryInstruction}
                    maxLength={MAX_DELIVERY_INSTRUCTION_LENGTH}
                    onChange={(event) => setDeliveryInstruction(event.target.value)}
                    onBlur={() => setDeliveryInstructionTouched(true)}
                    aria-invalid={customDeliveryInstructionError}
                    aria-describedby={customDeliveryInstructionError ? 'custom-delivery-instruction-error' : undefined}
                    required
                    disabled={submitting}
                    placeholder={t.customDeliveryInstructionPlaceholder}
                  />
                  {customDeliveryInstructionError && <p className="custom-delivery-instruction-error" id="custom-delivery-instruction-error" role="alert">{t.customDeliveryInstructionRequired}</p>}
                </div>
              )}
            </section>

            <section className="checkout-card" aria-labelledby="checkout-payment-heading">
              <h2 id="checkout-payment-heading">{t.paymentMethod}</h2>
              <fieldset className="checkout-radio-list checkout-payment-options">
                <legend className="visually-hidden">{t.paymentMethod}</legend>
                <label className={`checkout-radio-card${paymentMethod === 'cod' ? ' selected' : ''}`}>
                  <input type="radio" name="payment-method" value="cod" checked={paymentMethod === 'cod'} onChange={() => setPaymentMethod('cod')} disabled={submitting} />
                  <span>{t.cashOnDelivery}</span>
                </label>
                <label className={`checkout-radio-card${paymentMethod === 'upi' ? ' selected' : ''}`}>
                  <input type="radio" name="payment-method" value="upi" checked={paymentMethod === 'upi'} onChange={() => setPaymentMethod('upi')} disabled={submitting} />
                  <span>UPI</span>
                </label>
              </fieldset>
            </section>

            <section className="checkout-card checkout-order-summary" aria-labelledby="checkout-summary-heading">
              <h2 id="checkout-summary-heading">{t.orderSummary}</h2>
              {cartItems.map(({ product, cartItem, cartKey, variantId, variant }) => {
                const selectedUnit = getBuyerPurchaseUnits(product, variantId).find((unit) => unit.id === cartItem.purchase_unit_id)
                const canOrder = isBuyerProductVisible(product) && selectedUnit
                const invalidMessage = !product.is_available || product.is_archived || (variantId && (!variant || variant.is_archived || !variant.is_available)) ? t.currentlyUnavailable : t.purchaseUnitUnavailable
                return (
                  <div className="checkout-review-item" key={cartKey}>
                    <span>{getProductName(product, language)}{variant ? ` · ${getProductName(variant, language)}` : ''} · {cartItem.quantity} {selectedUnit ? getProductUnit(selectedUnit.unit_name, language, t) : ''}</span>
                    {canOrder ? <strong>{formatPrice(cartItem.quantity * Number(selectedUnit.price), language)}</strong> : <div className="cart-invalid-item"><p className="product-unavailable-message">{invalidMessage}</p><button className="text-button" type="button" onClick={() => updateQuantity(product, 0, cartItem.purchase_unit_id, variantId)}>{t.remove}</button></div>}
                  </div>
                )
              })}
              {missingCartIds.map(({ cartKey, cartItem, productId }) => (
                <div className="checkout-review-item cart-invalid-item" key={cartKey}>
                  <span>{t.removedProduct}</span>
                  <div><p className="product-unavailable-message">{t.productNoLongerAvailable}</p><button className="text-button" type="button" onClick={() => updateQuantity({ id: productId }, 0, cartItem.purchase_unit_id, cartItem.variant_id)}>{t.remove}</button></div>
                </div>
              ))}
              <Summary t={t} language={language} subtotal={subtotal} deliveryCharge={deliveryCharge} handlingCharge={handlingCharge} total={total} estimated />
              {import.meta.env.DEV && <p className="notice-line">{t.finalCharges}</p>}
            </section>

            {error && <p className="auth-feedback error" role="alert">{error}</p>}
            {checkoutAttemptError && <div className="auth-feedback error" role="alert">{checkoutAttemptError} <button className="text-button" type="button" onClick={() => setCheckoutAttemptRetry((current) => current + 1)}>{t.retry}</button></div>}
            {import.meta.env.DEV && varietyDemoMode && <p className="demo-mode-banner" role="status">{t.varietyDemoCheckoutBlocked}</p>}
            <div className="checkout-submit-dock">
              <button className="primary-button full-button" type="button" onClick={submitOrder} disabled={varietyDemoMode || submitting || loadingAddresses || !addresses.length || !selectedAddressId || !checkoutAttemptMatches}>
                {import.meta.env.DEV && varietyDemoMode ? t.varietyDemoCheckoutBlocked : submitting ? t.placingOrder : `${t.placeOrder} – ${total === null || total === undefined ? t.feeNotCalculated : formatPrice(total, language)}`}
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  )
}

function createEmptyAddress() {
  return {
    label: '',
    recipient_name: '',
    phone: '',
    address_line_1: '',
    address_line_2: '',
    area: '',
    city: '',
    state: '',
    pin_code: '',
    is_default: false,
    latitude: null,
    longitude: null,
  }
}

async function getVerifiedUser() {
  const { data, error } = await supabase.auth.getUser()
  if (error) {
    throw error
  }
  if (!data.user) {
    throw new Error('A logged-in buyer is required')
  }
  return data.user
}

function isValidIndianPhone(value) {
  const compact = value.replace(/[\s-]/g, '')
  if (/^\+91[6-9]\d{9}$/.test(compact)) return true
  if (/^91[6-9]\d{9}$/.test(compact)) return true
  if (/^0[6-9]\d{9}$/.test(compact)) return true
  return /^[6-9]\d{9}$/.test(compact)
}

function AddressBook({ t, session, navigate }) {
  const [addresses, setAddresses] = useState([])
  const [loading, setLoading] = useState(Boolean(session))
  const [showForm, setShowForm] = useState(false)
  const [editingAddressId, setEditingAddressId] = useState(null)
  const [form, setForm] = useState(createEmptyAddress)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const mountedRef = useRef(true)

  const loadAddresses = useCallback(async () => {
    if (!session) return

    setLoading(true)
    setError('')
    try {
      const user = await getVerifiedUser()
      const { data, error: fetchError } = await supabase
        .from('buyer_addresses')
        .select('id, user_id, label, recipient_name, phone, address_line1, address_line2, area, city, state, pincode, is_default, created_at, latitude, longitude')
        .eq('user_id', user.id)
        .order('is_default', { ascending: false })
        .order('created_at', { ascending: false })

      if (fetchError) {
        throw fetchError
      }

      if (mountedRef.current) {
        setAddresses(data || [])
      }
    } catch (loadError) {
      console.error('Unable to load buyer addresses', loadError)
      if (mountedRef.current) {
        setAddresses([])
        setError(`${t.addressLoadError}${loadError?.message ? ` ${loadError.message}` : ''}`)
      }
    } finally {
      if (mountedRef.current) {
        setLoading(false)
      }
    }
  }, [session, t.addressLoadError])

  useEffect(() => {
    mountedRef.current = true
    if (session) {
      void Promise.resolve().then(() => loadAddresses())
    }
    return () => {
      mountedRef.current = false
    }
  }, [loadAddresses, session])

  const updateForm = (field, value) => {
    setForm((current) => ({ ...current, [field]: value }))
    setError('')
    setSuccess('')
  }

  const updateCoordinates = (latitude, longitude) => {
    setForm((current) => ({ ...current, latitude, longitude }))
    setError('')
    setSuccess('')
  }

  const openAddForm = () => {
    setEditingAddressId(null)
    setForm(createEmptyAddress())
    setShowForm(true)
    setError('')
    setSuccess('')
  }

  const openEditForm = (address) => {
    setEditingAddressId(address.id)
    setForm({
      label: address.label || '',
      recipient_name: address.recipient_name || '',
      phone: address.phone || '',
      address_line_1: address.address_line1 || '',
      address_line_2: address.address_line2 || '',
      area: address.area || '',
      city: address.city || '',
      state: address.state || '',
      pin_code: address.pincode || '',
      is_default: Boolean(address.is_default),
      latitude: address.latitude ?? null,
      longitude: address.longitude ?? null,
    })
    setShowForm(true)
    setError('')
    setSuccess('')
  }

  const closeForm = () => {
    setShowForm(false)
    setEditingAddressId(null)
    setForm(createEmptyAddress())
  }

  const saveAddress = async (event) => {
    event.preventDefault()
    setError('')
    setSuccess('')

    const requiredFields = ['label', 'recipient_name', 'phone', 'address_line_1', 'area', 'city', 'state', 'pin_code']
    if (requiredFields.some((field) => !form[field].trim())) {
      setError(t.addressRequired)
      return
    }
    if (!isValidIndianPhone(form.phone)) {
      setError(t.invalidPhone)
      return
    }
    if (!/^\d{6}$/.test(form.pin_code.trim())) {
      setError(t.invalidPin)
      return
    }
    if (!isValidCoordinatePair(form.latitude ?? null, form.longitude ?? null)) {
      setError(t.locationCoordinatesInvalid)
      return
    }

    setSubmitting(true)
    let addressId = editingAddressId
    try {
      const user = await getVerifiedUser()
      const payload = createBuyerAddressPayload(form)

      if (editingAddressId) {
        const { error: updateError } = await supabase
          .from('buyer_addresses')
          .update(payload)
          .eq('id', editingAddressId)
        if (updateError) throw updateError
      } else {
        const { data, error: insertError } = await supabase
          .from('buyer_addresses')
          .insert({ ...payload, user_id: user.id })
          .select('id')
          .single()
        if (insertError) throw insertError
        addressId = data.id
      }

      if (form.is_default) {
        const { error: clearError } = await supabase
          .from('buyer_addresses')
          .update({ is_default: false })
          .eq('user_id', user.id)
          .neq('id', addressId)
        if (clearError) throw clearError

        const { error: defaultError } = await supabase
          .from('buyer_addresses')
          .update({ is_default: true })
          .eq('id', addressId)
        if (defaultError) throw defaultError
      }

      await loadAddresses()
      if (mountedRef.current) {
        setSuccess(editingAddressId ? t.addressUpdated : t.addressSaved)
        closeForm()
      }
    } catch (saveError) {
      console.error('Unable to save buyer address', saveError)
      const saveErrorDetail = saveError?.code === 'invalid_address_coordinates'
        ? t.locationCoordinatesInvalid
        : saveError?.message
      if (mountedRef.current) {
        setError(`${editingAddressId ? t.addressUpdateError : t.addressSaveError}${saveErrorDetail ? ` ${saveErrorDetail}` : ''}`)
      }
      void loadAddresses().then(() => {
        if (mountedRef.current) {
          setError(`${editingAddressId ? t.addressUpdateError : t.addressSaveError}${saveErrorDetail ? ` ${saveErrorDetail}` : ''}`)
        }
      })
    } finally {
      if (mountedRef.current) {
        setSubmitting(false)
      }
    }
  }

  const setDefaultAddress = async (addressId) => {
    setError('')
    setSuccess('')
    setSubmitting(true)
    try {
      const user = await getVerifiedUser()
      const { error: clearError } = await supabase
        .from('buyer_addresses')
        .update({ is_default: false })
        .eq('user_id', user.id)
      if (clearError) throw clearError

      const { error: defaultError } = await supabase
        .from('buyer_addresses')
        .update({ is_default: true })
        .eq('id', addressId)
      if (defaultError) throw defaultError

      await loadAddresses()
      if (mountedRef.current) {
        setSuccess(t.defaultUpdated)
      }
    } catch (defaultError) {
      console.error('Unable to set default buyer address', defaultError)
      if (mountedRef.current) {
        setError(`${t.addressUpdateError}${defaultError?.message ? ` ${defaultError.message}` : ''}`)
      }
      void loadAddresses().then(() => {
        if (mountedRef.current) {
          setError(`${t.addressUpdateError}${defaultError?.message ? ` ${defaultError.message}` : ''}`)
        }
      })
    } finally {
      if (mountedRef.current) {
        setSubmitting(false)
      }
    }
  }

  const deleteAddress = async (address) => {
    if (!window.confirm(t.confirmDeleteAddress)) return

    setError('')
    setSuccess('')
    setSubmitting(true)
    try {
      const user = await getVerifiedUser()
      const { error: deleteError } = await supabase
        .from('buyer_addresses')
        .delete()
        .eq('id', address.id)
      if (deleteError) throw deleteError

      if (address.is_default) {
        const { data: remaining, error: remainingError } = await supabase
          .from('buyer_addresses')
          .select('id')
          .eq('user_id', user.id)
          .order('created_at', { ascending: true })
        if (remainingError) throw remainingError

        if (remaining?.length) {
          const { error: clearError } = await supabase
            .from('buyer_addresses')
            .update({ is_default: false })
            .eq('user_id', user.id)
          if (clearError) throw clearError

          const { error: defaultError } = await supabase
            .from('buyer_addresses')
            .update({ is_default: true })
            .eq('id', remaining[0].id)
          if (defaultError) throw defaultError
        }
      }

      await loadAddresses()
      if (mountedRef.current) {
        setSuccess(t.addressDeleted)
      }
    } catch (deleteError) {
      console.error('Unable to delete buyer address', deleteError)
      if (mountedRef.current) {
        setError(`${t.addressDeleteError}${deleteError?.message ? ` ${deleteError.message}` : ''}`)
      }
      void loadAddresses().then(() => {
        if (mountedRef.current) {
          setError(`${t.addressDeleteError}${deleteError?.message ? ` ${deleteError.message}` : ''}`)
        }
      })
    } finally {
      if (mountedRef.current) {
        setSubmitting(false)
      }
    }
  }

  if (!session) {
    return <section className="page-section"><div className="content-width narrow-content"><div className="page-heading"><div><p className="section-kicker">{t.addresses}</p><h1>{t.manageAddresses}</h1></div></div><div className="empty-state"><h2>{t.loginToManageAddresses}</h2><button className="primary-button" type="button" onClick={() => navigate('login')}>{t.goToLogin}</button></div></div></section>
  }

  return <section className="page-section"><div className="content-width narrow-content"><div className="page-heading"><div><p className="section-kicker">{t.addresses}</p><h1>{t.addressBookTitle}</h1></div><button className="primary-button" type="button" onClick={openAddForm}>{t.addAddress}</button></div>{success && <p className="auth-feedback success" role="status">{success}</p>}{error && <p className="auth-feedback error" role="alert">{error}</p>}{showForm && <AddressForm t={t} form={form} editing={Boolean(editingAddressId)} submitting={submitting} updateForm={updateForm} onCoordinatesChange={updateCoordinates} saveAddress={saveAddress} closeForm={closeForm} />}{loading ? <p className="catalogue-state">{t.loadingAddresses}</p> : addresses.length ? <div className="address-list">{addresses.map((address) => <AddressCard key={address.id} address={address} t={t} disabled={submitting} editAddress={openEditForm} deleteAddress={deleteAddress} setDefaultAddress={setDefaultAddress} />)}</div> : !error && !showForm && <div className="empty-state"><h2>{t.noAddresses}</h2><button className="secondary-button" type="button" onClick={openAddForm}>{t.addAddress}</button></div>}</div></section>
}

function AddressForm({ t, form, editing, submitting, updateForm, onCoordinatesChange, saveAddress, closeForm }) {
  const fields = [
    ['label', t.label, 'text', true],
    ['recipient_name', t.recipientName, 'text', true],
    ['phone', t.phone, 'tel', true],
    ['address_line_1', t.addressLine1, 'text', true],
    ['address_line_2', t.addressLine2, 'text', false],
    ['area', t.area, 'text', true],
    ['city', t.city, 'text', true],
    ['state', t.state, 'text', true],
    ['pin_code', t.pinCode, 'text', true],
  ]

  return <form className="form-section address-form" onSubmit={saveAddress} noValidate>
    <div className="address-form-heading"><h2>{editing ? t.editAddress : t.addAddress}</h2><button className="text-button" type="button" onClick={closeForm}>{t.cancel}</button></div>
    {fields.map(([field, label, type, required]) => <label key={field} htmlFor={`address-${field}`}>{label}<input id={`address-${field}`} name={field} type={type} value={form[field]} onChange={(event) => updateForm(field, event.target.value)} required={required} autoComplete={field === 'recipient_name' ? 'name' : field === 'phone' ? 'tel' : field === 'address_line_1' ? 'street-address' : field === 'city' ? 'address-level2' : field === 'state' ? 'address-level1' : field === 'pin_code' ? 'postal-code' : 'off'} /></label>)}
    <LocationPicker
      t={t}
      latitude={form.latitude}
      longitude={form.longitude}
      onCoordinatesChange={onCoordinatesChange}
      disabled={submitting}
    />
    <label className="checkbox-label" htmlFor="address-default"><input id="address-default" name="is_default" type="checkbox" checked={form.is_default} onChange={(event) => updateForm('is_default', event.target.checked)} />{t.defaultAddress}</label>
    <div className="address-form-actions"><button className="primary-button" type="submit" disabled={submitting}>{submitting ? (form.is_default ? '...' : '...') : editing ? t.updateAddress : t.saveAddress}</button><button className="secondary-button" type="button" onClick={closeForm} disabled={submitting}>{t.cancel}</button></div>
  </form>
}

function AddressCard({ address, t, disabled, editAddress, deleteAddress, setDefaultAddress }) {
  return <article className="address-card"><div className="address-card-heading"><div><h2>{address.label}</h2>{address.is_default && <span className="availability">{t.defaultLabel}</span>}{hasGpsPin(address) && <span className="gps-pinned-badge">{t.gpsPinned}</span>}</div><strong>{address.recipient_name}</strong></div><p>{address.phone}</p><p>{address.address_line1}{address.address_line2 ? `, ${address.address_line2}` : ''}</p><p>{address.area}, {address.city}, {address.state} - {address.pincode}</p><div className="address-card-actions">{!address.is_default && <button className="text-button" type="button" onClick={() => setDefaultAddress(address.id)} disabled={disabled}>{t.setDefault}</button>}<button className="text-button" type="button" onClick={() => editAddress(address)} disabled={disabled}>{t.edit}</button><button className="text-button danger-button" type="button" onClick={() => deleteAddress(address)} disabled={disabled}>{t.delete}</button></div></article>
}

function Orders({ t, language, session, navigate, repeatPreviousOrder, repeatOrderStatus }) {
  const [orders, setOrders] = useState([])
  const [loading, setLoading] = useState(Boolean(session))
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const reloadOrders = () => {
    setError('')
    setLoading(true)
    setReloadKey((current) => current + 1)
  }

  useEffect(() => {
    let active = true
    const loadOrders = async () => {
      await Promise.resolve()
      if (!active) return

      if (!session) {
        setOrders([])
        setLoading(false)
        return
      }

      setLoading(true)
      setError('')
      try {
        const data = await getBuyerOrders()
        if (active) setOrders(data)
      } catch (loadError) {
        console.error('Unable to load buyer orders', loadError)
        if (active) {
          setOrders([])
          setError(`${t.ordersError}${loadError?.message ? ` ${loadError.message}` : ''}`)
        }
      } finally {
        if (active) setLoading(false)
      }
    }

    void loadOrders()
    return () => {
      active = false
    }
  }, [session, reloadKey, t])

  if (!session) {
    return <section className="page-section"><div className="content-width narrow-content"><div className="empty-state"><h2>{t.logInToViewOrders}</h2><button className="primary-button" type="button" onClick={() => navigate('login')}>{t.goToLogin}</button></div></div></section>
  }

  return (
    <section className="page-section orders-page">
      <div className="content-width narrow-content">
        <div className="page-heading">
          <div><p className="section-kicker">{t.orders}</p><h1>{t.recent}</h1></div>
          <div className="page-heading-actions">
            <button className="secondary-button" type="button" onClick={reloadOrders} disabled={loading}>{t.ordersRefresh}</button>
          </div>
        </div>
        {loading && (
          <div className="orders-loading" role="status" aria-label={t.ordersLoading}>
            <p className="visually-hidden" role="status">{t.ordersLoading}</p>
            {[0, 1, 2].map((index) => (
              <article className="order-card order-card-skeleton" key={index} aria-hidden="true">
                <Skeleton variant="title" />
                <Skeleton variant="text" />
                <Skeleton variant="text" />
              </article>
            ))}
          </div>
        )}
        {error && (
          <div>
            <p className="auth-feedback error" role="alert">{error}</p>
            <button className="secondary-button" type="button" onClick={reloadOrders} disabled={loading}>
              {t.ordersRetry}
            </button>
          </div>
        )}
        {!loading && !error && !orders.length && (
          <div className="empty-state"><h2>{t.noOrders}</h2><p className="notice-line">{t.noPreviousOrder}</p><button className="secondary-button" type="button" onClick={() => navigate('shop')}>{t.shop}</button></div>
        )}
        <RepeatOrderFeedback t={t} result={repeatOrderStatus} />
        {!loading && orders.length > 0 && (
          <div className="order-list">
            {orders.map((order) => (
              <article className="order-card" key={order.id}>
                <div className="order-card-heading">
                  <div>
                    <p className="order-card-label">{t.orderLabel}</p>
                    <h2>{getBuyerFacingOrderNumber(order)}</h2>
                  </div>
                  <span className={`order-status-pill status-${String(order.order_status || 'pending').toLowerCase().replace(/[\s-]/g, '-')}`}>
                    {translateOrderValue(order.order_status, t, 'status')}
                  </span>
                </div>
                <div className="order-card-meta">
                  <time dateTime={order.created_at || undefined}>{formatProductRequestDate(order.created_at, language)}</time>
                  <span>{order.items?.length === 1 ? t.orderItemCountOne : t.orderItemCount.replace('{count}', String(order.items?.length || 0))}</span>
                  <span>{translateOrderValue(order.payment_status, t, 'payment')}</span>
                  <span className="order-delivery-window">{formatDeliveryWindow(order, t)}</span>
                </div>
                <div className="order-card-footer">
                  <strong className="order-card-total">{formatPrice(order.total, language)}</strong>
                  <div className="order-card-actions">
                    <button
                      className="secondary-button"
                      type="button"
                      onClick={() => repeatPreviousOrder(order.id)}
                      disabled={repeatOrderStatus.phase === 'loading'}
                    >
                      {repeatOrderStatus.phase === 'loading' && repeatOrderStatus.orderId === order.id
                        ? t.repeatOrderLoading
                        : repeatOrderStatus.phase === 'error' && repeatOrderStatus.orderId === order.id
                          ? t.retry
                          : t.repeatOrderButton}
                    </button>
                    <button className="text-button" type="button" onClick={() => navigate(`order-detail/${order.id}`)}>{t.viewDetails}</button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}

function emptyProductRequestDraft() {
  return {
    productName: '',
    quantityKg: '',
    requirements: '',
    idempotencyKey: '',
    retryFingerprint: '',
    restoreError: false,
  }
}

function productRequestStorageKey(userId) {
  return `navira:pending-product-request:${userId}`
}

function readProductRequestDraft(userId) {
  const emptyDraft = emptyProductRequestDraft()
  if (!userId) return emptyDraft

  try {
    const saved = window.sessionStorage.getItem(productRequestStorageKey(userId))
    if (!saved) return emptyDraft
    const parsed = JSON.parse(saved)
    if (
      parsed.userId !== userId
      || typeof parsed.productName !== 'string'
      || typeof parsed.quantityKg !== 'string'
      || typeof parsed.requirements !== 'string'
      || typeof parsed.idempotencyKey !== 'string'
      || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(parsed.idempotencyKey)
      || typeof parsed.retryFingerprint !== 'string'
    ) {
      return { ...emptyDraft, restoreError: true }
    }
    return { ...parsed, restoreError: false }
  } catch {
    return { ...emptyDraft, restoreError: true }
  }
}

function getProductRequestStatusLabel(status, t) {
  const labels = {
    pending: t.productRequestStatusPending,
    reviewing: t.productRequestStatusReviewing,
    sourcing: t.productRequestStatusSourcing,
    available: t.productRequestStatusAvailable,
    unable_to_source: t.productRequestStatusUnableToSource,
  }
  return labels[status] || status
}

function formatProductRequestDate(value, language) {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? '—'
    : new Intl.DateTimeFormat(language === 'hi' ? 'hi-IN' : 'en-IN', {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(date)
}

function ProductRequestsHub({ route, t, language, session, navigate }) {
  return (
    <div className="product-request-hub">
      <nav className="product-request-tabs content-width narrow-content" aria-label={t.productRequestTabs}>
        <a
          className={route === 'request-product' ? 'selected' : ''}
          href="#request-product"
          aria-current={route === 'request-product' ? 'page' : undefined}
        >
          {t.productRequestTabNew}
        </a>
        <a
          className={route === 'my-product-requests' ? 'selected' : ''}
          href="#my-product-requests"
          aria-current={route === 'my-product-requests' ? 'page' : undefined}
        >
          {t.productRequestTabMine}
        </a>
      </nav>
      {route === 'my-product-requests'
        ? <MyProductRequests t={t} language={language} session={session} navigate={navigate} />
        : <ProductRequestForm t={t} session={session} navigate={navigate} />}
    </div>
  )
}

function ProductRequestForm({ t, session, navigate }) {
  const userId = session?.user?.id
  const [draft, setDraft] = useState(() => readProductRequestDraft(userId))
  const [submitting, setSubmitting] = useState(false)
  const submittingRef = useRef(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  const updateDraft = (field, value) => {
    setDraft((current) => ({ ...current, [field]: value }))
    setError('')
    setSuccess('')
  }

  const submit = async (event) => {
    event.preventDefault()
    if (submittingRef.current) return
    if (!userId) return

    if (draft.restoreError) {
      setError(t.productRequestStoredDraftError)
      return
    }

    const validation = validateProductRequest(draft)
    if (validation.error) {
      setError(t[validation.error])
      return
    }

    const normalized = validation.value
    let pending
    try {
      pending = prepareProductRequestRetry({
        userId,
        value: normalized,
        storage: window.sessionStorage,
        createIdempotencyKey: () => window.crypto.randomUUID(),
      })
    } catch (retryError) {
      console.error('Unable to prepare product request retry details', retryError)
      const retryErrorMessages = {
        productRequestRetryKeyUnavailable: t.productRequestRetryKeyError,
        productRequestRetryStorageUnreadable: t.productRequestRetryStorageError,
        productRequestRetryStorageUnavailable: t.productRequestRetryStorageError,
        productRequestRetryDataInvalid: t.productRequestStoredDraftError,
        productRequestRetryUserRequired: t.productRequestLoginRequired,
      }
      setError(retryErrorMessages[retryError?.code] || t.productRequestSubmitError)
      return
    }

    setDraft({ ...pending, restoreError: false })
    setSubmitting(true)
    submittingRef.current = true
    setError('')
    setSuccess('')
    try {
      await submitProductRequest({
        ...normalized,
        idempotencyKey: pending.idempotencyKey,
      })
      setSuccess(t.productRequestSubmitSuccess)
      setDraft(emptyProductRequestDraft())
      try {
        window.sessionStorage.removeItem(productRequestStorageKey(userId))
      } catch (storageError) {
        console.error('Unable to clear completed product request retry details', storageError)
      }
    } catch (submitError) {
      console.error('Unable to submit product request', submitError)
      setError(`${t.productRequestSubmitError} ${submitError?.message || ''}`.trim())
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  if (!session) {
    return <section className="page-section"><div className="content-width narrow-content"><div className="page-heading"><div><p className="section-kicker">{t.routeRequestProduct}</p><h1>{t.productRequestTitle}</h1></div></div><div className="empty-state"><h2>{t.productRequestLoginRequired}</h2><button className="primary-button" type="button" onClick={() => navigate('login')}>{t.goToLogin}</button></div></div></section>
  }

  return (
    <section className="page-section">
      <div className="content-width narrow-content">
        <div className="page-heading">
          <div><p className="section-kicker">{t.routeRequestProduct}</p><h1>{t.productRequestTitle}</h1></div>
        </div>
        <p className="lead-copy">{t.productRequestIntro}</p>
        {draft.restoreError && <p className="auth-feedback error" role="alert">{t.productRequestStoredDraftError}</p>}
        {error && <p className="auth-feedback error" role="alert">{error}</p>}
        {success && <p className="auth-feedback success" role="status">{success}</p>}
        <form className="form-section product-request-form" onSubmit={submit} noValidate>
          <label htmlFor="product-request-name">{t.productRequestName}
            <input id="product-request-name" name="productName" type="text" maxLength={120} autoComplete="off" value={draft.productName} onChange={(event) => updateDraft('productName', event.target.value)} required />
          </label>
          <label htmlFor="product-request-quantity">{t.productRequestQuantity} ({t.productUnitKg})
            <input id="product-request-quantity" name="quantityKg" type="text" inputMode="decimal" maxLength={10} aria-describedby="product-request-quantity-help" placeholder={t.productRequestQuantityPlaceholder} value={draft.quantityKg} onChange={(event) => updateDraft('quantityKg', event.target.value)} required />
            <span id="product-request-quantity-help" className="notice-line">{t.productRequestQuantityHelp}</span>
          </label>
          <label htmlFor="product-request-requirements">{t.productRequestSpecifications}
            <textarea id="product-request-requirements" name="requirements" maxLength={1000} rows={4} placeholder={t.productRequestSpecificationsPlaceholder} value={draft.requirements} onChange={(event) => updateDraft('requirements', event.target.value)} />
          </label>
          <div className="product-request-form-actions">
            <button className="primary-button" type="submit" disabled={submitting || draft.restoreError}>
              {submitting ? t.productRequestSubmitting : t.productRequestSubmit}
            </button>
            <button className="secondary-button" type="button" onClick={() => navigate('my-product-requests')}>{t.routeMyProductRequests}</button>
          </div>
        </form>
      </div>
    </section>
  )
}

function MyProductRequests({ t, language, session, navigate }) {
  const pageSize = 25
  const [page, setPage] = useState(0)
  const [requests, setRequests] = useState([])
  const [hasNextPage, setHasNextPage] = useState(false)
  const [loading, setLoading] = useState(Boolean(session))
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let active = true
    if (!session?.user?.id) return () => { active = false }

    void getMyProductRequests({ limit: pageSize + 1, offset: page * pageSize })
      .then((rows) => {
        if (!active) return
        setRequests(rows.slice(0, pageSize))
        setHasNextPage(rows.length > pageSize)
      })
      .catch((loadError) => {
        console.error('Unable to load buyer product requests', loadError)
        if (active) {
          setRequests([])
          setHasNextPage(false)
          setError(`${t.productRequestLoadError} ${loadError?.message || ''}`.trim())
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => { active = false }
  }, [page, reloadKey, session?.user?.id, t.productRequestLoadError])

  const changePage = (nextPage) => {
    setLoading(true)
    setError('')
    setPage(nextPage)
  }

  const retry = () => {
    setLoading(true)
    setError('')
    setReloadKey((current) => current + 1)
  }

  if (!session) {
    return <section className="page-section"><div className="content-width narrow-content"><div className="empty-state"><h2>{t.productRequestLoginRequired}</h2><button className="primary-button" type="button" onClick={() => navigate('login')}>{t.goToLogin}</button></div></div></section>
  }

  return (
    <section className="page-section">
      <div className="content-width narrow-content">
        <div className="page-heading">
          <div><p className="section-kicker">{t.routeMyProductRequests}</p><h1>{t.productRequestMineTitle}</h1></div>
          <button className="primary-button" type="button" onClick={() => navigate('request-product')}>{t.routeRequestProduct}</button>
        </div>
        <p className="lead-copy">{t.productRequestMineIntro}</p>
        {loading && <p className="catalogue-state" role="status">{t.productRequestLoading}</p>}
        {error && <div className="auth-feedback error" role="alert">{error}<button className="text-button" type="button" onClick={retry}>{t.retry}</button></div>}
        {!loading && !error && requests.length === 0 && <div className="empty-state"><h2>{t.productRequestEmpty}</h2><button className="secondary-button" type="button" onClick={() => navigate('request-product')}>{t.routeRequestProduct}</button></div>}
        {!loading && !error && requests.length > 0 && (
          <>
            <div className="product-request-list">
              {requests.map((request) => (
                <article className="product-request-card" key={request.id}>
                  <div className="product-request-card-heading">
                    <h2>{request.product_name}</h2>
                    <span className={`product-request-status status-${request.status}`}>{getProductRequestStatusLabel(request.status, t)}</span>
                  </div>
                  <p><strong>{t.productRequestRequestedQuantity}:</strong> {formatProductRequestQuantity(Number(request.quantity_kg), language)} {t.productUnitKg}</p>
                  {request.requirements && <p><strong>{t.productRequestSpecificationsLabel}:</strong> {request.requirements}</p>}
                  <p className="notice-line">{t.productRequestSubmittedAt}: {formatProductRequestDate(request.created_at, language)}</p>
                  {request.buyer_message && <div className="product-request-buyer-message"><strong>{t.productRequestBuyerUpdate}</strong><p>{request.buyer_message}</p></div>}
                </article>
              ))}
            </div>
            <nav className="admin-order-pagination" aria-label={t.routeMyProductRequests}>
              <button className="secondary-button" type="button" disabled={page === 0 || loading} onClick={() => changePage(Math.max(0, page - 1))}>{t.productRequestPrevious}</button>
              <span>{t.productRequestPage.replace('{page}', String(page + 1))}</span>
              <button className="secondary-button" type="button" disabled={!hasNextPage || loading} onClick={() => changePage(page + 1)}>{t.productRequestNext}</button>
            </nav>
          </>
        )}
      </div>
    </section>
  )
}

function OrderDetail({ t, language, session, orderId, navigate }) {
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(Boolean(session && orderId))
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const reloadOrder = () => {
    setError('')
    setLoading(true)
    setReloadKey((current) => current + 1)
  }

  useEffect(() => {
    let active = true
    const loadOrder = async () => {
      await Promise.resolve()
      if (!active) return

      if (!session || !orderId) {
        setResult(null)
        setLoading(false)
        return
      }

      setLoading(true)
      setError('')
      try {
        const data = await getBuyerOrder(orderId)
        if (active) setResult(data)
      } catch (loadError) {
        console.error('Unable to load buyer order details', loadError)
        if (active) {
          setResult(null)
          setError(`${t.orderDetailsError}${loadError?.message ? ` ${loadError.message}` : ''}`)
        }
      } finally {
        if (active) setLoading(false)
      }
    }

    void loadOrder()
    return () => {
      active = false
    }
  }, [orderId, reloadKey, session, t])

  if (!session) {
    return <section className="page-section"><div className="content-width narrow-content"><div className="empty-state"><h2>{t.logInToViewOrder}</h2><button className="primary-button" type="button" onClick={() => navigate('login')}>{t.goToLogin}</button></div></div></section>
  }

  if (loading) {
    return <section className="page-section order-detail-page"><div className="content-width narrow-content"><p className="visually-hidden" role="status">{t.orderLoading}</p><div className="order-detail-loading" aria-hidden="true"><Skeleton variant="title" /><Skeleton variant="text" /><Skeleton variant="text" /><Skeleton variant="image" /></div></div></section>
  }

  if (error || !result) {
    return <section className="page-section"><div className="content-width narrow-content"><p className={error ? 'auth-feedback error' : ''} role={error ? 'alert' : 'status'}>{error || t.orderNotFound}</p>{error && <button className="secondary-button" type="button" onClick={reloadOrder} disabled={loading}>{t.orderDetailsRetry}</button>}<button className="secondary-button" type="button" onClick={() => navigate('orders')}>{t.orders}</button></div></section>
  }

  const { order, items } = result
  const timelineStep = getOrderTimelineStep(order.order_status)
  const timelineSteps = [
    { label: t.timelineConfirmed, key: 'confirmed' },
    { label: t.timelinePacked, key: 'packed' },
    { label: t.timelineOnTheWay, key: 'on-the-way' },
    { label: t.timelineDelivered, key: 'delivered' },
  ]
  const orderNumber = getBuyerFacingOrderNumber(order)
  const addressParts = [
    order.address_label,
    order.recipient_name,
    order.address_line_1,
    order.address_line_2,
    order.address_area,
    order.address_city,
    order.address_state,
    order.address_pin_code,
  ].filter(Boolean)
  const whatsappMessage = t.whatsappOrderHelpMessage.replace('{orderNumber}', orderNumber)

  return (
    <section className="page-section order-detail-page">
      <div className="content-width narrow-content">
        <div className="page-heading order-detail-heading">
          <div>
            <p className="section-kicker">{t.orders}</p>
            <h1>{t.orderDetails}</h1>
          </div>
          <button className="secondary-button" type="button" onClick={reloadOrder} disabled={loading}>{t.orderDetailsRefresh}</button>
        </div>

        <article className="order-detail-card">
          <div className="order-detail-card-heading">
            <div>
              <p className="order-card-label">{t.orderLabel}</p>
              <h2>{orderNumber}</h2>
              <time dateTime={order.created_at || undefined}>{formatProductRequestDate(order.created_at, language)}</time>
            </div>
            <span className={`order-status-pill status-${String(order.order_status || 'pending').toLowerCase().replace(/[\s-]/g, '-')}`}>
              {translateOrderValue(order.order_status, t, 'status')}
            </span>
          </div>

          {timelineStep >= 0 ? (
            <section className="order-timeline-section" aria-labelledby="order-timeline-heading">
              <h3 id="order-timeline-heading">{t.orderStatusTimeline}</h3>
              <ol className="order-timeline" aria-label={t.orderStatusTimeline}>
                {timelineSteps.map((step, index) => (
                  <li className={`${index < timelineStep ? 'complete' : ''}${index === timelineStep ? ' current' : ''}`.trim()} key={step.key} aria-current={index === timelineStep ? 'step' : undefined}>
                    <span className="order-timeline-marker" aria-hidden="true">{index < timelineStep ? '✓' : index + 1}</span>
                    <span>{step.label}</span>
                  </li>
                ))}
              </ol>
            </section>
          ) : (
            <p className="order-cancelled-notice" role="status">{t.statusCancelled}</p>
          )}
        </article>

        <article className="order-detail-card">
          <h2>{t.items}</h2>
          <div className="order-detail-items">
            {items.map((item) => (
              <div className="order-detail-item" key={item.id}>
                <span>{item.product_name}{item.variant_name ? ` · ${item.variant_name}` : ''}</span>
                <span>{item.quantity} {getProductUnit(item.product_unit, language, t)}</span>
                <strong>{formatPrice(item.line_total ?? Number(item.quantity) * Number(item.unit_price), language)}</strong>
              </div>
            ))}
          </div>
        </article>

        <article className="order-detail-card">
          <h2>{t.orderSummary}</h2>
          <Summary t={t} language={language} subtotal={order.subtotal} deliveryCharge={order.delivery_charge} handlingCharge={order.handling_charge} total={order.total} />
        </article>

        <article className="order-detail-card order-detail-facts">
          <h2>{t.deliveryAddress}</h2>
          <p>{addressParts.length ? addressParts.join(', ') : t.address}</p>
          <dl>
            <div><dt>{t.deliveryWindow}</dt><dd>{formatDeliveryWindow(order, t)}</dd></div>
            <div><dt>{t.paymentMethod}</dt><dd>{order.payment_method === 'upi' ? 'UPI' : t.cashOnDelivery}</dd></div>
            <div><dt>{t.orderPaymentStatus}</dt><dd>{translateOrderValue(order.payment_status, t, 'payment')}</dd></div>
          </dl>
        </article>

        <div className="order-detail-actions">
          <a className="primary-button" href={createWhatsAppUrl(NAVIRA_CONTACTS[0], whatsappMessage)} target="_blank" rel="noopener noreferrer">{t.helpOnWhatsApp}</a>
          <button className="secondary-button" type="button" onClick={() => navigate('orders')}>{t.orders}</button>
        </div>
      </div>
    </section>
  )
}

function ProfessionalView({ role, t, language }) {
  const restaurant = role === 'restaurant'
  return <section className="page-section"><div className="content-width"><div className="page-heading"><div><p className="section-kicker">{restaurant ? t.restaurantBuyer : t.smallMartBuyer}</p><h1>{restaurant ? t.restaurantTitle : t.martTitle}</h1></div><span className="demo-badge">{t.prototypeView}</span></div><div className="professional-layout"><div className="plain-panel"><h2>{restaurant ? t.usualList : t.restockList}</h2><div className="table-list"><div><span>{language === 'hi' ? 'आलू' : 'Potato'}</span><strong>{language === 'hi' ? '40 किलो' : '40 kg'}</strong></div><div><span>{language === 'hi' ? 'प्याज़' : 'Onion'}</span><strong>{language === 'hi' ? '25 किलो' : '25 kg'}</strong></div><div><span>{language === 'hi' ? 'टमाटर' : 'Tomato'}</span><strong>{language === 'hi' ? '20 किलो' : '20 kg'}</strong></div><div><span>{language === 'hi' ? 'हरा धनिया' : 'Coriander'}</span><strong>{language === 'hi' ? '3 किलो' : '3 kg'}</strong></div></div><p className="notice-line">{t.quantitiesExample}</p><button className="primary-button" type="button">{t.editList}</button></div><div className="plain-panel"><h2>{restaurant ? t.qualityDelivery : t.unitsAvailability}</h2><p>{restaurant ? t.qualityDeliveryText : t.unitsAvailabilityText}</p><div className="empty-note">{t.prototypeFeature}</div></div></div></div></section>
}

function SupplierView({ t, language }) {
  return <section className="page-section"><div className="content-width"><div className="page-heading"><div><p className="section-kicker">{t.supplierPortal}</p><h1>{t.supplierTitle}</h1></div><span className="demo-badge">{t.prototypeView}</span></div><div className="supplier-grid"><div className="plain-panel"><h2>{t.registration}</h2><p>{t.supplierRegistrationText}</p><button className="primary-button" type="button">{t.registerSupplier}</button></div><div className="plain-panel"><h2>{t.demandExample}</h2><div className="table-list"><div><span>{t.fiveDayDemand}</span><strong>{language === 'hi' ? '200 किलो' : '200 kg'}</strong></div><div><span>{t.grade}</span><strong>{t.toBeDecided}</strong></div><div><span>{t.quoteTime}</span><strong>{t.notAvailable}</strong></div></div><p className="notice-line">{t.demandDisclaimer}</p></div></div></div></section>
}

function makeAdminProductDraft(product) {
  const variants = getProductVariants(product)
  return {
    units: (product.purchase_units || [])
      .filter((unit) => unit.variant_id == null)
      .map((unit) => ({ ...unit, price: String(unit.price) })),
    isAvailable: Boolean(product.is_available),
    variants: variants.map((variant) => ({
      ...variant,
      purchase_units: (variant.purchase_units || []).map((unit) => ({ ...unit, price: String(unit.price) })),
    })),
    hasVarieties: variants.length > 0,
  }
}

function AdminView({ t, language, session, verifiedAdminUserId, adminMembershipStatus, adminMembershipError, navigate, onSignOut }) {
  const [products, setProducts] = useState([])
  const [drafts, setDrafts] = useState({})
  const [feedback, setFeedback] = useState({})
  const [loadingState, setLoadingState] = useState('checking')
  const [loadingError, setLoadingError] = useState('')
  const [savingProductId, setSavingProductId] = useState('')
  const [pendingAvailability, setPendingAvailability] = useState({})
  const savingProductIdRef = useRef('')
  const [reloadKey, setReloadKey] = useState(0)
  const [activeSection, setActiveSection] = useState('dashboard')

  useEffect(() => {
    let active = true

    const loadAdminProducts = async () => {
      setLoadingState('checking')
      setLoadingError('')
      if (activeSection !== 'orders') {
        setProducts([])
        setDrafts({})
        setFeedback({})
      }

      if (adminMembershipStatus === 'checking') return
      if (adminMembershipStatus === 'signed-out') {
        setLoadingState('signed-out')
        return
      }
      if (adminMembershipStatus === 'denied') {
        setLoadingState('denied')
        return
      }
      if (adminMembershipStatus === 'error') {
        setLoadingState('error')
        setLoadingError(adminMembershipError || t.adminLoadError)
        return
      }
      if (adminMembershipStatus !== 'verified' || verifiedAdminUserId !== session?.user?.id) {
        setLoadingState('checking')
        return
      }

      try {
        const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
        if (sessionError) throw sessionError
        if (!sessionData.session?.user?.id) {
          if (active) setLoadingState('signed-out')
          return
        }

        const { data: userData, error: userError } = await supabase.auth.getUser()
        if (userError) throw userError
        if (!userData.user || userData.user.id !== sessionData.session.user.id) {
          if (active) setLoadingState('signed-out')
          return
        }

        if (verifiedAdminUserId !== userData.user.id) {
          if (active) setLoadingState('denied')
          return
        }

        if (activeSection === 'orders' || activeSection === 'product-requests') {
          if (active) setLoadingState('ready')
          return
        }

        const loadedProducts = await getAdminProducts()
        if (!active) return
        setProducts(loadedProducts)
        setDrafts(Object.fromEntries(loadedProducts.map((product) => [
          product.id,
          makeAdminProductDraft(product),
        ])))
        setLoadingState('ready')
      } catch (error) {
        console.error('Unable to load admin product management', error)
        if (active) {
          setLoadingState('error')
          setLoadingError(error?.message || t.adminLoadError)
        }
      }
    }

    void loadAdminProducts()
    return () => {
      active = false
    }
  }, [activeSection, adminMembershipError, adminMembershipStatus, reloadKey, session?.user?.id, t.adminLoadError, verifiedAdminUserId])

  const updateDraft = (productId, changes) => {
    setDrafts((current) => ({
      ...current,
      [productId]: { ...current[productId], ...changes },
    }))
    setFeedback((current) => ({ ...current, [productId]: null }))
  }

  const saveProduct = async (product, draftOverride = null) => {
    if (savingProductIdRef.current) {
      setFeedback((current) => ({ ...current, [product.id]: { type: 'error', message: t.adminSaveInProgress } }))
      return
    }
    const draft = draftOverride || drafts[product.id]
    if (!draft) return false
    const persistedVariants = getProductVariants(product)
    const hasPersistedVariants = persistedVariants.length > 0
    const hasDraftVariants = Array.isArray(draft.variants) && draft.variants.length > 0
    const parentUnits = (product.purchase_units || []).filter((unit) => unit.variant_id == null)
    let availabilityError = null
    let savedProduct = null
    const isFirstVarietySave = !hasPersistedVariants && hasDraftVariants
    if (isFirstVarietySave && draft.variants.length !== 1) {
      setFeedback((current) => ({ ...current, [product.id]: { type: 'error', message: t.adminSaveVarietiesOneAtATime } }))
      return false
    }
    if (!hasPersistedVariants && !draft.units?.length && !hasDraftVariants) return false

    savingProductIdRef.current = product.id
    setSavingProductId(product.id)
    setFeedback((current) => ({ ...current, [product.id]: null }))
    try {
      let savedVariants = persistedVariants
      let savedUnits
      if (isFirstVarietySave) {
        const varietyValidation = validateProductVariantDrafts(draft.variants)
        if (varietyValidation.error) throw new Error(varietyValidation.error)
        if (varietyValidation.value[0].id) throw new Error('A new variety draft cannot already have a saved ID.')
        const createdVariant = parentUnits.length > 0
          ? await convertAdminSimpleProductToFirstVariant(product.id, varietyValidation.value[0])
          : await createAdminProductVariant(product.id, varietyValidation.value[0])
        savedVariants = [createdVariant]
        savedUnits = createdVariant.purchase_units || []
      } else if (hasPersistedVariants) {
        const varietyValidation = validateProductVariantDrafts(draft.variants || [])
        if (varietyValidation.error) throw new Error(varietyValidation.error)
        const draftVariantIds = new Set()
        const savedById = new Map()
        const persistedById = new Map(persistedVariants.map((variant) => [variant.id, variant]))

        for (const variant of draft.variants || []) {
          if (!variant.id) continue
          if (!persistedById.has(variant.id)) {
            throw new Error('A draft variety ID does not belong to this product.')
          }
          if (draftVariantIds.has(variant.id)) {
            throw new Error('A variety cannot appear more than once in the saved draft.')
          }
          draftVariantIds.add(variant.id)
        }

        for (const persistedVariant of persistedVariants) {
          if (!draftVariantIds.has(persistedVariant.id)) {
            if (persistedVariant.is_archived) {
              savedById.set(persistedVariant.id, persistedVariant)
            } else {
              const archived = await archiveAdminProductVariant(persistedVariant.id)
              savedById.set(persistedVariant.id, { ...persistedVariant, ...archived })
            }
          }
        }

        for (const variant of draft.variants || []) {
          if (variant.id) {
            const persistedVariant = persistedById.get(variant.id)
            let savedVariant = await updateAdminProductVariant({
              ...variant,
              is_archived: Boolean(persistedVariant.is_archived),
            })
            if (Boolean(variant.is_archived) !== Boolean(persistedVariant.is_archived)) {
              const archiveResult = variant.is_archived
                ? await archiveAdminProductVariant(variant.id)
                : await restoreAdminProductVariant(variant.id)
              savedVariant = { ...savedVariant, ...archiveResult }
            }
            savedById.set(savedVariant.id, savedVariant)
          } else {
            let savedVariant = await createAdminProductVariant(product.id, variant)
            if (variant.is_archived) {
              const archiveResult = await archiveAdminProductVariant(savedVariant.id)
              savedVariant = { ...savedVariant, ...archiveResult }
            }
            savedById.set(savedVariant.id, savedVariant)
          }
        }

        savedVariants = [...savedById.values()].sort((left, right) => (
          Number(left.sort_order ?? 0) - Number(right.sort_order ?? 0)
        ))
        savedUnits = [
          ...parentUnits,
          ...savedVariants.flatMap((variant) => variant.purchase_units || []),
        ]
      } else {
        savedUnits = await saveAdminProductUnits(product.id, draft.units)
        try {
          savedProduct = await updateAdminProductAvailability(product.id, draft.isAvailable)
        } catch (error) {
          availabilityError = error
        }
      }

      if (!isFirstVarietySave && hasPersistedVariants) {
        savedProduct = await updateAdminProductAvailability(product.id, draft.isAvailable)
      }
      const activeUnit = (savedUnits || []).filter((unit) => unit.variant_id == null && unit.is_active).sort((left, right) => left.sort_order - right.sort_order)[0]

      const updatedProduct = {
        ...product,
        ...(savedProduct && typeof savedProduct === 'object' ? savedProduct : {}),
        unit: hasPersistedVariants ? product.unit : activeUnit?.unit_name || product.unit,
        price: hasPersistedVariants ? product.price : activeUnit?.price ?? product.price,
        is_available: isFirstVarietySave ? product.is_available : draft.isAvailable,
        purchase_units: savedUnits,
        variants: savedVariants,
      }
      setProducts((current) => current.map((currentProduct) => {
        if (currentProduct.id !== product.id) return currentProduct
        return updatedProduct
      }))
      setDrafts((current) => ({
        ...current,
        [product.id]: makeAdminProductDraft(updatedProduct),
      }))
      if (availabilityError) {
        setPendingAvailability((current) => ({ ...current, [product.id]: draft.isAvailable }))
        setFeedback((current) => ({
          ...current,
          [product.id]: {
            type: 'error',
            message: `${t.adminPartialSave} ${availabilityError.message || ''}`.trim(),
          },
        }))
      } else {
        setPendingAvailability((current) => {
          const next = { ...current }
          delete next[product.id]
          return next
        })
        setFeedback((current) => ({
          ...current,
          [product.id]: {
            type: 'success',
            message: t.adminSaved,
          },
        }))
      }
      return true
    } catch (error) {
      console.error('Unable to update admin product listing', error)
      const validationMessages = {
        missingNames: t.adminMissingVarietyNames,
        duplicateVarieties: t.adminDuplicateVarieties,
        missingUnits: t.adminVarietyUnitsRequired,
        invalidUnitName: t.adminInvalidVarietyUnit,
        duplicateUnits: t.adminDuplicateVarietyUnits,
        invalidPrice: t.adminInvalidVarietyPrice,
        noActiveUnit: t.adminVarietyActiveUnitRequired,
      }
      const validationMessage = validationMessages[error?.message]
      let detail = validationMessage || error?.message || ''
      if (!validationMessage) {
        try {
          const refreshedProducts = await getAdminProducts()
          const refreshedProduct = refreshedProducts.find((item) => item.id === product.id)
          if (!refreshedProduct) throw new Error('The saved product was not returned during refresh.')
          setProducts((current) => current.map((item) => item.id === product.id ? refreshedProduct : item))
          setDrafts((current) => ({
            ...current,
            [product.id]: makeAdminProductDraft(refreshedProduct),
          }))
        } catch (refreshError) {
          detail = `${detail} ${t.adminRefreshAfterSaveError}${refreshError?.message ? ` ${refreshError.message}` : ''}`
        }
      }
      setFeedback((current) => ({
        ...current,
        [product.id]: {
          type: 'error',
          message: `${t.adminSaveError}${detail ? ` ${detail}` : ''}`,
        },
      }))
      return false
    } finally {
      savingProductIdRef.current = ''
      setSavingProductId('')
    }
  }

  const retryAvailabilitySave = async (product) => {
    if (savingProductIdRef.current) {
      setFeedback((current) => ({ ...current, [product.id]: { type: 'error', message: t.adminSaveInProgress } }))
      return
    }

    const isAvailable = pendingAvailability[product.id]
    if (typeof isAvailable !== 'boolean') return

    savingProductIdRef.current = product.id
    setSavingProductId(product.id)
    setFeedback((current) => ({ ...current, [product.id]: null }))
    try {
      const savedProduct = await updateAdminProductAvailability(product.id, isAvailable)
      const persistedAvailability = typeof savedProduct?.is_available === 'boolean'
        ? savedProduct.is_available
        : isAvailable
      setProducts((current) => current.map((currentProduct) => (
        currentProduct.id === product.id
          ? { ...currentProduct, is_available: persistedAvailability }
          : currentProduct
      )))
      setDrafts((current) => ({
        ...current,
        [product.id]: { ...current[product.id], isAvailable: persistedAvailability },
      }))
      setPendingAvailability((current) => {
        const next = { ...current }
        delete next[product.id]
        return next
      })
      setFeedback((current) => ({ ...current, [product.id]: { type: 'success', message: t.adminSaved } }))
    } catch (error) {
      console.error('Unable to finish admin product availability update', error)
      setFeedback((current) => ({
        ...current,
        [product.id]: {
          type: 'error',
          message: `${t.adminAvailabilityRetryError}${error?.message ? ` ${error.message}` : ''}`,
        },
      }))
    } finally {
      savingProductIdRef.current = ''
      setSavingProductId('')
    }
  }

  const saveProductDetails = async (product, draft) => {
    if (savingProductIdRef.current) {
      setFeedback((current) => ({ ...current, [product.id]: { type: 'error', message: t.adminSaveInProgress } }))
      return false
    }

    savingProductIdRef.current = product.id
    setSavingProductId(product.id)
    setFeedback((current) => ({ ...current, [product.id]: null }))
    let uploadedPath = null
    try {
      if (draft.imageFile) uploadedPath = await uploadProductImage(draft.imageFile)
      const savedRow = await updateAdminProductDetails({
        productId: product.id,
        nameEn: draft.nameEn,
        nameHi: draft.nameHi,
        category: draft.category,
        imagePath: uploadedPath || product.image_url || null,
        isAvailable: draft.isAvailable,
      })
      const updatedProduct = mergeUpdatedProductDetails(product, savedRow)
      setProducts((current) => current.map((item) => item.id === product.id ? updatedProduct : item))
      setDrafts((current) => ({ ...current, [product.id]: makeAdminProductDraft(updatedProduct) }))

      let successMessage = t.adminProductDetailsSaved
      if (uploadedPath && product.image_url && product.image_url !== uploadedPath) {
        try {
          await removeUploadedProductImage(product.image_url)
        } catch (cleanupError) {
          successMessage = `${successMessage} ${t.adminImageCleanupWarning}${cleanupError?.message ? ` ${cleanupError.message}` : ''}`
        }
      }
      setFeedback((current) => ({
        ...current,
        [product.id]: { type: 'success', message: successMessage },
      }))
      return true
    } catch (error) {
      let detail = error?.message || ''
      if (uploadedPath) {
        try {
          await removeUploadedProductImage(uploadedPath)
        } catch (cleanupError) {
          detail = `${detail} ${t.adminImageCleanupWarning}${cleanupError?.message ? ` ${cleanupError.message}` : ''}`
        }
      }
      console.error('Unable to update admin product details', error)
      setFeedback((current) => ({
        ...current,
        [product.id]: { type: 'error', message: `${t.adminProductDetailsSaveError}${detail ? ` ${detail}` : ''}` },
      }))
      return false
    } finally {
      savingProductIdRef.current = ''
      setSavingProductId('')
    }
  }

  const saveParentPurchaseUnits = async (product, units) => {
    if (savingProductIdRef.current) throw new Error(t.adminSaveInProgress)
    savingProductIdRef.current = product.id
    setSavingProductId(product.id)
    setFeedback((current) => ({ ...current, [product.id]: null }))
    try {
      const savedParentUnits = await saveAdminProductUnits(product.id, units)
      const variantUnits = (product.purchase_units || []).filter((unit) => unit.variant_id != null)
      const sortedParentUnits = [...savedParentUnits].sort((left, right) => (
        Number(left.sort_order ?? 0) - Number(right.sort_order ?? 0)
      ))
      const firstActiveUnit = sortedParentUnits.find((unit) => unit.is_active)
      const updatedProduct = {
        ...product,
        unit: firstActiveUnit?.unit_name || product.unit,
        price: firstActiveUnit?.price ?? product.price,
        purchase_units: [...sortedParentUnits, ...variantUnits],
      }
      setProducts((current) => current.map((item) => item.id === product.id ? updatedProduct : item))
      const refreshedDraft = makeAdminProductDraft(updatedProduct)
      setDrafts((current) => {
        const existingDraft = current[product.id]
        return {
          ...current,
          [product.id]: existingDraft
            ? { ...existingDraft, units: refreshedDraft.units }
            : refreshedDraft,
        }
      })
      return sortedParentUnits
    } catch (error) {
      console.error('Unable to save parent purchase units', error)
      throw error
    } finally {
      savingProductIdRef.current = ''
      setSavingProductId('')
    }
  }

  const saveSingleVariant = async (product, variantDraft, reportFeedback = false) => {
    if (savingProductIdRef.current) throw new Error(t.adminSaveInProgress)
    savingProductIdRef.current = product.id
    setSavingProductId(product.id)
    if (reportFeedback) setFeedback((current) => ({ ...current, [product.id]: null }))
    try {
      const existingVariants = getProductVariants(product)
      const hasParentUnits = (product.purchase_units || []).some((unit) => unit.variant_id == null)
      const isFirstVarietyConversion = !variantDraft.id && existingVariants.length === 0 && hasParentUnits
      const savedVariant = await saveAdminProductVariant(product, variantDraft, {
        update: updateAdminProductVariant,
        convert: convertAdminSimpleProductToFirstVariant,
        create: createAdminProductVariant,
      })
      const otherUnits = (product.purchase_units || []).filter((unit) => (
        unit.variant_id !== savedVariant.id
        && !(isFirstVarietyConversion && unit.variant_id == null)
      ))
      const variantsById = new Map(getProductVariants(product).map((variant) => [variant.id, variant]))
      variantsById.set(savedVariant.id, savedVariant)
      const updatedVariants = [...variantsById.values()].sort((left, right) => (
        Number(left.sort_order ?? 0) - Number(right.sort_order ?? 0)
      ))
      const updatedProduct = {
        ...product,
        variants: updatedVariants,
        purchase_units: [...otherUnits, ...(savedVariant.purchase_units || [])],
      }
      setProducts((current) => current.map((item) => item.id === product.id ? updatedProduct : item))
      const refreshedDraft = makeAdminProductDraft(updatedProduct)
      setDrafts((current) => {
        const existingDraft = current[product.id]
        if (!existingDraft) return { ...current, [product.id]: refreshedDraft }

        const existingVariants = existingDraft.variants || []
        let savedIndex = existingVariants.findIndex((variant) => variant.id === savedVariant.id)
        if (savedIndex < 0 && !variantDraft.id) {
          savedIndex = existingVariants.findIndex((variant) => (
            !variant.id
            && variant.name_en === variantDraft.name_en
            && variant.name_hi === variantDraft.name_hi
            && variant.sort_order === variantDraft.sort_order
          ))
        }
        const updatedVariants = existingVariants.slice()
        if (savedIndex < 0) updatedVariants.push(savedVariant)
        else updatedVariants[savedIndex] = savedVariant

        return {
          ...current,
          [product.id]: { ...existingDraft, variants: updatedVariants, hasVarieties: true },
        }
      })
      if (reportFeedback) {
        setFeedback((current) => ({ ...current, [product.id]: { type: 'success', message: t.adminVarietySaved } }))
      }
      return savedVariant
    } catch (error) {
      console.error('Unable to save variety or its purchase units', error)
      if (reportFeedback) {
        setFeedback((current) => ({ ...current, [product.id]: { type: 'error', message: `${t.adminVarietySaveError} ${error?.message || ''}` } }))
      }
      throw error
    } finally {
      savingProductIdRef.current = ''
      setSavingProductId('')
    }
  }

  const setProductArchived = async (product, isArchived) => {
    if (savingProductIdRef.current) {
      setFeedback((current) => ({ ...current, [product.id]: { type: 'error', message: t.adminSaveInProgress } }))
      return
    }
    savingProductIdRef.current = product.id
    setSavingProductId(product.id)
    setFeedback((current) => ({ ...current, [product.id]: null }))
    try {
      const savedProduct = isArchived
        ? await archiveProductListing(product.id)
        : await restoreProductListing(product.id)
      const savedRow = savedProduct && typeof savedProduct === 'object' && !Array.isArray(savedProduct)
        && (!savedProduct.id || savedProduct.id === product.id)
        ? savedProduct
        : null
      const archivedValue = typeof savedRow?.is_archived === 'boolean' ? savedRow.is_archived : isArchived

      setProducts((current) => current.map((currentProduct) => currentProduct.id === product.id
        ? { ...currentProduct, is_archived: archivedValue }
        : currentProduct))
      setFeedback((current) => ({
        ...current,
        [product.id]: {
          type: 'success',
          message: archivedValue ? t.adminArchived : t.adminRestored,
        },
      }))
      setActiveSection(archivedValue ? 'archived-products' : 'products')
    } catch (error) {
      console.error(`Unable to ${isArchived ? 'archive' : 'restore'} admin product`, error)
      setFeedback((current) => ({
        ...current,
        [product.id]: {
          type: 'error',
          message: `${isArchived ? t.adminArchiveError : t.adminRestoreError}${error?.message ? ` ${error.message}` : ''}`,
        },
      }))
    } finally {
      savingProductIdRef.current = ''
      setSavingProductId('')
    }
  }

  if (loadingState === 'checking' || (loadingState === 'ready' && verifiedAdminUserId !== session?.user?.id)) {
    return <section className="page-section"><div className="content-width narrow-content"><div className="empty-state"><h1>{t.adminTitle}</h1><p className="notice-line">{t.adminCheckingAccess}</p></div></div></section>
  }

  if (loadingState === 'signed-out') {
    return <section className="page-section"><div className="content-width narrow-content"><div className="page-heading"><div><p className="section-kicker">{t.adminProcurement}</p><h1>{t.adminTitle}</h1></div></div><div className="empty-state"><h2>{t.adminLoginRequired}</h2><button className="primary-button" type="button" onClick={() => navigate('login')}>{t.goToLogin}</button></div></div></section>
  }

  if (loadingState === 'denied') {
    return <section className="page-section"><div className="content-width narrow-content"><div className="page-heading"><div><p className="section-kicker">{t.adminProcurement}</p><h1>{t.adminTitle}</h1></div></div><div className="empty-state"><h2>{t.adminAccessDenied}</h2><p>{t.adminAccessDeniedText}</p></div></div></section>
  }

  if (loadingState === 'error') {
    return <section className="page-section"><div className="content-width narrow-content"><div className="page-heading"><div><p className="section-kicker">{t.adminProcurement}</p><h1>{t.adminTitle}</h1></div></div><div className="empty-state"><h2>{t.adminLoadError}</h2><p className="auth-feedback error" role="alert">{loadingError}</p><button className="secondary-button" type="button" onClick={() => setReloadKey((current) => current + 1)}>{t.retry}</button></div></div></section>
  }

  const addCreatedProduct = (product) => {
    const activeProduct = { ...product, is_archived: false }
    setProducts((current) => [...current, activeProduct].sort((left, right) => left.name_en.localeCompare(right.name_en)))
    setDrafts((current) => ({
      ...current,
      [activeProduct.id]: makeAdminProductDraft(activeProduct),
    }))
  }

  return (
    <AdminWorkspace
      activeSection={activeSection}
      addCreatedProduct={addCreatedProduct}
      drafts={drafts}
      feedback={feedback}
      language={language}
      onSignOut={onSignOut}
      products={products}
      pendingAvailability={pendingAvailability}
      retryAvailabilitySave={retryAvailabilitySave}
      saveProduct={saveProduct}
      saveProductDetails={saveProductDetails}
      saveParentPurchaseUnits={saveParentPurchaseUnits}
      saveSingleVariant={saveSingleVariant}
      setProductArchived={setProductArchived}
      savingProductId={savingProductId}
      session={session}
      setActiveSection={setActiveSection}
      t={t}
      updateDraft={updateDraft}
    />
  )
}

function AdminWorkspace({ activeSection, addCreatedProduct, drafts, feedback, language, onSignOut, products, pendingAvailability, retryAvailabilitySave, saveProduct, saveProductDetails, saveParentPurchaseUnits, saveSingleVariant, setProductArchived, savingProductId, session, setActiveSection, t, updateDraft }) {
  const archivedView = activeSection === 'archived-products'
  const sections = [
    { id: 'dashboard', label: t.adminDashboard },
    { id: 'orders', label: t.adminOrdersNavigation },
    { id: 'product-requests', label: t.adminProductRequestsNavigation },
    { id: 'products', label: t.adminProductsNavigation },
    { id: 'archived-products', label: t.adminArchivedProducts },
    { id: 'add-product', label: t.adminAddProductNavigation },
  ]
  const sectionTitle = activeSection === 'orders'
    ? t.adminOrdersTitle
    : sections.find(({ id }) => id === activeSection)?.label || t.adminDashboard

  return (
    <div className="admin-workspace">
      <header className="admin-topbar">
        <a className="admin-brand" href="#admin"><span>Navira</span><strong>Admin</strong></a>
        <div className="admin-identity">
          <span className="admin-role-label">{t.adminAdministrator}</span>
          <span className="admin-user-name">{session?.user?.user_metadata?.full_name || session?.user?.email}</span>
          <button className="admin-signout" type="button" onClick={onSignOut}>{t.adminSignOut}</button>
        </div>
      </header>
      <div className="admin-workspace-body">
        <nav className="admin-sidebar" aria-label={t.adminNavigation}>
          {sections.map(({ id, label }) => (
            <button key={id} type="button" className={activeSection === id ? 'active' : ''} aria-current={activeSection === id ? 'page' : undefined} onClick={() => setActiveSection(id)}>
              {label}
            </button>
          ))}
        </nav>
        <section className="admin-main">
          {(activeSection === 'products' || archivedView)
            ? <div className="admin-products-page-heading">
              <div>
                <p className="section-kicker">{t.adminWorkspaceLabel}</p>
                <h1>{archivedView ? t.adminArchivedProducts : t.adminProductsNavigation}</h1>
                <p>{archivedView ? t.adminArchivedDescription : t.adminDescription}</p>
              </div>
              {!archivedView && <button className="primary-button" type="button" onClick={() => setActiveSection('add-product')}>{t.adminAddProductNavigation}</button>}
            </div>
            : <div className="admin-main-heading">
              <p className="section-kicker">{t.adminWorkspaceLabel}</p>
              <h1>{sectionTitle}</h1>
            </div>}
          {activeSection === 'dashboard' && <AdminDashboard products={products} t={t} />}
          {activeSection === 'orders' && <AdminOrders language={language} t={t} />}
          {activeSection === 'product-requests' && <AdminProductRequests language={language} t={t} />}
          {(activeSection === 'products' || archivedView) && (
            <AdminProductsWorkspace
              key={archivedView ? 'archived-products' : 'active-products'}
              archivedView={archivedView}
              drafts={drafts}
              feedback={feedback}
              language={language}
              products={products}
              pendingAvailability={pendingAvailability}
              retryAvailabilitySave={retryAvailabilitySave}
              saveProduct={saveProduct}
              saveProductDetails={saveProductDetails}
              saveParentPurchaseUnits={saveParentPurchaseUnits}
              saveSingleVariant={saveSingleVariant}
              savingProductId={savingProductId}
              setProductArchived={setProductArchived}
              t={t}
              updateDraft={updateDraft}
            />
          )}
          {activeSection === 'add-product' && <AdminCreateProductForm language={language} t={t} onCreated={addCreatedProduct} />}
        </section>
      </div>
    </div>
  )
}

function AdminProductsWorkspace({ archivedView, drafts, feedback, language, products, pendingAvailability, retryAvailabilitySave, saveProduct, saveProductDetails, saveParentPurchaseUnits, saveSingleVariant, savingProductId, setProductArchived, t, updateDraft }) {
  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState(archivedView ? 'archived' : 'active')
  const [page, setPage] = useState(0)
  const [selectedProductId, setSelectedProductId] = useState('')
  const [selectedTab, setSelectedTab] = useState('varieties')
  const [varietyStatusFilter, setVarietyStatusFilter] = useState('active')
  const [expandedVarietyKey, setExpandedVarietyKey] = useState('')
  const [editingVarietyKey, setEditingVarietyKey] = useState('')
  const [productEditorOpen, setProductEditorOpen] = useState(false)
  const [productEditDraft, setProductEditDraft] = useState(null)
  const pageSize = 7

  const categories = [...new Set(products.map((product) => product.category).filter(Boolean))]
  const editableCategories = [
    { value: 'Vegetables', label: t.vegetables },
    { value: 'Fruits', label: t.fruits },
    { value: 'Leafy Greens', label: t.adminCategoryLeafyGreens },
    { value: 'Roots & Tubers', label: t.adminCategoryRootsTubers },
    { value: 'Exotics', label: t.adminCategoryExotics },
    { value: 'Seasonal', label: t.adminCategorySeasonal },
  ]
  const normalizedSearch = search.trim().toLocaleLowerCase()
  const filteredProducts = products.filter((product) => {
    const matchesSearch = `${product.name_en || ''} ${product.name_hi || ''}`.toLocaleLowerCase().includes(normalizedSearch)
    const matchesCategory = categoryFilter === 'all' || product.category === categoryFilter
    const matchesStatus = statusFilter === 'all'
      || (statusFilter === 'active' && !product.is_archived)
      || (statusFilter === 'archived' && product.is_archived)
    return matchesSearch && matchesCategory && matchesStatus
  })
  const pageCount = Math.max(1, Math.ceil(filteredProducts.length / pageSize))
  const currentPage = Math.min(page, pageCount - 1)
  const pageProducts = filteredProducts.slice(currentPage * pageSize, (currentPage + 1) * pageSize)
  const selectedProduct = pageProducts.find((product) => product.id === selectedProductId) || pageProducts[0] || null
  const product = selectedProduct
  const selectedDraft = selectedProduct
    ? drafts[selectedProduct.id] || makeAdminProductDraft(selectedProduct)
    : null
  const persistedVariants = selectedProduct ? getProductVariants(selectedProduct) : []
  const variants = selectedDraft?.variants || persistedVariants
  const parentUnits = (selectedProduct?.purchase_units || []).filter((unit) => unit.variant_id == null)
  const hasUnsavedVarieties = variants.some((variant) => !variant.id)
  const visibleVariants = variants.filter((variant) => (
    varietyStatusFilter === 'all'
    || (varietyStatusFilter === 'active' && !variant.is_archived)
    || (varietyStatusFilter === 'archived' && variant.is_archived)
  ))
  const productIsArchived = Boolean(selectedProduct?.is_archived)
  const saving = selectedProduct && savingProductId === selectedProduct.id
  const productFeedback = selectedProduct ? feedback[selectedProduct.id] : null
  const totalSavedVarieties = persistedVariants.length
  const start = filteredProducts.length ? currentPage * pageSize + 1 : 0
  const end = Math.min((currentPage + 1) * pageSize, filteredProducts.length)

  const selectProduct = (product) => {
    setSelectedProductId(product.id)
    setSelectedTab('varieties')
    setVarietyStatusFilter('active')
    setExpandedVarietyKey('')
    setEditingVarietyKey('')
  }

  const updateSelectedVariants = (nextVariants) => {
    if (!selectedProduct) return
    updateDraft(selectedProduct.id, {
      variants: nextVariants.map((variant, sortOrder) => ({ ...variant, sort_order: sortOrder })),
      hasVarieties: true,
    })
  }

  const updateOneVariant = (index, changes) => {
    updateSelectedVariants(updateProductVariantDraft(variants, index, changes))
  }

  const addVariety = () => {
    if (!selectedProduct || productIsArchived || saving) return
    const nextVariants = appendProductVariantDraft(
    variants,
    persistedVariants.length === 0 ? parentUnits : [],
    )
    updateSelectedVariants(nextVariants)
    const newKey = `draft-${nextVariants.length - 1}`
    setVarietyStatusFilter('all')
    setExpandedVarietyKey(newKey)
    setEditingVarietyKey(newKey)
  }

  const cancelVarietyDraft = (index) => {
    if (!selectedProduct) return
    const nextVariants = removeProductVariantDraft(variants, index)
    updateDraft(selectedProduct.id, {
      variants: nextVariants,
      hasVarieties: persistedVariants.length > 0 || nextVariants.length > 0,
    })
    setExpandedVarietyKey('')
    setEditingVarietyKey('')
  }

  const archiveOrRestoreVariety = async (index, isArchived) => {
    const message = isArchived ? t.adminConfirmArchiveVariety : t.adminConfirmRestoreVariety
    if (!window.confirm(message)) return

    const nextVariants = updateProductVariantDraft(variants, index, { is_archived: isArchived })
    const nextDraft = { ...selectedDraft, variants: nextVariants, hasVarieties: true }
    updateDraft(selectedProduct.id, { variants: nextVariants, hasVarieties: true })
    const saved = await saveProduct(selectedProduct, nextDraft)
    if (saved) {
      setEditingVarietyKey('')
      setExpandedVarietyKey('')
      setVarietyStatusFilter(isArchived ? 'archived' : 'active')
    }
  }

  const saveVariety = async (index) => {
    if (!selectedProduct) return
    try {
      await saveSingleVariant(selectedProduct, variants[index], true)
      setEditingVarietyKey('')
    } catch {
      // The save callback records the failure for the selected product.
    }
  }

  const saveParentUnits = (units) => saveParentPurchaseUnits(selectedProduct, units)
  const saveVariantUnits = (variant, units) => saveSingleVariant(selectedProduct, {
    ...variant,
    purchase_units: units,
  }).then((savedVariant) => savedVariant.purchase_units || [])

  const updateUnitInVariety = (variantIndex, units) => {
    updateOneVariant(variantIndex, {
      purchase_units: units.map((unit, unitOrder) => ({ ...unit, sort_order: unitOrder })),
    })
  }

  const confirmProductArchiveChange = (isArchived) => {
    if (!selectedProduct) return
    const message = isArchived ? t.adminConfirmArchive : t.adminConfirmRestore
    if (window.confirm(message)) void setProductArchived(selectedProduct, isArchived)
  }

  const openProductEditor = () => {
    if (!selectedProduct) return
    setProductEditDraft({
      nameEn: selectedProduct.name_en || '',
      nameHi: selectedProduct.name_hi || '',
      category: selectedProduct.category || '',
      imageFile: null,
      isAvailable: Boolean(selectedProduct.is_available),
    })
    setProductEditorOpen(true)
  }

  const closeProductEditor = () => {
    if (saving) return
    setProductEditorOpen(false)
    setProductEditDraft(null)
  }

  const submitProductEditor = async (event) => {
    event.preventDefault()
    if (!selectedProduct || !productEditDraft) return
    const saved = await saveProductDetails(selectedProduct, productEditDraft)
    if (saved) {
      setProductEditorOpen(false)
      setProductEditDraft(null)
    }
  }

  return (
    <section className="admin-products-workspace" aria-label={t.adminProductsNavigation}>
      <aside className="admin-products-list-panel">
        <div className="admin-products-filters">
          <label className="admin-product-search-field">
            <span className="visually-hidden">{t.adminSearchProducts}</span>
            <input type="search" value={search} onChange={(event) => { setSearch(event.target.value); setPage(0) }} placeholder={t.adminSearchProducts} />
          </label>
          <label>{t.adminFilterCategory}
            <select value={categoryFilter} onChange={(event) => { setCategoryFilter(event.target.value); setPage(0) }}>
              <option value="all">{t.adminFilterAll}</option>
              {categories.map((category) => <option key={category} value={category}>{getAdminCategoryLabel(category, t)}</option>)}
            </select>
          </label>
          <label>{t.adminStatusFilter}
            <select value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(0) }}>
              <option value="active">{t.adminStatusActive}</option>
              <option value="archived">{t.adminStatusArchived}</option>
              <option value="all">{t.adminStatusAll}</option>
            </select>
          </label>
        </div>
        <div className="admin-products-list" aria-label={t.adminProductsNavigation}>
          {pageProducts.map((product) => {
            const productVariants = getProductVariants(product)
            const selected = selectedProduct?.id === product.id
            return (
              <button
                className={`admin-product-list-item${selected ? ' selected' : ''}`}
                type="button"
                key={product.id}
                aria-pressed={selected}
                onClick={() => selectProduct(product)}
              >
                <ProductImage product={product} imageClassName="admin-product-list-image" placeholderClassName="admin-product-list-image" language={language} />
                <span className="admin-product-list-copy">
                  <strong>{product.name_en || product.name_hi}</strong>
                  {product.name_en && product.name_hi && <span>{product.name_hi}</span>}
                  <small>{t.adminVarietyCount.replace('{count}', String(productVariants.length))}</small>
                </span>
                <span className={`admin-status-pill${product.is_archived || !product.is_available ? ' inactive' : ''}`}>
                  {product.is_archived ? t.adminArchivedStatus : product.is_available ? t.adminStatusActive : t.adminUnavailable}
                </span>
              </button>
            )
          })}
          {!pageProducts.length && <p className="admin-list-empty">{filteredProducts.length ? t.adminNoFilterResults : t.adminNoProducts}</p>}
        </div>
        <div className="admin-products-pagination">
          <span>{t.adminShowingProducts.replace('{start}', String(start)).replace('{end}', String(end)).replace('{total}', String(filteredProducts.length))}</span>
          <button type="button" aria-label={t.adminPreviousPage} onClick={() => setPage((value) => Math.max(0, value - 1))} disabled={currentPage === 0}>‹</button>
          <strong>{currentPage + 1}</strong>
          <button type="button" aria-label={t.adminNextPage} onClick={() => setPage((value) => Math.min(pageCount - 1, value + 1))} disabled={currentPage >= pageCount - 1}>›</button>
        </div>
      </aside>

      {selectedProduct ? (
        <article className="admin-product-detail-panel">
          <header className="admin-product-detail-heading">
            <ProductImage product={selectedProduct} imageClassName="admin-product-detail-image" placeholderClassName="admin-product-detail-image" language={language} />
            <div className="admin-product-detail-title">
              <h2>{selectedProduct.name_en || selectedProduct.name_hi} / {selectedProduct.name_hi || selectedProduct.name_en}</h2>
              <p>{t.adminCategory}: {selectedProduct.category || '—'}</p>
              <span className={`admin-status-pill${productIsArchived || !selectedProduct.is_available ? ' inactive' : ''}`}>
                {productIsArchived ? t.adminArchivedStatus : selectedProduct.is_available ? t.adminStatusActive : t.adminUnavailable}
              </span>
            </div>
            <div className="admin-product-detail-actions">
              <button className="secondary-button" type="button" onClick={openProductEditor} disabled={productIsArchived || saving}>
                {t.adminEditProduct}
              </button>
              <button className={productIsArchived ? 'secondary-button' : 'text-button danger-button'} type="button" onClick={() => confirmProductArchiveChange(!productIsArchived)} disabled={saving}>
                {productIsArchived ? t.adminRestoreProduct : t.adminArchiveProduct}
              </button>
            </div>
          </header>

          <div className="admin-product-tabs" role="tablist" aria-label={t.adminProductDetails}>
            {[
              ['varieties', t.adminTabVarieties],
              ['details', t.adminTabDetails],
              ['images', t.adminTabImages],
            ].map(([tab, label]) => (
              <button key={tab} type="button" role="tab" aria-selected={selectedTab === tab} onClick={() => setSelectedTab(tab)}>
                {label}
              </button>
            ))}
          </div>

          {selectedTab === 'varieties' && (
            <section className="admin-product-tab-content" role="tabpanel">
              <div className="admin-varieties-heading">
                <div>
                  <h3>{t.adminProductVarieties} ({t.adminVarietyCount.replace('{count}', String(totalSavedVarieties))})</h3>
                  <p>{t.adminVarietiesOptional}</p>
                </div>
                <button className="primary-button" type="button" onClick={addVariety} disabled={productIsArchived || saving || (!persistedVariants.length && hasUnsavedVarieties)}>
                  + {t.adminAddVariety}
                </button>
              </div>
              {persistedVariants.length === 0 && <div className="admin-simple-product-note">
                  <p>{t.adminProductTypeSimple}</p>
                  {!parentUnits.length && hasUnsavedVarieties && <p>{t.adminSaveVarietiesOneAtATime}</p>}
                </div>}
              {variants.length > 0 && <>
                  <label className="admin-variety-status-filter">{t.adminStatusFilter}
                    <select value={varietyStatusFilter} onChange={(event) => setVarietyStatusFilter(event.target.value)}>
                      <option value="active">{t.adminStatusActive}</option>
                      <option value="archived">{t.adminStatusArchived}</option>
                      <option value="all">{t.adminStatusAll}</option>
                    </select>
                  </label>
                  <div className="admin-detail-variety-list">
                    {visibleVariants.map((variant) => {
                      const index = variants.indexOf(variant)
                      const variantKey = variant.id || `draft-${index}`
                      const expanded = expandedVarietyKey === variantKey
                      const editing = editingVarietyKey === variantKey
                      const units = variant.purchase_units || []
                      return (
                        <article className={`admin-detail-variety${variant.is_archived ? ' archived' : ''}`} key={variantKey}>
                          <div className="admin-detail-variety-header">
                            <ProductImage product={selectedProduct} imageClassName="admin-detail-variety-image" placeholderClassName="admin-detail-variety-image" language={language} />
                            <div className="admin-detail-variety-name">
                              <strong>{variant.name_en || t.adminVariety}</strong>
                              <span>{variant.name_hi || '—'}</span>
                            </div>
                            <label className="admin-availability-switch">
                              <span className="visually-hidden">{t.adminVarietyAvailable}: {variant.name_en}</span>
                              <input type="checkbox" checked={Boolean(variant.is_available)} onChange={(event) => updateOneVariant(index, { is_available: event.target.checked })} disabled={saving || productIsArchived || Boolean(variant.is_archived)} />
                            </label>
                            <button className="secondary-button admin-variety-edit-button" type="button" onClick={() => {
                              setExpandedVarietyKey(variantKey)
                              setEditingVarietyKey(editing ? '' : variantKey)
                            }} disabled={saving || productIsArchived}>
                              {editing ? t.cancel : t.adminEditVariety}
                            </button>
                            <details className="admin-variety-actions-menu">
                              <summary aria-label={`${t.adminStatusColumn}: ${variant.name_en}`}>⋮</summary>
                              {!variant.id && <button type="button" onClick={() => cancelVarietyDraft(index)} disabled={saving}>{t.adminRemoveUnsavedVariety}</button>}
                              {variant.id && <button type="button" onClick={() => void archiveOrRestoreVariety(index, !variant.is_archived)} disabled={saving || productIsArchived}>
                                {variant.is_archived ? t.adminRestoreVariety : t.adminArchiveVariety}
                              </button>}
                            </details>
                            <button className="admin-variety-expand-button" type="button" aria-expanded={expanded} aria-label={`${expanded ? t.adminCollapseVariety : t.adminExpandVariety}: ${variant.name_en}`} onClick={() => setExpandedVarietyKey(expanded ? '' : variantKey)}>
                              {expanded ? '⌃' : '⌄'}
                            </button>
                          </div>
                          {expanded && <div className="admin-detail-variety-expanded">
                            {editing && <p className="admin-variety-schema-note">{t.adminVarietyMetadataUnsupported}</p>}
                            {editing && <div className="admin-variety-name-fields">
                              <label>{t.adminNameEnglish}<input maxLength="100" value={variant.name_en || ''} onChange={(event) => updateOneVariant(index, { name_en: event.target.value })} disabled={saving || productIsArchived} /></label>
                              <label>{t.adminNameHindi}<input maxLength="100" value={variant.name_hi || ''} onChange={(event) => updateOneVariant(index, { name_hi: event.target.value })} disabled={saving || productIsArchived} /></label>
                            </div>}
                            {editing && !variant.id
                              ? <AdminVariantPurchaseUnitEditor units={units} disabled={saving || productIsArchived} t={t} onChange={(nextUnits) => updateUnitInVariety(index, nextUnits)} />
                              : !variant.id
                                ? <table className="admin-variety-purchase-table">
                                <thead><tr><th>{t.adminPurchaseUnitColumn}</th><th>{t.adminPriceColumn}</th><th>{t.adminStatusColumn}</th></tr></thead>
                                <tbody>{units.map((unit) => <tr key={unit.id || `${unit.unit_name}-${unit.sort_order}`}>
                                  <td>{unit.unit_name}</td>
                                  <td>{formatPrice(unit.price, language)} / {unit.unit_name}</td>
                                  <td><span className={`admin-status-pill${unit.is_active ? '' : ' inactive'}`}>{unit.is_active ? t.adminStatusActive : t.adminUnitInactive}</span></td>
                                </tr>)}</tbody>
                                </table>
                                : <AdminManagePricesAndUnits
                                  key={`${selectedProduct.id}-${variant.id}`}
                                  units={units}
                                  disabled={saving || productIsArchived || Boolean(variant.is_archived)}
                                  language={language}
                                  t={t}
                                  onSave={(nextUnits) => saveVariantUnits(variant, nextUnits)}
                                />}
                            {editing && <div className="admin-detail-variety-footer">
                              <label className="checkbox-label"><input type="checkbox" checked={Boolean(variant.is_available)} onChange={(event) => updateOneVariant(index, { is_available: event.target.checked })} disabled={saving || productIsArchived || Boolean(variant.is_archived)} />{t.adminVarietyAvailable}</label>
                              {!variant.id && <button className="text-button" type="button" onClick={() => cancelVarietyDraft(index)} disabled={saving}>{t.adminCancelVariety}</button>}
                              <button
                                className="primary-button"
                                type="button"
                                onClick={() => void saveVariety(index)}
                                disabled={saving || productIsArchived}
                              >{saving ? t.adminSaving : variant.id ? t.adminSaveVariety : t.adminSave}</button>
                            </div>}
                          </div>}
                        </article>
                      )
                    })}
                    {!visibleVariants.length && <p className="admin-list-empty">{t.adminNoVarietiesForFilter}</p>}
                  </div>
                </>}
              {productFeedback && <p className={`auth-feedback ${productFeedback.type}`} role={productFeedback.type === 'error' ? 'alert' : 'status'}>{productFeedback.message}</p>}
              {Object.prototype.hasOwnProperty.call(pendingAvailability, selectedProduct.id) && <>
                <span className="visually-hidden">{productFeedback?.type === 'error' ? productFeedback.message : t.adminPartialSave}</span>
                <button className="secondary-button" type="button" onClick={() => retryAvailabilitySave(product)} disabled={saving}>{t.adminRetryAvailability}</button>
              </>}
            </section>
          )}

          {selectedTab === 'details' && selectedDraft && <section className="admin-product-tab-content" role="tabpanel">
            <div className="admin-product-details-grid">
              <div><span>{t.adminNameEnglish}</span><strong>{selectedProduct.name_en || '—'}</strong></div>
              <div><span>{t.adminNameHindi}</span><strong>{selectedProduct.name_hi || '—'}</strong></div>
              <div><span>{t.adminCategory}</span><strong>{selectedProduct.category || '—'}</strong></div>
              <div><span>{t.adminAvailability}</span><strong>{selectedProduct.is_available ? t.adminStatusActive : t.adminUnavailable}</strong></div>
            </div>
            <p className="notice-line">{t.adminDetailsEditHint}</p>
            {persistedVariants.length > 0
              ? <p className="notice-line">{t.adminParentUnitsRemainLabel}</p>
              : <AdminManagePricesAndUnits
                key={`${selectedProduct.id}-parent-units`}
                units={parentUnits}
                disabled={saving || productIsArchived}
                language={language}
                t={t}
                onSave={saveParentUnits}
              />}
            {productFeedback && <p className={`auth-feedback ${productFeedback.type}`} role={productFeedback.type === 'error' ? 'alert' : 'status'}>{productFeedback.message}</p>}
          </section>}

          {selectedTab === 'images' && <section className="admin-product-tab-content" role="tabpanel">
            {selectedProduct.image_url
              ? <ProductImage product={selectedProduct} imageClassName="admin-product-gallery-image" placeholderClassName="admin-product-gallery-image" language={language} />
              : <p className="admin-list-empty">{t.adminProductImageUnavailable}</p>}
          </section>}
          {productEditorOpen && productEditDraft && <div className="admin-product-modal-backdrop" onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeProductEditor()
          }}>
            <form className="admin-product-edit-modal" role="dialog" aria-modal="true" aria-labelledby="admin-product-edit-title" onSubmit={submitProductEditor}>
              <div className="admin-product-modal-heading">
                <div><p className="section-kicker">{t.adminProductsNavigation}</p><h2 id="admin-product-edit-title">{t.adminEditProduct}</h2></div>
                <button className="admin-modal-close" type="button" aria-label={t.cancel} onClick={closeProductEditor} disabled={saving}>×</button>
              </div>
              <div className="admin-product-edit-fields">
                <label>{t.adminNameEnglish}<input autoFocus maxLength="200" value={productEditDraft.nameEn} onChange={(event) => setProductEditDraft((current) => ({ ...current, nameEn: event.target.value }))} required disabled={saving} /></label>
                <label>{t.adminNameHindi}<input maxLength="200" value={productEditDraft.nameHi} onChange={(event) => setProductEditDraft((current) => ({ ...current, nameHi: event.target.value }))} required disabled={saving} /></label>
                <label>{t.adminCategory}
                  <select value={productEditDraft.category} onChange={(event) => setProductEditDraft((current) => ({ ...current, category: event.target.value }))} required disabled={saving}>
                    {!editableCategories.some(({ value }) => value === productEditDraft.category) && <option value={productEditDraft.category}>{productEditDraft.category}</option>}
                    <option value="">{t.adminSelectCategory}</option>
                    {editableCategories.map((category) => <option key={category.value} value={category.value}>{category.label}</option>)}
                  </select>
                </label>
                <label className="admin-product-edit-image">{t.adminProductImage}
                  <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setProductEditDraft((current) => ({ ...current, imageFile: event.target.files?.[0] || null }))} disabled={saving} />
                  <span className="notice-line">{productEditDraft.imageFile?.name || (selectedProduct.image_url ? t.adminReplaceImageHint : t.adminOptionalImage)}</span>
                  {selectedProduct.image_url && <ProductImage product={selectedProduct} imageClassName="admin-product-edit-image-preview" placeholderClassName="admin-product-edit-image-preview" language={language} />}
                </label>
                <label className="checkbox-label admin-product-edit-availability"><input type="checkbox" checked={productEditDraft.isAvailable} onChange={(event) => setProductEditDraft((current) => ({ ...current, isAvailable: event.target.checked }))} disabled={saving} />{t.adminAvailable}</label>
              </div>
              {productFeedback && <p className={`auth-feedback ${productFeedback.type}`} role={productFeedback.type === 'error' ? 'alert' : 'status'}>{productFeedback.message}</p>}
              <div className="admin-product-modal-actions">
                <button className="secondary-button" type="button" onClick={closeProductEditor} disabled={saving}>{t.cancel}</button>
                <button className="primary-button" type="submit" disabled={saving}>{saving ? t.adminSaving : t.adminSave}</button>
              </div>
            </form>
          </div>}
        </article>
      ) : <div className="admin-product-detail-panel admin-product-detail-empty"><p>{t.adminNoFilterResults}</p></div>}
    </section>
  )
}

function AdminPurchaseUnitEditor({ units, disabled, t, onChange }) {
  const updateUnit = (index, changes) => {
    onChange(units.map((unit, unitIndex) => unitIndex === index ? { ...unit, ...changes } : unit))
  }
  const moveUnit = (index, direction) => {
    const targetIndex = index + direction
    if (targetIndex < 0 || targetIndex >= units.length) return
    const nextUnits = [...units]
    ;[nextUnits[index], nextUnits[targetIndex]] = [nextUnits[targetIndex], nextUnits[index]]
    onChange(nextUnits)
  }
  const addUnit = () => onChange([...units, { unit_name: '', price: '', is_active: true }])

  return <div className="admin-unit-editor">
    <h3>{t.adminUnitPrices}</h3>
    {units.map((unit, index) => <div className={`admin-unit-row${unit.is_active ? '' : ' inactive'}`} key={unit.id || `new-unit-${index}`}>
      <label>{t.adminUnitName}<input type="text" maxLength="40" value={unit.unit_name || ''} onChange={(event) => updateUnit(index, { unit_name: event.target.value })} disabled={disabled} required /></label>
      <label>{t.adminIndependentPrice}<input type="number" min="0.01" max="10000000" step="0.01" value={unit.price ?? ''} onChange={(event) => updateUnit(index, { price: event.target.value })} disabled={disabled} required /></label>
      <label className="checkbox-label admin-unit-active"><input type="checkbox" checked={Boolean(unit.is_active)} onChange={(event) => updateUnit(index, { is_active: event.target.checked })} disabled={disabled} />{t.adminUnitActive}</label>
      <div className="admin-unit-order-controls">
        <button type="button" title={t.adminMoveUnitUp} aria-label={`${t.adminMoveUnitUp}: ${unit.unit_name || index + 1}`} onClick={() => moveUnit(index, -1)} disabled={disabled || index === 0}>↑</button>
        <button type="button" title={t.adminMoveUnitDown} aria-label={`${t.adminMoveUnitDown}: ${unit.unit_name || index + 1}`} onClick={() => moveUnit(index, 1)} disabled={disabled || index === units.length - 1}>↓</button>
        {!unit.id && <button type="button" title={t.adminRemoveNewUnit} aria-label={`${t.adminRemoveNewUnit}: ${unit.unit_name || index + 1}`} onClick={() => onChange(units.filter((_, unitIndex) => unitIndex !== index))} disabled={disabled}>×</button>}
      </div>
    </div>)}
    <button className="secondary-button admin-add-unit" type="button" onClick={addUnit} disabled={disabled}>{t.adminAddUnit}</button>
  </div>
}

function AdminManagePricesAndUnits({ units, disabled, language, t, onSave }) {
  const [unitDrafts, setUnitDrafts] = useState(() => units.map((unit) => ({
    ...unit,
    currentPrice: unit.price,
    price: String(unit.price ?? ''),
  })))
  const [saving, setSaving] = useState(false)
  const [feedback, setFeedback] = useState(null)

  const updateUnit = (index, changes) => {
    setUnitDrafts((current) => current.map((unit, unitIndex) => (
      unitIndex === index ? { ...unit, ...changes } : unit
    )))
    setFeedback(null)
  }

  const submit = async () => {
    const validation = validatePurchaseUnitDrafts(unitDrafts)
    if (validation.error) {
      const message = validation.error.includes('price')
        ? t.adminInvalidVarietyPrice
        : validation.error.includes('active')
          ? t.adminVarietyActiveUnitRequired
          : t.adminInvalidPurchaseUnits
      setFeedback({ type: 'error', message })
      return
    }

    setSaving(true)
    setFeedback(null)
    try {
      const savedUnits = await onSave(unitDrafts)
      setUnitDrafts(savedUnits.map((unit) => ({
        ...unit,
        currentPrice: unit.price,
        price: String(unit.price ?? ''),
      })))
      setFeedback({ type: 'success', message: t.adminPriceSaveSuccess })
    } catch (error) {
      setFeedback({ type: 'error', message: `${t.adminPriceSaveError}${error?.message ? ` ${error.message}` : ''}` })
    } finally {
      setSaving(false)
    }
  }

  return <section className="admin-manage-prices">
    <div className="admin-manage-prices-heading">
      <div><h3>{t.adminManagePricesUnits}</h3><p>{t.adminUnitPrices}</p></div>
      <button className="secondary-button" type="button" onClick={() => {
        setUnitDrafts((current) => [...current, {
          id: null,
          unit_name: 'kg',
          price: '',
          currentPrice: null,
          is_active: true,
          sort_order: current.length,
        }])
        setFeedback(null)
      }} disabled={disabled || saving}>{t.adminAddUnit}</button>
    </div>
    {unitDrafts.map((unit, index) => (
      <div className={`admin-manage-price-row${unit.is_active ? '' : ' inactive'}`} key={unit.id || `new-price-unit-${index}`}>
        <div className="admin-manage-price-unit">
          <label>{t.adminUnitName}<input type="text" maxLength="40" value={unit.unit_name || ''} onChange={(event) => updateUnit(index, { unit_name: event.target.value })} disabled={disabled || saving} required /></label>
          {unit.id && <small>{t.adminCurrentPrice}: {formatPrice(unit.currentPrice, language)}</small>}
        </div>
        <label>{t.adminIndependentPrice}<input type="number" min="0.01" max="10000000" step="0.01" value={unit.price ?? ''} onChange={(event) => updateUnit(index, { price: event.target.value })} disabled={disabled || saving} required /></label>
        <label className="checkbox-label admin-manage-price-active"><input type="checkbox" checked={Boolean(unit.is_active)} onChange={(event) => updateUnit(index, { is_active: event.target.checked })} disabled={disabled || saving} />{t.adminUnitActive}</label>
        {!unit.id && <button className="text-button danger-button" type="button" onClick={() => {
          setUnitDrafts((current) => current.filter((_, unitIndex) => unitIndex !== index))
          setFeedback(null)
        }} disabled={disabled || saving}>{t.adminRemoveNewUnit}</button>}
      </div>
    ))}
    {feedback && <p className={`auth-feedback ${feedback.type}`} role={feedback.type === 'error' ? 'alert' : 'status'}>{feedback.message}</p>}
    <button className="primary-button admin-price-save" type="button" onClick={() => void submit()} disabled={disabled || saving}>{saving ? t.adminSaving : t.adminSavePrices}</button>
  </section>
}

function AdminProductVarietiesEditor({ language = 'en', enabled, variants, disabled, disableToggle = false, t, parentUnits = [], onEnabledChange, onChange }) {
  const validation = validateProductVariantDrafts(variants)
  const errorCopy = {
    missingNames: t.adminMissingVarietyNames,
    duplicateVarieties: t.adminDuplicateVarieties,
    missingUnits: t.adminVarietyUnitsRequired,
    invalidUnitName: t.adminInvalidVarietyUnit,
    duplicateUnits: t.adminDuplicateVarietyUnits,
    invalidPrice: t.adminInvalidVarietyPrice,
    noActiveUnit: t.adminVarietyActiveUnitRequired,
  }
  const updateVariant = (index, changes) => onChange(updateProductVariantDraft(variants, index, changes))
  const updateVariantUnits = (index, units) => updateVariant(index, {
    purchase_units: units.map((unit, unitOrder) => ({ ...unit, sort_order: unitOrder })),
  })
  const addVariant = () => onChange([...variants, createProductVariantDraft(variants.length)])
  const moveVariant = (index, direction) => {
    onChange(moveProductVariantDraft(variants, index, direction))
  }

  return <section className="admin-varieties-editor">
    <h3>{t.adminProductVarieties}</h3>
    <label className="checkbox-label">
      <input type="checkbox" checked={enabled} disabled={disabled || disableToggle} onChange={(event) => onEnabledChange(event.target.checked)} />
      {t.adminEnableVarieties}
    </label>
    <p className="notice-line">{t.adminVarietiesOptional}</p>
    {enabled && <>
      {variants.length === 0
        ? <p className="notice-line">{t.adminNoVarieties}</p>
        : <div className="admin-variety-draft-list">
          {variants.map((variant, index) => <article className={`admin-variety-draft${variant.is_archived ? ' archived' : ''}`} key={variant.id || `draft-variety-${index}`}>
            <div className="admin-variety-draft-heading">
              <h4>{variant.id ? `${t.adminVariety} ${index + 1}` : t.adminNewVarietyDraft}</h4>
              <div className="admin-unit-order-controls">
                <button type="button" aria-label={`${t.adminMoveVarietyUp}: ${variant.name_en || index + 1}`} onClick={() => moveVariant(index, -1)} disabled={disabled || index === 0}>↑</button>
                <button type="button" aria-label={`${t.adminMoveVarietyDown}: ${variant.name_en || index + 1}`} onClick={() => moveVariant(index, 1)} disabled={disabled || index === variants.length - 1}>↓</button>
              </div>
            </div>
            <div className="admin-create-grid">
              <label>{t.adminNameEnglish}<input maxLength="100" value={variant.name_en || ''} onChange={(event) => updateVariant(index, { name_en: event.target.value })} disabled={disabled} /></label>
              <label>{t.adminNameHindi}<input maxLength="100" value={variant.name_hi || ''} onChange={(event) => updateVariant(index, { name_hi: event.target.value })} disabled={disabled} /></label>
            </div>
            <label className="checkbox-label">
              <input type="checkbox" checked={Boolean(variant.is_available)} onChange={(event) => updateVariant(index, { is_available: event.target.checked })} disabled={disabled} />
              {t.adminVarietyAvailable}
            </label>
            <AdminVariantPurchaseUnitEditor
              units={variant.purchase_units || []}
              disabled={disabled}
              t={t}
              onChange={(units) => updateVariantUnits(index, units)}
            />
            <div className="admin-variety-actions">
              <button className={variant.is_archived ? 'secondary-button' : 'text-button danger-button'} type="button" onClick={() => updateVariant(index, { is_archived: !variant.is_archived })} disabled={disabled}>
                {variant.is_archived ? t.adminRestoreVariety : t.adminArchiveVariety}
              </button>
              <button className="text-button danger-button" type="button" onClick={() => onChange(removeProductVariantDraft(variants, index))} disabled={disabled}>
                {t.adminRemoveVariety}
              </button>
            </div>
          </article>)}
        </div>}
      {validation.error && variants.length > 0 && <p className="auth-feedback error" role="alert">{errorCopy[validation.error] || t.adminInvalidVarietyPrice}</p>}
      <button className="secondary-button admin-add-unit" type="button" onClick={addVariant} disabled={disabled}>{t.adminAddVariety}</button>
    </>}
  </section>
}

function AdminVariantPurchaseUnitEditor({ units, disabled, t, onChange }) {
  const choices = ['kg', 'crate', 'dozen', 'packet', 'katta', 'bag', 'box', 'piece']
  const updateUnit = (index, changes) => onChange(units.map((unit, unitIndex) => (
    unitIndex === index ? { ...unit, ...changes } : unit
  )))
  const addUnit = () => onChange([...units, { id: null, unit_name: 'kg', price: '', is_active: true }])

  return <div className="admin-unit-editor admin-variety-unit-editor">
    <h5>{t.adminUnitPrices}</h5>
    {units.map((unit, index) => {
      const isStandardUnit = choices.includes(String(unit.unit_name || '').toLowerCase())
      return <div className={`admin-unit-row${unit.is_active ? '' : ' inactive'}`} key={unit.id || `variety-unit-${index}`}>
        <label>{t.adminUnitName}
          <select value={isStandardUnit ? String(unit.unit_name).toLowerCase() : 'custom'} onChange={(event) => updateUnit(index, { unit_name: event.target.value === 'custom' ? '' : event.target.value })} disabled={disabled}>
            <option value="">{t.adminChooseUnit}</option>
            {choices.map((choice) => <option value={choice} key={choice}>{choice}</option>)}
            <option value="custom">{t.adminCustomUnit}</option>
          </select>
          {!isStandardUnit && <input type="text" maxLength="40" value={unit.unit_name || ''} onChange={(event) => updateUnit(index, { unit_name: event.target.value })} disabled={disabled} aria-label={t.adminCustomUnit} />}
        </label>
        <label>{t.adminIndependentPrice}<input type="number" min="0.01" max="10000000" step="0.01" value={unit.price ?? ''} onChange={(event) => updateUnit(index, { price: event.target.value })} disabled={disabled} /></label>
        <label className="checkbox-label admin-unit-active"><input type="checkbox" checked={Boolean(unit.is_active)} onChange={(event) => updateUnit(index, { is_active: event.target.checked })} disabled={disabled} />{t.adminUnitActive}</label>
        <button className="text-button danger-button" type="button" onClick={() => onChange(units.filter((_, unitIndex) => unitIndex !== index))} disabled={disabled}>{t.adminRemoveNewUnit}</button>
      </div>
    })}
    <button className="secondary-button admin-add-unit" type="button" onClick={addUnit} disabled={disabled}>{t.adminAddUnit}</button>
  </div>
}

const ADMIN_ORDER_PAGE_SIZE = 25

function AdminOrders({ language, t }) {
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(0)
  const [orders, setOrders] = useState([])
  const [itemsByOrder, setItemsByOrder] = useState({})
  const [selectedOrderId, setSelectedOrderId] = useState(null)
  const [selectedOrderDetails, setSelectedOrderDetails] = useState(null)
  const [detailsLoading, setDetailsLoading] = useState(false)
  const [detailsError, setDetailsError] = useState('')
  const [detailsReloadKey, setDetailsReloadKey] = useState(0)
  const [hasNextPage, setHasNextPage] = useState(false)
  const [loading, setLoading] = useState(true)
  const [itemsLoading, setItemsLoading] = useState(false)
  const [error, setError] = useState('')
  const [itemsError, setItemsError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [statusFeedback, setStatusFeedback] = useState(null)

  useEffect(() => {
    let active = true

    const loadOrders = async () => {
      setLoading(true)
      setItemsLoading(false)
      setError('')
      setItemsError('')
      setOrders([])
      setItemsByOrder({})
      setSelectedOrderId(null)
      setSelectedOrderDetails(null)

      try {
        const result = await getAdminOrders({
          limit: ADMIN_ORDER_PAGE_SIZE + 1,
          offset: page * ADMIN_ORDER_PAGE_SIZE,
          status: status || null,
        })
        if (!active) return

        const pageOrders = result.slice(0, ADMIN_ORDER_PAGE_SIZE)
        setOrders(pageOrders)
        setHasNextPage(result.length > ADMIN_ORDER_PAGE_SIZE)
        setItemsLoading(pageOrders.length > 0)
        setLoading(false)

        if (!pageOrders.length) return

        try {
          const orderItems = await Promise.all(pageOrders.map(async (order) => [
            order.id,
            await getAdminOrderItems(order.id),
          ]))
          if (active) {
            setItemsByOrder(Object.fromEntries(orderItems))
          }
        } catch (itemsLoadError) {
          console.error('Unable to load admin order demand', itemsLoadError)
          if (active) {
            setItemsError(`${t.adminOrderItemsError}${itemsLoadError?.message ? ` ${itemsLoadError.message}` : ''}`)
          }
        } finally {
          if (active) setItemsLoading(false)
        }
      } catch (loadError) {
        console.error('Unable to load admin orders', loadError)
        if (active) {
          setError(`${t.adminOrdersError}${loadError?.message ? ` ${loadError.message}` : ''}`)
          setLoading(false)
        }
      }
    }

    void loadOrders()
    return () => {
      active = false
    }
  }, [page, reloadKey, status, t.adminOrderItemsError, t.adminOrdersError])

  useEffect(() => {
    if (!selectedOrderId) {
      setSelectedOrderDetails(null)
      setDetailsLoading(false)
      setDetailsError('')
      return undefined
    }

    let active = true
    setSelectedOrderDetails(null)
    setDetailsLoading(true)
    setDetailsError('')

    void getAdminOrderDetails(selectedOrderId)
      .then((details) => {
        if (!active) return
        if (!details) {
          setDetailsError(t.adminOrderDetailsNotFound)
          return
        }
        setSelectedOrderDetails(details)
      })
      .catch((loadError) => {
        console.error('Unable to load admin order details', loadError)
        if (active) {
          setDetailsError(`${t.adminOrderDetailsError}${loadError?.message ? ` ${loadError.message}` : ''}`)
        }
      })
      .finally(() => {
        if (active) setDetailsLoading(false)
      })

    return () => {
      active = false
    }
  }, [selectedOrderId, detailsReloadKey, t.adminOrderDetailsError, t.adminOrderDetailsNotFound])

  const setOrderStatus = (nextStatus) => {
    setStatus(nextStatus)
    setPage(0)
    setStatusFeedback(null)
  }

  const demandRows = useMemo(() => {
    const totals = new Map()
    for (const order of orders) {
      for (const item of itemsByOrder[order.id] || []) {
        const unit = String(item.product_unit || '').trim()
        const productName = item.product_name || t.adminUnknownProduct
        const variantName = item.variant_name ? ` · ${item.variant_name}` : ''
        const productKey = `${item.product_id || productName}:${item.variant_id || ''}`
        const key = `${productKey}:${unit.toLowerCase()}`
        const quantity = Number(item.quantity)
        if (!Number.isFinite(quantity)) continue

        const current = totals.get(key) || {
          productId: item.product_id,
          productName: `${productName}${variantName}`,
          unit,
          quantityMilliUnits: 0,
        }
        current.quantityMilliUnits += Math.round(quantity * 1000)
        totals.set(key, current)
      }
    }
    return [...totals.values()].sort((left, right) => left.productName.localeCompare(right.productName))
  }, [itemsByOrder, orders, t.adminUnknownProduct])

  const selectedOrder = orders.find((order) => order.id === selectedOrderId)
  const selectedItems = selectedOrder ? itemsByOrder[selectedOrder.id] : null
  const formatQuantity = (value) => new Intl.NumberFormat(language === 'hi' ? 'hi-IN' : 'en-IN', {
    maximumFractionDigits: 3,
  }).format(value)
  const formatOrderDate = (value) => {
    const date = new Date(value)
    return Number.isNaN(date.getTime())
      ? '—'
      : new Intl.DateTimeFormat(language === 'hi' ? 'hi-IN' : 'en-IN', {
          dateStyle: 'medium',
          timeStyle: 'short',
        }).format(date)
  }
  const statusLabel = (value) => getAdminOrderStatusLabel(value, t)

  return (
    <section className="admin-orders">
      <p className="admin-dashboard-intro">{t.adminOrdersIntro}</p>
      <div className="admin-order-controls">
        <label htmlFor="admin-order-status">{t.adminOrdersStatusFilter}
          <select id="admin-order-status" value={status} onChange={(event) => setOrderStatus(event.target.value)}>
            <option value="">{t.adminAllStatuses}</option>
            {ORDER_STATUSES.map((orderStatus) => (
              <option key={orderStatus} value={orderStatus}>{statusLabel(orderStatus)}</option>
            ))}
          </select>
        </label>
        <button className="secondary-button" type="button" onClick={() => setReloadKey((current) => current + 1)} disabled={loading}>
          {t.adminOrdersRefresh}
        </button>
      </div>

      {statusFeedback && (
        <p className={`auth-feedback ${statusFeedback.type}`} role={statusFeedback.type === 'error' ? 'alert' : 'status'}>
          {statusFeedback.message}
        </p>
      )}
      {loading && <p className="catalogue-state" role="status">{t.adminOrdersLoading}</p>}
      {error && <p className="auth-feedback error" role="alert">{error}</p>}
      {itemsError && <p className="auth-feedback error" role="alert">{itemsError}</p>}

      {!loading && !error && orders.length === 0 && (
        <div className="empty-state"><h2>{t.adminOrdersEmpty}</h2></div>
      )}

      {!loading && !error && orders.length > 0 && (
        <>
          <div className="admin-order-list">
            {orders.map((order) => {
              const expanded = selectedOrderId === order.id
              const detailOrder = selectedOrderDetails?.id === order.id ? selectedOrderDetails : order
              const orderNumber = detailOrder.order_number || detailOrder.id
              return (
                <article className="admin-order-card" key={order.id}>
                  <div className="admin-order-heading">
                    <div>
                      <h2>{t.orderLabel} {orderNumber}</h2>
                      <p>{formatOrderDate(detailOrder.created_at)}</p>
                    </div>
                    <span className="availability">{statusLabel(detailOrder.order_status)}</span>
                  </div>
                  <dl className="admin-order-meta">
                    <div><dt>{t.adminOrderItemsCount}</dt><dd>{order.item_count}</dd></div>
                    <div><dt>{t.adminOrderSubtotal}</dt><dd>{formatPrice(detailOrder.subtotal, language)}</dd></div>
                    <div><dt>{t.adminOrderTotal}</dt><dd>{formatPrice(detailOrder.total, language)}</dd></div>
                  </dl>
                  <AdminOrderStatusControl
                    order={order}
                    t={t}
                    statusLabel={statusLabel}
                    saveStatus={updateAdminOrderStatus}
                    onSaving={() => setStatusFeedback(null)}
                    onSaved={(updated) => {
                      setStatusFeedback({
                        type: 'success',
                        message: updated.changed ? t.adminOrderStatusSaveSuccess : t.adminOrderStatusNoChange,
                      })
                      setReloadKey((current) => current + 1)
                    }}
                  />
                  <button
                    className="text-button"
                    type="button"
                    aria-expanded={expanded}
                    aria-controls={`admin-order-items-${order.id}`}
                    onClick={() => setSelectedOrderId(expanded ? null : order.id)}
                  >
                    {expanded ? t.adminHideItems : t.adminViewItems}
                  </button>
                  {expanded && (
                    <div className="admin-order-items" id={`admin-order-items-${order.id}`}>
                      <h3>{t.adminOrderDetailsTitle}</h3>
                      {detailsLoading && <p className="notice-line" role="status">{t.adminOrderDetailsLoading}</p>}
                      {detailsError && (
                        <div>
                          <p className="auth-feedback error" role="alert">{detailsError}</p>
                          <button
                            className="secondary-button"
                            type="button"
                            onClick={() => setDetailsReloadKey((current) => current + 1)}
                          >
                            {t.adminOrderDetailsRetry}
                          </button>
                        </div>
                      )}
                      {!detailsLoading && !detailsError && selectedOrderDetails?.id === order.id && (
                        <AdminOrderDetails order={selectedOrderDetails} t={t} language={language} formatPrice={formatPrice} />
                      )}
                      <h3>{t.adminOrderLineItems}</h3>
                      {!itemsLoading && !itemsError && selectedItems?.length === 0 && <p>{t.adminOrderItemsEmpty}</p>}
                      {itemsLoading && <p className="notice-line">{t.adminOrdersLoading}</p>}
                      {selectedItems?.map((item, index) => (
                        <div className="admin-order-item" key={`${item.product_id || item.product_name}-${index}`}>
                          <span>{item.product_name}{item.variant_name ? ` · ${item.variant_name}` : ''}</span>
                          <span>{formatQuantity(Number(item.quantity))} {getProductUnit(item.product_unit, language, t)}</span>
                          <span>{t.adminOrderUnitPrice}: {formatPrice(item.unit_price, language)} / {getProductUnit(item.product_unit, language, t)}</span>
                          <strong>{t.adminOrderLineTotal}: {formatPrice(item.line_total ?? Number(item.quantity) * Number(item.unit_price), language)}</strong>
                        </div>
                      ))}
                    </div>
                  )}
                </article>
              )
            })}
          </div>

          <section className="admin-demand-summary" aria-labelledby="admin-demand-heading">
            <div>
              <h2 id="admin-demand-heading">{t.adminDemandSummary}</h2>
              <p className="notice-line">{t.adminDemandScope.replace('{count}', String(orders.length))}</p>
            </div>
            {itemsLoading && <p className="notice-line" role="status">{t.adminDemandLoading}</p>}
            {!itemsLoading && !itemsError && demandRows.length === 0 && <p>{t.adminDemandEmpty}</p>}
            {!itemsError && demandRows.length > 0 && (
              <div className="admin-demand-list">
                {demandRows.map((row, index) => (
                  <div className="admin-demand-row" key={`${row.productId || row.productName}:${row.unit}:${index}`}>
                    <span>{row.productName}</span>
                    <strong>{formatQuantity(row.quantityMilliUnits / 1000)} {getProductUnit(row.unit, language, t)}</strong>
                  </div>
                ))}
              </div>
            )}
          </section>

          <nav className="admin-order-pagination" aria-label={t.adminOrderPagination}>
            <button className="secondary-button" type="button" disabled={page === 0 || loading} onClick={() => setPage((current) => Math.max(0, current - 1))}>
              {t.adminPreviousPage}
            </button>
            <span>{t.adminOrderPage.replace('{page}', String(page + 1))}</span>
            <button className="secondary-button" type="button" disabled={!hasNextPage || loading} onClick={() => setPage((current) => current + 1)}>
              {t.adminNextPage}
            </button>
          </nav>
        </>
      )}
    </section>
  )
}

const ADMIN_PRODUCT_REQUEST_PAGE_SIZE = 25

function AdminProductRequests({ language, t }) {
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(0)
  const [requests, setRequests] = useState([])
  const [hasNextPage, setHasNextPage] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let active = true

    void getAdminProductRequests({
      limit: ADMIN_PRODUCT_REQUEST_PAGE_SIZE + 1,
      offset: page * ADMIN_PRODUCT_REQUEST_PAGE_SIZE,
      status: status || null,
    })
      .then((rows) => {
        if (!active) return
        setRequests(rows.slice(0, ADMIN_PRODUCT_REQUEST_PAGE_SIZE))
        setHasNextPage(rows.length > ADMIN_PRODUCT_REQUEST_PAGE_SIZE)
      })
      .catch((loadError) => {
        console.error('Unable to load admin product requests', loadError)
        if (active) {
          setRequests([])
          setHasNextPage(false)
          setError(`${t.adminProductRequestLoadError} ${loadError?.message || ''}`.trim())
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => { active = false }
  }, [page, reloadKey, status, t.adminProductRequestLoadError])

  const updateRequest = (updatedRequest) => {
    setRequests((current) => current.map((request) => (
      request.id === updatedRequest.id ? updatedRequest : request
    )))
  }

  const changeStatusFilter = (nextStatus) => {
    setLoading(true)
    setError('')
    setStatus(nextStatus)
    setPage(0)
  }

  const changePage = (nextPage) => {
    setLoading(true)
    setError('')
    setPage(nextPage)
  }

  const refresh = () => {
    setLoading(true)
    setError('')
    setReloadKey((current) => current + 1)
  }

  return (
    <section className="admin-product-requests">
      <p className="admin-dashboard-intro">{t.adminProductRequestsIntro}</p>
      <div className="admin-order-controls">
        <label htmlFor="admin-product-request-status">{t.adminProductRequestStatusFilter}
          <select id="admin-product-request-status" value={status} onChange={(event) => changeStatusFilter(event.target.value)}>
            <option value="">{t.adminProductRequestAllStatuses}</option>
            {PRODUCT_REQUEST_STATUSES.map((requestStatus) => (
              <option key={requestStatus} value={requestStatus}>{getProductRequestStatusLabel(requestStatus, t)}</option>
            ))}
          </select>
        </label>
        <button className="secondary-button" type="button" onClick={refresh} disabled={loading}>
          {t.adminProductRequestRefresh}
        </button>
      </div>
      {loading && <p className="catalogue-state" role="status">{t.productRequestLoading}</p>}
      {error && <p className="auth-feedback error" role="alert">{error}</p>}
      {!loading && !error && requests.length === 0 && <div className="empty-state"><h2>{t.adminProductRequestEmpty}</h2></div>}
      {!loading && !error && requests.length > 0 && (
        <>
          <div className="product-request-list admin-product-request-list">
            {requests.map((request) => (
              <AdminProductRequestCard
                key={request.id}
                language={language}
                request={request}
                t={t}
                onUpdated={updateRequest}
              />
            ))}
          </div>
          <nav className="admin-order-pagination" aria-label={t.adminProductRequestsNavigation}>
            <button className="secondary-button" type="button" disabled={page === 0 || loading} onClick={() => changePage(Math.max(0, page - 1))}>{t.productRequestPrevious}</button>
            <span>{t.productRequestPage.replace('{page}', String(page + 1))}</span>
            <button className="secondary-button" type="button" disabled={!hasNextPage || loading} onClick={() => changePage(page + 1)}>{t.productRequestNext}</button>
          </nav>
        </>
      )}
    </section>
  )
}

function AdminProductRequestCard({ language, request, t, onUpdated }) {
  const [expanded, setExpanded] = useState(false)
  const [status, setStatus] = useState(request.status)
  const [buyerMessage, setBuyerMessage] = useState(request.buyer_message || '')
  const [adminNote, setAdminNote] = useState(request.admin_note || '')
  const [saving, setSaving] = useState(false)
  const [feedback, setFeedback] = useState(null)

  const save = async (event) => {
    event.preventDefault()
    if (saving) return
    setSaving(true)
    setFeedback(null)
    try {
      const updated = await updateAdminProductRequest(createAdminProductRequestUpdate({
        request,
        status,
        buyerMessage,
        adminNote,
      }))
      setStatus(updated.status)
      setBuyerMessage(updated.buyer_message || '')
      setAdminNote(updated.admin_note || '')
      onUpdated(updated)
      setFeedback({ type: 'success', message: t.adminProductRequestSaveSuccess })
    } catch (saveError) {
      console.error('Unable to update admin product request', saveError)
      const isTransitionError = saveError?.message?.toLowerCase().includes('transition is not permitted')
      setFeedback({
        type: 'error',
        message: isTransitionError
          ? t.adminProductRequestTransitionError
          : `${t.adminProductRequestSaveError} ${saveError?.message || ''}`.trim(),
      })
    } finally {
      setSaving(false)
    }
  }

  const allowedStatuses = allowedProductRequestStatuses(request.status)

  return (
    <article className="product-request-card admin-product-request-card">
      <div className="product-request-card-heading">
        <div>
          <h2>{request.product_name}</h2>
          <p>{formatProductRequestQuantity(Number(request.quantity_kg), language)} {t.productUnitKg}</p>
        </div>
        <span className={`product-request-status status-${request.status}`}>{getProductRequestStatusLabel(request.status, t)}</span>
      </div>
      <div className="admin-product-request-dates">
        <span>{t.adminProductRequestDate}: {formatProductRequestDate(request.created_at, language)}</span>
        <span>{t.adminProductRequestUpdated}: {formatProductRequestDate(request.updated_at, language)}</span>
      </div>
      <button className="text-button" type="button" aria-expanded={expanded} onClick={() => setExpanded((current) => !current)}>
        {expanded ? t.adminProductRequestHideDetails : t.adminProductRequestDetails}
      </button>
      {expanded && (
        <div className="admin-product-request-detail">
          {request.requirements && <p><strong>{t.productRequestSpecificationsLabel}:</strong> {request.requirements}</p>}
          <form className="admin-product-request-form" onSubmit={save}>
            <label htmlFor={`request-status-${request.id}`}>{t.adminProductRequestStatus}
              <select id={`request-status-${request.id}`} value={status} onChange={(event) => setStatus(event.target.value)} disabled={saving}>
                {allowedStatuses.map((requestStatus) => (
                  <option key={requestStatus} value={requestStatus}>{getProductRequestStatusLabel(requestStatus, t)}</option>
                ))}
              </select>
            </label>
            <label htmlFor={`request-message-${request.id}`}>{t.adminProductRequestBuyerMessage}
              <textarea id={`request-message-${request.id}`} rows={3} maxLength={2000} value={buyerMessage} onChange={(event) => setBuyerMessage(event.target.value)} disabled={saving} />
              <span className="notice-line">{t.adminProductRequestBuyerMessageHelp}</span>
            </label>
            <label htmlFor={`request-note-${request.id}`}>{t.adminProductRequestInternalNote}
              <textarea id={`request-note-${request.id}`} rows={3} maxLength={4000} value={adminNote} onChange={(event) => setAdminNote(event.target.value)} disabled={saving} />
              <span className="notice-line">{t.adminProductRequestInternalNoteHelp}</span>
            </label>
            {feedback && <p className={`auth-feedback ${feedback.type}`} role={feedback.type === 'error' ? 'alert' : 'status'}>{feedback.message}</p>}
            <button className="primary-button" type="submit" disabled={saving}>
              {saving ? t.adminProductRequestSaving : t.adminProductRequestSave}
            </button>
          </form>
        </div>
      )}
    </article>
  )
}

function getAdminCategoryLabel(category, t) {
  const normalized = String(category || '').trim().toLowerCase()
  if (normalized === 'vegetables') return t.vegetables
  if (normalized === 'fruits') return t.fruits
  if (normalized === 'leafy greens') return t.adminCategoryLeafyGreens
  if (normalized === 'roots & tubers') return t.adminCategoryRootsTubers
  if (normalized === 'exotics') return t.adminCategoryExotics
  if (normalized === 'seasonal') return t.adminCategorySeasonal
  return category
}

function AdminDashboard({ products, t }) {
  const activeProducts = products.filter((product) => !product.is_archived)
  const availableProducts = activeProducts.filter((product) => product.is_available).length
  const unavailableProducts = activeProducts.length - availableProducts
  const archivedProducts = products.length - activeProducts.length

  return (
    <section className="admin-dashboard">
      <p className="admin-dashboard-intro">{t.adminDashboardIntro}</p>
      <div className="admin-stat-grid">
        <article className="admin-stat">
          <span>{t.adminTotalProducts}</span>
          <strong>{products.length}</strong>
        </article>
        <article className="admin-stat">
          <span>{t.adminAvailableProducts}</span>
          <strong>{availableProducts}</strong>
        </article>
        <article className="admin-stat">
          <span>{t.adminUnavailableProducts}</span>
          <strong>{unavailableProducts}</strong>
        </article>
        <article className="admin-stat">
          <span>{t.adminArchivedProducts}</span>
          <strong>{archivedProducts}</strong>
        </article>
      </div>
    </section>
  )
}

function AdminCreateProductForm({ language, t, onCreated }) {
  const createEmptyDraft = () => ({ nameEn: '', nameHi: '', category: '', units: [{ unit_name: 'kg', price: '', is_active: true }], isAvailable: true, imageFile: null, hasVarieties: false, variants: [] })
  const [draft, setDraft] = useState(createEmptyDraft)
  const [creating, setCreating] = useState(false)
  const [feedback, setFeedback] = useState(null)
  const [creationRequestId, setCreationRequestId] = useState(() => crypto.randomUUID())
  const uploadedImagePathRef = useRef(null)
  const categories = [
    { value: 'Vegetables', label: t.vegetables },
    { value: 'Fruits', label: t.fruits },
    { value: 'Leafy Greens', label: t.adminCategoryLeafyGreens },
    { value: 'Roots & Tubers', label: t.adminCategoryRootsTubers },
    { value: 'Exotics', label: t.adminCategoryExotics },
    { value: 'Seasonal', label: t.adminCategorySeasonal },
  ]
  const updateField = (field, value) => {
    setCreationRequestId(crypto.randomUUID())
    if (field === 'imageFile') uploadedImagePathRef.current = null
    setDraft((current) => ({
      ...current,
      [field]: value,
      ...(field === 'hasVarieties' && !value ? { variants: [] } : {}),
    }))
    setFeedback(null)
  }

  const submit = async (event) => {
    event.preventDefault()
    setFeedback(null)

    if (!draft.nameEn.trim() || !draft.nameHi.trim() || !draft.category) {
      setFeedback({ type: 'error', message: t.adminProductRequired })
      return
    }
    if (draft.imageFile && !['image/jpeg', 'image/png', 'image/webp'].includes(draft.imageFile.type)) {
      setFeedback({ type: 'error', message: t.adminImageTypeError })
      return
    }
    if (draft.imageFile && draft.imageFile.size > 5 * 1024 * 1024) {
      setFeedback({ type: 'error', message: t.adminImageSizeError })
      return
    }
    if (draft.hasVarieties) {
      const validation = validateProductVariantDrafts(draft.variants)
      const errorCopy = {
        missingNames: t.adminMissingVarietyNames,
        duplicateVarieties: t.adminDuplicateVarieties,
        missingUnits: t.adminVarietyUnitsRequired,
        invalidUnitName: t.adminInvalidVarietyUnit,
        duplicateUnits: t.adminDuplicateVarietyUnits,
        invalidPrice: t.adminInvalidVarietyPrice,
        noActiveUnit: t.adminVarietyActiveUnitRequired,
      }
      if (draft.variants.length === 0) {
        setFeedback({ type: 'error', message: t.adminVarietiesRequired })
        return
      }
      if (validation.error) {
        setFeedback({
          type: 'error',
          message: errorCopy[validation.error] || t.adminInvalidVarietyPrice,
        })
        return
      }
    }

    setCreating(true)
    let uploadedPath = null
    try {
      if (draft.imageFile) {
        if (!uploadedImagePathRef.current) {
          uploadedImagePathRef.current = await uploadProductImage(draft.imageFile)
        }
        uploadedPath = uploadedImagePathRef.current
      }
      const productInput = {
        nameEn: draft.nameEn,
        nameHi: draft.nameHi,
        category: draft.category,
        imagePath: uploadedPath,
        isAvailable: draft.isAvailable,
      }
      const product = draft.hasVarieties
        ? await createAdminProductWithVariants({
          ...productInput,
          variants: draft.variants,
          requestId: creationRequestId,
        })
        : await createAdminProduct({ ...productInput, units: draft.units })
      if (!product?.id) throw new Error(t.adminProductResponseError)
      onCreated(product)
      setDraft(createEmptyDraft())
      setCreationRequestId(crypto.randomUUID())
      uploadedImagePathRef.current = null
      setFeedback({ type: 'success', message: t.adminProductAdded })
    } catch (error) {
      let detail = error?.message || t.adminCreateError
      if (uploadedPath) {
        try {
          const committedProduct = await findAdminProductByImagePath(uploadedPath)
          if (committedProduct) {
            onCreated(committedProduct)
            setDraft(createEmptyDraft())
            setCreationRequestId(crypto.randomUUID())
            uploadedImagePathRef.current = null
            setFeedback({ type: 'success', message: t.adminProductAdded })
            return
          }
          try {
            await removeUploadedProductImage(uploadedPath)
            uploadedImagePathRef.current = null
            setCreationRequestId(crypto.randomUUID())
          } catch (cleanupError) {
            detail = `${detail} ${t.adminImageCleanupError}${cleanupError?.message ? ` ${cleanupError.message}` : ''}`
          }
        } catch (reconciliationError) {
          detail = `${detail} ${t.adminImagePreservedForReview}${reconciliationError?.message ? ` ${reconciliationError.message}` : ''}`
        }
      }
      setFeedback({ type: 'error', message: `${t.adminCreateError} ${detail}` })
    } finally {
      setCreating(false)
    }
  }

  return (
    <form className="form-section admin-create-form" onSubmit={submit} noValidate>
      <h2>{t.adminAddProductTitle}</h2>
      <h3>{t.adminProductDetails}</h3>
      <div className="admin-create-grid">
        <label htmlFor="admin-new-name-en">{t.adminNameEnglish}<input id="admin-new-name-en" value={draft.nameEn} onChange={(event) => updateField('nameEn', event.target.value)} required /></label>
        <label htmlFor="admin-new-name-hi">{t.adminNameHindi}<input id="admin-new-name-hi" value={draft.nameHi} onChange={(event) => updateField('nameHi', event.target.value)} required /></label>
        <label htmlFor="admin-new-category">{t.adminCategory}<select id="admin-new-category" value={draft.category} onChange={(event) => updateField('category', event.target.value)} required><option value="">{t.adminSelectCategory}</option>{categories.map((category) => <option key={category.value} value={category.value}>{category.label}</option>)}</select></label>
        <label className="checkbox-label admin-create-availability" htmlFor="admin-new-available"><input id="admin-new-available" type="checkbox" checked={draft.isAvailable} onChange={(event) => updateField('isAvailable', event.target.checked)} />{t.adminAvailable}</label>
        <label className="admin-create-image" htmlFor="admin-new-image">{t.adminProductImage}<input id="admin-new-image" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => updateField('imageFile', event.target.files?.[0] || null)} /><span className="notice-line">{draft.imageFile?.name || t.adminOptionalImage}</span></label>
      </div>
      {!draft.hasVarieties && <AdminPurchaseUnitEditor units={draft.units} disabled={creating} t={t} onChange={(units) => updateField('units', units)} />}
      <AdminProductVarietiesEditor
        language={language}
        enabled={draft.hasVarieties}
        variants={draft.variants}
        disabled={creating}
        t={t}
        onEnabledChange={(hasVarieties) => {
          setCreationRequestId(crypto.randomUUID())
          setDraft((current) => ({ ...current, hasVarieties, variants: hasVarieties ? current.variants : [] }))
          setFeedback(null)
        }}
        onChange={(variants) => {
          setCreationRequestId(crypto.randomUUID())
          setDraft((current) => ({ ...current, variants, hasVarieties: true }))
          setFeedback(null)
        }}
      />
      {feedback && <p className={`auth-feedback ${feedback.type}`} role={feedback.type === 'error' ? 'alert' : 'status'}>{feedback.message}</p>}
      <button className="primary-button" type="submit" disabled={creating}>{creating ? t.adminCreatingProduct : t.adminCreateProduct}</button>
    </form>
  )
}

function PricingView({ t }) {
  return <section className="page-section"><div className="content-width narrow-content"><div className="page-heading"><div><p className="section-kicker">{t.commercialApproach}</p><h1>{t.pricingTitle}</h1></div></div><p className="lead-copy">{t.pricingText}</p><div className="plain-panel"><h2>{t.transactionPilot}</h2><div className="table-list"><div><span>{t.productPrice}</span><strong>{t.checkBeforeOrder}</strong></div><div><span>{t.delivery} {t.handling}</span><strong>{t.separateShown}</strong></div><div><span>{t.volumeQuality}</span><strong>{t.discussWithBusiness}</strong></div><div><span>{t.paymentBilling}</span><strong>{t.backendPending}</strong></div></div></div></div></section>
}

function AuthPage({ initialMode, t, session, notice, navigate, signOut, onAuthenticated }) {
  const [mode, setMode] = useState(initialMode)
  const [loginMethod, setLoginMethod] = useState('phone')
  const authMethod = mode === 'register' ? 'phone' : loginMethod
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [resending, setResending] = useState(false)
  const [confirmationEmail, setConfirmationEmail] = useState('')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState(notice)
  const [phone, setPhone] = useState('')
  const [otpPhone, setOtpPhone] = useState('')
  const [otp, setOtp] = useState('')
  const [otpRequested, setOtpRequested] = useState(false)
  const [otpSubmitting, setOtpSubmitting] = useState(false)
  const [otpResendSeconds, setOtpResendSeconds] = useState(0)
  const otpBusyRef = useRef(false)
  const otpDigitRefs = useRef([])

  const isRegistering = mode === 'register'
  const title = isRegistering ? t.createAccount : t.login

  useEffect(() => {
    if (otpResendSeconds <= 0) return undefined

    const timer = window.setTimeout(() => setOtpResendSeconds((seconds) => Math.max(0, seconds - 1)), 1000)
    return () => window.clearTimeout(timer)
  }, [otpResendSeconds])

  const toggleMode = () => {
    const nextMode = isRegistering ? 'login' : 'register'
    setMode(nextMode)
    setError('')
    setSuccess('')
    setOtpRequested(false)
    setOtp('')
    setOtpResendSeconds(0)
    navigate(nextMode)
  }

  const requestPhoneOtp = async (targetPhone = phone) => {
    if (otpBusyRef.current) return
    setError('')
    setSuccess('')

    const normalizedPhone = normalizeIndianPhone(targetPhone)
    if (!normalizedPhone) {
      setError(t.invalidMobileNumber)
      return
    }

    const normalizedName = fullName.trim()
    if (isRegistering && !normalizedName) {
      setError(t.authNameRequired)
      return
    }

    otpBusyRef.current = true
    setOtpSubmitting(true)
    try {
      const options = { shouldCreateUser: isRegistering }
      if (isRegistering) options.data = { full_name: normalizedName }

      const { error: otpError } = await supabase.auth.signInWithOtp({
        phone: normalizedPhone,
        options,
      })
      if (otpError) throw otpError

      setPhone(normalizedPhone)
      setOtpPhone(normalizedPhone)
      setOtp('')
      setOtpRequested(true)
      setOtpResendSeconds(30)
      setSuccess(t.otpSent)
    } catch {
      setError(t.otpSendError)
    } finally {
      otpBusyRef.current = false
      setOtpSubmitting(false)
    }
  }

  const verifyPhoneOtp = async (event) => {
    event.preventDefault()
    if (otpBusyRef.current) return
    setError('')
    setSuccess('')

    const token = otp.trim()
    if (!/^\d{4,6}$/.test(token)) {
      setError(t.otpRequired)
      return
    }

    otpBusyRef.current = true
    setOtpSubmitting(true)
    try {
      const { data, error: otpError } = await supabase.auth.verifyOtp({
        phone: otpPhone,
        token,
        type: 'sms',
      })
      if (otpError) throw otpError
      if (!data.session) throw new Error('Supabase did not return an authenticated session')

      setSuccess(t.otpVerified)
      onAuthenticated?.()
    } catch {
      setError(t.otpVerifyError)
    } finally {
      otpBusyRef.current = false
      setOtpSubmitting(false)
    }
  }

  const handlePhoneOtpSubmit = (event) => {
    if (otpRequested) {
      void verifyPhoneOtp(event)
      return
    }
    event.preventDefault()
    void requestPhoneOtp()
  }

  const changePhoneNumber = () => {
    setOtpRequested(false)
    setOtpPhone('')
    setOtp('')
    setOtpResendSeconds(0)
    setError('')
    setSuccess('')
  }

  const updateOtpDigit = (index, value) => {
    const digits = value.replace(/\D/g, '').slice(0, 6)
    const nextOtp = Array.from({ length: 6 }, (_, digitIndex) => otp[digitIndex] || '')

    if (digits.length > 1) {
      digits.slice(0, 6 - index).split('').forEach((digit, digitIndex) => {
        nextOtp[index + digitIndex] = digit
      })
      setOtp(nextOtp.join(''))
      otpDigitRefs.current[Math.min(index + digits.length, 5)]?.focus()
      return
    }

    nextOtp[index] = digits
    setOtp(nextOtp.join(''))
    if (digits && index < 5) otpDigitRefs.current[index + 1]?.focus()
  }

  const handleOtpKeyDown = (event, index) => {
    if (event.key === 'Backspace' && !otp[index] && index > 0) {
      otpDigitRefs.current[index - 1]?.focus()
    } else if (event.key === 'ArrowLeft' && index > 0) {
      otpDigitRefs.current[index - 1]?.focus()
    } else if (event.key === 'ArrowRight' && index < 5) {
      otpDigitRefs.current[index + 1]?.focus()
    }
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    setError('')
    setSuccess('')

    const normalizedEmail = email.trim()
    const normalizedName = fullName.trim()

    if (!normalizedEmail || !password || (isRegistering && !normalizedName)) {
      setError(t.authRequired)
      return
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setError(t.invalidEmail)
      return
    }
    if (isRegistering && password.length < 6) {
      setError(t.passwordLength)
      return
    }
    if (isRegistering && password !== confirmPassword) {
      setError(t.passwordMismatch)
      return
    }

    setSubmitting(true)
    try {
      if (isRegistering) {
        const emailRedirectTo = `${window.location.origin}/`
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: normalizedEmail,
          password,
          options: {
            data: { full_name: normalizedName },
            emailRedirectTo,
          },
        })

        if (signUpError) {
          throw signUpError
        }

        if (!data.session) {
          setConfirmationEmail(normalizedEmail)
          setSuccess(t.confirmationSent)
        }
      } else {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: normalizedEmail,
          password,
        })

        if (signInError) {
          throw signInError
        }
        onAuthenticated?.()
      }
    } catch (authError) {
      console.error(`Unable to ${isRegistering ? 'register' : 'log in'} buyer`, authError)
      const detail = authError?.message?.trim()
      setError(`${isRegistering ? t.registrationError : t.loginError}${detail ? ` ${detail}` : ''}`)
    } finally {
      setSubmitting(false)
    }
  }

  const resendConfirmation = async () => {
    if (!confirmationEmail) return

    setError('')
    setSuccess('')
    setResending(true)
    try {
      const { error: resendError } = await supabase.auth.resend({
        type: 'signup',
        email: confirmationEmail,
        options: {
          emailRedirectTo: `${window.location.origin}/`,
        },
      })
      if (resendError) throw resendError
      setSuccess(t.emailResent)
    } catch (resendError) {
      console.error('Unable to resend confirmation email', resendError)
      const detail = resendError?.message?.trim()
      setError(`${t.emailResendError}${detail ? ` ${detail}` : ''}`)
    } finally {
      setResending(false)
    }
  }

  if (session) {
    const signedInIdentity = session.user.email || session.user.phone
    const signedInName = session.user.user_metadata?.full_name || signedInIdentity
    return <section className="page-section"><div className="content-width narrow-content"><div className="page-heading"><div><p className="section-kicker">{t.login}</p><h1>{t.accountReady}</h1></div></div><div className="form-section auth-account"><p>{signedInName}</p>{signedInIdentity && <p className="notice-line">{signedInIdentity}</p>}<button className="secondary-button" type="button" onClick={signOut}>{t.logOut}</button></div>{notice && <p className="auth-feedback success" role="status">{notice}</p>}</div></section>
  }

  return (
    <section className="page-section auth-page">
      <div className="content-width narrow-content auth-content">
        <a className="auth-brand" href="#home" aria-label={`${BRAND_NAME} home`}>
          <span className="wordmark-mark" aria-hidden="true"><span /></span>
          <strong>{BRAND_NAME}</strong>
        </a>
        <h1 className="auth-heading">{title}</h1>
        <p className="auth-method-title">{authMethod === 'phone' ? t.mobileOtp : t.emailPassword}</p>
        <p className="auth-helper">{isRegistering ? t.authRegisterHelper : authMethod === 'phone' ? t.authLoginHelper : t.authEmailHelper}</p>
        {authMethod === 'phone' ? <form className="form-section auth-form" onSubmit={handlePhoneOtpSubmit} noValidate>
      {isRegistering && !otpRequested && <label htmlFor="phone-full-name">{t.fullName}<input id="phone-full-name" name="fullName" type="text" value={fullName} onChange={(event) => setFullName(event.target.value)} autoComplete="name" required /></label>}
      {!otpRequested
        ? <label htmlFor="auth-phone">{t.mobileNumber}<span className="auth-phone-input"><span className="auth-country-code" aria-hidden="true">{t.indiaCallingCode}</span><input id="auth-phone" name="phone" type="tel" inputMode="numeric" autoComplete="tel-national" value={phone} onChange={(event) => setPhone(event.target.value.replace(/\D/g, '').slice(0, 10))} placeholder="98765 43210" maxLength={10} required /></span></label>
        : <div className="auth-otp-field"><span className="auth-otp-label">{t.otpCode}</span><p className="notice-line" role="status">{t.otpSentTo} <strong>{otpPhone}</strong></p><div className="auth-otp-digits" role="group" aria-label={t.otpCode}>{Array.from({ length: 6 }, (_, index) => <input key={index} ref={(element) => { otpDigitRefs.current[index] = element }} aria-label={`${t.otpCode} ${index + 1}`} type="text" inputMode="numeric" autoComplete={index === 0 ? 'one-time-code' : 'off'} pattern="[0-9]" maxLength={6} value={otp[index] || ''} onChange={(event) => updateOtpDigit(index, event.target.value)} onKeyDown={(event) => handleOtpKeyDown(event, index)} required={index < 4} />)}</div></div>}
      {error && <p className="auth-feedback error" role="alert">{error}</p>}
      {success && <p className="auth-feedback success" role="status">{success}</p>}
      {otpRequested ? <>
        <button className="primary-button full-button" type="submit" disabled={otpSubmitting}>{otpSubmitting ? t.verifyingOtp : t.verifyOtp}</button>
        <div className="auth-otp-actions"><button className="text-button" type="button" onClick={changePhoneNumber} disabled={otpSubmitting}>{t.changeMobileNumber}</button><button className="text-button auth-resend-link" type="button" onClick={() => { void requestPhoneOtp(otpPhone) }} disabled={otpSubmitting || otpResendSeconds > 0}>{otpSubmitting ? t.resendingOtp : otpResendSeconds > 0 ? t.resendOtpCountdown.replace('{seconds}', String(otpResendSeconds)) : t.resendOtp}</button></div>
      </> : <button className="primary-button full-button" type="submit" disabled={otpSubmitting}>{otpSubmitting ? t.sendingOtp : t.sendOtp}</button>}
        </form> : <form className="form-section auth-form" onSubmit={handleSubmit} noValidate>
      {isRegistering && <label htmlFor="full-name">{t.fullName}<input id="full-name" name="fullName" type="text" value={fullName} onChange={(event) => setFullName(event.target.value)} autoComplete="name" required /></label>}
      <label htmlFor="auth-email">{t.email}<input id="auth-email" name="email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" required /></label>
      <label htmlFor="auth-password">{t.password}<input id="auth-password" name="password" type={showPassword ? 'text' : 'password'} value={password} onChange={(event) => setPassword(event.target.value)} autoComplete={isRegistering ? 'new-password' : 'current-password'} minLength={isRegistering ? 6 : undefined} required /></label>
      {isRegistering && <label htmlFor="confirm-password">{t.confirmPassword}<input id="confirm-password" name="confirmPassword" type={showPassword ? 'text' : 'password'} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} autoComplete="new-password" minLength={6} required /></label>}
      <button className="password-toggle" type="button" aria-pressed={showPassword} onClick={() => setShowPassword((visible) => !visible)}>{showPassword ? t.hidePassword : t.showPassword}</button>
      {error && <p className="auth-feedback error" role="alert">{error}</p>}
      {success && <p className="auth-feedback success" role="status">{success}</p>}
      {confirmationEmail && <button className="secondary-button full-button" type="button" onClick={resendConfirmation} disabled={submitting || resending}>{resending ? t.sendingConfirmation : t.resendConfirmation}</button>}
      <button className="primary-button full-button" type="submit" disabled={submitting}>{submitting ? t.pleaseWait : (isRegistering ? t.register : t.loginAction)}</button>
    </form>}
        {!isRegistering && <button className="text-button auth-method-link" type="button" onClick={() => setLoginMethod(authMethod === 'phone' ? 'email' : 'phone')} disabled={otpSubmitting || submitting}>{authMethod === 'phone' ? t.useEmailPassword : t.useMobileOtp}</button>}
        <p className="auth-switch">{isRegistering ? t.haveAccount : t.noAccount} <button className="text-button" type="button" onClick={toggleMode} disabled={otpSubmitting || submitting}>{isRegistering ? t.login : t.createAccount}</button></p>
      </div>
    </section>
  )
}

function EmptyState({ t, navigate }) {
  return <div className="empty-state"><h2>{t.empty}</h2>{import.meta.env.DEV && <p>{t.priceNote}</p>}<button className="primary-button" type="button" onClick={() => navigate('shop')}>{t.browse}</button></div>
}

function Footer({ t, navigate }) {
  const handleNavigation = (event, route) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    navigate(route)
    window.scrollTo(0, 0)
  }

  return <footer className="site-footer"><div className="content-width footer-layout"><div><strong className="footer-wordmark">{BRAND_NAME}</strong><p>{t.routeHome}</p><p className="footer-company">{t.footerCompanyPrefix} {PARENT_COMPANY}</p><p>{t.footerDescription}</p></div><nav className="footer-links" aria-label={t.footerNavigation}><a href="/contact" onClick={(event) => handleNavigation(event, 'contact')}>{t.helpContact}</a><a href="/supplier-registration" onClick={(event) => handleNavigation(event, 'supplier-registration')}>{t.supplierRegistration}</a><a href="/terms" onClick={(event) => handleNavigation(event, 'terms')}>{t.termsLink}</a><a href="/privacy" onClick={(event) => handleNavigation(event, 'privacy')}>{t.privacyLink}</a><a href="/refund-policy" onClick={(event) => handleNavigation(event, 'refund-policy')}>{t.refundLink}</a><a href="/delivery-policy" onClick={(event) => handleNavigation(event, 'delivery-policy')}>{t.deliveryLink}</a></nav></div></footer>
}

export default App
