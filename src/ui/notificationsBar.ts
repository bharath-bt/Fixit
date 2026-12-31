import { listMyNotifications, markNotificationRead, type NotificationRecord } from '../services/db';
import { formatUserFacingError } from '../services/firestoreErrors';
import { actionBtn, badge, banner, el, emptyState, loadingState } from './dom';
import { formatTimestamp } from './trackingModal';

export async function renderNotificationsPanel(parent: HTMLElement, uid: string): Promise<void> {
  parent.textContent = '';
  loadingState(parent, 'Loading notifications…');
  try {
    const items = await listMyNotifications(uid);
    parent.textContent = '';
    if (items.length === 0) {
      emptyState(parent, 'No notifications yet', 'Lifecycle updates, quotation alerts, verification updates, and dispute notices appear here.');
      return;
    }

    const list = el('div', '', parent, 'stack');
    items.forEach((n: NotificationRecord) => {
      const card = el('article', '', list, n.read ? 'box notif-read' : 'box notif-unread');
      const top = el('div', '', card, 'card-head');
      el('strong', n.title, top);
      const tags = el('div', '', top, 'badge-row');
      if (!n.read) badge(tags, 'New', 'accent');
      badge(tags, n.type, n.type === 'success' ? 'ok' : n.type === 'warning' ? 'warn' : 'neutral');
      el('p', n.message, card);
      const foot = el('div', '', card, 'inline-row');
      el('small', `${n.bookingId ? `${n.bookingId} · ` : ''}${formatTimestamp(n.createdAt)}`, foot, 'muted mono');
      if (!n.read) {
        actionBtn(
          'Mark read',
          async () => {
            await markNotificationRead(n.id);
            void renderNotificationsPanel(parent, uid);
          },
          foot,
        );
      }
    });
  } catch (err) {
    parent.textContent = '';
    banner(parent, formatUserFacingError(err), 'error');
  }
}
