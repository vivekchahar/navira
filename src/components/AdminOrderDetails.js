import React from 'react'

function displayValue(value) {
  return value == null || String(value).trim() === '' ? '—' : value
}

function displayPaymentStatus(value, t) {
  const statusKey = {
    pending: 'paymentPending',
    unpaid: 'paymentPending',
    not_required: 'paymentPending',
    paid: 'paymentPaid',
    succeeded: 'paymentPaid',
    failed: 'paymentFailed',
    refunded: 'paymentRefunded',
  }[String(value || '').toLowerCase()]
  return statusKey ? t[statusKey] : displayValue(value)
}

function displayPaymentMethod(value, t) {
  const methodKey = {
    cod: 'cashOnDelivery',
    upi: 'paymentUpi',
  }[String(value || '').toLowerCase()]
  return methodKey ? t[methodKey] : displayValue(value)
}

function displayDeliveryWindow(value, t) {
  const windowKey = {
    morning: 'morningWindow',
    later: 'laterWindow',
  }[String(value || '').toLowerCase()]
  return windowKey ? t[windowKey] : displayValue(value)
}

export function getAdminOrderAddress(order) {
  return [
    order.address_label,
    order.address_line_1,
    order.address_line_2,
    order.address_area,
    order.address_city,
    order.address_state,
    order.address_pin_code,
  ]
    .filter((part) => typeof part === 'string' && part.trim())
    .join(', ')
}

export default function AdminOrderDetails({ order, t, language, formatPrice }) {
  const rows = [
    [t.adminOrderRecipient, displayValue(order.recipient_name)],
    [t.adminOrderRecipientPhone, displayValue(order.recipient_phone)],
    [t.adminOrderDeliveryAddress, displayValue(getAdminOrderAddress(order))],
    [t.adminOrderDeliveryWindow, displayDeliveryWindow(order.delivery_window, t)],
    [t.paymentMethod, displayPaymentMethod(order.payment_method, t)],
    [t.payment, displayPaymentStatus(order.payment_status, t)],
    [t.adminOrderDeliveryCharge, formatPrice(order.delivery_charge, language)],
    [t.adminOrderHandlingCharge, formatPrice(order.handling_charge, language)],
  ]

  return React.createElement(
    'dl',
    { className: 'admin-order-details' },
    rows.map(([label, value]) => React.createElement(
      'div',
      { key: label },
      React.createElement('dt', null, label),
      React.createElement('dd', null, value),
    )),
  )
}
