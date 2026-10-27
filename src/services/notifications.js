import { supabase } from '../lib/supabaseClient'
import { createNotificationService } from './notificationServiceCore.js'

const notificationService = createNotificationService((...args) => supabase.rpc(...args))

export const getMyNotifications = notificationService.list
export const getMyUnreadNotificationCount = notificationService.getUnreadCount
export const markMyNotificationRead = notificationService.markRead
export const markAllMyNotificationsRead = notificationService.markAllRead
