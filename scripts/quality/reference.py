"""Build photographs.npz from a folder of photographs.

    python3 scripts/quality/reference.py path/to/BSDS500/data/images

Only the statistics are stored, not the images. To compare with photographs of
kilns instead, pass a folder that holds a few hundred of them.
"""
import pathlib
import sys

import cv2
import numpy as np

from features import prepare, readable, vector

files = sorted(p for p in pathlib.Path(sys.argv[1]).rglob('*') if p.suffix.lower() in ('.jpg', '.jpeg', '.png'))
images = [prepare(im) for im in (cv2.imread(str(p)) for p in files) if im is not None]
keep = np.array([vector(i) for i in images])
names = list(readable(images[0]))
table = np.array([[readable(i)[k] for k in names] for i in images])
ok = np.isfinite(keep).all(1)
np.savez_compressed(pathlib.Path(__file__).with_name('photographs.npz'), vectors=keep[ok].astype(np.float32), readable=table[ok].astype(np.float32), names=names)
print(f'{ok.sum()} photographs')
