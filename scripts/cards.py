# Scales card sources to 960x600 JPG under 100 KB (docs/catalog), and recompresses docs/images PNGs.
import glob, os
from PIL import Image
order = ['02-overlap', '04-lift', '03-blocked', '06-activation', '01-setup', '05-explain']
os.makedirs('docs/catalog', exist_ok=True)
for i, name in enumerate(order, 1):
    im = Image.open(f'/tmp/pdcr-cards/{name}.png').convert('RGB').resize((960, 600), Image.LANCZOS)
    out = f'docs/catalog/partner-data-clean-room-{i}.jpg'
    for q in (86, 80, 74, 68, 60):
        im.save(out, 'JPEG', quality=q, optimize=True, progressive=True)
        if os.path.getsize(out) < 100_000: break
    print(out, os.path.getsize(out) // 1024, 'KB')
for f in glob.glob('docs/images/*.png'):
    Image.open(f).convert('RGB').quantize(256, method=2).save(f, optimize=True)
    print(f, os.path.getsize(f) // 1024, 'KB')
