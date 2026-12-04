const mongoose = require('mongoose');

const productHistorySchema = new mongoose.Schema(
  {
    productId: { type: mongoose.Schema.Types.ObjectId },
    productName: { type: String, required: true },
    action: { type: String, enum: ['added', 'removed'], required: true },
    price: { type: Number, required: true },
    imageUrl: { type: String, default: '' },
    changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    changedByName: { type: String, required: true },
    changedByEmail: { type: String, required: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('ProductHistory', productHistorySchema);
