"""Image statistics used to compare renders with photographs.

Every image is reduced to the same size and JPEG quality first, so that
resolution and compression do not enter the comparison.
"""
import cv2
import numpy as np
from scipy.special import gamma

SIZE = (480, 320)
_G = np.arange(0.2, 10, 0.001)
_R = gamma(2 / _G) ** 2 / (gamma(1 / _G) * gamma(3 / _G))


def prepare(img):
    """BGR uint8, any size -> centre crop to 3:2, 480 x 320, JPEG quality 90."""
    h, w = img.shape[:2]
    if h > w:
        img = cv2.rotate(img, cv2.ROTATE_90_CLOCKWISE); h, w = w, h
    cw, ch = min(w, int(h * 1.5)), min(h, int(w / 1.5))
    img = img[(h - ch) // 2:(h + ch) // 2, (w - cw) // 2:(w + cw) // 2]
    img = cv2.resize(img, SIZE, interpolation=cv2.INTER_AREA)
    return cv2.imdecode(cv2.imencode('.jpg', img, [cv2.IMWRITE_JPEG_QUALITY, 90])[1], 1)


def _ggd(x):
    r = np.mean(np.abs(x)) ** 2 / (np.mean(x ** 2) + 1e-9)
    return _G[np.argmin((_R - r) ** 2)], np.sqrt(np.mean(x ** 2))


def _aggd(x):
    l, r = np.sqrt(np.mean(x[x < 0] ** 2)), np.sqrt(np.mean(x[x > 0] ** 2))
    g = l / (r + 1e-9); rr = np.mean(np.abs(x)) ** 2 / (np.mean(x ** 2) + 1e-9)
    rr *= (g ** 3 + 1) * (g + 1) / (g ** 2 + 1) ** 2
    a = _G[np.argmin((_R - rr) ** 2)]
    return a, (r - l) * gamma(2 / a) / np.sqrt(gamma(1 / a) * gamma(3 / a)), l, r


def _nss(y):
    """Natural scene statistics of locally normalised luminance (Mittal et al. 2012, 2013)."""
    mu = cv2.GaussianBlur(y, (7, 7), 7 / 6)
    sd = np.sqrt(np.abs(cv2.GaussianBlur(y * y, (7, 7), 7 / 6) - mu * mu))
    m = (y - mu) / (sd + 1)
    out = [*_ggd(m)]
    for dy, dx in ((0, 1), (1, 0), (1, 1), (1, -1)):
        a = m[:m.shape[0] - dy, max(0, -dx):m.shape[1] - max(0, dx)]
        b = m[dy:, max(0, dx):m.shape[1] - max(0, -dx)]
        out += _aggd(a * b)
    return out, sd


def slope(y):
    """Slope of the amplitude spectrum on log axes, averaged over orientation."""
    s = min(y.shape); y = y[:s, (y.shape[1] - s) // 2:(y.shape[1] + s) // 2]
    w = np.hanning(s); f = np.abs(np.fft.fftshift(np.fft.fft2((y - y.mean()) * np.outer(w, w))))
    v, u = np.indices(f.shape); r = np.hypot(u - s // 2, v - s // 2).astype(int)
    a = np.bincount(r.ravel(), f.ravel()) / np.maximum(1, np.bincount(r.ravel()))
    k = np.arange(4, int(s * 0.4))
    # Equal weight per octave
    e = np.geomspace(k[0], k[-1], 13); c = np.sqrt(e[1:] * e[:-1])
    p = [np.log(a[(np.arange(len(a)) >= lo) & (np.arange(len(a)) < hi + 1)].mean()) for lo, hi in zip(e[:-1], e[1:])]
    return -np.polyfit(np.log(c), p, 1)[0]


def readable(img):
    """The few statistics that are reported by name."""
    y = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY).astype(np.float32)
    b, g, r = [c.astype(np.float32) for c in cv2.split(img)]
    rg, yb = r - g, 0.5 * (r + g) - b
    colour = np.hypot(rg.std(), yb.std()) + 0.3 * np.hypot(rg.mean(), yb.mean())  # Hasler and Suesstrunk 2003
    _, sd = _nss(y)
    h, w = (sd.shape[0] // 16) * 16, (sd.shape[1] // 16) * 16
    block = sd[:h, :w].reshape(h // 16, 16, w // 16, 16).mean((1, 3))
    return {
        'slope': slope(y), 'flat': float((block < 1.5).mean() * 100), 'contrast': float(y.std()),
        'colour': float(colour), 'range': float(np.percentile(y, 98) - np.percentile(y, 2)),
    }


def vector(img):
    y = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY).astype(np.float32)
    a, _ = _nss(y)
    b, _ = _nss(cv2.resize(y, None, fx=0.5, fy=0.5, interpolation=cv2.INTER_AREA))
    lab = cv2.cvtColor(img, cv2.COLOR_BGR2LAB).astype(np.float32)
    grad = np.hypot(cv2.Sobel(y, cv2.CV_32F, 1, 0), cv2.Sobel(y, cv2.CV_32F, 0, 1))
    r = readable(img)
    return np.array(a + b + [
        r['slope'], np.sqrt(r['flat']), r['contrast'], np.log(r['colour'] + 1), r['range'],
        np.log(lab[..., 1].std() + 1), np.log(lab[..., 2].std() + 1),
        np.log(np.percentile(grad, 50) + 1), np.log(np.percentile(grad, 95) + 1), np.log(grad.mean() + 1),
    ])


class Photographs:
    """Gaussian model of the statistics of photographs, with a robust scale."""
    def __init__(self, V):
        self.mu, self.sd = V.mean(0), V.std(0) + 1e-9
        Z = (V - self.mu) / self.sd
        C = np.cov(Z.T); self.P = np.linalg.inv(0.9 * C + 0.1 * np.eye(len(C)))
        self.ref = np.sort(self.raw(V)); self.unit = np.median(self.ref)

    def raw(self, V):
        Z = (np.atleast_2d(V) - self.mu) / self.sd
        return np.sqrt(np.einsum('ij,jk,ik->i', Z, self.P, Z))

    def distance(self, V):
        """1.0 is the distance of the median photograph."""
        return self.raw(V) / self.unit
