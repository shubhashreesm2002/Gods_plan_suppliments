import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { api, inr } from '../lib.js';

/**
 * Demo payment gateway. No real money moves and no card details are collected.
 * Replace with Razorpay / Stripe Checkout in production (see README).
 */
export default function Pay() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [order, setOrder] = useState(null);
  const [error, setError] = useState('');
  const [method, setMethod] = useState('upi');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    document.title = 'Demo payment — Gods Plan Supplement';
    api('/store-config').then((config) => {
      if (!config.demoPayments) throw new Error('Online payments are unavailable.');
      return api(`/orders/${id}`, { orderId: id });
    }).then(setOrder).catch((e) => setError(e.message));
  }, [id]);

  const finish = async (outcome) => {
    setBusy(true);
    try {
      await api(`/orders/${id}/pay`, { method: 'POST', body: { outcome }, orderId: id });
      navigate(`/order/${id}?placed=1`, { replace: true });
    } catch (e) { setError(e.message); setBusy(false); }
  };

  if (error) return <div className="container empty"><h2>PAYMENT UNAVAILABLE</h2><p className="muted">{error}</p><Link to={`/order/${id}`} className="btn btn--gold">View order</Link></div>;
  if (!order) return <div className="container gateway"><div className="skeleton" style={{ height: 420 }} /></div>;
  if (order.status !== 'pending_payment') {
    return <div className="container empty"><h2>NOTHING TO PAY</h2><p className="muted">Order {order.number} is {order.status.replace('_', ' ')}.</p><Link to={`/order/${id}`} className="btn btn--gold">View order</Link></div>;
  }

  return (
    <div className="container">
      <div className="gateway">
        <div className="gateway__head">
          <small style={{ fontWeight: 700, letterSpacing: '0.16em' }}>GODS PLAN SECURE PAY · DEMO MODE</small>
          <b>{inr(order.total)}</b>
          <span>Order {order.number}</span>
        </div>
        <div className="panel" style={{ borderTop: 0, borderRadius: '0 0 4px 4px', display: 'grid', gap: 18 }}>
          <div className="tabs">
            {[['upi', 'UPI'], ['card', 'Card'], ['netbanking', 'Net banking']].map(([k, l]) => (
              <button key={k} type="button" className={`tab ${method === k ? 'is-active' : ''}`} onClick={() => setMethod(k)}>{l}</button>
            ))}
          </div>
          <div className="form-ok" style={{ display: 'flex', gap: 10 }}>
            <Icon name="shield" size={18} />
            <span>This store is running in <b>demo payment mode</b>: no money is charged and no {method === 'card' ? 'card' : method === 'upi' ? 'UPI' : 'bank'} details are collected. Use the buttons below to simulate the gateway’s response.</span>
          </div>
          <button className="btn btn--gold btn--block" disabled={busy} onClick={() => finish('success')}>{busy ? <span className="spinner" /> : `Simulate successful payment · ${inr(order.total)}`}</button>
          <button className="btn btn--outline btn--block" disabled={busy} onClick={() => finish('failure')}>Simulate failed / cancelled payment</button>
          <small className="muted" style={{ textAlign: 'center' }}>A failed payment cancels the order and returns the items to stock.</small>
        </div>
      </div>
    </div>
  );
}
