import jwt from "jsonwebtoken";
import crypto from "crypto";
import RefreshToken from "../models/RefreshToken.js";

/**
 * Create access token (JWT)
 */
export const createAccessToken = (userId) => {
  return jwt.sign({ id: userId }, process.env.ACCESS_TOKEN_SECRET, {
    expiresIn: process.env.ACCESS_TOKEN_EXPIRES_IN || "15m",
  });
};

/**
 * Create refresh token (random string), store hashed in DB and return plaintext to client.
 * Uses REFRESH_TOKEN_EXPIRES_DAYS from env.
 */
export const createAndStoreRefreshToken = async (userId) => {
  const refreshPlain = crypto.randomBytes(64).toString("hex");
  const tokenHash = crypto.createHash("sha256").update(refreshPlain).digest("hex");
  const expiresDays = Number(process.env.REFRESH_TOKEN_EXPIRES_DAYS || 7);
  const expiresAt = new Date(Date.now() + expiresDays * 24 * 60 * 60 * 1000);

  await RefreshToken.create({
    userId,
    tokenHash,
    expiresAt
  });

  return { refreshPlain, expiresAt };
};

/**
 * Verify refresh token: hash received token, find DB entry and check expiry.
 * If found, return the record. If not, null.
 */
export const verifyRefreshToken = async (refreshPlain) => {
  const tokenHash = crypto.createHash("sha256").update(refreshPlain).digest("hex");
  const tokenRecord = await RefreshToken.findOne({ tokenHash });
  if (!tokenRecord) return null;
  if (tokenRecord.expiresAt < new Date()) {
    // expired - remove
    await RefreshToken.deleteOne({ _id: tokenRecord._id });
    return null;
  }
  return tokenRecord;
};

/**
 * Delete refresh token by plaintext (hash and remove) — used for logout.
 */
export const deleteRefreshToken = async (refreshPlain) => {
  const tokenHash = crypto.createHash("sha256").update(refreshPlain).digest("hex");
  await RefreshToken.deleteOne({ tokenHash });
};

/**
 * Delete all refresh tokens for a user (useful after password reset).
 */
export const deleteAllRefreshTokensForUser = async (userId) => {
  await RefreshToken.deleteMany({ userId });
};
