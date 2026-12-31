const mongoose = require('mongoose');

const kkOrderSchema = new mongoose.Schema({
  userId: { type: Number, required: true, index: true },
  username: String,
  percent: { type: String, required: true }, // '>73%', '73%', '78%', '82%', '86%', '>86%'
  quantity: { type: Number, required: true, min: 1 },
  status: {
    type: String,
    enum: ['active', 'cancelled', 'responded'],
    default: 'active'
  },
  respondedBy: [{ type: Number }],
  createdAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, required: true, index: { expires: 0 } }
});

kkOrderSchema.index({ status: 1, createdAt: -1 });

module.exports = mongoose.model('KkOrder', kkOrderSchema);
