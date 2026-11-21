"""Prepare the private audition library from author-sourced audio.

Default: use verified originals already on this computer, with no network.
--fetch: retrieve missing originals from their authors (respect their licences).
--verify-only: check the prepared library without modifying files.
Requires ffmpeg and ffprobe on PATH; uses only Python's standard library.
"""
from __future__ import annotations

import argparse
import concurrent.futures
import hashlib
import json
import pathlib
import re
import subprocess
import sys
import urllib.parse
import urllib.request
import zipfile

WORKSPACE = pathlib.Path(__file__).resolve().parents[2]
CATALOG = pathlib.Path(__file__).with_name('catalog.json')
LIBRARY = WORKSPACE / '.cache' / 'sfx-library'


def digest(path: pathlib.Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def probe(path: pathlib.Path) -> dict:
    result = subprocess.run(
        ['ffprobe', '-v', 'quiet', '-show_entries', 'format=duration,size',
         '-of', 'json', str(path)], check=True, capture_output=True,
    )
    return json.loads(result.stdout)['format']


def source_path(asset: dict) -> pathlib.Path:
    return LIBRARY / 'originals' / (asset['id'] + pathlib.Path(asset['sourceFile']).suffix)


def verify_source(path: pathlib.Path, asset: dict) -> None:
    if not path.is_file() or path.stat().st_size != asset['sourceBytes']:
        raise ValueError(f"Original missing or size changed: {asset['sourceFile']}")
    if digest(path) != asset['sourceSha256']:
        raise ValueError(f"Original SHA-256 changed: {asset['sourceFile']}")


def request(url: str, page: str, **headers):
    return urllib.request.urlopen(urllib.request.Request(
        url, headers={'User-Agent': 'Mozilla/5.0', 'Referer': page, **headers},
    ), timeout=30)


def download(url: str, page: str, dest: pathlib.Path) -> None:
    """Keep partial bytes to allow resuming large official ZIP downloads."""
    dest.parent.mkdir(parents=True, exist_ok=True)
    partial = dest.with_suffix(dest.suffix + '.part')
    last_error = None
    for _ in range(6):
        have = partial.stat().st_size if partial.exists() else 0
        headers = {'Range': f'bytes={have}-'} if have else {}
        try:
            with request(url, page, **headers) as response:
                resume = have and response.status == 206
                if resume and not response.headers.get('Content-Range', '').startswith(f'bytes {have}-'):
                    raise ValueError('Unexpected download range')
                expected = response.headers.get('Content-Length')
                written = 0
                with partial.open('ab' if resume else 'wb') as output:
                    while chunk := response.read(32768):
                        output.write(chunk)
                        written += len(chunk)
                if expected is not None and written != int(expected):
                    raise ValueError('Incomplete download')
            partial.replace(dest)
            return
        except Exception as error:
            last_error = error
    raise RuntimeError(f'Could not retrieve {url}: {last_error}')


def fetch_source(asset: dict, dest: pathlib.Path, archive: pathlib.Path | None) -> None:
    if asset['provider'] == 'tmm':
        if archive is None:
            raise ValueError('Official archive has not been prepared')
        with zipfile.ZipFile(archive) as package:
            matches = [info for info in package.infolist()
                       if pathlib.PurePosixPath(info.filename).name == asset['sourceFile']]
            if len(matches) != 1:
                raise ValueError(f"Archive member is ambiguous or absent: {asset['sourceFile']}")
            # Do not extract archive paths: only write the known catalogue destination.
            dest.write_bytes(package.read(matches[0]))
    else:
        url = asset['acquisitionUrl']
        if asset['provider'] == 'onjin':
            # On-Jin rotates audio directories. Resolve the current URL on its own page.
            with request(asset['sourcePage'], asset['sourcePage']) as response:
                page = response.read().decode('utf-8', errors='replace')
            pattern = r'''(?:src|href)=["']([^"']*/''' + re.escape(asset['sourceFile']) + r''')["']'''
            match = re.search(pattern, page, re.IGNORECASE)
            if not match:
                raise ValueError(f"Current author audio link not found: {asset['sourceFile']}")
            url = urllib.parse.urljoin(asset['sourcePage'], match.group(1))
        download(url, asset['sourcePage'], dest)


def prepare_asset(asset: dict, verify_only: bool) -> dict:
    original = source_path(asset)
    verify_source(original, asset)
    output = LIBRARY / asset['file']
    if verify_only:
        metadata = probe(output)
        if int(metadata['size']) != asset['bytes'] or abs(float(metadata['duration']) - asset['duration']) > .002:
            raise ValueError(f"Prepared audio changed: {asset['id']}")
        return asset
    output.parent.mkdir(parents=True, exist_ok=True)
    volume = subprocess.run(
        ['ffmpeg', '-hide_banner', '-i', str(original), '-af', 'volumedetect',
         '-f', 'null', '-'], capture_output=True, check=True,
    ).stderr.decode('utf-8', errors='replace')
    match = re.search(r'max_volume:\s*([-\d.]+)\s*dB', volume)
    if not match:
        raise ValueError(f"Silent or unsupported original: {asset['id']}")
    gain = round(-6 - float(match.group(1)), 2)
    subprocess.run(
        ['ffmpeg', '-v', 'error', '-y', '-i', str(original), '-af',
         'silenceremove=start_periods=1:start_duration=0.003:start_threshold=-50dB,'
         f'volume={gain}dB', '-ac', '1', '-ar', '22050', '-c:a', 'libvorbis',
         '-q:a', '3', str(output)], check=True, capture_output=True,
    )
    original_meta = probe(original)
    result_meta = probe(output)
    if float(result_meta['duration']) <= .005:
        raise ValueError(f"Prepared audio is empty: {asset['id']}")
    return {**asset, 'sourceDuration': float(original_meta['duration']),
            'bytes': int(result_meta['size']), 'duration': float(result_meta['duration']),
            'gainDb': gain}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--fetch', action='store_true', help='Retrieve missing author originals over the network')
    parser.add_argument('--verify-only', action='store_true', help='Validate existing files without writing')
    args = parser.parse_args()
    catalog = json.loads(CATALOG.read_text(encoding='utf-8'))
    assets = catalog['assets']
    if not args.verify_only:
        missing = []
        for asset in assets:
            dest = source_path(asset)
            if not dest.exists():
                missing.append(asset)
        if missing and not args.fetch:
            raise ValueError(f'{len(missing)} originals missing. Use --fetch to retrieve from authors.')
        archive = None
        if any(asset['provider'] == 'tmm' for asset in missing):
            archive = LIBRARY / 'downloads' / 'tmm-official.zip'
            if not archive.exists():
                first = next(asset for asset in missing if asset['provider'] == 'tmm')
                download(first['acquisitionUrl'], first['sourcePage'], archive)
            with zipfile.ZipFile(archive) as package:
                bad = package.testzip()
                if bad:
                    raise ValueError(f'Official ZIP CRC failed: {bad}')
        for asset in missing:
            dest = source_path(asset)
            dest.parent.mkdir(parents=True, exist_ok=True)
            fetch_source(asset, dest, archive)
            verify_source(dest, asset)
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        prepared = list(pool.map(lambda item: prepare_asset(item, args.verify_only), assets))
    if not args.verify_only:
        catalog['assets'] = prepared
        temporary = CATALOG.with_suffix('.json.tmp')
        temporary.write_text(json.dumps(catalog, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
        temporary.replace(CATALOG)
    print(json.dumps({'events': len(catalog['events']), 'candidatePlacements': sum(len(e['candidates']) for e in catalog['events']),
                      'uniqueAudioFiles': len(prepared), 'audioBytes': sum(a['bytes'] for a in prepared),
                      'maxSeconds': max(a['duration'] for a in prepared), 'verifiedOnly': args.verify_only}))


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        print(f'Audio preparation failed: {error}', file=sys.stderr)
        sys.exit(1)
