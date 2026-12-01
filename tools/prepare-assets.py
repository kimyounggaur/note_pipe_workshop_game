#!/usr/bin/env python3
"""Prepare the existing Note Pipe Workshop 3D collection for the web app."""

import argparse
import hashlib
import json
from pathlib import Path
import shutil

from PIL import Image


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def image_limit(asset):
    category = asset['category']
    if category == '03_backgrounds':
        return 800
    if category == '01_buildings':
        return 512
    if category == '04_ui':
        return 160 if asset['id'].startswith('icon_') else 512
    return 320


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path, help='Extracted Note_Pipe_Workshop_3D folder')
    parser.add_argument('--project', type=Path, default=Path(__file__).resolve().parents[1])
    args = parser.parse_args()
    source = args.source.resolve()
    project = args.project.resolve()
    original = json.loads((source / 'manifest.json').read_text())
    assets = original['assets']
    if len(assets) != 42 or len({asset['id'] for asset in assets}) != 42:
        raise ValueError('Expected the original 42 uniquely named assets')

    art = project / 'assets' / 'art'
    models = project / 'assets' / 'models'
    art.mkdir(parents=True, exist_ok=True)
    models.mkdir(parents=True, exist_ok=True)
    catalog = []
    for asset in assets:
        identifier = asset['id']
        png = source / asset['png']
        glb = source / asset['glb']
        output_art = art / (identifier + '.webp')
        output_model = models / (identifier + '.glb')
        with Image.open(png) as image:
            image = image.convert('RGBA')
            limit = image_limit(asset)
            image.thumbnail((limit, limit), Image.Resampling.LANCZOS)
            image.save(output_art, 'WEBP', quality=90, method=3, exact=True)
            size = list(image.size)
        shutil.copyfile(glb, output_model)
        if digest(glb) != digest(output_model):
            raise ValueError('Model changed during copy: ' + identifier)
        with Image.open(output_art) as check:
            check.load()
            if check.mode != 'RGBA' or check.getchannel('A').getextrema()[0] != 0:
                raise ValueError('Missing transparent background: ' + identifier)
        catalog.append({
            'id': identifier,
            'name_ko': asset['name_ko'],
            'category': asset['category'],
            'art': output_art.relative_to(project).as_posix(),
            'model': output_model.relative_to(project).as_posix(),
            'width': size[0],
            'height': size[1],
        })

    manifest = {'game': original['game'], 'up_axis': 'Y', 'assets': catalog}
    (project / 'assets' / 'manifest.json').write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    (project / 'parts' / 'art-catalog.js').write_text(
        '// Exact 3D collection renders and self-contained models.\n'
        + 'const ART_CATALOG = '
        + json.dumps(catalog, ensure_ascii=False, separators=(',', ':'))
        + ';\n', encoding='utf-8')
    provenance = {
        'collection': 'Note_Pipe_Workshop_3D.zip',
        'library_file_id': 'libfile_fde3_f-c89210bcd0a88191b46db9490b0b0b50_92460b995f488191a76771d45bb40546',
        'source_date': '2026-12-01',
        'description': 'Original project collection created for this game. GLB bytes copied unchanged; PNG renders resized and encoded as transparent WebP for runtime use.',
        'license': 'No additional third-party asset license is declared by the source collection. This provenance record does not grant third-party rights.',
        'source_sha256': {
            asset['id']: {'glb': digest(source / asset['glb']), 'png': digest(source / asset['png'])}
            for asset in assets
        },
    }
    (project / 'assets' / 'provenance.json').write_text(
        json.dumps(provenance, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({
        'assets': len(catalog),
        'art_bytes': sum(path.stat().st_size for path in art.glob('*.webp')),
        'model_bytes': sum(path.stat().st_size for path in models.glob('*.glb')),
        'largest_art_bytes': max(path.stat().st_size for path in art.glob('*.webp')),
    }))


if __name__ == '__main__':
    main()
