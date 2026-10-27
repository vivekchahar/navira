import { useRef, useState } from 'react'
import { ORDER_STATUSES, isTerminalOrderStatus } from '../services/orderStatus.js'

export default function AdminOrderStatusControl({ order, t, statusLabel, saveStatus, onSaving, onSaved }) {
  const [targetStatus, setTargetStatus] = useState(order.order_status)
  const [saving, setSaving] = useState(false)
  const [feedback, setFeedback] = useState(null)
  const savingRef = useRef(false)
  const terminal = isTerminalOrderStatus(order.order_status)

  const save = async (event) => {
    event.preventDefault()
    if (savingRef.current || terminal || targetStatus === order.order_status) return

    savingRef.current = true
    setSaving(true)
    setFeedback(null)
    onSaving()
    try {
      const updated = await saveStatus(order.id, targetStatus)
      setTargetStatus(updated.order_status)
      onSaved(updated)
    } catch (error) {
      console.error('Unable to update admin order status', error)
      setFeedback({
        type: 'error',
        message: `${t.adminOrderStatusSaveError} ${error?.message || ''}`.trim(),
      })
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  if (terminal) {
    return (
      <div className="admin-order-status-editor">
        <strong>{t.adminOrderStatusManagement}</strong>
        <p className="notice-line">{t.adminOrderTerminalStatus}</p>
      </div>
    )
  }

  return (
    <form className="admin-order-status-editor" onSubmit={save}>
      <label htmlFor={`admin-order-status-target-${order.id}`}>
        {t.adminOrderStatusManagement}
        <select
          id={`admin-order-status-target-${order.id}`}
          value={targetStatus}
          onChange={(event) => setTargetStatus(event.target.value)}
          disabled={saving}
        >
          {ORDER_STATUSES.map((status) => (
            <option key={status} value={status}>{statusLabel(status)}</option>
          ))}
        </select>
      </label>
      <button
        className="secondary-button"
        type="submit"
        disabled={saving || targetStatus === order.order_status}
      >
        {saving ? t.adminOrderStatusSaving : t.adminOrderStatusSave}
      </button>
      {feedback && (
        <p className={`auth-feedback ${feedback.type}`} role={feedback.type === 'error' ? 'alert' : 'status'}>
          {feedback.message}
        </p>
      )}
    </form>
  )
}
