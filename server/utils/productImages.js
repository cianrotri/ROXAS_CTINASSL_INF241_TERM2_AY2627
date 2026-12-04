const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const sharp = require('sharp');

const IMAGE_DIRECTORY = path.join(__dirname, '..', 'uploads');
const MAX_IMAGE_PIXELS = 16_777_216;
const SUPPORTED_FORMATS = new Set(['jpeg', 'png', 'webp']);

class InvalidProductImageError extends Error {}

async function saveProductImage(file) {
  let metadata;
  try {
    metadata = await sharp(file.buffer, { limitInputPixels: MAX_IMAGE_PIXELS }).metadata();
  } catch {
    throw new InvalidProductImageError('The selected file is not a valid image.');
  }

  if (!SUPPORTED_FORMATS.has(metadata.format)) {
    throw new InvalidProductImageError('Upload a JPEG, PNG, or WebP image.');
  }
  if (
    !metadata.width ||
    !metadata.height ||
    metadata.width > 4096 ||
    metadata.height > 4096 ||
    metadata.width * metadata.height > MAX_IMAGE_PIXELS ||
    (metadata.pages && metadata.pages > 1)
  ) {
    throw new InvalidProductImageError('Images must be at most 4096 × 4096 pixels and cannot be animated.');
  }

  let image;
  try {
    image = await sharp(file.buffer, { limitInputPixels: MAX_IMAGE_PIXELS })
      .rotate()
      .webp({ quality: 85 })
      .toBuffer();
  } catch {
    throw new InvalidProductImageError('The selected image could not be processed.');
  }

  await fs.mkdir(IMAGE_DIRECTORY, { recursive: true });
  const filename = `${crypto.randomBytes(16).toString('hex')}.webp`;
  const imagePath = path.join(IMAGE_DIRECTORY, filename);
  try {
    await fs.writeFile(imagePath, image, { flag: 'wx' });
  } catch (error) {
    try {
      await fs.unlink(imagePath);
    } catch (cleanupError) {
      if (cleanupError.code !== 'ENOENT') throw cleanupError;
    }
    throw error;
  }
  return `/api/uploads/${filename}`;
}

async function removeProductImage(imageUrl) {
  const match = /^\/api\/uploads\/([a-f0-9]{32}\.webp)$/.exec(imageUrl || '');
  if (!match) return;

  try {
    await fs.unlink(path.join(IMAGE_DIRECTORY, match[1]));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

module.exports = { InvalidProductImageError, removeProductImage, saveProductImage };
