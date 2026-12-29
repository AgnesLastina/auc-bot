// src/services/health.service.js
const mongoose = require('mongoose');
const bot = require('../bot/bot');
const Auction = require('../db/models/Auction');
const AuctionDraft = require('../db/models/AuctionDraft');
const User = require('../db/models/User');

const startedAt = Date.now();
let errorCount = 0;

function getStatus() {
  const uptimeMs = Date.now() - startedAt;
  const hours = Math.floor(uptimeMs / 3600000);
  const minutes = Math.floor((uptimeMs % 3600000) / 60000);
  const seconds = Math.floor((uptimeMs % 60000) / 1000);

  return {
    healthy: mongoose.connection.readyState === 1,
    uptime: `${hours}ч ${minutes}м ${seconds}с`,
    dbConnected: mongoose.connection.readyState === 1,
    errors: errorCount
  };
}

async function getStats() {
  const [activeAuctions, pendingDrafts, bannedUsers, totalUsers] = await Promise.all([
    Auction.countDocuments({ status: 'active' }),
    AuctionDraft.countDocuments({ status: 'pending_review' }),
    User.countDocuments({ isAuctionBanned: true }),
    User.countDocuments({})
  ]);

  return {
    activeAuctions,
    pendingDrafts,
    bannedUsers,
    totalUsers
  };
}

function incrementErrors() {
  errorCount++;
}

module.exports = { getStatus, getStats, incrementErrors };
