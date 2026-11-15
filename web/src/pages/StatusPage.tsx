import { useEffect, useState } from 'react';
import { api } from '../api.ts';
import { ORDER_STATUS_LABEL, type OrderStatusView } from '../types.ts';

/** Order Status Page (EIR-05 – EIR-07). Shows only the order that was entered. */
export function StatusPage({ initialNo }: { initialNo?: string }) {
  const [input, setInput] = useState(initialNo ?? '');
  const [orderNo, setOrderNo] = useState(initialNo ?? '');
  const [order, setOrder] = useState<OrderStatusView | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!orderNo) return;
    let alive = true;
    const load = () =>
      api<OrderStatusView>(`/api/public/orders/${encodeURIComponent(orderNo)}`)
        .then((o) => alive && (setOrder(o), setMessage(null)))
        .catch((e: Error) => alive && (setOrder(null), setMessage(e.message)));
    load();
    const id = setInterval(load, 2000); // refresh without manual reload
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [orderNo]);

  async function cancel() {
    if (!order || !window.confirm(`Cancel order ${order.orderNo}?`)) return;
    try {
      const r = await api<{ message: string }>(`/api/public/orders/${order.orderNo}/cancel`, { body: {} });
      setMessage(r.message);
    } catch (e) {
      setMessage((e as Error).message); // FR-EXC-03: rejected after departure
    }
  }

  return (
    <div className="panel narrow">
      <h2>Order status</h2>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          setOrderNo(input.trim().toUpperCase());
        }}
      >
        <input placeholder="Order number" value={input} onChange={(e) => setInput(e.target.value)} />
        <button className="primary">Look up</button>
      </form>
      {order && (
        <table className="kv">
          <tbody>
            <tr><th>Order number</th><td>{order.orderNo}</td></tr>
            <tr>
              <th>Status</th>
              <td>
                {ORDER_STATUS_LABEL[order.status]} {order.delayed && <span className="badge warn">Delayed</span>}
              </td>
            </tr>
            <tr><th>Sub-hub</th><td>{order.hubId}</td></tr>
            <tr><th>Estimated delivery</th><td>{order.estimatedDeliveryLabel ?? '–'}</td></tr>
          </tbody>
        </table>
      )}
      {order?.cancellable && (
        <button className="danger" onClick={cancel}>
          Cancel order
        </button>
      )}
      {message && <p className="hint">{message}</p>}
    </div>
  );
}
