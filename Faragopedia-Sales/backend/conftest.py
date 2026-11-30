"""Puts this directory on sys.path for every test, so `from agent ...` works no matter
which test module pytest collects first. Before this, it worked only because
tests/test_bulk_operations.py (and a few others) insert the path themselves and happen
to sort early; a new test module that sorted first (test_archive_unlink.py) failed in CI.
pytest won't do this by itself here: backend/ has an __init__.py, so its rootdir
insertion adds the parent directory instead."""
import os
import sys

_HERE = os.path.dirname(os.path.abspath(__file__))
if _HERE not in sys.path:
    sys.path.insert(0, _HERE)
