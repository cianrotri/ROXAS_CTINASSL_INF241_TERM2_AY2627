import { useCallback, useEffect, useState } from 'react';
import api from '../../api';
import AdminTopBar from '../../components/AdminTopBar';

const EMPTY_FORM = { name: '', price: '', image: null };
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

export default function ProductsPage() {
  const [products, setProducts] = useState([]);
  const [history, setHistory] = useState([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const [removingId, setRemovingId] = useState('');

  const load = useCallback(async () => {
    try {
      const [productsResponse, historyResponse] = await Promise.all([
        api.get('/admin/products'),
        api.get('/admin/products/history'),
      ]);
      setProducts(productsResponse.data);
      setHistory(historyResponse.data);
      setError('');
    } catch (err) {
      setError(err.response?.data?.message || 'Could not load products and product history.');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const submitProduct = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!form.image || !ALLOWED_IMAGE_TYPES.has(form.image.type) || form.image.size > MAX_IMAGE_BYTES) {
      setError('Choose a JPEG, PNG, or WebP image no larger than 5 MB.');
      return;
    }
    const formElement = e.currentTarget;
    const payload = new FormData();
    payload.append('name', form.name.trim());
    payload.append('price', form.price);
    payload.append('image', form.image);
    setSaving(true);
    try {
      await api.post('/admin/products', payload);
      formElement.reset();
      setForm(EMPTY_FORM);
      setNotice('Product added. Set its stock from Inventory.');
      await load();
    } catch (err) {
      setError(err.response?.data?.message || 'Could not add product.');
    } finally {
      setSaving(false);
    }
  };

  const removeProduct = async (product) => {
    if (!window.confirm(`Remove "${product.name}" from the catalog and inventory?`)) return;
    setError('');
    setNotice('');
    setRemovingId(product._id);
    try {
      await api.delete(`/admin/products/${product._id}`);
      setNotice(`${product.name} was removed. The action is recorded in product history.`);
      await load();
    } catch (err) {
      setError(err.response?.data?.message || 'Could not remove product.');
    } finally {
      setRemovingId('');
    }
  };

  const formatPrice = (price) =>
    new Intl.NumberFormat('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(price);

  return (
    <div className="admin-page">
      <AdminTopBar active="products" />
      <main className="admin-white-panel">
        <h1 className="admin-title">PRODUCTS</h1>
        {error && <p className="form-error" role="alert">{error}</p>}
        {notice && <p className="product-notice" role="status">{notice}</p>}

        <section className="product-admin-form">
          <h2>ADD A PRODUCT</h2>
          <p>New products start with zero stock. Add stock from the Inventory tab.</p>
          <form onSubmit={submitProduct}>
            <label>
              Product name
              <input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                required
                maxLength={120}
              />
            </label>
            <label>
              Price (PHP)
              <input
                type="number"
                min="0"
                step="0.01"
                value={form.price}
                onChange={(e) => setForm({ ...form, price: e.target.value })}
                required
              />
            </label>
            <label>
              Plush image
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => setForm({ ...form, image: e.target.files?.[0] || null })}
                required
              />
            </label>
            <p className="product-image-guidance">
              JPEG, PNG, or WebP · up to 5 MB · maximum 4096 × 4096 pixels · animated images not allowed
            </p>
            {form.image && (
              <p className="product-image-filename">
                Selected: {form.image.name} ({(form.image.size / 1024 / 1024).toFixed(2)} MB)
              </p>
            )}
            <button type="submit" className="btn-tan" disabled={saving}>
              {saving ? 'ADDING...' : 'ADD PRODUCT'}
            </button>
          </form>
        </section>

        <section className="product-admin-section">
          <h2>CATALOG &amp; INVENTORY</h2>
          <div className="mini-table-wrap">
            <table className="data-table product-admin-table">
              <thead>
                <tr>
                  <th>IMAGE</th>
                  <th>PRODUCT</th>
                  <th>PRICE</th>
                  <th>STOCK</th>
                  <th>ACTION</th>
                </tr>
              </thead>
              <tbody>
                {products.length === 0 && (
                  <tr><td colSpan={5} className="empty-row">No products in the catalog.</td></tr>
                )}
                {products.map((product) => (
                  <tr key={product._id}>
                    <td>
                      <img className="product-admin-thumb" src={product.imageUrl} alt="" />
                    </td>
                    <td>{product.name}</td>
                    <td>₱{formatPrice(product.price)}</td>
                    <td>{product.stock}</td>
                    <td>
                      <button
                        type="button"
                        className="danger sm"
                        onClick={() => removeProduct(product)}
                        disabled={removingId === product._id}
                      >
                        {removingId === product._id ? 'REMOVING...' : 'REMOVE'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="product-admin-section">
          <h2>PRODUCT HISTORY</h2>
          <div className="mini-table-wrap">
            <table className="data-table product-history-table">
              <thead>
                <tr>
                  <th>DATE</th>
                  <th>ACTION</th>
                  <th>PRODUCT</th>
                  <th>PRICE</th>
                  <th>BY</th>
                </tr>
              </thead>
              <tbody>
                {history.length === 0 && (
                  <tr><td colSpan={5} className="empty-row">No product changes recorded yet.</td></tr>
                )}
                {history.map((entry) => (
                  <tr key={entry._id}>
                    <td>{new Date(entry.createdAt).toLocaleString()}</td>
                    <td className={`product-history-action ${entry.action}`}>{entry.action}</td>
                    <td>{entry.productName}</td>
                    <td>₱{formatPrice(entry.price)}</td>
                    <td>
                      {entry.changedByName || entry.changedBy?.fullName || 'Admin'}
                      <span className="product-history-email">
                        {entry.changedByEmail || entry.changedBy?.email || ''}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  );
}
