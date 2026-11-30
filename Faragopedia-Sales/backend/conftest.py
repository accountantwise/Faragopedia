"""Puts this directory on sys.path for every test, so `from agent ...` works no matter
which test module pytest collects first. Before this, it worked only because
tests/test_bulk_operations.py (and a few others) insert the path themselves and happen
to sort early; a new test module that sorted first (test_archive_unlink.py) failed in CI."""
