import { useEffect, useState } from 'react';
import { Timeline } from './Order.jsx';
import { api, inr, STATUS_LABEL } from '../lib.js';

export default function Track() {
  const [num, setNum] = useState('');
  const [phone, setPhone] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { document.title = 'Track order — Gods Plan Supplement'; }, []);

  return (
    <>
      <div className="page-head"><div className="container"><span className="eyebrow">Help</span><h1>TRACK YOUR ORDER</h1></div></div>
      <div className="container" style={{ paddingTop: 40, paddingBottom: 96, display: 'grid', gap: 28, maxWidth: 760 }}>
        <form
          className="panel"
          style={{ display: 'grid', gap: 16 }}
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true); setError(''); setResult(null);
            try { setResult(await api('/track', { method: 'POST', body: { order: num.trim(), phone } })); }
            catch (err) { setError(err.message); }
            setBusy(false);
          }}
        >
          <div className="grid-2">
            <div className="field"><label htmlFor="t-num">Order number</label><input id="t-num" className="input" required placeholder="GP-261208-1234" value={num} onChange={(e) => setNum(e.target.value.toUpperCase())} /></div>
            <div className="field"><label htmlFor="t-phone">Mobile number used at checkout</label><input id="t-phone" className="input" required inputMode="numeric" value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))} /></div>
          </div>
          {error && <p className="form-error">{error}</p>}
          <button className="btn btn--gold" disabled={busy} style={{ justifySelf: 'start' }}>{busy ? 'Finding…' : 'Track order'}</button>
        </form>
        {result && (
          <section className="panel" style={{ display: 'grid', gap: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
              <h2 style={{ margin: 0 }}>{result.number}</h2>
              <span className={`status-pill ${result.status}`}>{STATUS_LABEL[result.status]}</span>
            </div>
            {result.status !== 'cancelled' && result.status !== 'pending_payment' && <Timeline status={result.status} />}
            <p className="muted" style={{ margin: 0 }}>{result.itemCount} item(s) · {inr(result.total)} · delivering to {result.city}</p>
          </section>
        )}
      </div>
    </>
  );
}
