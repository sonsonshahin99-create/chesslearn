"""Build the submission ZIP without development caches or personal game data."""

from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile


ROOT = Path(__file__).resolve().parent.parent
DESTINATION = ROOT.parent / "ChessLearn-submission.zip"
EXCLUDED_DIRS = {".git", ".pytest_cache", "__pycache__", "venv", "node_modules"}
EXCLUDED_FILES = {"chesslearn.db", "diagnostic-play.png", "filled-white-pieces.png", "pieces-clear.png"}


def include(path):
    relative = path.relative_to(ROOT)
    return (
        not any(part in EXCLUDED_DIRS for part in relative.parts)
        and path.name not in EXCLUDED_FILES
        and path.suffix not in {".pyc", ".pyo"}
    )


with ZipFile(DESTINATION, "w", ZIP_DEFLATED) as archive:
    for path in sorted(ROOT.rglob("*")):
        if path.is_file() and include(path):
            archive.write(path, Path("ChessLearn") / path.relative_to(ROOT))

print(DESTINATION)
