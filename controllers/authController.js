import crypto from "crypto";
import User from "../models/User.js";
import RefreshToken from "../models/RefreshToken.js";
import transporter from "../config/mailer.js";
import {
  createAccessToken,
  createAndStoreRefreshToken,
  verifyRefreshToken,
  deleteRefreshToken,
  deleteAllRefreshTokensForUser
} from "../utils/tokenService.js";

/**
 * Register -> returns access + refresh
 */
export const register = async (req, res, next) => {
  try {
    const { name, email, password } = req.body;
    if (!email || !password) return res.status(400).json({ message: "email & password required" });
    if (password && password.length < 8) return res.status(400).json({ message: "password must be at least 8 characters" });

    const exists = await User.findOne({ email });
    if (exists) return res.status(400).json({ message: "User already exists" });

    const user = await User.create({ name, email, password });

    const accessToken = createAccessToken(user._id);
    const { refreshPlain } = await createAndStoreRefreshToken(user._id);

    res.status(201).json({
      user: { id: user._id, name: user.name, email: user.email },
      accessToken,
      refreshToken: refreshPlain
    });
  } catch (err) {
    next(err);
  }
};

/**
 * Login -> returns access + refresh
 */
export const login = async (req, res, next) => {
  try {
    const { email, password } = req.body;
    const user = await User.findOne({ email }).select("+password");
    if (!user) return res.status(401).json({ message: "Invalid credentials" });

    const ok = await user.matchPassword(password);
    if (!ok) return res.status(401).json({ message: "Invalid credentials" });

    const accessToken = createAccessToken(user._id);
    const { refreshPlain } = await createAndStoreRefreshToken(user._id);

    res.json({
      user: { id: user._id, name: user.name, email: user.email },
      accessToken,
      refreshToken: refreshPlain
    });
  } catch (err) {
    next(err);
  }
};

/**
 * Refresh -> client sends refreshToken (plaintext).
 * We verify that it exists & not expired (using hashed match), delete it (rotate),
 * and issue new access + refresh.
 */
export const refresh = async (req, res, next) => {
  try {
    const { refreshToken } = req.body;
    if (!refreshToken) return res.status(400).json({ message: "Refresh token required" });

    const tokenRecord = await verifyRefreshToken(refreshToken);
    if (!tokenRecord) return res.status(403).json({ message: "Invalid refresh token" });

    const user = await User.findById(tokenRecord.userId);
    if (!user) {
      await RefreshToken.deleteOne({ _id: tokenRecord._id });
      return res.status(404).json({ message: "User not found" });
    }

    // rotate: delete old token
    await RefreshToken.deleteOne({ _id: tokenRecord._id });

    // issue new tokens
    const accessToken = createAccessToken(user._id);
    const { refreshPlain } = await createAndStoreRefreshToken(user._id);

    res.json({ accessToken, refreshToken: refreshPlain });
  } catch (err) {
    next(err);
  }
};

/**
 * Logout -> client provides the refresh token to revoke (or cookie).
 */
export const logout = async (req, res, next) => {
  try {
    const { refreshToken } = req.body;
    if (!refreshToken) return res.status(400).json({ message: "Refresh token required" });

    await deleteRefreshToken(refreshToken);
    res.json({ message: "Logged out (refresh token revoked)" });
  } catch (err) {
    next(err);
  }
};

/**
 * Revoke all refresh tokens for the authenticated user (force logout everywhere)
 * Protected route — requires access token.
 */
export const revokeAllForUser = async (req, res, next) => {
  try {
    await deleteAllRefreshTokensForUser(req.user._id);
    res.json({ message: "All sessions revoked" });
  } catch (err) {
    next(err);
  }
};

/**
 * Forgot password: create reset token (store hashed on user), email user.
 */
export const forgotPassword = async (req, res, next) => {
  try {
    const { email } = req.body;
    const user = await User.findOne({ email });
    if (!user) return res.status(404).json({ message: "User not found" });

    const resetPlain = crypto.randomBytes(32).toString("hex");
    const resetHash = crypto.createHash("sha256").update(resetPlain).digest("hex");

    user.resetPasswordToken = resetHash;
    user.resetPasswordExpire = Date.now() + 60 * 60 * 1000; // 1 hour
    await user.save({ validateBeforeSave: false });

    const resetUrl = `${process.env.CLIENT_URL}/reset-password/${resetPlain}`;
    const html = `<p>You requested a password reset. Click the link below to reset your password (valid 1 hour):</p>
                  <p><a href="${resetUrl}">${resetUrl}</a></p>`;

    await transporter.sendMail({
      from: process.env.SMTP_USER,
      to: user.email,
      subject: "Password Reset",
      html
    });

    res.json({ message: "Password reset link sent" });
  } catch (err) {
    next(err);
  }
};

/**
 * Reset password: client sends { token, newPassword }.
 * We lookup user by hashed token, ensure not expired, set new password,
 * clear reset fields, and revoke all refresh tokens for that user.
 * Optionally issue new tokens (here we issue new tokens so user is logged in).
 */
export const resetPassword = async (req, res, next) => {
  try {
    const { token, newPassword } = req.body;
    if (!token || !newPassword) return res.status(400).json({ message: "token & newPassword required" });

    const hash = crypto.createHash("sha256").update(token).digest("hex");
    const user = await User.findOne({
      resetPasswordToken: hash,
      resetPasswordExpire: { $gt: Date.now() }
    });

    if (!user) return res.status(400).json({ message: "Invalid or expired token" });

    user.password = newPassword;
    user.resetPasswordToken = undefined;
    user.resetPasswordExpire = undefined;
    await user.save();

    // force logout everywhere
    await deleteAllRefreshTokensForUser(user._id);

    // Optionally issue tokens to log the user in immediately:
    const accessToken = createAccessToken(user._id);
    const { refreshPlain } = await createAndStoreRefreshToken(user._id);

    res.json({ message: "Password reset successful", accessToken, refreshToken: refreshPlain });
  } catch (err) {
    next(err);
  }
};
