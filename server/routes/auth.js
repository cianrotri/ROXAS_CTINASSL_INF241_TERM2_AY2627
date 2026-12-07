const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { body, validationResult } = require('express-validator');
const User = require('../models/User');
const { auth } = require('../middleware/auth');
const crypto = require('crypto');
const { Resend } = require('resend');
const { OAuth2Client } = require('google-auth-library');

const resend = new Resend(process.env.RESEND_API_KEY);

const router = express.Router();
const OTP_MAX_ATTEMPTS = 5;
const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
const OTP_SEND_WINDOW_MS = 60 * 60 * 1000;
const OTP_MAX_SENDS_PER_WINDOW = 5;

function signToken(user) {
  return jwt.sign({ id: user._id, role: user.role }, process.env.JWT_SECRET, {
    expiresIn: '7d',
  });
}

function userResponse(user) {
  return {
    id: user._id,
    email: user.email,
    fullName: user.fullName,
    age: user.age,
    birthday: user.birthday,
    address: user.address,
    phone: user.phone,
    role: user.role,
    emailVerified: user.emailVerified,
  };
}

function hashEmailOtp(code) {
  return crypto
    .createHmac('sha256', process.env.OTP_HASH_SECRET)
    .update(code)
    .digest('hex');
}

function createEmailOtp() {
  const code = crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');

  return {
    code,
    hash: hashEmailOtp(code),
    expiresAt: new Date(Date.now() + 10 * 60 * 1000),
  };
}

async function sendEmailOtp(email, code) {
  return resend.emails.send({
    from: process.env.EMAIL_FROM,
    to: email,
    subject: 'Verify your Chiikawa Shop email',
    text: `Your verification code is ${code}. It expires in 10 minutes.`,
  });
}

router.post(
  '/register',
  [
    body('email').isEmail().withMessage('Valid Gmail / email required'),
    body('password').isLength({ min: 6 }),
    body('fullName').notEmpty(),
    body('age').isInt({ min: 1 }),
    body('birthday').isISO8601(),
    body('address').notEmpty(),
    body('phone').notEmpty(),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }
    const { email, password, fullName, age, birthday, address, phone } = req.body;
    const existing = await User.findOne({ email: email.toLowerCase() });
    if (existing) {
      return res.status(400).json({ message: 'Email already registered' });
    }

    const otp = createEmailOtp();
    const hash = await bcrypt.hash(password, 10);
    const user = await User.create({
      email,
      password: hash,
      fullName,
      age,
      birthday,
      address,
      phone,
      emailOtpHash: otp.hash,
      emailOtpExpiresAt: otp.expiresAt,
      emailOtpAttempts: 0,
      emailOtpLastSentAt: new Date(),
      emailOtpSendWindowStartedAt: new Date(),
      emailOtpSendCount: 1,
    });

    try {
      const { error } = await sendEmailOtp(user.email, otp.code);

      if (error) {
        await User.deleteOne({ _id: user._id });
        return res.status(502).json({ message: 'Could not send verification email. Please try again.' });
      }
    } catch {
      await User.deleteOne({ _id: user._id });
      return res.status(502).json({ message: 'Could not send verification email. Please try again.' });
    }

    res.status(201).json({ message: 'Verification code sent', email: user.email });
  }
);

router.post(
  '/verify-email',
  [body('email').isEmail(), body('code').isString().matches(/^\d{6}$/)],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const email = req.body.email.trim().toLowerCase();
    const user = await User.findOne({ email });
    if (!user) {
      return res.status(400).json({ message: 'Invalid or expired verification code' });
    }
    if (user.emailVerified) {
      return res.json({ message: 'Email is already verified' });
    }

    if (user.emailOtpAttempts >= OTP_MAX_ATTEMPTS) {
      return res.status(429).json({ message: 'Too many attempts. Request a new code.' });
    }

    if (!user.emailOtpHash || !user.emailOtpExpiresAt || user.emailOtpExpiresAt <= new Date()) {
      return res.status(400).json({ message: 'Code expired or unavailable. Request a new code.' });
    }

    const expectedHash = Buffer.from(user.emailOtpHash, 'hex');
    const submittedHash = Buffer.from(hashEmailOtp(req.body.code), 'hex');
    const isValid = expectedHash.length === submittedHash.length && crypto.timingSafeEqual(expectedHash, submittedHash);

    if (!isValid) {
      user.emailOtpAttempts += 1;
      await user.save();
      if (user.emailOtpAttempts >= OTP_MAX_ATTEMPTS) {
        return res.status(429).json({ message: 'Too many attempts. Request a new code.' });
      }
      return res.status(400).json({ message: 'Invalid or expired verification code' });
    }

    user.emailVerified = true;
    user.emailOtpHash = null;
    user.emailOtpExpiresAt = null;
    user.emailOtpAttempts = 0;
    await user.save();

    res.json({ message: 'Email verified. You can now log in.' });
  }
);

router.post(
  '/resend-verification',
  [body('email').isEmail()],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const email = req.body.email.trim().toLowerCase();
    const user = await User.findOne({ email });
    if (!user || user.emailVerified) {
      return res.json({ message: 'If the account needs verification, a new code has been sent.' });
    }

    const now = new Date();
    if (user.emailOtpLastSentAt && now - user.emailOtpLastSentAt < OTP_RESEND_COOLDOWN_MS) {
      return res.status(429).json({ message: 'Please wait before requesting another code.' });
    }

    let windowStartedAt = user.emailOtpSendWindowStartedAt;
    let sendCount = user.emailOtpSendCount || 0;
    if (!windowStartedAt || now - windowStartedAt >= OTP_SEND_WINDOW_MS) {
      windowStartedAt = now;
      sendCount = 0;
    }
    if (sendCount >= OTP_MAX_SENDS_PER_WINDOW) {
      return res.status(429).json({ message: 'Too many codes requested. Try again later.' });
    }

    const otp = createEmailOtp();
    try {
      const { error } = await sendEmailOtp(user.email, otp.code);
      if (error) {
        return res.status(502).json({ message: 'Could not send verification email. Please try again.' });
      }
    } catch {
      return res.status(502).json({ message: 'Could not send verification email. Please try again.' });
    }

    user.emailOtpHash = otp.hash;
    user.emailOtpExpiresAt = otp.expiresAt;
    user.emailOtpAttempts = 0;
    user.emailOtpLastSentAt = now;
    user.emailOtpSendWindowStartedAt = windowStartedAt;
    user.emailOtpSendCount = sendCount + 1;
    await user.save();

    res.json({ message: 'If the account needs verification, a new code has been sent.' });
  }
);

router.post(
  '/login',
  [body('email').isEmail(), body('password').notEmpty()],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }
    const { email, password } = req.body;
    const user = await User.findOne({ email: email.toLowerCase() });
    if (!user || !(await bcrypt.compare(password, user.password))) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }
    if (!user.emailVerified) {
      return res.status(403).json({
        message: 'Please verify your email before logging in',
        code: 'EMAIL_NOT_VERIFIED',
      });
    }
    const token = signToken(user);
    res.json({ token, user: userResponse(user) });
  }
);

router.post(
  '/google',
  [body('credential').isString().notEmpty()],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }
    if (!process.env.GOOGLE_CLIENT_ID) {
      return res.status(503).json({ message: 'Google sign-in is not configured yet' });
    }

    let payload;
    try {
      const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);
      const ticket = await googleClient.verifyIdToken({
        idToken: req.body.credential,
        audience: process.env.GOOGLE_CLIENT_ID,
      });
      payload = ticket.getPayload();
    } catch {
      return res.status(401).json({ message: 'Google sign-in could not be verified' });
    }

    const email = payload?.email?.trim().toLowerCase();
    if (!email || payload.email_verified !== true || !email.endsWith('@gmail.com')) {
      return res.status(401).json({ message: 'Sign in with a verified Gmail account' });
    }

    const user = await User.findOne({ email });
    if (!user) {
      return res.status(404).json({ message: 'No account is set up for this Gmail address. Ask your teacher.' });
    }

    if (!user.emailVerified) {
      user.emailVerified = true;
      user.emailOtpHash = null;
      user.emailOtpExpiresAt = null;
      user.emailOtpAttempts = 0;
      await user.save();
    }

    const token = signToken(user);
    res.json({ token, user: userResponse(user) });
  }
);

router.get('/me', auth(), async (req, res) => {
  res.json({ user: userResponse(req.user) });
});

router.put(
  '/me',
  auth(),
  [
    body('fullName').optional().trim().notEmpty().withMessage('Name is required'),
    body('age').optional().isInt({ min: 1 }).withMessage('Age must be a positive number'),
    body('birthday').optional().isISO8601().withMessage('Birthday must be a valid date'),
    body('address').optional().trim().notEmpty().withMessage('Address is required'),
    body('phone').optional().trim().notEmpty().withMessage('Phone number is required'),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }
    const { fullName, age, birthday, address, phone } = req.body;
    const user = await User.findById(req.user._id);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }
    if (fullName !== undefined) user.fullName = fullName;
    if (age !== undefined) user.age = age;
    if (birthday !== undefined) user.birthday = birthday;
    if (address !== undefined) user.address = address;
    if (phone !== undefined) user.phone = phone;
    await user.save();
    res.json({ user: userResponse(user) });
  }
);

module.exports = router;
