"""Writes the launcher icons from the 3D renders made by tools/icon.html.
   python3 scripts/apply_icon.py <final.png> <adaptive.png>
   final    = full-bleed square (legacy icon, round icon, Play Store icon, web icon)
   adaptive = same shot pulled back, used as the adaptive-icon background (launchers crop to the middle 2/3)"""
import glob, os, sys
from PIL import Image, ImageDraw
final, adaptive = Image.open(sys.argv[1]).convert('RGB'), Image.open(sys.argv[2]).convert('RGB')
res = 'android/app/src/main/res'
for d in glob.glob(res + '/mipmap-*dpi'):
    n = Image.open(d + '/ic_launcher.png').size[0]
    ic = final.resize((n, n), Image.LANCZOS); ic.save(d + '/ic_launcher.png')
    m = Image.new('L', (n * 4, n * 4), 0); ImageDraw.Draw(m).ellipse([0, 0, n * 4 - 1, n * 4 - 1], fill=255); m = m.resize((n, n), Image.LANCZOS)
    rnd = Image.new('RGBA', (n, n), (0, 0, 0, 0)); rnd.paste(ic, (0, 0), m); rnd.save(d + '/ic_launcher_round.png')
    f = Image.open(d + '/ic_launcher_foreground.png').size[0]
    adaptive.resize((f, f), Image.LANCZOS).save(d + '/ic_launcher_background.png')
    Image.new('RGBA', (f, f), (0, 0, 0, 0)).save(d + '/ic_launcher_foreground.png')
xml = '''<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@mipmap/ic_launcher_background"/>
    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>
</adaptive-icon>
'''
for name in ('ic_launcher.xml', 'ic_launcher_round.xml'):
    open(res + '/mipmap-anydpi-v26/' + name, 'w').write(xml)
final.resize((512, 512), Image.LANCZOS).save('store-icon-512.png')
final.resize((512, 512), Image.LANCZOS).save('public/icon.png')
print('icons written')
