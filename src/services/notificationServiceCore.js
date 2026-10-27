function throwRpcError(error, message) {
  if (error) {
    throw new Error(`${message} ${error.message || ''}`.trim())
  }
}

export function createNotificationService(rpc) {
  return {
    async list({ limit = 50, offset = 0 } = {}) {
      const { data, error } = await rpc('list_my_notifications', {
        p_limit: limit,
        p_offset: offset,
      })
      throwRpcError(error, 'Notifications could not be loaded.')
      if (!Array.isArray(data)) {
        throw new Error('The notification service returned an invalid list.')
      }
      return data
    },

    async getUnreadCount() {
      const { data, error } = await rpc('get_my_unread_notification_count')
      throwRpcError(error, 'Unread notifications could not be loaded.')
      const count = Number(data)
      if (!Number.isSafeInteger(count) || count < 0) {
        throw new Error('The notification service returned an invalid unread count.')
      }
      return count
    },

    async markRead(notificationId) {
      if (typeof notificationId !== 'string' || !notificationId.trim()) {
        throw new Error('A notification ID is required.')
      }
      const { data, error } = await rpc('mark_notification_read', {
        p_notification_id: notificationId,
      })
      throwRpcError(error, 'The notification could not be marked as read.')
      if (typeof data !== 'boolean') {
        throw new Error('The notification service returned an invalid read response.')
      }
      return data
    },

    async markAllRead() {
      const { data, error } = await rpc('mark_all_notifications_read')
      throwRpcError(error, 'Notifications could not be marked as read.')
      const count = Number(data)
      if (!Number.isSafeInteger(count) || count < 0) {
        throw new Error('The notification service returned an invalid read count.')
      }
      return count
    },
  }
}
