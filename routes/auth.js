import express from "express";
import {
  register, login, refresh, logout,
  revokeAllForUser, forgotPassword, resetPassword
} from "../controllers/authController.js";
import { protect } from "../middleware/auth.js";

const router = express.Router();

router.post("/register", register);
router.post("/login", login);
router.post("/refresh", refresh); // exchange refresh -> new access + rotated refresh
router.post("/logout", logout); // revoke specific refresh token
router.post("/forgot-password", forgotPassword);
router.post("/reset-password", resetPassword);

// protected route to revoke all sessions for current user
router.post("/revoke-all", protect, revokeAllForUser);

export default router;
