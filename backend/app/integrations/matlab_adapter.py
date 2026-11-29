from __future__ import annotations

import shutil


def check_matlab_available() -> dict:
    matlab_bin = shutil.which("matlab")
    return {
        "connected": bool(matlab_bin),
        "status": "available" if matlab_bin else "unavailable",
        "binary": matlab_bin,
    }
