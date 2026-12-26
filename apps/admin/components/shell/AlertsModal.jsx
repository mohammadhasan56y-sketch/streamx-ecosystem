'use client';
import { I, Modal } from '@/components/ui';

// Bell popup: token / source / processing-fail / request alerts
// from the dashboard payload (already filtered by the shell via
// visibleAlerts in lib/utils/alerts). Honest empty state when
// there are none.
export function AlertsModal({ alerts, onClose, router }) {
  return (
    <Modal title="Admin alerts" onClose={onClose}>
      {alerts.length === 0 ? (
        <div className="empty"><span style={{ color: 'var(--green)', display: 'inline-grid', width: 22, height: 22 }}>{I.check}</span><div>No alerts</div></div>
      ) : alerts.map((a, i) => (
        <button type="button" key={i} className="alertrow" style={{ marginBottom: 8 }} onClick={() => { onClose(); if (a.href) router.push(a.href); }}>
          <span className="ico" style={{ '--c': 'var(--amber-text)', width: 32, height: 32, borderRadius: 9, display: 'grid', placeItems: 'center', background: 'color-mix(in srgb, var(--amber) 15%, transparent)', color: 'var(--amber-text)', flex: 'none' }}>{I.alert}</span>
          <span style={{ flex: 1, minWidth: 0 }}><b style={{ display: 'block', fontSize: 13.5 }}>{a.title || a.label || 'Alert'}</b>
            {a.detail ? <span className="small muted">{a.detail}</span> : null}</span>
          {I.chevR}
        </button>
      ))}
    </Modal>
  );
}
