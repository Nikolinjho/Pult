import gzip
import io
import json
import sys
import tarfile
from pathlib import Path

source = Path(sys.argv[1])
version = "0.4.0-pult.1"
entry = "./dist/ghostty-web.js"
manifest = {
    "name": "ghostty-web",
    "version": version,
    "private": True,
    "type": "module",
    "main": entry,
    "types": "./dist/index.d.ts",
    "exports": {".": {"types": "./dist/index.d.ts", "import": entry, "default": entry}},
    "license": "MIT",
    "repository": "https://github.com/coder/ghostty-web.git",
}
files = {
    "package.json": (json.dumps(manifest, indent=2) + "\n").encode(),
    "LICENSE": (source / "LICENSE").read_bytes(),
    "LICENSE-ghostty": (source / "ghostty/LICENSE").read_bytes(),
    "dist/index.d.ts": (source / "dist/index.d.ts").read_bytes(),
    "dist/ghostty-web.js": (source / "dist/ghostty-web.js").read_bytes(),
}
for file in (source / "dist").glob("__vite-browser-external*.js"):
    files[f"dist/{file.name}"] = file.read_bytes()

output = Path(__file__).with_name(f"ghostty-web-{version}.tgz")
with output.open("wb") as dest, gzip.GzipFile(filename="", fileobj=dest, mode="wb", mtime=0) as compressed:
    with tarfile.open(mode="w|", fileobj=compressed, format=tarfile.USTAR_FORMAT) as archive:
        for name, data in sorted(files.items()):
            info = tarfile.TarInfo(f"package/{name}")
            info.size = len(data)
            archive.addfile(info, io.BytesIO(data))
