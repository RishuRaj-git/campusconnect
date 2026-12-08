// Cloudinary storage helper — all uploads (PYQs, notes, documents) live here,
// never on local disk (local disk is wiped on every Render redeploy).
// Files are uploaded as authenticated-origin private-ish assets; downloads
// always flow through our API (auth + download counter), never direct links.
const cloudinary = require('cloudinary').v2;
const crypto = require('crypto');

if (process.env.CLOUDINARY_CLOUD_NAME) {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET
  });
}

function enabled() {
  return Boolean(process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET);
}

// Upload a multer-memory buffer. Returns { url, publicId, resourceType, ext }.
// PDFs go up as `raw`; images stay on `auto` for previews.
// QUIRK (verified live on this account): delivery URLs ending in `.pdf` get
// 401 "deny or ACL failure", while the identical bytes without the extension
// deliver 200. So public_ids stay extensionless and the real filename travels
// separately (DB `fileName`) — the frontend restores it on download.
function uploadBuffer(buffer, { folder = 'campusconnect/pyqs', filename = 'file', resourceType = 'auto' } = {}) {
  const ext = (filename.match(/\.[a-zA-Z0-9]{2,5}$/) || [''])[0].toLowerCase();
  const base = filename.replace(/\.[a-zA-Z0-9]{2,5}$/, '').replace(/[^a-zA-Z0-9-_]/g, '_').slice(-80) || 'file';
  // Raw PDFs stay extensionless (this account 401s `.pdf`-suffixed delivery);
  // images keep theirs. Real names travel in DB `fileName`, restored on download.
  // Random suffix prevents two same-named uploads in the same millisecond
  // from overwriting each other.
  const unique = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const publicId = (resourceType === 'raw' ? `${unique}-${base}` : `${unique}-${base}${ext}`).slice(0, 150);
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { folder, resource_type: resourceType, public_id: publicId },
      (err, result) => {
        if (err) return reject(err);
        resolve({ url: result.secure_url, publicId: result.public_id, resourceType: result.resource_type, ext, pages: result.pages });
      }
    );
    stream.end(buffer);
  });
}

async function destroyFile(publicId, resourceType) {
  if (!publicId) return;
  // destroy() needs the exact type ('image' | 'raw' | 'video') — 'auto' fails
  // silently, so try stored type first, then the other two as fallback.
  const types = [resourceType, 'image', 'raw', 'video'].filter((t, i, a) => t && a.indexOf(t) === i);
  for (const t of types) {
    try {
      const r = await cloudinary.uploader.destroy(publicId, { resource_type: t });
      if (r.result === 'ok' || r.result === 'not found') return;
    } catch (e) { /* try next type */ }
  }
  console.error('Cloudinary destroy failed for', publicId);
}

function isAllowedStorageUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    return u.protocol === 'https:' && u.hostname === 'res.cloudinary.com';
  } catch {
    return false;
  }
}

function isAllowedCloudinarySignedUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    return u.protocol === 'https:' && (u.hostname === 'res.cloudinary.com' || u.hostname === 'api.cloudinary.com');
  } catch {
    return false;
  }
}

// Fetches a stored Cloudinary asset with automatic fallbacks for Cloudinary's
// `.pdf` ACL quirk: tries extensionless rawUrl first, then fileUrl, then
// server-signed Cloudinary download URLs for legacy PDFs.
async function fetchCloudinaryAsset({ fileUrl, rawUrl, publicId, rawPublicId, resourceType, fileName } = {}) {
  const candidates = [];
  if (rawUrl && isAllowedStorageUrl(rawUrl)) candidates.push(rawUrl);
  if (fileUrl && fileUrl !== rawUrl && isAllowedStorageUrl(fileUrl)) candidates.push(fileUrl);

  let lastErr = new Error('No valid storage URL');
  for (const url of candidates) {
    try {
      const upstream = await fetch(url, { signal: AbortSignal.timeout(20000) });
      if (upstream.ok && upstream.body) return upstream;
      lastErr = new Error(`upstream ${upstream.status}`);
    } catch (err) {
      lastErr = err;
    }
  }

  if (enabled() && (rawPublicId || publicId)) {
    const path = require('path');
    const ext = path.extname(fileName || '').replace(/^\./, '').toLowerCase();
    const expiresAt = Math.floor(Date.now() / 1000) + 180;
    const fallbacks = [];

    if (rawPublicId) {
      fallbacks.push(cloudinary.utils.private_download_url(rawPublicId, '', {
        resource_type: 'raw',
        type: 'upload',
        expires_at: expiresAt
      }));
      fallbacks.push(cloudinary.url(rawPublicId, {
        resource_type: 'raw',
        type: 'upload',
        sign_url: true,
        secure: true
      }));
    }
    if (publicId) {
      const rType = resourceType || 'image';
      fallbacks.push(cloudinary.utils.private_download_url(publicId, rType === 'raw' ? '' : (ext || 'pdf'), {
        resource_type: rType,
        type: 'upload',
        expires_at: expiresAt
      }));
      fallbacks.push(cloudinary.url(publicId, {
        resource_type: rType,
        type: 'upload',
        sign_url: true,
        secure: true
      }));
    }

    for (const signedUrl of fallbacks) {
      if (!isAllowedCloudinarySignedUrl(signedUrl)) continue;
      try {
        const upstream = await fetch(signedUrl, { signal: AbortSignal.timeout(20000) });
        if (upstream.ok && upstream.body) return upstream;
        lastErr = new Error(`signed upstream ${upstream.status}`);
      } catch (err) {
        lastErr = err;
      }
    }
  }
  throw lastErr;
}

module.exports = { cloudinary, enabled, uploadBuffer, destroyFile, isAllowedStorageUrl, fetchCloudinaryAsset };
