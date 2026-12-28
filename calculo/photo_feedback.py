"""Measure parallel high-contrast edges in two coplanar image regions."""
import base64
import io
import numpy as np
from PIL import Image, ImageOps


def width(image, rect, light):
    x,y,w,h = rect
    if not all(type(v) is int for v in rect) or min(x,y)<0 or w<12 or h<5 or x+w>image.width or y+h>image.height:
        raise ValueError('Invalid ROI. Use [left, top, width, height] in pixels.')
    pixels = np.asarray(image.crop((x,y,x+w,y+h)),dtype=float)
    if light:
        pixels = 255-pixels
    profile = np.median(pixels,axis=0)
    if profile.max()-profile.min()<60:
        raise ValueError('Insufficient contrast')
    mask = pixels < (profile.max()+profile.min())/2
    spans = []
    for row in mask:
        indices = np.flatnonzero(row)
        if len(indices)>=6 and indices[0]>0 and indices[-1]<w-1 and indices[-1]-indices[0]+1==len(indices):
            spans.append((indices[0],indices[-1]))
    if len(spans)<.8*h or np.max(np.std(spans,axis=0))>1.5:
        raise ValueError('Need a single straight vertical feature with clear margins on both sides')
    return float(np.median([r-l+1 for l,r in spans]))


def feedback(a):
    data = base64.b64decode(a['image_base64'],validate=True)
    with Image.open(io.BytesIO(data),formats=['JPEG','PNG']) as raw:
        if raw.width*raw.height>12000000:
            raise ValueError('Use at most 12 MP')
        image = ImageOps.exif_transpose(raw).convert('L')
    ref = width(image,a['reference_roi'],a.get('reference_light',False))
    part = width(image,a['feature_roi'],a.get('feature_light',False))
    target, known = a['target_mm'],a['reference_mm']
    if not (known>0 and target>0 and ref>=20):
        raise ValueError('Positive dimensions and reference of at least 20 px required')
    measured = known*part/ref
    delta = target-measured
    bound = known*(part+2)/(ref-2)-measured
    return dict(measured_mm=measured, reference_px=ref, feature_px=part, correction_mm=delta,
                sampling_bound_mm=bound, resolved=abs(delta)>bound,
                limits='Two-pixel sensitivity only. Perspective, blur, lens distortion and reference error excluded. Verify with calipers before applying.')
