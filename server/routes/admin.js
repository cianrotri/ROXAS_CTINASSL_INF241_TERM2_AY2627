const express = require('express');
const multer = require('multer');
const Product = require('../models/Product');
const InventoryHistory = require('../models/InventoryHistory');
const ProductHistory = require('../models/ProductHistory');
const User = require('../models/User');
const Order = require('../models/Order');
const Delivery = require('../models/Delivery');
const {
  InvalidProductImageError,
  removeProductImage,
  saveProductImage,
} = require('../utils/productImages');
const { auth } = require('../middleware/auth');

const router = express.Router();
const adminOnly = auth('admin');

const RIDERS = ['Momo Rider', 'Hachiware Express', 'Usagi Dash', 'Chiikawa Courier'];
const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

const productImageUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 1,
    fields: 2,
    parts: 3,
    fieldNameSize: 100,
    fieldSize: 2048,
  },
  fileFilter(req, file, callback) {
    if (!ALLOWED_IMAGE_MIME_TYPES.has(file.mimetype)) {
      return callback(new Error('Upload a JPEG, PNG, or WebP image.'));
    }
    callback(null, true);
  },
});

function parseProductImage(req, res, next) {
  productImageUpload.single('image')(req, res, (error) => {
    if (!error) return next();
    if (error.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ message: 'Image must be 5 MB or smaller.' });
    }
    return res.status(400).json({ message: error.message || 'Invalid image upload.' });
  });
}

router.get('/products', adminOnly, async (req, res) => {
  const products = await Product.find().sort({ name: 1 });
  res.json(products);
});

router.get('/products/history', adminOnly, async (req, res) => {
  const history = await ProductHistory.find()
    .sort({ createdAt: -1 })
    .populate('changedBy', 'fullName email');
  res.json(history);
});

router.post('/products', adminOnly, parseProductImage, async (req, res) => {
  const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
  const rawPrice = req.body.price;
  const price =
    typeof rawPrice === 'number'
      ? rawPrice
      : typeof rawPrice === 'string' && rawPrice.trim()
        ? Number(rawPrice)
        : NaN;
  if (!name || name.length > 120 || !Number.isFinite(price) || price < 0 || !req.file) {
    return res.status(400).json({ message: 'Name, a valid price, and an image are required.' });
  }

  let imageUrl;
  let product;
  try {
    imageUrl = await saveProductImage(req.file);
    product = await Product.create({ name, price, imageUrl, stock: 0 });
    await ProductHistory.create({
      productId: product._id,
      productName: product.name,
      action: 'added',
      price: product.price,
      imageUrl: product.imageUrl,
      changedBy: req.user._id,
      changedByName: req.user.fullName,
      changedByEmail: req.user.email,
    });
    res.status(201).json(product);
  } catch (error) {
    if (product) await Product.deleteOne({ _id: product._id });
    if (imageUrl) await removeProductImage(imageUrl);
    if (error instanceof InvalidProductImageError) {
      return res.status(400).json({ message: error.message });
    }
    throw error;
  }
});

router.delete('/products/:id', adminOnly, async (req, res) => {
  const product = await Product.findById(req.params.id);
  if (!product) {
    return res.status(404).json({ message: 'Product not found' });
  }

  await ProductHistory.create({
    productId: product._id,
    productName: product.name,
    action: 'removed',
    price: product.price,
    imageUrl: product.imageUrl,
    changedBy: req.user._id,
    changedByName: req.user.fullName,
    changedByEmail: req.user.email,
  });
  await User.updateMany(
    { 'cart.product': product._id },
    { $pull: { cart: { product: product._id } } }
  );
  await product.deleteOne();
  await removeProductImage(product.imageUrl);
  res.json({ message: 'Product removed' });
});

router.get('/inventory', adminOnly, async (req, res) => {
  const products = await Product.find().sort({ name: 1 });
  res.json(products);
});

router.post('/inventory/:productId/restock', adminOnly, async (req, res) => {
  const { quantity, note } = req.body;
  const qty = parseInt(quantity, 10);
  if (!qty || qty < 1) {
    return res.status(400).json({ message: 'Quantity must be at least 1' });
  }
  const product = await Product.findById(req.params.productId);
  if (!product) {
    return res.status(404).json({ message: 'Product not found' });
  }
  const previousStock = product.stock;
  product.stock += qty;
  product.lastRestock = new Date();
  await product.save();
  await InventoryHistory.create({
    product: product._id,
    quantityAdded: qty,
    previousStock,
    newStock: product.stock,
    note: note || '',
    addedBy: req.user._id,
  });
  res.json(product);
});

router.get('/inventory/:productId/history', adminOnly, async (req, res) => {
  const history = await InventoryHistory.find({ product: req.params.productId })
    .sort({ createdAt: -1 })
    .populate('addedBy', 'fullName email');
  res.json(history);
});

router.get('/orders', adminOnly, async (req, res) => {
  const { search, status, from, to } = req.query;
  const filter = {};
  if (status && ['on_delivery', 'completed', 'cancelled'].includes(status)) {
    filter.status = status;
  }
  if (from || to) {
    filter.createdAt = {};
    if (from) filter.createdAt.$gte = new Date(from);
    if (to) {
      const end = new Date(to);
      end.setHours(23, 59, 59, 999);
      filter.createdAt.$lte = end;
    }
  }
  let query = Order.find(filter).populate('user', 'fullName email phone').sort({ createdAt: -1 });
  let orders = await query;
  const rawSearch = typeof search === 'string' ? search.trim() : '';
  if (rawSearch) {
    const s = rawSearch.toLowerCase();
    orders = orders.filter((o) => {
      const orderNumber = (o.orderNumber || '').toLowerCase();
      const fullName = (
        o.user?.fullName ||
        o.customerSnapshot?.fullName ||
        ''
      ).toLowerCase();
      const email = (o.user?.email || '').toLowerCase();
      const phone = (o.user?.phone || o.customerSnapshot?.phone || '').toLowerCase();
      return (
        orderNumber.includes(s) ||
        fullName.includes(s) ||
        email.includes(s) ||
        phone.includes(s)
      );
    });
  }
  res.json(orders);
});

router.patch('/orders/:id/ship', adminOnly, async (req, res) => {
  const order = await Order.findById(req.params.id);
  if (!order) {
    return res.status(404).json({ message: 'Order not found' });
  }
  if (order.status !== 'on_delivery') {
    return res.status(400).json({ message: 'Order is not shippable' });
  }
  order.shippedAt = new Date();
  await order.save();

  let delivery = await Delivery.findOne({ order: order._id });
  if (delivery) {
    delivery.riderName = RIDERS[Math.floor(Math.random() * RIDERS.length)];
    delivery.steps = delivery.steps.map((step, i) => {
      const completed = i <= 2;
      return {
        label: step.label,
        completed,
        completedAt: completed ? new Date() : undefined,
      };
    });
    delivery.currentStepIndex = 2;
    await delivery.save();
  }
  res.json({ order, delivery });
});

router.patch('/orders/:id/cancel', adminOnly, async (req, res) => {
  const order = await Order.findById(req.params.id);
  if (!order) return res.status(404).json({ message: 'Order not found' });
  if (order.status === 'completed') {
    return res.status(400).json({ message: 'Cannot cancel completed order' });
  }
  order.status = 'cancelled';
  order.cancelledAt = new Date();
  await order.save();
  res.json(order);
});

router.delete('/orders/:id', adminOnly, async (req, res) => {
  const order = await Order.findById(req.params.id);
  if (!order) {
    return res.status(404).json({ message: 'Order not found' });
  }
  await Delivery.deleteMany({ order: order._id });
  await order.deleteOne();
  res.json({ message: 'Order deleted' });
});

router.get('/deliveries', adminOnly, async (req, res) => {
  const deliveries = await Delivery.find()
    .populate({
      path: 'order',
      populate: { path: 'user', select: 'fullName email address phone' },
    })
    .sort({ updatedAt: -1 });
  res.json(deliveries);
});

router.patch('/deliveries/:id/advance', adminOnly, async (req, res) => {
  const delivery = await Delivery.findById(req.params.id);
  if (!delivery) return res.status(404).json({ message: 'Delivery not found' });
  const next = delivery.currentStepIndex + 1;
  if (next >= delivery.steps.length) {
    return res.status(400).json({ message: 'Already at final step' });
  }
  delivery.steps[next].completed = true;
  delivery.steps[next].completedAt = new Date();
  delivery.currentStepIndex = next;
  if (!delivery.riderName || delivery.riderName === 'Pending assignment') {
    delivery.riderName = RIDERS[Math.floor(Math.random() * RIDERS.length)];
  }
  await delivery.save();
  res.json(delivery);
});

module.exports = router;