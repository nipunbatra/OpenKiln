"""From radiance to picture: atmosphere, optics, sampling, noise, colour processing.

Input is a finely sampled linear picture on a scale where level white ground is 1.
"""
from math import cos, log, pi, radians, sin

import cv2
import numpy as np

from maps import srgb8

# SOURCED: Sentinel-2 L1C data quality report, March 2024. Modulation is the mean of the along- and
# across-track values of S2A in red, green, blue; SNR is at the reference radiance of each band.
S2_MTF, S2_SNR = (.280, .315, .335), (219, 235, 206)


def psf_sigma(mtf, gsd):
    """Gaussian width, m, that leaves the stated modulation at the Nyquist frequency."""
    return gsd * (-2 * log(mtf)) ** .5 / pi


def air(img, haze, dist=None):
    """Haze. Overhead: one path through the air. Oblique: grows with distance (m) per pixel."""
    path, loss = np.array([.026, .033, .041]), np.array([.15, .17, .21])
    if dist is None:
        return img * (1 - loss * haze) + path * haze
    t = np.exp(-dist[..., None] * np.array([.8, .95, 1.15]) * (.06 + .34 * haze) / 1000)
    return img * t + np.array([.40, .43, .46]) * (1 - t)


def ground_distance(o, size, far=6000):
    """Distance along each ray of a perspective camera to level ground."""
    w, h = size
    M = np.array(o.matrix_world)
    f = o.data.lens / o.data.sensor_width * w
    x, y = np.meshgrid(np.arange(w) + .5 - w / 2, h / 2 - np.arange(h) - .5)
    d = np.stack([x / f, y / f, -np.ones_like(x)], -1)
    n = np.linalg.norm(d, axis=-1)
    dz = d @ M[2, :3]
    t = np.where(dz < -1e-4, -(M[2, 3] - 1) / np.minimum(dz, -1e-4), far)
    return np.minimum(t * n, far).astype(np.float32)


def sample(img, fine, gsd, mtf, phase, size):
    """Blur by the system response and read one value per ground sample."""
    out = np.empty((size, size, 3), np.float32)
    h, w = img.shape[:2]
    k = gsd / fine
    for b in range(3):
        s = psf_sigma(mtf[b], gsd) / fine
        q = cv2.GaussianBlur(img[..., b], (0, 0), s) if s > .3 else img[..., b]
        M = np.float64([[k, 0, w / 2 + (.5 + phase[0] - size / 2) * k - .5], [0, k, h / 2 + (.5 + phase[1] - size / 2) * k - .5]])
        out[..., b] = cv2.warpAffine(q.astype(np.float32), M, (size, size), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REFLECT)
    return out


def noise(img, snr, r, ref=.1):
    return img + r.standard_normal(img.shape) * ref / np.asarray(snr) * np.sqrt(np.maximum(img, 0) / ref + .05)


def sharpen(img, amount, s=.9):
    return img + amount * (img - cv2.GaussianBlur(img.astype(np.float32), (0, 0), s))


def tone(img, black, white, gamma, saturation=1.0, tint=(1, 1, 1)):
    v = np.clip((img * np.asarray(tint) - black) / (white - black), 0, None) ** (1 / gamma)
    y = (v @ [.299, .587, .114])[..., None]
    return np.clip(np.round(255 * (y + (v - y) * saturation)), 0, 255).astype(np.uint8)


def jpeg(img, quality):
    return cv2.imdecode(cv2.imencode(".jpg", img[..., ::-1], [cv2.IMWRITE_JPEG_QUALITY, quality])[1], 1)[..., ::-1]


def sentinel2(img, fine, size, haze, r, phase=(0, 0), white=.30):
    """10 m picture with a linear scale from 0 to `white` reflectance (ASSUMED: ask how the dataset was scaled)."""
    return tone(noise(sample(air(img, haze), fine, 10, S2_MTF, phase, size), S2_SNR, r), 0, white, 1)


def vhr(img, fine, gsd, size, haze, r, phase=(0, 0), look="cool"):
    """Web-map picture. ASSUMED: modulation 0.12, SNR about 60, sharpening and JPEG as judged from real tiles."""
    v = noise(sample(air(img, haze), fine, gsd, (.12,) * 3, phase, size), (60, 64, 58), r)
    looks = dict(cool=dict(black=.018, white=.40, gamma=1.75, saturation=1.0, tint=(.96, 1.0, 1.10)), warm=dict(black=.02, white=.36, gamma=1.6, saturation=1.08, tint=(1.05, 1, .95)), dark=dict(black=.020, white=.46, gamma=1.6, saturation=1.0, tint=(1, 1, .94)))
    return jpeg(tone(sharpen(v, .55), **looks[look]), 80)


def handheld(img, dist, haze, r):
    """Small drone camera: soft shoulder, slight glow, grain and sharpening."""
    v = air(img, haze, dist)
    v = v / np.percentile(v.mean(-1), 82) * .42
    v = v + .02 * cv2.GaussianBlur(v.astype(np.float32), (0, 0), 14)
    v = v * (1 + .16 * v) / (1 + v * .78)
    v = np.maximum(v - .012, 0) * 1.03
    v = noise(sharpen(v, .6, .8), (75,) * 3, r)
    y = (v @ [.3, .59, .11])[..., None]
    return jpeg(srgb8(np.clip(y + (v - y) * 1.04, 0, 1)), 90)
